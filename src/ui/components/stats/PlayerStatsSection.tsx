import { Fragment, lazy, Suspense, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import type { PlayerStatRow } from '@/lib/matchStats'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import type { EChartsCoreOption } from '../../lib/echartsSetup'
import {
  formatPct,
  GRIMOIRE_CHART_PALETTE,
  GRIMOIRE_TOOLTIP_STYLE,
} from '../../lib/formatPct'
import { FACTION_COLOR } from '../../lib/factionColor'
import { motionExitTransition, motionTransition } from '../../lib/motionPrefs'
import { DisclosureChevronIcon } from '../DraftingIcons'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { RoleIcon } from '../RoleIcon'
import { CopperplateRankSeal, ObservatoryRateBar } from './StatsLedgerTabs'

const EChartBox = lazy(() =>
  import('./EChartBox').then((m) => ({ default: m.EChartBox })),
)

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
  const { locale, t } = useLocale()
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
      aria-label={t('stats:players.ariaLabel')}
      className="grimoire-sheet relative overflow-hidden p-4 sm:p-5"
    >
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col gap-4">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <h2 className="heading-section">{t('stats:players.title')}</h2>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('stats:players.searchPlaceholder')}
              aria-label={t('stats:players.searchAria')}
              className="min-h-9 w-44 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)]"
            />
            <div className="inline-flex flex-wrap gap-1">
              {(
                [
                  ['games', t('stats:players.sortGames')],
                  ['winRate', t('stats:players.sortWinRate')],
                  ['goodWinRate', t('stats:players.sortGoodWinRate')],
                  ['evilWinRate', t('stats:players.sortEvilWinRate')],
                  ['survivalRate', t('stats:players.sortSurvivalRate')],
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
          <p className="rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/40 px-4 py-8 text-center text-xs text-[var(--ink-muted)]">
            {players.length === 0 && minGames > 1
              ? t('stats:players.emptyMinGames', { count: minGames })
              : t('stats:players.empty')}
          </p>
        ) : (
          <div className="overflow-x-auto rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)]">
            <table className="w-full min-w-[44rem] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--line)] bg-[var(--bg-deep)]/65 text-[var(--ink-muted)]">
                  <th className="w-11 px-2.5 py-2.5 text-center font-medium">
                    {t('stats:observatory.colRank')}
                  </th>
                  <th className="px-3 py-2.5 font-medium">{t('stats:players.colPlayer')}</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">{t('stats:players.colGames')}</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">{t('stats:players.colWinRate')}</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">{t('stats:players.colGoodWinRate')}</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">{t('stats:players.colEvilWinRate')}</th>
                  <th className="px-2.5 py-2.5 text-right font-medium">{t('stats:players.colSurvivalRate')}</th>
                  <th className="px-3 py-2.5 font-medium">{t('stats:players.colTopRoles')}</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {visiblePlayers.map((row, idx) => {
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
                        className={`cursor-pointer border-t border-[var(--line)]/65 first:border-t-0 transition-colors ${
                          isOpen
                            ? 'bg-[var(--accent)]/8'
                            : 'hover:bg-[var(--bg-deep)]/45'
                        }`}
                      >
                        <td className="px-2.5 py-2.5 text-center">
                          <div className="flex items-center justify-center">
                            <CopperplateRankSeal rank={idx + 1} />
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <DisclosureChevronIcon
                              open={isOpen}
                              motionOn={motionOn}
                              className="size-3 text-[var(--ink-muted)]"
                            />
                            <span className="font-medium text-[var(--ink)]">
                              {row.displayName}
                            </span>
                            {row.aliasesUsed.length > 1 && (
                              <span
                                title={t('stats:players.mergedFrom', {
                                  names: row.aliasesUsed.join(locale === 'en' ? ', ' : '、'),
                                })}
                                className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-1 py-0.5 text-[10px] text-[var(--ink-muted)]"
                              >
                                {t('stats:players.mergedMore', {
                                  count: row.aliasesUsed.length - 1,
                                })}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-2.5 py-2.5 text-right">
                          {row.games}
                          {row.ongoing > 0 && (
                            <span className="ml-1 text-[10px] text-[var(--ink-muted)]">
                              {t('stats:players.ongoingCount', { count: row.ongoing })}
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-2.5 text-right font-medium text-[var(--ink)]">
                          <div>
                            {formatPct(row.winRate)}
                            {row.decidedGames > 0 && (
                              <span className="ml-1 text-[10px] font-normal text-[var(--ink-muted)]">
                                ({row.wins}/{row.decidedGames})
                              </span>
                            )}
                          </div>
                          <ObservatoryRateBar
                            ratio={row.winRate}
                            color="var(--accent)"
                            className="mt-1 h-[2px]"
                          />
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
                                  key={r.groupKey}
                                  className="inline-flex items-center gap-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 py-0.5 text-[11px]"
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
                                {t('stats:players.unassigned')}
                              </span>
                            )}
                          </div>
                        </td>
                      </tr>
                      <tr className="border-0">
                        <td colSpan={8} className="border-0 p-0">
                          <div className="relative overflow-x-clip">
                            <AnimatePresence mode="popLayout" initial={false}>
                              {isOpen ? (
                                <motion.div
                                  key={row.key}
                                  initial={motionOn ? { opacity: 0, y: -6 } : false}
                                  animate={{ opacity: 1, y: 0 }}
                                  exit={
                                    motionOn
                                      ? {
                                          opacity: 0,
                                          y: -4,
                                          pointerEvents: 'none',
                                          transition: motionExitTransition(motionOn, 0.14),
                                        }
                                      : { opacity: 0, pointerEvents: 'none' }
                                  }
                                  transition={motionTransition(motionOn, 0.22)}
                                  className="border-t border-[var(--line)]/70 border-l-[3px] border-l-[var(--accent)] bg-[var(--bg-deep)]/40 p-3 sm:p-4"
                                >
                                  <PlayerDetailDrawer player={row} />
                                </motion.div>
                              ) : null}
                            </AnimatePresence>
                          </div>
                        </td>
                      </tr>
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
  const { locale, t } = useLocale()
  const colon = locale === 'en' ? ': ' : '：'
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
      `${t('stats:players.radarOverall')}${colon}${formatPct(player.winRate, 1)} (${player.wins}/${player.decidedGames})`,
      `${t('stats:players.radarGood')}${colon}${
        player.goodDecided > 0
          ? `${formatPct(player.goodWinRate, 1)} (${player.goodWins}/${player.goodDecided})`
          : t('stats:players.radarNoFaction')
      }`,
      `${t('stats:players.radarEvil')}${colon}${
        player.evilDecided > 0
          ? `${formatPct(player.evilWinRate, 1)} (${player.evilWins}/${player.evilDecided})`
          : t('stats:players.radarNoFaction')
      }`,
      `${t('stats:players.radarSurvival')}${colon}${formatPct(player.survivalRate, 1)} (${player.survivalCount}/${player.games})`,
      `${t('stats:players.radarAttendance')}${colon}${t('stats:players.radarAttendanceVal', {
        pct: formatPct(player.attendanceRate, 1),
        games: player.games,
      })}`,
    ]

    return {
      tooltip: {
        ...GRIMOIRE_TOOLTIP_STYLE,
        trigger: 'item',
        formatter: () =>
          [
            `<div style="font-weight:600;margin-bottom:4px;">${t('stats:players.radarHeading', { name: player.displayName })}</div>`,
            ...detailLines.map((line) => `<div>${line}</div>`),
          ].join(''),
      },
      radar: {
        radius: '64%',
        center: ['50%', '52%'],
        indicator: [
          { name: t('stats:players.radarOverall'), max: 100 },
          { name: t('stats:players.radarGood'), max: 100 },
          { name: t('stats:players.radarEvil'), max: 100 },
          { name: t('stats:players.radarSurvival'), max: 100 },
          { name: t('stats:players.radarAttendance'), max: 100 },
        ],
        axisName: { color: GRIMOIRE_CHART_PALETTE.ink, fontSize: 11 },
        splitArea: {
          areaStyle: {
            color: ['rgba(251, 248, 240, 0.75)', 'rgba(239, 232, 216, 0.5)'],
          },
        },
        axisLine: { lineStyle: { color: GRIMOIRE_CHART_PALETTE.line, width: 1 } },
        splitLine: {
          lineStyle: {
            color: GRIMOIRE_CHART_PALETTE.line,
            width: 1,
            type: [3, 4],
          },
        },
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
              symbol: 'diamond',
              symbolSize: 6,
              itemStyle: {
                color: GRIMOIRE_CHART_PALETTE.paper,
                borderColor: GRIMOIRE_CHART_PALETTE.crystal,
                borderWidth: 1.5,
              },
              lineStyle: { color: GRIMOIRE_CHART_PALETTE.crystal, width: 1.75 },
              areaStyle: { color: GRIMOIRE_CHART_PALETTE.crystalSoft },
            },
          ],
        },
      ],
    }
  }, [player, t, colon])

  const missingAlignmentHint =
    player.goodDecided === 0 && player.evilDecided === 0
      ? t('stats:players.missingBothAlignments')
      : player.goodDecided === 0
        ? t('stats:players.missingGoodAlignment')
        : player.evilDecided === 0
          ? t('stats:players.missingEvilAlignment')
          : null

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] lg:items-start">
      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-3">
        <p className="mb-1 text-xs font-medium text-[var(--ink)]">
          {t('stats:players.radarChartTitle')}
        </p>
        <Suspense
          fallback={
            <div
              style={{ height: '220px' }}
              className="w-full rounded-[2px] bg-[var(--bg-deep)]/35"
              aria-hidden="true"
            />
          }
        >
          <EChartBox
            option={radarOption}
            height={220}
            ariaLabel={t('stats:players.radarChartAria', { name: player.displayName })}
          />
        </Suspense>
        {missingAlignmentHint && (
          <p className="mt-1 text-center text-[11px] text-[var(--ink-muted)]">
            {missingAlignmentHint}
          </p>
        )}
      </div>

      <div className="flex min-w-0 flex-col gap-3">
        <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-3">
          <p className="mb-2 text-xs font-medium text-[var(--ink)]">
            {t('stats:players.allPlayedRoles', { count: player.allRoles.length })}
          </p>
          {player.allRoles.length > 0 ? (
            <div className="flex flex-wrap gap-1.5">
              {player.allRoles.map((r) => (
                <span
                  key={r.groupKey}
                  className="inline-flex items-center gap-1.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1 text-xs"
                >
                  <RoleIcon role={r.role} size={20} />
                  <span
                    className="font-medium"
                    style={{ color: FACTION_COLOR[r.role.faction] }}
                  >
                    {r.role.name}
                  </span>
                  <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                    {t('stats:players.roleRecordItem', {
                      games: r.games,
                      winRate: formatPct(r.winRate),
                    })}
                  </span>
                </span>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[var(--ink-muted)]">
              {t('stats:players.noAssignedRoles')}
            </p>
          )}
        </div>

        <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-3">
          <p className="mb-2 text-xs font-medium text-[var(--ink)]">
            {t('stats:players.historyHeading', { count: player.history.length })}
          </p>
          <ul className="flex max-h-56 flex-col gap-1.5 overflow-y-auto pr-0.5">
            {player.history.map((item) => (
              <li
                key={`${item.matchId}-${item.playedAt}`}
                className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-elevated)] px-2.5 py-2 text-xs"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span
                    className={`rounded-[2px] border px-1.5 py-0.5 text-[10px] font-medium ${
                      item.result === 'win'
                        ? 'border-[var(--good)]/35 bg-[var(--good)]/10 text-[var(--good)]'
                        : item.result === 'loss'
                          ? 'border-[var(--evil)]/35 bg-[var(--evil)]/10 text-[var(--evil)]'
                          : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink-muted)]'
                    }`}
                  >
                    {item.result === 'win'
                      ? t('stats:players.resultWin')
                      : item.result === 'loss'
                        ? t('stats:players.resultLoss')
                        : item.result === 'draw'
                          ? t('stats:players.resultDraw')
                          : t('stats:players.resultOngoing')}
                  </span>
                  <span className="font-medium text-[var(--ink)]">
                    {item.title}
                  </span>
                  <span className="text-[var(--ink-muted)]">
                    {item.scriptVersion
                      ? `${item.scriptName} · ${item.scriptVersion}`
                      : item.scriptName}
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
                    {t('stats:players.finalPrefix', {
                      alignment: item.finalAlignmentLabel,
                    })}
                    {item.survived
                      ? t('stats:players.survivedSuffix')
                      : t('stats:players.deadSuffix')}
                  </span>
                </div>

                <Link
                  to={`/matches/${item.matchId}`}
                  className="shrink-0 text-[11px] font-medium text-[var(--accent-soft)] hover:underline"
                >
                  {t('stats:players.viewMatch')}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  )
}
