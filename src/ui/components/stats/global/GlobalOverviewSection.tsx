import { lazy, Suspense, useMemo } from 'react'
import { useLocale } from '../../../hooks/useLocale'
import type { GlobalStatsBucketItem, GlobalStatsTrendItem } from '../../../lib/globalStatsApi'
import type { EChartsCoreOption } from '../../../lib/echartsSetup'
import {
  GRIMOIRE_AXIS_LINE,
  GRIMOIRE_AXIS_TICK,
  GRIMOIRE_CHART_PALETTE,
  GRIMOIRE_LEGEND_STYLE,
  GRIMOIRE_SPLIT_LINE,
  GRIMOIRE_TOOLTIP_STYLE,
} from '../../../lib/formatPct'
import { TarotCornerBrackets } from '../../GrimoireOrnaments'
import { ObservatoryRateBar } from '../StatsLedgerTabs'

const EChartBox = lazy(() =>
  import('../EChartBox').then((m) => ({ default: m.EChartBox })),
)

const BUCKET_LABEL_KEYS = {
  '5-6': 'stats:global.filters.bucket5_6',
  '7-9': 'stats:global.filters.bucket7_9',
  '10-12': 'stats:global.filters.bucket10_12',
  '13+': 'stats:global.filters.bucket13p',
} as const satisfies Record<GlobalStatsBucketItem['bucket'], string>

/** Overview tab rendering player-count win-rate bars and monthly win-rate trend. */
export function GlobalOverviewSection({
  buckets,
  trend,
}: {
  buckets: readonly GlobalStatsBucketItem[]
  trend: readonly GlobalStatsTrendItem[]
}) {
  const { t } = useLocale()
  const hasBuckets = buckets.some((b) => b.matches > 0)

  const trendOption = useMemo<EChartsCoreOption>(() => {
    const months = trend.map((p) => p.month)
    const goodData = trend.map((p) => p.goodRate)
    const evilData = trend.map((p) =>
      p.goodRate !== null ? Math.round((100 - p.goodRate) * 10) / 10 : null,
    )
    return {
      tooltip: {
        ...GRIMOIRE_TOOLTIP_STYLE,
        trigger: 'axis',
        valueFormatter: (v: unknown) => (typeof v === 'number' ? `${v.toFixed(1)}%` : '—'),
      },
      legend: { ...GRIMOIRE_LEGEND_STYLE, bottom: 0 },
      grid: { left: 42, right: 16, top: 20, bottom: 42 },
      xAxis: {
        type: 'category',
        data: months,
        axisLine: GRIMOIRE_AXIS_LINE,
        axisTick: GRIMOIRE_AXIS_TICK,
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: 100,
        axisLabel: { formatter: '{value}%' },
        splitLine: GRIMOIRE_SPLIT_LINE,
      },
      series: [
        {
          name: t('stats:global.overview.goodLabel'),
          type: 'line',
          smooth: true,
          data: goodData,
          itemStyle: { color: GRIMOIRE_CHART_PALETTE.good },
          lineStyle: { color: GRIMOIRE_CHART_PALETTE.good, width: 2 },
        },
        {
          name: t('stats:global.overview.evilLabel'),
          type: 'line',
          smooth: true,
          data: evilData,
          itemStyle: { color: GRIMOIRE_CHART_PALETTE.evil },
          lineStyle: { color: GRIMOIRE_CHART_PALETTE.evil, width: 2 },
        },
      ],
    }
  }, [trend, t])

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="grimoire-card relative p-4">
        <TarotCornerBrackets className="z-10" />
        <h3 className="heading-card relative z-10 mb-3">
          {t('stats:global.overview.bucketTitle')}
        </h3>
        {!hasBuckets ? (
          <p className="relative z-10 py-8 text-center text-xs text-[var(--ink-muted)]">
            {t('stats:global.overview.bucketEmpty')}
          </p>
        ) : (
          <div className="relative z-10 space-y-3">
            {buckets.map((b) => (
              <div key={b.bucket} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs tabular-nums">
                  <span className="font-medium text-[var(--ink)]">
                    {t(BUCKET_LABEL_KEYS[b.bucket])}
                  </span>
                  <span className="text-[var(--ink-muted)]">
                    {t('stats:global.overview.matchesCount', { count: b.matches })}
                    {b.goodRate !== null ? (
                      <>
                        {' · '}
                        <span className="text-[var(--good)]">
                          {b.goodRate.toFixed(1)}%
                        </span>
                        {' / '}
                        <span className="text-[var(--evil)]">
                          {(100 - b.goodRate).toFixed(1)}%
                        </span>
                      </>
                    ) : null}
                  </span>
                </div>
                <ObservatoryRateBar
                  ratio={b.matches > 0 && b.goodRate !== null ? b.goodRate / 100 : null}
                  color="var(--good)"
                  secondaryColor="var(--evil)"
                  className="h-2 border border-[var(--line)]/70"
                />
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="grimoire-card relative p-4">
        <TarotCornerBrackets className="z-10" />
        <h3 className="heading-card relative z-10 mb-2">
          {t('stats:global.overview.trendTitle')}
        </h3>
        {trend.length === 0 ? (
          <p className="relative z-10 py-8 text-center text-xs text-[var(--ink-muted)]">
            {t('stats:global.overview.trendEmpty')}
          </p>
        ) : (
          <div className="relative z-10">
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
                option={trendOption}
                height={220}
                ariaLabel={t('stats:global.overview.trendTitle')}
              />
            </Suspense>
          </div>
        )}
      </section>
    </div>
  )
}
