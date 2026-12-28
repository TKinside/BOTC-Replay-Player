import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  Match,
  Phase,
  ScriptCustomRoleActionsMap,
} from '@/domain'
import type { AppLocale } from '@/i18n'
import {
  computeRoleTruthHint,
  type AbilityTruthHint,
} from '@/lib/abilityTruthHelper'
import {
  applyTruthPrefillToDraft,
  buildGuidedHudSyncState,
  buildGuidedItemForAnyPlayer,
  buildGuidedItemForPlayer,
  buildGuidedPhaseQueue,
  classifySuggestionSlotMeta,
  composeGuidedActionOutput,
  createInitialGuidedDraft,
  findNextPriorityUnsettledPlayerId,
  formatTruthPrefillLabel,
  parseGuidedPlayerReply,
  resolveGuidedPromptRecipientIds,
  type BridgeMissingInfoCard,
  type BridgePendingCard,
  type BridgeSeatOccupancyEntry,
  type BridgeSyncReviewActionId,
  type BridgeSyncReviewItem,
  type GrimoireBridgeStChatMessageEvent,
  type GuidedActionDraft,
  type GuidedActionOutput,
  type GuidedActionSlotMeta,
  type GuidedHudCommand,
  type GuidedHudSyncState,
  type GuidedQueueItem,
  type LiveBridgeEventInput,
  type LiveBridgeSyncMode,
} from '@/lib/liveBridge'
import { deriveLivePlayerStatuses } from '@/lib/playerStatusSync'
import {
  derivePlayerTimeline,
  type EffectivePlayer,
} from '@/lib/playerTimeline'
import {
  liveBridgeController,
  type DirectSendChatParams,
  type DirectSendChatResult,
} from './useLiveBridgeSession'

export interface UseGuidedBridgeConsoleOptions {
  enabled: boolean
  match: Match | null
  activePhase: Phase | undefined
  connected: boolean
  directConnected: boolean
  passivePendingCount: number
  syncMode?: LiveBridgeSyncMode
  seatOccupancyByPlayerId?: Readonly<Record<string, BridgeSeatOccupancyEntry>>
  syncReviewItems?: readonly BridgeSyncReviewItem[]
  passiveChatCards?: readonly BridgePendingCard[]
  missingNightInfoCards?: readonly BridgeMissingInfoCard[]
  unsavedScriptName?: string | null
  locale: AppLocale
  customQuickActionsByRoleId?: ScriptCustomRoleActionsMap
  onRecordEvent: (input: LiveBridgeEventInput, phaseId: string) => Promise<void>
  onSetSyncMode?: (mode: LiveBridgeSyncMode, manual?: boolean) => void
  onResolveSyncReview?: (
    itemId: string,
    action: BridgeSyncReviewActionId,
  ) => Promise<void> | void
  onCommitPassiveChat?: (cardId: string) => Promise<void> | void
  onDismissPassiveChat?: (cardId: string) => void
  onCommitMissingInfoCard?: (card: BridgeMissingInfoCard) => Promise<void>
  onSaveScriptToLibrary?: () => Promise<void>
  onSetMatchTitle?: (title: string) => Promise<void>
  onAddFreeLog?: (text: string, phaseId?: string) => Promise<void>
  onEditLog?: (eventId: string, text: string) => Promise<void>
  onDeleteLog?: (eventId: string) => Promise<void>
  onSetOutcome?: (value: 'good' | 'evil' | 'draw' | 'auto') => Promise<void>
  onAdvancePhase?: () => Promise<void>
  onSendNight1Setup?: (
    setupKind: 'bluffs' | 'minion_info' | 'demon_info',
    sendChat: boolean,
  ) => Promise<void>
  sendDirectChat: (params: DirectSendChatParams) => Promise<DirectSendChatResult>
  publishHudState: (state: GuidedHudSyncState | null) => void
  registerHudCommandHandler: (
    handler: (command: GuidedHudCommand) => void,
  ) => () => void
}

export interface GuidedBridgeConsoleState {
  queue: readonly GuidedQueueItem[]
  players: readonly EffectivePlayer[]
  selectedPlayerId: string | null
  activeItem: GuidedQueueItem | null
  activeDraft: GuidedActionDraft | null
  activeSlotMeta: GuidedActionSlotMeta | null
  activeTruthHint: AbilityTruthHint | null
  activeOutput: GuidedActionOutput | null
  truthPrefillLabel: string | undefined
  waitingPlayerIds: ReadonlySet<string>
  sendingPrompt: boolean
  committing: boolean
  hudSyncState: GuidedHudSyncState | null
  executeGuidedCommand: (command: GuidedHudCommand) => void
  handleIncomingChatForGuided: (
    ev: GrimoireBridgeStChatMessageEvent,
  ) => { consumed: boolean }
}

function matchPlayerForGuidedChat(
  ev: GrimoireBridgeStChatMessageEvent,
  players: readonly EffectivePlayer[],
): EffectivePlayer | undefined {
  const byId = players.find((p) => p.id === ev.playerId)
  if (byId) return byId
  if (
    typeof ev.seatIndex === 'number' &&
    Number.isInteger(ev.seatIndex) &&
    ev.seatIndex >= 0
  ) {
    const bySeat = players.find((p) => p.seatIndex === ev.seatIndex)
    if (bySeat) return bySeat
  }
  const cleanName = ev.playerName.trim().toLowerCase()
  if (cleanName) {
    const byName = players.find(
      (p) => p.name.trim().toLowerCase() === cleanName,
    )
    if (byName) return byName
  }
  return undefined
}

