import { Link } from 'react-router-dom'
import { useLocale } from '../../../hooks/useLocale'
import type { GlobalStatsContributorItem } from '../../../lib/globalStatsApi'
import { TarotCornerBrackets } from '../../GrimoireOrnaments'
import { CopperplateRankSeal, ObservatoryRateBar } from '../StatsLedgerTabs'
import { UserAvatar } from '../../social/UserAvatar'
import { UserGroupBadge } from '../../social/UserGroupBadge'

/** Leaderboard displaying only opted-in storytellers who also enabled public profiles. */
export function GlobalContributorsSection({
  contributors,
}: {
  contributors: readonly GlobalStatsContributorItem[]
}) {
  const { t } = useLocale()

  return (
    <div className="grimoire-card relative space-y-3 p-4">
      <TarotCornerBrackets className="z-10" />
      {contributors.length === 0 ? (
        <p className="relative z-10 py-8 text-center text-xs text-[var(--ink-muted)]">
          {t('stats:global.contributors.empty')}
        </p>
      ) : (
        <div className="relative z-10 overflow-x-auto">
          <table className="w-full border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--line)] text-left text-[11px] text-[var(--ink-muted)]">
                <th className="py-2 pr-3 font-medium">
                  {t('stats:global.contributors.colStoryteller')}
                </th>
                <th className="px-2 py-2 text-right font-medium">
                  {t('stats:global.contributors.colMatches')}
                </th>
                <th className="py-2 pl-2 text-right font-medium">
                  {t('stats:global.contributors.colGoodRate')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line)]/65 tabular-nums">
              {contributors.map((c, idx) => (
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
      <p className="relative z-10 border-t border-[var(--line)]/65 pt-2.5 text-[11px] text-[var(--ink-muted)]">
        {t('stats:global.contributors.privacyNote')}
      </p>
    </div>
  )
}
