import type { FactionId } from '@/domain'
import {
  formatClaimedWinRate,
  type ClaimedPlayerStats,
} from '@/lib/communityContent'
import { FACTION_COLOR } from '../../lib/factionColor'
import { useLocale } from '../../hooks/useLocale'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { RoleIcon } from '../RoleIcon'

export interface ClaimedPlayerStatsCardProps {
  stats: ClaimedPlayerStats | null | undefined
  loading?: boolean
  className?: string
}

const VALID_FACTIONS: ReadonlySet<string> = new Set<FactionId>([
  'townsfolk',
  'outsider',
  'minion',
  'demon',
  'traveler',
  'fabled',
  'loric',
  'unknown',
])

function toFactionId(raw: string | null | undefined): FactionId {
  return raw && VALID_FACTIONS.has(raw) ? (raw as FactionId) : 'unknown'
}

function AlignmentRateBar({
  label,
  games,
  wins,
  winRate,
  barColor,
  summaryText,
}: {
  label: string
  games: number
  wins: number
  winRate: number | null
  barColor: string
  summaryText: string
}) {
  const ratio =
    typeof winRate === 'number' && Number.isFinite(winRate)
      ? Math.max(0, Math.min(1, winRate / 100))
      : 0

  return (
    <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/75 p-3">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--ink)]">{label}</span>
        <span
          className="font-mono text-sm font-semibold tabular-nums"
          style={{ color: barColor }}
        >
          {formatClaimedWinRate(winRate)}
        </span>
      </div>
      <div className="mt-2 h-1.5 w-full overflow-hidden rounded-[2px] bg-[var(--bg-deep)]">
        <div
          className="h-full w-full origin-left"
          style={{
            backgroundColor: barColor,
            transform: `scaleX(${ratio})`,
          }}
        />
      </div>
      <p className="mt-1.5 text-[11px] text-[var(--ink-muted)] tabular-nums">
        {summaryText}
        {games > 0 && wins === 0 ? '' : ''}
      </p>
    </div>
  )
}

/**
 * Cloud claimed-player statistics card rendered in parchment grimoire style,
 * visually distinguished from local storyteller statistics.
 */
export function ClaimedPlayerStatsCard({
  stats,
  loading = false,
  className = '',
}: ClaimedPlayerStatsCardProps) {
  const { t } = useLocale()

  return (
    <section
      data-testid="claimed-player-stats-card"
      aria-label={t('common:community.playerStats.title')}
      className={`grimoire-sheet relative overflow-hidden p-4 sm:p-5 ${className}`.trim()}
    >
      <TarotCornerBrackets className="z-10" />

      <div className="relative z-10 space-y-4">
        {/* Heading */}
        <div className="border-b border-[var(--line)] pb-3">
          <p className="font-mono text-[10px] tracking-[0.14em] text-[var(--brass)] uppercase">
            {t('common:community.playerStats.eyebrow')}
          </p>
          <h3 className="heading-card mt-0.5 text-[var(--ink)]">
            {t('common:community.playerStats.title')}
          </h3>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            {t('common:community.playerStats.subtitle')}
          </p>
        </div>

        {loading ? (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2.5">
              {Array.from({ length: 3 }).map((_, idx) => (
                <div
                  key={idx}
                  className="h-16 animate-pulse rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70"
                />
              ))}
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <div className="h-20 animate-pulse rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70" />
              <div className="h-20 animate-pulse rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70" />
            </div>
          </div>
        ) : !stats || stats.totalGames === 0 ? (
          <div className="rounded-[2px] border border-dashed border-[var(--line-ornament)] bg-[var(--bg-panel)]/55 px-4 py-6 text-center">
            <p className="text-xs font-medium text-[var(--ink)]">
              {t('common:community.playerStats.emptyTitle')}
            </p>
            <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
              {t('common:community.playerStats.emptyDesc')}
            </p>
          </div>
        ) : (
          <>
            {/* KPI strip */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-3">
                <p className="text-[11px] text-[var(--ink-muted)]">
                  {t('common:community.playerStats.totalGames')}
                </p>
                <p
                  data-testid="claimed-stats-total-games"
                  className="mt-1 font-mono text-xl font-semibold text-[var(--ink)] tabular-nums"
                >
                  {stats.totalGames}
                </p>
              </div>

              <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-3">
                <p className="text-[11px] text-[var(--ink-muted)]">
                  {t('common:community.playerStats.decidedGames')}
                </p>
                <p
                  data-testid="claimed-stats-decided-games"
                  className="mt-1 font-mono text-xl font-semibold text-[var(--ink)] tabular-nums"
                >
                  {stats.decidedGames}
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--ink-muted)] tabular-nums">
                  {t('common:community.playerStats.recordSummary', {
                    wins: stats.wins,
                    losses: stats.losses,
                  })}
                </p>
              </div>

              <div className="rounded-[2px] border border-[var(--brass)]/45 bg-[#FBF6E8]/70 p-3">
                <p className="text-[11px] text-[var(--ink-muted)]">
                  {t('common:community.playerStats.winRate')}
                </p>
                <p
                  data-testid="claimed-stats-win-rate"
                  className="mt-1 font-mono text-xl font-semibold text-[var(--brass)] tabular-nums"
                >
                  {formatClaimedWinRate(stats.winRate)}
                </p>
              </div>
            </div>

            {/* Good / Evil breakdown */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <AlignmentRateBar
                label={t('common:community.playerStats.goodFaction')}
                games={stats.goodGames}
                wins={stats.goodWins}
                winRate={stats.goodWinRate}
                barColor="#35536B"
                summaryText={t('common:community.playerStats.factionSummary', {
                  games: stats.goodGames,
                  wins: stats.goodWins,
                })}
              />
              <AlignmentRateBar
                label={t('common:community.playerStats.evilFaction')}
                games={stats.evilGames}
                wins={stats.evilWins}
                winRate={stats.evilWinRate}
                barColor="#8E3B36"
                summaryText={t('common:community.playerStats.factionSummary', {
                  games: stats.evilGames,
                  wins: stats.evilWins,
                })}
              />
            </div>

            {/* Top 10 roles */}
            {stats.topRoles.length > 0 ? (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold text-[var(--ink)]">
                  {t('common:community.playerStats.topRolesTitle')}
                </h4>
                <div
                  data-testid="claimed-stats-top-roles"
                  className="grid grid-cols-1 gap-1.5 sm:grid-cols-2"
                >
                  {stats.topRoles.slice(0, 10).map((row, index) => {
                    const faction = toFactionId(row.faction)
                    return (
                      <div
                        key={`${row.roleId ?? row.roleName}-${index}`}
                        className="flex items-center justify-between gap-2 rounded-[2px] border border-[var(--line)]/85 bg-[var(--bg-elevated)] px-2.5 py-1.5"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <RoleIcon
                            role={{
                              id: row.roleId ?? row.roleName,
                              name: row.roleName,
                              faction,
                            }}
                            size={24}
                          />
                          <span
                            className="truncate text-xs font-medium"
                            style={{ color: FACTION_COLOR[faction] }}
                          >
                            {row.roleName}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2 font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                          <span>
                            {t('common:community.playerStats.roleGames', {
                              games: row.games,
                            })}
                          </span>
                          <span className="text-[var(--ink)]">
                            {row.winRate !== null
                              ? t('common:community.playerStats.roleWinRate', {
                                  rate: formatClaimedWinRate(row.winRate),
                                })
                              : t('common:community.playerStats.noData')}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            ) : null}
          </>
        )}
      </div>
    </section>
  )
}
