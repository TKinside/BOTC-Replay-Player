import { useLocale } from '../../../hooks/useLocale'
import type { GlobalStatsPayload } from '../../../lib/globalStatsApi'
import { CountUp } from '../CountUp'

/**
 * 4-cell architectural KPI summary ruler for the global leaderboard.
 * Kept exported for compatibility; `StatsObservatoryHero` replaces its primary usage on `/stats/global`.
 */
export function GlobalKpiRuler({
  overview,
}: {
  overview: GlobalStatsPayload['overview']
}) {
  const { t } = useLocale()
  const goodPct = overview.goodRate !== null ? Math.round(overview.goodRate) : null
  const evilPct = overview.evilRate !== null ? 100 - (goodPct ?? 0) : null

  return (
    <section
      aria-label={t('stats:kpi.ariaLabel')}
      className="grimoire-sheet overflow-hidden p-px"
    >
      <div className="grid grid-cols-2 gap-px bg-[var(--line)] lg:grid-cols-4">
        <div className="bg-[var(--bg-elevated)] px-3 py-2.5 sm:px-4 sm:py-3.5">
          <p className="text-[11px] text-[var(--ink-muted)]">
            {t('stats:global.kpi.eligibleMatches')}
          </p>
          <p className="font-manuscript mt-0.5 text-xl font-semibold text-[var(--ink)] tabular-nums sm:mt-1 sm:text-2xl">
            <CountUp value={overview.eligibleMatches} />
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--ink-muted)] tabular-nums sm:mt-1 sm:text-xs">
            {overview.eligibleMatches > 0
              ? t('stats:global.kpi.avgPlayers', { count: overview.avgPlayers.toFixed(1) })
              : '—'}
          </p>
        </div>

        <div className="bg-[var(--bg-elevated)] px-3 py-2.5 sm:px-4 sm:py-3.5">
          <p className="text-[11px] text-[var(--ink-muted)]">
            {t('stats:global.kpi.storytellers')}
          </p>
          <p className="font-manuscript mt-0.5 text-xl font-semibold text-[var(--ink)] tabular-nums sm:mt-1 sm:text-2xl">
            <CountUp value={overview.storytellerCount} />
          </p>
        </div>

        <div className="bg-[var(--bg-elevated)] px-3 py-2.5 sm:px-4 sm:py-3.5">
          <p className="text-[11px] text-[var(--ink-muted)]">
            {t('stats:global.kpi.goodEvilRate')}
          </p>
          <p className="font-manuscript mt-0.5 text-xl font-semibold tabular-nums sm:mt-1 sm:text-2xl">
            {goodPct !== null && evilPct !== null ? (
              <>
                <span className="text-[var(--good)]">
                  <CountUp value={goodPct} />%
                </span>
                <span className="mx-1 text-sm text-[var(--ink-muted)] sm:mx-1.5 sm:text-base">
                  /
                </span>
                <span className="text-[var(--evil)]">
                  <CountUp value={evilPct} />%
                </span>
              </>
            ) : (
              <span className="text-[var(--ink-muted)]">—</span>
            )}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--ink-muted)] tabular-nums sm:mt-1 sm:text-xs">
            {t('stats:kpi.breakdown', {
              good: overview.goodWins,
              evil: overview.evilWins,
            })}
          </p>
          {goodPct !== null && evilPct !== null ? (
            <div
              aria-hidden="true"
              className="mt-1.5 flex h-[2px] w-full overflow-hidden bg-[var(--line)]/60"
            >
              <span
                className="h-full bg-[var(--good)]"
                style={{ width: `${goodPct}%` }}
              />
              <span
                className="h-full bg-[var(--evil)]"
                style={{ width: `${evilPct}%` }}
              />
            </div>
          ) : null}
        </div>

        <div className="bg-[var(--bg-elevated)] px-3 py-2.5 sm:px-4 sm:py-3.5">
          <p className="text-[11px] text-[var(--ink-muted)]">
            {t('stats:global.kpi.qualifiedScripts')}
          </p>
          <p className="font-manuscript mt-0.5 text-xl font-semibold text-[var(--ink)] tabular-nums sm:mt-1 sm:text-2xl">
            <CountUp value={overview.qualifiedScriptsCount} />
          </p>
        </div>
      </div>
    </section>
  )
}
