import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  EventImageAttachment,
  GameEvent,
  Match,
  RoleDef,
  UpdateEventPatch,
} from '@/domain'
import {
  evaluateAbilityCondition,
  findRecentExecutedPlayerId,
  hasPlayerUsedOnceAbility,
  inferAbilitySuggestionReport,
  inferPlayerAbilitySuggestionReport,
  inferRoleQuickNotes,
  type AbilitySuggestion,
  type AbilitySuggestionReport,
} from '@/lib/abilitySuggestions'
import {
  computeRoleTruthHint,
  type AbilityTruthHint,
} from '@/lib/abilityTruthHelper'
import { listCognitiveOverrideRoles, resolveSeatRoles } from '@/lib/cognitiveOverride'
import {
  composeCustomTextLog,
  filterRolesForMention,
} from '@/lib/customTextCompose'
import {
  compressImageFileToAttachment,
  MAX_EVENT_IMAGES,
} from '@/lib/imageAttachments'
import type { PlayerStatusSyncResult } from '@/lib/playerStatusSync'
import type { PlayerTimeline } from '@/lib/playerTimeline'
import { CustomTextActionRegistry } from '@/registries'
import {
  formatGroupActorLabel,
  resolveActorOrTargetMention,
} from '../lib/groupRecordActions'
import {
  appendRecordSnippet,
  CHOOSE_NOTE_PRESETS,
  formatRecordFinalText,
  LEARN_NUMBER_SUFFIX_PRESETS,
  LEARN_PLAYERS_NOTE_PRESETS,
  LEARN_ROLES_NOTE_PRESETS,
  LEARN_YES_NO_NOTE_PRESETS,
  mergeRecordIcons,
} from '../lib/playerRecordActions'
import type { NominateVoterRecordMode } from '../lib/recordFlowHistory'
import {
  computeLiveStepPreview,
  groupScriptRoles,
  INITIAL_COMPOSER_STATE,
  memberTokensForGroup,
  reduceRecordComposer,
  resolveActiveSubject,
  sanitizeClaimSuggestion,
  type RecordComposerAction,
  type RecordComposerContext,
  type RecordComposerState,
  type RecordEventInput,
} from '../lib/recordComposerMachine'

export interface ComposerQuickNotePresets {
  suggestedNumberSuffix: string | null
  yesNo: readonly string[]
  yesNoSuggested: string | null
  learnPlayers: readonly string[]
  learnPlayersSuggested: string | null
  learnRoles: readonly string[]
  learnRolesSuggested: string | null
  choose: readonly string[]
  chooseSuggested: string | null
}

function prioritizePresets(
  base: readonly string[],
  suggested?: string | null,
): string[] {
  const clean = base.filter(Boolean)
  if (!suggested) return clean
  return [suggested, ...clean.filter((item) => item !== suggested)]
}

export interface ClaimedAbilityContext {
  activeRole: RoleDef
  claimedRoles: RoleDef[]
  report: AbilitySuggestionReport
}

export interface UseRecordComposerOptions {
  match: Match
  timeline: PlayerTimeline
  liveStatusSync?: PlayerStatusSyncResult
  defaultPhaseId?: string
  defaultNominateVoterMode?: NominateVoterRecordMode
  onRecordEvent: (input: RecordEventInput) => Promise<GameEvent | undefined> | void
  onEventCommitted?: (info: {
    input: RecordEventInput
    event?: GameEvent
  }) => void
  onUpdateEvent?: (
    eventId: string,
    patch: UpdateEventPatch,
  ) => Promise<void> | void
  onEventUpdated?: (info: {
    eventId: string
    patch: UpdateEventPatch
  }) => void
}

