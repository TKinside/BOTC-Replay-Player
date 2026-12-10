import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { getMatchService } from '@/application'
import { usePageTransition } from '../hooks/usePageTransition'
import type { Match } from '@/domain'
import {
  computeMatchStats,
  type StatsTimeRange,
} from '@/lib/matchStats'
import {
  loadPlayerAliases,
  savePlayerAliases,
} from '../lib/playerAliasStorage'
import {
  ClocktowerArcWatermark,
  StarDiamondDivider,
  TarotCornerBrackets,
} from '../components/GrimoireOrnaments'
import { PlayerAliasModal } from '../components/stats/PlayerAliasModal'
import { PlayerStatsSection } from '../components/stats/PlayerStatsSection'
import { RoleStatsSection } from '../components/stats/RoleStatsSection'
import { ScriptStatsSection } from '../components/stats/ScriptStatsSection'
import { StatsOverviewSection } from '../components/stats/StatsOverviewSection'

/** Cross-match statistics center page (`/stats`), lazy-loaded from App router. */
export function StatsPage() {
  const pageTransition = usePageTransition()
  const [matches, setMatches] = useState<Match[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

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
    <div className="flex flex-col gap-6">
      <section className="relative flex flex-col justify-between gap-4 overflow-hidden pt-1 sm:flex-row sm:items-end">
        <ClocktowerArcWatermark className="pointer-events-none absolute -top-3 right-6 hidden size-36 sm:block" />
        <div className="relative z-10 min-w-0">
          <p className="font-manuscript text-xs tracking-[0.08em] text-[var(--brass)]">
            跨局数据总览 · 含认知覆盖与时间线追踪
          </p>
          <h2 className="heading-page mt-1">对局统计中心</h2>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            基于本地全部对局与完整时间线日志自动聚合，不改变既有复盘原数据。
          </p>
        </div>

        <Link
          to="/"
          onClick={(e) => pageTransition(e, '/')}
          className="btn-secondary relative z-10 min-h-10 shrink-0 px-4 py-2 text-xs"
        >
          ← 返回对局列表
        </Link>
      </section>

      <StarDiamondDivider />

      {error && (
        <p className="rounded border border-[var(--danger)]/40 bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--danger)]">
          {error}
        </p>
      )}

      {loading ? (
        <p className="py-12 text-center text-sm text-[var(--ink-muted)]">
          正在汇总对局数据…
        </p>
      ) : matches.length === 0 ? (
        <div className="grimoire-card relative overflow-hidden px-6 py-12 text-center">
          <TarotCornerBrackets />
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
          <div
            data-testid="stats-filter-bar"
            className="grimoire-card sticky top-2 z-20 flex flex-wrap items-center justify-between gap-3 px-4 py-3"
          >
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
                <span className="shrink-0">剧本</span>
                <select
                  aria-label="筛选剧本"
                  value={scriptName}
                  onChange={(e) => setScriptName(e.target.value)}
                  className="min-h-9 rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-1 text-xs font-medium text-[var(--ink)]"
                >
                  <option value="">全部剧本 ({summary.availableScripts.length})</option>
                  {summary.availableScripts.map((name) => (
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
                  onChange={(e) =>
                    setTimeRange(e.target.value as StatsTimeRange)
                  }
                  className="min-h-9 rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-1 text-xs font-medium text-[var(--ink)]"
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
                  onChange={(e) => setMinGames(Number(e.target.value))}
                  className="min-h-9 rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-1 text-xs font-medium text-[var(--ink)]"
                >
                  <option value={1}>不限（≥ 1 局）</option>
                  <option value={2}>至少 2 局</option>
                  <option value={3}>至少 3 局</option>
                  <option value={5}>至少 5 局</option>
                </select>
              </label>
            </div>

            <button
              type="button"
              onClick={() => setAliasModalOpen(true)}
              className="btn-secondary min-h-9 px-3 py-1.5 text-xs"
            >
              玩家别名合并
              {aliasCount > 0 && (
                <span className="ml-1.5 rounded bg-[var(--accent)] px-1.5 py-0.5 text-[10px] text-[#fbf8f0] tabular-nums">
                  {aliasCount}
                </span>
              )}
            </button>
          </div>

          <StatsOverviewSection summary={summary} />

          <PlayerStatsSection players={summary.players} minGames={minGames} />

          <ScriptStatsSection
            scripts={summary.scripts}
            selectedScript={scriptName}
            onToggleScriptFilter={(target) =>
              setScriptName((cur) => (cur === target ? '' : target))
            }
          />

          <RoleStatsSection roles={summary.roles} minGames={minGames} />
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
