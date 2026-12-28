import { lazy, Suspense, useMemo } from 'react'
import { Link } from 'react-router-dom'
import type { MatchStatsSummary, StatsOutcomeKind } from '@/lib/matchStats'
import { useLocale } from '../../hooks/useLocale'
import type { EChartsCoreOption } from '../../lib/echartsSetup'
import {
  formatPct,
  GRIMOIRE_AXIS_LINE,
  GRIMOIRE_AXIS_POINTER_LINE,
  GRIMOIRE_AXIS_TICK,
  GRIMOIRE_CHART_PALETTE,
  GRIMOIRE_LEGEND_STYLE,
  GRIMOIRE_SPLIT_LINE,
  GRIMOIRE_TOOLTIP_STYLE,
} from '../../lib/formatPct'
import { usePageTransition } from '../../hooks/usePageTransition'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { CountUp } from './CountUp'
import { ObservatoryRateBar } from './StatsLedgerTabs'

const EChartBox = lazy(() =>
  import('./EChartBox').then((m) => ({ default: m.EChartBox })),
)

function statsOutcomeBadgeClasses(kind: StatsOutcomeKind): string {
  switch (kind) {
    case 'good':
      return 'border-[var(--good)]/35 bg-[var(--good)]/10 text-[var(--good)]'
    case 'evil':
      return 'border-[var(--evil)]/35 bg-[var(--evil)]/10 text-[var(--evil)]'
    case 'draw':
    case 'ended':
      return 'border-[var(--line)] bg-[var(--bg-deep)]/85 text-[var(--ink-muted)]'
    case 'custom':
    case 'ongoing':
      return 'border-[var(--brass)]/45 bg-[var(--brass)]/10 text-[var(--brass)]'
  }
}

function statsOutcomeSpineColor(kind: StatsOutcomeKind): string {
  switch (kind) {
    case 'good':
      return 'var(--good)'
    case 'evil':
      return 'var(--evil)'
    case 'custom':
    case 'ongoing':
      return 'var(--brass)'
    case 'draw':
    case 'ended':
      return 'var(--line)'
  }
}

interface StatsOverviewSectionProps {
  summary: MatchStatsSummary
  hideKpi?: boolean
}

/**
 * Crisp 1px 4-cell KPI architectural ruler.
 * Retained as a named export; `StatsObservatoryHero` replaces its primary usage on `/stats`.
 */
