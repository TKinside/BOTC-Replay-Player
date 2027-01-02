import {
  lazy,
  Suspense,
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import {
  assignCognitiveOverrideRole as domainAssignCognitiveOverrideRole,
  assignRole as domainAssignRole,
  FABLED_AUTO_IMPORT_PAYLOAD_KEY,
  OUTCOME_SOURCE_META_KEY,
  readMatchDemonBluffs,
  readMatchFabledRoles,
  readMatchPlayerAwards,
  removeEvent as domainRemoveEvent,
  reorderEvent as domainReorderEvent,
  resolveMatchOutcome,
  setMatchDemonBluffs,
  setMatchFabledRoles,
  setMatchOutcome,
  swapPlayerSeats as domainSwapPlayerSeats,
  toggleMatchPlayerAward,
  updateEvent as domainUpdateEvent,
  updatePlayer as domainUpdatePlayer,
  updatePlayerStatusOverrides as domainUpdatePlayerStatusOverrides,
  type GameEvent,
  type ManualPlayerStatusOverrides,
  type Match,
  type UpdateEventPatch,
  type ReconcileOpeningSetupPlayerInput,
  type RoleDef,
} from '@/domain'
import { getMatchService } from '@/application'
import { warmMatchExportAssets } from '@/adapters/export'
import { officialRoleLibrary } from '@/adapters/script'
import type { LongImageExportSummary } from '@/ports'
import {
  aggregateFrequentPlayerRoster,
  analyzeTableComposition,
  buildFabledAutoImportEvents,
  composeDemonBluffsSetupSnippet,
} from '@/lib/grimoireSetup'
import {
  computeLinkedStatusWarnings,
  deriveLivePlayerStatuses,
  removePlayerStatusOverride,
} from '@/lib/playerStatusSync'
import { derivePlayerTimeline } from '@/lib/playerTimeline'
import {
  countUnassignedPlayers,
  findNextUnassignedPlayer,
} from '@/lib/roleAssignFlow'
import { localizeScriptLogoUrl, localizeScriptName } from '@/lib/roleLocalization'
import { isSampleMatch } from '@/lib/sampleMatch'
import {
  attachSavedScriptLink,
  findBestMatchingSavedScript,
  resolveScriptVersion,
} from '@/lib/scriptVersioning'
import { resolveMatchScriptCustomRoleActions } from '@/lib/customRoleQuickActions'
import {
  aggregateChatTurnsToPendingCards,
  applyRosterSyncPlan,
  buildNight1SetupActions,
  buildOccupancyMapFromSnapshot,
  buildSyncReviewItemsFromSeatDiff,
  collectReferencedPlayerIds,
  composeNight1SetupLogInput,
  detectMissingNightInfoCards,
  detectSnapshotConflict,
  resolveHudQuickMentions,
  resolveInitialSyncMode,
  translateBridgePhaseToggle,
  translateBridgeSnapshot,
  translateBridgeVoteEvent,
  type BridgeFilteredChatterItem,
  type BridgeMissingInfoCard,
  type BridgePendingCard,
  type BridgeSeatOccupancyEntry,
  type BridgeSnapshotTranslation,
  type BridgeSyncReviewActionId,
  type BridgeSyncReviewItem,
  type GrimoireBridgeEvent,
  type GrimoireBridgeStChatMessageEvent,
  type LiveBridgeEventInput,
  type LiveBridgeSyncMode,
} from '@/lib/liveBridge'
import { useAppSettings } from '../hooks/useAppSettings'
import { useCloudSync } from '../hooks/useCloudSync'
import { useCustomAwards } from '../hooks/useCustomAwards'
import { useCustomScripts } from '../hooks/useCustomScripts'
import { useLiveBridgeGate } from '../hooks/useDesktopOnlyGate'
import { useGuidedBridgeConsole } from '../hooks/useGuidedBridgeConsole'
import {
  liveBridgeController,
  useLiveBridgeSession,
} from '../hooks/useLiveBridgeSession'
import { useLocale } from '../hooks/useLocale'
import { useMatch } from '../hooks/useMatch'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { usePageTransition } from '../hooks/usePageTransition'
import { GrimoireSkeleton } from '../components/GrimoireSkeleton'
import {
  MOTION_EASE,
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
  motionTransition,
} from '../lib/motionPrefs'
import { computeAssignProgressRatio } from '../lib/dialogMotion'
import {
  resolveEditorTabDirection,
  type TransitionDirection,
} from '../lib/pageTransition'
import {
  isEditorTourDismissed,
  markEditorTourDismissed,
  type EditorTourTab,
} from '../lib/onboardingGuide'
import {
  EditorTourHintBar,
  WorkspaceSpotlightTour,
} from '../components/motion/WorkspaceSpotlightTour'
import {
  getLongImageStyleConfig,
  getPlayerNameFormatConfig,
} from '../lib/appSettings'
import {
  normalizeLongImageStyle,
  type LongImageStyleConfig,
} from '@/lib/exportStyle'
import { PinStarIcon } from '../components/DraftingIcons'
import {
  DraftingRuleDivider,
  TarotCornerBrackets,
} from '../components/GrimoireOrnaments'
import { SeatingCircle } from '../components/SeatingCircle'
import { DemonBluffsBar } from '../components/DemonBluffsBar'
import { FabledRolesBar } from '../components/FabledRolesBar'
import { TableRosterOverview } from '../components/TableRosterOverview'
import { ScriptJsonImport } from '../components/ScriptJsonImport'
import { MatchAwardsModal } from '../components/MatchAwardsModal'
import { MatchSnapshotsModal } from '../components/sync/MatchSnapshotsModal'
import { ShareItemModal } from '../components/social/ShareItemModal'
import { AddPlayersPanel } from '../components/AddPlayersPanel'
import { PlayerEditor } from '../components/PlayerEditor'
import { EventLogPanel } from '../components/EventLogPanel'
import { LiveBridgeConnectModal } from '../components/liveBridge/LiveBridgeConnectModal'
import { LiveBridgeDrawer } from '../components/liveBridge/LiveBridgeDrawer'
import { OutcomeStampBadge } from '../components/motion/OutcomeStampBadge'
import {
  CopperLockIcon,
  FeatureUnlockGate,
  useAccountFeatureGate,
} from '../components/auth/FeatureUnlockGate'
import { GrimoirePopover } from '../components/motion/GrimoirePopover'
import { ChapterOpeningCurtain } from '../components/motion/ChapterOpeningCurtain'
import { ProcessProgressCard } from '../components/motion/ProcessProgressCard'
import type { ExportResultInfo } from '../components/ExportPanel'
import { resolveMatchStatusBadge } from '../lib/matchStatusBadge'

const ReplayPlaybackPanel = lazy(() =>
  import('../components/ReplayPlaybackPanel').then((m) => ({
    default: m.ReplayPlaybackPanel,
  })),
)
const ExportPanel = lazy(() =>
  import('../components/ExportPanel').then((m) => ({
    default: m.ExportPanel,
  })),
)
const ScriptLibraryModal = lazy(() =>
  import('../components/ScriptLibraryModal').then((m) => ({
    default: m.ScriptLibraryModal,
  })),
)
const GrimoireImportModal = lazy(() =>
  import('../components/GrimoireImportModal').then((m) => ({
    default: m.GrimoireImportModal,
  })),
)

const TITLE_DEBOUNCE_MS = 300

function insertEventAtPhaseIndex(
  match: Match,
  event: GameEvent,
  phaseId: string,
  indexInPhase: number,
): Match {
  if (match.events.some((e) => e.id === event.id)) return match
  const restored: GameEvent =
    event.phaseId === phaseId ? event : { ...event, phaseId }
  const phaseEventIndices: number[] = []
  for (let i = 0; i < match.events.length; i += 1) {
    if (match.events[i]!.phaseId === phaseId) {
      phaseEventIndices.push(i)
    }
  }
  let insertAt: number
  if (phaseEventIndices.length === 0) {
    const targetPhasePos = match.phases.findIndex((p) => p.id === phaseId)
    const phasePosById = new Map(match.phases.map((p, idx) => [p.id, idx]))
    insertAt = match.events.length
    if (targetPhasePos >= 0) {
      for (let i = 0; i < match.events.length; i += 1) {
        const pos = phasePosById.get(match.events[i]!.phaseId)
        if (pos !== undefined && pos > targetPhasePos) {
          insertAt = i
          break
        }
      }
    }
  } else if (indexInPhase <= 0) {
    insertAt = phaseEventIndices[0]!
  } else if (indexInPhase >= phaseEventIndices.length) {
    insertAt = phaseEventIndices[phaseEventIndices.length - 1]! + 1
  } else {
    insertAt = phaseEventIndices[indexInPhase]!
  }
  const nextEvents = match.events.slice()
  nextEvents.splice(insertAt, 0, restored)
  return { ...match, events: nextEvents }
}

type Tab = 'table' | 'log' | 'replay' | 'export'

interface EditorTabMotionCustom {
  direction: number
  enabled: boolean
}

const EDITOR_TAB_VARIANTS = {
  initial: ({ direction, enabled }: EditorTabMotionCustom) => {
    if (!enabled) {
      return { opacity: 1, x: 0, y: 0 }
    }
    if (direction === 0) {
      return { opacity: 0, x: 0, y: 8 }
    }
    return {
      opacity: 0,
      x: direction * 14,
      y: 0,
    }
  },
  animate: ({ direction, enabled }: EditorTabMotionCustom) => ({
    opacity: 1,
    x: 0,
    y: 0,
    transition: {
      duration: enabled ? (direction === 0 ? 0.22 : 0.24) : 0,
      ease: MOTION_EASE,
    },
  }),
  exit: ({ direction, enabled }: EditorTabMotionCustom) => ({
    opacity: 0,
    x: enabled && direction !== 0 ? direction * -10 : 0,
    y: 0,
    pointerEvents: 'none' as const,
    transition: motionExitTransition(enabled, 0.15),
  }),
}

function parseInitialEditorTab(raw: string | null): Tab {
  if (raw === 'log' || raw === 'replay' || raw === 'export' || raw === 'table') {
    return raw
  }
  return 'table'
}

function matchScriptRoleIdForBridge(
  rawRoleId: string | undefined,
  roles: readonly RoleDef[],
): string | undefined {
  const trimmed = (rawRoleId ?? '').trim()
  if (!trimmed) return undefined
  const direct = roles.find((r) => r.id === trimmed)
  if (direct) return direct.id
  const clean = trimmed.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (!clean) return undefined
  const stripped = clean.replace(/old\d+$/iu, '')
  const matched = roles.find((r) => {
    const key = r.id.toLowerCase().replace(/[^a-z0-9]/g, '')
    return key === clean || (stripped.length > 0 && key === stripped)
  })
  return matched?.id
}

function resolveExportStageIndex(progress: string | null): number {
  if (!progress) return 0
  const lower = progress.toLowerCase()
  if (
    lower.includes('png') ||
    lower.includes('encode') ||
    lower.includes('finish') ||
    lower.includes('导出') ||
    lower.includes('生成') ||
    lower.includes('保存') ||
    lower.includes('编码')
  ) {
    return 2
  }
  if (
    lower.includes('layout') ||
    lower.includes('draw') ||
    lower.includes('render') ||
    lower.includes('排版') ||
    lower.includes('绘制') ||
    lower.includes('渲染') ||
    lower.includes('布局')
  ) {
    return 1
  }
  return 0
}

export function MatchEditorPage() {
  const { matchId } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const hasNewMatchCurtain = Boolean(
    (location.state as { newMatchCurtain?: boolean } | null)?.newMatchCurtain,
  )
  const [chapterCurtainOpen, setChapterCurtainOpen] = useState(hasNewMatchCurtain)
  const { locale, t } = useLocale()
  const { settings } = useAppSettings()
  const sync = useCloudSync()
  const {
    awards: customAwards,
    createAward: createCustomAward,
    updateAward: updateCustomAward,
    deleteAward: deleteCustomAward,
    moveAward: moveCustomAward,
  } = useCustomAwards()
  const {
    scripts: customScripts,
    officialRoleActions,
    importFromJsonText: importCustomScriptJson,
    saveFromSnapshot: saveScriptToLibrary,
    renameScript: renameCustomScript,
    updateScriptMetadata,
    setPrimaryVersion: setPrimaryCustomVersion,
    togglePin: togglePinCustomScript,
    markUsed: markCustomScriptUsed,
    updateRoleQuickActions: updateCustomRoleQuickActions,
    updateOfficialRoleQuickActions,
    importRoleQuickActionsMap: importCustomRoleQuickActionsMap,
    importOfficialRoleQuickActionsMap,
    deleteScript: deleteCustomScript,
  } = useCustomScripts()
  const motionOn = useMotionEnabled()
  const canUseLiveBridge = useLiveBridgeGate()
  const [liveBridgeModalOpen, setLiveBridgeModalOpen] = useState(false)
  const gate = useAccountFeatureGate()
  const featureLocked = gate.locked
  const pageTransition = usePageTransition()
  const { match, loading, error, update } = useMatch(matchId)
  const matchRef = useRef<Match | null>(null)
  const persistedMatchRef = useRef<Match | null>(null)
  const pendingMutationsRef = useRef(0)
  const runQueueRef = useRef<Promise<unknown>>(Promise.resolve())
  const assignedInBatchRef = useRef<Set<string>>(new Set())

  const [tabState, setTabState] = useState<{
    active: Tab
    dir: TransitionDirection
  }>(() => ({
    active: parseInitialEditorTab(searchParams.get('tab')),
    dir: 'none',
  }))
  const tab = tabState.active
  const [logMounted, setLogMounted] = useState(() => tab === 'log')
  if (tab === 'log' && !logMounted) {
    setLogMounted(true)
  }
  const [tourOpen, setTourOpen] = useState(() => searchParams.get('tour') === '1')
  const [awardsModalOpen, setAwardsModalOpen] = useState(false)
  const [snapshotsModalOpen, setSnapshotsModalOpen] = useState(false)
  const [shareModalOpen, setShareModalOpen] = useState(false)
  const [activeTourStepId, setActiveTourStepId] = useState<string | null>(null)
  const [tourHintDismissed, setTourHintDismissed] = useState(() =>
    isEditorTourDismissed(),
  )
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | undefined>()
  const [batchAssignMode, setBatchAssignMode] = useState(false)
  const [busy, setBusy] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [exportProgress, setExportProgress] = useState<string | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [lastExport, setLastExport] = useState<ExportResultInfo | null>(null)
  const [exportNudgeDismissed, setExportNudgeDismissed] = useState(false)
  const exportAbortRef = useRef<AbortController | null>(null)
  const lastExportUrlRef = useRef<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)

  const selectTab = useCallback(
    (nextTab: Tab) => {
      if (nextTab === 'log') setLogMounted(true)
      setTabState((prev) => ({
        active: nextTab,
        dir: resolveEditorTabDirection(prev.active, nextTab),
      }))
      setBatchAssignMode(false)
      setSelectedPlayerId(undefined)
      setStatus(null)
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          if (nextTab === 'table') {
            next.delete('tab')
          } else {
            next.set('tab', nextTab)
          }
          return next
        },
        { replace: true },
      )
    },
    [setSearchParams],
  )

  const switchWorkspaceTab = useCallback(
    (nextTab: EditorTourTab) => {
      selectTab(nextTab)
    },
    [selectTab],
  )

  const handleCloseTour = useCallback(() => {
    markEditorTourDismissed()
    setTourHintDismissed(true)
    setActiveTourStepId(null)
    setTourOpen(false)
    if (searchParams.get('tour')) {
      const next = new URLSearchParams(searchParams)
      next.delete('tour')
      setSearchParams(next, { replace: true })
    }
  }, [
    searchParams,
    setActiveTourStepId,
    setSearchParams,
    setTourHintDismissed,
    setTourOpen,
  ])

  const handleDismissTourHint = useCallback(() => {
    markEditorTourDismissed()
    setTourHintDismissed(true)
  }, [setTourHintDismissed])
  const [scriptLibraryOpen, setScriptLibraryOpen] = useState(false)
  const [scriptLibraryMounted, setScriptLibraryMounted] = useState(false)
  const [grimoireImportOpen, setGrimoireImportOpen] = useState(false)
  const [grimoireImportMounted, setGrimoireImportMounted] = useState(false)
  const [allMatchesForRoster, setAllMatchesForRoster] = useState<
    Pick<Match, 'id' | 'title' | 'updatedAt' | 'players'>[]
  >([])
  const [mobileOutcomeOpen, setMobileOutcomeOpen] = useState(false)
  const [desktopOutcomeOpen, setDesktopOutcomeOpen] = useState(false)
  const [desktopMoreToolsOpen, setDesktopMoreToolsOpen] = useState(false)
  const [scriptMenuOpen, setScriptMenuOpen] = useState(false)
  const [editingTitle, setEditingTitle] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')
  const titleCanceledRef = useRef(false)
  const titleBeforeEditRef = useRef<string>('')
  const titleDebounceRef = useRef<number | null>(null)
  const pendingTitleDraftRef = useRef<string | null>(null)
  const mobileOutcomeTriggerRef = useRef<HTMLButtonElement | null>(null)
  const desktopOutcomeTriggerRef = useRef<HTMLButtonElement | null>(null)
  const desktopMoreToolsTriggerRef = useRef<HTMLButtonElement | null>(null)
  const scriptMenuTriggerRef = useRef<HTMLButtonElement | null>(null)
  const editorHeaderRef = useRef<HTMLDivElement | null>(null)
  const [editorStickyTop, setEditorStickyTop] = useState(66)
  const [mobileAddPlayersOverride, setMobileAddPlayersOverride] = useState<boolean | null>(null)
  const [desktopAddPlayersOverride, setDesktopAddPlayersOverride] = useState<boolean | null>(null)
  const [styleOverridesMatchId, setStyleOverridesMatchId] = useState(matchId)
  const [exportStyleOverrides, setExportStyleOverrides] = useState<
    Partial<LongImageStyleConfig>
  >({})
  const [highlightedEventId, setHighlightedEventId] = useState<string | null>(
    null,
  )
  const [dismissedWarningIds, setDismissedWarningIds] = useState<Set<string>>(
    () => new Set(),
  )

  if (styleOverridesMatchId !== matchId) {
    const nextInitialTab = parseInitialEditorTab(searchParams.get('tab'))
    setStyleOverridesMatchId(matchId)
    setExportStyleOverrides({})
    setHighlightedEventId(null)
    setDismissedWarningIds(new Set())
    setEditingTitle(false)
    setTitleDraft('')
    setDesktopMoreToolsOpen(false)
    setMobileAddPlayersOverride(null)
    setDesktopAddPlayersOverride(null)
    setChapterCurtainOpen(hasNewMatchCurtain)
    setTabState({
      active: nextInitialTab,
      dir: 'none',
    })
    setLogMounted(nextInitialTab === 'log')
  }

  useEffect(() => {
    if (!hasNewMatchCurtain) return
    navigate(location.pathname + location.search, {
      replace: true,
      state: null,
    })
  }, [hasNewMatchCurtain, location.pathname, location.search, navigate])

  const hasMatch = Boolean(match)
  useEffect(() => {
    if (!hasMatch) return undefined
    const el = editorHeaderRef.current
    if (!el) return undefined
    const update = () => {
      const next = el.getBoundingClientRect().height
      if (next > 0) {
        setEditorStickyTop((prev) => (prev === next ? prev : next))
      }
    }
    update()
    if (typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver(update)
    observer.observe(el)
    return () => {
      observer.disconnect()
    }
  }, [hasMatch])

  const globalExportStyle = useMemo(
    () => getLongImageStyleConfig(settings),
    [settings],
  )
  const effectiveExportStyle = useMemo(
    () =>
      normalizeLongImageStyle({
        ...globalExportStyle,
        ...exportStyleOverrides,
      }),
    [globalExportStyle, exportStyleOverrides],
  )

  const warmAssetSignature = useMemo(() => {
    if (!match) return ''
    return [
      match.id,
      locale,
      match.script.id,
      match.script.logoUrl ?? '',
      match.events.length,
      readMatchDemonBluffs(match).join(','),
      ...match.players.map(
        (p) => `${p.id}:${p.roleId ?? ''}:${p.cognitiveOverrideRoleId ?? ''}`,
      ),
    ].join('|')
  }, [match, locale])

  useEffect(() => {
    if (pendingMutationsRef.current === 0) {
      matchRef.current = match
      persistedMatchRef.current = match
    }
  }, [match])

  useEffect(() => {
    let cancelled = false
    void getMatchService()
      .listMatchSummaries()
      .then((summaries) => {
        if (cancelled) return
        setAllMatchesForRoster(
          summaries.map((s) => ({
            id: s.id,
            title: s.title,
            updatedAt: s.updatedAt,
            players: s.playerNames.map((name, seatIndex) => ({
              id: `${s.id}-p-${seatIndex}`,
              seatIndex,
              name,
            })),
          })),
        )
      })
      .catch(() => {
        // Ignore non-critical roster aggregation errors
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const current = matchRef.current
    if (!current || !warmAssetSignature) return
    warmMatchExportAssets(current, locale)
  }, [warmAssetSignature, locale])

  const editorTimeline = useMemo(
    () => (match ? derivePlayerTimeline(match) : null),
    [match],
  )
  const editorStatusSync = useMemo(
    () =>
      match && editorTimeline
        ? deriveLivePlayerStatuses(match, editorTimeline)
        : null,
    [match, editorTimeline],
  )
  const linkedStatusWarnings = useMemo(
    () =>
      match && editorTimeline && editorStatusSync
        ? computeLinkedStatusWarnings(
            match,
            editorTimeline,
            editorStatusSync,
            locale,
          )
        : [],
    [match, editorTimeline, editorStatusSync, locale],
  )
  const visibleLinkedWarnings = useMemo(
    () => linkedStatusWarnings.filter((w) => !dismissedWarningIds.has(w.id)),
    [linkedStatusWarnings, dismissedWarningIds],
  )

  const handleJumpToEvent = useCallback(
    (eventId: string) => {
      if (!eventId) return
      setHighlightedEventId(eventId)
      if (tab !== 'log') {
        selectTab('log')
      }
    },
    [selectTab, tab],
  )
  const handleClearHighlight = useCallback(() => {
    setHighlightedEventId(null)
  }, [])

  const tableComposition = useMemo(
    () =>
      match
        ? analyzeTableComposition(match.players, match.script.roles, locale)
        : null,
    [match, locale],
  )
  const rosterSuggestions = useMemo(() => {
    if (!match) return undefined
    return aggregateFrequentPlayerRoster(
      allMatchesForRoster,
      match.id,
      match.players.map((p) => p.name),
    )
  }, [allMatchesForRoster, match])

  useEffect(() => {
    return () => {
      exportAbortRef.current?.abort()
      if (lastExportUrlRef.current) {
        URL.revokeObjectURL(lastExportUrlRef.current)
        lastExportUrlRef.current = null
      }
    }
  }, [])

  const selectedPlayer = useMemo(
    () => match?.players.find((p) => p.id === selectedPlayerId) ?? null,
    [match, selectedPlayerId],
  )
  const unassignedCount = useMemo(
    () => (match ? countUnassignedPlayers(match.players) : 0),
    [match],
  )
  const resolvedOutcome = useMemo(
    () => (match ? resolveMatchOutcome(match) : null),
    [match],
  )
  const outcomeSelectValue = useMemo(() => {
    if (
      !match ||
      !match.outcome ||
      match.meta?.[OUTCOME_SOURCE_META_KEY] !== 'manual'
    ) {
      return 'auto'
    }
    if (match.outcome.winner === 'good') return 'good'
    if (match.outcome.winner === 'evil') return 'evil'
    if (match.outcome.winner === 'unset') return 'ongoing'
    const note = match.outcome.note?.trim() ?? ''
    return !note || note === '平局' || note === 'draw' ? 'draw' : 'custom'
  }, [match])

  const service = getMatchService()

  const run = useCallback(
    (
      action: (current: Match) => Promise<Match>,
      options?: {
        blocking?: boolean
        optimistic?: (current: Match) => Match
      },
    ): Promise<Match | undefined> => {
      const blocking = options?.blocking === true
      const optimisticTransform = options?.optimistic
      pendingMutationsRef.current += 1
      if (optimisticTransform && matchRef.current) {
        const previewNext = optimisticTransform(matchRef.current)
        if (previewNext !== matchRef.current) {
          matchRef.current = previewNext
          update(previewNext)
        }
      }
      const task = runQueueRef.current.then(async () => {
        const base = persistedMatchRef.current ?? matchRef.current
        if (!base) {
          pendingMutationsRef.current = Math.max(
            0,
            pendingMutationsRef.current - 1,
          )
          return undefined
        }
        if (blocking) setBusy(true)
        setStatus(null)
        try {
          const next = await action(base)
          persistedMatchRef.current = next
          pendingMutationsRef.current = Math.max(
            0,
            pendingMutationsRef.current - 1,
          )
          if (pendingMutationsRef.current === 0) {
            matchRef.current = next
            update(next)
          }
          return next
        } catch (e) {
          pendingMutationsRef.current = Math.max(
            0,
            pendingMutationsRef.current - 1,
          )
          if (optimisticTransform && pendingMutationsRef.current === 0) {
            const reverted = persistedMatchRef.current
            if (reverted) {
              matchRef.current = reverted
              update(reverted)
            }
          }
          const message =
            e instanceof Error ? e.message : t('editor:page.actionFailed')
          console.error('[MatchEditor]', message, e)
          setStatus(message)
          return undefined
        } finally {
          if (blocking) setBusy(false)
        }
      })
      runQueueRef.current = task.catch(() => undefined)
      return task
    },
    [t, update],
  )

  const persistTitleRaw = useCallback(
    (rawTitle: string) => {
      const service = getMatchService()
      const trimmed = rawTitle.trim().slice(0, 80)
      const nextTitle = trimmed.length > 0 ? trimmed : undefined
      void run((current) => service.setTitle(current, rawTitle), {
        optimistic: (current) =>
          (current.title ?? undefined) === nextTitle
            ? current
            : { ...current, title: nextTitle },
      })
    },
    [run],
  )

  const flushPendingTitleSave = useCallback(() => {
    if (titleDebounceRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(titleDebounceRef.current)
      titleDebounceRef.current = null
    }
    const pending = pendingTitleDraftRef.current
    if (pending !== null) {
      pendingTitleDraftRef.current = null
      persistTitleRaw(pending)
    }
  }, [persistTitleRaw])

  useEffect(() => {
    return () => {
      if (titleDebounceRef.current !== null && typeof window !== 'undefined') {
        window.clearTimeout(titleDebounceRef.current)
        titleDebounceRef.current = null
      }
      const pending = pendingTitleDraftRef.current
      if (pending !== null) {
        pendingTitleDraftRef.current = null
        persistTitleRaw(pending)
      }
    }
  }, [matchId, persistTitleRaw])

  const handleSelectSeatOnTable = useCallback((id: string) => {
    setBatchAssignMode(false)
    setSelectedPlayerId((cur) => (cur === id ? undefined : id))
  }, [])

  const handleSwapSeatsOnTable = useCallback(
    (playerIdA: string, playerIdB: string) => {
      const service = getMatchService()
      void run(
        (current) => service.swapPlayerSeats(current, playerIdA, playerIdB),
        {
          optimistic: (current) =>
            domainSwapPlayerSeats(current, playerIdA, playerIdB),
        },
      )
    },
    [run],
  )

  const handleAdvancePhaseLog = useCallback(() => {
    const service = getMatchService()
    void run((current) => service.advancePhase(current))
  }, [run])

  const handleRemovePhaseLog = useCallback(
    (phaseId: string) => {
      const service = getMatchService()
      void run((current) => service.removePhase(current, phaseId))
    },
    [run],
  )

  const handleRemoveEventLog = useCallback(
    (eventId: string) => {
      const service = getMatchService()
      void run((current) => service.removeEvent(current, eventId), {
        optimistic: (current) => domainRemoveEvent(current, eventId),
      })
    },
    [run],
  )

  const handleRestoreEventLog = useCallback(
    (event: GameEvent, phaseId: string, indexInPhase: number) => {
      const service = getMatchService()
      void run(
        (current) =>
          service.save(
            insertEventAtPhaseIndex(current, event, phaseId, indexInPhase),
          ),
        {
          optimistic: (current) =>
            insertEventAtPhaseIndex(current, event, phaseId, indexInPhase),
        },
      )
    },
    [run],
  )

  const handleReorderEventLog = useCallback(
    (eventId: string, targetPhaseId: string, targetIndex: number) => {
      const service = getMatchService()
      void run(
        (current) =>
          service.reorderEvent(current, eventId, targetPhaseId, targetIndex),
        {
          optimistic: (current) =>
            domainReorderEvent(current, eventId, targetPhaseId, targetIndex),
        },
      )
    },
    [run],
  )

  const handleUpdateEventLog = useCallback(
    (eventId: string, patch: UpdateEventPatch) => {
      const service = getMatchService()
      void run((current) => service.updateEvent(current, eventId, patch), {
        optimistic: (current) => domainUpdateEvent(current, eventId, patch),
      })
    },
    [run],
  )

  const handleUpdateStatusOverridesLog = useCallback(
    (overrides: ManualPlayerStatusOverrides) => {
      const service = getMatchService()
      void run(
        (current) => service.updatePlayerStatusOverrides(current, overrides),
        {
          optimistic: (current) =>
            domainUpdatePlayerStatusOverrides(current, overrides),
        },
      )
    },
    [run],
  )

  const handleRecordEventLog = useCallback(
    async (
      input: Parameters<ReturnType<typeof getMatchService>['recordEvent']>[1],
    ) => {
      const service = getMatchService()
      const saved = await run((current) => service.recordEvent(current, input))
      return saved?.events[saved.events.length - 1]
    },
    [run],
  )

  const handleOpenAwardsModal = useCallback(() => {
    setAwardsModalOpen(true)
  }, [])

  const handleGoToLogFromReplay = useCallback(() => {
    selectTab('log')
  }, [selectTab])

  const guidedIncomingChatRef = useRef<
    ((ev: GrimoireBridgeStChatMessageEvent) => { consumed: boolean }) | null
  >(null)

  const reconcileSnapshotWithOccupancy = useCallback(
    async (
      current: Match,
      translated: Extract<BridgeSnapshotTranslation, { ok: true }>,
      occupancyMap: Readonly<Record<string, BridgeSeatOccupancyEntry>>,
      syncMode: LiveBridgeSyncMode,
    ): Promise<Match> => {
      const ordered = current.players
        .slice()
        .sort((a, b) => a.seatIndex - b.seatIndex)
      const existingById = new Map(ordered.map((p) => [p.id, p]))
      const playerIdByGrimoireId = new Map<string, string>()
      for (const [pid, occ] of Object.entries(occupancyMap)) {
        const gid = occ.grimoirePlayerId.trim()
        if (gid && existingById.has(pid)) {
          playerIdByGrimoireId.set(gid, pid)
        }
      }
      const claimedIds = new Set<string>()
      const reconcilePlayers: ReconcileOpeningSetupPlayerInput[] =
        translated.seats.map((seat, idx) => {
          const gid = (seat.grimoirePlayerId ?? '').trim()
          let matchedId: string | undefined
          if (gid) {
            const byGid = playerIdByGrimoireId.get(gid)
            if (byGid && !claimedIds.has(byGid)) {
              matchedId = byGid
            }
          }
          if (!matchedId) {
            const bySeat = ordered[idx]?.id
            if (bySeat && !claimedIds.has(bySeat)) {
              matchedId = bySeat
            }
          }
          if (matchedId) claimedIds.add(matchedId)
          return {
            ...seat.player,
            ...(matchedId ? { existingPlayerId: matchedId } : {}),
          }
        })

      const referencedIds = collectReferencedPlayerIds(current)
      let next = await service.reconcileGrimoireSnapshot(current, {
        script: translated.scriptChanged ? translated.scriptSnapshot : undefined,
        players: reconcilePlayers,
        demonBluffRoleIds: translated.demonBluffRoleIds,
        preserveExtraTailPlayers: syncMode === 'live_recording',
        preserveEmptySeatNamesForIds:
          syncMode === 'live_recording' ? referencedIds : undefined,
      })
      if (
        translated.isNight &&
        next.phases.length === 1 &&
        next.phases[0]?.kind === 'setup'
      ) {
        next = await service.advancePhase(next)
      }
      liveBridgeController.setSeatOccupancy(
        buildOccupancyMapFromSnapshot(next, translated),
      )
      liveBridgeController.setSimulatorIsNight(translated.isNight)
      liveBridgeController.setSnapshotWarnings(translated.warnings)
      return next
    },
    [service],
  )

  const handleAttachedBridgeEvents = useCallback(
    (events: GrimoireBridgeEvent[]) => {
      if (!canUseLiveBridge || events.length === 0) return
      void run(async (initialMatch) => {
        let current = initialMatch
        const snap = liveBridgeController.getSnapshot()
        const activeRoomId =
          snap.roomId ?? (snap.connectionChannel === 'direct' ? 'direct' : null)
        let maxSeq = 0

        const persistMeta = async (target: Match, seq: number): Promise<Match> => {
          if (!activeRoomId || seq <= 0) return target
          const prevMeta = (target.meta ?? {}) as Record<string, unknown>
          const prevBridge =
            typeof prevMeta.liveBridge === 'object' && prevMeta.liveBridge !== null
              ? (prevMeta.liveBridge as { roomId?: string; lastAppliedSeq?: number })
              : {}
          const nextSeq = Math.max(prevBridge.lastAppliedSeq ?? 0, seq)
          if (
            prevBridge.roomId === activeRoomId &&
            prevBridge.lastAppliedSeq === nextSeq
          ) {
            return target
          }
          return service.save({
            ...target,
            meta: {
              ...prevMeta,
              liveBridge: {
                roomId: activeRoomId,
                lastAppliedSeq: nextSeq,
              },
            },
          })
        }

        for (const ev of events) {
          maxSeq = Math.max(maxSeq, ev.seq)
          const latestSnap = liveBridgeController.getSnapshot()

          if (ev.kind === 'snapshot') {
            const translated = translateBridgeSnapshot(ev, {
              currentScript: current.script,
              savedScripts: customScripts,
              locale,
            })
            if (translated.ok) {
              liveBridgeController.setSnapshotWarnings(translated.warnings)
              if (current.players.length === 0) {
                current = await service.applyGrimoireOpeningImport(current, {
                  script: translated.scriptChanged
                    ? translated.scriptSnapshot
                    : undefined,
                  players: translated.seats.map((s) => s.player),
                  demonBluffRoleIds: translated.demonBluffRoleIds,
                })
                if (
                  translated.isNight &&
                  current.phases.length === 1 &&
                  current.phases[0]?.kind === 'setup'
                ) {
                  current = await service.advancePhase(current)
                }
                liveBridgeController.setSeatOccupancy(
                  buildOccupancyMapFromSnapshot(current, translated),
                )
                liveBridgeController.setSimulatorIsNight(translated.isNight)
              } else {
                const conflict = detectSnapshotConflict(current, translated)
                if (conflict.hasConflict) {
                  const nowIso = ev.occurredAt || new Date().toISOString()
                  const activePhaseId =
                    current.phases[current.phases.length - 1]?.id ?? 'setup'
                  const conflictItem: BridgeSyncReviewItem = {
                    id: `review:snapshot_conflict:${ev.seq}`,
                    kind: 'snapshot_conflict',
                    phaseId: activePhaseId,
                    title: t('editor:liveBridge.syncReview.snapshotConflictTitle'),
                    detail: conflict.scriptChanged
                      ? t(
                          'editor:liveBridge.syncReview.snapshotConflictDetailScript',
                        )
                      : t(
                          'editor:liveBridge.syncReview.snapshotConflictDetailRoles',
                          { count: conflict.changedRoleCount },
                        ),
                    dedupeKey: 'snapshot:conflict',
                    actions: [
                      {
                        id: 'create_new_match',
                        label: t(
                          'editor:liveBridge.syncReview.actionCreateNewMatch',
                        ),
                        tone: 'primary',
                      },
                      {
                        id: 'reconcile_current',
                        label: t(
                          'editor:liveBridge.syncReview.actionReconcileCurrent',
                        ),
                        tone: 'secondary',
                      },
                      {
                        id: 'dismiss',
                        label: t('editor:liveBridge.ignoreBtn'),
                        tone: 'ghost',
                      },
                    ],
                    snapshotEvent: ev,
                    createdAt: nowIso,
                    updatedAt: nowIso,
                  }
                  liveBridgeController.upsertSyncReviewItems([conflictItem])
                } else {
                  current = await reconcileSnapshotWithOccupancy(
                    current,
                    translated,
                    latestSnap.seatOccupancyByPlayerId,
                    latestSnap.syncMode,
                  )
                }
              }
            }
            continue
          }

          if (ev.kind === 'roster_sync') {
            const plan = applyRosterSyncPlan(
              current,
              ev,
              latestSnap.seatOccupancyByPlayerId,
              latestSnap.syncMode,
              locale,
            )
            if (plan.matchChanged) {
              current = await service.save(plan.nextMatch)
            }
            liveBridgeController.setSeatOccupancy(plan.nextOccupancyMap)
            if (plan.reviewItems.length > 0) {
              liveBridgeController.upsertSyncReviewItems(plan.reviewItems)
            }
            continue
          }

          if (ev.kind === 'phase_toggle') {
            liveBridgeController.setSimulatorIsNight(ev.isNight)
            const lastPhase = current.phases[current.phases.length - 1]
            const prevPhase = current.phases[current.phases.length - 2]
            const targetKind = ev.isNight ? 'night' : 'day'
            if (
              lastPhase &&
              prevPhase &&
              latestSnap.lastBridgeCreatedPhaseId === lastPhase.id &&
              prevPhase.kind === targetKind &&
              !current.events.some((e) => e.phaseId === lastPhase.id)
            ) {
              current = await service.removePhase(current, lastPhase.id)
              liveBridgeController.setLastBridgeCreatedPhaseId(null)
              continue
            }

            const toggle = translateBridgePhaseToggle(ev, current.phases, locale)
            if (toggle.changed) {
              current = await service.advancePhase(current)
              let latestAfter = current.phases[current.phases.length - 1]
              if (toggle.kind === 'day' && latestAfter?.kind === 'night') {
                current = await service.advancePhase(current)
                latestAfter = current.phases[current.phases.length - 1]
              }
              liveBridgeController.setLastBridgeCreatedPhaseId(
                latestAfter?.id ?? null,
              )
              if (
                latestAfter &&
                ((latestAfter.kind === 'day' && latestAfter.index >= 1) ||
                  (latestAfter.kind === 'night' && latestAfter.index >= 2)) &&
                !latestSnap.syncModeManualOverride &&
                latestSnap.syncMode === 'setup_calibration'
              ) {
                liveBridgeController.setSyncMode('live_recording', false)
              }
            }
            continue
          }

          const activePhase = current.phases[current.phases.length - 1]
          if (!activePhase) continue

          if (ev.kind === 'vote_recorded') {
            const voteInput = translateBridgeVoteEvent(ev, {
              players: current.players,
              locale,
            })
            current = await service.recordEvent(current, {
              ...voteInput,
              phaseId: activePhase.id,
            })
            if (
              !latestSnap.syncModeManualOverride &&
              latestSnap.syncMode === 'setup_calibration'
            ) {
              liveBridgeController.setSyncMode('live_recording', false)
            }
            continue
          }

          if (ev.kind === 'execution_marked' || ev.kind === 'seat_state_diff') {
            if (latestSnap.syncMode === 'setup_calibration') {
              if (
                ev.kind === 'seat_state_diff' &&
                ev.roleId !== undefined &&
                ev.roleId !== ev.prevRoleId
              ) {
                const matchedPlayer = current.players.find(
                  (p) => p.seatIndex === ev.seatIndex,
                )
                if (matchedPlayer) {
                  const resolvedRoleId = matchScriptRoleIdForBridge(
                    ev.roleId,
                    current.script.roles,
                  )
                  current = await service.assignRole(
                    current,
                    matchedPlayer.id,
                    resolvedRoleId,
                  )
                }
              }
              continue
            }

            const nowMs = Date.now()
            const recentGuidedCommits =
              liveBridgeController.getRecentGuidedStatusCommits(nowMs)
            const reviewRes = buildSyncReviewItemsFromSeatDiff(
              ev,
              current,
              activePhase.id,
              recentGuidedCommits,
              nowMs,
              locale,
              latestSnap.syncReviewItems,
            )
            if (reviewRes.clearDedupKeys.length > 0) {
              liveBridgeController.clearSyncReviewItemsByDedupKeys(
                reviewRes.clearDedupKeys,
              )
            }
            if (reviewRes.items.length > 0) {
              liveBridgeController.upsertSyncReviewItems(reviewRes.items)
            }
            continue
          }

          if (ev.kind === 'st_chat_message') {
            const guidedResult = guidedIncomingChatRef.current?.(ev)
            if (guidedResult?.consumed) {
              continue
            }
            const existingInPhase = latestSnap.pendingCards.filter(
              (c) => c.phaseId === activePhase.id,
            )
            const settled = liveBridgeController.getSettledPlayerIds(activePhase.id)
            const agg = aggregateChatTurnsToPendingCards(
              [ev],
              {
                match: current,
                phase: activePhase,
                settledPlayerIds: settled,
                locale,
              },
              {
                autoCommitSimpleQa: latestSnap.autoCommitSimpleQa,
                existingCards: existingInPhase,
              },
            )
            if (agg.discardedWraithCount > 0) {
              liveBridgeController.incrementWraithStripped(agg.discardedWraithCount)
            }
            if (agg.filteredChatter.length > 0) {
              liveBridgeController.appendFilteredChatter(agg.filteredChatter)
            }
            for (const card of agg.pendingCards) {
              const hasStReply = card.turns.some(
                (turn) => turn.direction === 'st_to_player',
              )
              if (card.autoCommitEligible && hasStReply) {
                current = await service.recordEvent(current, {
                  ...card.eventInput,
                  phaseId: activePhase.id,
                })
                liveBridgeController.markPlayerSettled(
                  activePhase.id,
                  card.matchedPlayerId ?? card.playerId,
                )
                liveBridgeController.removePendingCard(card.id)
              } else {
                liveBridgeController.upsertPendingCards([card])
              }
            }
          }
        }

        if (maxSeq > 0) {
          current = await persistMeta(current, maxSeq)
        }
        return current
      })
    },
    [
      canUseLiveBridge,
      customScripts,
      locale,
      reconcileSnapshotWithOccupancy,
      run,
      service,
      t,
    ],
  )

  const liveBridge = useLiveBridgeSession({
    onEvents: canUseLiveBridge ? handleAttachedBridgeEvents : undefined,
  })

  const liveBridgeRoomParam = searchParams.get('liveBridgeRoom')
  const attachedRoomKeyRef = useRef<string | null>(null)
  const syncModeInitMatchIdRef = useRef<string | null>(null)
  const loadedMatchId = match?.id
  const { hydrateMatchSession } = liveBridge
  useEffect(() => {
    if (!canUseLiveBridge || !loadedMatchId) return
    if (syncModeInitMatchIdRef.current !== loadedMatchId) {
      syncModeInitMatchIdRef.current = loadedMatchId
      const hydrated = hydrateMatchSession(loadedMatchId)
      const currentMatch = matchRef.current
      if (
        !hydrated &&
        currentMatch &&
        !liveBridgeController.getSnapshot().syncModeManualOverride
      ) {
        liveBridgeController.setSyncMode(
          resolveInitialSyncMode(currentMatch),
          false,
        )
      }
    }
  }, [canUseLiveBridge, hydrateMatchSession, loadedMatchId])

  useEffect(() => {
    if (!canUseLiveBridge || !loadedMatchId || !liveBridgeRoomParam) return
    const key = `${loadedMatchId}:${liveBridgeRoomParam}`
    if (attachedRoomKeyRef.current === key) return
    attachedRoomKeyRef.current = key
    const currentMatch = matchRef.current
    const savedMeta = currentMatch?.meta?.liveBridge as
      | { roomId?: string; lastAppliedSeq?: number }
      | undefined
    const savedSeq =
      savedMeta?.roomId === liveBridgeRoomParam &&
      typeof savedMeta.lastAppliedSeq === 'number'
        ? savedMeta.lastAppliedSeq
        : 0
    liveBridgeController.attachExistingRoom(
      liveBridgeRoomParam,
      loadedMatchId,
      savedSeq,
    )
  }, [canUseLiveBridge, liveBridgeRoomParam, loadedMatchId])

  const handleDisconnectLiveBridge = useCallback(async () => {
    await liveBridgeController.disconnect()
    if (searchParams.get('liveBridgeRoom')) {
      const next = new URLSearchParams(searchParams)
      next.delete('liveBridgeRoom')
      setSearchParams(next, { replace: true })
    }
  }, [searchParams, setSearchParams])

  const handleSaveCurrentScriptToLibrary = useCallback(async () => {
    const currentMatch = matchRef.current
    if (!currentMatch) return
    const res = await saveScriptToLibrary(currentMatch.script)
    await run((current) =>
      service.setScriptSnapshot(
        current,
        attachSavedScriptLink(current.script, res.script),
      ),
    )
    setStatus(
      res.outcome === 'created-version'
        ? t('editor:page.createdNewVersionInLibrary', {
            name: res.script.name,
            version: res.script.version ?? '',
          })
        : res.outcome === 'updated-same'
          ? t('editor:page.updatedSameVersionInLibrary', {
              name: res.script.name,
            })
          : t('editor:page.savedToLibrary', {
              name: res.script.name,
            }),
    )
  }, [run, saveScriptToLibrary, service, t])

  const latestActivePhase = match?.phases[match.phases.length - 1]
  const matchCustomQuickActions = useMemo(
    () =>
      match
        ? resolveMatchScriptCustomRoleActions(
            match.script,
            customScripts,
            officialRoleActions,
          )
        : undefined,
    [match, customScripts, officialRoleActions],
  )

  const handleRecordGuidedBridgeEvent = useCallback(
    async (input: LiveBridgeEventInput, phaseId: string) => {
      await run((current) =>
        service.recordEvent(current, {
          ...input,
          phaseId,
        }),
      )
      const snap = liveBridgeController.getSnapshot()
      if (!snap.syncModeManualOverride && snap.syncMode === 'setup_calibration') {
        liveBridgeController.setSyncMode('live_recording', false)
      }
    },
    [run, service],
  )

  const handleResolveSyncReview = useCallback(
    async (itemId: string, action: BridgeSyncReviewActionId) => {
      const snap = liveBridgeController.getSnapshot()
      const item = snap.syncReviewItems.find((x) => x.id === itemId)
      if (!item) return

      if (action === 'dismiss') {
        liveBridgeController.removeSyncReviewItem(itemId)
        return
      }

      if (action === 'create_new_match') {
        if (!item.snapshotEvent) {
          liveBridgeController.removeSyncReviewItem(itemId)
          return
        }
        const snapEvent = item.snapshotEvent
        const translated = translateBridgeSnapshot(snapEvent, {
          currentScript: officialRoleLibrary.buildEditionSnapshot('tb', locale),
          savedScripts: customScripts,
          locale,
        })
        if (!translated.ok) {
          setStatus(translated.message)
          return
        }
        const activeBridgeId =
          snap.roomId ?? (snap.connectionChannel === 'direct' ? 'direct' : 'live')
        const created = await service.createFromScriptSnapshot(
          translated.scriptSnapshot,
          translated.roomLabel,
          {
            initialPhaseMode: translated.isNight
              ? 'setup-and-night1'
              : 'setup-only',
            autoImportScriptFabled: settings.autoImportScriptFabled,
            locale,
          },
        )
        const applied = await service.applyGrimoireOpeningImport(created, {
          script: translated.scriptSnapshot,
          players: translated.seats.map((s) => s.player),
          demonBluffRoleIds: translated.demonBluffRoleIds,
        })
        const saved = await service.save({
          ...applied,
          meta: {
            ...(applied.meta ?? {}),
            liveBridge: {
              roomId: activeBridgeId,
              lastAppliedSeq: snapEvent.seq,
            },
          },
        })
        liveBridgeController.clearAllSyncReviewItems()
        liveBridgeController.setSeatOccupancy(
          buildOccupancyMapFromSnapshot(saved, translated),
        )
        liveBridgeController.setSnapshotWarnings(translated.warnings)
        liveBridgeController.setSyncMode('setup_calibration', false)
        liveBridgeController.setLastBridgeCreatedPhaseId(null)
        liveBridgeController.bindToMatch(
          saved.id,
          snapEvent.seq,
          translated.isNight,
        )
        navigate(
          snap.roomId
            ? `/matches/${saved.id}?tab=log&liveBridgeRoom=${encodeURIComponent(snap.roomId)}`
            : `/matches/${saved.id}?tab=log`,
        )
        return
      }

      await run(async (current) => {
        if (action === 'commit_log') {
          if (!item.eventInput) {
            liveBridgeController.removeSyncReviewItem(itemId)
            return current
          }
          const targetPhase =
            current.phases.find((p) => p.id === item.phaseId) ??
            current.phases[current.phases.length - 1]
          if (!targetPhase) return current
          const next = await service.recordEvent(current, {
            ...item.eventInput,
            phaseId: targetPhase.id,
          })
          const latestSnap = liveBridgeController.getSnapshot()
          if (
            !latestSnap.syncModeManualOverride &&
            latestSnap.syncMode === 'setup_calibration'
          ) {
            liveBridgeController.setSyncMode('live_recording', false)
          }
          liveBridgeController.removeSyncReviewItem(itemId)
          return next
        }

        if (action === 'patch_base_setup') {
          if (item.playerId) {
            const resolvedRoleId = matchScriptRoleIdForBridge(
              item.roleId,
              current.script.roles,
            )
            const next = await service.assignRole(
              current,
              item.playerId,
              resolvedRoleId,
            )
            liveBridgeController.removeSyncReviewItem(itemId)
            return next
          }
          liveBridgeController.removeSyncReviewItem(itemId)
          return current
        }

        if (action === 'set_cognitive_override') {
          if (item.playerId && item.cognitiveOverrideRoleId) {
            const next = await service.assignCognitiveOverrideRole(
              current,
              item.playerId,
              item.cognitiveOverrideRoleId,
            )
            liveBridgeController.removeSyncReviewItem(itemId)
            return next
          }
          liveBridgeController.removeSyncReviewItem(itemId)
          return current
        }

        if (action === 'migrate_role_to_new_seat') {
          if (item.fromPlayerId && item.toPlayerId) {
            const fromPlayer = current.players.find(
              (p) => p.id === item.fromPlayerId,
            )
            const toPlayer = current.players.find(
              (p) => p.id === item.toPlayerId,
            )
            if (fromPlayer && toPlayer) {
              let next = await service.updatePlayer(current, toPlayer.id, {
                roleId: fromPlayer.roleId,
                cognitiveOverrideRoleId: fromPlayer.cognitiveOverrideRoleId,
              })
              next = await service.updatePlayer(next, fromPlayer.id, {
                roleId: undefined,
                cognitiveOverrideRoleId: undefined,
              })
              liveBridgeController.removeSyncReviewItem(itemId)
              return next
            }
          }
          liveBridgeController.removeSyncReviewItem(itemId)
          return current
        }

        if (action === 'remove_seat') {
          if (item.playerId) {
            const next = await service.removePlayer(current, item.playerId)
            liveBridgeController.removeSyncReviewItem(itemId)
            return next
          }
          liveBridgeController.removeSyncReviewItem(itemId)
          return current
        }

        if (action === 'reconcile_current') {
          if (item.snapshotEvent) {
            const translated = translateBridgeSnapshot(item.snapshotEvent, {
              currentScript: current.script,
              savedScripts: customScripts,
              locale,
            })
            if (translated.ok) {
              const latestSnap = liveBridgeController.getSnapshot()
              const next = await reconcileSnapshotWithOccupancy(
                current,
                translated,
                latestSnap.seatOccupancyByPlayerId,
                latestSnap.syncMode,
              )
              liveBridgeController.removeSyncReviewItem(itemId)
              return next
            }
          }
          liveBridgeController.removeSyncReviewItem(itemId)
          return current
        }

        liveBridgeController.removeSyncReviewItem(itemId)
        return current
      })
    },
    [
      customScripts,
      locale,
      navigate,
      reconcileSnapshotWithOccupancy,
      run,
      service,
      settings.autoImportScriptFabled,
    ],
  )

  const handleCommitPendingBridgeCard = useCallback(
    async (card: BridgePendingCard, overrideText?: string) => {
      await run(async (current) => {
        const targetPhase =
          current.phases.find((p) => p.id === card.phaseId) ??
          current.phases[current.phases.length - 1]
        if (!targetPhase) return current
        const next = await service.recordEvent(current, {
          ...card.eventInput,
          text: overrideText ?? card.suggestedText,
          phaseId: targetPhase.id,
        })
        liveBridgeController.markPlayerSettled(
          targetPhase.id,
          card.matchedPlayerId ?? card.playerId,
        )
        liveBridgeController.removePendingCard(card.id)
        const latestSnap = liveBridgeController.getSnapshot()
        if (
          !latestSnap.syncModeManualOverride &&
          latestSnap.syncMode === 'setup_calibration'
        ) {
          liveBridgeController.setSyncMode('live_recording', false)
        }
        return next
      })
    },
    [run, service],
  )

  const handleCommitPassiveChatById = useCallback(
    async (cardId: string) => {
      const card = liveBridgeController
        .getSnapshot()
        .pendingCards.find((c) => c.id === cardId)
      if (!card) return
      await handleCommitPendingBridgeCard(card)
    },
    [handleCommitPendingBridgeCard],
  )

  const handleAddFreeLogFromHud = useCallback(
    async (text: string, phaseId?: string) => {
      const trimmed = text.trim()
      if (!trimmed) return
      await run(async (current) => {
        const targetPhase =
          (phaseId ? current.phases.find((p) => p.id === phaseId) : undefined) ??
          current.phases[current.phases.length - 1]
        if (!targetPhase) return current
        const resolvedText = resolveHudQuickMentions(trimmed, current.players)
        return service.recordEvent(current, {
          typeId: 'custom',
          phaseId: targetPhase.id,
          text: resolvedText,
        })
      })
      const snap = liveBridgeController.getSnapshot()
      if (!snap.syncModeManualOverride && snap.syncMode === 'setup_calibration') {
        liveBridgeController.setSyncMode('live_recording', false)
      }
    },
    [run, service],
  )

  const handleDeleteLogFromHud = useCallback(
    async (eventId: string) => {
      if (!eventId) return
      await run((current) => service.removeEvent(current, eventId))
    },
    [run, service],
  )

  const handleSetOutcomeFromHud = useCallback(
    async (value: 'good' | 'evil' | 'draw' | 'auto') => {
      await run((current) =>
        service.setOutcome(
          current,
          value === 'auto'
            ? undefined
            : value === 'good'
              ? { winner: 'good' }
              : value === 'evil'
                ? { winner: 'evil' }
                : { winner: 'other', note: t('editor:page.outcomeDraw') },
          'manual',
        ),
      )
    },
    [run, service, t],
  )

  const handleSetMatchTitleFromHud = useCallback(
    async (title: string) => {
      await run((current) => service.setTitle(current, title))
    },
    [run, service],
  )

  const handleEditLogFromHud = useCallback(
    async (eventId: string, text: string) => {
      const trimmed = text.trim()
      if (!eventId || !trimmed) return
      await run((current) => {
        const resolved = resolveHudQuickMentions(trimmed, current.players)
        return service.updateEvent(current, eventId, { text: resolved })
      })
    },
    [run, service],
  )

  const handleAdvancePhaseFromHud = useCallback(async () => {
    const next = await run((current) => service.advancePhase(current))
    const latestAfter = next?.phases[next.phases.length - 1]
    const snap = liveBridgeController.getSnapshot()
    if (
      latestAfter &&
      ((latestAfter.kind === 'day' && latestAfter.index >= 1) ||
        (latestAfter.kind === 'night' && latestAfter.index >= 2)) &&
      !snap.syncModeManualOverride &&
      snap.syncMode === 'setup_calibration'
    ) {
      liveBridgeController.setSyncMode('live_recording', false)
    }
  }, [run, service])

  const handleSendNight1SetupFromHud = useCallback(
    async (
      setupKind: 'bluffs' | 'minion_info' | 'demon_info',
      sendChat: boolean,
    ) => {
      const currentMatch = matchRef.current
      if (!currentMatch) return
      const targetPhase = currentMatch.phases[currentMatch.phases.length - 1]
      if (!targetPhase) return

      const snap = liveBridgeController.getSnapshot()
      const setupActions = buildNight1SetupActions(
        currentMatch,
        targetPhase,
        snap.seatOccupancyByPlayerId,
        locale,
      )
      const action = setupActions.find((a) => a.kind === setupKind)
      const logInput = composeNight1SetupLogInput(currentMatch, setupKind, locale)

      if (
        sendChat &&
        snap.connectionChannel === 'direct' &&
        snap.paired &&
        action?.chatText
      ) {
        for (const recipient of action.recipients) {
          if (!recipient.isSeated) continue
          await liveBridgeController.sendDirectChat({
            seatIndex: recipient.seatIndex,
            playerId: recipient.playerId,
            playerName: recipient.playerName,
            text: action.chatText,
          })
        }
      }

      if (logInput) {
        await run((current) => {
          const setupPhase =
            setupKind === 'bluffs'
              ? current.phases.find((p) => p.kind === 'setup')
              : undefined
          const fallbackPhase = current.phases[current.phases.length - 1]
          const recordPhaseId = setupPhase?.id ?? fallbackPhase?.id
          if (!recordPhaseId) return Promise.resolve(current)
          return service.recordEvent(current, {
            ...logInput,
            phaseId: recordPhaseId,
          })
        })
        const latestSnap = liveBridgeController.getSnapshot()
        if (
          !latestSnap.syncModeManualOverride &&
          latestSnap.syncMode === 'setup_calibration'
        ) {
          liveBridgeController.setSyncMode('live_recording', false)
        }
      }
    },
    [locale, run, service],
  )

  const missingNightInfoCards = useMemo<BridgeMissingInfoCard[]>(() => {
    if (!canUseLiveBridge || !match || latestActivePhase?.kind !== 'night') {
      return []
    }
    return detectMissingNightInfoCards({
      match,
      phase: latestActivePhase,
      pendingCards: liveBridge.pendingCards,
      locale,
    })
  }, [canUseLiveBridge, match, latestActivePhase, liveBridge.pendingCards, locale])

  const handleCommitMissingBridgeCard = useCallback(
    async (card: BridgeMissingInfoCard) => {
      await run(async (current) => {
        const targetPhase =
          current.phases.find((p) => p.id === card.phaseId) ??
          current.phases[current.phases.length - 1]
        if (!targetPhase) return current
        const next = await service.recordEvent(current, {
          typeId: 'ability',
          phaseId: targetPhase.id,
          actorPlayerIds: [card.playerId],
          text: card.suggestedText,
          payload: {
            liveBridge: {
              kind: 'missing_info_quick_insert',
              roleId: card.roleId,
            },
          },
        })
        liveBridgeController.markPlayerSettled(targetPhase.id, card.playerId)
        return next
      })
    },
    [run, service],
  )

  const unsavedCustomScriptName = useMemo(() => {
    if (!match) return null
    return match.script.origin.kind === 'townsquare-json' &&
      !findBestMatchingSavedScript(match.script, customScripts)
      ? match.script.name
      : null
  }, [match, customScripts])

  const registerEditorTabHandler = liveBridge.registerEditorTabHandler
  useEffect(() => {
    if (!canUseLiveBridge) return
    return registerEditorTabHandler((targetTab) => {
      switchWorkspaceTab(targetTab)
    })
  }, [canUseLiveBridge, registerEditorTabHandler, switchWorkspaceTab])

  const guidedConsole = useGuidedBridgeConsole({
    enabled: Boolean(canUseLiveBridge && match && latestActivePhase),
    match,
    activePhase: latestActivePhase,
    connected: Boolean(
      liveBridge.paired &&
        (liveBridge.roomId || liveBridge.connectionChannel === 'direct'),
    ),
    directConnected: Boolean(
      liveBridge.connectionChannel === 'direct' && liveBridge.paired,
    ),
    passivePendingCount:
      liveBridge.syncReviewItems.length + liveBridge.pendingCards.length,
    syncMode: liveBridge.syncMode,
    seatOccupancyByPlayerId: liveBridge.seatOccupancyByPlayerId,
    syncReviewItems: liveBridge.syncReviewItems,
    passiveChatCards: liveBridge.pendingCards,
    missingNightInfoCards,
    unsavedScriptName: unsavedCustomScriptName,
    locale,
    customQuickActionsByRoleId: matchCustomQuickActions,
    onRecordEvent: handleRecordGuidedBridgeEvent,
    onSetSyncMode: liveBridge.setSyncMode,
    onResolveSyncReview: handleResolveSyncReview,
    onCommitPassiveChat: handleCommitPassiveChatById,
    onDismissPassiveChat: liveBridge.removePendingCard,
    onCommitMissingInfoCard: handleCommitMissingBridgeCard,
    onSaveScriptToLibrary: handleSaveCurrentScriptToLibrary,
    onSetMatchTitle: handleSetMatchTitleFromHud,
    onAddFreeLog: handleAddFreeLogFromHud,
    onEditLog: handleEditLogFromHud,
    onDeleteLog: handleDeleteLogFromHud,
    onSetOutcome: handleSetOutcomeFromHud,
    onAdvancePhase: handleAdvancePhaseFromHud,
    onSendNight1Setup: handleSendNight1SetupFromHud,
    sendDirectChat: liveBridge.sendDirectChat,
    publishHudState: liveBridge.publishHudState,
    registerHudCommandHandler: liveBridge.registerHudCommandHandler,
  })

  useEffect(() => {
    guidedIncomingChatRef.current = guidedConsole.handleIncomingChatForGuided
  }, [guidedConsole.handleIncomingChatForGuided])

  const handleSalvageChatterItem = useCallback(
    async (item: BridgeFilteredChatterItem) => {
      await run(async (current) => {
        const targetPhase =
          current.phases.find((p) => p.id === item.phaseId) ??
          current.phases[current.phases.length - 1]
        if (!targetPhase) return current
        const next = await service.recordEvent(current, {
          typeId: 'custom',
          phaseId: targetPhase.id,
          actorPlayerIds: item.matchedPlayerId ? [item.matchedPlayerId] : undefined,
          text: `${item.senderName}：${item.text}`,
          payload: {
            liveBridge: {
              kind: 'salvaged_chatter',
              seq: item.seq,
              reason: item.reason,
            },
          },
        })
        liveBridgeController.removeFilteredChatterItem(item.id)
        return next
      })
    },
    [run, service],
  )

  if (loading) {
    return (
      <GrimoireSkeleton variant="editor" label={t('editor:page.loading')} />
    )
  }

  if (error || !match) {
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-[var(--danger)]">
          {error ?? t('editor:page.notFound')}
        </p>
        <Link to="/" className="text-sm text-[var(--accent-soft)]">
          {t('editor:page.backToList')}
        </Link>
      </div>
    )
  }

  const localizedScriptName = localizeScriptName(match.script, locale)
  const displayMatchTitle = match.title || localizedScriptName

  function startBatchRoleAssign() {
    const current = matchRef.current ?? match
    if (!current) return
    if (current.players.length === 0) {
      setStatus(t('editor:page.noPlayersForBatch'))
      return
    }
    if (current.script.roles.length === 0) {
      setStatus(t('editor:page.noRolesForBatch'))
      return
    }
    assignedInBatchRef.current.clear()
    const first = findNextUnassignedPlayer(current.players)
    if (!first) {
      setBatchAssignMode(false)
      setSelectedPlayerId(undefined)
      setStatus(t('editor:page.allAssigned'))
      return
    }
    setStatus(null)
    setBatchAssignMode(true)
    setSelectedPlayerId(first.id)
  }

  function handleClosePlayerEditor() {
    assignedInBatchRef.current.clear()
    setBatchAssignMode(false)
    setSelectedPlayerId(undefined)
  }

  function handleCompleteRoleAssign(assignedPlayerId: string) {
    if (!batchAssignMode) {
      setSelectedPlayerId(undefined)
      return
    }
    assignedInBatchRef.current.add(assignedPlayerId)
    const current = matchRef.current ?? match
    const assignedSeat = current?.players.find(
      (p) => p.id === assignedPlayerId,
    )
    const effectivePlayers = current
      ? current.players.map((p) =>
          assignedInBatchRef.current.has(p.id) && !p.roleId
            ? { ...p, roleId: '__pending__' }
            : p,
        )
      : []
    const nextUnassigned = findNextUnassignedPlayer(effectivePlayers, {
      afterSeatIndex: assignedSeat?.seatIndex,
      excludePlayerId: assignedPlayerId,
    })
    if (nextUnassigned) {
      setSelectedPlayerId(nextUnassigned.id)
    } else {
      assignedInBatchRef.current.clear()
      setBatchAssignMode(false)
      setSelectedPlayerId(undefined)
      setStatus(t('editor:page.allAssigned'))
    }
  }

  function handleSkipBatchSeat(skippedPlayerId: string) {
    const current = matchRef.current ?? match
    const skippedSeat = current?.players.find((p) => p.id === skippedPlayerId)
    const effectivePlayers = current
      ? current.players.map((p) =>
          assignedInBatchRef.current.has(p.id) && !p.roleId
            ? { ...p, roleId: '__pending__' }
            : p,
        )
      : []
    const nextUnassigned = findNextUnassignedPlayer(effectivePlayers, {
      afterSeatIndex: skippedSeat?.seatIndex,
      excludePlayerId: skippedPlayerId,
    })
    if (nextUnassigned) {
      setSelectedPlayerId(nextUnassigned.id)
    } else {
      assignedInBatchRef.current.clear()
      setBatchAssignMode(false)
      setSelectedPlayerId(undefined)
    }
  }

  function cancelExport() {
    exportAbortRef.current?.abort()
  }

  async function exportImage() {
    if (exporting) return

    exportAbortRef.current?.abort()
    const controller = new AbortController()
    exportAbortRef.current = controller

    setExporting(true)
    setExportProgress(t('editor:page.preparingExport'))
    setExportError(null)
    setStatus(null)

    let timedOut = false
    let outerTimeout: number | undefined

    try {
      await runQueueRef.current.catch(() => undefined)
      if (controller.signal.aborted) return
      const current = matchRef.current ?? match
      if (!current) return

      let exportSummary: LongImageExportSummary | undefined
      outerTimeout = window.setTimeout(() => {
        timedOut = true
        controller.abort()
      }, 55_000)

      const blob = await service.exportLongImage(current, {
        signal: controller.signal,
        onProgress: (p) => setExportProgress(p.label),
        onComplete: (summary) => {
          exportSummary = summary
        },
        style: effectiveExportStyle,
        locale,
        customAwards,
      })
      const url = URL.createObjectURL(blob)
      if (lastExportUrlRef.current) {
        URL.revokeObjectURL(lastExportUrlRef.current)
      }
      lastExportUrlRef.current = url
      const filename = `${localizeScriptName(current.script, locale)}-${current.id}.png`
      setLastExport({
        url,
        filename,
        sizeBytes: blob.size,
        failedRoleNames: exportSummary?.failedRoleNames,
        logoFailed: exportSummary?.logoFailed,
      })

      const a = document.createElement('a')
      a.href = url
      a.download = filename
      a.style.display = 'none'
      document.body.appendChild(a)
      a.click()
      a.remove()

      setStatus(t('editor:page.exportSuccess'))
    } catch (e) {
      const message = timedOut
        ? t('editor:page.exportTimeout')
        : e instanceof Error
          ? e.message
          : t('editor:page.exportFailed')
      console.error('[MatchEditor] export', message, e)
      setExportError(message)
      setStatus(message)
    } finally {
      window.clearTimeout(outerTimeout)
      if (exportAbortRef.current === controller) {
        exportAbortRef.current = null
      }
      setExporting(false)
      setExportProgress(null)
    }
  }

  const mobileAddPlayersExpanded =
    mobileAddPlayersOverride ?? match.players.length === 0
  const desktopAddPlayersExpanded =
    desktopAddPlayersOverride ?? (match.players.length === 0 || unassignedCount > 0)
  const headerSpineColor =
    resolvedOutcome?.kind === 'good'
      ? '#35536B'
      : resolvedOutcome?.kind === 'evil'
        ? '#8E3B36'
        : '#9C7A3C'

  function startEditingTitle() {
    titleCanceledRef.current = false
    const currentTitle = match?.title ?? ''
    titleBeforeEditRef.current = currentTitle
    pendingTitleDraftRef.current = null
    setTitleDraft(currentTitle)
    setEditingTitle(true)
  }

  function handleTitleDraftChange(next: string) {
    setTitleDraft(next)
    pendingTitleDraftRef.current = next
    if (titleDebounceRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(titleDebounceRef.current)
    }
    if (typeof window !== 'undefined') {
      titleDebounceRef.current = window.setTimeout(() => {
        titleDebounceRef.current = null
        const pending = pendingTitleDraftRef.current
        if (pending !== null) {
          pendingTitleDraftRef.current = null
          persistTitleRaw(pending)
        }
      }, TITLE_DEBOUNCE_MS)
    }
  }

  function cancelTitleEdit() {
    titleCanceledRef.current = true
    if (titleDebounceRef.current !== null && typeof window !== 'undefined') {
      window.clearTimeout(titleDebounceRef.current)
      titleDebounceRef.current = null
    }
    pendingTitleDraftRef.current = null
    setEditingTitle(false)
    if ((matchRef.current?.title ?? '') !== titleBeforeEditRef.current) {
      persistTitleRaw(titleBeforeEditRef.current)
    }
  }

  function commitTitleEdit() {
    if (titleCanceledRef.current) {
      titleCanceledRef.current = false
      return
    }
    setEditingTitle(false)
    pendingTitleDraftRef.current = titleDraft
    flushPendingTitleSave()
  }
  const autoOutcomeLabel = resolvedOutcome
    ? resolvedOutcome.kind === 'good'
      ? t('editor:page.outcomeGood')
      : resolvedOutcome.kind === 'evil'
        ? t('editor:page.outcomeEvil')
        : resolvedOutcome.note || t('editor:page.outcomeEnded')
    : t('editor:page.outcomeUnset')

  const handleSelectOutcome = (val: string) => {
    if (val === 'custom') return
    const nextOutcome: Match['outcome'] | undefined =
      val === 'auto'
        ? undefined
        : val === 'good'
          ? { winner: 'good' }
          : val === 'evil'
            ? { winner: 'evil' }
            : val === 'draw'
              ? { winner: 'other', note: t('editor:page.outcomeDraw') }
              : { winner: 'unset' }
    void run(
      (current) => service.setOutcome(current, nextOutcome, 'manual'),
      {
        optimistic: (current) =>
          setMatchOutcome(current, nextOutcome, 'manual'),
      },
    )
  }

  const renderOutcomeMenuItems = (
    testIdPrefix: 'mobile-outcome-option' | 'desktop-outcome-option',
    closeMenu: () => void,
  ) => {
    const baseOptions = [
      [
        'auto',
        t('editor:page.outcomeAutoPrefix', {
          label: autoOutcomeLabel,
        }),
      ],
      ['good', t('editor:page.outcomeGood')],
      ['evil', t('editor:page.outcomeEvil')],
      ['draw', t('editor:page.outcomeDraw')],
      ['ongoing', t('editor:page.outcomeOngoingManual')],
    ] as const
    const allOptions =
      outcomeSelectValue === 'custom' && resolvedOutcome
        ? [
            ...baseOptions,
            [
              'custom',
              t('editor:page.outcomeCustomManual', {
                label: resolvedOutcome.note || t('editor:page.outcomeEnded'),
              }),
            ] as const,
          ]
        : baseOptions

    return allOptions.map(([val, label]) => {
      const active = outcomeSelectValue === val
      return (
        <button
          key={val}
          type="button"
          role="menuitemradio"
          aria-checked={active}
          disabled={val === 'custom'}
          data-testid={`${testIdPrefix}-${val}`}
          onClick={() => {
            closeMenu()
            handleSelectOutcome(val)
          }}
          className={`flex w-full items-center justify-between gap-2 rounded-[2px] px-2.5 py-2 text-left text-xs transition-colors touch-manipulation ${
            active
              ? 'bg-[var(--bg-deep)] font-semibold text-[var(--accent)]'
              : 'text-[var(--ink)] hover:bg-[var(--bg-deep)]/60'
          }`}
        >
          <span className="truncate">{label}</span>
          {active ? (
            <span aria-hidden="true" className="text-[10px]">
              ✓
            </span>
          ) : null}
        </button>
      )
    })
  }

  return (
    <div
      className="flex flex-col gap-3 lg:gap-5"
      style={{ '--editor-sticky-top': `${editorStickyTop}px` } as CSSProperties}
    >
      <div
        ref={editorHeaderRef}
        className="lg:sticky lg:top-0 lg:z-30 lg:-mb-2 lg:bg-[var(--bg-desk)] lg:pb-2 xl:bg-[color-mix(in_srgb,var(--bg-panel)_35%,var(--bg-desk))]"
      >
        <div className="grimoire-sheet relative overflow-x-clip py-2 pr-2.5 pl-3.5 sm:py-2.5 sm:pr-4 sm:pl-5">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
          style={{ backgroundColor: headerSpineColor }}
        />
        {/* Mobile (< lg) compact 2-row drafting header */}
        <div className="flex flex-col lg:hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <Link
                to="/"
                onClick={(e) => pageTransition(e, '/')}
                aria-label={t('editor:page.backToListFull')}
                data-testid="mobile-back-to-list"
                className="inline-flex size-8 shrink-0 items-center justify-center rounded border border-[var(--line)] bg-[var(--bg-deep)]/65 text-sm text-[var(--accent-soft)] transition-colors hover:bg-[var(--bg-deep)] touch-manipulation"
              >
                ←
              </Link>
              {editingTitle ? (
                <input
                  type="text"
                  maxLength={80}
                  autoFocus
                  data-testid="mobile-editor-title-input"
                  aria-label={t('editor:page.renameTitleAria')}
                  placeholder={t('editor:page.renameTitlePlaceholder')}
                  value={titleDraft}
                  onChange={(e) => handleTitleDraftChange(e.target.value)}
                  onBlur={commitTitleEdit}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      commitTitleEdit()
                    } else if (e.key === 'Escape') {
                      e.preventDefault()
                      cancelTitleEdit()
                    }
                  }}
                  className="min-h-7 min-w-0 flex-1 rounded-[2px] border border-[var(--brass)] bg-[var(--bg-elevated)] px-2 text-xs font-medium text-[var(--ink)] outline-none"
                />
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  data-testid="mobile-editor-title-edit-btn"
                  aria-label={t('editor:page.renameTitleAria')}
                  onClick={startEditingTitle}
                  className="group flex min-w-0 items-center gap-1 rounded-[2px] px-1 py-0.5 text-left transition-colors hover:bg-[var(--bg-deep)]/60 touch-manipulation"
                >
                  <h2 className="heading-card min-w-0 truncate text-sm font-semibold">
                    {displayMatchTitle}
                  </h2>
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.2"
                    className="size-3 shrink-0 text-[var(--ink-muted)] opacity-45 transition-opacity group-hover:opacity-100"
                  >
                    <path d="M11.2 2.4 13.6 4.8 5.2 13.2 2.4 13.6 2.8 10.8Z" strokeLinejoin="round" />
                  </svg>
                </button>
              )}
              <span className="shrink-0 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/70 px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)] tabular-nums">
                {displayMatchTitle.trim() === localizedScriptName.trim()
                  ? t('editor:page.playerCountOnly', {
                      count: match.players.length,
                    })
                  : t('editor:page.playerCountBadge', {
                      scriptName: localizedScriptName,
                      count: match.players.length,
                    })}
              </span>
              {resolveScriptVersion(match.script) ? (
                <span className="shrink-0 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                  {resolveScriptVersion(match.script)}
                </span>
              ) : null}
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <div className="relative shrink-0">
                <button
                  ref={mobileOutcomeTriggerRef}
                  type="button"
                  disabled={busy}
                  data-testid="mobile-outcome-trigger"
                  aria-label={t('editor:page.outcomeAria')}
                  aria-expanded={mobileOutcomeOpen}
                  aria-haspopup="menu"
                  onClick={() => setMobileOutcomeOpen((v) => !v)}
                  className="inline-flex min-h-8 items-center gap-1 rounded px-0.5 transition-opacity hover:opacity-90 touch-manipulation"
                >
                  <OutcomeStampBadge status={resolveMatchStatusBadge(match, locale)} />
                  <span
                    aria-hidden="true"
                    className="text-[10px] text-[var(--ink-muted)]"
                  >
                    ▾
                  </span>
                </button>

                <GrimoirePopover
                  open={mobileOutcomeOpen}
                  onOpenChange={setMobileOutcomeOpen}
                  triggerRef={mobileOutcomeTriggerRef}
                  align="right"
                  widthClassName="w-52"
                  ariaLabel={t('editor:page.outcomeMenuAria')}
                  testId="mobile-outcome-menu"
                >
                  {renderOutcomeMenuItems('mobile-outcome-option', () =>
                    setMobileOutcomeOpen(false),
                  )}
                </GrimoirePopover>
              </div>
              {sync.syncEnabled ? (
                <>
                  <button
                    type="button"
                    data-testid="mobile-match-share-btn"
                    aria-label={t('editor:shareBtn')}
                    onClick={() => setShareModalOpen(true)}
                    className="btn-secondary inline-flex min-h-8 shrink-0 items-center px-2 text-xs text-[var(--ink)] touch-manipulation"
                  >
                    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="size-3.5 text-[var(--crystal)]">
                      <circle cx="12" cy="3.5" r="1.75" />
                      <circle cx="4" cy="8" r="1.75" />
                      <circle cx="12" cy="12.5" r="1.75" />
                      <path d="M5.6 7.1 10.4 4.4M5.6 8.9l4.8 2.7" strokeLinecap="round" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    data-testid="mobile-match-snapshots-btn"
                    aria-label={t('editor:snapshots.buttonAria')}
                    onClick={() => setSnapshotsModalOpen(true)}
                    className="btn-secondary inline-flex min-h-8 shrink-0 items-center px-2 text-xs text-[var(--ink)] touch-manipulation"
                  >
                    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="size-3.5">
                      <circle cx="8" cy="8" r="5.5" />
                      <path d="M8 5v3l2 1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </button>
                </>
              ) : null}
              <button
                type="button"
                data-testid="mobile-match-awards-btn"
                aria-label={t('editor:awards.buttonAria')}
                onClick={() => {
                  if (featureLocked) {
                    gate.openUnlockModal()
                    return
                  }
                  setAwardsModalOpen(true)
                }}
                className="btn-secondary inline-flex min-h-8 shrink-0 items-center gap-1 px-2 text-xs text-[var(--brass)] touch-manipulation"
              >
                {featureLocked ? (
                  <CopperLockIcon className="size-3.5" />
                ) : (
                  <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="size-3.5">
                    <circle cx="8" cy="6.25" r="3.75" />
                    <path d="M5.75 9.5 4.75 14 8 12.25 11.25 14 10.25 9.5" strokeLinejoin="round" />
                  </svg>
                )}
                {readMatchPlayerAwards(match).length > 0 ? (
                  <span className="text-[10px] font-semibold tabular-nums">
                    {readMatchPlayerAwards(match).length}
                  </span>
                ) : null}
              </button>
              <button
                type="button"
                data-testid="mobile-open-tour-btn"
                aria-label={t('editor:tour.openBtnAria')}
                onClick={() => setTourOpen(true)}
                className="btn-secondary inline-flex size-8 shrink-0 items-center justify-center p-0 text-xs font-semibold text-[var(--crystal)] touch-manipulation"
              >
                ?
              </button>
            </div>
          </div>

          <LayoutGroup id="grimoire-editor-tabs-mobile">
            <nav
              aria-label={t('editor:page.workspaceTabsAria')}
              className="mt-1.5 grid grid-cols-4 items-center border-t border-[var(--line)]/75 pt-1"
            >
              {(
                [
                  ['table', t('editor:tabs.table')],
                  ['log', t('editor:tabs.log')],
                  ['replay', t('editor:tabs.replay')],
                  ['export', t('editor:tabs.export')],
                ] as const
              ).map(([id, label]) => {
                const active = tab === id
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`mobile-editor-tab-${id}`}
                    onClick={() => selectTab(id)}
                    className={`relative flex min-h-9 items-center justify-center px-2 py-1 text-xs transition-colors touch-manipulation ${
                      active
                        ? 'font-semibold text-[var(--ink)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1 whitespace-nowrap">
                      <span>{label}</span>
                      {id === 'replay' && featureLocked ? (
                        <CopperLockIcon className="size-2.5 opacity-70" />
                      ) : null}
                    </span>
                    {active ? (
                      <motion.span
                        layoutId="grimoire-editor-tab-indicator-mobile"
                        data-testid="mobile-editor-tab-indicator"
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-3 bottom-0 flex items-center justify-center"
                        transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                      >
                        <span className="h-[1.5px] w-full bg-[var(--brass)]" />
                        <span className="absolute size-1.5 rotate-45 bg-[var(--accent)]" />
                      </motion.span>
                    ) : null}
                  </button>
                )
              })}
            </nav>
          </LayoutGroup>
        </div>

        {/* Desktop (>= lg) single-row header */}
        <div className="hidden lg:flex lg:flex-wrap lg:items-center lg:justify-between lg:gap-x-3 lg:gap-y-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Link
              to="/"
              onClick={(e) => pageTransition(e, '/')}
              className="shrink-0 whitespace-nowrap text-xs font-medium text-[var(--accent-soft)] underline-offset-2 hover:underline"
            >
              {t('editor:page.backToListFull')}
            </Link>
            <span aria-hidden="true" className="text-[var(--line)]">
              |
            </span>
            {editingTitle ? (
              <input
                type="text"
                maxLength={80}
                autoFocus
                data-testid="editor-title-input"
                aria-label={t('editor:page.renameTitleAria')}
                placeholder={t('editor:page.renameTitlePlaceholder')}
                value={titleDraft}
                onChange={(e) => handleTitleDraftChange(e.target.value)}
                onBlur={commitTitleEdit}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    commitTitleEdit()
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    cancelTitleEdit()
                  }
                }}
                className="min-h-8 w-52 rounded-[2px] border border-[var(--brass)] bg-[var(--bg-elevated)] px-2 text-sm font-medium text-[var(--ink)] outline-none xl:w-64"
              />
            ) : (
              <button
                type="button"
                disabled={busy}
                data-testid="editor-title-edit-btn"
                aria-label={t('editor:page.renameTitleAria')}
                onClick={startEditingTitle}
                className="group inline-flex min-w-0 max-w-[15.5rem] items-center gap-1.5 rounded-[2px] px-1 py-0.5 text-left transition-colors hover:bg-[var(--bg-deep)]/60 xl:max-w-[19.5rem] touch-manipulation"
              >
                <h2 className="heading-card min-w-0 truncate">
                  {displayMatchTitle}
                </h2>
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  className="size-3.5 shrink-0 text-[var(--ink-muted)] opacity-45 transition-opacity group-hover:opacity-100"
                >
                  <path d="M11.2 2.4 13.6 4.8 5.2 13.2 2.4 13.6 2.8 10.8Z" strokeLinejoin="round" />
                </svg>
              </button>
            )}
            <span className="shrink-0 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/70 px-2 py-0.5 text-[11px] text-[var(--ink-muted)] tabular-nums">
              {displayMatchTitle.trim() === localizedScriptName.trim()
                ? t('editor:page.playerCountOnly', {
                    count: match.players.length,
                  })
                : t('editor:page.playerCountBadge', {
                    scriptName: localizedScriptName,
                    count: match.players.length,
                  })}
            </span>
            {resolveScriptVersion(match.script) ? (
              <span
                data-testid="editor-script-version-badge"
                className="shrink-0 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[var(--ink-muted)]"
              >
                {resolveScriptVersion(match.script)}
              </span>
            ) : null}
            <button
              ref={desktopOutcomeTriggerRef}
              type="button"
              disabled={busy}
              data-testid="desktop-outcome-trigger"
              aria-label={t('editor:page.outcomeAria')}
              aria-expanded={desktopOutcomeOpen}
              aria-haspopup="menu"
              onClick={() => setDesktopOutcomeOpen((v) => !v)}
              className="inline-flex min-h-8 shrink-0 items-center gap-1 rounded-[2px] px-0.5 transition-opacity hover:opacity-85 touch-manipulation"
            >
              <OutcomeStampBadge status={resolveMatchStatusBadge(match, locale)} />
              <span
                aria-hidden="true"
                className="text-[10px] text-[var(--ink-muted)]"
              >
                ▾
              </span>
            </button>
            <GrimoirePopover
              open={desktopOutcomeOpen}
              onOpenChange={setDesktopOutcomeOpen}
              triggerRef={desktopOutcomeTriggerRef}
              align="left"
              widthClassName="w-52"
              ariaLabel={t('editor:page.outcomeMenuAria')}
              testId="desktop-outcome-menu"
            >
              {renderOutcomeMenuItems('desktop-outcome-option', () =>
                setDesktopOutcomeOpen(false),
              )}
            </GrimoirePopover>
          </div>

          <LayoutGroup id="grimoire-editor-tabs">
            <nav
              aria-label={t('editor:page.workspaceTabsAria')}
              className="flex shrink-0 items-center gap-0.5"
            >
              {(
                [
                  ['table', t('editor:tabs.table')],
                  ['log', t('editor:tabs.log')],
                  ['replay', t('editor:tabs.replay')],
                  ['export', t('editor:tabs.export')],
                ] as const
              ).map(([id, label]) => {
                const active = tab === id
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`desktop-editor-tab-${id}`}
                    onClick={() => selectTab(id)}
                    className={`relative min-h-9 shrink-0 whitespace-nowrap px-2.5 py-1.5 text-sm transition-colors touch-manipulation ${
                      active
                        ? 'font-semibold text-[var(--ink)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1">
                      <span>{label}</span>
                      {id === 'replay' && featureLocked ? (
                        <CopperLockIcon className="size-3 opacity-65" />
                      ) : null}
                    </span>
                    {active ? (
                      <motion.span
                        layoutId="grimoire-editor-tab-indicator"
                        data-testid="editor-tab-indicator"
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-x-1.5 bottom-0.5 flex items-center justify-center"
                        transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                      >
                        <span className="h-[1.5px] w-full bg-[var(--brass)]" />
                        <span className="absolute size-1.5 rotate-45 bg-[var(--accent)]" />
                      </motion.span>
                    ) : null}
                  </button>
                )
              })}
            </nav>
          </LayoutGroup>

          <div className="flex shrink-0 items-center gap-1.5">
            {canUseLiveBridge ? (
              <button
                type="button"
                data-testid="editor-live-bridge-pill"
                aria-label={t('editor:liveBridge.pillAria')}
                onClick={() => {
                  const hasActiveChannel =
                    Boolean(liveBridge.roomId) ||
                    liveBridge.connectionChannel === 'direct'
                  if (
                    !hasActiveChannel ||
                    liveBridge.status === 'closed' ||
                    liveBridge.status === 'error'
                  ) {
                    setLiveBridgeModalOpen(true)
                    if (liveBridge.connectionChannel !== 'direct') {
                      void liveBridge.createRoom('attached', match.id)
                    }
                  } else if (tab !== 'log') {
                    switchWorkspaceTab('log')
                    liveBridge.setDrawerOpen(true)
                  } else {
                    liveBridge.toggleDrawer()
                  }
                }}
                className={`inline-flex min-h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-[2px] border px-2.5 text-xs font-medium transition-colors touch-manipulation ${
                  liveBridge.paired
                    ? 'border-[var(--crystal)]/70 bg-[var(--bg-elevated)] text-[var(--crystal)]'
                    : liveBridge.roomId || liveBridge.connectionChannel === 'direct'
                      ? 'border-[var(--brass)] bg-[var(--bg-panel)] text-[var(--ink)]'
                      : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)] hover:border-[var(--brass)]'
                }`}
              >
                <span
                  aria-hidden="true"
                  className={`size-1.5 shrink-0 rounded-full ${
                    liveBridge.status === 'connected'
                      ? 'bg-[var(--crystal)]'
                      : liveBridge.status === 'waiting_pair' ||
                          liveBridge.status === 'creating'
                        ? 'bg-[var(--brass)]'
                        : 'bg-[var(--ink-muted)]/60'
                  }`}
                />
                <span>{t('editor:liveBridge.pillLabel')}</span>
                <span className="text-[10.5px] font-normal text-[var(--ink-muted)]">
                  ·{' '}
                  {liveBridge.status === 'connected'
                    ? t('editor:liveBridge.stateConnected')
                    : liveBridge.status === 'waiting_pair' ||
                        liveBridge.status === 'creating'
                      ? t('editor:liveBridge.stateWaiting')
                      : liveBridge.status === 'paused'
                        ? t('editor:liveBridge.statePaused')
                        : t('editor:liveBridge.stateDisconnected')}
                </span>
                {liveBridge.syncReviewItems.length +
                  liveBridge.pendingCards.length >
                0 ? (
                  <span className="rounded-[2px] border border-[var(--accent)]/60 bg-[var(--bg-panel)] px-1 py-0.2 text-[10px] font-semibold text-[var(--accent)] tabular-nums">
                    {liveBridge.syncReviewItems.length +
                      liveBridge.pendingCards.length}
                  </span>
                ) : null}
              </button>
            ) : null}
            <span className="hidden truncate text-[11px] text-[var(--ink-muted)] tabular-nums 2xl:inline">
              {t('editor:page.autosaveMeta', {
                time: new Date(match.updatedAt).toLocaleTimeString(),
                count: match.events.length,
              })}
            </span>
            {sync.syncEnabled ? (
              <button
                type="button"
                data-testid="match-share-btn"
                aria-label={t('editor:shareBtn')}
                onClick={() => setShareModalOpen(true)}
                className="btn-secondary min-h-8 shrink-0 gap-1 whitespace-nowrap px-2 text-xs text-[var(--ink)] touch-manipulation"
              >
                <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="size-3.5 text-[var(--crystal)]">
                  <circle cx="12" cy="3.5" r="1.75" />
                  <circle cx="4" cy="8" r="1.75" />
                  <circle cx="12" cy="12.5" r="1.75" />
                  <path d="M5.6 7.1 10.4 4.4M5.6 8.9l4.8 2.7" strokeLinecap="round" />
                </svg>
                <span>{t('editor:shareBtn')}</span>
              </button>
            ) : null}
            <button
              type="button"
              data-testid="desktop-match-awards-btn"
              aria-label={t('editor:awards.buttonAria')}
              onClick={() => {
                if (featureLocked) {
                  gate.openUnlockModal()
                  return
                }
                setAwardsModalOpen(true)
              }}
              className="btn-secondary min-h-8 shrink-0 gap-1 whitespace-nowrap px-2 text-xs text-[var(--ink)] touch-manipulation"
            >
              {featureLocked ? (
                <CopperLockIcon className="size-3.5 text-[var(--brass)]" />
              ) : (
                <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="size-3.5 text-[var(--brass)]">
                  <circle cx="8" cy="6.25" r="3.75" />
                  <path d="M5.75 9.5 4.75 14 8 12.25 11.25 14 10.25 9.5" strokeLinejoin="round" />
                </svg>
              )}
              <span>{t('editor:awards.buttonLabel')}</span>
              {readMatchPlayerAwards(match).length > 0 ? (
                <span className="rounded-[2px] border border-[var(--brass)]/55 bg-[var(--bg-panel)] px-1 py-0.2 text-[10px] font-semibold text-[var(--brass)] tabular-nums">
                  {readMatchPlayerAwards(match).length}
                </span>
              ) : null}
            </button>
            <div className="relative shrink-0">
              <button
                ref={desktopMoreToolsTriggerRef}
                type="button"
                data-testid="desktop-more-tools-trigger"
                aria-label={t('editor:page.moreToolsAria')}
                aria-expanded={desktopMoreToolsOpen}
                aria-haspopup="menu"
                onClick={() => setDesktopMoreToolsOpen((v) => !v)}
                className="btn-secondary min-h-8 shrink-0 gap-1 whitespace-nowrap px-2 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] touch-manipulation"
              >
                <span>{t('editor:page.moreToolsBtn')}</span>
                <span aria-hidden="true" className="text-[10px] opacity-75">
                  ▾
                </span>
              </button>
              <GrimoirePopover
                open={desktopMoreToolsOpen}
                onOpenChange={setDesktopMoreToolsOpen}
                triggerRef={desktopMoreToolsTriggerRef}
                align="right"
                widthClassName="w-44"
                ariaLabel={t('editor:page.moreToolsAria')}
                testId="desktop-more-tools-menu"
              >
                {sync.syncEnabled ? (
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="desktop-match-snapshots-btn"
                    aria-label={t('editor:snapshots.buttonAria')}
                    onClick={() => {
                      setDesktopMoreToolsOpen(false)
                      setSnapshotsModalOpen(true)
                    }}
                    className="flex w-full items-center gap-2 rounded-[2px] px-2.5 py-2 text-left text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-deep)]/70 touch-manipulation"
                  >
                    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" className="size-3.5 shrink-0 text-[var(--crystal)]">
                      <circle cx="8" cy="8" r="5.5" />
                      <path d="M8 5v3l2 1.5" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    <span>{t('editor:snapshots.buttonLabel')}</span>
                  </button>
                ) : null}
                <button
                  type="button"
                  role="menuitem"
                  data-testid="desktop-open-tour-btn"
                  aria-label={t('editor:tour.openBtnAria')}
                  onClick={() => {
                    setDesktopMoreToolsOpen(false)
                    setTourOpen(true)
                  }}
                  className="flex w-full items-center gap-2 rounded-[2px] px-2.5 py-2 text-left text-xs font-medium text-[var(--crystal)] transition-colors hover:bg-[var(--bg-deep)]/70 touch-manipulation"
                >
                  <span aria-hidden="true" className="inline-flex size-3.5 shrink-0 items-center justify-center font-semibold">
                    ?
                  </span>
                  <span>{t('editor:tour.openBtn')}</span>
                </button>
              </GrimoirePopover>
            </div>
          </div>
        </div>
      </div>
      </div>

      <AnimatePresence initial={false}>
        {status ? (
          <motion.div
            key={status}
            role="alert"
            data-testid="editor-status-banner"
            initial={motionOn ? { opacity: 0, y: -4 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={
              motionOn
                ? {
                    opacity: 0,
                    y: -4,
                    transition: motionExitTransition(true, 0.12),
                  }
                : { opacity: 0 }
            }
            transition={motionTransition(motionOn, 0.18)}
            className="grimoire-sheet flex items-center justify-between gap-2 border-l-[3px] border-l-[var(--brass)] px-3 py-2 text-sm text-[var(--accent-soft)]"
          >
            <span className="min-w-0 flex-1 whitespace-pre-wrap">{status}</span>
            <button
              type="button"
              onClick={() => setStatus(null)}
              aria-label={t('editor:page.closeBannerAria')}
              className="btn-ghost min-h-7 shrink-0 px-2 text-xs"
            >
              {t('editor:page.closeBanner')}
            </button>
          </motion.div>
        ) : null}
      </AnimatePresence>

      {!tourOpen && !tourHintDismissed && !isSampleMatch(match) ? (
        <EditorTourHintBar
          onStartTour={() => setTourOpen(true)}
          onDismiss={handleDismissTourHint}
        />
      ) : null}

      {visibleLinkedWarnings.length > 0 &&
      (tab === 'table' || tab === 'log') &&
      editorStatusSync ? (
        <section
          data-testid="linked-status-warnings-bar"
          aria-live="polite"
          className="grimoire-sheet border-[var(--brass)]/75 bg-[var(--bg-elevated)]/95 px-3.5 py-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span
                aria-hidden="true"
                className="size-1.5 rotate-45 bg-[var(--brass)]"
              />
              <span className="text-xs font-semibold text-[var(--ink)]">
                {t('editor:linkedWarnings.title')} ({visibleLinkedWarnings.length})
              </span>
            </div>
            {visibleLinkedWarnings.length > 1 ? (
              <button
                type="button"
                data-testid="linked-warnings-dismiss-all"
                onClick={() =>
                  setDismissedWarningIds((prev) => {
                    const next = new Set(prev)
                    for (const w of visibleLinkedWarnings) next.add(w.id)
                    return next
                  })
                }
                className="btn-ghost min-h-6 px-2 text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                {t('editor:linkedWarnings.dismissAll')}
              </button>
            ) : null}
          </div>
          <ul className="mt-2 space-y-1.5">
            {visibleLinkedWarnings.map((warning) => (
              <li
                key={warning.id}
                data-testid={`linked-warning-${warning.id}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-panel)]/85 px-2.5 py-1.5 text-xs text-[var(--ink)]"
              >
                <span className="min-w-0 flex-1 leading-snug">
                  {warning.message}
                </span>
                <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                  {warning.sourceEventId ? (
                    <button
                      type="button"
                      data-testid={`linked-warning-jump-${warning.id}`}
                      onClick={() => handleJumpToEvent(warning.sourceEventId!)}
                      className="rounded-[2px] border border-[var(--crystal)]/45 bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--crystal)] hover:border-[var(--crystal)]"
                    >
                      {t('editor:linkedWarnings.jumpToEvent')}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    data-testid={`linked-warning-clear-${warning.targetPlayerId}-${warning.statusKey}`}
                    onClick={() => {
                      handleUpdateStatusOverridesLog(
                        removePlayerStatusOverride(
                          match,
                          editorStatusSync,
                          warning.targetPlayerId,
                          warning.statusKey,
                        ),
                      )
                      setStatus(
                        t('editor:linkedWarnings.clearedNotice', {
                          player: warning.targetPlayerName,
                          status: warning.statusLabel,
                        }),
                      )
                    }}
                    className="rounded-[2px] border border-[var(--accent)]/45 bg-[var(--bg-elevated)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:border-[var(--accent)]"
                  >
                    {t('editor:linkedWarnings.clearStatus')}
                  </button>
                  <button
                    type="button"
                    data-testid={`linked-warning-dismiss-${warning.id}`}
                    onClick={() =>
                      setDismissedWarningIds((prev) => {
                        const next = new Set(prev)
                        next.add(warning.id)
                        return next
                      })
                    }
                    className="btn-ghost min-h-6 px-1.5 text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                  >
                    {t('editor:linkedWarnings.dismiss')}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <div className="relative overflow-x-clip">
        {logMounted ? (
          <div
            key={`log-keepalive-${match.id}`}
            data-tab-panel={tab === 'log' ? 'log' : undefined}
            aria-hidden={tab !== 'log' || undefined}
            className={tab === 'log' ? undefined : 'hidden'}
          >
            <EventLogPanel
              match={match}
              isActive={tab === 'log'}
              highlightedEventId={highlightedEventId}
              onClearHighlight={handleClearHighlight}
              onAdvancePhase={handleAdvancePhaseLog}
              onRemovePhase={handleRemovePhaseLog}
              onRemoveEvent={handleRemoveEventLog}
              onRestoreEvent={handleRestoreEventLog}
              onReorderEvent={handleReorderEventLog}
              onUpdateEvent={handleUpdateEventLog}
              onUpdateStatusOverrides={handleUpdateStatusOverridesLog}
              customAwards={customAwards}
              onOpenAwards={handleOpenAwardsModal}
              awardsLocked={featureLocked}
              onAwardsLockedClick={gate.openUnlockModal}
              sideDrawer={
                canUseLiveBridge && liveBridge.drawerOpen ? (
                  <LiveBridgeDrawer
                    match={match}
                    activePhase={latestActivePhase}
                    roomId={liveBridge.roomId}
                    connectionChannel={liveBridge.connectionChannel}
                    pairCode={liveBridge.pairCode}
                    status={liveBridge.status}
                    paired={liveBridge.paired}
                    lastSeq={liveBridge.lastSeq}
                    error={liveBridge.error}
                    reconnecting={liveBridge.reconnecting}
                    reconnectAttempt={liveBridge.reconnectAttempt}
                    maxReconnectAttempts={liveBridge.maxReconnectAttempts}
                    snapshotWarnings={liveBridge.snapshotWarnings}
                    autoCommitSimpleQa={liveBridge.autoCommitSimpleQa}
                    syncMode={liveBridge.syncMode}
                    syncReviewItems={liveBridge.syncReviewItems}
                    pendingCards={liveBridge.pendingCards}
                    missingInfoCards={missingNightInfoCards}
                    filteredChatter={liveBridge.filteredChatter}
                    wraithStrippedCount={liveBridge.wraithStrippedCount}
                    pendingDebouncedCount={liveBridge.pendingDebouncedCount}
                    simulatorPaired={liveBridge.simulatorPaired}
                    simulatorIsNight={liveBridge.simulatorIsNight}
                    guidedConsole={guidedConsole}
                    unsavedCustomScriptName={unsavedCustomScriptName}
                    savingScriptToLibrary={busy}
                    onSaveScriptToLibrary={handleSaveCurrentScriptToLibrary}
                    onGuidedCommand={guidedConsole.executeGuidedCommand}
                    onSetSyncMode={liveBridge.setSyncMode}
                    onResolveSyncReview={handleResolveSyncReview}
                    onOpenConnectModal={() => setLiveBridgeModalOpen(true)}
                    onRequestDirectSnapshot={liveBridge.requestDirectSnapshot}
                    onPause={liveBridge.pause}
                    onResume={liveBridge.resume}
                    onReconnect={liveBridge.reconnect}
                    onDisconnect={handleDisconnectLiveBridge}
                    onCloseDrawer={() => liveBridge.setDrawerOpen(false)}
                    onToggleAutoCommit={liveBridge.setAutoCommitSimpleQa}
                    onFlushDebouncer={liveBridge.flushDebouncerNow}
                    onPairSimulator={liveBridge.pairSimulator}
                    onPushSimulatedEvents={liveBridge.pushSimulatedEvents}
                    onCommitPendingCard={handleCommitPendingBridgeCard}
                    onDismissPendingCard={liveBridge.removePendingCard}
                    onCommitMissingInfoCard={handleCommitMissingBridgeCard}
                    onSalvageChatterItem={handleSalvageChatterItem}
                  />
                ) : undefined
              }
              onRecordEvent={handleRecordEventLog}
            />
          </div>
        ) : null}

        <AnimatePresence
          initial={motionOn}
          mode="popLayout"
          custom={{
            direction:
              tabState.dir === 'backward'
                ? -1
                : tabState.dir === 'forward'
                  ? 1
                  : 0,
            enabled: motionOn,
          }}
        >
          {tab !== 'log' ? (
          <motion.div
            key={tab}
            custom={{
              direction:
                tabState.dir === 'backward'
                  ? -1
                  : tabState.dir === 'forward'
                    ? 1
                    : 0,
              enabled: motionOn,
            }}
            variants={EDITOR_TAB_VARIANTS}
            initial="initial"
            animate="animate"
            exit="exit"
            data-tab-panel={tab}
            data-tab-dir={tabState.dir}
            style={{ transformOrigin: 'center center' }}
          >
        {tab === 'table' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1.62fr)_minmax(20rem,1fr)] lg:items-stretch">
          <div
            data-testid="table-left-column"
            className="flex min-w-0 flex-col gap-3"
          >
            <ScriptJsonImport
              disabled={busy}
              renderToolbar={({ openFilePicker, busy: importBusy, feedbackChip }) => {
                const isTourPreviewingScriptMenu =
                  tourOpen && activeTourStepId === 'grimoire-import'
                const isCustomScript = match.script.origin.kind === 'townsquare-json'
                const matchedSavedScript = isCustomScript
                  ? findBestMatchingSavedScript(match.script, customScripts)
                  : undefined
                const isSavedInLibrary = Boolean(matchedSavedScript)
                const currentScriptVer = resolveScriptVersion(match.script) ?? ''
                return (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        ref={scriptMenuTriggerRef}
                        type="button"
                        disabled={busy}
                        data-testid="table-script-menu-trigger"
                        aria-label={t('editor:page.scriptAndImportAria')}
                        aria-expanded={scriptMenuOpen}
                        aria-haspopup="menu"
                        onClick={() => setScriptMenuOpen((v) => !v)}
                        className="btn-secondary inline-flex min-h-8 shrink-0 items-center gap-1.5 px-2.5 py-1 text-xs font-medium leading-none shadow-xs sm:min-h-9 sm:px-3 sm:py-1.5"
                      >
                        <span>{t('editor:page.scriptAndImportBtn')}</span>
                        <span aria-hidden="true" className="text-[10px] opacity-75">
                          ▾
                        </span>
                      </button>
                      {feedbackChip}

                      <GrimoirePopover
                        open={scriptMenuOpen || isTourPreviewingScriptMenu}
                        onOpenChange={(next) => {
                          if (!isTourPreviewingScriptMenu) setScriptMenuOpen(next)
                        }}
                        triggerRef={scriptMenuTriggerRef}
                        align="left"
                        widthClassName="w-56"
                        ariaLabel={t('editor:page.scriptAndImportAria')}
                        testId="table-script-menu"
                      >
                        <button
                          type="button"
                          role="menuitem"
                          disabled={busy}
                          data-testid="open-script-library-btn"
                          onClick={() => {
                            setScriptMenuOpen(false)
                            setScriptLibraryMounted(true)
                            setScriptLibraryOpen(true)
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-[2px] px-2.5 py-2 text-left text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-deep)]/70 touch-manipulation"
                        >
                          <span>{t('editor:page.scriptLibraryBtn')}</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={busy}
                          data-testid="open-grimoire-import-btn"
                          onClick={() => {
                            setScriptMenuOpen(false)
                            setGrimoireImportMounted(true)
                            setGrimoireImportOpen(true)
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-[2px] px-2.5 py-2 text-left text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-deep)]/70 touch-manipulation"
                        >
                          <span>{t('editor:page.grimoireImportBtn')}</span>
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          disabled={busy || importBusy}
                          data-testid="import-script-json-btn"
                          aria-label={t('editor:scriptImport.importJsonAria')}
                          onClick={() => {
                            setScriptMenuOpen(false)
                            openFilePicker()
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-[2px] px-2.5 py-2 text-left text-xs font-medium text-[var(--ink)] transition-colors hover:bg-[var(--bg-deep)]/70 disabled:opacity-50 touch-manipulation"
                        >
                          <span>
                            {importBusy
                              ? t('editor:scriptImport.importing')
                              : t('editor:scriptImport.importJson')}
                          </span>
                        </button>
                        {isCustomScript ? (
                          <>
                            <div
                              aria-hidden="true"
                              className="my-1 border-t border-[var(--line)]/65"
                            />
                            <div className="px-2 py-1">
                              <label className="block text-[10px] font-medium text-[var(--ink-muted)]">
                                {t('editor:page.scriptVersionLabel')}
                                <input
                                  key={`${match.id}-${currentScriptVer}`}
                                  type="text"
                                  defaultValue={currentScriptVer}
                                  disabled={busy}
                                  data-testid="match-script-version-input"
                                  aria-label={t('editor:page.scriptVersionAria')}
                                  placeholder={t('editor:page.scriptVersionPlaceholder')}
                                  onBlur={(e) => {
                                    const nextVal = e.target.value
                                    if (nextVal.trim() !== currentScriptVer) {
                                      void run((current) =>
                                        service.setScriptVersion(current, nextVal),
                                      )
                                    }
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault()
                                      const nextVal = e.currentTarget.value
                                      if (nextVal.trim() !== currentScriptVer) {
                                        void run((current) =>
                                          service.setScriptVersion(current, nextVal),
                                        )
                                      }
                                      setScriptMenuOpen(false)
                                    }
                                  }}
                                  className="mt-1 min-h-7 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-0.5 text-xs text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
                                />
                              </label>
                            </div>
                            <button
                              type="button"
                              role="menuitem"
                              disabled={busy}
                              data-testid="save-current-script-btn"
                              onClick={() => {
                                setScriptMenuOpen(false)
                                void handleSaveCurrentScriptToLibrary()
                              }}
                              className="flex w-full items-center gap-1.5 rounded-[2px] px-2.5 py-2 text-left text-xs font-medium text-[var(--accent)] transition-colors hover:bg-[var(--bg-deep)]/70 touch-manipulation"
                            >
                              <PinStarIcon
                                filled={isSavedInLibrary}
                                className="size-3.5 shrink-0 text-[var(--brass)]"
                              />
                              <span className="truncate">
                                {isSavedInLibrary
                                  ? t('editor:page.updateLibraryBtn')
                                  : t('editor:page.saveToLibraryBtn')}
                              </span>
                            </button>
                          </>
                        ) : null}
                      </GrimoirePopover>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {match.players.length >= 2 ? (
                        <button
                          type="button"
                          disabled={busy}
                          data-testid="shuffle-seats-btn"
                          onClick={() => {
                            void run(async (current) => {
                              const next = await service.shufflePlayerSeats(current)
                              setStatus(t('editor:page.shuffledSeatsStatus'))
                              return next
                            })
                          }}
                          className="btn-secondary min-h-8 shrink-0 px-2.5 py-1 text-xs font-medium leading-none shadow-xs sm:min-h-9 sm:px-3 sm:py-1.5"
                        >
                          {t('editor:page.shuffleSeatsBtn')}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={busy}
                        data-testid="table-batch-assign-btn"
                        onClick={startBatchRoleAssign}
                        className="btn-secondary min-h-8 shrink-0 px-2.5 py-1 text-xs font-medium leading-none shadow-xs sm:min-h-9 sm:px-3 sm:py-1.5"
                      >
                        {match.players.length > 0 && unassignedCount > 0
                          ? t('editor:page.batchAssignRemaining', {
                              count: unassignedCount,
                            })
                          : t('editor:page.batchAssign')}
                      </button>
                    </div>
                  </div>
                )
              }}
              onImportJson={async (text) => {
                const current = persistedMatchRef.current ?? matchRef.current
                if (!current) {
                  return { summary: t('editor:page.matchNotLoaded'), failed: true }
                }
                setBusy(true)
                try {
                  const { match: next, parse } =
                    await service.importScriptIntoMatch(current, text, {
                      syncScriptFabled: settings.autoImportScriptFabled,
                      locale,
                    })
                  if (!parse.ok) {
                    return {
                      summary: t('editor:page.invalidScriptJson'),
                      warnings: parse.errors,
                      failed: true,
                    }
                  }
                  if (next) {
                    persistedMatchRef.current = next
                    matchRef.current = next
                    update(next)
                  }
                  return {
                    summary: t('editor:page.importedScript', {
                      name: localizeScriptName(parse.snapshot, locale),
                      count: parse.snapshot.roles.length,
                    }),
                    warnings:
                      parse.warnings.length > 0 ? parse.warnings : undefined,
                  }
                } finally {
                  setBusy(false)
                }
              }}
            >
              <div className="flex flex-col gap-3">
                <FabledRolesBar
                  roles={match.script.roles}
                  fabledRoleIds={readMatchFabledRoles(match)}
                  disabled={busy}
                  onChangeFabled={(nextFabled) => {
                    void run(
                      (current) => service.setFabledRoles(current, nextFabled),
                      {
                        optimistic: (current) =>
                          setMatchFabledRoles(current, nextFabled),
                      },
                    )
                  }}
                  onWriteToSetup={() => {
                    void run(async (current) => {
                      const fabledIds = readMatchFabledRoles(current)
                      const setupPhase =
                        current.phases.find((p) => p.kind === 'setup') ??
                        current.phases[0]
                      if (!setupPhase) return current
                      const drafts = buildFabledAutoImportEvents(
                        fabledIds,
                        current.script.roles,
                        setupPhase.id,
                        locale,
                      )
                      const draft = drafts[0]
                      if (!draft) return current
                      const existingAuto = current.events.filter(
                        (ev) =>
                          ev.phaseId === setupPhase.id &&
                          Boolean(ev.payload?.[FABLED_AUTO_IMPORT_PAYLOAD_KEY]),
                      )
                      let next = current
                      if (existingAuto.length > 0) {
                        const [first, ...rest] = existingAuto
                        for (const dup of rest) {
                          next = await service.removeEvent(next, dup.id)
                        }
                        next = await service.updateEvent(next, first!.id, {
                          text: draft.text,
                          payload: draft.payload,
                        })
                      } else {
                        next = await service.recordEvent(next, draft)
                      }
                      setStatus(t('editor:fabled.writtenToSetupStatus'))
                      return next
                    })
                  }}
                />
                <SeatingCircle
                  match={match}
                  statusSync={editorStatusSync}
                  selectedPlayerId={selectedPlayerId}
                  onSelectPlayer={handleSelectSeatOnTable}
                  onSwapSeats={handleSwapSeatsOnTable}
                  onUpdateStatusOverrides={handleUpdateStatusOverridesLog}
                  onJumpToEvent={handleJumpToEvent}
                />
              </div>
            </ScriptJsonImport>

            <DemonBluffsBar
              roles={match.script.roles}
              players={match.players}
              bluffRoleIds={readMatchDemonBluffs(match)}
              disabled={busy}
              onChangeBluffs={(nextBluffs) => {
                void run((current) => service.setDemonBluffs(current, nextBluffs), {
                  optimistic: (current) => setMatchDemonBluffs(current, nextBluffs),
                })
              }}
              onWriteToSetup={() => {
                void run(async (current) => {
                  const bluffs = readMatchDemonBluffs(current)
                  const snippet = composeDemonBluffsSetupSnippet(
                    bluffs,
                    current.script.roles,
                    locale,
                  )
                  if (!snippet) return current
                  const setupPhase =
                    current.phases.find((p) => p.kind === 'setup') ??
                    current.phases[0]
                  if (!setupPhase) return current
                  const next = await service.recordEvent(current, {
                    phaseId: setupPhase.id,
                    typeId: 'custom',
                    text: snippet,
                    payload: { demonBluffRoleIds: bluffs },
                  })
                  setStatus(t('editor:bluffs.writtenToSetupStatus'))
                  return next
                })
              }}
            />
          </div>

          <aside
            data-testid="table-right-column"
            className="flex flex-col lg:relative lg:min-h-[32rem]"
          >
            <div className="flex flex-1 flex-col lg:absolute lg:inset-0">
              <section
                data-testid="table-right-card"
                className="grimoire-sheet relative flex min-h-0 flex-1 flex-col overflow-hidden p-3.5 sm:p-4"
              >
              <TarotCornerBrackets />
              <div className="relative z-10 flex min-h-0 flex-1 flex-col">
                <div className="shrink-0">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <h3 className="heading-section flex items-center gap-2">
                        <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--accent)]" />
                        <span className="lg:hidden">{t('editor:page.addPlayersTitle')}</span>
                        <span className="hidden lg:inline">
                          {match.players.length > 0 && !desktopAddPlayersExpanded
                            ? t('editor:page.playersRosterTitle')
                            : t('editor:page.addPlayersTitle')}
                        </span>
                      </h3>
                      <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                        {t('editor:page.currentCount', {
                          count: match.players.length,
                        })}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="hidden text-[11px] text-[var(--ink-muted)] tabular-nums lg:inline">
                        {t('editor:page.roleLibraryCount', {
                          count: match.script.roles.length,
                        })}
                      </span>
                      {match.players.length > 0 ? (
                        <button
                          type="button"
                          data-testid="desktop-add-players-toggle"
                          aria-expanded={desktopAddPlayersExpanded}
                          onClick={() =>
                            setDesktopAddPlayersOverride(!desktopAddPlayersExpanded)
                          }
                          className="btn-ghost hidden min-h-7 shrink-0 whitespace-nowrap px-2 py-0.5 text-[11px] font-medium text-[var(--accent-soft)] lg:inline-flex"
                        >
                          {desktopAddPlayersExpanded
                            ? t('editor:page.desktopAddPlayersCollapse')
                            : `+ ${t('editor:page.desktopAddPlayersExpand')}`}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        data-testid="mobile-add-players-toggle"
                        aria-expanded={mobileAddPlayersExpanded}
                        onClick={() =>
                          setMobileAddPlayersOverride(!mobileAddPlayersExpanded)
                        }
                        className="btn-ghost min-h-8 shrink-0 px-2 py-1 text-xs font-medium text-[var(--accent-soft)] lg:hidden"
                      >
                        {mobileAddPlayersExpanded
                          ? `${t('editor:page.addPlayersCollapse')} ▴`
                          : `${t('editor:page.addPlayersExpand')} ▾`}
                      </button>
                    </div>
                  </div>

                  <div className="mt-2 flex flex-col gap-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      {match.players.length > 0 && unassignedCount === 0 ? (
                        <span className="flex items-center gap-1.5 font-medium text-[var(--ink)]">
                          <motion.span
                            key="assign-complete-seal"
                            data-testid="assign-complete-seal"
                            aria-hidden="true"
                            initial={motionOn ? { opacity: 0, scale: 0.88 } : false}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                            className="inline-flex size-4 shrink-0 items-center justify-center text-[var(--brass)]"
                          >
                            <svg
                              viewBox="0 0 16 16"
                              fill="none"
                              className="size-3.5"
                            >
                              <polygon
                                points="8,1.5 14.5,8 8,14.5 1.5,8"
                                stroke="currentColor"
                                strokeWidth="1.25"
                              />
                              <path
                                d="M5.4 8.1l1.8 1.8 3.6-3.7"
                                stroke="currentColor"
                                strokeWidth="1.35"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                          </motion.span>
                          <span>{t('editor:page.assignedComplete')}</span>
                        </span>
                      ) : (
                        <span className="text-[var(--ink-muted)]">
                          {match.players.length === 0
                            ? t('editor:page.noPlayersYet')
                            : t('editor:page.remainingUnassigned', {
                                count: unassignedCount,
                              })}
                        </span>
                      )}
                      <span className="text-[11px] text-[var(--ink-muted)] tabular-nums lg:hidden">
                        {t('editor:page.roleLibraryCount', {
                          count: match.script.roles.length,
                        })}
                      </span>
                    </div>

                    {match.players.length > 0 && (
                      <>
                        <div
                          aria-hidden="true"
                          data-testid="assign-progress-bar"
                          className="h-0.5 w-full overflow-hidden bg-[var(--line)]/70"
                        >
                          <motion.div
                            className="h-full origin-left"
                            style={{
                              backgroundColor:
                                unassignedCount === 0
                                  ? 'var(--brass)'
                                  : 'var(--crystal)',
                            }}
                            initial={false}
                            animate={{
                              scaleX: computeAssignProgressRatio(
                                match.players.length - unassignedCount,
                                match.players.length,
                              ),
                            }}
                            transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                          />
                        </div>

                        {tableComposition && tableComposition.nonTravelerCount > 0 ? (
                          <div
                            data-testid="table-composition-bar"
                            className="mt-0.5 space-y-1 text-[11px]"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-1 text-[var(--ink)] tabular-nums">
                              <span className="text-[var(--ink-muted)]">
                                {t('editor:composition.label')}
                              </span>
                              <span>
                                {tableComposition.standard
                                  ? t('editor:composition.ratioLine', {
                                      t: tableComposition.actual.townsfolk,
                                      ts: tableComposition.standard.townsfolk,
                                      o: tableComposition.actual.outsider,
                                      os: tableComposition.standard.outsider,
                                      m: tableComposition.actual.minion,
                                      ms: tableComposition.standard.minion,
                                      d: tableComposition.actual.demon,
                                      ds: tableComposition.standard.demon,
                                    })
                                  : t('editor:composition.actualOnlyLine', {
                                      t: tableComposition.actual.townsfolk,
                                      o: tableComposition.actual.outsider,
                                      m: tableComposition.actual.minion,
                                      d: tableComposition.actual.demon,
                                    })}
                                {tableComposition.actual.traveler > 0
                                  ? t('editor:composition.travelerSuffix', {
                                      tr: tableComposition.actual.traveler,
                                    })
                                  : ''}
                              </span>
                            </div>
                            {tableComposition.setupModifiers.length > 0 ? (
                              <div className="flex flex-wrap gap-1">
                                {tableComposition.setupModifiers.map((mod) => (
                                  <span
                                    key={mod.roleId}
                                    data-testid={`setup-modifier-${mod.roleId}`}
                                    className="rounded-[2px] border border-[var(--brass)]/55 bg-[var(--bg-deep)] px-1.5 py-0.5 text-[10px] font-medium text-[#7A5B22]"
                                  >
                                    {mod.roleName} · {mod.hint}
                                  </span>
                                ))}
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                      </>
                    )}
                  </div>

                  <div
                    className={`${mobileAddPlayersExpanded ? 'block' : 'hidden'} ${desktopAddPlayersExpanded ? 'lg:block' : 'lg:hidden'}`}
                  >
                    <DraftingRuleDivider className="my-2.5" />
                    <AddPlayersPanel
                      busy={busy}
                      existingNames={match.players.map((p) => p.name)}
                      nameFormat={getPlayerNameFormatConfig(settings)}
                      defaultBatchCount={
                        settings.defaultSeatCount > 0 ? settings.defaultSeatCount : 8
                      }
                      rosterSuggestions={rosterSuggestions}
                      onAddOne={(name) => {
                        // Add only — do not auto-open the seat edit / role modal.
                        void run((current) => service.addPlayer(current, name))
                      }}
                      onAddBatch={(names) => {
                        void run(async (current) => {
                          const next = await service.addPlayers(current, names)
                          setStatus(
                            t('editor:page.addedBatchStatus', {
                              count: names.length,
                            }),
                          )
                          return next
                        })
                      }}
                    />
                  </div>
                </div>

                <DraftingRuleDivider className="my-2.5 shrink-0" />
                <TableRosterOverview
                  match={match}
                  selectedPlayerId={selectedPlayerId}
                  onSelectPlayer={(id) => {
                    setBatchAssignMode(false)
                    setSelectedPlayerId((cur) => (cur === id ? undefined : id))
                  }}
                />
              </div>
              </section>
            </div>
          </aside>

          <AnimatePresence>
            {selectedPlayer ? (
              <PlayerEditor
                key="player-editor-shell"
                match={match}
                player={selectedPlayer}
                batchMode={batchAssignMode}
                batchRemainingCount={unassignedCount}
                onClose={handleClosePlayerEditor}
                onCompleteAssign={handleCompleteRoleAssign}
                onSkipSeat={handleSkipBatchSeat}
              onRename={(playerId, name) =>
                void run(
                  (current) => service.updatePlayer(current, playerId, { name }),
                  {
                    optimistic: (current) =>
                      domainUpdatePlayer(current, playerId, { name }),
                  },
                )
              }
              onAssignRole={(playerId, roleId) =>
                void run(
                  (current) => service.assignRole(current, playerId, roleId),
                  {
                    optimistic: (current) =>
                      domainAssignRole(current, playerId, roleId),
                  },
                )
              }
              onAssignCognitiveOverride={(playerId, cognitiveOverrideRoleId) =>
                void run(
                  (current) =>
                    service.assignCognitiveOverrideRole(
                      current,
                      playerId,
                      cognitiveOverrideRoleId,
                    ),
                  {
                    optimistic: (current) =>
                      domainAssignCognitiveOverrideRole(
                        current,
                        playerId,
                        cognitiveOverrideRoleId,
                      ),
                  },
                )
              }
              onClearRoles={(playerId) =>
                void run(
                  (current) =>
                    service.updatePlayer(current, playerId, {
                      roleId: undefined,
                      cognitiveOverrideRoleId: undefined,
                    }),
                  {
                    optimistic: (current) =>
                      domainUpdatePlayer(current, playerId, {
                        roleId: undefined,
                        cognitiveOverrideRoleId: undefined,
                      }),
                  },
                )
              }
              onRemove={(playerId) =>
                void run(async (current) => {
                  const removedSeat = current.players.find(
                    (p) => p.id === playerId,
                  )
                  const next = await service.removePlayer(current, playerId)
                  if (batchAssignMode) {
                    const nextUnassigned = findNextUnassignedPlayer(
                      next.players,
                      { afterSeatIndex: (removedSeat?.seatIndex ?? 0) - 1 },
                    )
                    if (nextUnassigned) {
                      setSelectedPlayerId(nextUnassigned.id)
                    } else {
                      setBatchAssignMode(false)
                      setSelectedPlayerId(undefined)
                    }
                  } else {
                    setSelectedPlayerId(undefined)
                  }
                  return next
                })
              }
            />
            ) : null}
          </AnimatePresence>
        </div>
      )}

      {tab === 'replay' && (
        featureLocked ? (
          <FeatureUnlockGate
            testId="replay-tab-auth-gate"
            loginBtnTestId="replay-tab-login-btn"
            title={t('editor:replayGate.title')}
            description={t('editor:replayGate.desc')}
            highlights={[
              t('editor:replayGate.highlights.playback'),
              t('editor:replayGate.highlights.blind'),
              t('editor:replayGate.highlights.video'),
              t('editor:replayGate.highlights.share'),
            ]}
            emblemVariant="lens"
          />
        ) : (
          <Suspense
            fallback={
              <GrimoireSkeleton
                variant="panel"
                label={t('common:loading.generic')}
              />
            }
          >
            <ReplayPlaybackPanel
              match={match}
              exportStyle={effectiveExportStyle}
              onGoToLog={handleGoToLogFromReplay}
            />
          </Suspense>
        )
      )}

      {tab === 'export' && (
        <div className="flex flex-col gap-3">
          {lastExport && featureLocked && !exportNudgeDismissed ? (
            <div
              data-testid="editor-post-export-nudge"
              className="grimoire-sheet flex flex-wrap items-center justify-between gap-2.5 border-l-[3px] border-l-[var(--crystal)] px-3.5 py-2.5"
            >
              <p className="min-w-0 flex-1 text-xs leading-relaxed text-[var(--ink)]">
                {t('editor:postExportNudge.text')}
              </p>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  data-testid="editor-post-export-nudge-cta"
                  onClick={gate.openUnlockModal}
                  className="btn-primary min-h-8 px-3 py-1 text-xs"
                >
                  {gate.canRegister
                    ? t('editor:postExportNudge.registerBtn')
                    : t('editor:postExportNudge.loginBtn')}
                </button>
                <button
                  type="button"
                  aria-label={t('common:actions.close')}
                  onClick={() => setExportNudgeDismissed(true)}
                  className="btn-ghost min-h-8 px-2 text-xs text-[var(--ink-muted)]"
                >
                  ✕
                </button>
              </div>
            </div>
          ) : null}
          {exporting ? (
            <ProcessProgressCard
              testId="export-long-image-progress-card"
              title={t('editor:page.exportProgressTitle')}
              detail={exportProgress ?? undefined}
              stages={[
                { id: 'assets', label: t('editor:page.exportStageAssets') },
                { id: 'layout', label: t('editor:page.exportStageLayout') },
                { id: 'render', label: t('editor:page.exportStageRender') },
              ]}
              activeStageIndex={resolveExportStageIndex(exportProgress)}
              accent="brass"
              onCancel={cancelExport}
              cancelLabel={t('common:actions.cancel')}
            />
          ) : null}
          <Suspense
            fallback={
              <GrimoireSkeleton
                variant="panel"
                label={t('common:loading.generic')}
              />
            }
          >
            <ExportPanel
              match={match}
              busy={exporting}
              progressLabel={exportProgress}
              errorMessage={exportError}
              lastExport={lastExport}
              style={effectiveExportStyle}
              hasOverrides={Object.keys(exportStyleOverrides).length > 0}
              onChangeStyle={(patch) =>
                setExportStyleOverrides((prev) => ({ ...prev, ...patch }))
              }
              onChangeScriptAuthor={(author) =>
                run((current) => service.setCustomScriptAuthor(current, author))
              }
              onResetOverrides={() => setExportStyleOverrides({})}
              onExportPng={() => void exportImage()}
              onCancelExport={cancelExport}
            />
          </Suspense>
        </div>
      )}
          </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
      {scriptLibraryMounted ? (
        <Suspense fallback={null}>
          <ScriptLibraryModal
            open={scriptLibraryOpen}
            match={match}
            customScripts={customScripts}
            officialRoleActions={officialRoleActions}
            busy={busy}
            onClose={() => setScriptLibraryOpen(false)}
            onSelectOfficial={async (editionId, clearIncompatibleRoles) => {
              const next = await run(
                (current) =>
                  service.applyOfficialEdition(current, editionId, {
                    clearIncompatibleRoles,
                    syncScriptFabled: settings.autoImportScriptFabled,
                    locale,
                  }),
                { blocking: true },
              )
              if (next) {
                setStatus(
                  t('editor:page.switchedOfficial', {
                    name: localizeScriptName(next.script, locale),
                  }),
                )
              }
            }}
            onSelectCustom={async (script, clearIncompatibleRoles) => {
              const next = await run(
                (current) =>
                  service.setScriptSnapshot(
                    current,
                    attachSavedScriptLink(script.snapshot, script),
                    {
                      clearIncompatibleRoles,
                      syncScriptFabled: settings.autoImportScriptFabled,
                      locale,
                    },
                  ),
                { blocking: true },
              )
              if (next) {
                void markCustomScriptUsed(script.id)
                setStatus(
                  t('editor:page.switchedCustom', {
                    name: localizeScriptName(next.script, locale),
                  }),
                )
              }
            }}
            onImportCustomJson={importCustomScriptJson}
            onTogglePin={async (id) => {
              await togglePinCustomScript(id)
            }}
            onRenameCustom={async (id, nextName) => {
              await renameCustomScript(id, nextName)
            }}
            onUpdateCustomMetadata={async (id, patch) => {
              await updateScriptMetadata(id, patch)
            }}
            onSetPrimaryCustomVersion={async (id) => {
              await setPrimaryCustomVersion(id)
            }}
            onUpdateCustomRoleActions={async (scriptId, roleId, actions) => {
              await updateCustomRoleQuickActions(scriptId, roleId, actions)
            }}
            onUpdateOfficialRoleActions={(editionId, roleId, actions) => {
              updateOfficialRoleQuickActions(editionId, roleId, actions)
            }}
            onImportCustomRoleActionsMap={async (scriptId, incoming, mode) => {
              await importCustomRoleQuickActionsMap(scriptId, incoming, mode)
            }}
            onImportOfficialRoleActionsMap={(editionId, incoming, mode) => {
              importOfficialRoleQuickActionsMap(editionId, incoming, mode)
            }}
            onDeleteCustom={async (id) => {
              await deleteCustomScript(id)
            }}
          />
        </Suspense>
      ) : null}
      {grimoireImportMounted ? (
        <Suspense fallback={null}>
          <GrimoireImportModal
            open={grimoireImportOpen}
            currentScript={match.script}
            savedScripts={customScripts}
            hasExistingPlayersOrEvents={
              match.players.length > 0 || match.events.length > 0
            }
            busy={busy}
            onConfirm={async (parsed) => {
              await run(
                async (current) => {
                  const next = await service.applyGrimoireOpeningImport(current, {
                    script: parsed.scriptChanged ? parsed.scriptSnapshot : undefined,
                    players: parsed.seats.map((s) => s.player),
                    demonBluffRoleIds: parsed.demonBluffRoleIds,
                  })
                  setSelectedPlayerId(undefined)
                  setBatchAssignMode(false)
                  setStatus(
                    t('editor:grimoireImport.importedStatus', {
                      seats: parsed.seats.length,
                      bluffs: parsed.demonBluffRoleIds.length,
                    }),
                  )
                  return next
                },
                { blocking: true },
              )
            }}
            onClose={() => setGrimoireImportOpen(false)}
          />
        </Suspense>
      ) : null}
      <AnimatePresence>
        {awardsModalOpen ? (
          <MatchAwardsModal
            key="match-awards-dialog"
            match={match}
            awards={customAwards}
            onToggleAward={(input) => {
              void run((current) => service.togglePlayerAward(current, input), {
                optimistic: (current) => toggleMatchPlayerAward(current, input),
              })
            }}
            onUpdateAwardNote={(input) => {
              void run((current) => service.updatePlayerAwardNote(current, input))
            }}
            onSetPlayerAwards={(entries) => {
              void run((current) => service.setPlayerAwards(current, entries))
            }}
            onCreateAward={createCustomAward}
            onUpdateAward={updateCustomAward}
            onDeleteAward={deleteCustomAward}
            onMoveAward={moveCustomAward}
            onClose={() => setAwardsModalOpen(false)}
          />
        ) : null}
      </AnimatePresence>
      <MatchSnapshotsModal
        open={sync.syncEnabled && snapshotsModalOpen}
        matchId={match.id}
        onClose={() => setSnapshotsModalOpen(false)}
      />
      <ShareItemModal
        open={sync.syncEnabled && shareModalOpen}
        onClose={() => setShareModalOpen(false)}
        kind="match"
        clientId={match.id}
        itemTitle={displayMatchTitle}
        match={match}
      />
      <WorkspaceSpotlightTour
        open={tourOpen}
        activeTab={tab}
        onSelectTab={switchWorkspaceTab}
        onStepChange={setActiveTourStepId}
        onClose={handleCloseTour}
      />
      <ChapterOpeningCurtain
        open={chapterCurtainOpen}
        title={displayMatchTitle}
        logoUrl={localizeScriptLogoUrl(match.script, locale)}
        onDone={() => setChapterCurtainOpen(false)}
      />
      {canUseLiveBridge ? (
        <LiveBridgeConnectModal
          open={liveBridgeModalOpen}
          mode="attached"
          status={liveBridge.status}
          roomId={liveBridge.roomId}
          connectionChannel={liveBridge.connectionChannel}
          extensionDetected={liveBridge.extensionDetected}
          directGrimoireReady={liveBridge.directGrimoireReady}
          directIsSpectator={liveBridge.directIsSpectator}
          pairCode={liveBridge.pairCode}
          pairCodeExpiresAt={liveBridge.pairCodeExpiresAt}
          paired={liveBridge.paired}
          error={liveBridge.error}
          onCreateRoom={() => liveBridge.createRoom('attached', match.id)}
          onConnectDirect={() =>
            liveBridge.connectDirect({ mode: 'attached', matchId: match.id })
          }
          onRequestDirectSnapshot={liveBridge.requestDirectSnapshot}
          onDisconnect={handleDisconnectLiveBridge}
          onPairSimulator={liveBridge.pairSimulator}
          onPushSimulatedEvents={liveBridge.pushSimulatedEvents}
          onOpenDrawer={() => {
            if (tab !== 'log') switchWorkspaceTab('log')
            liveBridge.setDrawerOpen(true)
          }}
          onClose={() => setLiveBridgeModalOpen(false)}
        />
      ) : null}
    </div>
  )
}
