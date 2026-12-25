import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { getMatchService } from '@/application'
import { useLocale } from '../hooks/useLocale'
import { useCustomAwards } from '../hooks/useCustomAwards'
import { useCustomScripts } from '../hooks/useCustomScripts'
import { useMinimumLoadingDuration } from '../hooks/useMinimumLoadingDuration'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { usePageTransition } from '../hooks/usePageTransition'
import type { Match } from '@/domain'
import {
  computeMatchStats,
  type AvailableScriptVersionOption,
  type StatsTimeRange,
} from '@/lib/matchStats'
import {
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
  motionTransition,
} from '../lib/motionPrefs'
import {
  loadPlayerAliases,
  savePlayerAliases,
} from '../lib/playerAliasStorage'
import {
  DraftingRuleDivider,
  TarotCornerBrackets,
} from '../components/GrimoireOrnaments'
import { DraftingEmptyEmblem } from '../components/DraftingEmptyEmblem'
import { GrimoireSkeleton } from '../components/GrimoireSkeleton'
import { GrimoirePopover } from '../components/motion/GrimoirePopover'
import { PlayerAliasModal } from '../components/stats/PlayerAliasModal'
import { PlayerStatsSection } from '../components/stats/PlayerStatsSection'
import { RoleStatsSection } from '../components/stats/RoleStatsSection'
import { ScriptStatsSection } from '../components/stats/ScriptStatsSection'
import { StatsAwardsSection } from '../components/stats/StatsAwardsSection'
import {
  StatsLedgerStage,
  StatsLedgerTabs,
  type StatsLedgerTabItem,
} from '../components/stats/StatsLedgerTabs'
import {
  StatsObservatoryHero,
  type ObservatoryTelemetryMetric,
} from '../components/stats/StatsObservatoryHero'
import { StatsOverviewSection } from '../components/stats/StatsOverviewSection'
import { GlobalStatsView } from '../components/stats/global/GlobalStatsView'
import {
  CopperLockIcon,
  FeatureUnlockGate,
  useAccountFeatureGate,
} from '../components/auth/FeatureUnlockGate'

type StatsViewTab = 'overview' | 'players' | 'scripts' | 'roles' | 'awards'

const STATS_TAB_ITEMS: ReadonlyArray<{
  id: StatsViewTab
  indexCode: string
  labelKey:
    | 'tabs.overview'
    | 'tabs.players'
    | 'tabs.scripts'
    | 'tabs.roles'
    | 'tabs.awards'
}> = [
  { id: 'overview', indexCode: 'I', labelKey: 'tabs.overview' },
  { id: 'players', indexCode: 'II', labelKey: 'tabs.players' },
  { id: 'scripts', indexCode: 'III', labelKey: 'tabs.scripts' },
  { id: 'roles', indexCode: 'IV', labelKey: 'tabs.roles' },
  { id: 'awards', indexCode: 'V', labelKey: 'tabs.awards' },
]

interface StatsFilterOption<T extends string | number> {
  value: T
  label: string
}

