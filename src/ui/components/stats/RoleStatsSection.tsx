import { useMemo, useState } from 'react'
import type { FactionId } from '@/domain'
import type { RoleStatRow } from '@/lib/matchStats'
import { getRoleMentionSearchNames } from '@/lib/roleLocalization'
import { useLocale } from '../../hooks/useLocale'
import { formatPct } from '../../lib/echartsSetup'
import { FACTION_COLOR, getFactionLabel } from '../../lib/factionColor'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { RoleIcon } from '../RoleIcon'

type RoleSortKey = 'games' | 'winRate' | 'survivalRate'
type FactionFilter = 'all' | FactionId

interface RoleStatsSectionProps {
  roles: readonly RoleStatRow[]
  minGames: number
}

const FACTION_TAB_IDS: readonly FactionFilter[] = [
  'all',
  'townsfolk',
  'outsider',
  'minion',
  'demon',
  'traveler',
]

/** Role appearance & win/survival leaderboard strictly honoring untouched RoleIcon discs. */
export function RoleStatsSection({ roles, minGames }: RoleStatsSectionProps) {
  const { locale, t } = useLocale()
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
      if (
        q &&
        !getRoleMentionSearchNames(row.role).some((name) =>
          name.toLowerCase().includes(q),
        )
      ) {
        return false
      }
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
      aria-label={t('stats:roles.ariaLabel')}
      className="grimoire-sheet relative overflow-hidden p-4 sm:p-5"
    >
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col gap-4">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <h2 className="heading-section">{t('stats:roles.title')}</h2>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('stats:roles.searchPlaceholder')}
              aria-label={t('stats:roles.searchAria')}
              className="min-h-9 w-40 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)]"
            />
            <div className="inline-flex gap-1">
              {(
                [
                  ['games', t('stats:roles.sortGames')],
                  ['winRate', t('stats:roles.sortWinRate')],
                  ['survivalRate', t('stats:roles.sortSurvivalRate')],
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
          aria-label={t('stats:roles.filterAria')}
          className="flex flex-wrap gap-1.5"
        >
          {FACTION_TAB_IDS.map((tabId) => {
            const count =
              tabId === 'all'
                ? roles.length
                : (countsByFaction.get(tabId) ?? 0)
            const active = faction === tabId
            const label =
              tabId === 'all'
                ? t('stats:roles.filterAll')
                : getFactionLabel(tabId, locale)
            return (
              <button
                key={tabId}
                type="button"
                aria-pressed={active}
                onClick={() => setFaction(tabId)}
                className={`min-h-8 rounded-[2px] border px-3 py-1 text-xs transition-colors touch-manipulation ${
                  active
                    ? 'border-[var(--brass)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)] shadow-xs'
                    : 'border-[var(--line)] bg-[var(--bg-deep)]/60 text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {label}
                <span className="ml-1 text-[10px] opacity-75 tabular-nums">
                  {count}
                </span>
              </button>
            )
          })}
        </div>

        {visibleRoles.length === 0 ? (
          <p className="rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/40 px-4 py-8 text-center text-xs text-[var(--ink-muted)]">
            {roles.length === 0 && minGames > 1
              ? t('stats:roles.emptyMinGames', { count: minGames })
              : t('stats:roles.empty')}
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
                      <span className="shrink-0 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
                        {getFactionLabel(row.role.faction, locale)}
                      </span>
                    </div>

                    <div className="mt-1 flex items-center justify-between text-xs text-[var(--ink-muted)] tabular-nums">
                      <span>{t('stats:roles.appearances', { count: row.games })}</span>
                      <span>
                        {t('stats:roles.winRate')}{' '}
                        <strong className="text-[var(--ink)]">
                          {formatPct(row.winRate)}
                        </strong>
                        {row.decidedGames > 0 && (
                          <span className="ml-0.5 text-[10px]">
                            ({row.wins}/{row.decidedGames})
                          </span>
                        )}
                      </span>
                      <span>
                        {t('stats:roles.survival', { pct: formatPct(row.survivalRate) })}
                      </span>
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
                        {t('stats:roles.frequentPlayers')}
                        {row.topPlayers
                          .map((tp) => `${tp.displayName}(${tp.count})`)
                          .join(locale === 'en' ? ', ' : '、')}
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