function findNextUnsettledPlayerId(
  queue: readonly GuidedQueueItem[],
  currentPlayerId: string | null,
  justSettledId?: string,
): string | null {
  if (queue.length === 0) return null
  const isUnsettled = (item: GuidedQueueItem) =>
    !item.settled && item.playerId !== justSettledId
  const curIdx = currentPlayerId
    ? queue.findIndex((item) => item.playerId === currentPlayerId)
    : -1
  if (curIdx >= 0) {
    for (let offset = 1; offset <= queue.length; offset++) {
      const candidate = queue[(curIdx + offset) % queue.length]!
      if (isUnsettled(candidate)) return candidate.playerId
    }
  }
  const firstUnsettled = queue.find(isUnsettled)
  if (firstUnsettled) return firstUnsettled.playerId
  if (curIdx >= 0) {
    return queue[(curIdx + 1) % queue.length]!.playerId
  }
  return queue[0]!.playerId
}

export function useGuidedBridgeConsole(
  options: UseGuidedBridgeConsoleOptions,
): GuidedBridgeConsoleState {
  const {
    enabled,
    match,
    activePhase,
    connected,
    directConnected,
    passivePendingCount,
    syncMode = 'live_recording',
    seatOccupancyByPlayerId,
    syncReviewItems,
    passiveChatCards,
    missingNightInfoCards,
    unsavedScriptName,
    locale,
    customQuickActionsByRoleId,
    onRecordEvent,
    onSetSyncMode,
    onResolveSyncReview,
    onCommitPassiveChat,
    onDismissPassiveChat,
    onCommitMissingInfoCard,
    onSaveScriptToLibrary,
    onSetMatchTitle,
    onAddFreeLog,
    onEditLog,
    onDeleteLog,
    onSetOutcome,
    onAdvancePhase,
    onSendNight1Setup,
    sendDirectChat,
    publishHudState,
    registerHudCommandHandler,
  } = options

  const scopeKey = match && activePhase ? `${match.id}:${activePhase.id}` : ''
  const [prevScopeKey, setPrevScopeKey] = useState(scopeKey)
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null)
  const [adHocPlayerId, setAdHocPlayerId] = useState<string | null>(null)
  const [draftsByPlayerId, setDraftsByPlayerId] = useState<
    Record<string, GuidedActionDraft>
  >({})
  const [waitingPlayerIds, setWaitingPlayerIds] = useState<Set<string>>(
    () => new Set(),
  )
  const [localSettledIds, setLocalSettledIds] = useState<Set<string>>(
    () => new Set(),
  )
  const [sendingPrompt, setSendingPrompt] = useState(false)
  const [committing, setCommitting] = useState(false)
  const localSeqRef = useRef(-1)

  if (prevScopeKey !== scopeKey) {
    setPrevScopeKey(scopeKey)
    setSelectedPlayerId(null)
    setAdHocPlayerId(null)
    setDraftsByPlayerId({})
    setWaitingPlayerIds(new Set())
    setLocalSettledIds(new Set())
    setSendingPrompt(false)
    setCommitting(false)
  }

  const timeline = useMemo(
    () => (match ? derivePlayerTimeline(match) : null),
    [match],
  )
  const players = useMemo(
    () => timeline?.latestPlayers ?? [],
    [timeline],
  )
  const liveStatusSync = useMemo(
    () => (match ? deriveLivePlayerStatuses(match) : undefined),
    [match],
  )

  const settledPlayerIds = useMemo(() => {
    const merged = new Set<string>(localSettledIds)
    if (activePhase) {
      for (const id of liveBridgeController.getSettledPlayerIds(activePhase.id)) {
        merged.add(id)
      }
    }
    return merged
  }, [activePhase, localSettledIds])

  const queue = useMemo<GuidedQueueItem[]>(() => {
    if (!enabled || !match || !activePhase) return []
    return buildGuidedPhaseQueue(match, activePhase, {
      players,
      liveStatusSync,
      settledPlayerIds,
      waitingPlayerIds,
      customQuickActionsByRoleId,
      locale,
    })
  }, [
    enabled,
    match,
    activePhase,
    players,
    liveStatusSync,
    settledPlayerIds,
    waitingPlayerIds,
    customQuickActionsByRoleId,
    locale,
  ])

  const effectiveSelectedPlayerId = useMemo(() => {
    if (adHocPlayerId && players.some((p) => p.id === adHocPlayerId)) {
      return adHocPlayerId
    }
    if (
      selectedPlayerId &&
      players.some((p) => p.id === selectedPlayerId)
    ) {
      return selectedPlayerId
    }
    const prioritized = findNextPriorityUnsettledPlayerId(
      queue,
      null,
      seatOccupancyByPlayerId,
    )
    return prioritized ?? queue[0]?.playerId ?? null
  }, [adHocPlayerId, selectedPlayerId, players, queue, seatOccupancyByPlayerId])

  const activeItem = useMemo<GuidedQueueItem | null>(() => {
    if (!enabled || !match || !activePhase || !effectiveSelectedPlayerId) {
      return null
    }
    const inQueue = queue.find((q) => q.playerId === effectiveSelectedPlayerId)
    if (inQueue) return inQueue
    const seated = players.find((p) => p.id === effectiveSelectedPlayerId)
    if (!seated) return null
    return buildGuidedItemForAnyPlayer(match, activePhase, seated, {
      players,
      liveStatusSync,
      settledPlayerIds,
      waitingPlayerIds,
      customQuickActionsByRoleId,
      locale,
    })
  }, [
    enabled,
    match,
    activePhase,
    effectiveSelectedPlayerId,
    queue,
    players,
    liveStatusSync,
    settledPlayerIds,
    waitingPlayerIds,
    customQuickActionsByRoleId,
    locale,
  ])

  const activeDraft = useMemo<GuidedActionDraft | null>(() => {
    if (!activeItem) return null
    return (
      draftsByPlayerId[activeItem.playerId] ??
      createInitialGuidedDraft(activeItem, locale)
    )
  }, [activeItem, draftsByPlayerId, locale])

  const activeSlotMeta = useMemo<GuidedActionSlotMeta | null>(() => {
    if (!activeItem || !activeDraft) return null
    const suggestion =
      activeItem.suggestions.find((s) => s.id === activeDraft.actionId) ??
      activeItem.suggestions[0]
    if (!suggestion) return null
    return (
      activeItem.slotMetaByActionId[suggestion.id] ??
      classifySuggestionSlotMeta(suggestion, locale)
    )
  }, [activeItem, activeDraft, locale])

  const activeTruthHint = useMemo<AbilityTruthHint | null>(() => {
    if (!match || !activePhase || !activeItem || !activeDraft) return null
    if (activeItem.roleId === '__unassigned__') return null
    return computeRoleTruthHint(
      {
        match,
        phase: activePhase,
        actorPlayer: activeItem.player,
        actorRole: activeItem.role,
        allPlayers: players,
        liveStatusSync,
        ...(activeDraft.selectedTargetIds.length > 0
          ? { selectedTargetIds: activeDraft.selectedTargetIds }
          : {}),
        locale,
      },
      locale,
    )
  }, [
    match,
    activePhase,
    activeItem,
    activeDraft,
    players,
    liveStatusSync,
    locale,
  ])

  const activeOutput = useMemo<GuidedActionOutput | null>(() => {
    if (!match || !activePhase || !activeItem || !activeDraft) return null
    return composeGuidedActionOutput({
      match,
      phase: activePhase,
      item: activeItem,
      draft: activeDraft,
      players,
      liveStatusSync,
      locale,
    })
  }, [
    match,
    activePhase,
    activeItem,
    activeDraft,
    players,
    liveStatusSync,
    locale,
  ])

  const truthPrefillLabel = useMemo(() => {
    if (!match || !activeTruthHint?.prefill) return undefined
    return formatTruthPrefillLabel(
      activeTruthHint.prefill,
      match.script.roles,
      players,
      locale,
    )
  }, [match, activeTruthHint, players, locale])

  const hudSyncState = useMemo<GuidedHudSyncState | null>(() => {
    if (!enabled || !match || !activePhase) return null
    return buildGuidedHudSyncState({
      match,
      phase: activePhase,
      queue,
      activeItem,
      activeDraft,
      connected,
      directConnected,
      passivePendingCount,
      syncMode,
      seatOccupancyByPlayerId,
      syncReviewItems,
      passiveChatCards,
      missingNightInfoCards,
      unsavedScriptName,
      waitingPlayerIds,
      players,
      liveStatusSync,
      locale,
    })
  }, [
    enabled,
    match,
    activePhase,
    queue,
    activeItem,
    activeDraft,
    connected,
    directConnected,
    passivePendingCount,
    syncMode,
    seatOccupancyByPlayerId,
    syncReviewItems,
    passiveChatCards,
    missingNightInfoCards,
    unsavedScriptName,
    waitingPlayerIds,
    players,
    liveStatusSync,
    locale,
  ])

  // Keep latest state in a ref for async chat/command callbacks without stale closures
  const latestRef = useRef({
    enabled,
    match,
    activePhase,
    players,
    liveStatusSync,
    queue,
    settledPlayerIds,
    waitingPlayerIds,
    seatOccupancyByPlayerId,
    adHocPlayerId,
    customQuickActionsByRoleId,
    locale,
    directConnected,
    effectiveSelectedPlayerId,
    activeItem,
    activeDraft,
    activeSlotMeta,
    activeTruthHint,
    draftsByPlayerId,
    sendingPrompt,
    committing,
    missingNightInfoCards,
    onSetSyncMode,
    onResolveSyncReview,
    onCommitPassiveChat,
    onDismissPassiveChat,
    onCommitMissingInfoCard,
    onSaveScriptToLibrary,
    onSetMatchTitle,
    onAddFreeLog,
    onEditLog,
    onDeleteLog,
    onSetOutcome,
    onAdvancePhase,
    onSendNight1Setup,
  })

  useEffect(() => {
    latestRef.current = {
      enabled,
      match,
      activePhase,
      players,
      liveStatusSync,
      queue,
      settledPlayerIds,
      waitingPlayerIds,
      seatOccupancyByPlayerId,
      adHocPlayerId,
      customQuickActionsByRoleId,
      locale,
      directConnected,
      effectiveSelectedPlayerId,
      activeItem,
      activeDraft,
      activeSlotMeta,
      activeTruthHint,
      draftsByPlayerId,
      sendingPrompt,
      committing,
      missingNightInfoCards,
      onSetSyncMode,
      onResolveSyncReview,
      onCommitPassiveChat,
      onDismissPassiveChat,
      onCommitMissingInfoCard,
      onSaveScriptToLibrary,
      onSetMatchTitle,
      onAddFreeLog,
      onEditLog,
      onDeleteLog,
      onSetOutcome,
      onAdvancePhase,
      onSendNight1Setup,
    }
  })

  // Publish compact HUD sync state whenever state changes
  useEffect(() => {
    if (!enabled || !connected || !hudSyncState) {
      publishHudState(null)
      return
    }
    publishHudState(hudSyncState)
  }, [enabled, connected, hudSyncState, publishHudState])

  useEffect(() => {
    return () => {
      publishHudState(null)
    }
  }, [publishHudState])

  const updateDraftForPlayer = useCallback(
    (
      item: GuidedQueueItem,
      updater: (current: GuidedActionDraft) => GuidedActionDraft,
    ) => {
      setDraftsByPlayerId((prev) => {
        const cur =
          prev[item.playerId] ?? createInitialGuidedDraft(item, locale)
        return {
          ...prev,
          [item.playerId]: updater(cur),
        }
      })
    },
    [locale],
  )

  const handleIncomingChatForGuided = useCallback(
    (ev: GrimoireBridgeStChatMessageEvent): { consumed: boolean } => {
      const cur = latestRef.current
      if (!cur.enabled || !cur.match || !cur.activePhase) {
        return { consumed: false }
      }
      const matched = matchPlayerForGuidedChat(ev, cur.players)

      // 1. Outbound Guided Console echo: absorb into open transcript & prevent passive inbox duplication
      if (ev.origin === 'guided_console') {
        if (
          matched &&
          (cur.draftsByPlayerId[matched.id] ||
            cur.effectiveSelectedPlayerId === matched.id)
        ) {
          const item =
            cur.queue.find((q) => q.playerId === matched.id) ??
            buildGuidedItemForPlayer(cur.match, cur.activePhase, matched, {
              players: cur.players,
              liveStatusSync: cur.liveStatusSync,
              settledPlayerIds: cur.settledPlayerIds,
              waitingPlayerIds: cur.waitingPlayerIds,
              customQuickActionsByRoleId: cur.customQuickActionsByRoleId,
              locale: cur.locale,
            })
          updateDraftForPlayer(item, (draft) => {
            if (draft.transcript.some((t) => t.seq === ev.seq)) {
              return draft
            }
            const optimisticIdx = draft.transcript.findIndex(
              (t) =>
                t.seq < 0 &&
                t.direction === 'st_to_player' &&
                t.text.trim() === ev.text.trim(),
            )
            const nextTranscript = [...draft.transcript]
            const entry = {
              seq: ev.seq,
              direction: 'st_to_player' as const,
              senderName: ev.senderName,
              text: ev.text,
            }
            if (optimisticIdx >= 0) {
              nextTranscript[optimisticIdx] = entry
            } else {
              nextTranscript.push(entry)
            }
            return { ...draft, transcript: nextTranscript }
          })
        }
        return { consumed: true }
      }

      // 2. Player reply matching an open draft, waiting actor, currently selected actor,
      //    or a cross-seat prompt recipient for the active item (e.g. Demon replying to Barber swap)
      if (ev.direction === 'player_to_st' && matched) {
        let routedItem: GuidedQueueItem | undefined
        const curActive = cur.activeItem
        if (curActive && cur.activeDraft) {
          const activeSuggestion =
            curActive.suggestions.find((s) => s.id === cur.activeDraft!.actionId) ??
            curActive.suggestions[0]
          const promptRecIds = activeSuggestion
            ? resolveGuidedPromptRecipientIds(
                curActive,
                activeSuggestion,
                cur.players,
                cur.match.script.roles,
                cur.locale,
              )
            : undefined
          if (promptRecIds?.includes(matched.id)) {
            routedItem = curActive
          }
        }

        const hasDraft = Boolean(cur.draftsByPlayerId[matched.id])
        const isWaiting = cur.waitingPlayerIds.has(matched.id)
        const isSelected = cur.effectiveSelectedPlayerId === matched.id
        if (!routedItem && !hasDraft && !isWaiting && !isSelected) {
          return { consumed: false }
        }

        const item =
          routedItem ??
          cur.queue.find((q) => q.playerId === matched.id) ??
          buildGuidedItemForPlayer(cur.match, cur.activePhase, matched, {
            players: cur.players,
            liveStatusSync: cur.liveStatusSync,
            settledPlayerIds: cur.settledPlayerIds,
            waitingPlayerIds: cur.waitingPlayerIds,
            customQuickActionsByRoleId: cur.customQuickActionsByRoleId,
            locale: cur.locale,
          })

        const existingDraft =
          cur.draftsByPlayerId[item.playerId] ??
          createInitialGuidedDraft(item, cur.locale)
        const suggestion =
          item.suggestions.find((s) => s.id === existingDraft.actionId) ??
          item.suggestions[0]
        const slotMeta = suggestion
          ? (item.slotMetaByActionId[suggestion.id] ??
            classifySuggestionSlotMeta(suggestion, cur.locale))
          : {
              archetype: 'free_text' as const,
              expectPlayerCount: 0,
              needsRole: false,
              needsYesNo: false,
              needsNumber: false,
              needsAlignment: false,
            }

        const parsed = parseGuidedPlayerReply(ev.text, {
          players: cur.players,
          roles: cur.match.script.roles,
          slotMeta,
          locale: cur.locale,
        })

        updateDraftForPlayer(item, (draft) => {
          const alreadyHasSeq = draft.transcript.some((t) => t.seq === ev.seq)
          const parsedNote =
            parsed.kind === 'decline'
              ? parsed.note
              : parsed.kind === 'slots'
                ? parsed.parsedNote
                : undefined
          const nextTranscript = alreadyHasSeq
            ? draft.transcript
            : [
                ...draft.transcript,
                {
                  seq: ev.seq,
                  direction: 'player_to_st' as const,
                  senderName: ev.senderName,
                  text: ev.text,
                  ...(parsedNote ? { parsedNote } : {}),
                },
              ]

          if (parsed.kind === 'chatter') {
            return {
              ...draft,
              transcript: nextTranscript,
            }
          }

          if (parsed.kind === 'decline') {
            return {
              ...draft,
              declined: true,
              waitingForReply: false,
              playerReplyEdited: false,
              transcript: nextTranscript,
              lastFeedback: parsed.note,
              lastError: undefined,
            }
          }

          let nextTargets = draft.selectedTargetIds
          if (parsed.targetPlayerIds && parsed.targetPlayerIds.length > 0) {
            if (parsed.overwrite || slotMeta.expectPlayerCount <= 1) {
              nextTargets =
                slotMeta.expectPlayerCount > 0
                  ? parsed.targetPlayerIds.slice(0, slotMeta.expectPlayerCount)
                  : [...parsed.targetPlayerIds]
            } else {
              const merged = [...draft.selectedTargetIds]
              for (const pid of parsed.targetPlayerIds) {
                if (!merged.includes(pid)) merged.push(pid)
              }
              nextTargets =
                merged.length > slotMeta.expectPlayerCount
                  ? merged.slice(-slotMeta.expectPlayerCount)
                  : merged
            }
          }

          return {
            ...draft,
            declined: false,
            waitingForReply: false,
            selectedTargetIds: nextTargets,
            ...(parsed.roleId ? { selectedRoleId: parsed.roleId } : {}),
            ...(parsed.yesNo ? { yesNo: parsed.yesNo } : {}),
            ...(parsed.numberValue !== undefined
              ? { numberValue: parsed.numberValue }
              : {}),
            ...(parsed.alignment ? { alignment: parsed.alignment } : {}),
            ...(parsed.choiceValue ? { choiceValue: parsed.choiceValue } : {}),
            ...(parsed.freeText !== undefined
              ? { freeText: parsed.freeText }
              : {}),
            playerReplyEdited: false,
            transcript: nextTranscript,
            lastFeedback: parsed.parsedNote,
            lastError: undefined,
          }
        })

        if (parsed.kind !== 'chatter') {
          setWaitingPlayerIds((prev) => {
            if (!prev.has(matched.id)) return prev
            const next = new Set(prev)
            next.delete(matched.id)
            return next
          })
        }

        return { consumed: true }
      }

      return { consumed: false }
    },
    [updateDraftForPlayer],
  )

  const executeGuidedCommand = useCallback(
    (command: GuidedHudCommand) => {
      const cur = latestRef.current
      if (!cur.enabled || !cur.match || !cur.activePhase) return

      if (command.kind === 'set_sync_mode') {
        cur.onSetSyncMode?.(command.mode, true)
        return
      }

      if (command.kind === 'resolve_sync_review') {
        void cur.onResolveSyncReview?.(command.itemId, command.action)
        return
      }

      if (command.kind === 'commit_passive_chat') {
        void cur.onCommitPassiveChat?.(command.cardId)
        return
      }

      if (command.kind === 'dismiss_passive_chat') {
        cur.onDismissPassiveChat?.(command.cardId)
        return
      }

      if (command.kind === 'commit_missing_info') {
        const card = cur.missingNightInfoCards?.find(
          (c) => c.id === command.cardId,
        )
        if (card) {
          void cur.onCommitMissingInfoCard?.(card)
        }
        return
      }

      if (command.kind === 'save_script_to_library') {
        void cur.onSaveScriptToLibrary?.()
        return
      }

      if (command.kind === 'set_match_title') {
        void cur.onSetMatchTitle?.(command.title)
        return
      }

      if (command.kind === 'add_free_log') {
        const trimmed = command.text.trim()
        if (trimmed) {
          void cur.onAddFreeLog?.(trimmed, command.phaseId)
        }
        return
      }

      if (command.kind === 'edit_log') {
        const trimmed = command.text.trim()
        if (command.eventId && trimmed) {
          void cur.onEditLog?.(command.eventId, trimmed)
        }
        return
      }

      if (command.kind === 'delete_log') {
        if (command.eventId) {
          void cur.onDeleteLog?.(command.eventId)
        }
        return
      }

      if (command.kind === 'set_outcome') {
        void cur.onSetOutcome?.(command.value)
        return
      }

      if (command.kind === 'advance_phase') {
        void cur.onAdvancePhase?.()
        return
      }

      if (command.kind === 'send_night1_setup') {
        void cur.onSendNight1Setup?.(command.setupKind, command.sendChat)
        return
      }

      if (command.kind === 'select_any_seat') {
        if (!cur.players.some((p) => p.id === command.playerId)) return
        const inQueue = cur.queue.some((q) => q.playerId === command.playerId)
        setAdHocPlayerId(inQueue ? null : command.playerId)
        setSelectedPlayerId(command.playerId)
        return
      }

      if (command.kind === 'select_actor') {
        if (!cur.players.some((p) => p.id === command.playerId)) return
        const inQueue = cur.queue.some((q) => q.playerId === command.playerId)
        if (inQueue) {
          setAdHocPlayerId(null)
        }
        setSelectedPlayerId(command.playerId)
        return
      }

      if (command.kind === 'next_unsettled') {
        const nextId =
          findNextPriorityUnsettledPlayerId(
            cur.queue,
            cur.effectiveSelectedPlayerId,
            cur.seatOccupancyByPlayerId,
          ) ??
          findNextUnsettledPlayerId(cur.queue, cur.effectiveSelectedPlayerId)
        if (nextId) {
          setAdHocPlayerId(null)
          setSelectedPlayerId(nextId)
        }
        return
      }

      const item = cur.activeItem
      const draft = cur.activeDraft
      const slotMeta = cur.activeSlotMeta
      if (!item || !draft) return

      switch (command.kind) {
        case 'select_action': {
          const fresh = createInitialGuidedDraft(
            item,
            cur.locale,
            command.actionId,
          )
          updateDraftForPlayer(item, (prev) => ({
            ...fresh,
            transcript: prev.transcript,
          }))
          return
        }

        case 'set_prompt_text': {
          updateDraftForPlayer(item, (prev) => ({
            ...prev,
            promptText: command.text,
            lastError: undefined,
          }))
          return
        }

        case 'send_prompt': {
          if (cur.sendingPrompt) return
          const text = draft.promptText.trim()
          if (!text) return
          if (!cur.directConnected) {
            updateDraftForPlayer(item, (prev) => ({
              ...prev,
              lastError:
                cur.locale === 'en'
                  ? 'Connect via Same-Machine Extension first to send prompts.'
                  : '请先通过同机扩展直连魔典后再发送私聊询问。',
            }))
            return
          }
          setSendingPrompt(true)
          void (async () => {
            try {
              const suggestion =
                item.suggestions.find((s) => s.id === draft.actionId) ??
                item.suggestions[0]
              const promptRecIds = suggestion
                ? resolveGuidedPromptRecipientIds(
                    item,
                    suggestion,
                    cur.players,
                    cur.match!.script.roles,
                    cur.locale,
                  )
                : undefined
              const targetIds =
                promptRecIds && promptRecIds.length > 0
                  ? promptRecIds
                  : [item.playerId]
              const seatedTargetIds = targetIds.filter(
                (id) => cur.seatOccupancyByPlayerId?.[id]?.isSeated !== false,
              )
              const finalTargetIds =
                targetIds.length > 1 && seatedTargetIds.length > 0
                  ? seatedTargetIds
                  : targetIds

              let totalWraithCount = 0
              for (const targetId of finalTargetIds) {
                const found = cur.players.find((p) => p.id === targetId)
                const res = await sendDirectChat({
                  seatIndex: found ? found.seatIndex : item.seatIndex,
                  playerId: found ? found.id : item.playerId,
                  playerName: found ? found.name : item.playerName,
                  text,
                })
                if (!res.ok) {
                  updateDraftForPlayer(item, (prev) => ({
                    ...prev,
                    lastError:
                      res.error ??
                      (cur.locale === 'en'
                        ? 'Failed to send prompt.'
                        : '发送私聊询问失败。'),
                  }))
                  return
                }
                totalWraithCount += res.wraithNotifiedCount ?? 0
              }
              const feedback =
                cur.locale === 'en'
                  ? totalWraithCount > 0
                    ? `Prompt sent (mirrored to ${totalWraithCount} Wraith)`
                    : 'Prompt sent to Grimoire chat'
                  : totalWraithCount > 0
                    ? `已发送至魔典私聊（同步抄送 ${totalWraithCount} 名亡魂）`
                    : '已发送至魔典私聊'
              const localSeq = localSeqRef.current--
              updateDraftForPlayer(item, (prev) => {
                const alreadyEchoed = prev.transcript.some(
                  (t) =>
                    t.direction === 'st_to_player' &&
                    t.text.trim() === text,
                )
                return {
                  ...prev,
                  promptSent: true,
                  waitingForReply: true,
                  lastFeedback: feedback,
                  lastError: undefined,
                  transcript: alreadyEchoed
                    ? prev.transcript
                    : [
                        ...prev.transcript,
                        {
                          seq: localSeq,
                          direction: 'st_to_player',
                          senderName:
                            cur.locale === 'en' ? 'Storyteller' : '说书人',
                          text,
                        },
                      ],
                }
              })
              setWaitingPlayerIds((prev) => {
                const next = new Set(prev)
                next.add(item.playerId)
                for (const tid of finalTargetIds) {
                  next.add(tid)
                }
                return next
              })
            } finally {
              setSendingPrompt(false)
            }
          })()
          return
        }

        case 'toggle_target': {
          const maxCount = slotMeta?.expectPlayerCount ?? 1
          const allowMulti = Boolean(slotMeta?.allowMultiTargets)
          updateDraftForPlayer(item, (prev) => {
            const exists = prev.selectedTargetIds.includes(command.playerId)
            let nextIds: string[]
            if (exists) {
              nextIds = prev.selectedTargetIds.filter(
                (id) => id !== command.playerId,
              )
            } else if (allowMulti) {
              nextIds = [...prev.selectedTargetIds, command.playerId]
            } else if (maxCount <= 1) {
              nextIds = [command.playerId]
            } else if (prev.selectedTargetIds.length >= maxCount) {
              nextIds = [...prev.selectedTargetIds.slice(1), command.playerId]
            } else {
              nextIds = [...prev.selectedTargetIds, command.playerId]
            }
            return {
              ...prev,
              declined: false,
              selectedTargetIds: nextIds,
              playerReplyEdited: false,
              lastError: undefined,
            }
          })
          return
        }

        case 'set_role': {
          updateDraftForPlayer(item, (prev) => ({
            ...prev,
            declined: false,
            selectedRoleId: command.roleId,
            selectedRoleIds: command.roleId ? [command.roleId] : [],
            playerReplyEdited: false,
            lastError: undefined,
          }))
          return
        }

        case 'toggle_role': {
          if (!command.roleId) return
          updateDraftForPlayer(item, (prev) => {
            const curIds =
              prev.selectedRoleIds && prev.selectedRoleIds.length > 0
                ? prev.selectedRoleIds
                : prev.selectedRoleId
                  ? [prev.selectedRoleId]
                  : []
            const exists = curIds.includes(command.roleId)
            const nextIds = exists
              ? curIds.filter((id) => id !== command.roleId)
              : [...curIds, command.roleId]
            return {
              ...prev,
              declined: false,
              selectedRoleIds: nextIds,
              selectedRoleId: nextIds[0] ?? '',
              playerReplyEdited: false,
              lastError: undefined,
            }
          })
          return
        }

        case 'set_yes_no': {
          updateDraftForPlayer(item, (prev) => ({
            ...prev,
            declined: false,
            yesNo: command.value,
            playerReplyEdited: false,
            lastError: undefined,
          }))
          return
        }

        case 'set_number': {
          updateDraftForPlayer(item, (prev) => ({
            ...prev,
            declined: false,
            numberValue: command.value,
            ...(command.suffix !== undefined
              ? { numberSuffix: command.suffix }
              : {}),
            playerReplyEdited: false,
            lastError: undefined,
          }))
          return
        }

        case 'set_alignment': {
          updateDraftForPlayer(item, (prev) => ({
            ...prev,
            declined: false,
            alignment: command.value,
            playerReplyEdited: false,
            lastError: undefined,
          }))
          return
        }

        case 'set_choice': {
          updateDraftForPlayer(item, (prev) => ({
            ...prev,
            declined: false,
            choiceValue: command.value,
            playerReplyEdited: false,
            lastError: undefined,
          }))
          return
        }

        case 'set_free_text': {
          updateDraftForPlayer(item, (prev) => ({
            ...prev,
            declined: false,
            freeText: command.text,
            playerReplyEdited: false,
            lastError: undefined,
          }))
          return
        }

        case 'toggle_declined': {
          updateDraftForPlayer(item, (prev) => ({
            ...prev,
            declined: command.declined,
            playerReplyEdited: false,
            lastError: undefined,
          }))
          return
        }

        case 'set_reply_text': {
          updateDraftForPlayer(item, (prev) => ({
            ...prev,
            playerReplyText: command.text,
            playerReplyEdited: true,
            lastError: undefined,
          }))
          return
        }

        case 'toggle_also_send_reply': {
          updateDraftForPlayer(item, (prev) => ({
            ...prev,
            alsoSendReply: command.enabled,
            alsoSendReplyEdited: true,
            lastError: undefined,
          }))
          return
        }

        case 'apply_truth_prefill': {
          const hint = cur.activeTruthHint
          if (!hint?.prefill) return
          updateDraftForPlayer(item, (prev) =>
            applyTruthPrefillToDraft(prev, hint),
          )
          return
        }

        case 'reset_actor': {
          setDraftsByPlayerId((prev) => ({
            ...prev,
            [item.playerId]: createInitialGuidedDraft(item, cur.locale),
          }))
          setWaitingPlayerIds((prev) => {
            if (!prev.has(item.playerId)) return prev
            const next = new Set(prev)
            next.delete(item.playerId)
            return next
          })
          return
        }

        case 'commit': {
          if (cur.committing) return
          const currentMatch = cur.match
          const currentPhase = cur.activePhase
          const output = composeGuidedActionOutput({
            match: currentMatch,
            phase: currentPhase,
            item,
            draft,
            players: cur.players,
            liveStatusSync: cur.liveStatusSync,
            locale: cur.locale,
          })
          if (!output.canCommit || !output.logText) {
            updateDraftForPlayer(item, (prev) => ({
              ...prev,
              lastError:
                cur.locale === 'en'
                  ? 'Complete required fields before committing.'
                  : '请先补全本条行动的必填选项后再写入日志。',
            }))
            return
          }

          const shouldSendChat =
            command.sendChat &&
            output.effectiveAlsoSendReply &&
            output.playerReplyText.trim().length > 0

          if (shouldSendChat && !cur.directConnected) {
            updateDraftForPlayer(item, (prev) => ({
              ...prev,
              lastError:
                cur.locale === 'en'
                  ? 'Direct extension not connected; use "Log Only" instead.'
                  : '未通过同机扩展直连魔典，无法代发私聊，可改点「仅写入日志」。',
            }))
            return
          }

          setCommitting(true)
          void (async () => {
            try {
              if (shouldSendChat) {
                const rawDeliveries =
                  output.replyMessages && output.replyMessages.length > 0
                    ? output.replyMessages
                    : (output.replyRecipientPlayerIds &&
                      output.replyRecipientPlayerIds.length > 0
                        ? output.replyRecipientPlayerIds
                        : [item.playerId]
                      ).map((playerId) => ({
                        playerId,
                        text: output.playerReplyText,
                      }))
                const seatedDeliveries = rawDeliveries.filter(
                  (d) => cur.seatOccupancyByPlayerId?.[d.playerId]?.isSeated !== false,
                )
                const deliveries =
                  rawDeliveries.length > 1 && seatedDeliveries.length > 0
                    ? seatedDeliveries
                    : rawDeliveries
                for (const delivery of deliveries) {
                  const found = cur.players.find((p) => p.id === delivery.playerId)
                  const res = await sendDirectChat({
                    seatIndex: found ? found.seatIndex : item.seatIndex,
                    playerId: found ? found.id : item.playerId,
                    playerName: found ? found.name : item.playerName,
                    text: delivery.text,
                  })
                  if (!res.ok) {
                    updateDraftForPlayer(item, (prev) => ({
                      ...prev,
                      lastError:
                        res.error ??
                        (cur.locale === 'en'
                          ? 'Failed to send reply; you may still click "Log Only".'
                          : '私聊发送失败，草稿已保留，可重试或改点「仅写入日志」。'),
                    }))
                    return
                  }
                }
              }

              await onRecordEvent(output.eventInput, currentPhase.id)
              if (output.statusApply.length > 0) {
                liveBridgeController.recordGuidedStatusCommit(
                  output.statusApply,
                  Date.now(),
                )
              }
              liveBridgeController.markPlayerSettled(
                currentPhase.id,
                item.playerId,
              )
              setLocalSettledIds((prev) => {
                const next = new Set(prev)
                next.add(item.playerId)
                return next
              })
              setWaitingPlayerIds((prev) => {
                if (!prev.has(item.playerId)) return prev
                const next = new Set(prev)
                next.delete(item.playerId)
                return next
              })
              updateDraftForPlayer(item, (prev) => ({
                ...prev,
                waitingForReply: false,
                lastError: undefined,
                lastFeedback:
                  cur.locale === 'en'
                    ? 'Committed to replay log'
                    : '已写入复盘日志',
              }))

              const nextSettled = new Set(cur.settledPlayerIds)
              nextSettled.add(item.playerId)
              const updatedQueue = cur.queue.map((q) => ({
                ...q,
                settled: nextSettled.has(q.playerId),
              }))
              const nextId = findNextPriorityUnsettledPlayerId(
                updatedQueue,
                item.playerId,
                cur.seatOccupancyByPlayerId,
              )
              if (nextId && nextId !== item.playerId) {
                setAdHocPlayerId(null)
                setSelectedPlayerId(nextId)
              }
            } catch (err) {
              updateDraftForPlayer(item, (prev) => ({
                ...prev,
                lastError: err instanceof Error ? err.message : String(err),
              }))
            } finally {
              setCommitting(false)
            }
          })()
          return
        }
      }
    },
    [onRecordEvent, sendDirectChat, updateDraftForPlayer],
  )

  // Listen to remote HUD commands from Floating HUD / Chrome Side Panel
  useEffect(() => {
    if (!enabled) return
    return registerHudCommandHandler((command) => {
      executeGuidedCommand(command)
    })
  }, [enabled, registerHudCommandHandler, executeGuidedCommand])

  return {
    queue,
    players,
    selectedPlayerId: effectiveSelectedPlayerId,
    activeItem,
    activeDraft,
    activeSlotMeta,
    activeTruthHint,
    activeOutput,
    truthPrefillLabel,
    waitingPlayerIds,
    sendingPrompt,
    committing,
    hudSyncState,
    executeGuidedCommand,
    handleIncomingChatForGuided,
  }
}
