import { useMemo, useState } from 'react'
import { useLocale } from '../../../hooks/useLocale'
import { FACTION_COLOR } from '../../../lib/factionColor'
import type {
  GlobalStatsFactionFilter,
  GlobalStatsRoleItem,
} from '../../../lib/globalStatsApi'
import {
  countGlobalRolesByFaction,
  DEFAULT_ROLE_SORT,
  filterAndSortGlobalRoles,
  toggleSortState,
  type GlobalRoleOriginFilter,
  type GlobalRoleSortKey,
  type SortState,
} from '../../../lib/globalStatsSort'
import { TarotCornerBrackets } from '../../GrimoireOrnaments'
import { CopperplateRankSeal, ObservatoryRateBar } from '../StatsLedgerTabs'
import {
  GlobalSortPillBar,
  SortableColumnHeader,
  type SortPillOption,
} from './GlobalSortControls'

const FACTION_OPTIONS = [
  { id: 'all', labelKey: 'stats:global.roles.factionAll' },
  { id: 'townsfolk', labelKey: 'stats:global.roles.factionTownsfolk' },
  { id: 'outsider', labelKey: 'stats:global.roles.factionOutsider' },
  { id: 'minion', labelKey: 'stats:global.roles.factionMinion' },
  { id: 'demon', labelKey: 'stats:global.roles.factionDemon' },
  { id: 'traveler', labelKey: 'stats:global.roles.factionTraveler' },
] as const satisfies ReadonlyArray<{ id: GlobalStatsFactionFilter; labelKey: string }>

const ORIGIN_OPTIONS = [
  { id: 'all', labelKey: 'stats:global.roles.originAll' },
  { id: 'official', labelKey: 'stats:global.roles.originOfficial' },
  { id: 'custom', labelKey: 'stats:global.roles.originCustom' },
] as const satisfies ReadonlyArray<{ id: GlobalRoleOriginFilter; labelKey: string }>

