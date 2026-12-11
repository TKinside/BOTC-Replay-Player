import { useMemo } from 'react'
import type { ScriptStatRow } from '@/lib/matchStats'
import {
  formatPct,
  GRIMOIRE_CHART_PALETTE,
  GRIMOIRE_TOOLTIP_STYLE,
  type EChartsCoreOption,
} from '../../lib/echartsSetup'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { EChartBox } from './EChartBox'

interface ScriptStatsSectionProps {
  scripts: readonly ScriptStatRow[]
  selectedScript: string
  onToggleScriptFilter: (scriptName: string) => void
}

/** Script comparison bar chart + detailed per-script breakdown table. */
export function ScriptStatsSection({
  scripts,
  selectedScript,
  onToggleScriptFilter,
}: ScriptStatsSectionProps) {
  const chartScripts = useMemo(() => scripts.slice(0, 8), [scripts])

  const barOption = useMemo<EChartsCoreOption>(() => {
    const names = chartScripts.map((s) => s.scriptName)
    return {
      tooltip: {
        ...GRIMOIRE_TOOLTIP_STYLE,
        trigger: 'axis',
        axisPointer: { type: 'shadow' },
        formatter: (raw: unknown) => {
          const items = Array.isArray(raw) ? raw : [raw]
          const first = items[0] as { dataIndex?: number } | undefined
          const row =
            typeof first?.dataIndex === 'number'
              ? chartScripts[first.dataIndex]
              : undefined
          if (!row) return ''
          return [
            `<div style="font-weight:600;margin-bottom:4px;">${row.scriptName}</div>`,
            `<div>总开局：<b>${row.games}</b>（已完结 ${row.finishedGames}）</div>`,
            `<div>善良胜：<b>${row.goodWins}</b>（${formatPct(row.goodWinRate, 1)}）</div>`,
            `<div>邪恶胜：<b>${row.evilWins}</b>（${formatPct(row.evilWinRate, 1)}）</div>`,
          ].join('')
        },
      },
      legend: {
        top: 0,
        right: 4,
        textStyle: { color: GRIMOIRE_CHART_PALETTE.inkMuted, fontSize: 11 },
      },
      grid: { top: 34, right: 16, bottom: 32, left: 40 },
      xAxis: {
        type: 'category',
        data: names,
        axisLine: { lineStyle: { color: GRIMOIRE_CHART_PALETTE.line } },
        axisLabel: {
          color: GRIMOIRE_CHART_PALETTE.inkMuted,
          fontSize: 11,
          interval: 0,
          formatter: (val: string) =>
            val.length > 8 ? `${val.slice(0, 7)}…` : val,
        },
      },
      yAxis: {
        type: 'value',
        minInterval: 1,
        splitLine: { lineStyle: { color: GRIMOIRE_CHART_PALETTE.gridLine } },
        axisLabel: { color: GRIMOIRE_CHART_PALETTE.inkMuted, fontSize: 11 },
      },
      series: [
        {
          name: '善良胜场',
          type: 'bar',
          barMaxWidth: 26,
          data: chartScripts.map((s) => s.goodWins),
          itemStyle: {
            color: GRIMOIRE_CHART_PALETTE.good,
            borderRadius: [3, 3, 0, 0],
          },
        },
        {
          name: '邪恶胜场',
          type: 'bar',
          barMaxWidth: 26,
          data: chartScripts.map((s) => s.evilWins),
          itemStyle: {
            color: GRIMOIRE_CHART_PALETTE.evil,
            borderRadius: [3, 3, 0, 0],
          },
        },
      ],
    }
  }, [chartScripts])

  return (
    <section
      aria-label="剧本维统计"
      className="grimoire-sheet relative overflow-hidden p-4 sm:p-5"
    >
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="heading-section">剧本维统计</h2>
            <p className="text-xs text-[var(--ink-muted)]">
              按剧本汇总开局次数、善恶胜率与对局节奏；点击列表行可快捷筛选该剧本。
            </p>
          </div>
          {selectedScript && (
            <button
              type="button"
              onClick={() => onToggleScriptFilter(selectedScript)}
              className="btn-ghost px-2 py-1 text-xs text-[var(--accent-soft)]"
            >
              清除剧本筛选：{selectedScript} ×
            </button>
          )}
        </div>

        {scripts.length === 0 ? (
          <p className="rounded-lg border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/40 px-4 py-8 text-center text-xs text-[var(--ink-muted)]">
            当前筛选条件下暂无剧本数据。
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:items-start">
            <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-3">
              <p className="mb-1 text-xs font-medium text-[var(--ink-muted)]">
                各剧本善恶胜场对比（Top {chartScripts.length}）
              </p>
              <EChartBox
                option={barOption}
                height={240}
                ariaLabel="剧本善恶胜场对比柱状图"
              />
            </div>

            <div className="overflow-x-auto rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)]">
              <table className="w-full min-w-[34rem] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--line)] bg-[var(--bg-deep)]/65 text-[var(--ink-muted)]">
                    <th className="px-3 py-2 font-medium">剧本</th>
                    <th className="px-2.5 py-2 font-medium text-right">局数</th>
                    <th className="px-2.5 py-2 font-medium text-right">善良胜率</th>
                    <th className="px-2.5 py-2 font-medium text-right">邪恶胜率</th>
                    <th className="px-2.5 py-2 font-medium text-right">均人数</th>
                    <th className="px-2.5 py-2 font-medium text-right">均夜/天</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]/60 tabular-nums">
                  {scripts.map((row) => {
                    const active = selectedScript === row.scriptName
                    return (
                      <tr
                        key={row.scriptName}
                        onClick={() => onToggleScriptFilter(row.scriptName)}
                        className={`cursor-pointer transition-colors ${
                          active
                            ? 'bg-[var(--accent)]/8'
                            : 'hover:bg-[var(--bg-deep)]/45'
                        }`}
                      >
                        <td className="px-3 py-2.5 font-medium text-[var(--ink)]">
                          <span>{row.scriptName}</span>
                          {row.ongoing > 0 && (
                            <span className="ml-1.5 text-[10px] font-normal text-[var(--ink-muted)]">
                              ({row.ongoing} 进行中)
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-2.5 text-right">{row.games}</td>
                        <td className="px-2.5 py-2.5 text-right text-[var(--good)]">
                          {formatPct(row.goodWinRate)}
                          <span className="ml-1 text-[10px] text-[var(--ink-muted)]">
                            ({row.goodWins})
                          </span>
                        </td>
                        <td className="px-2.5 py-2.5 text-right text-[var(--evil)]">
                          {formatPct(row.evilWinRate)}
                          <span className="ml-1 text-[10px] text-[var(--ink-muted)]">
                            ({row.evilWins})
                          </span>
                        </td>
                        <td className="px-2.5 py-2.5 text-right">
                          {row.avgPlayers.toFixed(1)}
                        </td>
                        <td className="px-2.5 py-2.5 text-right text-[var(--ink-muted)]">
                          {row.avgNights.toFixed(1)} / {row.avgDays.toFixed(1)}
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
    </section>
  )
}
