import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { LayoutGroup, motion } from 'motion/react'
import { getMatchService } from '@/application'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { usePageTransition } from '../hooks/usePageTransition'
import type { Match, } from '@/domain'
import {
  computeMatchStats,
  type MatchStatsSummary,
  type StatsTimeRange,
} from '@/lib/matchStats'
import {
  MOTION_SPRINGS,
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
import { PlayerAliasModal } from '../components/stats/PlayerAliasModal'
import { PlayerStatsSection } from '../components/stats/PlayerStatsSection'
import { RoleStatsSection } from '../components/stats/RoleStatsSection'
import { ScriptStatsSection } from '../components/stats/ScriptStatsSection'
import {
  StatsKpiRuler,
  StatsOverviewSection,
} from '../components/stats/StatsOverviewSection'

type StatsViewTab = 'overview' | 'players' | 'scripts' | 'roles'

const STATS_TAB_ITEMS: ReadonlyArray<{ id: StatsViewTab; label: string }> = [
  { id: 'overview', label: '总览走势' },
  { id: 'players', label: '玩家生涯' },
  { id: 'scripts', label: '剧本分析' },
  { id: 'roles', label: '角色表现' },
]

function StatsFilterRuler({
  scriptName,
  timeRange,
  minGames,
  availableScripts,
  aliasCount,
  onScriptChange,
  onTimeRangeChange,
  onMinGamesChange,
  onResetFilters,
  onOpenAliases,
}: {
  scriptName: string
  timeRange: StatsTimeRange
  minGames: number
  availableScripts: readonly string[]
  aliasCount: number
  onScriptChange: (val: string) => void
  onTimeRangeChange: (val: StatsTimeRange) => void
  onMinGamesChange: (val: number) => void
  onResetFilters: () => void
  onOpenAliases: () => void
}) {
  const hasFilters = scriptName !== '' || timeRange !== 'all' || minGames > 1

  return (
    <div
      data-testid="stats-filter-bar"
      className="grimoire-sheet sticky top-2 z-20 flex flex-wrap items-center justify-between gap-3 px-4 py-3"
    >
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
          <span className="shrink-0">剧本</span>
          <select
            aria-label="筛选剧本"
            value={scriptName}
            onChange={(e) => onScriptChange(e.target.value)}
            className="min-h-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-1 text-xs font-medium text-[var(--ink)]"
          >
            <option value="">全部剧本 ({availableScripts.length})</option>
            {availableScripts.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </select>
        </label>

        <label className="flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
          <span className="shrink-0">时间</span>
          <select
            aria-label="筛选时间范围"
            value={timeRange}
            onChange={(e) => onTimeRangeChange(e.target.value as StatsTimeRange)}
            className="min-h-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-1 text-xs font-medium text-[var(--ink)]"
          >
            <option value="all">全部时间</option>
            <option value="30d">近 30 天</option>
            <option value="90d">近 90 天</option>
            <option value="year">今年内</option>
          </select>
        </label>

        <label className="flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
          <span className="shrink-0">榜单门槛</span>
          <select
            aria-label="筛选最低局数门槛"
            value={minGames}
            onChange={(e) => onMinGamesChange(Number(e.target.value))}
            className="min-h-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-1 text-xs font-medium text-[var(--ink)]"
          >
            <option value={1}>不限（≥ 1 局）</option>
            <option value={2}>至少 2 局</option>
            <option value={3}>至少 3 局</option>
            <option value={5}>至少 5 局</option>
          </select>
        </label>

        {hasFilters ? (
          <button
            type="button"
            data-testid="stats-reset-filters-btn"
            onClick={onResetFilters}
            className="btn-ghost min-h-8 border border-[var(--line)]/80 px-2.5 text-xs text-[var(--accent-soft)] hover:text-[var(--accent)]"
          >
            重置筛选
          </button>
        ) : null}
      </div>

      <button
        type="button"
        onClick={onOpenAliases}
        className="btn-secondary min-h-9 px-3 py-1.5 text-xs"
      >
        玩家别名合并
        {aliasCount > 0 && (
          <span className="ml-1.5 rounded-[2px] bg-[var(--accent)] px-1.5 py-0.5 text-[10px] text-[#fbf8f0] tabular-nums">
            {aliasCount}
          </span>
        )}
      </button>
    </div>
  )
}

function StatsSegmentedTabBar({
  activeTab,
  summary,
  motionOn,
  onSelectTab,
}: {
  activeTab: StatsViewTab
  summary: MatchStatsSummary
  motionOn: boolean
  onSelectTab: (tab: StatsViewTab) => void
}) {
  const counts: Record<StatsViewTab, number | null> = {
    overview: null,
    players: summary.players.length,
    scripts: summary.scripts.length,
    roles: summary.roles.length,
  }

  return (
    <LayoutGroup id="stats-view-tabs">
      <div
        role="tablist"
        aria-label="统计数据维度切换"
        className="inline-flex w-full flex-wrap items-center gap-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/85 p-1 sm:w-auto sm:flex-nowrap"
      >
        {STATS_TAB_ITEMS.map((item) => {
          const active = activeTab === item.id
          const count = counts[item.id]
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`stats-tab-${item.id}`}
              onClick={() => onSelectTab(item.id)}
              className={`relative flex-1 rounded-[2px] px-3.5 py-1.5 text-xs transition-colors sm:flex-initial touch-manipulation ${
                active
                  ? 'font-semibold text-[var(--ink)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {active ? (
                <motion.span
                  layoutId="stats-view-tab-pill"
                  data-testid="stats-tab-pill"
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)] shadow-xs"
                  transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                />
              ) : null}
              <span className="relative z-10 inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
                <span>{item.label}</span>
                {count !== null ? (
                  <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                    {count}
                  </span>
                ) : null}
              </span>
            </button>
          )
        })}
      </div>
    </LayoutGroup>
  )
}

/** Cross-match statistics center page (`/stats`), lazy-loaded from App router. */
export function StatsPage() {
  const pageTransition = usePageTransition()
  const motionOn = useMotionEnabled()
  const [matches, setMatches] = useState<Match[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [activeTab, setActiveTab] = useState<StatsViewTab>('overview')
  const [scriptName, setScriptName] = useState('')
  const [timeRange, setTimeRange] = useState<StatsTimeRange>('all')
  const [minGames, setMinGames] = useState(1)
  const [aliasMap, setAliasMap] = useState<Record<string, string>>(() =>
    loadPlayerAliases(),
  )
  const [aliasModalOpen, setAliasModalOpen] = useState(false)

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const list = await getMatchService().list()
        if (!cancelled) setMatches(list)
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : '加载对局数据失败')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  const summary = useMemo(
    () =>
      computeMatchStats(
        matches,
        {
          scriptName: scriptName || undefined,
          timeRange,
          minGames,
        },
        aliasMap,
      ),
    [matches, scriptName, timeRange, minGames, aliasMap],
  )
  const aliasCount = Object.keys(aliasMap).length

  function handleSaveAliases(next: Record<string, string>) {
    setAliasMap(next)
    savePlayerAliases(next)
  }

  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col justify-between gap-3 pt-1 sm:flex-row sm:items-end">
        <div className="min-w-0">
          <div className="flex items-baseline gap-3">
            <h2 className="heading-page">对局统计中心</h2>
            <span className="font-manuscript text-xs tracking-[0.08em] text-[var(--brass)]">
              跨局数据总览 · 认知覆盖追踪
            </span>
          </div>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            基于本地全部对局与完整时间线日志自动聚合，不改变既有复盘原数据。
          </p>
        </div>

        <Link
          to="/"
          onClick={(e) => pageTransition(e, '/')}
          className="btn-secondary min-h-9 shrink-0 px-3.5 py-1.5 text-xs"
        >
          ← 返回对局列表
        </Link>
      </header>

      <DraftingRuleDivider />

      {error && (
        <p className="rounded-[2px] border border-[var(--danger)]/40 bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--danger)]">
          {error}
        </p>
      )}

      {loading ? (
        <p className="py-12 text-center text-sm text-[var(--ink-muted)]">
          正在汇总对局数据…
        </p>
      ) : matches.length === 0 ? (
        <div className="grimoire-sheet relative overflow-hidden px-6 py-12 text-center">
          <TarotCornerBrackets ornate />
          <div className="relative z-10 flex flex-col items-center gap-3">
            <p className="font-manuscript text-base text-[var(--ink)]">
              暂无可统计的对局记录
            </p>
            <p className="max-w-md text-xs text-[var(--ink-muted)]">
              先回首页创建一局对局、添加玩家指派角色并记录日志后，这里会自动呈现善恶胜率走势、玩家雷达与角色表现。
            </p>
            <Link
              to="/"
              onClick={(e) => pageTransition(e, '/')}
              className="btn-primary mt-1 px-4 py-2 text-xs"
            >
              前往对局列表
            </Link>
          </div>
        </div>
      ) : (
        <>
          <StatsFilterRuler
            scriptName={scriptName}
            timeRange={timeRange}
            minGames={minGames}
            availableScripts={summary.availableScripts}
            aliasCount={aliasCount}
            onScriptChange={setScriptName}
            onTimeRangeChange={setTimeRange}
            onMinGamesChange={setMinGames}
            onResetFilters={() => {
              setScriptName('')
              setTimeRange('all')
              setMinGames(1)
            }}
            onOpenAliases={() => setAliasModalOpen(true)}
          />

          <StatsKpiRuler summary={summary} />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <StatsSegmentedTabBar
              activeTab={activeTab}
              summary={summary}
              motionOn={motionOn}
              onSelectTab={setActiveTab}
            />
          </div>

          <motion.div
            key={activeTab}
            role="tabpanel"
            aria-labelledby={`stats-tab-${activeTab}`}
            initial={motionOn ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={motionTransition(motionOn, 0.18)}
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
                onToggleScriptFilter={(target) =>
                  setScriptName((cur) => (cur === target ? '' : target))
                }
              />
            )}
            {activeTab === 'roles' && (
              <RoleStatsSection roles={summary.roles} minGames={minGames} />
            )}
          </motion.div>
        </>
      )}

      {aliasModalOpen && (
        <PlayerAliasModal
          aliasMap={aliasMap}
          observedNames={summary.allObservedPlayerNames}
          onSaveAliases={handleSaveAliases}
          onClose={() => setAliasModalOpen(false)}
        />
      )}
    </div>
  )
}

export default StatsPage
