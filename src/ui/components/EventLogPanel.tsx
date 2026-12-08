import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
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
import type { ShorthandParseResult } from '@/lib/shorthandLogParser'
import { useAppSettings } from '../hooks/useAppSettings'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { useRecordComposer } from '../hooks/useRecordComposer'
import {
  buildSnapshotFromShorthand,
  COMPOSER_SNAPSHOT_PAYLOAD_KEY,
  resolveEventEditState,
} from '../lib/eventComposerSnapshot'
import { isPlayerActorOrTargetId } from '../lib/groupRecordActions'
import {
  formatShortcutLabel,
  isEditableEventTarget,
  LOG_SHORTCUT_META,
  matchesShortcutEvent,
} from '../lib/logShortcuts'
import { computeNightGuidedProgress } from '../lib/nightGuidedFlow'
import { MOTION_DURATION, motionTransition } from '../lib/motionPrefs'
import { resolvePhaseTransitionDirection } from '../lib/narrativeMotion'
import {
  resolveSelectedPhaseId,
  syncSelectedPhaseAfterListChange,
} from '../lib/recordFlowHistory'
import { EditEventModal } from './EditEventModal'
import { EventLogText } from './EventLogText'
import { PhaseComposer } from './PhaseComposer'
import { PhaseTimeline } from './PhaseTimeline'
import { QuickShorthandBar } from './QuickShorthandBar'
import { SeatingStatusPanel } from './SeatingStatusPanel'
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
  const { settings, updateSettings } = useAppSettings()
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
  const [shortcutHelpOpen, setShortcutHelpOpen] = useState(false)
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

  const pushUndoEntry = useCallback((eventId: string, previewText: string) => {
    const cleanPreview = previewText.trim() || '新日志记录'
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
  }, [])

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
  }>(() => ({
    matchId: match.id,
    phaseId: selectedPhase?.id,
    phaseKind: selectedPhase?.kind,
  }))
  const [phaseTransition, setPhaseTransition] =
    useState<PhaseTransitionState | null>(null)
  const [transitionSeq, setTransitionSeq] = useState(0)

  if (match.id !== phaseTrack.matchId) {
    setPhaseTrack({
      matchId: match.id,
      phaseId: selectedPhase?.id,
      phaseKind: selectedPhase?.kind,
    })
    setPhaseTransition(null)
  } else if (selectedPhase?.id !== phaseTrack.phaseId) {
    const direction = resolvePhaseTransitionDirection(
      phaseTrack.phaseKind,
      selectedPhase?.kind,
    )
    setPhaseTrack({
      matchId: match.id,
      phaseId: selectedPhase?.id,
      phaseKind: selectedPhase?.kind,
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

  const nightProgress = useMemo(() => {
    if (!selectedPhase) return null
    const skippedIds = skippedNightActorsByPhase[selectedPhase.id] ?? []
    return computeNightGuidedProgress({
      match,
      phase: selectedPhase,
      players: timeline.latestPlayers,
      liveStatusSync,
      skippedPlayerIds: new Set(skippedIds),
    })
  }, [match, selectedPhase, timeline.latestPlayers, liveStatusSync, skippedNightActorsByPhase])

  const nightGuidedActiveRef = useRef(nightGuidedActive)
  const nightGuidedAutoAdvanceRef = useRef(settings.nightGuidedAutoAdvance)
  const selectedPhaseRef = useRef(selectedPhase)
  const matchRef = useRef(match)
  const timelineRef = useRef(timeline)
  const liveStatusSyncRef = useRef(liveStatusSync)
  const skippedNightRef = useRef(skippedNightActorsByPhase)

  useEffect(() => {
    nightGuidedActiveRef.current = nightGuidedActive
    nightGuidedAutoAdvanceRef.current = settings.nightGuidedAutoAdvance
    selectedPhaseRef.current = selectedPhase
    matchRef.current = match
    timelineRef.current = timeline
    liveStatusSyncRef.current = liveStatusSync
    skippedNightRef.current = skippedNightActorsByPhase
  }, [
    nightGuidedActive,
    settings.nightGuidedAutoAdvance,
    selectedPhase,
    match,
    timeline,
    liveStatusSync,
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
    claimedAbilityContext,
    chooseConditionEval,
    inPlayRoleIds,
    learnNumberSuffixChips,
    previewText,
    previewIcons,
  } = useRecordComposer({
    match,
    timeline,
    defaultPhaseId: effectiveSelectedPhaseId,
    defaultNominateVoterMode: settings.lastNominateVoterMode,
    onRecordEvent,
    onUpdateEvent,
    onEventCommitted: ({ input, event }) => {
      if (event) {
        pushUndoEntry(event.id, event.text ?? input.text ?? '图片记录')
      }
      const phase = selectedPhaseRef.current
      if (
        nightGuidedActiveRef.current &&
        nightGuidedAutoAdvanceRef.current &&
        phase?.kind === 'night'
      ) {
        const extraIds = new Set<string>(
          event?.actorPlayerIds ?? input.actorPlayerIds ?? [],
        )
        const nextProgress = computeNightGuidedProgress({
          match: matchRef.current,
          phase,
          players: timelineRef.current.latestPlayers,
          liveStatusSync: liveStatusSyncRef.current,
          skippedPlayerIds: new Set(skippedNightRef.current[phase.id] ?? []),
          extraLoggedPlayerIds: extraIds,
        })
        if (nextProgress?.nextActor) {
          dispatch({
            type: 'OPEN_PLAYER_DIRECT',
            phaseId: phase.id,
            playerId: nextProgress.nextActor.player.id,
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
    (playerId: string) => {
      const phaseId = effectiveSelectedPhaseId ?? lastPhaseId ?? match.phases[0]?.id
      if (!phaseId) return
      setMobileSeatingOpen(false)
      setNightGuidedActive(true)
      dispatch({ type: 'OPEN_PLAYER_DIRECT', phaseId, playerId })
    },
    [effectiveSelectedPhaseId, lastPhaseId, match.phases, dispatch],
  )

  const handleSkipCurrentNightActor = useCallback(() => {
    const phase = selectedPhase
    if (!phase || phase.kind !== 'night') return
    const currentId =
      composer?.entryPlayerId ?? composerState.pending.pendingPlayerId
    const nextSkippedList = currentId
      ? Array.from(
          new Set([...(skippedNightActorsByPhase[phase.id] ?? []), currentId]),
        )
      : (skippedNightActorsByPhase[phase.id] ?? [])
    if (currentId) {
      setSkippedNightActorsByPhase((prev) => ({
        ...prev,
        [phase.id]: nextSkippedList,
      }))
    }
    const nextProgress = computeNightGuidedProgress({
      match,
      phase,
      players: timeline.latestPlayers,
      liveStatusSync,
      skippedPlayerIds: new Set(nextSkippedList),
    })
    if (nextProgress?.nextActor) {
      dispatch({
        type: 'OPEN_PLAYER_DIRECT',
        phaseId: phase.id,
        playerId: nextProgress.nextActor.player.id,
      })
    } else {
      setNightGuidedActive(false)
      dispatch({ type: 'CLOSE_COMPOSER', autoCommit: false })
    }
  }, [
    selectedPhase,
    composer?.entryPlayerId,
    composerState.pending.pendingPlayerId,
    skippedNightActorsByPhase,
    match,
    timeline.latestPlayers,
    liveStatusSync,
    dispatch,
  ])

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
            openNightActorGuided(nightProgress.nextActor.player.id)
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
      ? `点选记录至「${formatPhaseLabel(selectedPhase.kind, selectedPhase.index)}」`
      : '点选记录玩家动作'
    : composer.mode === 'record'
      ? '点选选择玩家动作'
      : composer.mode === 'image'
        ? '正在添加图片'
        : isPlayerLockedCustom
          ? '点选插入 &玩家引用'
          : composerState.pickField === 'actor' && !isActorLocked
            ? composerState.actorIds.length === 0
              ? '点选填入行动者（先点 + 添加）'
              : `点选填入行动者 ${composerState.actorSlotIndex + 1}`
            : composerState.targetIds.length === 0
              ? '点选填入目标（先点 + 添加）'
              : `点选填入目标 ${composerState.targetSlotIndex + 1}`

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

  return (
    <div className="flex flex-col gap-0 pb-36 lg:grid lg:grid-cols-[minmax(22rem,25.5rem)_minmax(0,1fr)] lg:items-start lg:gap-5 lg:pb-0 xl:grid-cols-[minmax(27.5rem,30.5rem)_minmax(0,1fr)] 2xl:grid-cols-[minmax(33rem,36rem)_minmax(0,1fr)] 2xl:gap-6">
      {/* Desktop persistent left sidebar for 圆桌状态 */}
      <div className="hidden lg:sticky lg:top-14 lg:z-10 lg:block lg:self-start">
        <SeatingStatusPanel
          match={match}
          effectivePlayers={timeline.latestPlayers}
          initialPlayers={timeline.initialPlayers}
          selectedPlayerId={selectedPlayerId || undefined}
          onUpdateStatusOverrides={onUpdateStatusOverrides}
          pickFieldLabel={pickFieldLabel}
          selectedPhase={selectedPhase}
          nightProgress={nightProgress}
          onSelectNightActor={openNightActorGuided}
          onSelectPlayer={(playerId) => {
            setNightGuidedActive(false)
            handleSeatClick(playerId)
          }}
        />
      </div>

      <div className="min-w-0">
        {/* Desktop sticky composer toolbar */}
        <div
          data-testid="log-composer-toolbar"
          className="mb-4 hidden flex-col gap-3 lg:sticky lg:top-14 lg:z-20 lg:flex"
        >
          <div className="grimoire-card relative flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <label className="flex min-w-0 items-center gap-2 text-xs text-[var(--ink-muted)]">
                <span className="shrink-0">阶段</span>
                <select
                  aria-label="当前录入阶段"
                  value={effectiveSelectedPhaseId ?? ''}
                  onChange={(e) => setSelectedPhaseId(e.target.value)}
                  className="min-h-9 rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-1 text-xs font-medium text-[var(--ink)]"
                >
                  {match.phases.map((p) => (
                    <option key={p.id} value={p.id}>
                      {formatPhaseLabel(p.kind, p.index)}
                    </option>
                  ))}
                </select>
              </label>

              {selectedPhase?.kind === 'day' && targetPhaseId && (
                <div className="flex items-center gap-1 border-l border-[var(--line)] pl-2">
                  <button
                    type="button"
                    data-testid="quick-last-night-btn"
                    onClick={() => {
                      setNightGuidedActive(false)
                      dispatch({
                        type: 'OPEN_QUICK_FIELD_STATS',
                        phaseId: targetPhaseId,
                        optionId: 'last-night-death-revive',
                      })
                    }}
                    className="rounded border border-[var(--brass)]/50 bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--ink)] transition hover:border-[var(--brass)]"
                  >
                    昨夜死活
                  </button>
                  <button
                    type="button"
                    data-testid="quick-today-votes-btn"
                    onClick={() => {
                      setNightGuidedActive(false)
                      dispatch({
                        type: 'OPEN_QUICK_FIELD_STATS',
                        phaseId: targetPhaseId,
                        optionId: 'today-votes',
                      })
                    }}
                    className="rounded border border-[var(--brass)]/50 bg-[var(--bg-elevated)] px-2 py-1 text-[11px] font-medium text-[var(--ink)] transition hover:border-[var(--brass)]"
                  >
                    今日投票
                  </button>
                </div>
              )}

              {selectedPhase?.kind === 'night' && nightProgress && (
                <div className="flex items-center gap-1 border-l border-[var(--line)] pl-2">
                  {nightProgress.nextActor ? (
                    <button
                      type="button"
                      data-testid="desktop-night-next-btn"
                      onClick={() =>
                        openNightActorGuided(nightProgress.nextActor!.player.id)
                      }
                      className="rounded border border-[var(--accent)]/55 bg-[var(--accent)]/[0.08] px-2 py-1 text-[11px] font-medium text-[var(--accent)] transition hover:bg-[var(--accent)]/[0.14]"
                    >
                      下一位：{nightProgress.nextActor.player.seatIndex + 1}.
                      {nightProgress.nextActor.player.name}
                    </button>
                  ) : nightProgress.allAliveDone ? (
                    <button
                      type="button"
                      data-testid="desktop-night-done-btn"
                      onClick={() => {
                        setNightGuidedActive(false)
                        onAdvancePhase()
                      }}
                      className="rounded border border-[var(--good)]/50 bg-[var(--good)]/10 px-2 py-1 text-[11px] font-medium text-[var(--good)] transition hover:bg-[var(--good)]/20"
                    >
                      本夜已录完 · 进白天 ›
                    </button>
                  ) : null}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                data-testid="desktop-shorthand-btn"
                disabled={!targetPhaseId}
                onClick={() => setShorthandOpen(true)}
                className="inline-flex min-h-9 items-center gap-1 rounded-md border border-[var(--brass)]/65 bg-[var(--bg-elevated)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] transition hover:border-[var(--brass)]"
                title="唤起单行速记栏"
              >
                <span>速记</span>
                {settings.shortcuts.openShorthand && (
                  <kbd className="rounded border border-[var(--line)] bg-[var(--bg-deep)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)]">
                    {formatShortcutLabel(settings.shortcuts.openShorthand, isMac)}
                  </kbd>
                )}
              </button>
              {(
                [
                  ['record', '记录', settings.shortcuts.openRecord],
                  ['custom', '自定义文本', settings.shortcuts.openCustom],
                  ['image', '图片', settings.shortcuts.openImage],
                ] as const
              ).map(([mode, label, shortcutCombo]) => (
                <button
                  key={mode}
                  type="button"
                  disabled={!targetPhaseId}
                  onClick={() => {
                    if (!targetPhaseId) return
                    setNightGuidedActive(false)
                    dispatch({
                      type: 'OPEN_COMPOSER',
                      phaseId: targetPhaseId,
                      mode,
                    })
                  }}
                  className="btn-secondary inline-flex min-h-9 items-center gap-1 px-2.5 py-1 text-xs font-medium"
                >
                  <span>{label}</span>
                  {shortcutCombo && (
                    <kbd className="rounded border border-[var(--line)] bg-[var(--bg-deep)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)]">
                      {formatShortcutLabel(shortcutCombo, isMac)}
                    </kbd>
                  )}
                </button>
              ))}
              <button
                type="button"
                onClick={() => {
                  setNightGuidedActive(false)
                  onAdvancePhase()
                }}
                className="btn-primary inline-flex min-h-9 items-center gap-1 px-3 py-1 text-xs"
              >
                <span>下一阶段</span>
                {settings.shortcuts.advancePhase && (
                  <kbd className="rounded border border-white/30 bg-white/15 px-1 py-0.5 text-[10px] leading-none text-[#fbf8f0]">
                    {formatShortcutLabel(settings.shortcuts.advancePhase, isMac)}
                  </kbd>
                )}
              </button>
              <button
                type="button"
                data-testid="shortcut-cheatsheet-btn"
                aria-expanded={shortcutHelpOpen}
                aria-label="查看快捷键速查"
                title="查看快捷键速查"
                onClick={() => setShortcutHelpOpen((v) => !v)}
                className="btn-ghost min-h-9 min-w-8 px-2 py-1 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                ?
              </button>
            </div>

            {shortcutHelpOpen && (
              <div
                data-testid="shortcut-cheatsheet-popover"
                className="absolute top-full right-0 z-30 mt-2 w-80 rounded-xl border border-[var(--brass)]/65 bg-[var(--bg-panel)] p-3 text-xs shadow-xl"
              >
                <div className="mb-2 flex items-center justify-between border-b border-[var(--line)] pb-1.5">
                  <span className="font-semibold text-[var(--ink)]">
                    日志快捷键速查
                  </span>
                  <Link
                    to="/settings"
                    className="text-[11px] font-medium text-[var(--accent)] underline-offset-2 hover:underline"
                  >
                    自定义键位 →
                  </Link>
                </div>
                <ul className="space-y-1">
                  {LOG_SHORTCUT_META.map((item) => (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-2 text-[11px]"
                    >
                      <span className="truncate text-[var(--ink-muted)]">
                        {item.label}
                      </span>
                      <kbd className="shrink-0 rounded border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink)]">
                        {formatShortcutLabel(settings.shortcuts[item.id], isMac)}
                      </kbd>
                    </li>
                  ))}
                  {settings.enableQuickPickDigits && (
                    <li className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="truncate text-[var(--ink-muted)]">
                        弹窗列表/选人速选
                      </span>
                      <kbd className="shrink-0 rounded border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink)]">
                        1-9
                      </kbd>
                    </li>
                  )}
                </ul>
              </div>
            )}
          </div>
        </div>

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
        />
      </div>

      {/* Mobile expandable floating bottom sheet for 圆桌状态 */}
      {mobileSeatingOpen && (
        <div
          data-testid="mobile-seating-sheet-backdrop"
          className="fixed inset-0 z-[35] flex items-end justify-center lg:hidden"
          style={{ background: 'var(--overlay)' }}
          role="presentation"
          onClick={() => setMobileSeatingOpen(false)}
        >
          <div
            id="mobile-seating-drawer"
            role="dialog"
            aria-modal="true"
            aria-label="圆桌状态抽屉"
            data-testid="mobile-seating-sheet"
            className="flex max-h-[82dvh] w-full flex-col rounded-t-2xl border-t border-[var(--line)] bg-[var(--bg-panel)] px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              aria-hidden="true"
              className="mx-auto mb-2 h-1 w-10 shrink-0 rounded-full bg-[var(--line)]"
            />
            <SeatingStatusPanel
              match={match}
              variant="sheet"
              onCloseSheet={() => setMobileSeatingOpen(false)}
              effectivePlayers={timeline.latestPlayers}
              initialPlayers={timeline.initialPlayers}
              selectedPlayerId={selectedPlayerId || undefined}
              onUpdateStatusOverrides={onUpdateStatusOverrides}
              pickFieldLabel={pickFieldLabel}
              selectedPhase={selectedPhase}
              nightProgress={nightProgress}
              onSelectNightActor={(playerId) => {
                setMobileSeatingOpen(false)
                openNightActorGuided(playerId)
              }}
              onSelectPlayer={(playerId) => {
                setMobileSeatingOpen(false)
                setNightGuidedActive(false)
                handleSeatClick(playerId)
              }}
            />
          </div>
        </div>
      )}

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
                      openNightActorGuided(nightProgress.nextActor!.player.id)
                    }
                    className="flex min-h-8 min-w-0 flex-1 items-center justify-between gap-1.5 rounded-md border border-[var(--accent)]/55 bg-[var(--accent)]/[0.08] px-2.5 py-1 text-left text-[11px] font-medium text-[var(--accent)] touch-manipulation"
                  >
                    <span className="truncate">
                      下一位：{nightProgress.nextActor.player.seatIndex + 1}.
                      {nightProgress.nextActor.player.name}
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
                    <span className="truncate">本夜顺位已录完 · 进白天</span>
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
                    昨夜死活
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
                    今日投票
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
                  开始第 1 夜 ›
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
                速记
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <select
                aria-label="当前录入阶段"
                value={effectiveSelectedPhaseId ?? ''}
                onChange={(e) => setSelectedPhaseId(e.target.value)}
                className="min-h-9 min-w-0 max-w-[11.5rem] truncate rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-1 text-xs font-medium text-[var(--ink)]"
              >
                {match.phases.map((p) => (
                  <option key={p.id} value={p.id}>
                    {formatPhaseLabel(p.kind, p.index)}
                  </option>
                ))}
              </select>
              <span className="shrink-0 text-[11px] text-[var(--ink-muted)] tabular-nums">
                {selectedPhaseEventCount} 条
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
              <span>{mobileSeatingOpen ? '收起圆桌' : '圆桌状态'}</span>
              <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                {alivePlayerCount}/{timeline.latestPlayers.length}
              </span>
            </button>
          </div>

          <div className="grid grid-cols-4 gap-1.5">
            {(
              [
                ['record', '记录', '记录'],
                ['custom', '自定义', '自定义文本'],
                ['image', '图片', '图片'],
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
              下一阶段
            </button>
          </div>
        </div>
      </div>

      {composer && activePhase && (
        <div
          className="fixed inset-0 z-40 flex items-end justify-center p-0 sm:items-center sm:p-3"
          style={{ background: 'var(--overlay)' }}
          role="presentation"
          onClick={() => {
            setNightGuidedActive(false)
            dispatch({
              type: 'CLOSE_COMPOSER',
              autoCommit: settings.autoCommitRecordOnClose,
            })
          }}
        >
          <PhaseComposer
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
            claimedAbilityContext={claimedAbilityContext}
            chooseConditionEval={chooseConditionEval}
            inPlayRoleIds={inPlayRoleIds}
            learnNumberSuffixChips={learnNumberSuffixChips}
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
        </div>
      )}

      <QuickShorthandBar
        open={shorthandOpen}
        match={match}
        activePhasePlayers={timeline.latestPlayers}
        phaseLabel={
          selectedPhase
            ? formatPhaseLabel(selectedPhase.kind, selectedPhase.index)
            : '当前阶段'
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
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            transition={motionTransition(motionOn, MOTION_DURATION.enter)}
            className="fixed bottom-36 left-1/2 z-[45] flex w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 items-center justify-between gap-2.5 overflow-hidden rounded-lg border border-[var(--brass)] bg-[var(--ink)] px-3.5 py-2 text-xs text-[#fbf8f0] shadow-xl lg:bottom-5"
          >
            <span className="min-w-0 flex-1 truncate">
              已写入：{expandLogTextPlain(undoToast.preview, { roles: match.script.roles, players: timeline.latestPlayers })}
            </span>
            <button
              type="button"
              data-testid="log-undo-btn"
              onClick={handleUndoLatest}
              className="shrink-0 rounded border border-[#fbf8f0]/35 bg-white/10 px-2.5 py-1 text-xs font-medium text-[#fbf8f0] transition hover:bg-white/20 touch-manipulation"
            >
              撤销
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

      {editingEvent && (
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
      )}

      {pendingDeleteEvent && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center"
          style={{ background: 'var(--overlay)' }}
          role="presentation"
          onClick={() => setPendingDeleteEventId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-event-dialog-title"
            className="w-full max-w-sm rounded-xl border border-[var(--line)] bg-[var(--bg-panel)] p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="delete-event-dialog-title"
              className="heading-card"
            >
              确认删除这条记录？
            </h3>
            {(pendingDeleteEvent.text ||
              readEventImages(pendingDeleteEvent).length > 0) && (
              <div className="mt-2.5 rounded-md border border-[var(--line)] bg-[var(--bg-deep)]/60 px-3 py-2 text-sm leading-snug text-[var(--ink)]">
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
                    含 {readEventImages(pendingDeleteEvent).length} 张附图
                  </p>
                )}
              </div>
            )}
            <p className="mt-2.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              删除后无法撤销，相关玩家的角色与阵营状态会按剩余记录重新计算。
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPendingDeleteEventId(null)}
                className="btn-secondary min-h-10 px-3 py-2 text-sm"
              >
                取消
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
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}

      {pendingDeletePhase && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center"
          style={{ background: 'var(--overlay)' }}
          role="presentation"
          onClick={() => setPendingDeletePhaseId(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-phase-dialog-title"
            className="w-full max-w-sm rounded-xl border border-[var(--line)] bg-[var(--bg-panel)] p-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3
              id="delete-phase-dialog-title"
              className="heading-card"
            >
              确认删除「{formatPhaseLabel(pendingDeletePhase.kind, pendingDeletePhase.index)}」？
            </h3>
            <p className="mt-2.5 text-xs leading-relaxed text-[var(--ink-muted)]">
              {pendingDeletePhaseEventCount > 0
                ? `该阶段包含 ${pendingDeletePhaseEventCount} 条记录，删除后将一并清除且无法撤销。`
                : '删除后无法撤销，将回到上一个游戏阶段。'}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPendingDeletePhaseId(null)}
                className="btn-secondary min-h-10 px-3 py-2 text-sm"
              >
                取消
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
                确认删除
              </button>
            </div>
          </div>
        </div>
      )}

      {lightboxImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: 'rgba(15, 17, 21, 0.82)' }}
          role="presentation"
          onClick={() => setLightboxImage(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="图片预览"
            className="relative flex max-h-[90dvh] max-w-[92vw] flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightboxImage.dataUrl}
              alt={lightboxImage.caption ?? '日志附图大图'}
              className="max-h-[80dvh] max-w-full rounded-lg bg-black/20 object-contain shadow-2xl"
            />
            <button
              type="button"
              onClick={() => setLightboxImage(null)}
              className="min-h-10 rounded-md border border-white/20 bg-black/60 px-4 py-1.5 text-sm text-white touch-manipulation hover:bg-black/80"
            >
              关闭预览
            </button>
          </div>
        </div>
      )}

      <PhaseTransitionOverlay
        transition={motionOn ? phaseTransition : null}
        onComplete={handlePhaseTransitionComplete}
      />
    </div>
  )
}
