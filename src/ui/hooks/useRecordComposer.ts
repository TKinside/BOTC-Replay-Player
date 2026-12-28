import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  EventImageAttachment,
  GameEvent,
  Match,
  RoleDef,
  ScriptCustomRoleActionsMap,
  UpdateEventPatch,
} from '@/domain'
import {
  buildGroupQuickActionSuggestions,
  buildScriptGlobalQuickActionSuggestions,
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
import { MAX_EVENT_IMAGES } from '@/lib/imageAttachments'
import { uploadEventImageWithFallback } from '../lib/mediaApi'
import {
  deriveGlobalFangGuJumpState,
  type FangGuJumpState,
} from '@/lib/fangGu'
import {
  collectUsedCustomQuickActionIds,
  collectUsedGroupQuickActionIds,
  collectUsedScriptGlobalQuickActionIds,
  lookupCustomQuickActionsForGroup,
  SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID,
} from '@/lib/customRoleQuickActions'
import type { PlayerStatusSyncResult } from '@/lib/playerStatusSync'
import type { PlayerTimeline } from '@/lib/playerTimeline'
import { lookupWikiRole } from '@/lib/wikiRoleIndex'
import { CustomTextActionRegistry } from '@/registries'
import {
  computeTableNightViewState,
  type TableNightViewState,
} from '../lib/nightGuidedFlow'
import {
  formatGroupActorLabel,
  getGroupEntity,
  resolveActorOrTargetMention,
} from '../lib/groupRecordActions'
import {
  appendRecordSnippet,
  formatRecordFinalText,
  getChooseNotePresets,
  getLearnNumberSuffixPresets,
  getLearnPlayersNotePresets,
  getLearnRolesNotePresets,
  getLearnYesNoNotePresets,
  mergeRecordIcons,
} from '../lib/playerRecordActions'
import { useAuth } from './useAuth'
import { useLocale } from './useLocale'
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

export interface StorytellerAbilityContext {
  role: RoleDef
  actorLabel: string
  report: AbilitySuggestionReport
}

export interface UseRecordComposerOptions {
  match: Match
  timeline: PlayerTimeline
  liveStatusSync?: PlayerStatusSyncResult
  /** Optional precomputed night view state for `defaultPhaseId` to avoid redundant recalculation. */
  nightViewState?: TableNightViewState | null
  customQuickActionsByRoleId?: ScriptCustomRoleActionsMap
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
  nightViewState,
  customQuickActionsByRoleId,
  defaultPhaseId,
  defaultNominateVoterMode,
  onRecordEvent,
  onEventCommitted,
  onUpdateEvent,
  onEventUpdated,
}: UseRecordComposerOptions) {
  const { locale, t } = useLocale()
  const { user, capabilities } = useAuth()
  const cosMediaEnabled =
    Boolean(user) && capabilities.cosMediaConfigured && (user?.quotaMediaBytes ?? 0) > 0
  const [state, setState] = useState<RecordComposerState>(INITIAL_COMPOSER_STATE)
  const stateRef = useRef<RecordComposerState>(state)

  const sessionPhaseId = state.session?.phaseId
  const sessionEditingEventId = state.session?.editingEventId
  const sessionFocusAbilityRoleId = state.session?.focusAbilityRoleId

  const activePhasePlayers = useMemo(() => {
    if (!sessionPhaseId) return timeline.latestPlayers
    if (sessionEditingEventId) {
      return (
        timeline.playersBeforeEvent.get(sessionEditingEventId) ??
        timeline.initialPlayers
      )
    }
    return (
      timeline.playersAfterPhase.get(sessionPhaseId) ??
      timeline.latestPlayers
    )
  }, [sessionPhaseId, sessionEditingEventId, timeline])

  const effectiveLiveStatusSync = useMemo(() => {
    if (!liveStatusSync) return undefined
    if (!sessionEditingEventId) return liveStatusSync
    const before = liveStatusSync.statusBeforeEvent.get(sessionEditingEventId)
    if (!before) return liveStatusSync
    return {
      ...liveStatusSync,
      byPlayerId: before,
    }
  }, [liveStatusSync, sessionEditingEventId])

  const ctxRef = useRef<RecordComposerContext>({
    match,
    activePhasePlayers,
    defaultNominateVoterMode,
    liveStatusSync: effectiveLiveStatusSync,
    timeline,
  })
  const onRecordEventRef = useRef(onRecordEvent)
  const onEventCommittedRef = useRef(onEventCommitted)
  const onUpdateEventRef = useRef(onUpdateEvent)
  const onEventUpdatedRef = useRef(onEventUpdated)

  useEffect(() => {
    stateRef.current = state
    ctxRef.current = {
      match,
      activePhasePlayers,
      defaultNominateVoterMode,
      liveStatusSync: effectiveLiveStatusSync,
      timeline,
    }
    onRecordEventRef.current = onRecordEvent
    onEventCommittedRef.current = onEventCommitted
    onUpdateEventRef.current = onUpdateEvent
    onEventUpdatedRef.current = onEventUpdated
  }, [
    state,
    match,
    activePhasePlayers,
    defaultNominateVoterMode,
    effectiveLiveStatusSync,
    timeline,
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
          error: t('composer:composerHook.maxImagesError', {
            max: MAX_EVENT_IMAGES,
          }),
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
          added.push(
            await uploadEventImageWithFallback(file, {
              cosEnabled: cosMediaEnabled,
            }),
          )
        } catch (err) {
          errors.push(
            err instanceof Error
              ? err.message
              : t('composer:composerHook.imageReadFailed'),
          )
        }
      }
      let error: string | null = null
      if (errors.length > 0) {
        error = errors[0] ?? null
      } else if (truncated) {
        error = t('composer:composerHook.truncatedImagesError', {
          max: MAX_EVENT_IMAGES,
        })
      }
      dispatch({ type: 'FINISH_IMAGE_UPLOAD', added, error })
    },
    [dispatch, t, cosMediaEnabled],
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
          locale,
        ),
      ]
    }
    if (state.session?.lockedActorPlayerId) {
      return [resolveActorOrTargetMention(state.session.lockedActorPlayerId, locale)]
    }
    if (
      state.session?.lockedActorPlayerIds &&
      state.session.lockedActorPlayerIds.length > 0
    ) {
      return state.session.lockedActorPlayerIds.map((id) =>
        resolveActorOrTargetMention(id, locale),
      )
    }
    return state.actorIds.map((id) => resolveActorOrTargetMention(id, locale))
  }, [state.session, state.actorIds, match, activePhasePlayers, locale])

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
      const snippet = composeCustomTextLog(
        {
          actorNames: lockedIds.map((id) =>
            resolveActorOrTargetMention(id, locale),
          ),
          text: trimmedBody,
        },
        locale,
      )
      const existingDraft = state.session.returnRecordDraft?.text.trim()
      return existingDraft
        ? appendRecordSnippet(existingDraft, snippet, locale)
        : snippet
    }
    return composeCustomTextLog(
      {
        actorNames: customActorMentions,
        actionId: state.actionId,
        customActionText: state.customActionText,
        customActionColor: state.customActionColor,
        targetNames: state.targetIds.map((id) =>
          resolveActorOrTargetMention(id, locale),
        ),
        text: state.text,
      },
      locale,
    )
  }, [
    state.session,
    customActorMentions,
    state.actionId,
    state.customActionText,
    state.customActionColor,
    state.targetIds,
    state.text,
    locale,
  ])

  const finalCustomPreview = useMemo(
    () => formatRecordFinalText(composedCustomPreview, state.endWithPeriod, locale),
    [composedCustomPreview, state.endWithPeriod, locale],
  )

  const pendingPlayer = state.pending.pendingPlayerId
    ? activePhasePlayers.find((p) => p.id === state.pending.pendingPlayerId)
    : undefined

  const pendingPlayerResolved = useMemo(() => {
    if (!pendingPlayer) return undefined
    return resolveSeatRoles(pendingPlayer, match.script.roles, locale)
  }, [pendingPlayer, match.script.roles, locale])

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

  const activePhaseObj = useMemo(
    () =>
      sessionPhaseId
        ? match.phases.find((p) => p.id === sessionPhaseId)
        : undefined,
    [match.phases, sessionPhaseId],
  )

  const fangGuJumpState = useMemo<FangGuJumpState>(
    () =>
      deriveGlobalFangGuJumpState(match, {
        upToPhaseId: sessionPhaseId,
        excludeEventId: sessionEditingEventId,
        timeline,
      }),
    [match, sessionPhaseId, sessionEditingEventId, timeline],
  )

  const pendingAbilityReport = useMemo<AbilitySuggestionReport>(() => {
    if (
      (!pendingPlayerEffectiveRole && pendingPlayerGainedRoles.length === 0) ||
      !sessionPhaseId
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
      sessionPhaseId,
      activePhasePlayers,
    )
    const recentExecutedPlayer = recentExecutedPlayerId
      ? activePhasePlayers.find((p) => p.id === recentExecutedPlayerId)
      : undefined
    const actorStatus = pendingPlayer
      ? effectiveLiveStatusSync?.byPlayerId.get(pendingPlayer.id)
      : undefined
    const alreadyUsedOnceAbility = pendingPlayer
      ? hasPlayerUsedOnceAbility(
          match,
          sessionPhaseId,
          pendingPlayer.id,
          sessionEditingEventId,
          activePhasePlayers,
        )
      : false
    const usedOnceByRoleId = new Map<string, boolean>()
    if (pendingPlayer && !sessionEditingEventId) {
      const nightView =
        nightViewState && sessionPhaseId === defaultPhaseId
          ? nightViewState
          : computeTableNightViewState({
              match,
              phase: activePhaseObj,
              players: activePhasePlayers,
              liveStatusSync: effectiveLiveStatusSync,
              customQuickActionsByRoleId,
              timeline,
            })
      for (const s of [
        ...(nightView.firstSlotsByPlayerId.get(pendingPlayer.id) ?? []),
        ...(nightView.otherSlotsByPlayerId.get(pendingPlayer.id) ?? []),
      ]) {
        if (s.isOncePerGame) {
          usedOnceByRoleId.set(s.roleId, s.exhausted)
        }
      }
    }
    const usedCustomQuickActionIds = pendingPlayer
      ? collectUsedCustomQuickActionIds(
          match,
          sessionPhaseId,
          pendingPlayer.id,
          sessionEditingEventId,
        )
      : undefined
    const isCollectionScript =
      match.script.meta?.category === 'collection' ||
      (match.script.origin.kind === 'official-library' &&
        match.script.origin.editionId === 'all-roles')
    const jinxScopeRoles = isCollectionScript
      ? activePhasePlayers.flatMap((seat) => {
          const { mainRole, overrideRole } = resolveSeatRoles(
            seat,
            match.script.roles,
            locale,
          )
          const list: RoleDef[] = []
          if (mainRole) list.push(mainRole)
          if (overrideRole) list.push(overrideRole)
          return list
        })
      : match.script.roles
    return inferPlayerAbilitySuggestionReport(
      pendingPlayerEffectiveRole,
      pendingPlayerGainedRoles,
      {
        recentExecutedPlayerId,
        recentExecutedPlayerName: recentExecutedPlayer?.name,
        phaseKind: activePhaseObj?.kind,
        phaseIndex: activePhaseObj?.index,
        actorDead: actorStatus?.dead,
        actorAlignment: pendingPlayer?.alignment,
        actorConditions: actorStatus?.conditions,
        actorOverrideRoleName: pendingPlayerResolved?.overrideRole?.name,
        alreadyUsedOnceAbility,
        usedOnceByRoleId: usedOnceByRoleId.size > 0 ? usedOnceByRoleId : undefined,
        fangGuJumpUsed: fangGuJumpState.used,
        customQuickActionsByRoleId,
        usedCustomQuickActionIds,
        focusRoleId: sessionFocusAbilityRoleId,
        scriptRoles: jinxScopeRoles,
        locale,
      },
    )
  }, [
    pendingPlayerEffectiveRole,
    pendingPlayerGainedRoles,
    pendingPlayer,
    pendingPlayerResolved,
    effectiveLiveStatusSync,
    nightViewState,
    defaultPhaseId,
    activePhaseObj,
    match,
    timeline,
    fangGuJumpState.used,
    customQuickActionsByRoleId,
    sessionPhaseId,
    sessionEditingEventId,
    sessionFocusAbilityRoleId,
    activePhasePlayers,
    locale,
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
    return computeRoleTruthHint(
      {
        match,
        phase: activePhaseObj,
        actorPlayer: pendingPlayer,
        actorRole: pendingPlayerEffectiveRole,
        allPlayers: activePhasePlayers,
        liveStatusSync: effectiveLiveStatusSync,
        selectedTargetIds,
      },
      locale,
    )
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
    locale,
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
      customQuickActionsByRoleId,
      locale,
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
    customQuickActionsByRoleId,
    locale,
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

  const canonicalAbilityText = useMemo(() => {
    if (!pendingPlayerEffectiveRole) return pendingAbilityReport.abilityText
    return (
      lookupWikiRole(pendingPlayerEffectiveRole, 'zh-CN')?.ability ??
      pendingAbilityReport.abilityText
    )
  }, [pendingPlayerEffectiveRole, pendingAbilityReport.abilityText])

  const roleQuickNotes = useMemo(
    () => inferRoleQuickNotes(canonicalAbilityText, locale),
    [canonicalAbilityText, locale],
  )

  const effectiveSuggestedNumberSuffix =
    state.abilityChain.suggestedNumberSuffix ?? roleQuickNotes.numberSuffix ?? null

  const learnNumberSuffixChips = useMemo(
    () =>
      prioritizePresets(
        getLearnNumberSuffixPresets(locale),
        effectiveSuggestedNumberSuffix,
      ),
    [effectiveSuggestedNumberSuffix, locale],
  )

  const quickNotePresets = useMemo<ComposerQuickNotePresets>(
    () => ({
      suggestedNumberSuffix: effectiveSuggestedNumberSuffix,
      yesNo: prioritizePresets(
        getLearnYesNoNotePresets(locale),
        roleQuickNotes.yesNoNote,
      ),
      yesNoSuggested: roleQuickNotes.yesNoNote ?? null,
      learnPlayers: prioritizePresets(
        getLearnPlayersNotePresets(locale),
        roleQuickNotes.learnPlayersNote,
      ),
      learnPlayersSuggested: roleQuickNotes.learnPlayersNote ?? null,
      learnRoles: prioritizePresets(
        getLearnRolesNotePresets(locale),
        roleQuickNotes.learnRolesNote,
      ),
      learnRolesSuggested: roleQuickNotes.learnRolesNote ?? null,
      choose: prioritizePresets(
        getChooseNotePresets(locale),
        roleQuickNotes.chooseNote,
      ),
      chooseSuggested: roleQuickNotes.chooseNote ?? null,
    }),
    [effectiveSuggestedNumberSuffix, roleQuickNotes, locale],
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

  const scriptGlobalQuickActionReport = useMemo(() => {
    const actions =
      customQuickActionsByRoleId?.[SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID] ?? []
    const usedIds = sessionPhaseId
      ? collectUsedScriptGlobalQuickActionIds(
          match,
          sessionPhaseId,
          sessionEditingEventId,
        )
      : undefined
    return buildScriptGlobalQuickActionSuggestions(
      actions,
      {
        phaseKind: activePhaseObj?.kind,
        phaseIndex: activePhaseObj?.index,
        usedCustomQuickActionIds: usedIds,
        locale,
      },
      locale,
    )
  }, [
    customQuickActionsByRoleId,
    sessionPhaseId,
    sessionEditingEventId,
    match,
    activePhaseObj,
    locale,
  ])

  const pendingGroupId = state.pending.pendingGroupId
  const pendingStorytellerAbilityRoleId =
    state.pending.pendingStorytellerAbilityRoleId
  const storytellerAbilityContext = useMemo<StorytellerAbilityContext | null>(() => {
    if (
      !state.session ||
      pendingGroupId !== 'storyteller' ||
      !pendingStorytellerAbilityRoleId
    ) {
      return null
    }
    const role = match.script.roles.find(
      (r) => r.id === pendingStorytellerAbilityRoleId,
    )
    if (!role) return null
    const recentExecutedPlayerId = findRecentExecutedPlayerId(
      match,
      state.session.phaseId,
      activePhasePlayers,
    )
    const recentExecutedPlayer = recentExecutedPlayerId
      ? activePhasePlayers.find((p) => p.id === recentExecutedPlayerId)
      : undefined
    const report = inferAbilitySuggestionReport(role, {
      recentExecutedPlayerId,
      recentExecutedPlayerName: recentExecutedPlayer?.name,
      customQuickActionsByRoleId,
      locale,
    })
    return {
      role,
      actorLabel: getGroupEntity('storyteller', locale).label,
      report,
    }
  }, [
    state.session,
    pendingGroupId,
    pendingStorytellerAbilityRoleId,
    match,
    activePhasePlayers,
    customQuickActionsByRoleId,
    locale,
  ])
  const pendingGroupQuickActions = useMemo(
    () =>
      pendingGroupId
        ? lookupCustomQuickActionsForGroup(pendingGroupId, customQuickActionsByRoleId)
        : [],
    [pendingGroupId, customQuickActionsByRoleId],
  )
  const pendingGroupQuickActionReport = useMemo(() => {
    if (!pendingGroupId || pendingGroupQuickActions.length === 0) {
      return { primarySuggestions: [], secondarySuggestions: [] }
    }
    const usedIds = sessionPhaseId
      ? collectUsedGroupQuickActionIds(
          match,
          sessionPhaseId,
          pendingGroupId,
          sessionEditingEventId,
        )
      : undefined
    return buildGroupQuickActionSuggestions(
      pendingGroupQuickActions,
      {
        phaseKind: activePhaseObj?.kind,
        phaseIndex: activePhaseObj?.index,
        usedCustomQuickActionIds: usedIds,
        locale,
      },
      locale,
    )
  }, [
    pendingGroupId,
    pendingGroupQuickActions,
    sessionPhaseId,
    sessionEditingEventId,
    match,
    activePhaseObj,
    locale,
  ])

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
    storytellerAbilityContext,
    scriptGlobalQuickActionReport,
    pendingGroupQuickActionReport,
    pendingGroupQuickActionsCount: pendingGroupQuickActions.length,
    fangGuJumpState,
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
