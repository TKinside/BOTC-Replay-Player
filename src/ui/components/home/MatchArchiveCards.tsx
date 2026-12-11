import { Link } from 'react-router-dom'
import { motion } from 'motion/react'
import type { Match, Player, RoleDef } from '@/domain'
import { RoleIcon } from '../RoleIcon'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { resolveMatchStatusBadge } from '../../lib/matchStatusBadge'
import {
  extractLatestLogPreview,
  resolveCurrentPhaseLabel,
} from '../../lib/matchListUtils'
import {
  MOTION_DURATION,
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
  motionTransition,
  staggerDelay,
} from '../../lib/motionPrefs'

type PageTransitionHandler = (
  e: React.MouseEvent<HTMLAnchorElement>,
  to: string,
) => void

interface SeatRoleEntry {
  playerId: string
  role: RoleDef
}

function collectSeatRoles(match: Match, limit: number): {
  items: SeatRoleEntry[]
  overflowCount: number
} {
  const roleById = new Map(match.script.roles.map((r) => [r.id, r]))
  const matched: SeatRoleEntry[] = []
  for (const player of match.players as readonly Player[]) {
    if (!player.roleId) continue
    const role = roleById.get(player.roleId)
    if (role) matched.push({ playerId: player.id, role })
  }
  return {
    items: matched.slice(0, limit),
    overflowCount: Math.max(0, matched.length - limit),
  }
}

function MatchRoleRow({
  match,
  maxIcons,
  iconSize,
}: {
  match: Match
  maxIcons: number
  iconSize: number
}) {
  const { items, overflowCount } = collectSeatRoles(match, maxIcons)
  if (items.length === 0) {
    return (
      <span className="inline-flex items-center rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/65 px-2 py-0.5 text-[11px] text-[var(--ink-muted)]">
        尚未指派角色
      </span>
    )
  }

  return (
    <motion.div
      layout="position"
      className="flex flex-wrap items-center gap-1.5"
    >
      {items.map(({ playerId, role }) => (
        <RoleIcon key={playerId} role={role} size={iconSize} />
      ))}
      {overflowCount > 0 ? (
        <span className="inline-flex h-6 items-center rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 text-[11px] text-[var(--ink-muted)] tabular-nums">
          +{overflowCount}
        </span>
      ) : null}
    </motion.div>
  )
}

function MatchQuickActions({
  matchId,
  pageTransition,
  onDelete,
  featured = false,
}: {
  matchId: string
  pageTransition: PageTransitionHandler
  onDelete: () => void
  featured?: boolean
}) {
  const basePath = `/matches/${matchId}`
  const logPath = `${basePath}?tab=log`
  const exportPath = `${basePath}?tab=export`

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)]/80 pt-3">
      <div className="flex flex-wrap items-center gap-1.5">
        <Link
          to={basePath}
          onClick={(e) => pageTransition(e, basePath)}
          className="btn-secondary min-h-8 px-2.5 text-xs touch-manipulation"
        >
          圆桌
        </Link>
        <Link
          to={logPath}
          onClick={(e) => pageTransition(e, logPath)}
          className={
            featured
              ? 'inline-flex min-h-8 items-center justify-center rounded-[4px] border border-[var(--crystal)]/40 bg-[var(--crystal)]/8 px-2.5 text-xs font-medium text-[var(--crystal)] transition-colors hover:border-[var(--crystal)] hover:bg-[var(--crystal)]/14 touch-manipulation'
              : 'btn-secondary min-h-8 px-2.5 text-xs text-[var(--crystal)] touch-manipulation'
          }
        >
          编写日志
        </Link>
        <Link
          to={exportPath}
          onClick={(e) => pageTransition(e, exportPath)}
          className="btn-ghost min-h-8 border border-[var(--line)]/75 px-2.5 text-xs touch-manipulation"
        >
          长图导出
        </Link>
      </div>
      <button
        type="button"
        onClick={onDelete}
        className="btn-ghost-danger min-h-8 px-2.5 text-xs"
      >
        删除
      </button>
    </div>
  )
}

function FeaturedLogSnippet({ latestLog }: { latestLog: string | null }) {
  return (
    <div className="rounded-[2px] border border-[var(--line)]/85 bg-[var(--bg-panel)]/75 px-3 py-2.5">
      <p className="text-[11px] font-medium tracking-[0.06em] text-[var(--brass)]">
        最新记录摘要
      </p>
      <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-[var(--ink)]">
        {latestLog ??
          '暂无日志条目，点击下方「编写日志」或进入「圆桌」配置座位后开始记录。'}
      </p>
    </div>
  )
}

