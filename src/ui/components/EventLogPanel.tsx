import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type {
  EventImageAttachment,
  GameEvent,
  ManualPlayerStatusOverrides,
  Match,
  Phase,
  StatusPatch,
  UpdateEventPatch,
} from '@/domain'
import { formatPhaseLabel } from '@/domain'
import { expandLogTextPlain } from '@/lib/customTextCompose'
import { readEventImages } from '@/lib/imageAttachments'
import { derivePlayerTimeline } from '@/lib/playerTimeline'
import { deriveLivePlayerStatuses } from '@/lib/playerStatusSync'
import { localizeRoleName } from '@/lib/roleLocalization'
import type { ShorthandParseResult } from '@/lib/shorthandLogParser'
import { useAppSettings } from '../hooks/useAppSettings'
import { useLocale } from '../hooks/useLocale'
import { getLogDisplayStyleConfig } from '../lib/appSettings'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { useRecordComposer } from '../hooks/useRecordComposer'
import {
  buildSnapshotFromShorthand,
  COMPOSER_SNAPSHOT_PAYLOAD_KEY,
  resolveEventEditState,
} from '../lib/eventComposerSnapshot'
import { isPlayerActorOrTargetId } from '../lib/groupRecordActions'
import {
  isEditableEventTarget,
  matchesShortcutEvent,
} from '../lib/logShortcuts'
import { matchesLogFilter } from '../lib/logToolbarUtils'
import {
  computeNightGuidedProgress,
  computeTableNightViewState,
} from '../lib/nightGuidedFlow'
import { MOTION_DURATION, motionExitTransition, motionTransition } from '../lib/motionPrefs'
import { DIALOG_MOTION_TOKENS } from '../lib/dialogMotion'
import { resolveAdvancePhaseTransition } from '../lib/narrativeMotion'
import {
  resolveSelectedPhaseId,
  syncSelectedPhaseAfterListChange,
} from '../lib/recordFlowHistory'
import { EditEventModal } from './EditEventModal'
import { EventLogText } from './EventLogText'
import { LogCommandDesk } from './LogCommandDesk'
import { PhaseComposer } from './PhaseComposer'
import { PhaseTimeline } from './PhaseTimeline'
import { PrivateChatModal } from './PrivateChatModal'
import { QuickShorthandBar } from './QuickShorthandBar'
import { SeatingStatusPanel } from './SeatingStatusPanel'
import { GrimoireDialog } from './motion/GrimoireDialog'
import {
  PhaseTransitionOverlay,
  type PhaseTransitionState,
} from './motion/PhaseTransitionOverlay'

/** Visibility window of the post-commit undo toast. */
const UNDO_TOAST_MS = 5000

interface EventLogPanelProps {
  match: Match
  onAdvancePhase: () => void
  onRemovePhase: (phaseId: string) => void
  onRemoveEvent: (eventId: string) => void
  onReorderEvent: (
    eventId: string,
    targetPhaseId: string,
    targetIndex: number,
  ) => void
  onUpdateEvent: (eventId: string, patch: UpdateEventPatch) => void
  onUpdateStatusOverrides?: (overrides: ManualPlayerStatusOverrides) => void
  onRecordEvent: (input: {
    typeId: string
    text?: string
    phaseId: string
    actorPlayerIds?: string[]
    targetPlayerIds?: string[]
    payload?: Record<string, unknown>
    images?: EventImageAttachment[]
    statusApply?: StatusPatch[]
  }) => Promise<GameEvent | undefined> | void
}