/** Role win-rate, pick-rate, and survival leaderboard with client-side search, origin, faction counts, and bidirectional sorting. */
export function GlobalRoleSection({ roles }: { roles: readonly GlobalStatsRoleItem[] }) {
  const { locale, t } = useLocale()
  const [faction, setFaction] = useState<GlobalStatsFactionFilter>('all')
  const [origin, setOrigin] = useState<GlobalRoleOriginFilter>('all')
  const [query, setQuery] = useState('')
  const [hideLowDiversity, setHideLowDiversity] = useState(false)
  const [sort, setSort] = useState<SortState<GlobalRoleSortKey>>(DEFAULT_ROLE_SORT)

  const sortOptions = useMemo<readonly SortPillOption<GlobalRoleSortKey>[]>(
    () => [
      { key: 'appearances', label: t('stats:global.roles.colAppearances') },
      { key: 'pickRate', label: t('stats:global.roles.colPickRate') },
      { key: 'winRate', label: t('stats:global.roles.colWinRate') },
      { key: 'survivalRate', label: t('stats:global.roles.colSurvivalRate') },
    ],
    [t],
  )

  const factionCounts = useMemo(
    () => countGlobalRolesByFaction(roles, { origin, hideLowDiversity }),
    [roles, origin, hideLowDiversity],
  )

  const visibleRoles = useMemo(
    () =>
      filterAndSortGlobalRoles(roles, {
        faction,
        origin,
        query,
        hideLowDiversity,
        sort,
      }),
    [roles, faction, origin, query, hideLowDiversity, sort],
  )

  function handleSort(key: GlobalRoleSortKey) {
    setSort((cur) => toggleSortState(cur, key))
  }

  if (roles.length === 0) {
    return (
      <div className="grimoire-card relative px-6 py-12 text-center">
        <TarotCornerBrackets className="z-10" />
        <p className="font-manuscript text-sm text-[var(--ink)]">
          {t('stats:global.roles.empty')}
        </p>
        <p className="mt-1.5 text-xs text-[var(--ink-muted)]">
          {t('stats:global.roles.emptyHint')}
        </p>
      </div>
    )
  }

  const hasLocalFilter =
    query.trim() !== '' || origin !== 'all' || faction !== 'all' || hideLowDiversity

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            data-testid="global-role-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('stats:global.roles.searchPlaceholder')}
            aria-label={t('stats:global.roles.searchAria')}
            className="min-h-8 w-48 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
          />

          <div
            role="group"
            aria-label={t('stats:global.roles.originAria')}
            className="inline-flex overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]"
          >
            {ORIGIN_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`global-role-origin-${opt.id}`}
                aria-pressed={origin === opt.id}
                onClick={() => setOrigin(opt.id)}
                className={`min-h-8 px-2.5 py-1 text-xs transition-colors touch-manipulation ${
                  origin === opt.id
                    ? 'bg-[var(--bg-elevated)] font-medium text-[var(--accent)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {t(opt.labelKey)}
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="global-role-hide-low-diversity"
            aria-pressed={hideLowDiversity}
            onClick={() => setHideLowDiversity((cur) => !cur)}
            className={`min-h-8 rounded-[2px] border px-2.5 py-1 text-xs transition-colors touch-manipulation ${
              hideLowDiversity
                ? 'border-[var(--brass)] bg-[var(--bg-elevated)] font-medium text-[var(--accent)]'
                : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {t('stats:global.filters.hideLowDiversity')}
          </button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1.5">
          {FACTION_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-testid={`global-role-faction-${opt.id}`}
              aria-pressed={faction === opt.id}
              onClick={() => setFaction(opt.id)}
              className={`min-h-8 rounded-[2px] border px-2.5 py-1 text-xs transition-colors touch-manipulation ${
                faction === opt.id
                  ? 'border-[var(--brass)] bg-[var(--bg-elevated)] font-medium text-[var(--accent)]'
                  : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <span>{t(opt.labelKey)}</span>
              <span className="ml-1 font-mono text-[10px] opacity-75 tabular-nums">
                {factionCounts[opt.id]}
              </span>
            </button>
          ))}
        </div>

        <GlobalSortPillBar
          ariaLabel={t('stats:global.roles.sortAria')}
          sort={sort}
          options={sortOptions}
          testIdPrefix="global-role-sort"
          onSelect={handleSort}
        />
      </div>

      {visibleRoles.length === 0 ? (
        <div className="grimoire-card relative space-y-2.5 px-6 py-10 text-center">
          <TarotCornerBrackets className="z-10" />
          <p className="relative z-10 text-xs text-[var(--ink-muted)]">
            {t('stats:global.roles.filteredEmpty')}
          </p>
          {hasLocalFilter ? (
            <button
              type="button"
              onClick={() => {
                setQuery('')
                setOrigin('all')
                setFaction('all')
                setHideLowDiversity(false)
              }}
              className="btn-secondary relative z-10 min-h-8 px-3 py-1 text-xs"
            >
              {t('stats:global.filters.clearLocal')}
            </button>
          ) : null}
        </div>
      ) : (
        <div className="grimoire-card relative overflow-hidden p-3 sm:p-4">
          <TarotCornerBrackets className="z-10" />
          <div className="relative z-10 overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--line)] text-left text-[11px] text-[var(--ink-muted)]">
                  <th className="w-9 py-2 pr-2 text-center font-medium">
                    {t('stats:observatory.colRank', { defaultValue: '#' })}
                  </th>
                  <th className="py-2 pr-3 font-medium">
                    {t('stats:global.roles.colRole')}
                  </th>
                  <th className="px-2 py-2 font-medium">
                    {t('stats:global.roles.colFaction')}
                  </th>
                  <SortableColumnHeader
                    label={t('stats:global.roles.colAppearances')}
                    active={sort.key === 'appearances'}
                    dir={sort.dir}
                    testId="global-role-col-appearances"
                    className="px-2 py-2"
                    onClick={() => handleSort('appearances')}
                  />
                  <SortableColumnHeader
                    label={t('stats:global.roles.colPickRate')}
                    active={sort.key === 'pickRate'}
                    dir={sort.dir}
                    testId="global-role-col-pickRate"
                    className="px-2 py-2"
                    onClick={() => handleSort('pickRate')}
                  />
                  <SortableColumnHeader
                    label={t('stats:global.roles.colWinRate')}
                    active={sort.key === 'winRate'}
                    dir={sort.dir}
                    testId="global-role-col-winRate"
                    className="px-2 py-2"
                    onClick={() => handleSort('winRate')}
                  />
                  <SortableColumnHeader
                    label={t('stats:global.roles.colSurvivalRate')}
                    active={sort.key === 'survivalRate'}
                    dir={sort.dir}
                    testId="global-role-col-survivalRate"
                    className="py-2 pl-2"
                    onClick={() => handleSort('survivalRate')}
                  />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]/65 tabular-nums">
                {visibleRoles.map((r, idx) => {
                  const factionColor =
                    FACTION_COLOR[r.faction as keyof typeof FACTION_COLOR] ??
                    FACTION_COLOR.unknown
                  return (
                    <tr key={r.roleKey} className="hover:bg-[var(--bg-deep)]/45">
                      <td className="w-9 py-2 pr-2 text-center">
                        <CopperplateRankSeal rank={idx + 1} />
                      </td>
                      <td className="py-2 pr-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium" style={{ color: factionColor }}>
                            {locale === 'en' ? r.nameEn : r.nameZh}
                          </span>
                          {!r.isOfficial ? (
                            <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/70 px-1 py-0.5 text-[10px] text-[var(--ink-muted)]">
                              {t('stats:global.badge.custom')}
                            </span>
                          ) : null}
                          {r.lowDiversity ? (
                            <span className="rounded-[2px] border border-[var(--brass)]/45 bg-[#F7F0DE] px-1 py-0.5 text-[10px] text-[#7A5C22]">
                              {t('stats:global.badge.lowDiversity')}
                            </span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-2 py-2 text-[var(--ink-muted)]">
                        {t(`common:faction.${r.faction}`, { defaultValue: r.faction })}
                      </td>
                      <td className="px-2 py-2 text-right font-medium text-[var(--ink)]">
                        {r.appearances}
                      </td>
                      <td className="px-2 py-2 text-right text-[var(--ink-muted)]">
                        {r.pickRate !== null ? `${r.pickRate.toFixed(1)}%` : '—'}
                      </td>
                      <td className="px-2 py-2 text-right font-medium text-[var(--ink)]">
                        {r.winRate !== null ? (
                          <div className="ml-auto flex w-20 flex-col items-end gap-1">
                            <span>{r.winRate.toFixed(1)}%</span>
                            <ObservatoryRateBar
                              ratio={r.winRate / 100}
                              color={factionColor}
                              className="h-[3px]"
                            />
                          </div>
                        ) : (
                          <span className="text-[var(--ink-muted)]">—</span>
                        )}
                      </td>
                      <td className="py-2 pl-2 text-right text-[var(--ink-muted)]">
                        {r.survivalRate !== null ? `${r.survivalRate.toFixed(1)}%` : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}
