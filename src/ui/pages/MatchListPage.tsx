import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useOutletContext } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import type { Match } from '@/domain'
import { getMatchService } from '@/application'
import {
  computeHomeCareerSummary,
  type MatchSummary,
} from '@/lib/matchSummary'
import { officialRoleLibrary } from '@/adapters/script'
import {
  buildOccupancyMapFromSnapshot,
  translateBridgeSnapshot,
  type GrimoireBridgeEvent,
} from '@/lib/liveBridge'
import { generateNumberedPlayerNames } from '@/lib/quickAddPlayers'
import { attachSavedScriptLink } from '@/lib/scriptVersioning'
import { useAppSettings } from '../hooks/useAppSettings'
import { useAuth } from '../hooks/useAuth'
import { useCloudSync } from '../hooks/useCloudSync'
import { useCustomAwards } from '../hooks/useCustomAwards'
import { useCustomScripts } from '../hooks/useCustomScripts'
import { useLiveBridgeGate } from '../hooks/useDesktopOnlyGate'
import {
  liveBridgeController,
  useLiveBridgeSession,
} from '../hooks/useLiveBridgeSession'
import { useLocale } from '../hooks/useLocale'
import type { SocialItemVisibility } from '@/lib/socialContent'
import {
  fetchMyMatchesVisibility,
  invalidateSocialCache,
  updateItemVisibility,
} from '../lib/socialApi'
import { pushCloudMatch } from '../lib/syncApi'
import { getPlayerNameFormatConfig } from '../lib/appSettings'
import { loadPlayerAliases } from '../lib/playerAliasStorage'
import {
  countMatchStatuses,
  filterMatches,
  groupMatchesForArchive,
  resolveMatchListScriptName,
  type MatchGroupMode,
  type MatchStatusCounts,
  type MatchStatusFilter,
} from '../lib/matchListUtils'
import { loadMatchEditorPage, preloadRoute } from '../lib/routePreload'
import {
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
  motionTransition,
} from '../lib/motionPrefs'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { usePageTransition } from '../hooks/usePageTransition'
import { requestFeedbackModal } from '../lib/feedbackApi'
import {
  CopperLockIcon,
  useAccountFeatureGate,
} from '../components/auth/FeatureUnlockGate'
import {
  DraftingRuleDivider,
  TarotCornerBrackets,
} from '../components/GrimoireOrnaments'
import { DraftingEmptyEmblem } from '../components/DraftingEmptyEmblem'
import { GrimoireSkeleton } from '../components/GrimoireSkeleton'
import { GrimoireConfirmDialog } from '../components/motion/GrimoireConfirmDialog'
import { LiveBridgeConnectModal } from '../components/liveBridge/LiveBridgeConnectModal'
import {
  CompactMatchCard,
  FeaturedMatchCard,
} from '../components/home/MatchArchiveCards'
import { MatchArchiveDrawerList } from '../components/home/MatchArchiveDrawerList'
import {
  HomeScriptSelector,
  resolveSelectedScriptLabel,
  StorytellerHomeRail,
  type HomeLaunchScriptChoice,
} from '../components/home/StorytellerHomeRail'

const STATUS_FILTER_OPTIONS: readonly {
  id: MatchStatusFilter
  labelKey: 'filter.all' | 'filter.ongoing' | 'filter.finished'
}[] = [
  { id: 'all', labelKey: 'filter.all' },
  { id: 'ongoing', labelKey: 'filter.ongoing' },
  { id: 'finished', labelKey: 'filter.finished' },
]

const GROUP_MODE_STORAGE_KEY = 'botc:home-group-mode-v1'
const FLAT_PROGRESSIVE_THRESHOLD = 40
const FLAT_PROGRESSIVE_PAGE_SIZE = 30

const GROUP_MODE_OPTIONS: readonly {
  id: MatchGroupMode
  labelKey: 'group.byScript' | 'group.byMonth' | 'group.flat'
}[] = [
  { id: 'script', labelKey: 'group.byScript' },
  { id: 'month', labelKey: 'group.byMonth' },
  { id: 'flat', labelKey: 'group.flat' },
]

function loadStoredGroupMode(): MatchGroupMode {
  try {
    const raw = window.localStorage.getItem(GROUP_MODE_STORAGE_KEY)
    if (raw === 'script' || raw === 'month' || raw === 'flat') return raw
  } catch {
    // Ignore storage access errors
  }
  return 'script'
}