function StatsFilterPopoverMenu<T extends string | number>({
  open,
  onOpenChange,
  triggerRef,
  ariaLabel,
  menuTestId,
  value,
  options,
  showSearch,
  query,
  onQueryChange,
  searchPlaceholder,
  searchEmptyText,
  onSelect,
}: {
  open: boolean
  onOpenChange: (next: boolean) => void
  triggerRef: React.RefObject<HTMLButtonElement | null>
  ariaLabel: string
  menuTestId: string
  value: T
  options: readonly StatsFilterOption<T>[]
  showSearch: boolean
  query: string
  onQueryChange: (next: string) => void
  searchPlaceholder?: string
  searchEmptyText?: string
  onSelect: (next: T) => void
}) {
  return (
    <GrimoirePopover
      open={open}
      onOpenChange={onOpenChange}
      triggerRef={triggerRef}
      align="left"
      widthClassName="w-56 max-w-[calc(100vw-24px)]"
      role="menu"
      ariaLabel={ariaLabel}
      testId={menuTestId}
    >
      <div className="flex flex-col gap-1">
        {showSearch ? (
          <input
            type="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={searchPlaceholder}
            aria-label={searchPlaceholder}
            className="min-h-8 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--brass)] focus:outline-none"
          />
        ) : null}
        <div className="flex max-h-60 flex-col gap-0.5 overflow-y-auto">
          {options.length === 0 ? (
            <p className="px-2 py-2 text-center text-[11px] text-[var(--ink-muted)]">
              {searchEmptyText}
            </p>
          ) : (
            options.map((opt) => {
              const active = opt.value === value
              const optSuffix = String(opt.value) || 'all'
              return (
                <button
                  key={optSuffix}
                  type="button"
                  role="menuitemradio"
                  aria-checked={active}
                  data-testid={`${menuTestId}-opt-${optSuffix}`}
                  onClick={() => onSelect(opt.value)}
                  className={`flex min-h-8 w-full items-center justify-between gap-2 rounded-[2px] border px-2 py-1 text-left text-xs transition-colors touch-manipulation ${
                    active
                      ? 'border-[var(--brass)]/55 bg-[var(--bg-panel)] font-medium text-[var(--ink)]'
                      : 'border-transparent text-[var(--ink-muted)] hover:bg-[var(--bg-deep)]/65 hover:text-[var(--ink)]'
                  }`}
                >
                  <span className="min-w-0 truncate">{opt.label}</span>
                  {active ? (
                    <span
                      aria-hidden="true"
                      className="size-1.5 shrink-0 rotate-45 bg-[var(--accent)]"
                    />
                  ) : null}
                </button>
              )
            })
          )}
        </div>
      </div>
    </GrimoirePopover>
  )
}

function StatsFilterSelectPopover<T extends string | number>({
  label,
  ariaLabel,
  value,
  options,
  isActiveFilter,
  triggerTestId,
  menuTestId,
  searchable = false,
  searchPlaceholder,
  searchEmptyText,
  onChange,
}: {
  label: string
  ariaLabel: string
  value: T
  options: readonly StatsFilterOption<T>[]
  isActiveFilter: boolean
  triggerTestId: string
  menuTestId: string
  searchable?: boolean
  searchPlaceholder?: string
  searchEmptyText?: string
  onChange: (next: T) => void
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const activeOption = options.find((opt) => opt.value === value) ?? options[0]
  const showSearch = searchable && options.length > 6
  const normalizedQuery = query.trim().toLowerCase()
  const filteredOptions =
    showSearch && normalizedQuery
      ? options.filter((opt) => opt.label.toLowerCase().includes(normalizedQuery))
      : options

  function handleOpenChange(nextOpen: boolean) {
    setOpen(nextOpen)
    if (!nextOpen) setQuery('')
  }

  return (
    <div className="flex min-w-0 items-center gap-1.5 text-xs text-[var(--ink-muted)]">
      <span className="shrink-0">{label}</span>
      <button
        ref={triggerRef}
        type="button"
        data-testid={triggerTestId}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => handleOpenChange(!open)}
        className={`inline-flex min-h-8 min-w-0 flex-1 items-center justify-between gap-1.5 rounded-[2px] border px-2 py-1 text-left text-xs font-medium text-[var(--ink)] transition-colors sm:min-h-9 sm:flex-initial sm:px-2.5 touch-manipulation ${
          isActiveFilter || open
            ? 'border-[var(--brass)]/80 bg-[var(--bg-elevated)]'
            : 'border-[var(--line)] bg-[var(--bg-deep)] hover:border-[var(--brass)]/70'
        }`}
      >
        <span className="min-w-0 truncate">{activeOption?.label ?? ''}</span>
        <svg
          width="12"
          height="12"
          viewBox="0 0 12 12"
          fill="none"
          aria-hidden="true"
          className={`shrink-0 text-[var(--ink-muted)] transition-transform duration-150 ${
            open ? 'rotate-180' : ''
          }`}
        >
          <path
            d="M3 4.5L6 7.5L9 4.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="square"
          />
        </svg>
      </button>

      <StatsFilterPopoverMenu
        open={open}
        onOpenChange={handleOpenChange}
        triggerRef={triggerRef}
        ariaLabel={ariaLabel}
        menuTestId={menuTestId}
        value={value}
        options={filteredOptions}
        showSearch={showSearch}
        query={query}
        onQueryChange={setQuery}
        searchPlaceholder={searchPlaceholder}
        searchEmptyText={searchEmptyText}
        onSelect={(next) => {
          onChange(next)
          handleOpenChange(false)
        }}
      />
    </div>
  )
}

