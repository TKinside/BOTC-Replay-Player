import { useMemo, useState } from 'react'
import type { FactionId } from '@/domain'
import type { RoleStatRow } from '@/lib/matchStats'
import { formatPct } from '../../lib/echartsSetup'
import { FACTION_COLOR, FACTION_LABEL } from '../../lib/factionColor'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { RoleIcon } from '../RoleIcon'

type RoleSortKey = 'games' | 'winRate' | 'survivalRate'
type FactionFilter = 'all' | FactionId

interface RoleStatsSectionProps {
  roles: readonly RoleStatRow[]
  minGames: number
}

const FACTION_TABS: { id: FactionFilter; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'townsfolk', label: '镇民' },
  { id: 'outsider', label: '外来者' },
  { id: 'minion', label: '爪牙' },
  { id: 'demon', label: '恶魔' },
  { id: 'traveler', label: '旅人' },
]

/** Role appearance & win/survival leaderboard strictly honoring untouched RoleIcon discs. */
export function RoleStatsSection({ roles, minGames }: RoleStatsSectionProps) {
  const [faction, setFaction] = useState<FactionFilter>('all')
  const [query, setQuery] = useState('')
  const [sortKey, setSortKey] = useState<RoleSortKey>('games')
  const [sortAsc, setSortAsc] = useState(false)

  const countsByFaction = useMemo(() => {
    const map = new Map<FactionId, number>()
    for (const row of roles) {
      map.set(row.role.faction, (map.get(row.role.faction) ?? 0) + 1)
    }
    return map
  }, [roles])

  const visibleRoles = useMemo(() => {
    const q = query.trim().toLowerCase()
    const filtered = roles.filter((row) => {
      if (faction !== 'all' && row.role.faction !== faction) return false
      if (q && !row.role.name.toLowerCase().includes(q)) return false
      return true
    })

    filtered.sort((a, b) => {
      const av = a[sortKey] ?? -1
      const bv = b[sortKey] ?? -1
      const cmp = av === bv ? b.games - a.games : bv - av
      return sortAsc ? -cmp : cmp
    })
    return filtered
  }, [roles, faction, query, sortKey, sortAsc])

  function handleSort(key: RoleSortKey) {
    if (sortKey === key) {
      setSortAsc((cur) => !cur)
      return
    }
    setSortKey(key)
    setSortAsc(false)
  }

  return (
    <section
      aria-label="角色出场与胜率榜"
      className="grimoire-sheet relative overflow-hidden p-4 sm:p-5"
    >
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col gap-4">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
          <div>
            <h2 className="heading-section">角色出场与胜率榜</h2>
            <p className="text-xs text-[var(--ink-muted)]">
              按开局真实角色（含酒鬼/疯子/提线木偶实际身份）统计出场次、对应玩家终局胜率与终局存活率。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索角色名称…"
              aria-label="搜索角色名称"
              className="min-h-9 w-40 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)]"
            />
            <div className="inline-flex gap-1">
              {(
                [
                  ['games', '出场'],
                  ['winRate', '胜率'],
                  ['survivalRate', '存活率'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleSort(key)}
                  aria-pressed={sortKey === key}
                  className={`min-h-8 rounded-[2px] border px-2 py-1 text-[11px] transition-colors touch-manipulation ${
                    sortKey === key
                      ? 'border-[var(--accent)] bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                      : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {label}
                  {sortKey === key ? (sortAsc ? ' ↑' : ' ↓') : ''}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div
          role="group"
          aria-label="按阵营筛选角色"
          className="flex flex-wrap gap-1.5"
        >
          {FACTION_TABS.map((tab) => {
            const count =
              tab.id === 'all'
                ? roles.length
                : (countsByFaction.get(tab.id) ?? 0)
            const active = faction === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                aria-pressed={active}
                onClick={() => setFaction(tab.id)}
                className={`min-h-8 rounded-[2px] border px-3 py-1 text-xs transition-colors touch-manipulation ${
                  active
                    ? 'border-[var(--brass)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)] shadow-xs'
                    : 'border-[var(--line)] bg-[var(--bg-deep)]/60 text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {tab.label}
                <span className="ml-1 text-[10px] opacity-75 tabular-nums">
                  {count}
                </span>
              </button>
            )
          })}
        </div>

        {visibleRoles.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/40 px-4 py-8 text-center text-xs text-[var(--ink-muted)]">
            {roles.length === 0 && minGames > 1
              ? `当前没有出场达到 ${minGames} 局的角色，可放宽上方局数门槛。`
              : '暂无符合条件的角色统计。'}
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {visibleRoles.map((row) => {
              const winPct =
                row.winRate !== null ? Math.round(row.winRate * 100) : null
              const inkColor = FACTION_COLOR[row.role.faction]
              return (
                <div
                  key={row.roleId}
                  className="flex items-start gap-3 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-3"
                >
                  <RoleIcon role={row.role} size={34} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="truncate text-sm font-semibold"
                        style={{ color: inkColor }}
                      >
                        {row.role.name}
                      </span>
                      <span className="shrink-0 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
                        {FACTION_LABEL[row.role.faction]}
                      </span>
                    </div>

                    <div className="mt-1 flex items-center justify-between text-xs text-[var(--ink-muted)] tabular-nums">
                      <span>出场 {row.games} 次</span>
                      <span>
                        胜率{' '}
                        <strong className="text-[var(--ink)]">
                          {formatPct(row.winRate)}
                        </strong>
                        {row.decidedGames > 0 && (
                          <span className="ml-0.5 text-[10px]">
                            ({row.wins}/{row.decidedGames})
                          </span>
                        )}
                      </span>
                      <span>存活 {formatPct(row.survivalRate)}</span>
                    </div>

                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-[2px] bg-[var(--bg-deep)]">
                      {winPct !== null && (
                        <div
                          className="h-full w-full origin-left transition-transform duration-200"
                          style={{
                            transform: `scaleX(${winPct / 100})`,
                            backgroundColor: inkColor,
                          }}
                        />
                      )}
                    </div>

                    {row.topPlayers.length > 0 && (
                      <p className="mt-1.5 truncate text-[11px] text-[var(--ink-muted)]">
                        常驻玩家：
                        {row.topPlayers
                          .map((tp) => `${tp.displayName}(${tp.count})`)
                          .join('、')}
                      </p>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}