function MatchArchiveToolbar({
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  groupMode,
  onGroupModeChange,
  counts,
  motionOn,
}: {
  searchQuery: string
  onSearchChange: (next: string) => void
  statusFilter: MatchStatusFilter
  onStatusFilterChange: (next: MatchStatusFilter) => void
  groupMode: MatchGroupMode
  onGroupModeChange: (next: MatchGroupMode) => void
  counts: MatchStatusCounts
  motionOn: boolean
}) {
  const { t } = useLocale()
  return (
    <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
      <div className="relative flex-1 lg:max-w-[230px]">
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          data-testid="home-search-input"
          aria-label={t('home:searchAria')}
          placeholder={t('home:searchPlaceholder')}
          className="min-h-9 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-1.5 pr-12 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--brass)] focus:outline-none"
        />
        {searchQuery ? (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-[2px] px-1.5 py-0.5 text-[11px] text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
          >
            {t('common:actions.clear')}
          </button>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <LayoutGroup id="home-status-filter">
          <div
            role="tablist"
            aria-label={t('home:statusFilterAria')}
            className="inline-flex shrink-0 items-center rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/85 p-0.5"
          >
            {STATUS_FILTER_OPTIONS.map((opt) => {
              const active = statusFilter === opt.id
              const count = counts[opt.id]
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`home-filter-${opt.id}`}
                  onClick={() => onStatusFilterChange(opt.id)}
                  className={`relative px-2.5 py-1 text-xs transition-colors touch-manipulation ${
                    active
                      ? 'font-medium text-[var(--ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="home-status-filter-pill"
                      data-testid="home-status-pill"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/55 bg-[var(--bg-elevated)] shadow-xs"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                    />
                  ) : null}
                  <span className="relative z-10 inline-flex items-center gap-1 whitespace-nowrap">
                    <span>{t(`home:${opt.labelKey}`)}</span>
                    <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                      {count}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        </LayoutGroup>

        <LayoutGroup id="home-group-mode">
          <div
            role="tablist"
            aria-label={t('home:group.ariaLabel')}
            className="inline-flex shrink-0 items-center rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/85 p-0.5"
          >
            {GROUP_MODE_OPTIONS.map((opt) => {
              const active = groupMode === opt.id
              return (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`home-group-${opt.id}`}
                  onClick={() => onGroupModeChange(opt.id)}
                  className={`relative px-2.5 py-1 text-xs transition-colors touch-manipulation ${
                    active
                      ? 'font-medium text-[var(--ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="home-group-mode-pill"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/55 bg-[var(--bg-elevated)] shadow-xs"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                    />
                  ) : null}
                  <span className="relative z-10 whitespace-nowrap">
                    {t(`home:${opt.labelKey}`)}
                  </span>
                </button>
              )
            })}
          </div>
        </LayoutGroup>
      </div>
    </div>
  )
}

const HOME_ONBOARDING_STEP_KEYS = [
  ['s1Title', 's1Desc'],
  ['s2Title', 's2Desc'],
  ['s3Title', 's3Desc'],
  ['s4Title', 's4Desc'],
] as const

function MatchListEmptyState({
  hasAnyMatches,
  creating,
  importLocked = false,
  onCreateMatch,
  onTrySampleMatch,
  onResetFilters,
}: {
  hasAnyMatches: boolean
  creating: boolean
  importLocked?: boolean
  onCreateMatch: () => void
  onTrySampleMatch: () => void
  onResetFilters: () => void
}) {
  const { t } = useLocale()
  if (hasAnyMatches) {
    return (
      <div className="grimoire-sheet relative overflow-hidden px-6 py-12 text-center">
        <TarotCornerBrackets ornate />
        <DraftingEmptyEmblem
          variant="lens"
          className="relative z-10 mx-auto mb-3 size-11 opacity-80"
        />
        <p className="font-manuscript relative z-10 text-base text-[var(--ink)]">
          {t('home:empty.noMatches')}
        </p>
        <div className="relative z-10 mt-4 flex justify-center">
          <button
            type="button"
            onClick={onResetFilters}
            className="btn-secondary min-h-9 px-4 text-xs"
          >
            {t('home:empty.resetFilters')}
          </button>
        </div>
      </div>
    )
  }

  return (
    <section
      data-testid="home-onboarding-empty-card"
      className="grimoire-sheet relative overflow-hidden px-5 py-7 sm:px-7 sm:py-8"
    >
      <TarotCornerBrackets ornate />
      <div className="relative z-10 flex flex-col gap-5">
        <div className="flex flex-col items-center gap-1.5 text-center">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.14em] text-[var(--brass)] uppercase">
            <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--accent)]" />
            {t('home:empty.folioEyebrow')}
          </span>
          <h3 className="font-manuscript text-xl font-semibold text-[var(--ink)]">
            {t('home:empty.folioTitle')}
          </h3>
          <p className="max-w-2xl text-xs leading-relaxed text-[var(--ink-muted)]">
            {t('home:empty.folioSubtitle')}
          </p>
        </div>

        <ol className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {HOME_ONBOARDING_STEP_KEYS.map(([titleKey, descKey], idx) => (
            <li
              key={titleKey}
              className="flex items-start gap-2.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/75 px-3 py-2.5"
            >
              <span className="mt-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-[2px] border border-[var(--brass)]/55 bg-[var(--bg-elevated)] text-[11px] font-semibold text-[var(--brass)] tabular-nums">
                {String(idx + 1).padStart(2, '0')}
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[var(--ink)]">
                  {t(`home:empty.steps.${titleKey}`)}
                </p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  {t(`home:empty.steps.${descKey}`)}
                </p>
              </div>
            </li>
          ))}
        </ol>

        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
          <button
            type="button"
            disabled={creating}
            data-testid="home-try-sample-match-btn"
            onClick={onTrySampleMatch}
            className="btn-primary min-h-10 px-5 text-xs shadow-xs"
          >
            {creating ? t('home:actions.creating') : t('home:empty.trySampleBtn')}
          </button>
          <button
            type="button"
            disabled={creating}
            data-testid="home-create-blank-match-btn"
            onClick={onCreateMatch}
            className="btn-secondary min-h-10 px-4 text-xs"
          >
            {t('home:empty.createBlankBtn')}
          </button>
          <Link
            to="/import"
            data-testid="home-empty-import-btn"
            onPointerEnter={() => preloadRoute('/import')}
            onFocus={() => preloadRoute('/import')}
            className="btn-secondary inline-flex min-h-10 items-center gap-1.5 px-4 text-xs"
          >
            <span>{t('home:rail.importReplays')}</span>
            {importLocked ? <CopperLockIcon className="size-3 text-[var(--brass)] opacity-75" /> : null}
          </Link>
        </div>
      </div>
    </section>
  )
}

