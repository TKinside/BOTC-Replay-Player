import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type {
  CustomAwardDef,
  EventImageAttachment,
  GameEvent,
  ManualPlayerStatusOverrides,
  Match,
  Phase,
  RoleDef,
  StatusPatch,
  UpdateEventPatch,
} from '@/domain'
import { formatPhaseLabel } from '@/domain'
import {
  draftTemplateFromLogEvent,
  findCrossScriptQuickActionSources,
  resolveMatchScriptCustomRoleActions,
  groupQuickActionKey,
  resolveOfficialEditionIdFromScript,
  SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID,
  STORYTELLER_QUICK_ACTION_KEY,
} from '@/lib/customRoleQuickActions'
import {
  buildPlayerGroupScopePair,
  type GroupEntityId,
  type GroupScopeOption,
} from '../lib/groupRecordActions'
import { expandLogTextPlain } from '@/lib/customTextCompose'
import { readEventImages } from '@/lib/imageAttachments'
import { findBestMatchingSavedScript } from '@/lib/scriptVersioning'
import { derivePlayerTimeline } from '@/lib/playerTimeline'
import {
  deriveLivePlayerStatuses,
  isTownSquareDead,
} from '@/lib/playerStatusSync'
import { localizeRoleName, localizeScriptName } from '@/lib/roleLocalization'
import type { ShorthandParseResult } from '@/lib/shorthandLogParser'
import {
  buildSeatingNarrativeArcs,
  extractEventAstrolabeFocus,
} from '../lib/astrolabeArcs'
import { useAppSettings } from '../hooks/useAppSettings'
import { useCustomScripts } from '../hooks/useCustomScripts'
import { useLocale } from '../hooks/useLocale'
import { getLogDisplayStyleConfig } from '../lib/appSettings'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { useRecordComposer } from '../hooks/useRecordComposer'
import {
  buildSnapshotFromShorthand,
  COMPOSER_SNAPSHOT_PAYLOAD_KEY,
  resolveEventEditState,
} from '../lib/eventComposerSnapshot'
import {
  findOpenNominationSessions,
  type NominationSessionRecord,
} from '../lib/fieldStatsReport'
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
import {
  MOTION_DURATION,
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
  motionTransition,
} from '../lib/motionPrefs'
import { DIALOG_MOTION_TOKENS } from '../lib/dialogMotion'
import { resolveAdvancePhaseTransition } from '../lib/narrativeMotion'
import {
  resolveSelectedPhaseId,
  syncSelectedPhaseAfterListChange,
} from '../lib/recordFlowHistory'
import { CustomRoleQuickActionsModal } from './CustomRoleQuickActionsModal'
import { EditEventModal } from './EditEventModal'
import { LogCommandDesk } from './LogCommandDesk'
import { MatchAwardsHonorRoll } from './MatchAwardsHonorRoll'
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

/** Duration of the jump-to-event highlight border animation (#4). */
const EVENT_JUMP_HIGHLIGHT_MS = 2500

const LOG_JUMP_HIGHLIGHT_STYLES = `
@keyframes botc-log-jump-highlight-pulse {
  0% {
    box-shadow: inset 0 0 0 2px var(--accent), 0 0 0 3px color-mix(in srgb, var(--brass) 38%, transparent);
    background-color: color-mix(in srgb, var(--brass) 20%, var(--bg-elevated));
  }
  45% {
    box-shadow: inset 0 0 0 2px var(--brass), 0 0 0 2px color-mix(in srgb, var(--accent) 24%, transparent);
    background-color: color-mix(in srgb, var(--brass) 14%, var(--bg-elevated));
  }
  100% {
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--brass) 75%, transparent), 0 0 0 0 transparent;
    background-color: color-mix(in srgb, var(--brass) 8%, var(--bg-deep));
  }
}
[data-log-jump-highlight="animated"] {
  box-shadow: inset 0 0 0 2px var(--accent), 0 0 0 2px color-mix(in srgb, var(--brass) 30%, transparent);
  background-color: color-mix(in srgb, var(--brass) 14%, var(--bg-elevated));
  animation: botc-log-jump-highlight-pulse 2.5s cubic-bezier(0.22, 1, 0.36, 1) forwards;
}
[data-log-jump-highlight="static"] {
  box-shadow: inset 0 0 0 2px var(--accent), 0 0 0 2px color-mix(in srgb, var(--brass) 30%, transparent);
  background-color: color-mix(in srgb, var(--brass) 14%, var(--bg-elevated));
}
@media (prefers-reduced-motion: reduce) {
  [data-log-jump-highlight="animated"] {
    animation: none;
  }
}
`

type LogUndoEntry =
  | {
      kind: 'add'
      key: string
      eventId: string
      preview: string
    }
  | {
      kind: 'delete'
      key: string
      event: GameEvent
      phaseId: string
      indexInPhase: number
      preview: string
    }