function StatsFilterRuler({
  scriptName,
  scriptVersion,
  timeRange,
  minGames,
  availableScripts,
  availableScriptVersions,
  aliasCount,
  onScriptChange,
  onScriptVersionChange,
  onTimeRangeChange,
  onMinGamesChange,
  onResetFilters,
  onOpenAliases,
}: {
  scriptName: string
  scriptVersion: string
  timeRange: StatsTimeRange
  minGames: number
  availableScripts: readonly string[]
  availableScriptVersions: readonly AvailableScriptVersionOption[]
  aliasCount: number
  onScriptChange: (val: string) => void
  onScriptVersionChange: (val: string) => void
  onTimeRangeChange: (val: StatsTimeRange) => void
  onMinGamesChange: (val: number) => void
  onResetFilters: () => void
  onOpenAliases: () => void
}) {
  const { t } = useLocale()
  const hasFilters =
    scriptName !== '' ||
    scriptVersion !== '' ||
    timeRange !== 'all' ||
    minGames > 1
  const scriptOptions: StatsFilterOption<string>[] = [
    { value: '', label: t('stats:filters.allScripts', { count: availableScripts.length }) },
    ...availableScripts.map((name) => ({ value: name, label: name })),
  ]
  const showVersionFilter =
    scriptName !== '' && availableScriptVersions.length > 1
  const versionOptions: StatsFilterOption<string>[] = showVersionFilter
    ? [
        {
          value: '',
          label: t('stats:filters.allVersions', {
            count: availableScriptVersions.length,
          }),
        },
        ...availableScriptVersions.map((v) => ({
          value: v.key,
          label: `${v.label} (${v.games})`,
        })),
      ]
    : []
  const timeOptions: StatsFilterOption<StatsTimeRange>[] = [
    { value: 'all', label: t('stats:filters.timeAll') },
    { value: '30d', label: t('stats:filters.time30d') },
    { value: '90d', label: t('stats:filters.time90d') },
    { value: 'year', label: t('stats:filters.timeYear') },
  ]
  const minGamesOptions: StatsFilterOption<number>[] = [
    { value: 1, label: t('stats:filters.minAny') },
    { value: 2, label: t('stats:filters.minAtLeast', { count: 2 }) },
    { value: 3, label: t('stats:filters.minAtLeast', { count: 3 }) },
    { value: 5, label: t('stats:filters.minAtLeast', { count: 5 }) },
  ]

  return (
    <div
      data-testid="stats-filter-bar"
      className="grimoire-sheet flex flex-col gap-2 px-3 py-2.5 sm:sticky sm:top-2 sm:z-20 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3 sm:px-4 sm:py-3"
    >
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center sm:gap-3">
        <StatsFilterSelectPopover
          label={t('stats:filters.script')}
          ariaLabel={t('stats:filters.scriptAria')}
          value={scriptName}
          options={scriptOptions}
          isActiveFilter={scriptName !== ''}
          triggerTestId="stats-filter-script-trigger"
          menuTestId="stats-filter-script-menu"
          searchable
          searchPlaceholder={t('stats:filters.scriptSearchPlaceholder')}
          searchEmptyText={t('stats:filters.scriptSearchEmpty')}
          onChange={onScriptChange}
        />
        {showVersionFilter ? (
          <StatsFilterSelectPopover
            label={t('stats:filters.version')}
            ariaLabel={t('stats:filters.versionAria')}
            value={scriptVersion}
            options={versionOptions}
            isActiveFilter={scriptVersion !== ''}
            triggerTestId="stats-filter-version-trigger"
            menuTestId="stats-filter-version-menu"
            onChange={onScriptVersionChange}
          />
        ) : null}
        <StatsFilterSelectPopover
          label={t('stats:filters.time')}
          ariaLabel={t('stats:filters.timeAria')}
          value={timeRange}
          options={timeOptions}
          isActiveFilter={timeRange !== 'all'}
          triggerTestId="stats-filter-time-trigger"
          menuTestId="stats-filter-time-menu"
          onChange={onTimeRangeChange}
        />
        <StatsFilterSelectPopover
          label={t('stats:filters.minGames')}
          ariaLabel={t('stats:filters.minGamesAria')}
          value={minGames}
          options={minGamesOptions}
          isActiveFilter={minGames > 1}
          triggerTestId="stats-filter-mingames-trigger"
          menuTestId="stats-filter-mingames-menu"
          onChange={onMinGamesChange}
        />

        <button
          type="button"
          onClick={onOpenAliases}
          className="btn-secondary flex min-h-8 items-center justify-center px-2.5 py-1 text-xs sm:hidden"
        >
          <span className="truncate">{t('stats:filters.aliases')}</span>
          {aliasCount > 0 && (
            <span className="ml-1.5 shrink-0 rounded-[2px] bg-[var(--accent)] px-1.5 py-0.5 text-[10px] text-[#fbf8f0] tabular-nums">
              {aliasCount}
            </span>
          )}
        </button>

        {hasFilters ? (
          <button
            type="button"
            data-testid="stats-reset-filters-btn"
            onClick={onResetFilters}
            className="btn-ghost col-span-2 min-h-8 border border-[var(--line)]/80 px-2.5 text-xs text-[var(--accent-soft)] hover:text-[var(--accent)] sm:col-span-1"
          >
            {t('stats:filters.reset')}
          </button>
        ) : null}
      </div>

      <button
        type="button"
        onClick={onOpenAliases}
        className="btn-secondary hidden min-h-9 px-3 py-1.5 text-xs sm:inline-flex"
      >
        {t('stats:filters.aliases')}
        {aliasCount > 0 && (
          <span className="ml-1.5 rounded-[2px] bg-[var(--accent)] px-1.5 py-0.5 text-[10px] text-[#fbf8f0] tabular-nums">
            {aliasCount}
          </span>
        )}
      </button>
    </div>
  )
}