export function MatchListPage() {
  const { locale, t } = useLocale()
  const navigate = useNavigate()
  const outletCtx = useOutletContext<{ feedbackAvailable?: boolean } | null>()
  const feedbackAvailable = outletCtx?.feedbackAvailable === true
  const pageTransition = usePageTransition()
  const motionOn = useMotionEnabled()
  const { settings } = useAppSettings()
  const { user, capabilities } = useAuth()
  const canUseLiveBridge = useLiveBridgeGate()
  const [liveBridgeModalOpen, setLiveBridgeModalOpen] = useState(false)
  const autoCreateHandledRef = useRef<string | null>(null)
  const gate = useAccountFeatureGate()
  const sync = useCloudSync()
  const [syncBannerDismissed, setSyncBannerDismissed] = useState(() => {
    try {
      return window.sessionStorage.getItem('botc:guest-sync-nudge-dismissed:v1') === '1'
    } catch {
      return false
    }
  })
  const { scripts: customScripts, markUsed } = useCustomScripts()
  const { awards: customAwards } = useCustomAwards()
  const [visibilityMap, setVisibilityMap] = useState<Map<string, SocialItemVisibility>>(
    () => new Map(),
  )
  const [togglingPublicIds, setTogglingPublicIds] = useState<Set<string>>(() => new Set())
  const [publicToast, setPublicToast] = useState<string | null>(null)
  const canTogglePublic = Boolean(user && capabilities.social && user.allowPublicProfile !== false)
  const visFetchStateRef = useRef<{ userId: string | null; syncedAt: string | null }>({
    userId: null,
    syncedAt: null,
  })
  const userId = user?.id ?? null

  useEffect(() => {
    if (!userId || !capabilities.social) {
      visFetchStateRef.current = { userId: null, syncedAt: null }
      return
    }
    const prev = visFetchStateRef.current
    const sameUser = prev.userId === userId
    // Skip duplicate fetch when initial cloud sync populates `lastSyncedAt` right after login.
    if (sameUser && prev.syncedAt === null && sync.lastSyncedAt !== null) {
      visFetchStateRef.current = { userId, syncedAt: sync.lastSyncedAt }
      return
    }
    const isSubsequentSync =
      sameUser && prev.syncedAt !== null && prev.syncedAt !== sync.lastSyncedAt
    if (sameUser && prev.syncedAt === sync.lastSyncedAt) {
      return
    }
    visFetchStateRef.current = { userId, syncedAt: sync.lastSyncedAt }
    if (isSubsequentSync) {
      invalidateSocialCache('social:my-matches')
    }

    const controller = new AbortController()
    void fetchMyMatchesVisibility(controller.signal)
      .then((list) => {
        if (controller.signal.aborted) return
        setVisibilityMap(new Map(list.map((item) => [item.clientId, item.visibility])))
      })
      .catch(() => {
        // Non-blocking
      })
    return () => controller.abort()
  }, [userId, capabilities.social, sync.lastSyncedAt])

  useEffect(() => {
    if (typeof window === 'undefined') return
    const warm = () => {
      void loadMatchEditorPage().catch(() => {})
    }
    const idleWin = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number
      cancelIdleCallback?: (id: number) => void
    }
    if (typeof idleWin.requestIdleCallback === 'function') {
      const id = idleWin.requestIdleCallback(warm, { timeout: 2500 })
      return () => idleWin.cancelIdleCallback?.(id)
    }
    const timer = window.setTimeout(warm, 1200)
    return () => window.clearTimeout(timer)
  }, [])

  const [matches, setMatches] = useState<MatchSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [pendingDeleteMatch, setPendingDeleteMatch] = useState<MatchSummary | null>(
    null,
  )
  const [error, setError] = useState<string | null>(null)

  const handleToggleMatchPublic = useCallback(
    async (summary: MatchSummary) => {
      if (!user || !capabilities.social || togglingPublicIds.has(summary.id)) return
      const currentVis = visibilityMap.get(summary.id)
      const nextVis: SocialItemVisibility = currentVis === 'public' ? 'private' : 'public'
      setTogglingPublicIds((prev) => new Set(prev).add(summary.id))
      setError(null)
      try {
        if (nextVis === 'public' && !visibilityMap.has(summary.id)) {
          const fullMatch = await getMatchService().get(summary.id)
          if (!fullMatch) {
            throw new Error(t('home:errors.togglePublicFailed'))
          }
          await pushCloudMatch({ match: fullMatch, baseVersion: null, force: true })
        }
        await updateItemVisibility('match', summary.id, nextVis)
        setVisibilityMap((prev) => {
          const next = new Map(prev)
          next.set(summary.id, nextVis)
          return next
        })
        setPublicToast(
          nextVis === 'public' ? t('home:toast.madePublic') : t('home:toast.madePrivate'),
        )
        window.setTimeout(() => setPublicToast(null), 2400)
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : t('home:errors.togglePublicFailed'))
      } finally {
        setTogglingPublicIds((prev) => {
          const next = new Set(prev)
          next.delete(summary.id)
          return next
        })
      }
    },
    [user, capabilities.social, togglingPublicIds, visibilityMap, t],
  )
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<MatchStatusFilter>('all')
  const [groupMode, setGroupMode] = useState<MatchGroupMode>(loadStoredGroupMode)
  const [flatVisibleLimit, setFlatVisibleLimit] = useState(FLAT_PROGRESSIVE_PAGE_SIZE)
  const [drawerExpandedKeys, setDrawerExpandedKeys] = useState<Set<string> | null>(
    null,
  )
  const [searchExpandedKeys, setSearchExpandedKeys] = useState<Set<string> | null>(
    null,
  )
  const [selectedScript, setSelectedScript] = useState<HomeLaunchScriptChoice>({
    kind: 'official',
    editionId: 'tb',
  })
  const [autoImportFabledOverride, setAutoImportFabledOverride] = useState<
    boolean | null
  >(null)
  const autoImportScriptFabled =
    autoImportFabledOverride ?? settings.autoImportScriptFabled
  const [mobileScriptPickerOpen, setMobileScriptPickerOpen] = useState(false)

  const handleHomeBridgeEvents = useCallback(
    (events: GrimoireBridgeEvent[]) => {
      if (!canUseLiveBridge) return
      const snap = liveBridgeController.getSnapshot()
      const activeBridgeId =
        snap.roomId ?? (snap.connectionChannel === 'direct' ? 'direct' : null)
      if (!activeBridgeId) return
      const snapshotEvent = events.find((ev) => ev.kind === 'snapshot')
      if (!snapshotEvent || snapshotEvent.kind !== 'snapshot') return

      const dedupeKey = `${activeBridgeId}:${snapshotEvent.sessionNonce}:${snapshotEvent.seq}`
      if (autoCreateHandledRef.current === dedupeKey) return
      autoCreateHandledRef.current = dedupeKey

      const currentRoomId = snap.roomId
      void (async () => {
        setError(null)
        liveBridgeController.setError(null)
        try {
          const translated = translateBridgeSnapshot(snapshotEvent, {
            currentScript: officialRoleLibrary.buildEditionSnapshot('tb', locale),
            savedScripts: customScripts,
            locale,
          })
          if (!translated.ok) {
            autoCreateHandledRef.current = null
            setError(translated.message)
            liveBridgeController.setSnapshotWarnings([])
            liveBridgeController.setError(translated.message)
            return
          }
          const service = getMatchService()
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
                lastAppliedSeq: snapshotEvent.seq,
              },
            },
          })
          liveBridgeController.setSeatOccupancy(
            buildOccupancyMapFromSnapshot(saved, translated),
          )
          liveBridgeController.setSnapshotWarnings(translated.warnings)
          liveBridgeController.setSyncMode('setup_calibration', false)
          liveBridgeController.bindToMatch(
            saved.id,
            snapshotEvent.seq,
            translated.isNight,
          )
          setLiveBridgeModalOpen(false)
          navigate(
            currentRoomId
              ? `/matches/${saved.id}?tab=log&liveBridgeRoom=${encodeURIComponent(currentRoomId)}`
              : `/matches/${saved.id}?tab=log`,
          )
        } catch (err) {
          autoCreateHandledRef.current = null
          const msg = err instanceof Error ? err.message : t('home:errors.createFailed')
          setError(msg)
          liveBridgeController.setSnapshotWarnings([])
          liveBridgeController.setError(msg)
        }
      })()
    },
    [
      canUseLiveBridge,
      customScripts,
      locale,
      navigate,
      settings.autoImportScriptFabled,
      t,
    ],
  )

  const liveBridge = useLiveBridgeSession({
    onEvents: canUseLiveBridge ? handleHomeBridgeEvents : undefined,
  })

  const handleGroupModeChange = useCallback((next: MatchGroupMode) => {
    setGroupMode(next)
    setFlatVisibleLimit(FLAT_PROGRESSIVE_PAGE_SIZE)
    setDrawerExpandedKeys(null)
    setSearchExpandedKeys(null)
    try {
      window.localStorage.setItem(GROUP_MODE_STORAGE_KEY, next)
    } catch {
      // Ignore storage write errors
    }
  }, [])

  const handleSearchChange = useCallback((next: string) => {
    setSearchQuery(next)
    setFlatVisibleLimit(FLAT_PROGRESSIVE_PAGE_SIZE)
    setSearchExpandedKeys(null)
  }, [])

  const handleStatusFilterChange = useCallback((next: MatchStatusFilter) => {
    setStatusFilter(next)
    setFlatVisibleLimit(FLAT_PROGRESSIVE_PAGE_SIZE)
  }, [])

  const effectiveSelectedScript: HomeLaunchScriptChoice =
    selectedScript.kind === 'custom' &&
    !customScripts.some((s) => s.id === selectedScript.scriptId)
      ? { kind: 'official', editionId: 'tb' }
      : selectedScript

  useEffect(() => {
    let cancelled = false
    const service = getMatchService()
    const loadList = async () => {
      try {
        const list = await service.listMatchSummaries()
        if (!cancelled) setMatches(list)
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : t('home:errors.loadFailed'))
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void loadList()
    const unsubscribe = service.subscribe((event) => {
      if (event.source === 'remote') {
        void loadList()
      }
    })
    return () => {
      cancelled = true
      unsubscribe()
    }
  }, [t])

  async function createMatch() {
    setCreating(true)
    setError(null)
    try {
      const nameFormat = getPlayerNameFormatConfig(settings)
      const initialSeatNames =
        settings.defaultSeatCount > 0
          ? generateNumberedPlayerNames([], settings.defaultSeatCount, nameFormat)
          : undefined
      const matchOptions = {
        initialSeatNames,
        initialPhaseMode: settings.initialPhaseMode,
        autoImportScriptFabled,
        locale,
      }
      const chosenCustom =
        effectiveSelectedScript.kind === 'custom'
          ? customScripts.find((s) => s.id === effectiveSelectedScript.scriptId)
          : undefined
      let match: Match
      if (chosenCustom) {
        match = await getMatchService().createFromScriptSnapshot(
          attachSavedScriptLink(chosenCustom.snapshot, chosenCustom),
          undefined,
          matchOptions,
        )
        void markUsed(chosenCustom.id)
      } else {
        const editionId =
          effectiveSelectedScript.kind === 'official'
            ? effectiveSelectedScript.editionId
            : 'tb'
        match = await getMatchService().createFromOfficialEdition(
          editionId,
          undefined,
          matchOptions,
        )
      }
      navigate(`/matches/${match.id}`, { state: { newMatchCurtain: true } })
    } catch (e) {
      setError(e instanceof Error ? e.message : t('home:errors.createFailed'))
      setCreating(false)
    }
  }

  async function openSampleMatch(withTour: boolean) {
    setCreating(true)
    setError(null)
    try {
      const { match } = await getMatchService().createOrOpenSampleMatch(locale)
      navigate(`/matches/${match.id}${withTour ? '?tour=1' : ''}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : t('home:errors.createFailed'))
      setCreating(false)
    }
  }

  async function confirmDeleteMatch() {
    if (!pendingDeleteMatch) return
    const target = pendingDeleteMatch
    const prevIndex = matches.findIndex((m) => m.id === target.id)
    const prevVis = visibilityMap.get(target.id)
    setPendingDeleteMatch(null)
    setError(null)
    setMatches((prev) => prev.filter((m) => m.id !== target.id))
    if (prevVis !== undefined) {
      setVisibilityMap((prev) => {
        const next = new Map(prev)
        next.delete(target.id)
        return next
      })
    }
    try {
      await getMatchService().delete(target.id)
    } catch (e) {
      setMatches((prev) => {
        if (prev.some((m) => m.id === target.id)) return prev
        const restored = prev.slice()
        const insertAt =
          prevIndex >= 0 && prevIndex <= restored.length
            ? prevIndex
            : restored.length
        restored.splice(insertAt, 0, target)
        return restored
      })
      if (prevVis !== undefined) {
        setVisibilityMap((prev) => {
          const next = new Map(prev)
          next.set(target.id, prevVis)
          return next
        })
      }
      setError(e instanceof Error ? e.message : t('home:errors.deleteFailed'))
    }
  }

  const summaryStats = useMemo(
    () => computeHomeCareerSummary(matches, loadPlayerAliases(), locale),
    [matches, locale],
  )
  const realLocalMatchCount = useMemo(
    () => matches.filter((m) => !m.isSample).length,
    [matches],
  )
  const showGuestSyncBanner =
    !loading && gate.locked && realLocalMatchCount >= 1 && !syncBannerDismissed
  const statusCounts = useMemo(() => countMatchStatuses(matches), [matches])
  const filteredMatches = useMemo(
    () => filterMatches(matches, searchQuery, statusFilter),
    [matches, searchQuery, statusFilter],
  )
  const archiveGroups = useMemo(
    () =>
      groupMode === 'flat'
        ? []
        : groupMatchesForArchive(filteredMatches, groupMode, locale),
    [filteredMatches, groupMode, locale],
  )
  const isSearching = searchQuery.trim() !== ''
  const effectiveExpandedKeys = useMemo(() => {
    if (groupMode === 'flat') return new Set<string>()
    if (isSearching) {
      return searchExpandedKeys ?? new Set(archiveGroups.map((g) => g.key))
    }
    if (drawerExpandedKeys !== null) return drawerExpandedKeys
    return archiveGroups[0] ? new Set([archiveGroups[0].key]) : new Set<string>()
  }, [
    groupMode,
    isSearching,
    searchExpandedKeys,
    drawerExpandedKeys,
    archiveGroups,
  ])

  const handleToggleDrawerGroup = useCallback(
    (key: string) => {
      const next = new Set(effectiveExpandedKeys)
      if (next.has(key)) {
        next.delete(key)
      } else {
        next.add(key)
      }
      if (isSearching) {
        setSearchExpandedKeys(next)
      } else {
        setDrawerExpandedKeys(next)
      }
    },
    [effectiveExpandedKeys, isSearching],
  )

  const handleToggleAllDrawers = useCallback(() => {
    const allOpen =
      archiveGroups.length > 0 &&
      archiveGroups.every((g) => effectiveExpandedKeys.has(g.key))
    const next = allOpen
      ? new Set<string>()
      : new Set(archiveGroups.map((g) => g.key))
    if (isSearching) {
      setSearchExpandedKeys(next)
    } else {
      setDrawerExpandedKeys(next)
    }
  }, [archiveGroups, effectiveExpandedKeys, isSearching])

  const featuredMatch = filteredMatches[0] ?? null
  const remainingMatches = filteredMatches.slice(1)
  const paginateFlat = filteredMatches.length > FLAT_PROGRESSIVE_THRESHOLD
  const visibleRemainingMatches = paginateFlat
    ? remainingMatches.slice(0, Math.max(0, flatVisibleLimit - 1))
    : remainingMatches
  const flatRemainingCount = Math.max(
    0,
    remainingMatches.length - visibleRemainingMatches.length,
  )

  const selectedScriptLabel = resolveSelectedScriptLabel(
    effectiveSelectedScript,
    customScripts,
    locale,
  )

  return (
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_340px] xl:gap-6">
      <section className="flex min-w-0 flex-col gap-3 sm:gap-4">
        <header className="pt-0.5 sm:pt-1">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-baseline gap-2">
              <h2 className="heading-page">{t('home:title')}</h2>
              <span className="font-manuscript text-xs tracking-[0.08em] text-[var(--brass)] tabular-nums">
                {t('home:matchCount', { count: matches.length })}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {canUseLiveBridge ? (
                <button
                  type="button"
                  data-testid="home-live-bridge-btn"
                  title={t('home:liveBridge.connectBtnTitle')}
                  onClick={() => {
                    liveBridgeController.setMode('auto_create')
                    liveBridgeController.setError(null)
                    setLiveBridgeModalOpen(true)
                    const hasActiveChannel =
                      Boolean(liveBridge.roomId) ||
                      liveBridge.connectionChannel === 'direct'
                    if (
                      !hasActiveChannel ||
                      liveBridge.status === 'closed' ||
                      liveBridge.status === 'error'
                    ) {
                      void liveBridge.createRoom('auto_create', null)
                    }
                  }}
                  className="btn-secondary hidden min-h-8 shrink-0 items-center gap-1.5 border-[var(--brass)]/75 px-3 py-1 text-xs font-medium text-[var(--ink)] lg:inline-flex"
                >
                  <span
                    aria-hidden="true"
                    className={`size-1.5 rounded-full ${
                      liveBridge.paired
                        ? 'bg-[var(--crystal)]'
                        : liveBridge.roomId
                          ? 'bg-[var(--brass)]'
                          : 'bg-[var(--accent)]'
                    }`}
                  />
                  <span>{t('home:liveBridge.connectBtn')}</span>
                </button>
              ) : null}
              <div className="flex shrink-0 items-center gap-1.5 xl:hidden">
                <Link
                  to="/import"
                  data-testid="mobile-home-import-btn"
                  onPointerEnter={() => preloadRoute('/import')}
                  onFocus={() => preloadRoute('/import')}
                  onClick={(e) => pageTransition(e, '/import')}
                  className="btn-secondary inline-flex min-h-8 shrink-0 items-center px-2.5 py-1 text-xs touch-manipulation"
                >
                  {t('home:rail.importReplaysShort')}
                </Link>
                <button
                  type="button"
                  disabled={creating}
                  data-testid="mobile-home-guide-btn"
                  onClick={() => void openSampleMatch(true)}
                  className="btn-secondary min-h-8 shrink-0 px-2.5 py-1 text-xs touch-manipulation"
                >
                  {t('home:actions.guideShort')}
                </button>
                <button
                  type="button"
                  disabled={creating}
                  data-testid="mobile-home-new-match-btn"
                  onClick={() => void createMatch()}
                  className="btn-primary min-h-8 shrink-0 px-3 py-1 text-xs shadow-xs touch-manipulation"
                >
                  {creating ? t('home:actions.creating') : t('home:actions.newMatchShort')}
                </button>
              </div>
            </div>
          </div>
        </header>

        <DraftingRuleDivider />

        {/* Mobile/Tablet (< xl) collapsible quick script switcher above match cards */}
        <div className="grimoire-sheet px-3 py-2 xl:hidden">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 text-xs">
              <span
                aria-hidden="true"
                className="size-1.5 shrink-0 rotate-45 bg-[var(--accent)]"
              />
              <span className="shrink-0 text-[var(--ink-muted)]">
                {t('home:rail.launchScript')}
              </span>
              <span
                data-testid="mobile-home-script-label"
                className="truncate font-semibold text-[var(--ink)]"
              >
                {selectedScriptLabel}
              </span>
            </div>
            <button
              type="button"
              data-testid="mobile-home-script-toggle"
              aria-expanded={mobileScriptPickerOpen}
              onClick={() => setMobileScriptPickerOpen((v) => !v)}
              className="btn-ghost min-h-7 shrink-0 px-2 py-0.5 text-xs font-medium text-[var(--accent-soft)] touch-manipulation"
            >
              {mobileScriptPickerOpen
                ? `${t('home:actions.hideScriptPicker')} ▴`
                : `${t('home:actions.changeScript')} ▾`}
            </button>
          </div>

          <AnimatePresence initial={false}>
            {mobileScriptPickerOpen ? (
              <motion.div
                key="mobile-home-script-picker"
                data-testid="mobile-home-script-picker"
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
                className="mt-2 border-t border-[var(--line)]/75 pt-2.5"
              >
                <HomeScriptSelector
                  scopeId="home-script-source-mobile"
                  testIdPrefix="mobile-home"
                  selectedScript={effectiveSelectedScript}
                  onSelectScript={(next) => {
                    setSelectedScript(next)
                    setMobileScriptPickerOpen(false)
                  }}
                  customScripts={customScripts}
                  motionOn={motionOn}
                  pageTransition={pageTransition}
                />
                <label className="mt-2.5 flex cursor-pointer items-center justify-between gap-2 border-t border-[var(--line)]/65 pt-2 text-[11px] text-[var(--ink)]">
                  <span className="min-w-0 truncate">
                    {t('home:rail.autoImportFabledLabel')}
                  </span>
                  <input
                    type="checkbox"
                    data-testid="mobile-home-auto-import-fabled-checkbox"
                    checked={autoImportScriptFabled}
                    onChange={(e) =>
                      setAutoImportFabledOverride(e.target.checked)
                    }
                    className="size-3.5 shrink-0 accent-[var(--accent)]"
                  />
                </label>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>

        <MatchArchiveToolbar
          searchQuery={searchQuery}
          onSearchChange={handleSearchChange}
          statusFilter={statusFilter}
          onStatusFilterChange={handleStatusFilterChange}
          groupMode={groupMode}
          onGroupModeChange={handleGroupModeChange}
          counts={statusCounts}
          motionOn={motionOn}
        />

        {showGuestSyncBanner ? (
          <div
            data-testid="home-guest-sync-banner"
            className="grimoire-sheet flex flex-wrap items-center justify-between gap-2.5 border-l-[3px] border-l-[var(--accent)] px-3.5 py-2.5"
          >
            <p className="min-w-0 flex-1 text-xs leading-relaxed text-[var(--ink)]">
              {t('home:guestSyncBanner.text', { count: realLocalMatchCount })}
            </p>
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                data-testid="home-guest-sync-cta"
                onClick={gate.openUnlockModal}
                className="btn-primary min-h-8 px-3 py-1 text-xs"
              >
                {gate.canRegister
                  ? t('home:guestSyncBanner.registerBtn')
                  : t('home:guestSyncBanner.loginBtn')}
              </button>
              <button
                type="button"
                aria-label={t('common:actions.close')}
                onClick={() => {
                  setSyncBannerDismissed(true)
                  try {
                    window.sessionStorage.setItem('botc:guest-sync-nudge-dismissed:v1', '1')
                  } catch {
                    // ignore storage errors
                  }
                }}
                className="btn-ghost min-h-8 px-2 text-xs text-[var(--ink-muted)]"
              >
                ✕
              </button>
            </div>
          </div>
        ) : null}

        {publicToast ? (
          <p
            role="status"
            data-testid="home-public-toast"
            className="rounded-[2px] border border-[var(--crystal)]/35 bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--crystal)]"
          >
            {publicToast}
          </p>
        ) : null}

        {error ? (
          <p className="whitespace-pre-wrap rounded-[2px] border border-[var(--danger)]/40 bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--danger)]">
            {error}
          </p>
        ) : null}

        {loading ? (
          <GrimoireSkeleton variant="home" label={t('common:loading.generic')} />
        ) : filteredMatches.length === 0 ? (
          <MatchListEmptyState
            hasAnyMatches={matches.length > 0}
            creating={creating}
            importLocked={gate.locked}
            onCreateMatch={() => void createMatch()}
            onTrySampleMatch={() => void openSampleMatch(true)}
            onResetFilters={() => {
              handleSearchChange('')
              setStatusFilter('all')
            }}
          />
        ) : groupMode === 'flat' ? (
          <div className="flex flex-col gap-4">
            {featuredMatch ? (
              <FeaturedMatchCard
                key={featuredMatch.id}
                match={featuredMatch}
                customAwards={customAwards}
                motionOn={motionOn}
                pageTransition={pageTransition}
                onDelete={() => setPendingDeleteMatch(featuredMatch)}
                isPublic={Boolean(user) && visibilityMap.get(featuredMatch.id) === 'public'}
                canTogglePublic={canTogglePublic && !featuredMatch.isSample}
                togglingPublic={togglingPublicIds.has(featuredMatch.id)}
                onTogglePublic={() => void handleToggleMatchPublic(featuredMatch)}
              />
            ) : null}

            {visibleRemainingMatches.length > 0 ? (
              <ul className="grid grid-cols-1 gap-4 md:grid-cols-2">
                {visibleRemainingMatches.map((match, index) => (
                  <CompactMatchCard
                    key={match.id}
                    match={match}
                    customAwards={customAwards}
                    index={index}
                    motionOn={motionOn}
                    pageTransition={pageTransition}
                    onDelete={() => setPendingDeleteMatch(match)}
                    isPublic={Boolean(user) && visibilityMap.get(match.id) === 'public'}
                    canTogglePublic={canTogglePublic && !match.isSample}
                    togglingPublic={togglingPublicIds.has(match.id)}
                    onTogglePublic={() => void handleToggleMatchPublic(match)}
                  />
                ))}
              </ul>
            ) : null}

            {flatRemainingCount > 0 ? (
              <div className="flex justify-center pt-1">
                <button
                  type="button"
                  data-testid="home-flat-show-more"
                  onClick={() =>
                    setFlatVisibleLimit((n) => n + FLAT_PROGRESSIVE_PAGE_SIZE)
                  }
                  className="btn-secondary min-h-9 border-[var(--brass)]/55 px-5 py-1.5 text-xs font-medium text-[var(--ink)] tabular-nums touch-manipulation"
                >
                  {locale === 'en'
                    ? `Show more (+${flatRemainingCount})`
                    : `显示更多 (+${flatRemainingCount})`}
                </button>
              </div>
            ) : null}
          </div>
        ) : (
          <MatchArchiveDrawerList
            groups={archiveGroups}
            mode={groupMode}
            totalMatches={filteredMatches.length}
            expandedKeys={effectiveExpandedKeys}
            onToggleGroup={handleToggleDrawerGroup}
            onToggleAll={handleToggleAllDrawers}
            customAwards={customAwards}
            motionOn={motionOn}
            pageTransition={pageTransition}
            onDeleteMatch={(match) => setPendingDeleteMatch(match)}
            isMatchPublic={(match) =>
              Boolean(user) && visibilityMap.get(match.id) === 'public'
            }
            canToggleMatchPublic={(match) =>
              canTogglePublic && !match.isSample
            }
            isTogglingPublic={(match) => togglingPublicIds.has(match.id)}
            onToggleMatchPublic={(match) => void handleToggleMatchPublic(match)}
          />
        )}
      </section>

      <div className="flex min-w-0 flex-col gap-3">
        <div
          data-testid="home-new-match-fabled-toggle-card"
          className="grimoire-sheet hidden px-3.5 py-2.5 xl:block"
        >
          <label className="flex cursor-pointer items-start justify-between gap-2.5">
            <span className="min-w-0">
              <span className="block text-xs font-medium text-[var(--ink)]">
                {t('home:rail.autoImportFabledLabel')}
              </span>
              <span className="mt-0.5 block text-[11px] leading-snug text-[var(--ink-muted)]">
                {t('home:rail.autoImportFabledHint')}
              </span>
            </span>
            <input
              type="checkbox"
              data-testid="home-auto-import-fabled-checkbox"
              checked={autoImportScriptFabled}
              onChange={(e) => setAutoImportFabledOverride(e.target.checked)}
              className="mt-0.5 size-4 shrink-0 cursor-pointer accent-[var(--accent)]"
            />
          </label>
        </div>
        <StorytellerHomeRail
          settings={settings}
          creating={creating}
          selectedScript={effectiveSelectedScript}
          onSelectScript={setSelectedScript}
          customScripts={customScripts}
          summaryStats={summaryStats}
          motionOn={motionOn}
          feedbackAvailable={feedbackAvailable}
          statsLocked={gate.locked}
          canRegister={gate.canRegister}
          onOpenUnlock={gate.openUnlockModal}
          onCreateMatch={() => void createMatch()}
          onTrySampleMatch={() => void openSampleMatch(true)}
          onOpenFeedback={requestFeedbackModal}
          pageTransition={pageTransition}
        />
      </div>

      <GrimoireConfirmDialog
        open={pendingDeleteMatch !== null}
        dialogKey="delete-match-confirm"
        title={t('home:deleteConfirm.title')}
        description={
          pendingDeleteMatch
            ? t('home:deleteConfirm.description', {
                name:
                  pendingDeleteMatch.title ||
                  resolveMatchListScriptName(pendingDeleteMatch, locale),
              })
            : ''
        }
        confirmLabel={t('home:deleteConfirm.title')}
        cancelLabel={t('common:actions.cancel')}
        testId="delete-match-confirm-dialog"
        onCancel={() => setPendingDeleteMatch(null)}
        onConfirm={() => void confirmDeleteMatch()}
      />

      {canUseLiveBridge ? (
        <LiveBridgeConnectModal
          open={liveBridgeModalOpen}
          mode="auto_create"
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
          onCreateRoom={() => liveBridge.createRoom('auto_create', null)}
          onConnectDirect={() =>
            liveBridge.connectDirect({ mode: 'auto_create', matchId: null })
          }
          onRequestDirectSnapshot={() =>
            liveBridge.requestDirectSnapshot({ mode: 'auto_create' })
          }
          onDisconnect={liveBridge.disconnect}
          onPairSimulator={liveBridge.pairSimulator}
          onPushSimulatedEvents={liveBridge.pushSimulatedEvents}
          onClose={() => setLiveBridgeModalOpen(false)}
        />
      ) : null}
    </div>
  )
}
