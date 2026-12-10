import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { motion } from 'motion/react'
import type { Match } from '@/domain'
import { getMatchService } from '@/application'
import { computeMatchStats } from '@/lib/matchStats'
import {
  describePlayerNameFormat,
  generateNumberedPlayerNames,
} from '@/lib/quickAddPlayers'
import { useAppSettings } from '../hooks/useAppSettings'
import {
  getPlayerNameFormatConfig,
  hasCustomNewMatchDefaults,
} from '../lib/appSettings'
import { loadPlayerAliases } from '../lib/playerAliasStorage'
import {
  ClocktowerArcWatermark,
  StarDiamondDivider,
  TarotCornerBrackets,
} from '../components/GrimoireOrnaments'
import { RoleIcon } from '../components/RoleIcon'
import { resolveMatchStatusBadge } from '../lib/matchStatusBadge'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { usePageTransition } from '../hooks/usePageTransition'
import {
  MOTION_DURATION,
  motionTransition,
  staggerDelay,
} from '../lib/motionPrefs'

export function MatchListPage() {
  const navigate = useNavigate()
  const pageTransition = usePageTransition()
  const { settings } = useAppSettings()
  const [matches, setMatches] = useState<Match[]>([])
  const [loading, setLoading] = useState(true)
  const [creating, setCreating] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const reload = useCallback(async () => {
    setLoading(true)
    try {
      setMatches(await getMatchService().list())
    } catch (e) {
      setError(e instanceof Error ? e.message : '加载失败')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const list = await getMatchService().list()
        if (!cancelled) setMatches(list)
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : '加载失败')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  async function createMatch() {
    setCreating(true)
    setError(null)
    try {
      const nameFormat = getPlayerNameFormatConfig(settings)
      const initialSeatNames =
        settings.defaultSeatCount > 0
          ? generateNumberedPlayerNames([], settings.defaultSeatCount, nameFormat)
          : undefined
      const match = await getMatchService().createTroubleBrewing(undefined, {
        initialSeatNames,
        initialPhaseMode: settings.initialPhaseMode,
      })
      navigate(`/matches/${match.id}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : '创建失败')
      setCreating(false)
    }
  }

  async function removeMatch(id: string) {
    if (!confirm('删除该对局？此操作不可撤销。')) return
    await getMatchService().delete(id)
    await reload()
  }

  const summaryStats = useMemo(
    () =>
      computeMatchStats(
        matches,
        { timeRange: 'all', minGames: 1 },
        loadPlayerAliases(),
      ),
    [matches],
  )
  const goodPct =
    summaryStats.goodWinRate !== null
      ? Math.round(summaryStats.goodWinRate * 100)
      : null
  const evilPct =
    summaryStats.evilWinRate !== null ? 100 - (goodPct ?? 0) : null
  const customDefaultsActive = hasCustomNewMatchDefaults(settings)
  const customDefaultsSummary = useMemo(() => {
    if (!customDefaultsActive) return ''
    const parts: string[] = []
    if (settings.defaultSeatCount > 0) {
      parts.push(`${settings.defaultSeatCount}人`)
    }
    const nameFormat = getPlayerNameFormatConfig(settings)
    if (settings.defaultPlayerNameTemplate !== 'x-hao-player') {
      parts.push(describePlayerNameFormat(nameFormat))
    }
    if (settings.initialPhaseMode === 'setup-and-night1') {
      parts.push('准备+第1夜')
    } else if (settings.initialPhaseMode === 'night1-only') {
      parts.push('直接第1夜')
    }
    return parts.join(' · ')
  }, [customDefaultsActive, settings])

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4">
        <div className="relative flex flex-col justify-between gap-4 overflow-hidden pt-1 sm:flex-row sm:items-end">
          <ClocktowerArcWatermark className="pointer-events-none absolute -top-3 right-6 hidden size-36 sm:block" />
          <div className="relative z-10 min-w-0">
            <p className="font-manuscript text-xs tracking-[0.08em] text-[var(--brass)]">
              共 {matches.length} 份记录
            </p>
            <h2 className="heading-page mt-1">
              对局列表
            </h2>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              保存在浏览器 IndexedDB，刷新不丢。进入对局后可在「圆桌」左上角导入剧本 JSON。
            </p>
          </div>

          <div className="relative z-10 flex w-full shrink-0 flex-col items-stretch gap-1.5 sm:w-auto sm:items-end">
            <button
              type="button"
              disabled={creating}
              onClick={() => void createMatch()}
              className="btn-primary min-h-11 w-full px-5 py-2.5 text-sm shadow-xs sm:w-auto"
            >
              {creating ? '创建中…' : '+ 新建对局'}
            </button>
            {customDefaultsActive && customDefaultsSummary ? (
              <p
                data-testid="new-match-defaults-summary"
                className="flex flex-wrap items-center justify-end gap-1.5 text-[11px] text-[var(--ink-muted)]"
              >
                <span>建局默认：{customDefaultsSummary}</span>
                <Link
                  to="/settings#seating-defaults"
                  onClick={(e) => pageTransition(e, '/settings#seating-defaults')}
                  className="font-medium text-[var(--accent)] underline-offset-2 hover:underline"
                >
                  调整
                </Link>
              </p>
            ) : null}
          </div>
        </div>

        <StarDiamondDivider />

        {error && (
          <p className="whitespace-pre-wrap rounded border border-[var(--danger)]/40 bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--danger)]">
            {error}
          </p>
        )}

        {loading ? (
          <p className="py-8 text-center text-sm text-[var(--ink-muted)]">
            正在加载对局…
          </p>
        ) : matches.length === 0 ? (
          <div className="grimoire-card relative overflow-hidden px-6 py-12 text-center">
            <TarotCornerBrackets />
            <p className="font-manuscript relative z-10 text-base text-[var(--ink)]">
              暂无对局记录
            </p>
            <p className="relative z-10 mt-1 text-sm text-[var(--ink-muted)]">
              点击右上方「+ 新建对局」创建第一局记录，进入后可在圆桌左上角导入剧本 JSON。
            </p>
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {matches.map((match, index) => (
              <MatchCard
                key={match.id}
                match={match}
                index={index}
                onDelete={() => void removeMatch(match.id)}
              />
            ))}
          </ul>
        )}
      </section>

      <StarDiamondDivider />

      <section
        aria-label="对局统计摘要"
        className="grimoire-card relative overflow-hidden px-5 py-4"
      >
        <TarotCornerBrackets />
        <ClocktowerArcWatermark
          compact
          className="absolute -right-4 -bottom-5 size-28"
        />
        <div className="relative z-10 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full border border-[var(--line-ornament)] bg-[var(--bg-deep)] text-[var(--brass)]">
              <svg
                aria-hidden="true"
                className="size-4"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  cx="12"
                  cy="12"
                  r="8.5"
                  stroke="currentColor"
                  strokeWidth="1.4"
                />
                <circle
                  cx="12"
                  cy="12"
                  r="2"
                  fill="currentColor"
                />
                <path
                  d="M12 3.5v3M12 17.5v3M3.5 12h3M17.5 12h3"
                  stroke="currentColor"
                  strokeWidth="1.2"
                />
              </svg>
            </span>
            <div className="min-w-0">
              <h2 className="heading-section">
                对局统计
              </h2>
              {summaryStats.totalMatches === 0 ? (
                <p className="text-xs text-[var(--ink-muted)]">
                  创建并记录对局后，可在此查看善恶胜率、玩家生涯与角色出场统计。
                </p>
              ) : (
                <p className="text-xs text-[var(--ink-muted)] tabular-nums">
                  {summaryStats.totalMatches} 局（已完结 {summaryStats.finishedMatches}） ·{' '}
                  {summaryStats.uniquePlayerCount} 位玩家 ·{' '}
                  {summaryStats.uniqueScriptCount} 个剧本
                </p>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            {goodPct !== null && evilPct !== null && (
              <div className="flex min-w-44 flex-col gap-1">
                <div className="flex items-center justify-between gap-3 text-[11px] font-medium tabular-nums">
                  <span className="text-[var(--good)]">
                    善 {summaryStats.goodWins} ({goodPct}%)
                  </span>
                  <span className="text-[var(--evil)]">
                    恶 {summaryStats.evilWins} ({evilPct}%)
                  </span>
                </div>
                <div className="flex h-2 w-full overflow-hidden rounded-full border border-[var(--line)] bg-[var(--bg-deep)]">
                  <div
                    style={{ width: `${goodPct}%` }}
                    className="h-full bg-[var(--good)] transition-all"
                  />
                  <div
                    style={{ width: `${evilPct}%` }}
                    className="h-full bg-[var(--evil)] transition-all"
                  />
                </div>
              </div>
            )}
            <Link
              to="/stats"
              className="btn-secondary min-h-10 shrink-0 px-3.5 py-2 text-xs"
            >
              查看完整统计 →
            </Link>
          </div>
        </div>
      </section>
    </div>
  )
}

function MatchCard({
  match,
  index,
  onDelete,
}: {
  match: Match
  index: number
  onDelete: () => void
}) {
  const motionOn = useMotionEnabled()
  const pageTransition = usePageTransition()
  const roles = match.players
    .map((p) => match.script.roles.find((r) => r.id === p.roleId))
    .filter(Boolean)
    .slice(0, 8)
  const status = resolveMatchStatusBadge(match)

  return (
    <motion.li
      initial={motionOn ? { opacity: 0, y: 10 } : false}
      animate={{ opacity: 1, y: 0 }}
      transition={motionTransition(motionOn, MOTION_DURATION.page, staggerDelay(index))}
      className="grimoire-card group relative overflow-hidden p-5 transition-[border-color,box-shadow] duration-200 hover:border-[var(--brass)]/65 hover:shadow-md"
    >
      <TarotCornerBrackets />
      <ClocktowerArcWatermark
        compact
        className="absolute -right-5 -bottom-6 size-28"
      />

      <div className="relative z-10 flex h-full flex-col justify-between gap-3">
        <Link
          to={`/matches/${match.id}`}
          onClick={(e) => pageTransition(e, `/matches/${match.id}`)}
          className="flex flex-1 flex-col gap-2.5 touch-manipulation"
        >
          <div className="flex items-start justify-between gap-2">
            <h3 className="heading-section min-w-0 flex-1 truncate transition-colors group-hover:text-[var(--accent)]">
              {match.title || match.script.name}
            </h3>
            <span
              className={`shrink-0 rounded border px-2 py-0.5 text-[11px] font-medium ${status.className}`}
            >
              {status.label}
            </span>
          </div>

          <p className="text-xs text-[var(--ink-muted)] tabular-nums">
            {match.script.name} · {match.players.length} 人 ·{' '}
            {match.events.length} 条记录 ·{' '}
            {new Date(match.updatedAt).toLocaleString()}
          </p>

          <div className="flex min-h-7 flex-wrap items-center gap-1.5 pt-0.5">
            {roles.map((role) =>
              role ? (
                <RoleIcon
                  key={`${match.id}-${role.id}-${role.name}`}
                  role={role}
                  size={26}
                />
              ) : null,
            )}
            {roles.length === 0 && (
              <span className="rounded border border-[var(--line)] bg-[var(--bg-deep)]/65 px-2 py-0.5 text-xs text-[var(--ink-muted)]">
                尚未指派角色
              </span>
            )}
          </div>
        </Link>

        <div className="flex items-center justify-between border-t border-[var(--line)]/70 pt-2.5 text-xs">
          <Link
            to={`/matches/${match.id}`}
            onClick={(e) => pageTransition(e, `/matches/${match.id}`)}
            className="text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)] touch-manipulation"
          >
            点击进入复盘 →
          </Link>
          <button
            type="button"
            onClick={onDelete}
            className="btn-ghost-danger min-h-8 px-2 text-xs"
          >
            删除
          </button>
        </div>
      </div>
    </motion.li>
  )
}