export function EventLogPanel({
  match,
  onAdvancePhase,
  onRemovePhase,
  onRemoveEvent,
  onReorderEvent,
  onUpdateEvent,
  onUpdateStatusOverrides,
  onRecordEvent,
}: EventLogPanelProps) {
  const { locale, t } = useLocale('composer')
  const { settings, updateSettings } = useAppSettings()
  const logDisplayStyle = useMemo(
    () => getLogDisplayStyleConfig(settings),
    [settings],
  )
  const [editingEventId, setEditingEventId] = useState<string | null>(null)
  const [pendingDeleteEventId, setPendingDeleteEventId] = useState<
    string | null
  >(null)
  const [pendingDeletePhaseId, setPendingDeletePhaseId] = useState<
    string | null
  >(null)
  const [lightboxImage, setLightboxImage] =
    useState<EventImageAttachment | null>(null)
  const [mobileSeatingOpen, setMobileSeatingOpen] = useState(false)
  const [shorthandOpen, setShorthandOpen] = useState(false)
  const [privateChatOpen, setPrivateChatOpen] = useState(false)
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState(false)
  const [allPhasesExpanded, setAllPhasesExpanded] = useState(false)
  const [expandAllSignal, setExpandAllSignal] = useState<{
    seq: number
    expanded: boolean
  } | null>(null)
  const [filterOpen, setFilterOpen] = useState(false)
  const [filterQuery, setFilterQuery] = useState('')
  const [filterPlayerId, setFilterPlayerId] = useState<string | null>(null)
  const [nightGuidedActive, setNightGuidedActive] = useState(false)
  const [skippedNightActorsByPhase, setSkippedNightActorsByPhase] = useState<
    Record<string, string[]>
  >({})
  const [undoStack, setUndoStack] = useState<
    { eventId: string; preview: string }[]
  >([])
  const [undoToast, setUndoToast] = useState<{
    eventId: string
    preview: string
  } | null>(null)
  const undoTimerRef = useRef<number | null>(null)
  const motionOn = useMotionEnabled()

  const isMac = useMemo(
    () =>
      typeof navigator !== 'undefined' &&
      /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent),
    [],
  )

  const pushUndoEntry = useCallback(
    (eventId: string, previewText: string) => {
      const cleanPreview = previewText.trim() || t('logPanel.newLogFallback')
      setUndoStack((prev) => [
        { eventId, preview: cleanPreview },
        ...prev.filter((item) => item.eventId !== eventId).slice(0, 4),
      ])
      setUndoToast({ eventId, preview: cleanPreview })
      if (undoTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(undoTimerRef.current)
      }
      if (typeof window !== 'undefined') {
        undoTimerRef.current = window.setTimeout(() => {
          undoTimerRef.current = null
          setUndoToast(null)
        }, UNDO_TOAST_MS)
      }
    },
    [t],
  )

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(undoTimerRef.current)
      }
    }
  }, [])

  const eventsByPhase = useMemo(() => {
    return match.phases.map((phase) => ({
      phase,
      events: match.events.filter((e) => e.phaseId === phase.id),
    }))
  }, [match])

  const [selectedPhaseId, setSelectedPhaseId] = useState<string | null>(
    () => match.phases[match.phases.length - 1]?.id ?? null,
  )
  const prevPhaseIdsRef = useRef<string[]>(match.phases.map((p) => p.id))

  useEffect(() => {
    const nextIds = match.phases.map((p) => p.id)
    const prevIds = prevPhaseIdsRef.current
    prevPhaseIdsRef.current = nextIds
    setSelectedPhaseId((cur) =>
      syncSelectedPhaseAfterListChange({
        currentSelectedPhaseId: cur,
        prevPhaseIds: prevIds,
        nextPhaseIds: nextIds,
      }),
    )
  }, [match.phases])

  const lastPhaseId = match.phases[match.phases.length - 1]?.id
  const canDeleteLast = match.phases.length > 1

  const effectiveSelectedPhaseId = resolveSelectedPhaseId(
    selectedPhaseId,
    match.phases,
  )
  const selectedPhase = effectiveSelectedPhaseId
    ? match.phases.find((p) => p.id === effectiveSelectedPhaseId)
    : undefined

  const [phaseTrack, setPhaseTrack] = useState<{
    matchId: string
    phaseId?: string
    phaseKind?: Phase['kind']
    knownPhaseIds: readonly string[]
  }>(() => ({
    matchId: match.id,
    phaseId: selectedPhase?.id,
    phaseKind: selectedPhase?.kind,
    knownPhaseIds: match.phases.map((p) => p.id),
  }))
  const [phaseTransition, setPhaseTransition] =
    useState<PhaseTransitionState | null>(null)
  const [transitionSeq, setTransitionSeq] = useState(0)

  if (match.id !== phaseTrack.matchId) {
    setPhaseTrack({
      matchId: match.id,
      phaseId: selectedPhase?.id,
      phaseKind: selectedPhase?.kind,
      knownPhaseIds: match.phases.map((p) => p.id),
    })
    setPhaseTransition(null)
  } else if (selectedPhase?.id !== phaseTrack.phaseId) {
    const direction = resolveAdvancePhaseTransition({
      prevPhaseKind: phaseTrack.phaseKind,
      nextPhase: selectedPhase,
      knownPhaseIds: phaseTrack.knownPhaseIds,
      phases: match.phases,
    })
    setPhaseTrack({
      matchId: match.id,
      phaseId: selectedPhase?.id,
      phaseKind: selectedPhase?.kind,
      knownPhaseIds: match.phases.map((p) => p.id),
    })
    if (motionOn && direction && selectedPhase) {
      const nextSeq = transitionSeq + 1
      setTransitionSeq(nextSeq)
      setPhaseTransition({
        id: nextSeq,
        direction,
        label: formatPhaseLabel(selectedPhase.kind, selectedPhase.index),
      })
    }
  }

  const handlePhaseTransitionComplete = useCallback((id: number) => {
    setPhaseTransition((cur) => (cur?.id === id ? null : cur))
  }, [])

  const timeline = useMemo(() => derivePlayerTimeline(match), [match])
  const liveStatusSync = useMemo(
    () => deriveLivePlayerStatuses(match, timeline),
    [match, timeline],
  )

  const selectedPhasePlayers = useMemo(
    () =>
      (effectiveSelectedPhaseId
        ? timeline.playersAfterPhase.get(effectiveSelectedPhaseId)
        : undefined) ?? timeline.latestPlayers,
    [effectiveSelectedPhaseId, timeline],
  )

  const selectedPhaseStatusSync = useMemo(() => {
    if (!effectiveSelectedPhaseId || effectiveSelectedPhaseId === lastPhaseId) {
      return liveStatusSync
    }
    const stopIdx = match.phases.findIndex(
      (p) => p.id === effectiveSelectedPhaseId,
    )
    if (stopIdx < 0 || stopIdx === match.phases.length - 1) {
      return liveStatusSync
    }
    const scopedPhases = match.phases.slice(0, stopIdx + 1)
    const allowedPhaseIds = new Set(scopedPhases.map((p) => p.id))
    const scopedMatch: Match = {
      ...match,
      phases: scopedPhases,
      events: match.events.filter((ev) => allowedPhaseIds.has(ev.phaseId)),
    }
    return deriveLivePlayerStatuses(scopedMatch)
  }, [effectiveSelectedPhaseId, lastPhaseId, liveStatusSync, match])

  const nightViewState = useMemo(() => {
    const skippedKeys = selectedPhase
      ? skippedNightActorsByPhase[selectedPhase.id] ?? []
      : []
    return computeTableNightViewState({
      match,
      phase: selectedPhase,
      players: selectedPhasePlayers,
      liveStatusSync: selectedPhaseStatusSync,
      skippedSlotKeys: new Set(skippedKeys),
      timeline,
    })
  }, [
    match,
    selectedPhase,
    selectedPhasePlayers,
    selectedPhaseStatusSync,
    skippedNightActorsByPhase,
    timeline,
  ])
  const nightProgress = nightViewState.progress

  const nightGuidedActiveRef = useRef(nightGuidedActive)
  const nightGuidedAutoAdvanceRef = useRef(settings.nightGuidedAutoAdvance)
  const selectedPhaseRef = useRef(selectedPhase)
  const matchRef = useRef(match)
  const nightProgressRef = useRef(nightProgress)
  const skippedNightRef = useRef(skippedNightActorsByPhase)

  useEffect(() => {
    nightGuidedActiveRef.current = nightGuidedActive
    nightGuidedAutoAdvanceRef.current = settings.nightGuidedAutoAdvance
    selectedPhaseRef.current = selectedPhase
    matchRef.current = match
    nightProgressRef.current = nightProgress
    skippedNightRef.current = skippedNightActorsByPhase
  }, [
    nightGuidedActive,
    settings.nightGuidedAutoAdvance,
    selectedPhase,
    match,
    nightProgress,
    skippedNightActorsByPhase,
  ])

  const {
    state: composerState,
    dispatch,
    handleSeatClick,
    handleSelectDraftImages,
    activePhasePlayers,
    sortedPlayers,
    cognitiveOverrideRoles,
    groupedScriptRoles,
    customTextActions,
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
    previewText,
    previewIcons,
  } = useRecordComposer({
    match,
    timeline,
    liveStatusSync,
    defaultPhaseId: effectiveSelectedPhaseId,
    defaultNominateVoterMode: settings.lastNominateVoterMode,
    onRecordEvent,
    onUpdateEvent,
    onEventCommitted: ({ input, event }) => {
      if (event) {
        pushUndoEntry(
          event.id,
          event.text ?? input.text ?? t('logPanel.imageLogFallback'),
        )
      }
      const phase = selectedPhaseRef.current
      if (
        nightGuidedActiveRef.current &&
        nightGuidedAutoAdvanceRef.current &&
        phase?.kind === 'night'
      ) {
        const curMatch = matchRef.current
        const effectiveMatch: Match =
          event && !curMatch.events.some((e) => e.id === event.id)
            ? { ...curMatch, events: [...curMatch.events, event] }
            : curMatch
        const nextTimeline = derivePlayerTimeline(effectiveMatch)
        const nextPlayers =
          nextTimeline.playersAfterPhase.get(phase.id) ??
          nextTimeline.latestPlayers
        const nextStatusSync = deriveLivePlayerStatuses(
          effectiveMatch,
          nextTimeline,
        )
        const committedSlotKey =
          typeof event?.payload?.nightSlotKey === 'string'
            ? event.payload.nightSlotKey
            : typeof input.payload?.nightSlotKey === 'string'
              ? input.payload.nightSlotKey
              : undefined
        const nextProgress = computeNightGuidedProgress({
          match: effectiveMatch,
          phase,
          players: nextPlayers,
          liveStatusSync: nextStatusSync,
          skippedSlotKeys: new Set(skippedNightRef.current[phase.id] ?? []),
          extraLoggedSlotKeys: committedSlotKey
            ? new Set([committedSlotKey])
            : undefined,
          extraLoggedPlayerIds:
            event || committedSlotKey
              ? undefined
              : new Set(input.actorPlayerIds ?? []),
          timeline: nextTimeline,
        })
        if (nextProgress?.nextActor) {
          dispatch({
            type: 'OPEN_PLAYER_DIRECT',
            phaseId: phase.id,
            playerId: nextProgress.nextActor.player.id,
            focusAbilityRoleId: nextProgress.nextActor.roleId,
            focusNightSlotKey: nextProgress.nextActor.slotKey,
          })
          return
        }
        setNightGuidedActive(false)
      }
    },
  })

  const composer = composerState.session
  const activePhase = composer
    ? match.phases.find((p) => p.id === composer.phaseId)
    : undefined

  const composerLiveStatusSync = useMemo(() => {
    const editingId = composer?.editingEventId
    if (!editingId) return liveStatusSync
    const ordered: GameEvent[] = []
    const seen = new Set<string>()
    for (const p of match.phases) {
      for (const e of match.events) {
        if (e.phaseId === p.id) {
          ordered.push(e)
          seen.add(e.id)
        }
      }
    }
    for (const e of match.events) {
      if (!seen.has(e.id)) ordered.push(e)
    }
    const idx = ordered.findIndex((e) => e.id === editingId)
    if (idx <= 0) {
      return deriveLivePlayerStatuses({ ...match, events: [] })
    }
    return deriveLivePlayerStatuses({
      ...match,
      events: ordered.slice(0, idx),
    })
  }, [composer?.editingEventId, liveStatusSync, match])

  const isPlayerLockedCustom = Boolean(
    composer?.mode === 'custom' && composer.lockedActorPlayerId,
  )
  const isActorLocked = Boolean(
    composer?.lockedActorGroupId ||
    composer?.lockedActorPlayerId ||
    (composer?.lockedActorPlayerIds &&
      composer.lockedActorPlayerIds.length > 0),
  )
  const selectedActorId =
    composerState.actorIds[composerState.actorSlotIndex] ?? ''
  const selectedTargetId =
    composerState.targetIds[composerState.targetSlotIndex] ?? ''
  const selectedPlayerId = isPlayerLockedCustom
    ? composer?.lockedActorPlayerId
    : composerState.pickField === 'actor' && !isActorLocked
      ? isPlayerActorOrTargetId(selectedActorId)
        ? selectedActorId
        : undefined
      : isPlayerActorOrTargetId(selectedTargetId)
        ? selectedTargetId
        : undefined

  const pendingDeleteEvent = pendingDeleteEventId
    ? match.events.find((e) => e.id === pendingDeleteEventId)
    : undefined

  const pendingDeletePhase = pendingDeletePhaseId
    ? match.phases.find((p) => p.id === pendingDeletePhaseId)
    : undefined
  const pendingDeletePhaseEventCount = pendingDeletePhase
    ? match.events.filter((e) => e.phaseId === pendingDeletePhase.id).length
    : 0

  const editingEvent = editingEventId
    ? match.events.find((e) => e.id === editingEventId)
    : undefined

  const editingEventResolved = useMemo(() => {
    if (!editingEvent) return null
    const beforePlayers =
      timeline.playersBeforeEvent.get(editingEvent.id) ??
      timeline.initialPlayers
    return resolveEventEditState(editingEvent, match, beforePlayers)
  }, [editingEvent, match, timeline])

  const handleEditEvent = useCallback(
    (eventId: string) => {
      const targetEvent = match.events.find((e) => e.id === eventId)
      if (!targetEvent) return
      const beforePlayers =
        timeline.playersBeforeEvent.get(targetEvent.id) ??
        timeline.initialPlayers
      const resolved = resolveEventEditState(targetEvent, match, beforePlayers)
      if (resolved) {
        setNightGuidedActive(false)
        setMobileSeatingOpen(false)
        setEditingEventId(null)
        dispatch({ type: 'OPEN_EDIT_EVENT', restoredState: resolved.state })
        return
      }
      setEditingEventId(eventId)
    },
    [match, timeline, dispatch],
  )

  const handleUndoLatest = useCallback(() => {
    const existingIds = new Set(match.events.map((ev) => ev.id))
    const target = undoStack.find((item) => existingIds.has(item.eventId))
    if (!target) {
      setUndoToast(null)
      return
    }
    setUndoStack((prev) =>
      prev.filter((item) => item.eventId !== target.eventId),
    )
    setUndoToast((cur) => (cur?.eventId === target.eventId ? null : cur))
    onRemoveEvent(target.eventId)
  }, [match.events, undoStack, onRemoveEvent])

  const openNightActorGuided = useCallback(
    (playerId: string, slot?: { slotKey: string; roleId: string }) => {
      const phaseId = effectiveSelectedPhaseId ?? lastPhaseId ?? match.phases[0]?.id
      if (!phaseId) return
      setMobileSeatingOpen(false)
      setNightGuidedActive(true)
      dispatch({
        type: 'OPEN_PLAYER_DIRECT',
        phaseId,
        playerId,
        ...(slot
          ? {
              focusAbilityRoleId: slot.roleId,
              focusNightSlotKey: slot.slotKey,
            }
          : {}),
      })
    },
    [effectiveSelectedPhaseId, lastPhaseId, match.phases, dispatch],
  )

  const handleSkipCurrentNightActor = useCallback(() => {
    const phase = selectedPhase
    if (!phase || phase.kind !== 'night') return
    const currentSlotKey =
      composer?.focusNightSlotKey ??
      nightProgress?.nextActor?.slotKey ??
      (() => {
        const pid =
          composer?.entryPlayerId ?? composerState.pending.pendingPlayerId
        return pid ? `${pid}::main` : undefined
      })()
    const nextSkippedList = currentSlotKey
      ? Array.from(
          new Set([
            ...(skippedNightActorsByPhase[phase.id] ?? []),
            currentSlotKey,
          ]),
        )
      : (skippedNightActorsByPhase[phase.id] ?? [])
    if (currentSlotKey) {
      setSkippedNightActorsByPhase((prev) => ({
        ...prev,
        [phase.id]: nextSkippedList,
      }))
    }
    const nextProgress = computeNightGuidedProgress({
      match,
      phase,
      players: selectedPhasePlayers,
      liveStatusSync: selectedPhaseStatusSync,
      skippedSlotKeys: new Set(nextSkippedList),
      timeline,
    })
    if (nextProgress?.nextActor) {
      dispatch({
        type: 'OPEN_PLAYER_DIRECT',
        phaseId: phase.id,
        playerId: nextProgress.nextActor.player.id,
        focusAbilityRoleId: nextProgress.nextActor.roleId,
        focusNightSlotKey: nextProgress.nextActor.slotKey,
      })
    } else {
      setNightGuidedActive(false)
      dispatch({ type: 'CLOSE_COMPOSER', autoCommit: false })
    }
  }, [
    selectedPhase,
    composer?.focusNightSlotKey,
    composer?.entryPlayerId,
    composerState.pending.pendingPlayerId,
    nightProgress?.nextActor?.slotKey,
    skippedNightActorsByPhase,
    match,
    selectedPhasePlayers,
    selectedPhaseStatusSync,
    timeline,
    dispatch,
  ])

  const handleSkipNextActorFromToolbar = useCallback(() => {
    const phase = selectedPhase
    if (!phase || phase.kind !== 'night') return
    const nextSlotKey = nightProgress?.nextActor?.slotKey
    if (!nextSlotKey) return
    setSkippedNightActorsByPhase((prev) => ({
      ...prev,
      [phase.id]: Array.from(new Set([...(prev[phase.id] ?? []), nextSlotKey])),
    }))
  }, [selectedPhase, nightProgress?.nextActor?.slotKey])

  const handleCommitShorthand = useCallback(
    async (parsed: ShorthandParseResult) => {
      const phaseId = effectiveSelectedPhaseId ?? lastPhaseId ?? match.phases[0]?.id
      if (!phaseId) return
      if (parsed.kind === 'command') {
        if (parsed.command === 'advance-phase') {
          setNightGuidedActive(false)
          onAdvancePhase()
        } else {
          setNightGuidedActive(false)
          dispatch({
            type: 'OPEN_QUICK_FIELD_STATS',
            phaseId,
            optionId: parsed.command,
          })
        }
        return
      }
      const snap = buildSnapshotFromShorthand(
        parsed,
        settings.lastNominateVoterMode,
      )
      const mergedPayload =
        parsed.payload || snap
          ? {
              ...(parsed.payload ?? {}),
              ...(snap ? { [COMPOSER_SNAPSHOT_PAYLOAD_KEY]: snap } : {}),
            }
          : undefined
      const saved = await onRecordEvent({
        typeId: 'announce',
        phaseId,
        text: parsed.text,
        actorPlayerIds:
          parsed.actorPlayerIds.length > 0 ? parsed.actorPlayerIds : undefined,
        targetPlayerIds:
          parsed.targetPlayerIds.length > 0 ? parsed.targetPlayerIds : undefined,
        payload: mergedPayload,
        statusApply: parsed.statusApply,
      })
      if (saved) {
        pushUndoEntry(saved.id, saved.text ?? parsed.text)
      }
    },
    [
      effectiveSelectedPhaseId,
      lastPhaseId,
      match.phases,
      onAdvancePhase,
      dispatch,
      onRecordEvent,
      pushUndoEntry,
      settings.lastNominateVoterMode,
    ],
  )

  useEffect(() => {
    if (
      !composer &&
      !shorthandOpen &&
      !privateChatOpen &&
      !shortcutHelpOpen &&
      !mobileSeatingOpen &&
      !pendingDeleteEventId &&
      !pendingDeletePhaseId &&
      !lightboxImage
    ) {
      return
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (lightboxImage) {
        setLightboxImage(null)
        return
      }
      if (pendingDeleteEventId) {
        setPendingDeleteEventId(null)
        return
      }
      if (pendingDeletePhaseId) {
        setPendingDeletePhaseId(null)
        return
      }
      if (shorthandOpen) {
        setShorthandOpen(false)
        return
      }
      if (privateChatOpen) {
        return
      }
      if (shortcutHelpOpen) {
        setShortcutHelpOpen(false)
        return
      }
      if (composer) {
        setNightGuidedActive(false)
        dispatch({
          type: 'CLOSE_COMPOSER',
          autoCommit: settings.autoCommitRecordOnClose,
        })
        return
      }
      if (mobileSeatingOpen) {
        setMobileSeatingOpen(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [
    composer,
    shorthandOpen,
    privateChatOpen,
    shortcutHelpOpen,
    mobileSeatingOpen,
    pendingDeleteEventId,
    pendingDeletePhaseId,
    lightboxImage,
    dispatch,
    settings.autoCommitRecordOnClose,
  ])

  const targetPhaseId =
    effectiveSelectedPhaseId ?? lastPhaseId ?? match.phases[0]?.id

  // Desktop page-level keyboard shortcuts (disabled when modals are open or inputs are focused).
  useEffect(() => {
    const anyModalOpen = Boolean(
      composer ||
        shorthandOpen ||
        privateChatOpen ||
        editingEventId ||
        pendingDeleteEventId ||
        pendingDeletePhaseId ||
        lightboxImage ||
        mobileSeatingOpen,
    )
    if (anyModalOpen) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return
      if (isEditableEventTarget(e.target)) return

      const sc = settings.shortcuts
      const modKFree =
        sc.openRecord !== 'Mod+k' &&
        sc.openCustom !== 'Mod+k' &&
        sc.openImage !== 'Mod+k' &&
        sc.advancePhase !== 'Mod+k' &&
        sc.quickNightNext !== 'Mod+k' &&
        sc.undoLastEvent !== 'Mod+k'

      if (
        matchesShortcutEvent(e, sc.openShorthand) ||
        (sc.openShorthand !== '' &&
          modKFree &&
          matchesShortcutEvent(e, 'Mod+k'))
      ) {
        e.preventDefault()
        setShortcutHelpOpen(false)
        setShorthandOpen(true)
        return
      }

      if (matchesShortcutEvent(e, sc.undoLastEvent)) {
        e.preventDefault()
        handleUndoLatest()
        return
      }

      if (matchesShortcutEvent(e, sc.advancePhase)) {
        e.preventDefault()
        setNightGuidedActive(false)
        onAdvancePhase()
        return
      }

      if (!targetPhaseId) return

      if (matchesShortcutEvent(e, sc.openRecord)) {
        e.preventDefault()
        setNightGuidedActive(false)
        dispatch({ type: 'OPEN_COMPOSER', phaseId: targetPhaseId, mode: 'record' })
        return
      }
      if (matchesShortcutEvent(e, sc.openCustom)) {
        e.preventDefault()
        setNightGuidedActive(false)
        dispatch({ type: 'OPEN_COMPOSER', phaseId: targetPhaseId, mode: 'custom' })
        return
      }
      if (matchesShortcutEvent(e, sc.openImage)) {
        e.preventDefault()
        setNightGuidedActive(false)
        dispatch({ type: 'OPEN_COMPOSER', phaseId: targetPhaseId, mode: 'image' })
        return
      }
      if (matchesShortcutEvent(e, sc.quickNightNext)) {
        e.preventDefault()
        if (selectedPhase?.kind === 'night' && nightProgress) {
          if (nightProgress.nextActor) {
            openNightActorGuided(nightProgress.nextActor.player.id, {
              slotKey: nightProgress.nextActor.slotKey,
              roleId: nightProgress.nextActor.roleId,
            })
          } else {
            setNightGuidedActive(false)
            onAdvancePhase()
          }
        } else if (selectedPhase?.kind === 'day') {
          setNightGuidedActive(false)
          dispatch({
            type: 'OPEN_QUICK_FIELD_STATS',
            phaseId: targetPhaseId,
            optionId: 'last-night-death-revive',
          })
        }
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    composer,
    shorthandOpen,
    editingEventId,
    pendingDeleteEventId,
    pendingDeletePhaseId,
    lightboxImage,
    mobileSeatingOpen,
    privateChatOpen,
    settings.shortcuts,
    targetPhaseId,
    selectedPhase?.kind,
    nightProgress,
    handleUndoLatest,
    onAdvancePhase,
    dispatch,
    openNightActorGuided,
  ])

  const pickFieldLabel = !composer
    ? selectedPhase
      ? t('logPanel.pickFieldToPhase', {
          phase: formatPhaseLabel(
            selectedPhase.kind,
            selectedPhase.index,
            locale,
          ),
        })
      : t('logPanel.pickFieldAction')
    : composer.mode === 'record'
      ? t('logPanel.pickFieldPlayerAction')
      : composer.mode === 'image'
        ? t('logPanel.addingImage')
        : isPlayerLockedCustom
          ? t('logPanel.insertPlayerRef')
          : composerState.pickField === 'actor' && !isActorLocked
            ? composerState.actorIds.length === 0
              ? t('logPanel.fillActorAddHint')
              : t('logPanel.fillActorSlot', {
                  index: composerState.actorSlotIndex + 1,
                })
            : composerState.targetIds.length === 0
              ? t('logPanel.fillTargetAddHint')
              : t('logPanel.fillTargetSlot', {
                  index: composerState.targetSlotIndex + 1,
                })

  const selectedPhaseEventCount = effectiveSelectedPhaseId
    ? match.events.filter((e) => e.phaseId === effectiveSelectedPhaseId).length
    : 0
  const alivePlayerCount = useMemo(() => {
    let alive = 0
    for (const p of timeline.latestPlayers) {
      if (!liveStatusSync.byPlayerId.get(p.id)?.dead) alive += 1
    }
    return alive
  }, [timeline.latestPlayers, liveStatusSync])

  const latestUndoEntry = useMemo(() => {
    const existingIds = new Set(match.events.map((ev) => ev.id))
    return undoStack.find((item) => existingIds.has(item.eventId)) ?? null
  }, [match.events, undoStack])

  const latestUndoPreviewText = useMemo(() => {
    if (!latestUndoEntry) return undefined
    return expandLogTextPlain(latestUndoEntry.preview, {
      roles: match.script.roles,
      players: timeline.latestPlayers,
    })
  }, [latestUndoEntry, match.script.roles, timeline.latestPlayers])

  const filteredMatchCount = useMemo(() => {
    if (!filterQuery.trim() && !filterPlayerId) return match.events.length
    let count = 0
    for (const ev of match.events) {
      const players =
        timeline.playersBeforeEvent.get(ev.id) ?? timeline.latestPlayers
      if (
        matchesLogFilter({
          event: ev,
          match,
          players,
          query: filterQuery,
          playerId: filterPlayerId,
        })
      ) {
        count += 1
      }
    }
    return count
  }, [filterQuery, filterPlayerId, match, timeline])

  const targetPhase = targetPhaseId
    ? match.phases.find((p) => p.id === targetPhaseId)
    : undefined

  return (
    <div className="flex flex-col gap-0 pb-36 lg:grid lg:grid-cols-[minmax(22rem,25.5rem)_minmax(0,1fr)] lg:items-start lg:gap-5 lg:pb-0 xl:grid-cols-[minmax(27.5rem,30.5rem)_minmax(0,1fr)] 2xl:grid-cols-[minmax(33rem,36rem)_minmax(0,1fr)] 2xl:gap-6">
      {/* Desktop persistent left sidebar for 圆桌状态 */}
      <div className="hidden lg:sticky lg:top-14 lg:z-10 lg:block lg:self-start">
        <SeatingStatusPanel
          match={match}
          effectivePlayers={selectedPhasePlayers}
          initialPlayers={timeline.initialPlayers}
          phaseStatusSync={selectedPhaseStatusSync}
          selectedPlayerId={selectedPlayerId || undefined}
          onUpdateStatusOverrides={onUpdateStatusOverrides}
          pickFieldLabel={pickFieldLabel}
          selectedPhase={selectedPhase}
          nightProgress={nightProgress}
          nightViewState={nightViewState}
          onSelectNightActor={openNightActorGuided}
          onSelectPlayer={(playerId) => {
            setNightGuidedActive(false)
            handleSeatClick(playerId)
          }}
        />
      </div>

      <div className="min-w-0">
        <LogCommandDesk
          match={match}
          selectedPhase={selectedPhase}
          effectiveSelectedPhaseId={effectiveSelectedPhaseId}
          targetPhaseId={targetPhaseId}
          onSelectPhase={setSelectedPhaseId}
          onAdvancePhase={() => {
            setNightGuidedActive(false)
            onAdvancePhase()
          }}
          alivePlayerCount={alivePlayerCount}
          totalPlayerCount={timeline.latestPlayers.length}
          nightProgress={nightProgress}
          onOpenNightNext={openNightActorGuided}
          onSkipNightNext={handleSkipNextActorFromToolbar}
          onOpenQuickFieldStats={(optionId) => {
            if (!targetPhaseId) return
            setNightGuidedActive(false)
            dispatch({
              type: 'OPEN_QUICK_FIELD_STATS',
              phaseId: targetPhaseId,
              optionId,
            })
          }}
          onOpenQuickAnnounceWinner={() => {
            if (!targetPhaseId) return
            setNightGuidedActive(false)
            dispatch({
              type: 'OPEN_QUICK_ANNOUNCE_WINNER',
              phaseId: targetPhaseId,
            })
          }}
          onOpenShorthand={() => {
            setShortcutHelpOpen(false)
            setShorthandOpen(true)
          }}
          onOpenComposer={(mode) => {
            if (!targetPhaseId) return
            setNightGuidedActive(false)
            dispatch({
              type: 'OPEN_COMPOSER',
              phaseId: targetPhaseId,
              mode,
            })
          }}
          onOpenPrivateChat={() => {
            setShortcutHelpOpen(false)
            setNightGuidedActive(false)
            setPrivateChatOpen(true)
          }}
          canUndo={Boolean(latestUndoEntry)}
          latestUndoPreview={latestUndoPreviewText}
          onUndoLatest={handleUndoLatest}
          canToggleExpandAll={match.phases.length > 1}
          allPhasesExpanded={allPhasesExpanded}
          onToggleExpandAll={() => {
            const next = !allPhasesExpanded
            setAllPhasesExpanded(next)
            setExpandAllSignal((cur) => ({
              seq: (cur?.seq ?? 0) + 1,
              expanded: next,
            }))
          }}
          filterOpen={filterOpen}
          onToggleFilterOpen={() => setFilterOpen((v) => !v)}
          filterQuery={filterQuery}
          onChangeFilterQuery={setFilterQuery}
          filterPlayerId={filterPlayerId}
          onChangeFilterPlayerId={setFilterPlayerId}
          filteredMatchCount={filteredMatchCount}
          totalEventCount={match.events.length}
          sortedPlayers={sortedPlayers}
          shortcuts={settings.shortcuts}
          enableQuickPickDigits={settings.enableQuickPickDigits}
          isMac={isMac}
          shortcutHelpOpen={shortcutHelpOpen}
          onToggleShortcutHelp={() => setShortcutHelpOpen((v) => !v)}
        />

        <PhaseTimeline
          match={match}
          timeline={timeline}
          liveStatusSync={liveStatusSync}
          eventsByPhase={eventsByPhase}
          effectiveSelectedPhaseId={effectiveSelectedPhaseId}
          lastPhaseId={lastPhaseId}
          canDeleteLast={canDeleteLast}
          onReorderEvent={onReorderEvent}
          onEditEvent={handleEditEvent}
          onRequestDeleteEvent={setPendingDeleteEventId}
          onRequestDeletePhase={setPendingDeletePhaseId}
          onSelectPhase={setSelectedPhaseId}
          onOpenLightbox={setLightboxImage}
          expandAllSignal={expandAllSignal}
          filterQuery={filterQuery}
          filterPlayerId={filterPlayerId}
          onClearFilter={() => {
            setFilterQuery('')
            setFilterPlayerId(null)
          }}
          displayStyle={logDisplayStyle}
        />
      </div>

      {/* Mobile expandable floating bottom sheet for 圆桌状态 */}
      <GrimoireDialog
        open={mobileSeatingOpen}
        dialogKey="mobile-seating-drawer"
        variant="sheet"
        zIndexClass="z-[35]"
        backdropClassName="lg:hidden"
        backdropTestId="mobile-seating-sheet-backdrop"
        panelId="mobile-seating-drawer"
        testId="mobile-seating-sheet"
        ariaLabel={t('logPanel.seatingDrawerAria')}
        onBackdropClick={() => setMobileSeatingOpen(false)}
        panelClassName="flex max-h-[82dvh] w-full flex-col border-b-0 border-x-0 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
      >
        <div
          aria-hidden="true"
          className="mx-auto mb-2 h-1 w-10 shrink-0 rounded-full bg-[var(--line)]"
        />
        <SeatingStatusPanel
          match={match}
          variant="sheet"
          onCloseSheet={() => setMobileSeatingOpen(false)}
          effectivePlayers={selectedPhasePlayers}
          initialPlayers={timeline.initialPlayers}
          phaseStatusSync={selectedPhaseStatusSync}
          selectedPlayerId={selectedPlayerId || undefined}
          onUpdateStatusOverrides={onUpdateStatusOverrides}
          pickFieldLabel={pickFieldLabel}
          selectedPhase={selectedPhase}
          nightProgress={nightProgress}
          nightViewState={nightViewState}
          onSelectNightActor={(playerId, slot) => {
            setMobileSeatingOpen(false)
            openNightActorGuided(playerId, slot)
          }}
          onSelectPlayer={(playerId) => {
            setMobileSeatingOpen(false)
            setNightGuidedActive(false)
            handleSeatClick(playerId)
          }}
        />
      </GrimoireDialog>

      {/* Mobile thumb-zone fixed bottom action dock + floating 圆桌状态 trigger */}
      <div
        data-testid="mobile-log-dock"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--line)] bg-[var(--bg-elevated)]/96 px-3 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] shadow-[0_-6px_22px_rgba(32,24,16,0.09)] backdrop-blur-md lg:hidden"
      >
        <div className="mx-auto flex max-w-2xl flex-col gap-1.5">
          {targetPhaseId && (
            <div
              data-testid="mobile-phase-quick-strip"
              className="flex items-center gap-1.5"
            >
              {selectedPhase?.kind === 'night' && nightProgress ? (
                nightProgress.nextActor ? (
                  <button
                    type="button"
                    data-testid="mobile-night-next-btn"
                    onClick={() =>
                      openNightActorGuided(nightProgress.nextActor!.player.id, {
                        slotKey: nightProgress.nextActor!.slotKey,
                        roleId: nightProgress.nextActor!.roleId,
                      })
                    }
                    className="flex min-h-8 min-w-0 flex-1 items-center justify-between gap-1.5 rounded-md border border-[var(--accent)]/55 bg-[var(--accent)]/[0.08] px-2.5 py-1 text-left text-[11px] font-medium text-[var(--accent)] touch-manipulation"
                  >
                    <span className="truncate">
                      {nightProgress.nextActor.source === 'gained'
                        ? t('desk.nextActorWithRoleBtn', {
                            seat: nightProgress.nextActor.player.seatIndex + 1,
                            name: nightProgress.nextActor.player.name,
                            role: localizeRoleName(
                              nightProgress.nextActor.role,
                              locale,
                            ),
                          })
                        : t('desk.nextActorBtn', {
                            seat: nightProgress.nextActor.player.seatIndex + 1,
                            name: nightProgress.nextActor.player.name,
                          })}
                    </span>
                    <span className="shrink-0">
                      {nightProgress.loggedCount}/{nightProgress.totalAliveCount}{' '}
                      ›
                    </span>
                  </button>
                ) : (
                  <button
                    type="button"
                    data-testid="mobile-night-done-btn"
                    onClick={() => {
                      setNightGuidedActive(false)
                      onAdvancePhase()
                    }}
                    className="flex min-h-8 min-w-0 flex-1 items-center justify-between gap-1.5 rounded-md border border-[var(--good)]/45 bg-[var(--good)]/10 px-2.5 py-1 text-left text-[11px] font-medium text-[var(--good)] touch-manipulation"
                  >
                    <span className="truncate">
                      {t('logPanel.nightCompleteNextDay')}
                    </span>
                    <span aria-hidden>›</span>
                  </button>
                )
              ) : selectedPhase?.kind === 'day' ? (
                <>
                  <button
                    type="button"
                    data-testid="mobile-quick-last-night-btn"
                    onClick={() => {
                      setMobileSeatingOpen(false)
                      setNightGuidedActive(false)
                      dispatch({
                        type: 'OPEN_QUICK_FIELD_STATS',
                        phaseId: targetPhaseId,
                        optionId: 'last-night-death-revive',
                      })
                    }}
                    className="min-h-8 flex-1 rounded-md border border-[var(--brass)]/50 bg-[var(--bg-panel)] px-2 py-1 text-[11px] font-medium text-[var(--ink)] touch-manipulation"
                  >
                    {t('logPanel.quickLastNight')}
                  </button>
                  <button
                    type="button"
                    data-testid="mobile-quick-today-votes-btn"
                    onClick={() => {
                      setMobileSeatingOpen(false)
                      setNightGuidedActive(false)
                      dispatch({
                        type: 'OPEN_QUICK_FIELD_STATS',
                        phaseId: targetPhaseId,
                        optionId: 'today-votes',
                      })
                    }}
                    className="min-h-8 flex-1 rounded-md border border-[var(--brass)]/50 bg-[var(--bg-panel)] px-2 py-1 text-[11px] font-medium text-[var(--ink)] touch-manipulation"
                  >
                    {t('logPanel.quickTodayVotes')}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setNightGuidedActive(false)
                    onAdvancePhase()
                  }}
                  className="min-h-8 flex-1 rounded-md border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1 text-left text-[11px] font-medium text-[var(--ink)] touch-manipulation"
                >
                  {t('logPanel.startNight1')}
                </button>
              )}

              <button
                type="button"
                data-testid="mobile-shorthand-btn"
                onClick={() => {
                  setMobileSeatingOpen(false)
                  setShorthandOpen(true)
                }}
                className="min-h-8 shrink-0 rounded-md border border-[var(--brass)]/70 bg-[var(--bg-panel)] px-3 py-1 text-[11px] font-medium text-[var(--ink)] touch-manipulation"
              >
                {t('logPanel.shorthandBtn')}
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <select
                aria-label={t('logPanel.phaseSelectAria')}
                value={effectiveSelectedPhaseId ?? ''}
                onChange={(e) => setSelectedPhaseId(e.target.value)}
                className="min-h-9 min-w-0 max-w-[11.5rem] truncate rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-1 text-xs font-medium text-[var(--ink)]"
              >
                {match.phases.map((p) => (
                  <option key={p.id} value={p.id}>
                    {formatPhaseLabel(p.kind, p.index, locale)}
                  </option>
                ))}
              </select>
              <span className="shrink-0 text-[11px] text-[var(--ink-muted)] tabular-nums">
                {t('logPanel.phaseCountShort', {
                  count: selectedPhaseEventCount,
                })}
              </span>
            </div>

            <button
              type="button"
              data-testid="mobile-seating-toggle"
              aria-expanded={mobileSeatingOpen}
              aria-controls="mobile-seating-drawer"
              onClick={() => setMobileSeatingOpen((open) => !open)}
              className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium whitespace-nowrap transition touch-manipulation ${
                mobileSeatingOpen
                  ? 'border-[var(--brass)] bg-[var(--brass)]/18 text-[var(--ink)] shadow-xs'
                  : 'border-[var(--brass)]/65 bg-[var(--bg-panel)] text-[var(--ink)] hover:border-[var(--brass)]'
              }`}
            >
              <svg
                aria-hidden="true"
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                className="shrink-0 text-[var(--accent)]"
              >
                <circle
                  cx="8"
                  cy="8"
                  r="5.5"
                  stroke="currentColor"
                  strokeWidth="1.4"
                />
                <circle cx="8" cy="2.5" r="1.2" fill="currentColor" />
                <circle cx="13.2" cy="6.2" r="1.2" fill="currentColor" />
                <circle cx="11.2" cy="12.5" r="1.2" fill="currentColor" />
                <circle cx="4.8" cy="12.5" r="1.2" fill="currentColor" />
                <circle cx="2.8" cy="6.2" r="1.2" fill="currentColor" />
              </svg>
              <span>
                {mobileSeatingOpen
                  ? t('logPanel.collapseTable')
                  : t('logPanel.tableStatusBtn')}
              </span>
              <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                {alivePlayerCount}/{timeline.latestPlayers.length}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {(
              [
                [
                  'record',
                  t('logPanel.modeRecordShort'),
                  t('logPanel.modeRecordShort'),
                ],
                ['custom', t('logPanel.modeCustomShort'), t('logPanel.modeCustom')],
                ['image', t('logPanel.modeImageShort'), t('logPanel.modeImageShort')],
              ] as const
            ).map(([mode, shortLabel, ariaLabel]) => (
              <button
                key={mode}
                type="button"
                aria-label={ariaLabel}
                disabled={!targetPhaseId}
                onClick={() => {
                  if (!targetPhaseId) return
                  setMobileSeatingOpen(false)
                  setNightGuidedActive(false)
                  dispatch({
                    type: 'OPEN_COMPOSER',
                    phaseId: targetPhaseId,
                    mode,
                  })
                }}
                className="btn-secondary min-h-10 px-1.5 py-1.5 text-xs font-medium whitespace-nowrap"
              >
                {shortLabel}
              </button>
            ))}
            <button
              type="button"
              onClick={onAdvancePhase}
              className="btn-primary min-h-10 px-1.5 py-1.5 text-xs font-medium whitespace-nowrap"
            >
              {t('logPanel.nextPhase')}
            </button>
          </div>
        </div>
      </div>

      <AnimatePresence>
        {composer && activePhase ? (
          <PhaseComposer
            key="phase-composer-shell"
            match={match}
            activePhase={activePhase}
            timeline={timeline}
            liveStatusSync={composerLiveStatusSync}
            state={composerState}
            dispatch={dispatch}
            activePhasePlayers={activePhasePlayers}
            sortedPlayers={sortedPlayers}
            cognitiveOverrideRoles={cognitiveOverrideRoles}
            groupedScriptRoles={groupedScriptRoles}
            customTextActions={customTextActions}
            finalCustomPreview={finalCustomPreview}
            activeSubject={activeSubject}
            pendingPlayer={pendingPlayer}
            pendingPlayerEffectiveRole={pendingPlayerEffectiveRole}
            pendingAbilityReport={pendingAbilityReport}
            pendingTruthHint={pendingTruthHint}
            claimedAbilityContext={claimedAbilityContext}
            chooseConditionEval={chooseConditionEval}
            inPlayRoleIds={inPlayRoleIds}
            learnNumberSuffixChips={learnNumberSuffixChips}
            quickNotePresets={quickNotePresets}
            previewText={previewText}
            previewIcons={previewIcons}
            autoCommitOnClose={settings.autoCommitRecordOnClose}
            shortcuts={settings.shortcuts}
            enableQuickPickDigits={settings.enableQuickPickDigits}
            nightGuidedActive={nightGuidedActive && activePhase.kind === 'night'}
            nightGuidedAutoAdvance={settings.nightGuidedAutoAdvance}
            nightProgress={nightProgress}
            onToggleNightGuidedAutoAdvance={() =>
              updateSettings({
                nightGuidedAutoAdvance: !settings.nightGuidedAutoAdvance,
              })
            }
            onSkipNightActor={handleSkipCurrentNightActor}
            onFinishNightToDay={() => {
              setNightGuidedActive(false)
              dispatch({ type: 'CLOSE_COMPOSER', autoCommit: false })
              onAdvancePhase()
            }}
            onRememberNominateVoterMode={(mode) =>
              updateSettings({ lastNominateVoterMode: mode })
            }
            onSelectDraftImages={(files) => void handleSelectDraftImages(files)}
            onSwitchToRawEdit={
              composer.editingEventId
                ? () => {
                    const editingId = composer.editingEventId!
                    setNightGuidedActive(false)
                    dispatch({ type: 'CLOSE_COMPOSER', autoCommit: false })
                    setEditingEventId(editingId)
                  }
                : undefined
            }
            onCancelEdit={
              composer.editingEventId
                ? () => {
                    setNightGuidedActive(false)
                    dispatch({ type: 'CLOSE_COMPOSER', autoCommit: false })
                  }
                : undefined
            }
            onClose={() => {
              setNightGuidedActive(false)
              dispatch({
                type: 'CLOSE_COMPOSER',
                autoCommit: settings.autoCommitRecordOnClose,
              })
            }}
          />
        ) : null}
      </AnimatePresence>

      <QuickShorthandBar
        open={shorthandOpen}
        match={match}
        activePhasePlayers={timeline.latestPlayers}
        phaseLabel={
          selectedPhase
            ? formatPhaseLabel(selectedPhase.kind, selectedPhase.index, locale)
            : t('logPanel.currentPhaseFallback')
        }
        nominateVoterMode={settings.lastNominateVoterMode}
        onClose={() => setShorthandOpen(false)}
        onCommit={handleCommitShorthand}
      />

      <AnimatePresence>
        {undoToast && (
          <motion.div
            key="log-undo-toast"
            data-testid="log-undo-toast"
            role="status"
            aria-live="polite"
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{
              opacity: 0,
              y: 10,
              transition: motionExitTransition(
                motionOn,
                DIALOG_MOTION_TOKENS.backdropExit,
              ),
            }}
            transition={motionTransition(motionOn, MOTION_DURATION.enter)}
            className="fixed bottom-36 left-1/2 z-[45] flex w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 items-center justify-between gap-2.5 overflow-hidden rounded-[2px] border border-[var(--brass)] bg-[var(--ink)] px-3.5 py-2 text-xs text-[#fbf8f0] shadow-md lg:bottom-5"
          >
            <span className="min-w-0 flex-1 truncate">
              {t('logPanel.undoToast', {
                preview: expandLogTextPlain(
                  undoToast.preview,
                  {
                    roles: match.script.roles,
                    players: timeline.latestPlayers,
                  },
                  locale,
                ),
              })}
            </span>
            <button
              type="button"
              data-testid="log-undo-btn"
              onClick={handleUndoLatest}
              className="shrink-0 rounded border border-[#fbf8f0]/35 bg-white/10 px-2.5 py-1 text-xs font-medium text-[#fbf8f0] transition hover:bg-white/20 touch-manipulation"
            >
              {t('logPanel.undo')}
            </button>
            {motionOn && (
              <motion.span
                key={undoToast.eventId}
                aria-hidden
                data-testid="log-undo-countdown"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 origin-left bg-[var(--brass-light)]"
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: UNDO_TOAST_MS / 1000, ease: 'linear' }}
              />
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {editingEvent ? (
          <EditEventModal
            key={editingEvent.id}
            match={match}
            event={editingEvent}
            playersBeforeEvent={
              timeline.playersBeforeEvent.get(editingEvent.id) ??
              timeline.initialPlayers
            }
            canSwitchToWizard={Boolean(editingEventResolved)}
            onSwitchToWizard={
              editingEventResolved
                ? () => {
                    setEditingEventId(null)
                    setNightGuidedActive(false)
                    dispatch({
                      type: 'OPEN_EDIT_EVENT',
                      restoredState: editingEventResolved.state,
                    })
                  }
                : undefined
            }
            onReRecordWithWizard={() => {
              const target = editingEvent
              setEditingEventId(null)
              setNightGuidedActive(false)
              dispatch({
                type: 'OPEN_RE_RECORD_EVENT',
                event: target,
                anchorPlayerId: target.actorPlayerIds?.[0],
              })
            }}
            onClose={() => setEditingEventId(null)}
            onSave={(eventId, patch) => {
              onUpdateEvent(eventId, patch)
              setEditingEventId(null)
            }}
          />
        ) : null}
      </AnimatePresence>

      <GrimoireDialog
        open={Boolean(pendingDeleteEvent)}
        dialogKey="delete-event-dialog"
        variant="center"
        zIndexClass="z-50"
        ariaLabelledBy="delete-event-dialog-title"
        onBackdropClick={() => setPendingDeleteEventId(null)}
        panelClassName="w-full max-w-sm p-4"
      >
        {pendingDeleteEvent ? (
          <>
            <h3 id="delete-event-dialog-title" className="heading-card">
              {t('logPanel.confirmDeleteEventTitle')}
            </h3>
            {(pendingDeleteEvent.text ||
              readEventImages(pendingDeleteEvent).length > 0) && (
              <div className="mt-2.5 rounded border border-[var(--line)] bg-[var(--bg-deep)]/60 px-3 py-2 text-sm leading-snug text-[var(--ink)]">
                {pendingDeleteEvent.text ? (
                  <EventLogText
                    text={pendingDeleteEvent.text}
                    roles={match.script.roles}
                    players={
                      timeline.playersBeforeEvent.get(pendingDeleteEvent.id) ??
                      timeline.initialPlayers
                    }
                  />
                ) : null}
                {readEventImages(pendingDeleteEvent).length > 0 && (
                  <p className="text-xs text-[var(--ink-muted)]">
                    {t('logPanel.imageCountBadge', {
                      count: readEventImages(pendingDeleteEvent).length,
                    })}
                  </p>
                )}
              </div>
            )}
            <p className="mt-2.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              {t('logPanel.deleteEventWarn')}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteEventId(null)}
                className="btn-secondary min-h-10 px-3 py-2 text-sm"
              >
                {t('modal.cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = pendingDeleteEvent.id
                  setPendingDeleteEventId(null)
                  onRemoveEvent(id)
                }}
                className="btn-danger min-h-10 px-3 py-2 text-sm"
              >
                {t('logPanel.confirmDelete')}
              </button>
            </div>
          </>
        ) : null}
      </GrimoireDialog>

      <GrimoireDialog
        open={Boolean(pendingDeletePhase)}
        dialogKey="delete-phase-dialog"
        variant="center"
        zIndexClass="z-50"
        ariaLabelledBy="delete-phase-dialog-title"
        onBackdropClick={() => setPendingDeletePhaseId(null)}
        panelClassName="w-full max-w-sm p-4"
      >
        {pendingDeletePhase ? (
          <>
            <h3 id="delete-phase-dialog-title" className="heading-card">
              {t('logPanel.confirmDeletePhaseTitle', {
                phase: formatPhaseLabel(
                  pendingDeletePhase.kind,
                  pendingDeletePhase.index,
                  locale,
                ),
              })}
            </h3>
            <p className="mt-2.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              {pendingDeletePhaseEventCount > 0
                ? t('logPanel.deletePhaseHasEvents', {
                    count: pendingDeletePhaseEventCount,
                  })
                : t('logPanel.deletePhaseEmpty')}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPendingDeletePhaseId(null)}
                className="btn-secondary min-h-10 px-3 py-2 text-sm"
              >
                {t('modal.cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = pendingDeletePhase.id
                  setPendingDeletePhaseId(null)
                  onRemovePhase(id)
                }}
                className="btn-danger min-h-10 px-3 py-2 text-sm"
              >
                {t('logPanel.confirmDelete')}
              </button>
            </div>
          </>
        ) : null}
      </GrimoireDialog>

      <GrimoireDialog
        open={Boolean(lightboxImage)}
        dialogKey="event-lightbox-dialog"
        variant="lightbox"
        zIndexClass="z-50"
        barePanel
        ariaLabel={t('logPanel.lightboxAria')}
        onBackdropClick={() => setLightboxImage(null)}
        panelClassName="relative flex max-h-[90dvh] max-w-[92vw] flex-col items-center gap-3 outline-none"
      >
        {lightboxImage ? (
          <>
            <img
              src={lightboxImage.dataUrl}
              alt={lightboxImage.caption ?? t('logPanel.lightboxAlt')}
              className="max-h-[80dvh] max-w-full rounded border border-white/15 bg-black/20 object-contain shadow-lg"
            />
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="min-h-10 rounded border border-white/20 bg-black/60 px-4 py-1.5 text-sm text-white touch-manipulation hover:bg-black/80"
            >
              {t('logPanel.closePreview')}
            </button>
          </>
        ) : null}
      </GrimoireDialog>

      <AnimatePresence>
        {privateChatOpen && targetPhase ? (
          <PrivateChatModal
            key="private-chat-shell"
            match={match}
            phase={targetPhase}
            players={sortedPlayers}
            liveStatusSync={liveStatusSync}
            enableQuickPickDigits={settings.enableQuickPickDigits}
            autoCommitOnClose={settings.autoCommitRecordOnClose}
            onCommit={async (input) => {
              const saved = await onRecordEvent(input)
              if (saved) {
                pushUndoEntry(
                  saved.id,
                  saved.text ?? input.text ?? t('logPanel.privateChatFallback'),
                )
              }
            }}
            onClose={() => setPrivateChatOpen(false)}
          />
        ) : null}
      </AnimatePresence>

      <PhaseTransitionOverlay
        transition={motionOn ? phaseTransition : null}
        onComplete={handlePhaseTransitionComplete}
      />
    </div>
  )
}
