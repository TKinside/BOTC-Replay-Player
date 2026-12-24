import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import { useAuth } from '../../../hooks/useAuth'
import { useLocale } from '../../../hooks/useLocale'
import { useMotionEnabled } from '../../../hooks/useMotionLevel'
import {
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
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
import { GlobalContributionBar } from './GlobalContributionBar'
import { GlobalContributorsSection } from './GlobalContributorsSection'
import { GlobalFilterRuler } from './GlobalFilterRuler'
import { GlobalKpiRuler } from './GlobalKpiRuler'
import { GlobalOverviewSection } from './GlobalOverviewSection'
import { GlobalRoleSection } from './GlobalRoleSection'
import { GlobalScriptSection } from './GlobalScriptSection'
import { GlobalStatsAuthGate } from './GlobalStatsAuthGate'

type GlobalTabId = 'overview' | 'scripts' | 'roles' | 'contributors'

const GLOBAL_TAB_ITEMS = [
  { id: 'overview', labelKey: 'stats:global.tabs.overview' },
  { id: 'scripts', labelKey: 'stats:global.tabs.scripts' },
  { id: 'roles', labelKey: 'stats:global.tabs.roles' },
  { id: 'contributors', labelKey: 'stats:global.tabs.contributors' },
] as const satisfies ReadonlyArray<{ id: GlobalTabId; labelKey: string }>

const DEFAULT_FILTERS: GlobalStatsFilterParams = {
  timeRange: 'all',
  playerBucket: 'all',
  scope: 'all',
  minMatches: 3,
  scriptKey: '',
  faction: 'all',
}

/** Container view for `/stats/global`: auth gate, contribution controls, filters, and tabs. */
export function GlobalStatsView() {
  const { loading: authLoading, authAvailable, user, setUser } = useAuth()
  const { t } = useLocale()
  const motionOn = useMotionEnabled()

  const [tab, setTab] = useState<GlobalTabId>('overview')
  const [filters, setFilters] = useState<GlobalStatsFilterParams>(DEFAULT_FILTERS)
  const [stats, setStats] = useState<GlobalStatsPayload | null>(null)
  const [contrib, setContrib] = useState<MyContributionStatusPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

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

  if (authLoading) {
    return <GrimoireSkeleton variant="stats" label={t('common:loading.generic')} />
  }
  if (!authAvailable || !user) {
    return <GlobalStatsAuthGate />
  }

  const refreshMinutes = Math.max(1, Math.round((stats?.cacheTtlSeconds ?? 180) / 60))

  return (
    <div className="flex flex-col gap-3.5 sm:gap-5" data-testid="global-stats-view">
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

      {loading && !stats ? (
        <GrimoireSkeleton variant="stats" label={t('common:loading.generic')} />
      ) : stats ? (
        <>
          <GlobalKpiRuler overview={stats.overview} />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <LayoutGroup id="global-stats-tabs">
              <div
                role="tablist"
                aria-label={t('stats:global.tabs.ariaLabel')}
                className="inline-flex flex-wrap rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5"
              >
                {GLOBAL_TAB_ITEMS.map((item) => {
                  const active = tab === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-testid={`global-stats-tab-${item.id}`}
                      onClick={() => setTab(item.id)}
                      className={`relative min-h-8 px-3 py-1 text-xs font-medium transition-colors ${
                        active
                          ? 'text-[var(--accent)]'
                          : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {active ? (
                        <motion.span
                          layoutId="global-stats-active-tab"
                          aria-hidden="true"
                          transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                          className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)]"
                        />
                      ) : null}
                      <span className="relative z-10">{t(item.labelKey)}</span>
                    </button>
                  )
                })}
              </div>
            </LayoutGroup>
            <span className="text-[11px] text-[var(--ink-muted)]">
              {t('stats:global.cacheHint', { minutes: refreshMinutes })}
            </span>
          </div>

          <div className="relative overflow-x-clip">
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.div
                key={tab}
                role="tabpanel"
                initial={motionOn ? { opacity: 0, y: 6 } : false}
                animate={{ opacity: 1, y: 0 }}
                exit={
                  motionOn
                    ? {
                        opacity: 0,
                        y: -4,
                        pointerEvents: 'none',
                        transition: motionExitTransition(motionOn, 0.13),
                      }
                    : { opacity: 0, pointerEvents: 'none' }
                }
                transition={motionTransition(motionOn, 0.18)}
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
                  />
                )}
                {tab === 'roles' && (
                  <GlobalRoleSection
                    roles={stats.roles}
                    faction={filters.faction}
                    onFactionChange={(faction) =>
                      setFilters((prev) => ({ ...prev, faction }))
                    }
                  />
                )}
                {tab === 'contributors' && (
                  <GlobalContributorsSection contributors={stats.contributors} />
                )}
              </motion.div>
            </AnimatePresence>
          </div>
        </>
      ) : null}
    </div>
  )
}