interface EventLogPanelProps {
  match: Match
  /** Whether the Event Log tab is currently visible (used when kept mounted via CSS hidden). */
  isActive?: boolean
  onAdvancePhase: () => void
  onRemovePhase: (phaseId: string) => void
  onRemoveEvent: (eventId: string) => void
  onRestoreEvent?: (
    event: GameEvent,
    phaseId: string,
    indexInPhase: number,
  ) => void
  onReorderEvent: (
    eventId: string,
    targetPhaseId: string,
    targetIndex: number,
  ) => void
  onUpdateEvent: (eventId: string, patch: UpdateEventPatch) => void
  onUpdateStatusOverrides?: (overrides: ManualPlayerStatusOverrides) => void
  customAwards?: readonly CustomAwardDef[]
  onOpenAwards?: () => void
  awardsLocked?: boolean
  onAwardsLockedClick?: () => void
  /** Optional desktop-only right-hand side drawer (e.g., Grimoire Live Bridge). */
  sideDrawer?: ReactNode
  /** Optional event ID to locate, expand its phase, scroll into view, and highlight briefly. */
  highlightedEventId?: string | null
  /** Callback invoked when the jump highlight clears automatically or on click. */
  onClearHighlight?: () => void
  /** Optional split-nomination handlers; fallback to internal composer dispatch when omitted. */
  onNominationSpeech?: (
    session: NominationSessionRecord,
    speaker: 'nominator' | 'nominee',
  ) => void
  onNominationDialogue?: (session: NominationSessionRecord) => void
  onNominationVote?: (session: NominationSessionRecord) => void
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
  isActive = true,
  onAdvancePhase,
  onRemovePhase,
  onRemoveEvent,
  onRestoreEvent,
  onReorderEvent,
  onUpdateEvent,
  onUpdateStatusOverrides,
  customAwards,
  onOpenAwards,
  awardsLocked = false,
  onAwardsLockedClick,
  sideDrawer,
  highlightedEventId = null,
  onClearHighlight,
  onNominationSpeech,
  onNominationDialogue,
  onNominationVote,
  onRecordEvent,
}: EventLogPanelProps) {
  const { locale, t } = useLocale(['composer', 'editor'])
  const { settings, updateSettings } = useAppSettings()
  const logDisplayStyle = useMemo(
    () => getLogDisplayStyleConfig(settings),
    [settings],
  )
  const [editingEventId, setEditingEventId] = useState<string | null>(null)
  const [pendingDeletePhaseId, setPendingDeletePhaseId] = useState<
    string | null
  >(null)
  const [lightboxImage, setLightboxImage] =
    useState<EventImageAttachment | null>(null)
  const [mobileSeatingOpen, setMobileSeatingOpen] = useState(false)
  const [mobileMoreOpen, setMobileMoreOpen] = useState(false)
  const mobileMoreWrapRef = useRef<HTMLDivElement | null>(null)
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
  const [pinnedArcEventId, setPinnedArcEventId] = useState<string | null>(null)
  const [showPhaseWeb, setShowPhaseWeb] = useState(false)
  const [skippedNightActorsByPhase, setSkippedNightActorsByPhase] = useState<
    Record<string, string[]>
  >({})
  const [undoStack, setUndoStack] = useState<LogUndoEntry[]>([])
  const [undoToast, setUndoToast] = useState<LogUndoEntry | null>(null)
  const undoTimerRef = useRef<number | null>(null)
  const timelineWrapRef = useRef<HTMLDivElement | null>(null)
  const onClearHighlightRef = useRef(onClearHighlight)
  const filterQueryRef = useRef(filterQuery)
  const filterPlayerIdRef = useRef(filterPlayerId)
  const motionOn = useMotionEnabled()

  const isMac = useMemo(
    () =>
      typeof navigator !== 'undefined' &&
      /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent),
    [],
  )

  const scheduleUndoToast = useCallback((entry: LogUndoEntry) => {
    setUndoToast(entry)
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

  const pushUndoEntry = useCallback(
    (eventId: string, previewText: string) => {
      const cleanPreview = previewText.trim() || t('logPanel.newLogFallback')
      const entry: LogUndoEntry = {
        kind: 'add',
        key: `add:${eventId}`,
        eventId,
        preview: cleanPreview,
      }
      setUndoStack((prev) => [
        entry,
        ...prev
          .filter((item) => !(item.kind === 'add' && item.eventId === eventId))
          .slice(0, 7),
      ])
      scheduleUndoToast(entry)
    },
    [t, scheduleUndoToast],
  )

  useEffect(() => {
    return () => {
      if (undoTimerRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(undoTimerRef.current)
      }
    }
  }, [])

  useEffect(() => {
    if (!mobileMoreOpen) return
    const onPointerDown = (event: PointerEvent) => {
      if (
        mobileMoreWrapRef.current &&
        !mobileMoreWrapRef.current.contains(event.target as Node)
      ) {
        setMobileMoreOpen(false)
      }
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileMoreOpen(false)
    }
    window.addEventListener('pointerdown', onPointerDown)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('pointerdown', onPointerDown)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [mobileMoreOpen])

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

  const {
    scripts: customScripts,
    officialRoleActions,
    saveRoleQuickActionsForMatchScript,
  } = useCustomScripts()
  const customQuickActionsByRoleId = useMemo(
    () =>
      resolveMatchScriptCustomRoleActions(
        match.script,
        customScripts,
        officialRoleActions,
      ),
    [match.script, customScripts, officialRoleActions],
  )
  const customQuickActionsRef = useRef(customQuickActionsByRoleId)

  const nightViewState = useMemo(() => {
    const skippedKeys = selectedPhase
      ? skippedNightActorsByPhase[selectedPhase.id] ?? []
      : []
    return computeTableNightViewState({
      match,
      phase: selectedPhase,
      players: selectedPhasePlayers,
      liveStatusSync: selectedPhaseStatusSync,
      customQuickActionsByRoleId,
      skippedSlotKeys: new Set(skippedKeys),
      timeline,
    })
  }, [
    match,
    selectedPhase,
    selectedPhasePlayers,
    selectedPhaseStatusSync,
    customQuickActionsByRoleId,
    skippedNightActorsByPhase,
    timeline,
  ])
  const nightProgress = nightViewState.progress

  const nightGuidedActiveRef = useRef(nightGuidedActive)
  const nightGuidedAutoAdvanceRef = useRef(settings.nightGuidedAutoAdvance)
  const selectedPhaseRef = useRef(selectedPhase)
  const matchRef = useRef(match)
  const timelineRef = useRef(timeline)
  const nightProgressRef = useRef(nightProgress)
  const skippedNightRef = useRef(skippedNightActorsByPhase)

  useEffect(() => {
    customQuickActionsRef.current = customQuickActionsByRoleId
    nightGuidedActiveRef.current = nightGuidedActive
    nightGuidedAutoAdvanceRef.current = settings.nightGuidedAutoAdvance
    selectedPhaseRef.current = selectedPhase
    matchRef.current = match
    timelineRef.current = timeline
    nightProgressRef.current = nightProgress
    skippedNightRef.current = skippedNightActorsByPhase
    onClearHighlightRef.current = onClearHighlight
    filterQueryRef.current = filterQuery
    filterPlayerIdRef.current = filterPlayerId
  }, [
    customQuickActionsByRoleId,
    nightGuidedActive,
    settings.nightGuidedAutoAdvance,
    selectedPhase,
    match,
    timeline,
    nightProgress,
    skippedNightActorsByPhase,
    onClearHighlight,
    filterQuery,
    filterPlayerId,
  ])

  useEffect(() => {
    if (!isActive || !highlightedEventId) return
    const curMatch = matchRef.current
    const targetEvent = curMatch.events.find(
      (ev) => ev.id === highlightedEventId,
    )
    if (!targetEvent) return

    setSelectedPhaseId(targetEvent.phaseId)

    const curQuery = filterQueryRef.current
    const curPlayerId = filterPlayerIdRef.current
    if (curQuery.trim() || curPlayerId) {
      const players =
        timelineRef.current.playersBeforeEvent.get(targetEvent.id) ??
        timelineRef.current.latestPlayers
      const visible = matchesLogFilter({
        event: targetEvent,
        match: curMatch,
        players,
        query: curQuery,
        playerId: curPlayerId,
      })
      if (!visible) {
        setFilterQuery('')
        setFilterPlayerId(null)
      }
    }

    let cancelled = false
    let rafId: number | null = null
    let retryTimer: number | null = null
    let clearTimer: number | null = null
    let highlightedEl: HTMLElement | null = null
    let clickHandler: (() => void) | null = null
    let attempts = 0

    const clearVisualHighlight = (notify: boolean) => {
      if (clearTimer !== null && typeof window !== 'undefined') {
        window.clearTimeout(clearTimer)
        clearTimer = null
      }
      if (highlightedEl) {
        highlightedEl.removeAttribute('data-log-jump-highlight')
        if (clickHandler) {
          highlightedEl.removeEventListener('click', clickHandler)
        }
        highlightedEl = null
        clickHandler = null
      }
      if (notify) {
        onClearHighlightRef.current?.()
      }
    }

    const findEventEl = (): HTMLElement | null => {
      const root = timelineWrapRef.current
      if (!root) return null
      const cards = root.querySelectorAll<HTMLElement>('[data-event-id]')
      for (const card of cards) {
        if (card.getAttribute('data-event-id') === highlightedEventId) {
          return card
        }
      }
      return null
    }

    const locateAndHighlight = () => {
      if (cancelled) return
      const el = findEventEl()
      if (!el) {
        attempts += 1
        if (attempts < 10 && typeof window !== 'undefined') {
          retryTimer = window.setTimeout(() => {
            rafId = window.requestAnimationFrame(locateAndHighlight)
          }, 35)
        }
        return
      }

      highlightedEl = el
      el.setAttribute(
        'data-log-jump-highlight',
        motionOn ? 'animated' : 'static',
      )
      if (typeof el.scrollIntoView === 'function') {
        el.scrollIntoView({
          behavior: motionOn ? 'smooth' : 'auto',
          block: 'center',
        })
      }
      clickHandler = () => {
        clearVisualHighlight(true)
      }
      el.addEventListener('click', clickHandler, { once: true })
      if (typeof window !== 'undefined') {
        clearTimer = window.setTimeout(() => {
          clearVisualHighlight(true)
        }, EVENT_JUMP_HIGHLIGHT_MS)
      }
    }

    if (typeof window !== 'undefined') {
      rafId = window.requestAnimationFrame(() => {
        rafId = window.requestAnimationFrame(locateAndHighlight)
      })
    }

    return () => {
      cancelled = true
      if (typeof window !== 'undefined') {
        if (rafId !== null) window.cancelAnimationFrame(rafId)
        if (retryTimer !== null) window.clearTimeout(retryTimer)
      }
      clearVisualHighlight(false)
    }
  }, [highlightedEventId, isActive, motionOn])

  const [quickActionModalTarget, setQuickActionModalTarget] = useState<{
    role: RoleDef
    isScriptGlobal: boolean
    groupScopeKey?: string
    groupScopeOptions?: GroupScopeOption[]
    initialDraft?: { label?: string; template?: string } | null
  } | null>(null)

  const currentScriptScopeKey = useMemo(() => {
    const editionId = resolveOfficialEditionIdFromScript(match.script)
    if (editionId) return `official:${editionId}`
    const matched = findBestMatchingSavedScript(match.script, customScripts)
    return matched ? `saved:${matched.id}` : undefined
  }, [match.script, customScripts])

  const crossScriptSources = useMemo(() => {
    if (!quickActionModalTarget) return []
    const scopeId =
      quickActionModalTarget.groupScopeKey ?? quickActionModalTarget.role.id
    return findCrossScriptQuickActionSources(
      scopeId,
      currentScriptScopeKey,
      customScripts,
      officialRoleActions,
      locale,
    )
  }, [
    quickActionModalTarget,
    currentScriptScopeKey,
    customScripts,
    officialRoleActions,
    locale,
  ])

  const makeScriptGlobalRole = useCallback(
    (): RoleDef => ({
      id: SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID,
      name: t('playerSteps.scriptGlobalTitle'),
      faction: 'fabled',
      source: 'user',
    }),
    [t],
  )

  const handleSaveAsQuickAction = useCallback(
    (
      draft: {
        text: string
        actorPlayerIds?: string[]
        targetPlayerIds?: string[]
      },
      playersForResolve: readonly ReturnType<
        typeof derivePlayerTimeline
      >['latestPlayers'][number][],
    ) => {
      const extracted = draftTemplateFromLogEvent({
        text: draft.text,
        actorPlayerIds: draft.actorPlayerIds,
        targetPlayerIds: draft.targetPlayerIds,
        players: playersForResolve,
        roles: match.script.roles,
        locale,
      })
      const targetRole = extracted.isScriptGlobal
        ? makeScriptGlobalRole()
        : (match.script.roles.find((r) => r.id === extracted.roleId) ??
          makeScriptGlobalRole())
      setQuickActionModalTarget({
        role: targetRole,
        isScriptGlobal: targetRole.id === SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID,
        initialDraft: {
          label: extracted.label,
          template: extracted.template,
        },
      })
    },
    [match.script.roles, locale, makeScriptGlobalRole],
  )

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
    storytellerAbilityContext,
    scriptGlobalQuickActionReport,
    pendingGroupQuickActionReport,
    pendingGroupQuickActionsCount,
    fangGuJumpState,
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
    nightViewState,
    customQuickActionsByRoleId,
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
          customQuickActionsByRoleId: customQuickActionsRef.current,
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
    const before = liveStatusSync.statusBeforeEvent.get(editingId)
    if (!before) return liveStatusSync
    return {
      ...liveStatusSync,
      byPlayerId: before,
    }
  }, [composer?.editingEventId, liveStatusSync])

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

  const handleDeleteEventImmediate = useCallback(
    (eventId: string) => {
      const curMatch = matchRef.current
      const targetEvent = curMatch.events.find((e) => e.id === eventId)
      if (!targetEvent) return
      let indexInPhase = 0
      for (const ev of curMatch.events) {
        if (ev.id === eventId) break
        if (ev.phaseId === targetEvent.phaseId) indexInPhase += 1
      }
      const rawPreview =
        targetEvent.text?.trim() ||
        (readEventImages(targetEvent).length > 0
          ? t('logPanel.imageLogFallback')
          : t('logPanel.newLogFallback'))
      const entry: LogUndoEntry = {
        kind: 'delete',
        key: `del:${targetEvent.id}:${Date.now()}`,
        event: targetEvent,
        phaseId: targetEvent.phaseId,
        indexInPhase,
        preview: rawPreview,
      }
      setUndoStack((prev) => [
        entry,
        ...prev
          .filter(
            (item) =>
              !(item.kind === 'add' && item.eventId === eventId) &&
              !(item.kind === 'delete' && item.event.id === eventId),
          )
          .slice(0, 7),
      ])
      scheduleUndoToast(entry)
      onRemoveEvent(eventId)
    },
    [onRemoveEvent, scheduleUndoToast, t],
  )

  const handleUndoLatest = useCallback(() => {
    const existingIds = new Set(match.events.map((ev) => ev.id))
    const phaseIds = new Set(match.phases.map((p) => p.id))
    const target = undoStack.find((item) =>
      item.kind === 'add'
        ? existingIds.has(item.eventId)
        : Boolean(onRestoreEvent) &&
          !existingIds.has(item.event.id) &&
          phaseIds.has(item.phaseId),
    )
    if (!target) {
      setUndoToast(null)
      return
    }
    setUndoStack((prev) => prev.filter((item) => item.key !== target.key))
    setUndoToast((cur) => (cur?.key === target.key ? null : cur))
    if (target.kind === 'add') {
      onRemoveEvent(target.eventId)
    } else {
      onRestoreEvent?.(target.event, target.phaseId, target.indexInPhase)
    }
  }, [match.events, match.phases, undoStack, onRemoveEvent, onRestoreEvent])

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
    if (!isActive) return
    if (
      !composer &&
      !shorthandOpen &&
      !privateChatOpen &&
      !shortcutHelpOpen &&
      !mobileSeatingOpen &&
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
    isActive,
    composer,
    shorthandOpen,
    privateChatOpen,
    shortcutHelpOpen,
    mobileSeatingOpen,
    pendingDeletePhaseId,
    lightboxImage,
    dispatch,
    settings.autoCommitRecordOnClose,
  ])

  const targetPhaseId =
    effectiveSelectedPhaseId ?? lastPhaseId ?? match.phases[0]?.id

  // Desktop page-level keyboard shortcuts (disabled when hidden, modals open, or inputs focused).
  useEffect(() => {
    if (!isActive) return
    const anyModalOpen = Boolean(
      composer ||
        shorthandOpen ||
        privateChatOpen ||
        editingEventId ||
        pendingDeletePhaseId ||
        lightboxImage ||
        mobileSeatingOpen,
    )
    if (anyModalOpen) return

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'Escape' && pinnedArcEventId) {
        setPinnedArcEventId(null)
        return
      }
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
    isActive,
    composer,
    shorthandOpen,
    editingEventId,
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
    pinnedArcEventId,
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
      if (!isTownSquareDead(liveStatusSync.byPlayerId.get(p.id))) alive += 1
    }
    return alive
  }, [timeline.latestPlayers, liveStatusSync])

  const openNominationSessions = useMemo(() => {
    if (!effectiveSelectedPhaseId || selectedPhase?.kind !== 'day') return []
    return findOpenNominationSessions(match.events, effectiveSelectedPhaseId)
  }, [match.events, effectiveSelectedPhaseId, selectedPhase?.kind])

  const handleNominationSpeech = useCallback(
    (session: NominationSessionRecord, speaker: 'nominator' | 'nominee') => {
      if (onNominationSpeech) {
        onNominationSpeech(session, speaker)
        return
      }
      const phaseId = effectiveSelectedPhaseId ?? session.phaseId
      setNightGuidedActive(false)
      setMobileSeatingOpen(false)
      dispatch({
        type: 'OPEN_NOMINATION_SESSION_SPEECH',
        phaseId,
        session,
        speaker,
      })
    },
    [onNominationSpeech, effectiveSelectedPhaseId, dispatch],
  )

  const handleNominationDialogue = useCallback(
    (session: NominationSessionRecord) => {
      if (onNominationDialogue) {
        onNominationDialogue(session)
        return
      }
      const phaseId = effectiveSelectedPhaseId ?? session.phaseId
      setNightGuidedActive(false)
      setMobileSeatingOpen(false)
      dispatch({
        type: 'OPEN_NOMINATION_SESSION_DIALOGUE',
        phaseId,
        session,
      })
    },
    [onNominationDialogue, effectiveSelectedPhaseId, dispatch],
  )

  const handleNominationVote = useCallback(
    (session: NominationSessionRecord) => {
      if (onNominationVote) {
        onNominationVote(session)
        return
      }
      const phaseId = effectiveSelectedPhaseId ?? session.phaseId
      setNightGuidedActive(false)
      setMobileSeatingOpen(false)
      dispatch({
        type: 'OPEN_NOMINATION_SESSION_VOTE',
        phaseId,
        session,
      })
    },
    [onNominationVote, effectiveSelectedPhaseId, dispatch],
  )

  const latestUndoEntry = useMemo(() => {
    const existingIds = new Set(match.events.map((ev) => ev.id))
    const phaseIds = new Set(match.phases.map((p) => p.id))
    return (
      undoStack.find((item) =>
        item.kind === 'add'
          ? existingIds.has(item.eventId)
          : Boolean(onRestoreEvent) &&
            !existingIds.has(item.event.id) &&
            phaseIds.has(item.phaseId),
      ) ?? null
    )
  }, [match.events, match.phases, undoStack, onRestoreEvent])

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

  const effectivePinnedArcEventId =
    pinnedArcEventId && match.events.some((ev) => ev.id === pinnedArcEventId)
      ? pinnedArcEventId
      : null

  const activeArcEventId = effectivePinnedArcEventId

  const selectedPhaseEvents = useMemo(
    () =>
      effectiveSelectedPhaseId
        ? match.events.filter((ev) => ev.phaseId === effectiveSelectedPhaseId)
        : [],
    [effectiveSelectedPhaseId, match.events],
  )

  const phaseWebArcCount = useMemo(
    () =>
      selectedPhaseEvents.reduce(
        (sum, ev) =>
          sum +
          extractEventAstrolabeFocus(ev, selectedPhasePlayers, match.script.roles)
            .arcs.length,
        0,
      ),
    [selectedPhaseEvents, selectedPhasePlayers, match.script.roles],
  )

  const seatingNarrativeArcs = useMemo(
    () =>
      buildSeatingNarrativeArcs({
        phaseEvents: selectedPhaseEvents,
        allEvents: match.events,
        activeEventId: activeArcEventId,
        showPhaseWeb,
        players: selectedPhasePlayers,
        roles: match.script.roles,
      }),
    [
      selectedPhaseEvents,
      match.events,
      activeArcEventId,
      showPhaseWeb,
      selectedPhasePlayers,
      match.script.roles,
    ],
  )

  const handleSelectPhaseAndClearArc = useCallback((phaseId: string) => {
    setSelectedPhaseId(phaseId)
    setPinnedArcEventId(null)
  }, [])

  const handleTogglePhaseWeb = useCallback(() => {
    setShowPhaseWeb((v) => !v)
  }, [])

  const handleDesktopSelectPlayer = useCallback(
    (playerId: string) => {
      setNightGuidedActive(false)
      handleSeatClick(playerId)
    },
    [handleSeatClick],
  )

  const handleClearFilter = useCallback(() => {
    setFilterQuery('')
    setFilterPlayerId(null)
  }, [])

  const handleTogglePinArcEvent = useCallback((eventId: string) => {
    setPinnedArcEventId((cur) => (cur === eventId ? null : eventId))
  }, [])

  return (
    <div
      className={
        sideDrawer
          ? 'flex flex-col gap-0 pb-24 lg:grid lg:grid-cols-[minmax(19.5rem,23rem)_minmax(0,1fr)_minmax(19.5rem,22.5rem)] lg:items-start lg:gap-4 lg:pb-0 xl:grid-cols-[minmax(23.5rem,26.5rem)_minmax(0,1fr)_minmax(21rem,23.5rem)] 2xl:grid-cols-[minmax(27.5rem,30.5rem)_minmax(0,1fr)_minmax(22rem,25rem)] 2xl:gap-5'
          : 'flex flex-col gap-0 pb-24 lg:grid lg:grid-cols-[minmax(22rem,25.5rem)_minmax(0,1fr)] lg:items-start lg:gap-5 lg:pb-0 xl:grid-cols-[minmax(27.5rem,30.5rem)_minmax(0,1fr)] 2xl:grid-cols-[minmax(33rem,36rem)_minmax(0,1fr)] 2xl:gap-6'
      }
    >
      {/* Desktop persistent left sidebar for 圆桌状态 */}
      <div className="hidden lg:sticky lg:top-[var(--editor-sticky-top,4.125rem)] lg:z-10 lg:block lg:self-start">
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
          narrativeArcs={seatingNarrativeArcs}
          showPhaseWeb={showPhaseWeb}
          phaseWebArcCount={phaseWebArcCount}
          onTogglePhaseWeb={handleTogglePhaseWeb}
          onSelectNightActor={openNightActorGuided}
          onSelectPlayer={handleDesktopSelectPlayer}
        />
      </div>

      <div className="min-w-0">
        <LogCommandDesk
          match={match}
          selectedPhase={selectedPhase}
          effectiveSelectedPhaseId={effectiveSelectedPhaseId}
          targetPhaseId={targetPhaseId}
          onSelectPhase={handleSelectPhaseAndClearArc}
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
          openNominationSessions={openNominationSessions}
          onNominationSpeech={handleNominationSpeech}
          onNominationDialogue={handleNominationDialogue}
          onNominationVote={handleNominationVote}
        />

        {openNominationSessions.length > 0 && (() => {
          const activeSession =
            openNominationSessions[openNominationSessions.length - 1]!
          const formatSeatName = (playerId?: string): string => {
            if (!playerId) return t('playerSteps.playerFallback')
            const p = sortedPlayers.find((item) => item.id === playerId)
            if (!p) return t('playerSteps.playerFallback')
            return match.settings.showSeatNumbers
              ? `${p.seatIndex + 1}.${p.name}`
              : p.name
          }
          const nominatorLabel = formatSeatName(activeSession.nominatorId)
          const nomineeLabel = activeSession.targetStoryteller
            ? t('playerSteps.storytellerTarget')
            : formatSeatName(activeSession.targetId)
          return (
            <div
              data-testid="mobile-nomination-in-progress-bar"
              className="grimoire-sheet mb-2.5 flex flex-col gap-2 border-[var(--brass)]/65 bg-[var(--accent)]/[0.045] p-2.5 lg:hidden"
            >
              <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--ink)]">
                <span
                  aria-hidden="true"
                  className="size-1.5 shrink-0 rotate-45 bg-[var(--accent)]"
                />
                <span className="min-w-0 truncate">
                  {t('desk.nominationActiveSummary', {
                    nominator: nominatorLabel,
                    nominee: nomineeLabel,
                  })}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    handleNominationSpeech(activeSession, 'nominator')
                  }
                  className="btn-secondary min-h-8 px-2 py-1 text-[11px] font-medium touch-manipulation"
                >
                  {t('desk.nominationNominatorSpeech')}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    handleNominationSpeech(activeSession, 'nominee')
                  }
                  className="btn-secondary min-h-8 px-2 py-1 text-[11px] font-medium touch-manipulation"
                >
                  {t('desk.nominationNomineeSpeech')}
                </button>
                <button
                  type="button"
                  onClick={() => handleNominationDialogue(activeSession)}
                  className="btn-secondary min-h-8 px-2 py-1 text-[11px] font-medium touch-manipulation"
                >
                  {t('desk.nominationDialogue')}
                </button>
                <button
                  type="button"
                  onClick={() => handleNominationVote(activeSession)}
                  className="inline-flex min-h-8 items-center justify-center rounded-[2px] border border-[var(--accent)]/60 bg-[var(--accent)]/12 px-2 py-1 text-[11px] font-medium text-[var(--accent)] touch-manipulation"
                >
                  {t('desk.nominationVote')}
                </button>
              </div>
            </div>
          )
        })()}

        <AnimatePresence initial={false}>
          {filterOpen ? (
            <motion.div
              key="mobile-log-filter-bar"
              data-testid="mobile-log-filter-bar"
              initial={motionOn ? { opacity: 0, y: -4 } : false}
              animate={{ opacity: 1, y: 0, pointerEvents: 'auto' }}
              exit={
                motionOn
                  ? {
                      opacity: 0,
                      y: -4,
                      pointerEvents: 'none',
                      transition: motionExitTransition(true, 0.14),
                    }
                  : { opacity: 0, pointerEvents: 'none' }
              }
              transition={motionTransition(motionOn, 0.18)}
              className="grimoire-sheet mb-2.5 flex flex-col gap-2 p-2.5 lg:hidden"
            >
              <div className="flex items-center gap-1.5">
                <input
                  type="search"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  placeholder={t('desk.searchPlaceholder')}
                  aria-label={t('desk.searchFilterAria')}
                  className="min-h-8 min-w-0 flex-1 rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)]"
                />
                {(filterQuery.trim() || filterPlayerId) && (
                  <button
                    type="button"
                    onClick={() => {
                      setFilterQuery('')
                      setFilterPlayerId(null)
                    }}
                    className="btn-ghost min-h-8 shrink-0 px-2 py-1 text-xs text-[var(--accent)]"
                  >
                    {t('desk.clearFilter')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setFilterOpen(false)}
                  className="btn-ghost min-h-8 shrink-0 px-2 py-1 text-xs text-[var(--ink-muted)]"
                >
                  {t('desk.collapse')}
                </button>
              </div>
              <div className="flex items-center justify-between gap-2">
                <select
                  aria-label={t('desk.allPlayers')}
                  value={filterPlayerId ?? ''}
                  onChange={(e) => setFilterPlayerId(e.target.value || null)}
                  className="min-h-8 min-w-0 flex-1 rounded border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-1 text-xs text-[var(--ink)]"
                >
                  <option value="">{t('desk.allPlayers')}</option>
                  {sortedPlayers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.seatIndex + 1}. {p.name}
                    </option>
                  ))}
                </select>
                <span className="shrink-0 text-[11px] text-[var(--ink-muted)] tabular-nums">
                  {filterQuery.trim() || filterPlayerId
                    ? t('desk.filterMatchedCount', {
                        matched: filteredMatchCount,
                        total: match.events.length,
                      })
                    : t('desk.filterTotalCount', {
                        total: match.events.length,
                      })}
                </span>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        <style>{LOG_JUMP_HIGHLIGHT_STYLES}</style>
        <div ref={timelineWrapRef}>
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
            onRequestDeleteEvent={handleDeleteEventImmediate}
            onRequestDeletePhase={setPendingDeletePhaseId}
            onSelectPhase={handleSelectPhaseAndClearArc}
            onOpenLightbox={setLightboxImage}
            expandAllSignal={expandAllSignal}
            filterQuery={filterQuery}
            filterPlayerId={filterPlayerId}
            onClearFilter={handleClearFilter}
            displayStyle={logDisplayStyle}
            pinnedArcEventId={effectivePinnedArcEventId}
            onTogglePinArcEvent={handleTogglePinArcEvent}
          />
        </div>
        <MatchAwardsHonorRoll
          match={match}
          awards={customAwards}
          onOpenManage={onOpenAwards}
          className="mt-3"
        />
      </div>

      {sideDrawer ? (
        <div className="hidden lg:block lg:min-w-0">{sideDrawer}</div>
      ) : null}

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

      {/* Mobile thumb-zone fixed 2-row action dock + spring-animated More tray */}
      <div
        ref={mobileMoreWrapRef}
        data-testid="mobile-log-dock"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--line)] bg-[var(--bg-elevated)]/96 px-2.5 pt-1.5 pb-[max(0.45rem,env(safe-area-inset-bottom))] shadow-[0_-6px_22px_rgba(32,24,16,0.09)] backdrop-blur-md lg:hidden"
      >
        <AnimatePresence>
          {mobileMoreOpen ? (
            <motion.div
              id="mobile-more-tray"
              role="region"
              aria-label={t('logPanel.moreTrayTitle')}
              data-testid="mobile-more-tray"
              style={{ transformOrigin: 'bottom center' }}
              initial={motionOn ? { opacity: 0, y: 8, scale: 0.98 } : false}
              animate={{ opacity: 1, y: 0, scale: 1, pointerEvents: 'auto' }}
              exit={
                motionOn
                  ? {
                      opacity: 0,
                      y: 6,
                      scale: 0.98,
                      pointerEvents: 'none',
                      transition: motionExitTransition(true, 0.14),
                    }
                  : { opacity: 0, pointerEvents: 'none' }
              }
              transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
              className="absolute inset-x-2.5 bottom-full mx-auto mb-2 flex max-w-2xl flex-col gap-2.5 rounded-[2px] border border-[var(--brass)]/70 bg-[var(--bg-elevated)] p-3 shadow-[inset_0_0_0_1px_rgba(251,248,240,0.72),0_12px_28px_rgba(32,24,16,0.16)]"
            >
              {/* Section 1: 录入方式 */}
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-medium text-[var(--ink-muted)]">
                  {t('logPanel.traySectionInput')}
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    disabled={!targetPhaseId}
                    data-testid="mobile-tray-custom-btn"
                    onClick={() => {
                      if (!targetPhaseId) return
                      setMobileMoreOpen(false)
                      setMobileSeatingOpen(false)
                      setNightGuidedActive(false)
                      dispatch({
                        type: 'OPEN_COMPOSER',
                        phaseId: targetPhaseId,
                        mode: 'custom',
                      })
                    }}
                    className="btn-secondary min-h-9 px-2 py-1 text-xs font-medium touch-manipulation"
                  >
                    {t('logPanel.modeCustomShort')}
                  </button>
                  <button
                    type="button"
                    disabled={!targetPhaseId}
                    data-testid="mobile-tray-image-btn"
                    onClick={() => {
                      if (!targetPhaseId) return
                      setMobileMoreOpen(false)
                      setMobileSeatingOpen(false)
                      setNightGuidedActive(false)
                      dispatch({
                        type: 'OPEN_COMPOSER',
                        phaseId: targetPhaseId,
                        mode: 'image',
                      })
                    }}
                    className="btn-secondary min-h-9 px-2 py-1 text-xs font-medium touch-manipulation"
                  >
                    {t('logPanel.modeImageShort')}
                  </button>
                  <button
                    type="button"
                    disabled={!targetPhaseId}
                    data-testid="mobile-tray-private-chat-btn"
                    onClick={() => {
                      if (!targetPhaseId) return
                      setMobileMoreOpen(false)
                      setMobileSeatingOpen(false)
                      setShortcutHelpOpen(false)
                      setNightGuidedActive(false)
                      setPrivateChatOpen(true)
                    }}
                    className="btn-secondary min-h-9 px-2 py-1 text-xs font-medium touch-manipulation"
                  >
                    {t('desk.privateChat')}
                  </button>
                </div>
              </div>

              {/* Section 2: 阶段快捷 */}
              <div className="flex flex-col gap-1.5 border-t border-[var(--line)]/75 pt-2">
                <span className="text-[11px] font-medium text-[var(--ink-muted)]">
                  {t('logPanel.traySectionPhase')}
                </span>
                {selectedPhase?.kind === 'night' ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <select
                      aria-label={t('logPanel.phaseSelectAria')}
                      value={effectiveSelectedPhaseId ?? ''}
                      onChange={(e) => {
                        setSelectedPhaseId(e.target.value)
                        setMobileMoreOpen(false)
                      }}
                      className="min-h-9 min-w-0 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-1 text-xs font-medium text-[var(--ink)]"
                    >
                      {match.phases.map((p) => (
                        <option key={p.id} value={p.id}>
                          {formatPhaseLabel(p.kind, p.index, locale)}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!nightProgress?.nextActor}
                      data-testid="mobile-tray-skip-btn"
                      onClick={() => {
                        handleSkipNextActorFromToolbar()
                        setMobileMoreOpen(false)
                      }}
                      className="btn-secondary min-h-9 shrink-0 px-2.5 py-1 text-xs font-medium touch-manipulation disabled:opacity-40"
                    >
                      {t('logPanel.skipNightActor')}
                    </button>
                    <button
                      type="button"
                      disabled={!targetPhaseId}
                      data-testid="mobile-tray-winner-btn"
                      onClick={() => {
                        if (!targetPhaseId) return
                        setMobileMoreOpen(false)
                        setMobileSeatingOpen(false)
                        setNightGuidedActive(false)
                        dispatch({
                          type: 'OPEN_QUICK_ANNOUNCE_WINNER',
                          phaseId: targetPhaseId,
                        })
                      }}
                      className="btn-secondary min-h-9 shrink-0 px-2.5 py-1 text-xs font-medium text-[var(--accent)] touch-manipulation"
                    >
                      {t('desk.announceWinner')}
                    </button>
                  </div>
                ) : selectedPhase?.kind === 'day' ? (
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      disabled={!targetPhaseId}
                      data-testid="mobile-quick-last-night-btn"
                      onClick={() => {
                        if (!targetPhaseId) return
                        setMobileMoreOpen(false)
                        setMobileSeatingOpen(false)
                        setNightGuidedActive(false)
                        dispatch({
                          type: 'OPEN_QUICK_FIELD_STATS',
                          phaseId: targetPhaseId,
                          optionId: 'last-night-death-revive',
                        })
                      }}
                      className="btn-secondary min-h-9 px-2 py-1 text-xs font-medium touch-manipulation"
                    >
                      {t('logPanel.quickLastNight')}
                    </button>
                    <button
                      type="button"
                      disabled={!targetPhaseId}
                      data-testid="mobile-quick-today-votes-btn"
                      onClick={() => {
                        if (!targetPhaseId) return
                        setMobileMoreOpen(false)
                        setMobileSeatingOpen(false)
                        setNightGuidedActive(false)
                        dispatch({
                          type: 'OPEN_QUICK_FIELD_STATS',
                          phaseId: targetPhaseId,
                          optionId: 'today-votes',
                        })
                      }}
                      className="btn-secondary min-h-9 px-2 py-1 text-xs font-medium touch-manipulation"
                    >
                      {t('logPanel.quickTodayVotes')}
                    </button>
                    <button
                      type="button"
                      disabled={!targetPhaseId}
                      data-testid="mobile-tray-winner-btn"
                      onClick={() => {
                        if (!targetPhaseId) return
                        setMobileMoreOpen(false)
                        setMobileSeatingOpen(false)
                        setNightGuidedActive(false)
                        dispatch({
                          type: 'OPEN_QUICK_ANNOUNCE_WINNER',
                          phaseId: targetPhaseId,
                        })
                      }}
                      className="btn-secondary min-h-9 px-2 py-1 text-xs font-medium text-[var(--accent)] touch-manipulation"
                    >
                      {t('desk.announceWinner')}
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      disabled={!targetPhaseId}
                      data-testid="mobile-tray-faction-btn"
                      onClick={() => {
                        if (!targetPhaseId) return
                        setMobileMoreOpen(false)
                        setMobileSeatingOpen(false)
                        setNightGuidedActive(false)
                        dispatch({
                          type: 'OPEN_QUICK_FIELD_STATS',
                          phaseId: targetPhaseId,
                          optionId: 'faction-summary',
                        })
                      }}
                      className="btn-secondary min-h-9 px-2 py-1 text-xs font-medium touch-manipulation"
                    >
                      {t('desk.factionSummary')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMoreOpen(false)
                        setNightGuidedActive(false)
                        onAdvancePhase()
                      }}
                      className="btn-secondary min-h-9 px-2 py-1 text-xs font-medium text-[var(--accent)] touch-manipulation"
                    >
                      {t('logPanel.startNight1')}
                    </button>
                  </div>
                )}
              </div>

              {/* Section 3: 日志工具 */}
              <div className="flex flex-col gap-1.5 border-t border-[var(--line)]/75 pt-2">
                <span className="text-[11px] font-medium text-[var(--ink-muted)]">
                  {t('logPanel.traySectionTools')}
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    disabled={!latestUndoEntry}
                    data-testid="mobile-tray-undo-btn"
                    onClick={() => {
                      handleUndoLatest()
                      setMobileMoreOpen(false)
                    }}
                    className="btn-secondary min-h-9 px-2 py-1 text-xs font-medium touch-manipulation disabled:opacity-40"
                  >
                    {t('logPanel.undoBtn')}
                  </button>
                  <button
                    type="button"
                    data-testid="mobile-tray-filter-btn"
                    onClick={() => {
                      setFilterOpen((v) => !v)
                      setMobileMoreOpen(false)
                    }}
                    className={`min-h-9 rounded-[2px] border px-2 py-1 text-xs font-medium transition-colors touch-manipulation ${
                      filterOpen || filterQuery.trim() || filterPlayerId
                        ? 'border-[var(--brass)] bg-[var(--brass)]/18 text-[var(--accent)]'
                        : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)]'
                    }`}
                  >
                    {t('logPanel.filterBtn')}
                  </button>
                  <button
                    type="button"
                    disabled={match.phases.length <= 1}
                    data-testid="mobile-tray-expand-btn"
                    onClick={() => {
                      const next = !allPhasesExpanded
                      setAllPhasesExpanded(next)
                      setExpandAllSignal((cur) => ({
                        seq: (cur?.seq ?? 0) + 1,
                        expanded: next,
                      }))
                      setMobileMoreOpen(false)
                    }}
                    className="btn-secondary min-h-9 px-2 py-1 text-xs font-medium touch-manipulation disabled:opacity-40"
                  >
                    {allPhasesExpanded
                      ? t('logPanel.collapseOtherPhases')
                      : t('logPanel.expandAllPhases')}
                  </button>
                </div>
              </div>
            </motion.div>
          ) : null}
        </AnimatePresence>

        <div className="mx-auto flex max-w-2xl flex-col gap-1.5">
          {/* Row 1: compact contextual night queue OR day/setup phase selector + Seating badge */}
          <div className="flex items-center justify-between gap-1.5">
            {selectedPhase?.kind === 'night' && nightProgress ? (
              nightProgress.nextActor ? (
                <button
                  type="button"
                  data-testid="mobile-night-next-btn"
                  onClick={() => {
                    setMobileMoreOpen(false)
                    openNightActorGuided(nightProgress.nextActor!.player.id, {
                      slotKey: nightProgress.nextActor!.slotKey,
                      roleId: nightProgress.nextActor!.roleId,
                    })
                  }}
                  className="flex min-h-8 min-w-0 flex-1 items-center justify-between gap-1.5 rounded-[2px] border border-[var(--accent)]/55 bg-[var(--accent)]/[0.08] px-2.5 py-1 text-left text-[11px] font-medium text-[var(--accent)] touch-manipulation"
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
                  <span className="shrink-0 tabular-nums">
                    {nightProgress.loggedCount}/{nightProgress.totalAliveCount} ›
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="mobile-night-done-btn"
                  onClick={() => {
                    setMobileMoreOpen(false)
                    setNightGuidedActive(false)
                    onAdvancePhase()
                  }}
                  className="flex min-h-8 min-w-0 flex-1 items-center justify-between gap-1.5 rounded-[2px] border border-[var(--good)]/45 bg-[var(--good)]/10 px-2.5 py-1 text-left text-[11px] font-medium text-[var(--good)] touch-manipulation"
                >
                  <span className="truncate">
                    {t('logPanel.nightCompleteNextDay')}
                  </span>
                  <span aria-hidden>›</span>
                </button>
              )
            ) : (
              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                <select
                  aria-label={t('logPanel.phaseSelectAria')}
                  value={effectiveSelectedPhaseId ?? ''}
                  onChange={(e) => setSelectedPhaseId(e.target.value)}
                  className="min-h-8 min-w-0 max-w-[11rem] truncate rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-1 text-xs font-medium text-[var(--ink)]"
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
            )}

            <button
              type="button"
              data-testid="mobile-seating-toggle"
              aria-expanded={mobileSeatingOpen}
              aria-controls="mobile-seating-drawer"
              onClick={() => {
                setMobileMoreOpen(false)
                setMobileSeatingOpen((open) => !open)
              }}
              className={`inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-[2px] border px-2.5 py-1 text-[11px] font-medium whitespace-nowrap transition-colors touch-manipulation ${
                mobileSeatingOpen
                  ? 'border-[var(--brass)] bg-[var(--brass)]/18 text-[var(--ink)] shadow-xs'
                  : 'border-[var(--brass)]/65 bg-[var(--bg-panel)] text-[var(--ink)] hover:border-[var(--brass)]'
              }`}
            >
              <svg
                aria-hidden="true"
                width="13"
                height="13"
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
                  ? t('logPanel.tableCollapseShort')
                  : t('logPanel.tableToggleShort')}
              </span>
              <span className="text-[10px] text-[var(--ink-muted)] tabular-nums">
                {alivePlayerCount}/{timeline.latestPlayers.length}
              </span>
            </button>
          </div>

          {/* Row 2: core thumb-zone action buttons */}
          <div className="grid grid-cols-[1.35fr_0.9fr_0.85fr_1.1fr] gap-1.5">
            <button
              type="button"
              disabled={!targetPhaseId}
              data-testid="mobile-record-btn"
              onClick={() => {
                if (!targetPhaseId) return
                setMobileMoreOpen(false)
                setMobileSeatingOpen(false)
                setNightGuidedActive(false)
                dispatch({
                  type: 'OPEN_COMPOSER',
                  phaseId: targetPhaseId,
                  mode: 'record',
                })
              }}
              className="btn-secondary min-h-10 border-[var(--brass)]/75 px-2 py-1.5 text-xs font-medium whitespace-nowrap touch-manipulation"
            >
              + {t('logPanel.modeRecordShort')}
            </button>
            <button
              type="button"
              data-testid="mobile-shorthand-btn"
              onClick={() => {
                setMobileMoreOpen(false)
                setMobileSeatingOpen(false)
                setShorthandOpen(true)
              }}
              className="btn-secondary min-h-10 px-1.5 py-1.5 text-xs font-medium whitespace-nowrap touch-manipulation"
            >
              {t('logPanel.shorthandBtn')}
            </button>
            <button
              type="button"
              data-testid="mobile-more-btn"
              aria-label={t('logPanel.moreAria')}
              aria-expanded={mobileMoreOpen}
              aria-controls="mobile-more-tray"
              onClick={() => {
                setMobileSeatingOpen(false)
                setMobileMoreOpen((open) => !open)
              }}
              className={`relative inline-flex min-h-10 items-center justify-center gap-1 rounded-[2px] border px-1.5 py-1.5 text-xs font-medium whitespace-nowrap transition-colors touch-manipulation ${
                mobileMoreOpen
                  ? 'border-[var(--brass)] bg-[var(--brass)]/18 text-[var(--accent)]'
                  : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)] hover:border-[var(--brass)]'
              }`}
            >
              <span aria-hidden="true" className="text-[11px] leading-none">
                ⋯
              </span>
              <span>{t('logPanel.more')}</span>
              {(filterQuery.trim() || filterPlayerId) && (
                <span
                  aria-hidden="true"
                  className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-[var(--accent)]"
                />
              )}
            </button>
            <button
              type="button"
              data-testid="mobile-next-phase-btn"
              onClick={() => {
                setMobileMoreOpen(false)
                setNightGuidedActive(false)
                onAdvancePhase()
              }}
              className="btn-primary min-h-10 px-1.5 py-1.5 text-xs font-medium whitespace-nowrap touch-manipulation"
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
            fangGuJumpState={fangGuJumpState}
            pendingTruthHint={pendingTruthHint}
            claimedAbilityContext={claimedAbilityContext}
            customQuickActionsCount={
              pendingPlayerEffectiveRole
                ? (
                    customQuickActionsByRoleId?.[pendingPlayerEffectiveRole.id] ??
                    customQuickActionsByRoleId?.[
                      pendingPlayerEffectiveRole.id.trim().toLowerCase()
                    ] ??
                    []
                  ).length
                : 0
            }
            onManageCustomQuickActions={
              pendingPlayerEffectiveRole
                ? () =>
                    setQuickActionModalTarget({
                      role: pendingPlayerEffectiveRole,
                      isScriptGlobal: false,
                      initialDraft: null,
                    })
                : undefined
            }
            scriptGlobalQuickActionReport={scriptGlobalQuickActionReport}
            scriptGlobalQuickActionsCount={
              (
                customQuickActionsByRoleId?.[
                  SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID
                ] ?? []
              ).length
            }
            onManageScriptGlobalQuickActions={() =>
              setQuickActionModalTarget({
                role: makeScriptGlobalRole(),
                isScriptGlobal: true,
                initialDraft: null,
              })
            }
            groupQuickActionReport={pendingGroupQuickActionReport}
            groupQuickActionsCount={pendingGroupQuickActionsCount}
            storytellerAbilityContext={storytellerAbilityContext}
            onManageGroupQuickActions={(groupId: GroupEntityId) => {
              const scopeKey =
                groupId === 'storyteller'
                  ? STORYTELLER_QUICK_ACTION_KEY
                  : groupQuickActionKey(groupId)
              const scopeOptions =
                groupId === 'storyteller'
                  ? undefined
                  : buildPlayerGroupScopePair(groupId, locale)
              setQuickActionModalTarget({
                role: makeScriptGlobalRole(),
                isScriptGlobal: false,
                groupScopeKey: scopeKey,
                groupScopeOptions: scopeOptions,
                initialDraft: null,
              })
            }}
            customRoleActionsManagerOpen={Boolean(quickActionModalTarget)}
            onOpenAwardsModal={onOpenAwards}
            awardsLocked={awardsLocked}
            onAwardsLockedClick={onAwardsLockedClick}
            onSaveCustomTextAsQuickAction={(draft) =>
              handleSaveAsQuickAction(draft, activePhasePlayers)
            }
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
        activePhasePlayers={selectedPhasePlayers}
        phaseId={selectedPhase?.id}
        liveStatusSync={selectedPhaseStatusSync}
        timeline={timeline}
        phaseLabel={
          selectedPhase
            ? formatPhaseLabel(selectedPhase.kind, selectedPhase.index, locale)
            : t('logPanel.currentPhaseFallback')
        }
        nominateVoterMode={settings.lastNominateVoterMode}
        onClose={() => setShorthandOpen(false)}
        onCommit={handleCommitShorthand}
      />

      <CustomRoleQuickActionsModal
        open={Boolean(quickActionModalTarget)}
        scriptName={localizeScriptName(match.script, locale)}
        role={quickActionModalTarget?.role ?? null}
        isScriptGlobal={quickActionModalTarget?.isScriptGlobal ?? false}
        groupScopeKey={quickActionModalTarget?.groupScopeKey ?? null}
        groupScopeOptions={quickActionModalTarget?.groupScopeOptions}
        groupScopeCounts={
          quickActionModalTarget?.groupScopeOptions
            ? Object.fromEntries(
                quickActionModalTarget.groupScopeOptions.map((opt) => [
                  opt.key,
                  (
                    customQuickActionsByRoleId?.[opt.key] ??
                    customQuickActionsByRoleId?.[opt.key.toLowerCase()] ??
                    []
                  ).length,
                ]),
              )
            : undefined
        }
        onChangeGroupScopeKey={(nextKey) =>
          setQuickActionModalTarget((prev) =>
            prev ? { ...prev, groupScopeKey: nextKey } : prev,
          )
        }
        initialDraft={quickActionModalTarget?.initialDraft ?? null}
        crossScriptSources={crossScriptSources}
        allScriptRoles={match.script.roles}
        actions={
          quickActionModalTarget
            ? (() => {
                const targetKey =
                  quickActionModalTarget.groupScopeKey ??
                  quickActionModalTarget.role.id
                return (
                  customQuickActionsByRoleId?.[targetKey] ??
                  customQuickActionsByRoleId?.[targetKey.trim().toLowerCase()] ??
                  []
                )
              })()
            : []
        }
        onClose={() => setQuickActionModalTarget(null)}
        onSave={async (nextActions) => {
          if (!quickActionModalTarget) return
          const targetKey =
            quickActionModalTarget.groupScopeKey ??
            quickActionModalTarget.role.id
          await saveRoleQuickActionsForMatchScript(
            match.script,
            targetKey,
            nextActions,
          )
        }}
      />

      <AnimatePresence>
        {isActive && undoToast && (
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
            className="fixed bottom-[6.25rem] left-1/2 z-[45] flex w-[calc(100%-1.5rem)] max-w-md -translate-x-1/2 items-center justify-between gap-2.5 overflow-hidden rounded-[2px] border border-[var(--brass)] bg-[var(--ink)] px-3.5 py-2 text-xs text-[#fbf8f0] shadow-md lg:bottom-5"
          >
            <span className="min-w-0 flex-1 truncate">
              {undoToast.kind === 'delete'
                ? t('editor:logUndo.deletedToast', {
                    preview: expandLogTextPlain(
                      undoToast.preview,
                      {
                        roles: match.script.roles,
                        players: timeline.latestPlayers,
                      },
                      locale,
                    ),
                  })
                : t('logPanel.undoToast', {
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
              {undoToast.kind === 'delete'
                ? t('editor:logUndo.restore')
                : t('logPanel.undo')}
            </button>
            {motionOn && (
              <motion.span
                key={undoToast.key}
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
            onSaveAsQuickAction={(draft) => {
              const beforePlayers =
                timeline.playersBeforeEvent.get(editingEvent.id) ??
                timeline.initialPlayers
              setEditingEventId(null)
              handleSaveAsQuickAction(draft, beforePlayers)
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