export function StatsKpiRuler({ summary }: { summary: MatchStatsSummary }) {
  const { t } = useLocale()
  const goodPct =
    summary.goodWinRate !== null ? Math.round(summary.goodWinRate * 100) : null
  const evilPct =
    summary.evilWinRate !== null ? 100 - (goodPct ?? 0) : null
  const playersUnit = t('stats:kpi.playersUnit')

  return (
    <section
      aria-label={t('stats:kpi.ariaLabel')}
      className="grimoire-sheet overflow-hidden p-px"
    >
      <div className="grid grid-cols-2 gap-px bg-[var(--line)] lg:grid-cols-4">
        <div className="bg-[var(--bg-elevated)] px-3 py-2.5 sm:px-4 sm:py-3.5">
          <p className="text-[11px] text-[var(--ink-muted)]">{t('stats:kpi.totalMatches')}</p>
          <p className="font-manuscript mt-0.5 text-xl font-semibold text-[var(--ink)] tabular-nums sm:mt-1 sm:text-2xl">
            <CountUp value={summary.totalMatches} />
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--ink-muted)] tabular-nums sm:mt-1 sm:text-xs">
            {t('stats:kpi.finishedOngoing', {
              finished: summary.finishedMatches,
              ongoing: summary.ongoingMatches,
            })}
          </p>
        </div>

        <div className="bg-[var(--bg-elevated)] px-3 py-2.5 sm:px-4 sm:py-3.5">
          <p className="text-[11px] text-[var(--ink-muted)]">{t('stats:kpi.goodEvilWinRate')}</p>
          <p className="font-manuscript mt-0.5 text-xl font-semibold tabular-nums sm:mt-1 sm:text-2xl">
            {goodPct !== null && evilPct !== null ? (
              <>
                <span className="text-[var(--good)]">
                  <CountUp value={goodPct} />%
                </span>
                <span className="mx-1 text-sm text-[var(--ink-muted)] sm:mx-1.5 sm:text-base">/</span>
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
              good: summary.goodWins,
              evil: summary.evilWins,
            })}
            {summary.draws > 0
              ? t('stats:kpi.drawsSuffix', { draws: summary.draws })
              : ''}
            {summary.customWins > 0
              ? t('stats:kpi.customSuffix', { custom: summary.customWins })
              : ''}
          </p>
          {goodPct !== null && evilPct !== null ? (
            <ObservatoryRateBar
              ratio={summary.goodWinRate}
              color="var(--good)"
              secondaryColor="var(--evil)"
              className="mt-1.5 h-[2px]"
            />
          ) : null}
        </div>

        <div className="bg-[var(--bg-elevated)] px-3 py-2.5 sm:px-4 sm:py-3.5">
          <p className="text-[11px] text-[var(--ink-muted)]">{t('stats:kpi.avgPlayers')}</p>
          <p className="font-manuscript mt-0.5 text-xl font-semibold text-[var(--ink)] tabular-nums sm:mt-1 sm:text-2xl">
            {summary.totalMatches > 0 ? (
              <>
                <CountUp value={summary.avgPlayers} decimals={1} />
                {playersUnit ? ` ${playersUnit}` : ''}
              </>
            ) : (
              '—'
            )}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--ink-muted)] tabular-nums sm:mt-1 sm:text-xs">
            {t('stats:kpi.avgDuration', {
              nights: summary.avgNights.toFixed(1),
              days: summary.avgDays.toFixed(1),
            })}
          </p>
        </div>

        <div className="bg-[var(--bg-elevated)] px-3 py-2.5 sm:px-4 sm:py-3.5">
          <p className="text-[11px] text-[var(--ink-muted)]">{t('stats:kpi.playersAndScripts')}</p>
          <p className="font-manuscript mt-0.5 text-xl font-semibold text-[var(--ink)] tabular-nums sm:mt-1 sm:text-2xl">
            <CountUp value={summary.uniquePlayerCount} />
            {playersUnit ? ` ${playersUnit}` : ''}
          </p>
          <p className="mt-0.5 text-[11px] text-[var(--ink-muted)] tabular-nums sm:mt-1 sm:text-xs">
            {t('stats:kpi.scriptCount', { count: summary.uniqueScriptCount })}
          </p>
        </div>
      </div>
    </section>
  )
}

