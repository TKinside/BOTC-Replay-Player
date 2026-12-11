import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import type { MatchStatsSummary, StatsOutcomeKind } from '@/lib/matchStats'
import {
  formatPct,
  GRIMOIRE_CHART_PALETTE,
  GRIMOIRE_TOOLTIP_STYLE,
  type EChartsCoreOption,
} from '../../lib/echartsSetup'
import { usePageTransition } from '../../hooks/usePageTransition'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { CountUp } from './CountUp'
import { EChartBox } from './EChartBox'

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

interface StatsOverviewSectionProps {
  summary: MatchStatsSummary
  hideKpi?: boolean
}

/** Crisp 1px 4-cell KPI architectural ruler kept pinned above segmented stats tabs. */
export function StatsKpiRuler({ summary }: { summary: MatchStatsSummary }) {
  const goodPct =
    summary.goodWinRate !== null ? Math.round(summary.goodWinRate * 100) : null
  const evilPct =
    summary.evilWinRate !== null ? 100 - (goodPct ?? 0) : null

  return (
    <section
      aria-label="核心对局指标"
      className="grimoire-sheet overflow-hidden p-px"
    >
      <div className="grid grid-cols-1 gap-px bg-[var(--line)] sm:grid-cols-2 lg:grid-cols-4">
        <div className="bg-[var(--bg-elevated)] px-4 py-3.5">
          <p className="text-[11px] text-[var(--ink-muted)]">总对局数</p>
          <p className="font-manuscript mt-1 text-2xl font-semibold text-[var(--ink)] tabular-nums">
            <CountUp value={summary.totalMatches} />
          </p>
          <p className="mt-1 text-xs text-[var(--ink-muted)] tabular-nums">
            已完结 {summary.finishedMatches} · 进行中 {summary.ongoingMatches}
          </p>
        </div>

        <div className="bg-[var(--bg-elevated)] px-4 py-3.5">
          <p className="text-[11px] text-[var(--ink-muted)]">善恶胜率（不含平局）</p>
          <p className="font-manuscript mt-1 text-2xl font-semibold tabular-nums">
            {goodPct !== null && evilPct !== null ? (
              <>
                <span className="text-[var(--good)]">
                  <CountUp value={goodPct} />%
                </span>
                <span className="mx-1.5 text-base text-[var(--ink-muted)]">/</span>
                <span className="text-[var(--evil)]">
                  <CountUp value={evilPct} />%
                </span>
              </>
            ) : (
              <span className="text-[var(--ink-muted)]">—</span>
            )}
          </p>
          <p className="mt-1 text-xs text-[var(--ink-muted)] tabular-nums">
            善 {summary.goodWins} 胜 · 恶 {summary.evilWins} 胜
            {summary.draws > 0 ? ` · 平 ${summary.draws}` : ''}
            {summary.customWins > 0 ? ` · 他 ${summary.customWins}` : ''}
          </p>
        </div>

        <div className="bg-[var(--bg-elevated)] px-4 py-3.5">
          <p className="text-[11px] text-[var(--ink-muted)]">平均规模与节奏</p>
          <p className="font-manuscript mt-1 text-2xl font-semibold text-[var(--ink)] tabular-nums">
            {summary.totalMatches > 0 ? (
              <>
                <CountUp value={summary.avgPlayers} decimals={1} /> 人
              </>
            ) : (
              '—'
            )}
          </p>
          <p className="mt-1 text-xs text-[var(--ink-muted)] tabular-nums">
            平均 {summary.avgNights.toFixed(1)} 夜 · {summary.avgDays.toFixed(1)} 天
          </p>
        </div>

        <div className="bg-[var(--bg-elevated)] px-4 py-3.5">
          <p className="text-[11px] text-[var(--ink-muted)]">参与覆盖广度</p>
          <p className="font-manuscript mt-1 text-2xl font-semibold text-[var(--ink)] tabular-nums">
            <CountUp value={summary.uniquePlayerCount} /> 人
          </p>
          <p className="mt-1 text-xs text-[var(--ink-muted)] tabular-nums">
            共覆盖 {summary.uniqueScriptCount} 个剧本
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
            `<div>善良累计胜率：<b>${formatPct(pt.cumulativeGoodRate, 1)}</b></div>`,
            `<div>邪恶累计胜率：<b>${formatPct(pt.cumulativeEvilRate, 1)}</b></div>`,
          ].join('')
        },
      },
      legend: {
        top: 0,
        right: 4,
        textStyle: { color: GRIMOIRE_CHART_PALETTE.inkMuted, fontSize: 11 },
      },
      grid: { top: 34, right: 16, bottom: 26, left: 42 },
      xAxis: {
        type: 'category',
        data: labels,
        axisLine: { lineStyle: { color: GRIMOIRE_CHART_PALETTE.line } },
        axisLabel: { color: GRIMOIRE_CHART_PALETTE.inkMuted, fontSize: 11 },
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: 100,
        splitLine: { lineStyle: { color: GRIMOIRE_CHART_PALETTE.gridLine } },
        axisLabel: {
          color: GRIMOIRE_CHART_PALETTE.inkMuted,
          fontSize: 11,
          formatter: '{value}%',
        },
      },
      series: [
        {
          name: '善良累计胜率',
          type: 'line',
          smooth: true,
          symbolSize: 6,
          connectNulls: true,
          data: goodSeries,
          itemStyle: { color: GRIMOIRE_CHART_PALETTE.good },
          lineStyle: { width: 2.5, color: GRIMOIRE_CHART_PALETTE.good },
          areaStyle: { color: GRIMOIRE_CHART_PALETTE.goodSoft },
        },
        {
          name: '邪恶累计胜率',
          type: 'line',
          smooth: true,
          symbolSize: 6,
          connectNulls: true,
          data: evilSeries,
          itemStyle: { color: GRIMOIRE_CHART_PALETTE.evil },
          lineStyle: { width: 2.5, color: GRIMOIRE_CHART_PALETTE.evil },
          areaStyle: { color: GRIMOIRE_CHART_PALETTE.evilSoft },
        },
      ],
    }
  }, [summary.trend])

  const donutOption = useMemo<EChartsCoreOption>(() => {
    const slices = [
      {
        name: '善良阵营胜',
        value: summary.goodWins,
        itemStyle: { color: GRIMOIRE_CHART_PALETTE.good },
      },
      {
        name: '邪恶阵营胜',
        value: summary.evilWins,
        itemStyle: { color: GRIMOIRE_CHART_PALETTE.evil },
      },
      {
        name: '平局',
        value: summary.draws,
        itemStyle: { color: GRIMOIRE_CHART_PALETTE.draw },
      },
      {
        name: '自定义阵营胜',
        value: summary.customWins,
        itemStyle: { color: GRIMOIRE_CHART_PALETTE.custom },
      },
    ].filter((item) => item.value > 0)

    return {
      tooltip: {
        ...GRIMOIRE_TOOLTIP_STYLE,
        trigger: 'item',
        formatter: '{b}：{c} 局 ({d}%)',
      },
      legend: {
        bottom: 0,
        textStyle: { color: GRIMOIRE_CHART_PALETTE.inkMuted, fontSize: 11 },
      },
      series: [
        {
          name: '对局胜负分布',
          type: 'pie',
          radius: ['46%', '72%'],
          center: ['50%', '45%'],
          avoidLabelOverlap: true,
          itemStyle: {
            borderColor: GRIMOIRE_CHART_PALETTE.paper,
            borderWidth: 2,
          },
          label: {
            show: true,
            color: GRIMOIRE_CHART_PALETTE.ink,
            fontSize: 11,
            formatter: '{b}\n{c} 局',
          },
          data: slices,
        },
      ],
    }
  }, [summary.goodWins, summary.evilWins, summary.draws, summary.customWins])

  return (
    <section aria-label="全局统计总览" className="flex flex-col gap-4">
      {!hideKpi ? <StatsKpiRuler summary={summary} /> : null}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <div className="grimoire-sheet relative overflow-hidden p-4">
          <TarotCornerBrackets />
          <div className="relative z-10">
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h2 className="heading-section">善恶累计胜率走势</h2>
              <span className="text-[11px] text-[var(--ink-muted)]">
                按已完结局时间正序
              </span>
            </div>
            {summary.trend.length > 0 ? (
              <EChartBox
                option={trendOption}
                height={260}
                ariaLabel="善恶累计胜率走势折线图"
              />
            ) : (
              <p className="flex h-[260px] items-center justify-center rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/40 px-4 text-center text-xs text-[var(--ink-muted)]">
                暂无已完结对局。在日志记录「宣布胜负」或在编辑器顶栏标记胜负后即可展示走势。
              </p>
            )}
          </div>
        </div>

        <div className="grimoire-sheet relative overflow-hidden p-4">
          <TarotCornerBrackets />
          <div className="relative z-10">
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <h2 className="heading-section">胜负结果分布</h2>
              <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                已完结 {summary.finishedMatches} 局
              </span>
            </div>
            {summary.finishedMatches > 0 ? (
              <EChartBox
                option={donutOption}
                height={260}
                ariaLabel="胜负结果分布环形图"
              />
            ) : (
              <p className="flex h-[260px] items-center justify-center rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/40 px-4 text-center text-xs text-[var(--ink-muted)]">
                暂无已完结局结果
              </p>
            )}
          </div>
        </div>
      </div>

      {summary.recentMatches.length > 0 && (
        <div className="grimoire-sheet relative overflow-hidden p-4">
          <TarotCornerBrackets />
          <div className="relative z-10">
            <h2 className="heading-section mb-3">近期对局速览</h2>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {summary.recentMatches.map((m) => (
                <Link
                  key={m.matchId}
                  to={`/matches/${m.matchId}`}
                  onClick={(e) => pageTransition(e, `/matches/${m.matchId}`)}
                  className="flex flex-col justify-between gap-1.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2.5 transition-colors hover:border-[var(--brass)]"
                >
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
                    {m.scriptName} · {m.playerCount} 人 · {m.nightCount}夜{m.dayCount}天 · {m.dateLabel}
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