export function useRecordComposer({
  match,
  timeline,
  liveStatusSync,
  defaultPhaseId,
  defaultNominateVoterMode,
  onRecordEvent,
  onEventCommitted,
  onUpdateEvent,
  onEventUpdated,
}: UseRecordComposerOptions) {
  const [state, setState] = useState<RecordComposerState>(INITIAL_COMPOSER_STATE)
  const stateRef = useRef<RecordComposerState>(state)

  const activePhasePlayers = useMemo(() => {
    if (!state.session) return timeline.latestPlayers
    if (state.session.editingEventId) {
      return (
        timeline.playersBeforeEvent.get(state.session.editingEventId) ??
        timeline.initialPlayers
      )
    }
    return (
      timeline.playersAfterPhase.get(state.session.phaseId) ??
      timeline.latestPlayers
    )
  }, [state.session, timeline])

  const ctxRef = useRef<RecordComposerContext>({
    match,
    activePhasePlayers,
    defaultNominateVoterMode,
  })
  const onRecordEventRef = useRef(onRecordEvent)
  const onEventCommittedRef = useRef(onEventCommitted)
  const onUpdateEventRef = useRef(onUpdateEvent)
  const onEventUpdatedRef = useRef(onEventUpdated)

  useEffect(() => {
    stateRef.current = state
    ctxRef.current = { match, activePhasePlayers, defaultNominateVoterMode }
    onRecordEventRef.current = onRecordEvent
    onEventCommittedRef.current = onEventCommitted
    onUpdateEventRef.current = onUpdateEvent
    onEventUpdatedRef.current = onEventUpdated
  }, [
    state,
    match,
    activePhasePlayers,
    defaultNominateVoterMode,
    onRecordEvent,
    onEventCommitted,
    onUpdateEvent,
    onEventUpdated,
  ])

  const dispatch = useCallback((action: RecordComposerAction) => {
    const res = reduceRecordComposer(stateRef.current, action, ctxRef.current)
    stateRef.current = res.state
    setState(res.state)
    if (res.commitEvent) {
      const committedInput = res.commitEvent
      void Promise.resolve(onRecordEventRef.current(committedInput)).then(
        (savedEvent) => {
          onEventCommittedRef.current?.({
            input: committedInput,
            event: savedEvent ?? undefined,
          })
        },
      )
    }
    if (res.updateEvent) {
      const updatedInfo = res.updateEvent
      void Promise.resolve(
        onUpdateEventRef.current?.(updatedInfo.eventId, updatedInfo.patch),
      ).then(() => {
        onEventUpdatedRef.current?.(updatedInfo)
      })
    }
  }, [])

  const handleSeatClick = useCallback(
    (playerId: string) => {
      dispatch({ type: 'SELECT_SEAT', playerId, defaultPhaseId })
    },
    [dispatch, defaultPhaseId],
  )

  const handleSelectDraftImages = useCallback(
    async (files: FileList | null) => {
      if (!files || files.length === 0) return
      const curImages = stateRef.current.draftImages
      const remaining = Math.max(0, MAX_EVENT_IMAGES - curImages.length)
      if (remaining <= 0) {
        dispatch({
          type: 'FINISH_IMAGE_UPLOAD',
          added: [],
          error: `单条记录最多可附 ${MAX_EVENT_IMAGES} 张图片`,
        })
        return
      }
      const picked = Array.from(files).slice(0, remaining)
      const truncated = files.length > remaining
      dispatch({ type: 'START_IMAGE_UPLOAD' })
      const added: EventImageAttachment[] = []
      const errors: string[] = []
      for (const file of picked) {
        try {
          added.push(await compressImageFileToAttachment(file))
        } catch (err) {
          errors.push(err instanceof Error ? err.message : '图片读取失败')
        }
      }
      let error: string | null = null
      if (errors.length > 0) {
        error = errors[0] ?? null
      } else if (truncated) {
        error = `超出上限，已保留前 ${MAX_EVENT_IMAGES} 张图片`
      }
      dispatch({ type: 'FINISH_IMAGE_UPLOAD', added, error })
    },
    [dispatch],
  )

  const sortedPlayers = useMemo(
    () => activePhasePlayers.slice().sort((a, b) => a.seatIndex - b.seatIndex),
    [activePhasePlayers],
  )

  const cognitiveOverrideRoles = useMemo(
    () => listCognitiveOverrideRoles(match.script.roles),
    [match.script.roles],
  )

  const groupedScriptRoles = useMemo(
    () =>
      groupScriptRoles(
        filterRolesForMention(match.script.roles, state.pending.roleChangeQuery),
      ),
    [match.script.roles, state.pending.roleChangeQuery],
  )

  const customTextActions = useMemo(() => CustomTextActionRegistry.list(), [])

  const customActorMentions = useMemo(() => {
    if (state.session?.lockedActorGroupId) {
      return [
        formatGroupActorLabel(
          state.session.lockedActorGroupId,
          memberTokensForGroup(
            match,
            activePhasePlayers,
            state.session.lockedActorGroupId,
          ),
        ),
      ]
    }
    if (state.session?.lockedActorPlayerId) {
      return [resolveActorOrTargetMention(state.session.lockedActorPlayerId)]
    }
    if (
      state.session?.lockedActorPlayerIds &&
      state.session.lockedActorPlayerIds.length > 0
    ) {
      return state.session.lockedActorPlayerIds.map(resolveActorOrTargetMention)
    }
    return state.actorIds.map(resolveActorOrTargetMention)
  }, [state.session, state.actorIds, match, activePhasePlayers])

  const composedCustomPreview = useMemo(() => {
    if (state.session?.mode !== 'custom') return ''
    const lockedIds =
      state.session.lockedActorPlayerId
        ? [state.session.lockedActorPlayerId]
        : state.session.lockedActorPlayerIds &&
            state.session.lockedActorPlayerIds.length > 0
          ? state.session.lockedActorPlayerIds
          : null
    if (lockedIds) {
      const trimmedBody = state.text.trim()
      if (!trimmedBody) return ''
      const snippet = composeCustomTextLog({
        actorNames: lockedIds.map(resolveActorOrTargetMention),
        text: trimmedBody,
      })
      const existingDraft = state.session.returnRecordDraft?.text.trim()
      return existingDraft
        ? appendRecordSnippet(existingDraft, snippet)
        : snippet
    }
    return composeCustomTextLog({
      actorNames: customActorMentions,
      actionId: state.actionId,
      customActionText: state.customActionText,
      customActionColor: state.customActionColor,
      targetNames: state.targetIds.map(resolveActorOrTargetMention),
      text: state.text,
    })
  }, [
    state.session,
    customActorMentions,
    state.actionId,
    state.customActionText,
    state.customActionColor,
    state.targetIds,
    state.text,
  ])

  const finalCustomPreview = useMemo(
    () => formatRecordFinalText(composedCustomPreview, state.endWithPeriod),
    [composedCustomPreview, state.endWithPeriod],
  )

  const pendingPlayer = state.pending.pendingPlayerId
    ? activePhasePlayers.find((p) => p.id === state.pending.pendingPlayerId)
    : undefined

  const pendingPlayerResolved = useMemo(() => {
    if (!pendingPlayer) return undefined
    return resolveSeatRoles(pendingPlayer, match.script.roles)
  }, [pendingPlayer, match.script.roles])

  const pendingPlayerEffectiveRole =
    pendingPlayerResolved?.mainRole ?? pendingPlayerResolved?.overrideRole

  const pendingPlayerGainedRoles = useMemo(() => {
    const gained = pendingPlayer?.gainedAbilities
    if (!gained || gained.length === 0) return [] as RoleDef[]
    const roleById = new Map(match.script.roles.map((r) => [r.id, r]))
    const result: RoleDef[] = []
    for (const item of gained) {
      if (item.kind !== 'role') continue
      const role = roleById.get(item.roleId)
      if (role) result.push(role)
    }
    return result
  }, [pendingPlayer, match.script.roles])

  const effectiveLiveStatusSync = useMemo(() => {
    if (!liveStatusSync) return undefined
    const editingId = state.session?.editingEventId
    if (!editingId) return liveStatusSync
    const before = liveStatusSync.statusBeforeEvent.get(editingId)
    if (!before) return liveStatusSync
    return {
      ...liveStatusSync,
      byPlayerId: before,
    }
  }, [liveStatusSync, state.session?.editingEventId])

  const activePhaseObj = useMemo(
    () =>
      state.session
        ? match.phases.find((p) => p.id === state.session?.phaseId)
        : undefined,
    [match.phases, state.session],
  )

  const pendingAbilityReport = useMemo<AbilitySuggestionReport>(() => {
    if (
      (!pendingPlayerEffectiveRole && pendingPlayerGainedRoles.length === 0) ||
      !state.session
    ) {
      return {
        suggestions: [] as AbilitySuggestion[],
        primarySuggestions: [] as AbilitySuggestion[],
        secondarySuggestions: [] as AbilitySuggestion[],
        abilityText: '',
        source: 'none' as const,
      }
    }
    const recentExecutedPlayerId = findRecentExecutedPlayerId(
      match,
      state.session.phaseId,
      activePhasePlayers,
    )
    const recentExecutedPlayer = recentExecutedPlayerId
      ? activePhasePlayers.find((p) => p.id === recentExecutedPlayerId)
      : undefined
    const actorStatus = pendingPlayer
      ? effectiveLiveStatusSync?.byPlayerId.get(pendingPlayer.id)
      : undefined
    const alreadyUsedOnceAbility =
      pendingPlayer && state.session
        ? hasPlayerUsedOnceAbility(
            match,
            state.session.phaseId,
            pendingPlayer.id,
            state.session.editingEventId,
            activePhasePlayers,
          )
        : false
    return inferPlayerAbilitySuggestionReport(
      pendingPlayerEffectiveRole,
      pendingPlayerGainedRoles,
      {
        recentExecutedPlayerId,
        recentExecutedPlayerName: recentExecutedPlayer?.name,
        phaseKind: activePhaseObj?.kind,
        phaseIndex: activePhaseObj?.index,
        actorDead: actorStatus?.dead,
        actorConditions: actorStatus?.conditions,
        actorOverrideRoleName: pendingPlayerResolved?.overrideRole?.name,
        alreadyUsedOnceAbility,
        scriptRoles: match.script.roles,
      },
    )
  }, [
    pendingPlayerEffectiveRole,
    pendingPlayerGainedRoles,
    pendingPlayer,
    pendingPlayerResolved,
    effectiveLiveStatusSync,
    activePhaseObj,
    match,
    state.session,
    activePhasePlayers,
  ])

  const pendingTruthHint = useMemo<AbilityTruthHint | null>(() => {
    if (
      !pendingPlayer ||
      !pendingPlayerEffectiveRole ||
      !activePhaseObj ||
      state.pending.claimActionMode
    ) {
      return null
    }
    const selectedTargetIds =
      state.pending.choosePlayerIds.length > 0
        ? state.pending.choosePlayerIds
        : state.pending.learnPlayerIds.length > 0
          ? state.pending.learnPlayerIds
          : state.pending.learnAlignmentTargetId
            ? [state.pending.learnAlignmentTargetId]
            : undefined
    return computeRoleTruthHint({
      match,
      phase: activePhaseObj,
      actorPlayer: pendingPlayer,
      actorRole: pendingPlayerEffectiveRole,
      allPlayers: activePhasePlayers,
      liveStatusSync: effectiveLiveStatusSync,
      selectedTargetIds,
    })
  }, [
    pendingPlayer,
    pendingPlayerEffectiveRole,
    activePhaseObj,
    state.pending.claimActionMode,
    state.pending.choosePlayerIds,
    state.pending.learnPlayerIds,
    state.pending.learnAlignmentTargetId,
    match,
    activePhasePlayers,
    effectiveLiveStatusSync,
  ])

  const activeSubject = useMemo(
    () => resolveActiveSubject(state, { match, activePhasePlayers }),
    [state, match, activePhasePlayers],
  )

  const claimedAbilityContext = useMemo<ClaimedAbilityContext | null>(() => {
    if (!state.session) return null
    const roleById = new Map(match.script.roles.map((r) => [r.id, r]))
    const claimedDefs = (pendingPlayer?.claimedRoles ?? [])
      .map((item) => roleById.get(item.roleId))
      .filter((r): r is RoleDef => Boolean(r))

    const followUpRole = state.pending.pendingClaimFollowUpRoleId
      ? roleById.get(state.pending.pendingClaimFollowUpRoleId)
      : undefined
    const selectedTabRole = state.pending.selectedClaimedRoleId
      ? claimedDefs.find((r) => r.id === state.pending.selectedClaimedRoleId)
      : undefined
    const activeRole =
      followUpRole ??
      selectedTabRole ??
      (claimedDefs.length > 0 ? claimedDefs[claimedDefs.length - 1] : undefined)

    if (!activeRole) return null

    const recentExecutedPlayerId = findRecentExecutedPlayerId(
      match,
      state.session.phaseId,
      activePhasePlayers,
    )
    const recentExecutedPlayer = recentExecutedPlayerId
      ? activePhasePlayers.find((p) => p.id === recentExecutedPlayerId)
      : undefined
    const rawReport = inferAbilitySuggestionReport(activeRole, {
      recentExecutedPlayerId,
      recentExecutedPlayerName: recentExecutedPlayer?.name,
    })
    return {
      activeRole,
      claimedRoles: claimedDefs,
      report: {
        ...rawReport,
        suggestions: rawReport.suggestions.map(sanitizeClaimSuggestion),
      },
    }
  }, [
    state.session,
    state.pending.pendingClaimFollowUpRoleId,
    state.pending.selectedClaimedRoleId,
    pendingPlayer,
    match,
    activePhasePlayers,
  ])

  const chooseConditionEval = useMemo(() => {
    if (!state.abilityChain.chooseFollowUp?.condition) return null
    const selectedPlayers = state.pending.choosePlayerIds
      .map((id) => sortedPlayers.find((p) => p.id === id))
      .filter((p): p is (typeof sortedPlayers)[number] => Boolean(p))
    return evaluateAbilityCondition(state.abilityChain.chooseFollowUp.condition, {
      selectedPlayers,
      allPlayers: sortedPlayers,
      roles: match.script.roles,
    })
  }, [
    state.abilityChain.chooseFollowUp,
    state.pending.choosePlayerIds,
    sortedPlayers,
    match.script.roles,
  ])

  const inPlayRoleIds = useMemo(() => {
    const ids = new Set<string>()
    for (const p of sortedPlayers) {
      if (p.roleId) ids.add(p.roleId)
    }
    return ids
  }, [sortedPlayers])

  const roleQuickNotes = useMemo(
    () => inferRoleQuickNotes(pendingAbilityReport.abilityText),
    [pendingAbilityReport.abilityText],
  )

  const effectiveSuggestedNumberSuffix =
    state.abilityChain.suggestedNumberSuffix ?? roleQuickNotes.numberSuffix ?? null

  const learnNumberSuffixChips = useMemo(
    () =>
      prioritizePresets(
        LEARN_NUMBER_SUFFIX_PRESETS,
        effectiveSuggestedNumberSuffix,
      ),
    [effectiveSuggestedNumberSuffix],
  )

  const quickNotePresets = useMemo<ComposerQuickNotePresets>(
    () => ({
      suggestedNumberSuffix: effectiveSuggestedNumberSuffix,
      yesNo: prioritizePresets(LEARN_YES_NO_NOTE_PRESETS, roleQuickNotes.yesNoNote),
      yesNoSuggested: roleQuickNotes.yesNoNote ?? null,
      learnPlayers: prioritizePresets(
        LEARN_PLAYERS_NOTE_PRESETS,
        roleQuickNotes.learnPlayersNote,
      ),
      learnPlayersSuggested: roleQuickNotes.learnPlayersNote ?? null,
      learnRoles: prioritizePresets(
        LEARN_ROLES_NOTE_PRESETS,
        roleQuickNotes.learnRolesNote,
      ),
      learnRolesSuggested: roleQuickNotes.learnRolesNote ?? null,
      choose: prioritizePresets(CHOOSE_NOTE_PRESETS, roleQuickNotes.chooseNote),
      chooseSuggested: roleQuickNotes.chooseNote ?? null,
    }),
    [effectiveSuggestedNumberSuffix, roleQuickNotes],
  )

  const liveStepPreview = useMemo(
    () => computeLiveStepPreview(state, { match, activePhasePlayers }),
    [state, match, activePhasePlayers],
  )

  const previewText = liveStepPreview
    ? appendRecordSnippet(state.text, liveStepPreview.snippet)
    : state.text
  const previewIcons = liveStepPreview
    ? mergeRecordIcons(state.draftIcons, liveStepPreview.icon)
    : state.draftIcons

  return {
    state,
    dispatch,
    handleSeatClick,
    handleSelectDraftImages,
    activePhasePlayers,
    sortedPlayers,
    cognitiveOverrideRoles,
    groupedScriptRoles,
    customTextActions,
    composedCustomPreview,
    finalCustomPreview,
    activeSubject,
    pendingPlayer,
    pendingPlayerEffectiveRole,
    pendingAbilityReport,
    pendingTruthHint,
    claimedAbilityContext,
    chooseConditionEval,
    inPlayRoleIds,
    learnNumberSuffixChips,
    quickNotePresets,
    liveStepPreview,
    previewText,
    previewIcons,
  }
}
