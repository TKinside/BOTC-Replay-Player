import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { useAuth } from '../../../hooks/useAuth'
import { useLocale } from '../../../hooks/useLocale'
import { useMinimumLoadingDuration } from '../../../hooks/useMinimumLoadingDuration'
import { useMotionEnabled } from '../../../hooks/useMotionLevel'
import {
  motionExitTransition,
  motionTransition,
} from '../../../lib/motionPrefs'
import {
  batchUpdateGlobalStatsMatches,
  fetchGlobalStats,
  fetchMyGlobalStatsStatus,
  updateGlobalStatsPreference,
  updateMatchGlobalStatsOptIn,
  type GlobalStatsFilterParams,
  type GlobalStatsPayload,
  type MyContributionStatusPayload,
} from '../../../lib/globalStatsApi'
import { GrimoireSkeleton } from '../../GrimoireSkeleton'
import { StatsLedgerStage, StatsLedgerTabs } from '../StatsLedgerTabs'
import {
  StatsObservatoryHero,
  type ObservatoryTelemetryMetric,
} from '../StatsObservatoryHero'
import { GlobalContributionBar } from './GlobalContributionBar'
import { GlobalContributorsSection } from './GlobalContributorsSection'
import { GlobalFilterRuler } from './GlobalFilterRuler'
import { GlobalOverviewSection } from './GlobalOverviewSection'
import { GlobalRoleSection } from './GlobalRoleSection'
import { GlobalScriptSection } from './GlobalScriptSection'
import { GlobalStatsAuthGate } from './GlobalStatsAuthGate'

type GlobalTabId = 'overview' | 'scripts' | 'roles' | 'contributors'

const GLOBAL_TAB_ITEMS = [
  { id: 'overview', labelKey: 'stats:global.tabs.overview', indexCode: 'I' },
  { id: 'scripts', labelKey: 'stats:global.tabs.scripts', indexCode: 'II' },
  { id: 'roles', labelKey: 'stats:global.tabs.roles', indexCode: 'III' },
  { id: 'contributors', labelKey: 'stats:global.tabs.contributors', indexCode: 'IV' },
] as const satisfies ReadonlyArray<{
  id: GlobalTabId
  labelKey: string
  indexCode: string
}>

const DEFAULT_FILTERS: GlobalStatsFilterParams = {
  timeRange: 'all',
  playerBucket: 'all',
  scope: 'all',
  minMatches: 3,
  scriptKey: '',
  faction: 'all',
}