/** Top-level KPI cards, cumulative win-rate trend line, outcome donut, and recent matches strip. */
export function StatsOverviewSection({
  summary,
  hideKpi = false,
}: StatsOverviewSectionProps) {
  const { t } = useLocale()
  const pageTransition = usePageTransition()
  const trendOption = useMemo<EChartsCoreOption>(() => {
    const labels = summary.trend.map(
      (pt) => `#${pt.finishedIndex} ${pt.dateLabel}`,
    )
    const goodSeries = summary.trend.map((pt) =>
      pt.cumulativeGoodRate !== null
        ? Math.round(pt.cumulativeGoodRate * 1000) / 10
        : null,
    )
    const evilSeries = summary.trend.map((pt) =>
      pt.cumulativeEvilRate !== null
        ? Math.round(pt.cumulativeEvilRate * 1000) / 10
        : null,
    )

    return {
      tooltip: {
        ...GRIMOIRE_TOOLTIP_STYLE,
        trigger: 'axis',
        axisPointer: GRIMOIRE_AXIS_POINTER_LINE,
        formatter: (raw: unknown) => {
          const items = Array.isArray(raw) ? raw : [raw]
          const first = items[0] as { dataIndex?: number } | undefined
          const pt =
            typeof first?.dataIndex === 'number'
              ? summary.trend[first.dataIndex]
              : undefined
          if (!pt) return ''
          return [
            `<div style="font-weight:600;margin-bottom:4px;">${pt.title}</div>`,
            `<div style="color:${GRIMOIRE_CHART_PALETTE.inkMuted};margin-bottom:4px;">${pt.scriptName} · ${pt.dateLabel} · ${pt.outcomeLabel}</div>`,
            `<div>${t('stats:overview.tooltipGood')}<b>${formatPct(pt.cumulativeGoodRate, 1)}</b></div>`,
            `<div>${t('stats:overview.tooltipEvil')}<b>${formatPct(pt.cumulativeEvilRate, 1)}</b></div>`,
          ].join('')
        },
      },
      legend: {
        ...GRIMOIRE_LEGEND_STYLE,
        top: 0,
        right: 4,
      },
      grid: { top: 34, right: 16, bottom: 26, left: 42 },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: GRIMOIRE_AXIS_LINE,
        axisTick: GRIMOIRE_AXIS_TICK,
        axisLabel: { color: GRIMOIRE_CHART_PALETTE.inkMuted, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: 100,
        splitLine: GRIMOIRE_SPLIT_LINE,
        axisLabel: {
          color: GRIMOIRE_CHART_PALETTE.inkMuted,
          fontSize: 11,
          formatter: '{value}%',
        },
      },
      series: [
        {
          name: t('stats:overview.goodCumulative'),
          type: 'line',
          smooth: false,
          symbol: 'diamond',
          symbolSize: 7,
          connectNulls: true,
          data: goodSeries,
          itemStyle: {
            color: GRIMOIRE_CHART_PALETTE.paper,
            borderColor: GRIMOIRE_CHART_PALETTE.good,
            borderWidth: 1.5,
          },
          lineStyle: { width: 1.75, color: GRIMOIRE_CHART_PALETTE.good },
          areaStyle: { color: GRIMOIRE_CHART_PALETTE.goodWash },
        },
        {
          name: t('stats:overview.evilCumulative'),
          type: 'line',
          smooth: false,
          symbol: 'diamond',
          symbolSize: 7,
          connectNulls: true,
          data: evilSeries,
          itemStyle: {
            color: GRIMOIRE_CHART_PALETTE.paper,
            borderColor: GRIMOIRE_CHART_PALETTE.evil,
            borderWidth: 1.5,
          },
          lineStyle: { width: 1.75, color: GRIMOIRE_CHART_PALETTE.evil },
          areaStyle: { color: GRIMOIRE_CHART_PALETTE.evilWash },
        },
      ],
    }
  }, [summary.trend, t])

  const donutOption = useMemo<EChartsCoreOption>(() => {
    const slices = [
      {
        name: t('stats:overview.sliceGood'),
        value: summary.goodWins,
        itemStyle: { color: GRIMOIRE_CHART_PALETTE.good },
      },
      {
        name: t('stats:overview.sliceEvil'),
        value: summary.evilWins,
        itemStyle: { color: GRIMOIRE_CHART_PALETTE.evil },
      },
      {
        name: t('stats:overview.sliceDraw'),
        value: summary.draws,
        itemStyle: { color: GRIMOIRE_CHART_PALETTE.draw },
      },
      {
        name: t('stats:overview.sliceCustom'),
        value: summary.customWins,
        itemStyle: { color: GRIMOIRE_CHART_PALETTE.custom },
      },
    ].filter((item) => item.value > 0)

    return {
      tooltip: {
        ...GRIMOIRE_TOOLTIP_STYLE,
        trigger: 'item',
        formatter: t('stats:overview.donutTooltip'),
      },
      legend: {
        ...GRIMOIRE_LEGEND_STYLE,
        bottom: 0,
      },
      series: [
        {
          name: t('stats:overview.distSeriesName'),
          type: 'pie',
          radius: ['48%', '72%'],
          center: ['50%', '45%'],
          avoidLabelOverlap: true,
          itemStyle: {
            borderColor: GRIMOIRE_CHART_PALETTE.paper,
            borderWidth: 1.5,
          },
          labelLine: {
            length: 10,
            length2: 8,
            lineStyle: { color: GRIMOIRE_CHART_PALETTE.line, width: 1 },
          },
          label: {
            show: true,
            color: GRIMOIRE_CHART_PALETTE.ink,
            fontSize: 11,
            formatter: t('stats:overview.donutLabel'),
          },
          data: slices,
        },
      ],
    }
  }, [summary.goodWins, summary.evilWins, summary.draws, summary.customWins, t])

  return (
    <section aria-label={t('stats:overview.ariaLabel')} className="flex flex-col gap-4">
      {!hideKpi ? <StatsKpiRuler summary={summary} /> : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="grimoire-sheet relative overflow-hidden p-4">
          <TarotCornerBrackets />
          <div className="relative z-10">
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h2 className="heading-section">{t('stats:overview.trendTitle')}</h2>
            </div>
            {summary.trend.length > 0 ? (
              <Suspense
                fallback={
                  <div
                    style={{ height: '260px' }}
                    className="w-full rounded-[2px] bg-[var(--bg-deep)]/35"
                    aria-hidden="true"
                  />
                }
              >
                <EChartBox
                  option={trendOption}
                  height={260}
                  ariaLabel={t('stats:overview.trendAria')}
                />
              </Suspense>
            ) : (
              <p className="flex h-[260px] items-center justify-center rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/40 px-4 text-center text-xs text-[var(--ink-muted)]">
                {t('stats:overview.noFinished')}
              </p>
            )}
          </div>
        </div>

        <div className="grimoire-sheet relative overflow-hidden p-4">
          <TarotCornerBrackets />
          <div className="relative z-10">
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h2 className="heading-section">{t('stats:overview.distTitle')}</h2>
              <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                {t('stats:overview.finishedCount', { count: summary.finishedMatches })}
              </span>
            </div>
            {summary.finishedMatches > 0 ? (
              <Suspense
                fallback={
                  <div
                    style={{ height: '260px' }}
                    className="w-full rounded-[2px] bg-[var(--bg-deep)]/35"
                    aria-hidden="true"
                  />
                }
              >
                <EChartBox
                  option={donutOption}
                  height={260}
                  ariaLabel={t('stats:overview.distAria')}
                />
              </Suspense>
            ) : (
              <p className="flex h-[260px] items-center justify-center rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/40 px-4 text-center text-xs text-[var(--ink-muted)]">
                {t('stats:overview.noFinished')}
              </p>
            )}
          </div>
        </div>
      </div>

      {summary.recentMatches.length > 0 && (
        <div className="grimoire-sheet relative overflow-hidden p-4">
          <TarotCornerBrackets />
          <div className="relative z-10">
            <h2 className="heading-section mb-3">{t('stats:overview.recentTitle')}</h2>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {summary.recentMatches.map((m) => (
                <Link
                  key={m.matchId}
                  to={`/matches/${m.matchId}`}
                  onClick={(e) => pageTransition(e, `/matches/${m.matchId}`)}
                  className="relative flex flex-col justify-between gap-1.5 overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] py-2.5 pr-3 pl-3.5 transition-colors hover:border-[var(--brass)]"
                >
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 left-0 w-[2px]"
                    style={{ backgroundColor: statsOutcomeSpineColor(m.outcomeKind) }}
                  />
                  <div className="flex items-start justify-between gap-2">
                    <span className="min-w-0 truncate text-xs font-medium text-[var(--ink)]">
                      {m.title}
                    </span>
                    <span
                      className={`shrink-0 rounded-[2px] border px-1.5 py-0.5 text-[10px] font-medium ${statsOutcomeBadgeClasses(
                        m.outcomeKind,
                      )}`}
                    >
                      {m.outcomeLabel}
                    </span>
                  </div>
                  <p className="truncate text-[11px] text-[var(--ink-muted)] tabular-nums">
                    {t('stats:overview.recentMeta', {
                      script: m.scriptVersion
                        ? `${m.scriptName} · ${m.scriptVersion}`
                        : m.scriptName,
                      players: m.playerCount,
                      nights: m.nightCount,
                      days: m.dayCount,
                      date: m.dateLabel,
                    })}
                  </p>
                </Link>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
