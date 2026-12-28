import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLocale } from '../../../hooks/useLocale'
import type { GlobalStatsContributorItem } from '../../../lib/globalStatsApi'
import {
  DEFAULT_CONTRIBUTOR_SORT,
  filterAndSortGlobalContributors,
  toggleSortState,
  type GlobalContributorSortKey,
  type SortState,
} from '../../../lib/globalStatsSort'
import { TarotCornerBrackets } from '../../GrimoireOrnaments'
import { CopperplateRankSeal, ObservatoryRateBar } from '../StatsLedgerTabs'
import { UserAvatar } from '../../social/UserAvatar'
import { UserGroupBadge } from '../../social/UserGroupBadge'
import {
  GlobalSortPillBar,
  SortableColumnHeader,
  type SortPillOption,
} from './GlobalSortControls'

/** Leaderboard displaying only opted-in storytellers who also enabled public profiles. */
export function GlobalContributorsSection({
  contributors,
}: {
  contributors: readonly GlobalStatsContributorItem[]
}) {
  const { t } = useLocale()
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortState<GlobalContributorSortKey>>(
    DEFAULT_CONTRIBUTOR_SORT,
  )

  const sortOptions = useMemo<readonly SortPillOption<GlobalContributorSortKey>[]>(
    () => [
      { key: 'eligibleMatches', label: t('stats:global.contributors.colMatches') },
      { key: 'goodRate', label: t('stats:global.contributors.colGoodRate') },
    ],
    [t],
  )

  const visibleContributors = useMemo(
    () => filterAndSortGlobalContributors(contributors, { query, sort }),
    [contributors, query, sort],
  )

  function handleSort(key: GlobalContributorSortKey) {
    setSort((cur) => toggleSortState(cur, key))
  }

  return (
    <div className="grimoire-card relative space-y-3 p-4">
      <TarotCornerBrackets className="z-10" />
      {contributors.length === 0 ? (
        <p className="relative z-10 py-8 text-center text-xs text-[var(--ink-muted)]">
          {t('stats:global.contributors.empty')}
        </p>
      ) : (
        <>
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
            <input
              type="search"
              data-testid="global-contributor-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t('stats:global.contributors.searchPlaceholder')}
              aria-label={t('stats:global.contributors.searchAria')}
              className="min-h-8 w-52 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
            />
            <GlobalSortPillBar
              ariaLabel={t('stats:global.contributors.sortAria')}
              sort={sort}
              options={sortOptions}
              testIdPrefix="global-contributor-sort"
              onSelect={handleSort}
            />
          </div>

          {visibleContributors.length === 0 ? (
            <div className="relative z-10 space-y-2 py-8 text-center">
              <p className="text-xs text-[var(--ink-muted)]">
                {t('stats:global.contributors.filteredEmpty')}
              </p>
              <button
                type="button"
                onClick={() => setQuery('')}
                className="btn-secondary min-h-8 px-3 py-1 text-xs"
              >
                {t('stats:global.filters.clearLocal')}
              </button>
            </div>
          ) : (
            <div className="relative z-10 overflow-x-auto">
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--line)] text-left text-[11px] text-[var(--ink-muted)]">
                    <th className="py-2 pr-3 font-medium">
                      {t('stats:global.contributors.colStoryteller')}
                    </th>
                    <SortableColumnHeader
                      label={t('stats:global.contributors.colMatches')}
                      active={sort.key === 'eligibleMatches'}
                      dir={sort.dir}
                      testId="global-contributor-col-eligibleMatches"
                      className="px-2 py-2"
                      onClick={() => handleSort('eligibleMatches')}
                    />
                    <SortableColumnHeader
                      label={t('stats:global.contributors.colGoodRate')}
                      active={sort.key === 'goodRate'}
                      dir={sort.dir}
                      testId="global-contributor-col-goodRate"
                      className="py-2 pl-2"
                      onClick={() => handleSort('goodRate')}
                    />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]/65 tabular-nums">
                  {visibleContributors.map((c, idx) => (
                    <tr key={c.handle} className="hover:bg-[var(--bg-deep)]/45">
                      <td className="py-2.5 pr-3">
                        <Link
                          to={`/u/${encodeURIComponent(c.handle)}`}
                          className="inline-flex items-center gap-2.5 text-[var(--ink)] hover:text-[var(--accent)]"
                        >
                          <CopperplateRankSeal rank={idx + 1} />
                          <UserAvatar
                            avatarUrl={c.avatarUrl}
                            displayName={c.displayName}
                            handle={c.handle}
                            size="xs"
                          />
                          <span className="font-manuscript text-sm font-medium">
                            {c.displayName}
                          </span>
                          <UserGroupBadge badge={c.groupBadge} />
                          <span className="hidden font-mono text-[11px] text-[var(--ink-muted)] sm:inline">
                            @{c.handle}
                          </span>
                        </Link>
                      </td>
                      <td className="px-2 py-2.5 text-right font-medium text-[var(--ink)]">
                        {c.eligibleMatches}
                      </td>
                      <td className="py-2.5 pl-2 text-right text-[var(--good)]">
                        {c.goodRate !== null ? (
                          <div className="ml-auto flex w-20 flex-col items-end gap-1">
                            <span className="font-medium">{c.goodRate.toFixed(1)}%</span>
                            <ObservatoryRateBar
                              ratio={c.goodRate / 100}
                              color="var(--good)"
                              secondaryColor="var(--evil)"
                              className="h-[3px]"
                            />
                          </div>
                        ) : (
                          <span className="text-[var(--ink-muted)]">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
      <p className="relative z-10 border-t border-[var(--line)]/65 pt-2.5 text-[11px] text-[var(--ink-muted)]">
        {t('stats:global.contributors.privacyNote')}
      </p>
    </div>
  )
}