/** Container view for `/stats/global`: auth gate, contribution controls, filters, and observatory tabs. */
export function GlobalStatsView() {
  const { loading: authLoading, authAvailable, user, setUser } = useAuth()
  const { t } = useLocale()
  const motionOn = useMotionEnabled()

  const [tabState, setTabState] = useState<{
    id: GlobalTabId
    direction: 1 | -1
  }>({ id: 'overview', direction: 1 })
  const [filters, setFilters] = useState<GlobalStatsFilterParams>(DEFAULT_FILTERS)
  const [stats, setStats] = useState<GlobalStatsPayload | null>(null)
  const [contrib, setContrib] = useState<MyContributionStatusPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const tab = tabState.id
  const tabDirection = tabState.direction
  const canLoadGlobalStats = authAvailable && Boolean(user)
  const showInitialLoading = useMinimumLoadingDuration(
    authLoading || (canLoadGlobalStats && loading && !stats),
  )

  function handleSelectTab(nextTab: GlobalTabId) {
    setTabState((prev) => {
      if (prev.id === nextTab) return prev
      const prevIdx = GLOBAL_TAB_ITEMS.findIndex((item) => item.id === prev.id)
      const nextIdx = GLOBAL_TAB_ITEMS.findIndex((item) => item.id === nextTab)
      return {
        id: nextTab,
        direction: nextIdx >= prevIdx ? 1 : -1,
      }
    })
  }

  const loadStats = useCallback(
    async (signal?: AbortSignal) => {
      if (!user) return
      setLoading(true)
      setError(null)
      try {
        const res = await fetchGlobalStats(filters, signal)
        if (!signal?.aborted) setStats(res)
      } catch (err: unknown) {
        if (!signal?.aborted) {
          setError(err instanceof Error ? err.message : t('stats:global.loadFailed'))
        }
      } finally {
        if (!signal?.aborted) setLoading(false)
      }
    },
    [user, filters, t],
  )

  const loadContrib = useCallback(
    async (signal?: AbortSignal) => {
      if (!user) return
      try {
        const res = await fetchMyGlobalStatsStatus(signal)
        if (!signal?.aborted) setContrib(res)
      } catch {
        // Non-blocking; global stats may still load
      }
    },
    [user],
  )

  useEffect(() => {
    if (!user) return
    const controller = new AbortController()
    let active = true
    void fetchGlobalStats(filters, controller.signal)
      .then((res) => {
        if (active) {
          setStats(res)
          setError(null)
        }
      })
      .catch((err: unknown) => {
        if (active) {
          setError(err instanceof Error ? err.message : t('stats:global.loadFailed'))
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [user, filters, t])

  useEffect(() => {
    if (!user) return
    const controller = new AbortController()
    void fetchMyGlobalStatsStatus(controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setContrib(res)
      })
      .catch(() => {
        // Non-blocking
      })
    return () => controller.abort()
  }, [user])

  async function runContribMutation(action: () => Promise<MyContributionStatusPayload>) {
    setBusy(true)
    setError(null)
    try {
      const next = await action()
      setContrib(next)
      if (user && user.statsOptIn !== next.statsOptIn) {
        setUser({ ...user, statsOptIn: next.statsOptIn })
      }
      await loadStats()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('stats:global.loadFailed'))
    } finally {
      setBusy(false)
    }
  }

  async function handleToggleMatch(clientId: string, include: boolean) {
    setBusy(true)
    setError(null)
    try {
      await updateMatchGlobalStatsOptIn(clientId, include)
      await Promise.all([loadContrib(), loadStats()])
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('stats:global.loadFailed'))
    } finally {
      setBusy(false)
    }
  }

  const refreshMinutes = Math.max(1, Math.round((stats?.cacheTtlSeconds ?? 180) / 60))
  const viewKey = showInitialLoading
    ? 'loading'
    : !canLoadGlobalStats
      ? 'auth-gate'
      : 'ready'

  const heroMetrics: ObservatoryTelemetryMetric[] = stats
    ? [
        {
          id: 'eligible-matches',
          label: t('stats:global.kpi.eligibleMatches'),
          value: stats.overview.eligibleMatches,
          sublabel:
            stats.overview.eligibleMatches > 0
              ? t('stats:global.kpi.avgPlayers', {
                  count: stats.overview.avgPlayers.toFixed(1),
                })
              : '—',
          ratio:
            stats.overview.eligibleMatches > 0
              ? Math.min(
                  1,
                  (stats.overview.goodWins + stats.overview.evilWins) /
                    stats.overview.eligibleMatches,
                )
              : null,
          tone: 'crystal',
        },
        {
          id: 'storytellers',
          label: t('stats:global.kpi.storytellers'),
          value: stats.overview.storytellerCount,
          ratio:
            stats.overview.storytellerCount > 0
              ? Math.min(
                  1,
                  Math.max(
                    0.18,
                    stats.overview.storytellerCount /
                      Math.max(12, stats.overview.storytellerCount),
                  ),
                )
              : null,
          tone: 'brass',
        },
        {
          id: 'qualified-scripts',
          label: t('stats:global.kpi.qualifiedScripts'),
          value: stats.overview.qualifiedScriptsCount,
          ratio:
            stats.overview.qualifiedScriptsCount > 0
              ? Math.min(
                  1,
                  stats.overview.qualifiedScriptsCount /
                    Math.max(
                      stats.availableScripts.length,
                      stats.overview.qualifiedScriptsCount,
                      1,
                    ),
                )
              : null,
          tone: 'crystal',
        },
      ]
    : []

  return (
    <div className="relative">
      <AnimatePresence mode="popLayout" initial={false}>
        {viewKey === 'loading' ? (
          <motion.div
            key="global-stats-loading"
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
        ) : viewKey === 'auth-gate' ? (
          <motion.div
            key="global-stats-auth-gate"
            initial={motionOn ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={{
              opacity: 0,
              pointerEvents: 'none',
              transition: motionExitTransition(motionOn, 0.15),
            }}
            transition={motionTransition(motionOn, 0.24)}
          >
            <GlobalStatsAuthGate />
          </motion.div>
        ) : (
          <motion.div
            key="global-stats-ready"
            initial={motionOn ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={{
              opacity: 0,
              pointerEvents: 'none',
              transition: motionExitTransition(motionOn, 0.15),
            }}
            transition={motionTransition(motionOn, 0.24)}
            className="flex flex-col gap-3.5 sm:gap-5"
            data-testid="global-stats-view"
          >
            <GlobalContributionBar
              status={contrib}
              busy={busy}
              onToggleOptIn={(next) =>
                runContribMutation(() => updateGlobalStatsPreference(next))
              }
              onBatchInclude={(include) =>
                runContribMutation(() => batchUpdateGlobalStatsMatches(include))
              }
              onToggleMatch={handleToggleMatch}
            />

            <GlobalFilterRuler
              filters={filters}
              availableScripts={stats?.availableScripts ?? []}
              onChange={(patch) => setFilters((prev) => ({ ...prev, ...patch }))}
              onReset={() => setFilters(DEFAULT_FILTERS)}
            />

            {error ? (
              <div className="flex items-center justify-between gap-2 rounded-[2px] border border-[var(--danger)]/40 bg-[var(--bg-elevated)] px-3 py-2 text-xs text-[var(--danger)]">
                <span>{error}</span>
                <button
                  type="button"
                  onClick={() => void loadStats()}
                  className="btn-secondary min-h-7 px-2.5 py-0.5 text-[11px]"
                >
                  {t('stats:global.retry')}
                </button>
              </div>
            ) : null}

            {stats ? (
              <>
                <StatsObservatoryHero
                  theme="global"
                  eyebrow={t('stats:observatory.globalEyebrow', {
                    defaultValue: t('stats:scope.global'),
                  })}
                  ariaLabel={t('stats:kpi.ariaLabel')}
                  goodWins={stats.overview.goodWins}
                  evilWins={stats.overview.evilWins}
                  goodRate={
                    stats.overview.goodRate !== null
                      ? stats.overview.goodRate / 100
                      : null
                  }
                  evilRate={
                    stats.overview.evilRate !== null
                      ? stats.overview.evilRate / 100
                      : null
                  }
                  dialTitle={t('stats:global.kpi.goodEvilRate')}
                  dialBreakdown={t('stats:kpi.breakdown', {
                    good: stats.overview.goodWins,
                    evil: stats.overview.evilWins,
                  })}
                  goodLabel={t('stats:observatory.goodShort', {
                    defaultValue: t('stats:global.overview.goodLabel'),
                  })}
                  evilLabel={t('stats:observatory.evilShort', {
                    defaultValue: t('stats:global.overview.evilLabel'),
                  })}
                  metrics={heroMetrics}
                />

                <StatsLedgerTabs
                  theme="global"
                  groupId="global-stats-tabs"
                  ariaLabel={t('stats:global.tabs.ariaLabel')}
                  testIdPrefix="global-stats-tab"
                  activeTab={tab}
                  onSelectTab={handleSelectTab}
                  items={GLOBAL_TAB_ITEMS.map((item) => ({
                    id: item.id,
                    label: t(item.labelKey),
                    indexCode: item.indexCode,
                    count:
                      item.id === 'scripts'
                        ? stats.scripts.length
                        : item.id === 'roles'
                          ? stats.roles.length
                          : item.id === 'contributors'
                            ? stats.contributors.length
                            : null,
                  }))}
                  trailing={t('stats:global.cacheHint', { minutes: refreshMinutes })}
                />

                <StatsLedgerStage
                  activeKey={tab}
                  direction={tabDirection}
                  ariaLabelledBy={`global-stats-tab-${tab}`}
                >
                  {tab === 'overview' && (
                    <GlobalOverviewSection
                      buckets={stats.overview.playerBuckets}
                      trend={stats.overview.monthlyTrend}
                    />
                  )}
                  {tab === 'scripts' && (
                    <GlobalScriptSection
                      scripts={stats.scripts}
                      filters={{
                        timeRange: filters.timeRange,
                        playerBucket: filters.playerBucket,
                        minMatches: filters.minMatches,
                      }}
                      activeGlobalScriptKey={filters.scriptKey}
                      onToggleGlobalScriptFilter={(scriptKey) =>
                        setFilters((prev) => ({
                          ...prev,
                          scriptKey: prev.scriptKey === scriptKey ? '' : scriptKey,
                        }))
                      }
                    />
                  )}
                  {tab === 'roles' && <GlobalRoleSection roles={stats.roles} />}
                  {tab === 'contributors' && (
                    <GlobalContributorsSection contributors={stats.contributors} />
                  )}
                </StatsLedgerStage>
              </>
            ) : null}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