/** Cross-match statistics center page (`/stats` and `/stats/global`), lazy-loaded from App router. */
export function StatsPage() {
  const { locale, t } = useLocale()
  const location = useLocation()
  const isGlobal = location.pathname.replace(/\/+$/, '').endsWith('/global')
  const gate = useAccountFeatureGate()
  const pageTransition = usePageTransition()
  const motionOn = useMotionEnabled()
  const [matches, setMatches] = useState<Match[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const showSkeleton = useMinimumLoadingDuration(loading)

  const [activeTab, setActiveTab] = useState<StatsViewTab>('overview')
  const [tabDirection, setTabDirection] = useState<1 | -1>(1)
  const [scriptName, setScriptName] = useState('')
  const [scriptVersion, setScriptVersion] = useState('')
  const [timeRange, setTimeRange] = useState<StatsTimeRange>('all')
  const [minGames, setMinGames] = useState(1)
  const { scripts: customScripts } = useCustomScripts()
  const { awards: customAwards } = useCustomAwards()
  const [aliasMap, setAliasMap] = useState<Record<string, string>>(() =>
    loadPlayerAliases(),
  )
  const [aliasModalOpen, setAliasModalOpen] = useState(false)

  useEffect(() => {
    if (isGlobal) return
    let cancelled = false
    void (async () => {
      try {
        const list = await getMatchService().list()
        if (!cancelled) setMatches(list)
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : t('stats:loadFailed'))
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [isGlobal, t])

  const summary = useMemo(
    () =>
      computeMatchStats(
        matches,
        {
          scriptName: scriptName || undefined,
          scriptVersion: scriptName && scriptVersion ? scriptVersion : undefined,
          timeRange,
          minGames,
        },
        aliasMap,
        locale,
        customScripts,
        customAwards,
      ),
    [matches, scriptName, scriptVersion, timeRange, minGames, aliasMap, locale, customScripts, customAwards],
  )
  const aliasCount = Object.keys(aliasMap).length

  const ledgerTabItems = useMemo<ReadonlyArray<StatsLedgerTabItem<StatsViewTab>>>(() => {
    const counts: Record<StatsViewTab, number | null> = {
      overview: null,
      players: summary.players.length,
      scripts: summary.scripts.length,
      roles: summary.roles.length,
      awards: summary.awards.length > 0 ? summary.awards.length : null,
    }
    return STATS_TAB_ITEMS.map((item) => ({
      id: item.id,
      indexCode: item.indexCode,
      label: t(`stats:${item.labelKey}`),
      count: counts[item.id],
    }))
  }, [summary.players.length, summary.scripts.length, summary.roles.length, summary.awards.length, t])

  const heroMetrics = useMemo<ReadonlyArray<ObservatoryTelemetryMetric>>(() => {
    const playersUnit = t('stats:kpi.playersUnit') || undefined
    return [
      {
        id: 'total-matches',
        label: t('stats:kpi.totalMatches'),
        value: summary.totalMatches,
        sublabel: t('stats:kpi.finishedOngoing', {
          finished: summary.finishedMatches,
          ongoing: summary.ongoingMatches,
        }),
        ratio:
          summary.totalMatches > 0
            ? summary.finishedMatches / summary.totalMatches
            : null,
        tone: 'brass',
      },
      {
        id: 'avg-players',
        label: t('stats:kpi.avgPlayers'),
        value: summary.avgPlayers,
        decimals: 1,
        suffix: playersUnit,
        hasValue: summary.totalMatches > 0,
        sublabel: t('stats:kpi.avgDuration', {
          nights: summary.avgNights.toFixed(1),
          days: summary.avgDays.toFixed(1),
        }),
        ratio:
          summary.totalMatches > 0 ? Math.min(1, summary.avgPlayers / 15) : null,
        tone: 'crystal',
      },
      {
        id: 'players-and-scripts',
        label: t('stats:kpi.playersAndScripts'),
        value: summary.uniquePlayerCount,
        suffix: playersUnit,
        sublabel: t('stats:kpi.scriptCount', { count: summary.uniqueScriptCount }),
        ratio:
          summary.availableScripts.length > 0
            ? Math.min(1, summary.uniqueScriptCount / summary.availableScripts.length)
            : null,
        tone: 'brass',
      },
    ]
  }, [summary, t])

  const dialBreakdown = `${t('stats:kpi.breakdown', {
    good: summary.goodWins,
    evil: summary.evilWins,
  })}${
    summary.draws > 0 ? t('stats:kpi.drawsSuffix', { draws: summary.draws }) : ''
  }${
    summary.customWins > 0
      ? t('stats:kpi.customSuffix', { custom: summary.customWins })
      : ''
  }`

  function handleSelectTab(nextTab: StatsViewTab) {
    if (nextTab === activeTab) return
    const prevIdx = STATS_TAB_ITEMS.findIndex((item) => item.id === activeTab)
    const nextIdx = STATS_TAB_ITEMS.findIndex((item) => item.id === nextTab)
    setTabDirection(nextIdx >= prevIdx ? 1 : -1)
    setActiveTab(nextTab)
  }

  function handleSaveAliases(next: Record<string, string>) {
    setAliasMap(next)
    savePlayerAliases(next)
  }

  return (
    <div className="flex flex-col gap-3.5 sm:gap-5">
      <header className="flex flex-col justify-between gap-2 pt-0.5 sm:flex-row sm:items-end sm:gap-3 sm:pt-1">
        <div className="flex flex-wrap items-end gap-3 min-w-0">
          <h2 className="heading-page">{t('stats:title')}</h2>
          <LayoutGroup id="stats-scope-switcher">
            <div
              role="navigation"
              aria-label={t('stats:scope.ariaLabel')}
              data-testid="stats-scope-switcher"
              className="inline-flex rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5"
            >
              {(
                [
                  { id: 'mine', to: '/stats', label: t('stats:scope.mine'), active: !isGlobal },
                  { id: 'global', to: '/stats/global', label: t('stats:scope.global'), active: isGlobal },
                ] as const
              ).map((item) => (
                <Link
                  key={item.id}
                  to={item.to}
                  data-testid={`stats-scope-${item.id}`}
                  aria-current={item.active ? 'page' : undefined}
                  className={`relative min-h-8 inline-flex items-center px-3 py-1 text-xs font-medium transition-colors ${
                    item.active
                      ? 'text-[var(--accent)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {item.active ? (
                    <motion.span
                      layoutId="stats-scope-active-pill"
                      aria-hidden="true"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                      className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)]"
                    />
                  ) : null}
                  <span className="relative z-10 inline-flex items-center gap-1">
                    <span>{item.label}</span>
                    {gate.locked ? <CopperLockIcon className="size-3 opacity-65" /> : null}
                  </span>
                </Link>
              ))}
            </div>
          </LayoutGroup>
        </div>

        <Link
          to="/"
          onClick={(e) => pageTransition(e, '/')}
          className="btn-secondary hidden min-h-9 shrink-0 px-3.5 py-1.5 text-xs sm:inline-flex"
        >
          {t('common:nav.back')}
        </Link>
      </header>

      <DraftingRuleDivider />

      {isGlobal ? (
        <GlobalStatsView />
      ) : (
        <>
      {error && (
        <p className="rounded-[2px] border border-[var(--danger)]/40 bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--danger)]">
          {error}
        </p>
      )}

      <AnimatePresence mode="popLayout" initial={false}>
        {showSkeleton || gate.loading ? (
          <motion.div
            key="personal-stats-loading"
            initial={false}
            animate={{ opacity: 1 }}
            exit={{
              opacity: 0,
              pointerEvents: 'none',
              transition: motionExitTransition(motionOn, 0.15),
            }}
          >
            <GrimoireSkeleton variant="stats" label={t('common:loading.generic')} />
          </motion.div>
        ) : gate.locked ? (
          <motion.div
            key="personal-stats-locked"
            initial={motionOn ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={{
              opacity: 0,
              pointerEvents: 'none',
              transition: motionExitTransition(motionOn, 0.14),
            }}
            transition={motionTransition(motionOn, 0.22)}
          >
            <FeatureUnlockGate
              testId="personal-stats-auth-gate"
              loginBtnTestId="personal-stats-login-btn"
              title={t('stats:gate.title')}
              description={t('stats:gate.desc')}
              localSummaryNote={
                summary.totalMatches > 0
                  ? t('stats:gate.localSummary', {
                      matches: summary.totalMatches,
                      players: summary.uniquePlayerCount,
                      scripts: summary.uniqueScriptCount,
                    })
                  : undefined
              }
              highlights={[
                t('stats:gate.highlights.overview'),
                t('stats:gate.highlights.players'),
                t('stats:gate.highlights.scripts'),
                t('stats:gate.highlights.sync'),
              ]}
              emblemVariant="lens"
              preview={
                summary.totalMatches > 0 ? (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none select-none overflow-hidden rounded-[2px] border border-[var(--line)] opacity-75 blur-[3px]"
                  >
                    <StatsObservatoryHero
                      theme="personal"
                      eyebrow={t('stats:observatory.personalEyebrow')}
                      ariaLabel=""
                      goodWins={summary.goodWins}
                      evilWins={summary.evilWins}
                      otherCount={summary.draws + summary.customWins}
                      goodRate={summary.goodWinRate}
                      evilRate={summary.evilWinRate}
                      dialTitle={t('stats:kpi.goodEvilWinRate')}
                      dialBreakdown={dialBreakdown}
                      goodLabel={t('stats:observatory.goodShort')}
                      evilLabel={t('stats:observatory.evilShort')}
                      metrics={heroMetrics}
                    />
                  </div>
                ) : undefined
              }
            />
          </motion.div>
        ) : matches.length === 0 ? (
          <motion.div
            key="personal-stats-empty"
            initial={motionOn ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={{
              opacity: 0,
              pointerEvents: 'none',
              transition: motionExitTransition(motionOn, 0.14),
            }}
            transition={motionTransition(motionOn, 0.22)}
            className="grimoire-sheet relative overflow-hidden px-6 py-12 text-center"
          >
            <TarotCornerBrackets ornate />
            <div className="relative z-10 flex flex-col items-center gap-3">
              <DraftingEmptyEmblem variant="folio" className="size-11 opacity-80" />
              <p className="font-manuscript text-base text-[var(--ink)]">
                {t('stats:empty')}
              </p>
              <Link
                to="/"
                onClick={(e) => pageTransition(e, '/')}
                className="btn-primary mt-1 px-4 py-2 text-xs"
              >
                {t('stats:backToList')}
              </Link>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="personal-stats-ready"
            initial={motionOn ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={{
              opacity: 0,
              pointerEvents: 'none',
              transition: motionExitTransition(motionOn, 0.14),
            }}
            transition={motionTransition(motionOn, 0.22)}
            className="flex flex-col gap-3.5 sm:gap-5"
          >
            <StatsFilterRuler
              scriptName={scriptName}
              scriptVersion={scriptVersion}
              timeRange={timeRange}
              minGames={minGames}
              availableScripts={summary.availableScripts}
              availableScriptVersions={summary.availableScriptVersions}
              aliasCount={aliasCount}
              onScriptChange={(nextScript) => {
                setScriptName(nextScript)
                setScriptVersion('')
              }}
              onScriptVersionChange={setScriptVersion}
              onTimeRangeChange={setTimeRange}
              onMinGamesChange={setMinGames}
              onResetFilters={() => {
                setScriptName('')
                setScriptVersion('')
                setTimeRange('all')
                setMinGames(1)
              }}
              onOpenAliases={() => setAliasModalOpen(true)}
            />

            <StatsObservatoryHero
              theme="personal"
              eyebrow={t('stats:observatory.personalEyebrow')}
              ariaLabel={t('stats:kpi.ariaLabel')}
              goodWins={summary.goodWins}
              evilWins={summary.evilWins}
              otherCount={summary.draws + summary.customWins}
              goodRate={summary.goodWinRate}
              evilRate={summary.evilWinRate}
              dialTitle={t('stats:kpi.goodEvilWinRate')}
              dialBreakdown={dialBreakdown}
              goodLabel={t('stats:observatory.goodShort')}
              evilLabel={t('stats:observatory.evilShort')}
              metrics={heroMetrics}
            />

            <StatsLedgerTabs
              groupId="stats-view-tabs"
              ariaLabel={t('stats:tabs.ariaLabel')}
              items={ledgerTabItems}
              activeTab={activeTab}
              onSelectTab={handleSelectTab}
              theme="personal"
              testIdPrefix="stats-tab"
              pillTestId="stats-tab-pill"
            />

            <StatsLedgerStage
              activeKey={activeTab}
              direction={tabDirection}
              ariaLabelledBy={`stats-tab-${activeTab}`}
            >
              {activeTab === 'overview' && (
                <StatsOverviewSection summary={summary} hideKpi />
              )}
              {activeTab === 'players' && (
                <PlayerStatsSection players={summary.players} minGames={minGames} />
              )}
              {activeTab === 'scripts' && (
                <ScriptStatsSection
                  scripts={summary.scripts}
                  selectedScript={scriptName}
                  selectedVersion={scriptVersion}
                  onToggleScriptFilter={(target) => {
                    setScriptName((cur) => (cur === target ? '' : target))
                    setScriptVersion('')
                  }}
                  onSelectScriptVersion={(targetScript, targetVersionKey) => {
                    if (scriptName === targetScript && scriptVersion === targetVersionKey) {
                      setScriptVersion('')
                      return
                    }
                    setScriptName(targetScript)
                    setScriptVersion(targetVersionKey)
                  }}
                />
              )}
              {activeTab === 'roles' && (
                <RoleStatsSection roles={summary.roles} minGames={minGames} />
              )}
              {activeTab === 'awards' && (
                <StatsAwardsSection
                  awards={summary.awards}
                  playerAwards={summary.playerAwards}
                  totalAwardGrants={summary.totalAwardGrants}
                />
              )}
            </StatsLedgerStage>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {aliasModalOpen ? (
          <PlayerAliasModal
            key="player-alias-shell"
            aliasMap={aliasMap}
            observedNames={summary.allObservedPlayerNames}
            onSaveAliases={handleSaveAliases}
            onClose={() => setAliasModalOpen(false)}
          />
        ) : null}
      </AnimatePresence>
        </>
      )}
    </div>
  )
}

export default StatsPage
