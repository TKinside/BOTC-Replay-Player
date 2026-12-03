import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import type { Match } from '@/domain'
import { getMatchService } from '@/application'
import {
  ClocktowerArcWatermark,
  StarDiamondDivider,
  TarotCornerBrackets,
} from '../components/GrimoireOrnaments'
import { RoleIcon } from '../components/RoleIcon'

export function MatchListPage() {
  const navigate = useNavigate()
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
      const match = await getMatchService().createTroubleBrewing()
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

  return (
    <div className="flex flex-col gap-6">
      <section className="flex flex-col gap-4">
        <div className="relative flex flex-col justify-between gap-4 overflow-hidden pt-1 sm:flex-row sm:items-end">
          <ClocktowerArcWatermark className="pointer-events-none absolute -top-3 right-6 hidden size-36 sm:block" />
          <div className="relative z-10 min-w-0">
            <p className="font-manuscript text-[11px] tracking-[0.18em] text-[var(--brass)] uppercase">
              Archival Ledger · 共 {matches.length} 份卷宗
            </p>
            <h2 className="font-manuscript mt-1 text-2xl font-semibold text-[var(--ink)]">
              对局卷宗列表
            </h2>
            <p className="mt-1 text-sm text-[var(--ink-muted)]">
              保存在浏览器 IndexedDB，刷新不丢。进入对局后可在「圆桌」左上角导入剧本 JSON。
            </p>
          </div>

          <button
            type="button"
            disabled={creating}
            onClick={() => void createMatch()}
            className="relative z-10 inline-flex min-h-11 w-full shrink-0 items-center justify-center rounded border border-[#6e2925] bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-[#fbf8f0] shadow-xs transition hover:bg-[var(--accent-hover)] touch-manipulation disabled:opacity-60 sm:w-auto"
          >
            {creating ? '创建中…' : '+ 创建新对局卷宗'}
          </button>
        </div>

        <StarDiamondDivider />

        {error && (
          <p className="whitespace-pre-wrap rounded border border-[var(--danger)]/40 bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--danger)]">
            {error}
          </p>
        )}

        {loading ? (
          <p className="py-8 text-center text-sm text-[var(--ink-muted)]">
            正在开启卷宗库…
          </p>
        ) : matches.length === 0 ? (
          <div className="grimoire-card relative overflow-hidden px-6 py-12 text-center">
            <TarotCornerBrackets />
            <p className="font-manuscript relative z-10 text-base text-[var(--ink)]">
              卷宗库尚空
            </p>
            <p className="relative z-10 mt-1 text-sm text-[var(--ink-muted)]">
              点击右上方「+ 创建新对局卷宗」启封第一局记录，再在圆桌左上角导入剧本 JSON。
            </p>
          </div>
        ) : (
          <ul className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {matches.map((match) => (
              <MatchCard
                key={match.id}
                match={match}
                onDelete={() => void removeMatch(match.id)}
              />
            ))}
          </ul>
        )}
      </section>

      <StarDiamondDivider />

      <section
        aria-label="统计占位"
        className="grimoire-card relative overflow-hidden px-5 py-4"
      >
        <TarotCornerBrackets />
        <ClocktowerArcWatermark
          compact
          className="absolute -right-4 -bottom-5 size-28"
        />
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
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
            <div>
              <h2 className="font-manuscript text-base font-semibold text-[var(--ink)]">
                对局统计
              </h2>
              <p className="text-xs text-[var(--ink-muted)]">
                统计档案与胜率总览将在后续版本开放。
              </p>
            </div>
          </div>
          <span className="font-manuscript text-[11px] tracking-[0.2em] text-[var(--ink-muted)]/75 uppercase">
            Archive Reserved
          </span>
        </div>
      </section>
    </div>
  )
}

function resolveStatusBadge(match: Match): {
  label: string
  className: string
} {
  const winner = match.outcome?.winner
  if (winner === 'good') {
    return {
      label: '善良阵营胜',
      className:
        'border-[var(--good)]/35 bg-[var(--good)]/10 text-[var(--good)]',
    }
  }
  if (winner === 'evil') {
    return {
      label: '邪恶阵营胜',
      className:
        'border-[var(--evil)]/35 bg-[var(--evil)]/10 text-[var(--evil)]',
    }
  }
  if (winner && winner !== 'unset') {
    return {
      label: `胜方 ${winner}`,
      className:
        'border-[var(--brass)]/45 bg-[var(--brass)]/10 text-[var(--brass)]',
    }
  }
  if (match.players.length === 0) {
    return {
      label: '筹备中',
      className:
        'border-[var(--line)] bg-[var(--bg-deep)]/80 text-[var(--ink-muted)]',
    }
  }
  return {
    label: '进行中',
    className:
      'border-[var(--brass)]/40 bg-[var(--brass)]/10 text-[var(--brass)]',
  }
}

function MatchCard({
  match,
  onDelete,
}: {
  match: Match
  onDelete: () => void
}) {
  const roles = match.players
    .map((p) => match.script.roles.find((r) => r.id === p.roleId))
    .filter(Boolean)
    .slice(0, 8)
  const status = resolveStatusBadge(match)

  return (
    <li className="grimoire-card group relative overflow-hidden p-5 transition hover:border-[var(--brass)]/65">
      <TarotCornerBrackets />
      <ClocktowerArcWatermark
        compact
        className="absolute -right-5 -bottom-6 size-28"
      />

      <div className="relative z-10 flex h-full flex-col justify-between gap-3">
        <Link
          to={`/matches/${match.id}`}
          className="flex flex-1 flex-col gap-2.5 touch-manipulation"
        >
          <div className="flex items-start justify-between gap-2">
            <h3 className="font-manuscript min-w-0 flex-1 truncate text-lg font-semibold text-[var(--ink)] transition-colors group-hover:text-[var(--accent)]">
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
            className="text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)] touch-manipulation"
          >
            点击进入复盘 →
          </Link>
          <button
            type="button"
            onClick={onDelete}
            className="min-h-8 rounded px-2 text-xs text-[var(--ink-muted)] transition-colors hover:text-[var(--danger)] touch-manipulation"
          >
            删除
          </button>
        </div>
      </div>
    </li>
  )
}
