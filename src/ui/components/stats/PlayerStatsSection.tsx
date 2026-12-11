import { Fragment, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'motion/react'
import type { PlayerStatRow } from '@/lib/matchStats'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { DIALOG_MOTION_TOKENS } from '../../lib/dialogMotion'
import {
  formatPct,
  GRIMOIRE_CHART_PALETTE,
  GRIMOIRE_TOOLTIP_STYLE,
  type EChartsCoreOption,
} from '../../lib/echartsSetup'
import { FACTION_COLOR } from '../../lib/factionColor'
import { motionTransition } from '../../lib/motionPrefs'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { RoleIcon } from '../RoleIcon'
import { EChartBox } from './EChartBox'

type PlayerSortKey =
  | 'games'
  | 'winRate'
  | 'goodWinRate'
  | 'evilWinRate'
  | 'survivalRate'

interface PlayerStatsSectionProps {
  players: readonly PlayerStatRow[]
  minGames: number
}

/** Interactive player leaderboard with expandable five-axis radar & match history. */
export function PlayerStatsSection({
  players,
  minGames,
}: PlayerStatsSectionProps) {
  const motionOn = useMotionEnabled()
  const [query, setQuery] = useState('')
  const [sortKey, setSortKey] = useState<PlayerSortKey>('games')
  const [sortAsc, setSortAsc] = useState(false)
  const [expandedKey, setExpandedKey] = useState<string | null>(null)

  const visiblePlayers = useMemo(() => {
    const q = query.trim().toLowerCase()
    const filtered = q
      ? players.filter(
          (row) =>
            row.displayName.toLowerCase().includes(q) ||
            row.aliasesUsed.some((a) => a.toLowerCase().includes(q)),
        )
      : players.slice()

    filtered.sort((a, b) => {
      const av = a[sortKey] ?? -1
      const bv = b[sortKey] ?? -1
      const cmp = av === bv ? b.games - a.games : bv - av
      return sortAsc ? -cmp : cmp
    })
    return filtered
  }, [players, query, sortKey, sortAsc])

  function handleSort(key: PlayerSortKey) {
    if (sortKey === key) {
      setSortAsc((cur) => !cur)
      return
    }
    setSortKey(key)
    setSortAsc(false)
  }

  return (
    <section
      aria-label="玩家生涯榜"
      className="grimoire-sheet relative overflow-hidden p-4 sm:p-5"
    >
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col gap-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <h2 className="heading-section">玩家</h2>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="搜索玩家"
              aria-label="搜索玩家昵称"
              className="min-h-9 w-44 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)]"
            />
            <div className="inline-flex flex-wrap gap-1">
              {(
                [
                  ['games', '场次'],
                  ['winRate', '总胜率'],
                  ['goodWinRate', '善良胜率'],
                  ['evilWinRate', '邪恶胜率'],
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

        {visiblePlayers.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/40 px-4 py-8 text-center text-xs text-[var(--ink-muted)]">
            {players.length === 0 && minGames > 1
              ? `当前没有满足「至少 ${minGames} 局」的玩家，可放宽上方局数门槛。`
              : '暂无符合条件的玩家统计。'}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)]">
            <table className="w-full min-w-[44rem] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--line)] bg-[var(--bg-deep)]/65 text-[var(--ink-muted)]">
                  <th className="px-3 py-2.5 font-medium">玩家</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">场次</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">总胜率</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">善良胜率</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">邪恶胜率</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">存活率</th>
                  <th className="px-3 py-2.5 font-medium">常用角色</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]/65 tabular-nums">
                {visiblePlayers.map((row) => {
                  const isOpen = expandedKey === row.key
                  return (
                    <Fragment key={row.key}>
                      <tr
                        onClick={() =>
                          setExpandedKey((cur) =>
                            cur === row.key ? null : row.key,
                          )
                        }
                        aria-expanded={isOpen}
                        className={`cursor-pointer transition-colors ${
                          isOpen
                            ? 'bg-[var(--accent)]/8'
                            : 'hover:bg-[var(--bg-deep)]/45'
                        }`}
                      >
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <motion.span
                              aria-hidden="true"
                              animate={{ rotate: isOpen ? 90 : 0 }}
                              transition={motionTransition(motionOn, 0.16)}
                              className="inline-block text-[10px] text-[var(--ink-muted)]"
                            >
                              ▸
                            </motion.span>
                            <span className="font-medium text-[var(--ink)]">
                              {row.displayName}
                            </span>
                            {row.aliasesUsed.length > 1 && (
                              <span
                                title={`归并自：${row.aliasesUsed.join('、')}`}
                                className="rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1 py-0.5 text-[10px] text-[var(--ink-muted)]"
                              >
                                +{row.aliasesUsed.length - 1} 名
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5 text-right">
                          {row.games}
                          {row.ongoing > 0 && (
                            <span className="ml-1 text-[10px] text-[var(--ink-muted)]">
                              ({row.ongoing}未结)
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-medium text-[var(--ink)]">
                          {formatPct(row.winRate)}
                          {row.decidedGames > 0 && (
                            <span className="ml-1 text-[10px] font-normal text-[var(--ink-muted)]">
                              ({row.wins}/{row.decidedGames})
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-2.5 text-right text-[var(--good)]">
                          {formatPct(row.goodWinRate)}
                          {row.goodDecided > 0 && (
                            <span className="ml-1 text-[10px] text-[var(--ink-muted)]">
                              ({row.goodWins}/{row.goodDecided})
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-2.5 text-right text-[var(--evil)]">
                          {formatPct(row.evilWinRate)}
                          {row.evilDecided > 0 && (
                            <span className="ml-1 text-[10px] text-[var(--ink-muted)]">
                              ({row.evilWins}/{row.evilDecided})
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-2.5 text-right text-[var(--ink)]">
                          {formatPct(row.survivalRate)}
                        </td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {row.topRoles.length > 0 ? (
                              row.topRoles.map((r) => (
                                <span
                                  key={r.roleId}
                                  className="inline-flex items-center gap-1 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 py-0.5 text-[11px]"
                                >
                                  <RoleIcon role={r.role} size={18} />
                                  <span
                                    style={{
                                      color: FACTION_COLOR[r.role.faction],
                                    }}
                                  >
                                    {r.role.name}
                                  </span>
                                  <span className="text-[10px] text-[var(--ink-muted)]">
                                    ×{r.games}
                                  </span>
                                </span>
                              ))
                            ) : (
                              <span className="text-[11px] text-[var(--ink-muted)]">
                                未指派角色
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                      {isOpen && (
                        <tr>
                          <td
                            colSpan={7}
                            className="border-t border-[var(--line)]/70 bg-[var(--bg-deep)]/40 p-3 sm:p-4"
                          >
                            <PlayerDetailDrawer player={row} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}

function PlayerDetailDrawer({ player }: { player: PlayerStatRow }) {
  const motionOn = useMotionEnabled()
  const radarOption = useMemo<EChartsCoreOption>(() => {
    const overallVal =
      player.winRate !== null ? Math.round(player.winRate * 100) : 0
    const goodVal =
      player.goodWinRate !== null ? Math.round(player.goodWinRate * 100) : 0
    const evilVal =
      player.evilWinRate !== null ? Math.round(player.evilWinRate * 100) : 0
    const survivalVal = Math.round(player.survivalRate * 100)
    const attendanceVal = Math.round(player.attendanceRate * 100)

    const detailLines = [
      `综合胜率：${formatPct(player.winRate, 1)} (${player.wins}/${player.decidedGames})`,
      `善良胜率：${
        player.goodDecided > 0
          ? `${formatPct(player.goodWinRate, 1)} (${player.goodWins}/${player.goodDecided})`
          : '暂无该阵营记录'
      }`,
      `邪恶胜率：${
        player.evilDecided > 0
          ? `${formatPct(player.evilWinRate, 1)} (${player.evilWins}/${player.evilDecided})`
          : '暂无该阵营记录'
      }`,
      `终局存活：${formatPct(player.survivalRate, 1)} (${player.survivalCount}/${player.games})`,
      `出勤活跃：${formatPct(player.attendanceRate, 1)} (${player.games} 局)`,
    ]

    return {
      tooltip: {
        ...GRIMOIRE_TOOLTIP_STYLE,
        trigger: 'item',
        formatter: () =>
          [
            `<div style="font-weight:600;margin-bottom:4px;">${player.displayName} · 五维统计</div>`,
            ...detailLines.map((line) => `<div>${line}</div>`),
          ].join(''),
      },
      radar: {
        radius: '64%',
        center: ['50%', '52%'],
        indicator: [
          { name: '综合胜率', max: 100 },
          { name: '善良胜率', max: 100 },
          { name: '邪恶胜率', max: 100 },
          { name: '终局存活', max: 100 },
          { name: '出勤活跃', max: 100 },
        ],
        axisName: { color: GRIMOIRE_CHART_PALETTE.ink, fontSize: 11 },
        splitArea: {
          areaStyle: {
            color: ['rgba(251, 248, 240, 0.75)', 'rgba(239, 232, 216, 0.5)'],
          },
        },
        axisLine: { lineStyle: { color: GRIMOIRE_CHART_PALETTE.line } },
        splitLine: { lineStyle: { color: GRIMOIRE_CHART_PALETTE.line } },
      },
      series: [
        {
          type: 'radar',
          data: [
            {
              value: [
                overallVal,
                goodVal,
                evilVal,
                survivalVal,
                attendanceVal,
              ],
              name: player.displayName,
              symbolSize: 5,
              itemStyle: { color: GRIMOIRE_CHART_PALETTE.crystal },
              lineStyle: { color: GRIMOIRE_CHART_PALETTE.crystal, width: 2 },
              areaStyle: { color: GRIMOIRE_CHART_PALETTE.crystalSoft },
            },
          ],
        },
      ],
    }
  }, [player])

  const missingAlignmentHint =
    player.goodDecided === 0 && player.evilDecided === 0
      ? '暂无善恶阵营已完结局记录'
      : player.goodDecided === 0
        ? '暂无善良阵营记录（雷达图善良维度按 0 占位）'
        : player.evilDecided === 0
          ? '暂无邪恶阵营记录（雷达图邪恶维度按 0 占位）'
          : null

  return (
    <motion.div
      initial={
        motionOn
          ? { opacity: 0, y: -DIALOG_MOTION_TOKENS.drawerRevealOffsetPx }
          : false
      }
      animate={{ opacity: 1, y: 0 }}
      transition={motionTransition(
        motionOn,
        DIALOG_MOTION_TOKENS.drawerRevealDuration,
      )}
      className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] lg:items-start"
    >
      <div className="rounded border border-[var(--line)] bg-[var(--bg-panel)] p-3">
        <p className="mb-1 text-xs font-medium text-[var(--ink)]">
          五维能力图谱
        </p>
        <EChartBox
          option={radarOption}
          height={220}
          ariaLabel={`${player.displayName}五维能力雷达图`}
        />
        {missingAlignmentHint && (
          <p className="mt-1 text-center text-[11px] text-[var(--ink-muted)]">
            {missingAlignmentHint}
          </p>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <div className="rounded border border-[var(--line)] bg-[var(--bg-panel)] p-3">
          <p className="mb-2 text-xs font-medium text-[var(--ink)]">
            全部扮演角色（按开局真实角色，共 {player.allRoles.length} 个）
          </p>
          {player.allRoles.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {player.allRoles.map((r) => (
                <span
                  key={r.roleId}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-xs"
                >
                  <RoleIcon role={r.role} size={20} />
                  <span
                    className="font-medium"
                    style={{ color: FACTION_COLOR[r.role.faction] }}
                  >
                    {r.role.name}
                  </span>
                  <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                    {r.games} 局 · 胜率 {formatPct(r.winRate)}
                  </span>
                </span>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[var(--ink-muted)]">暂无已指派角色记录</p>
          )}
        </div>

        <div className="rounded-lg border border-[var(--line)] bg-[var(--bg-panel)] p-3">
          <p className="mb-2 text-xs font-medium text-[var(--ink)]">
            历史对局明细（{player.history.length} 场）
          </p>
          <ul className="flex max-h-56 flex-col gap-1.5 overflow-y-auto pr-0.5">
            {player.history.map((item) => (
              <li
                key={`${item.matchId}-${item.playedAt}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[var(--line)]/80 bg-[var(--bg-elevated)] px-2.5 py-2 text-xs"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-medium ${
                      item.result === 'win'
                        ? 'border-[var(--good)]/35 bg-[var(--good)]/10 text-[var(--good)]'
                        : item.result === 'loss'
                          ? 'border-[var(--evil)]/35 bg-[var(--evil)]/10 text-[var(--evil)]'
                          : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink-muted)]'
                    }`}
                  >
                    {item.result === 'win'
                      ? '胜'
                      : item.result === 'loss'
                        ? '负'
                        : item.result === 'draw'
                          ? '平'
                          : '未结'}
                  </span>
                  <span className="font-medium text-[var(--ink)]">
                    {item.title}
                  </span>
                  <span className="text-[var(--ink-muted)]">
                    {item.scriptName}
                  </span>
                  {item.initialRole && (
                    <span className="inline-flex items-center gap-1">
                      <RoleIcon role={item.initialRole} size={18} />
                      <span
                        style={{ color: FACTION_COLOR[item.initialRole.faction] }}
                      >
                        {item.initialRole.name}
                      </span>
                      {item.changedRole && item.finalRole && (
                        <>
                          <span className="text-[var(--ink-muted)]">→</span>
                          <RoleIcon role={item.finalRole} size={18} />
                          <span
                            style={{
                              color: FACTION_COLOR[item.finalRole.faction],
                            }}
                          >
                            {item.finalRole.name}
                          </span>
                        </>
                      )}
                    </span>
                  )}
                  <span
                    className={`text-[11px] ${
                      item.finalAlignment === 'good'
                        ? 'text-[var(--good)]'
                        : item.finalAlignment === 'evil'
                          ? 'text-[var(--evil)]'
                          : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    终局：{item.finalAlignmentLabel}
                    {item.survived ? ' · 存活' : ' · 死亡'}
                  </span>
                </div>

                <Link
                  to={`/matches/${item.matchId}`}
                  className="shrink-0 text-[11px] font-medium text-[var(--accent-soft)] hover:underline"
                >
                  查看复盘 →
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </motion.div>
  )
}