export function FeaturedMatchCard({
  match,
  motionOn,
  pageTransition,
  onDelete,
}: {
  match: Match
  motionOn: boolean
  pageTransition: PageTransitionHandler
  onDelete: () => void
}) {
  const status = resolveMatchStatusBadge(match)
  const phaseLabel = resolveCurrentPhaseLabel(match)
  const latestLog = extractLatestLogPreview(match, 108)
  const updatedText = new Date(match.updatedAt).toLocaleString()

  return (
    <motion.article
      layout="position"
      data-testid="home-featured-match"
      initial={motionOn ? { opacity: 0, y: 8 } : false}
      animate={{ opacity: 1, y: 0 }}
      exit={
        motionOn
          ? { opacity: 0, y: -6, transition: motionExitTransition(true) }
          : { opacity: 0 }
      }
      transition={{
        layout: motionSpring(motionOn, MOTION_SPRINGS.smooth),
        opacity: motionTransition(motionOn, MOTION_DURATION.enter),
        y: motionTransition(motionOn, MOTION_DURATION.enter),
      }}
      className="grimoire-sheet-interactive group overflow-hidden p-5"
    >
      <TarotCornerBrackets ornate />
      <div className="relative z-10 flex flex-col gap-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="font-manuscript inline-flex items-center gap-1.5 text-[11px] font-medium tracking-[0.14em] text-[var(--brass)] uppercase">
              <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--accent)]" />
              最近对局
            </span>
            <span
              className={`inline-flex items-center rounded-[2px] border px-2 py-0.5 text-[11px] font-medium ${status.className}`}
            >
              {status.label}
            </span>
          </div>
          <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
            更新于 {updatedText}
          </span>
        </div>

        <Link
          to={`/matches/${match.id}`}
          onClick={(e) => pageTransition(e, `/matches/${match.id}`)}
          className="flex flex-col gap-2 touch-manipulation"
        >
          <motion.h3
            layout="position"
            className="font-manuscript text-xl font-semibold tracking-tight text-[var(--ink)] transition-colors group-hover:text-[var(--accent)]"
          >
            {match.title || match.script.name}
          </motion.h3>
          <motion.p
            layout="position"
            className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--ink-muted)] tabular-nums"
          >
            <span className="font-medium text-[var(--ink)]">{match.script.name}</span>
            <span aria-hidden="true" className="text-[var(--line-ornament)]">·</span>
            <span>{match.players.length} 位玩家</span>
            <span aria-hidden="true" className="text-[var(--line-ornament)]">·</span>
            <span>{phaseLabel}</span>
            <span aria-hidden="true" className="text-[var(--line-ornament)]">·</span>
            <span>{match.events.length} 条记录</span>
          </motion.p>
        </Link>

        <FeaturedLogSnippet latestLog={latestLog} />
        <MatchRoleRow match={match} maxIcons={12} iconSize={28} />
        <MatchQuickActions
          matchId={match.id}
          pageTransition={pageTransition}
          onDelete={onDelete}
          featured
        />
      </div>
    </motion.article>
  )
}

export function CompactMatchCard({
  match,
  index,
  motionOn,
  pageTransition,
  onDelete,
}: {
  match: Match
  index: number
  motionOn: boolean
  pageTransition: PageTransitionHandler
  onDelete: () => void
}) {
  const status = resolveMatchStatusBadge(match)
  const phaseLabel = resolveCurrentPhaseLabel(match)

  return (
    <motion.li
      layout="position"
      data-testid="home-compact-match"
      initial={motionOn ? { opacity: 0, y: 8 } : false}
      animate={{ opacity: 1, y: 0 }}
      exit={
        motionOn
          ? { opacity: 0, y: -6, transition: motionExitTransition(true) }
          : { opacity: 0 }
      }
      transition={{
        layout: motionSpring(motionOn, MOTION_SPRINGS.smooth),
        opacity: motionTransition(motionOn, MOTION_DURATION.enter, staggerDelay(index)),
        y: motionTransition(motionOn, MOTION_DURATION.enter, staggerDelay(index)),
      }}
      className="grimoire-sheet-interactive group overflow-hidden p-4"
    >
      <TarotCornerBrackets />
      <div className="relative z-10 flex h-full flex-col justify-between gap-3">
        <Link
          to={`/matches/${match.id}`}
          onClick={(e) => pageTransition(e, `/matches/${match.id}`)}
          className="flex flex-1 flex-col gap-2 touch-manipulation"
        >
          <div className="flex items-start justify-between gap-2">
            <motion.h3
              layout="position"
              className="heading-card min-w-0 flex-1 truncate transition-colors group-hover:text-[var(--accent)]"
            >
              {match.title || match.script.name}
            </motion.h3>
            <span
              className={`shrink-0 rounded-[2px] border px-1.5 py-0.5 text-[11px] font-medium ${status.className}`}
            >
              {status.label}
            </span>
          </div>

          <p className="text-xs text-[var(--ink-muted)] tabular-nums">
            {match.script.name} · {match.players.length} 人 · {phaseLabel} ·{' '}
            {match.events.length} 条
          </p>

          <MatchRoleRow match={match} maxIcons={7} iconSize={24} />

          <p className="mt-auto text-[11px] text-[var(--ink-muted)]/85 tabular-nums">
            {new Date(match.updatedAt).toLocaleString()}
          </p>
        </Link>

        <MatchQuickActions
          matchId={match.id}
          pageTransition={pageTransition}
          onDelete={onDelete}
        />
      </div>
    </motion.li>
  )
}
