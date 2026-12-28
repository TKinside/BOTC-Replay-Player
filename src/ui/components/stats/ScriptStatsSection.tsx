import { Fragment, lazy, Suspense, useMemo, useState } from 'react'
import { motion } from 'motion/react'
import type { ScriptStatRow } from '@/lib/matchStats'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { motionTransition } from '../../lib/motionPrefs'
import type { EChartsCoreOption } from '../../lib/echartsSetup'
import {
  formatPct,
  GRIMOIRE_AXIS_LINE,
  GRIMOIRE_AXIS_POINTER_SHADOW,
  GRIMOIRE_AXIS_TICK,
  GRIMOIRE_CHART_PALETTE,
  GRIMOIRE_LEGEND_STYLE,
  GRIMOIRE_SPLIT_LINE,
  GRIMOIRE_TOOLTIP_STYLE,
} from '../../lib/formatPct'
import { DisclosureChevronIcon } from '../DraftingIcons'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { CopperplateRankSeal, ObservatoryRateBar } from './StatsLedgerTabs'

const EChartBox = lazy(() =>
  import('./EChartBox').then((m) => ({ default: m.EChartBox })),
)

interface ScriptStatsSectionProps {
  scripts: readonly ScriptStatRow[]
  selectedScript: string
  selectedVersion?: string
  onToggleScriptFilter: (scriptName: string) => void
  onSelectScriptVersion?: (scriptName: string, versionKey: string) => void
}

/** Script comparison bar chart + detailed per-script breakdown table with expandable version rows. */
export function ScriptStatsSection({
  scripts,
  selectedScript,
  selectedVersion = '',
  onToggleScriptFilter,
  onSelectScriptVersion,
}: ScriptStatsSectionProps) {
  const { t } = useLocale()
  const motionOn = useMotionEnabled()
  const [expandedScripts, setExpandedScripts] = useState<Record<string, boolean>>({})
  const chartScripts = useMemo(() => scripts.slice(0, 8), [scripts])

  const barOption = useMemo<EChartsCoreOption>(() => {
    const names = chartScripts.map((s) => s.scriptName)
    return {
      tooltip: {
        ...GRIMOIRE_TOOLTIP_STYLE,
        trigger: 'axis',
        axisPointer: GRIMOIRE_AXIS_POINTER_SHADOW,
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
            `<div>${t('stats:scripts.tooltipTotal', { total: row.games, finished: row.finishedGames })}</div>`,
            `<div>${t('stats:scripts.tooltipGood', { wins: row.goodWins, pct: formatPct(row.goodWinRate, 1) })}</div>`,
            `<div>${t('stats:scripts.tooltipEvil', { wins: row.evilWins, pct: formatPct(row.evilWinRate, 1) })}</div>`,
          ].join('')
        },
      },
      legend: {
        ...GRIMOIRE_LEGEND_STYLE,
        top: 0,
        right: 4,
      },
      grid: { top: 34, right: 16, bottom: 32, left: 40 },
      xAxis: {
        type: 'category',
        data: names,
        axisLine: GRIMOIRE_AXIS_LINE,
        axisTick: GRIMOIRE_AXIS_TICK,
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
        splitLine: GRIMOIRE_SPLIT_LINE,
        axisLabel: { color: GRIMOIRE_CHART_PALETTE.inkMuted, fontSize: 11 },
      },
      series: [
        {
          name: t('stats:scripts.goodWinsSeries'),
          type: 'bar',
          barMaxWidth: 26,
          data: chartScripts.map((s) => s.goodWins),
          itemStyle: {
            color: GRIMOIRE_CHART_PALETTE.good,
            borderColor: '#1B3F68',
            borderWidth: 1,
            borderRadius: [2, 2, 0, 0],
          },
        },
        {
          name: t('stats:scripts.evilWinsSeries'),
          type: 'bar',
          barMaxWidth: 26,
          data: chartScripts.map((s) => s.evilWins),
          itemStyle: {
            color: GRIMOIRE_CHART_PALETTE.evil,
            borderColor: '#772021',
            borderWidth: 1,
            borderRadius: [2, 2, 0, 0],
          },
        },
      ],
    }
  }, [chartScripts, t])

  return (
    <section
      aria-label={t('stats:scripts.ariaLabel')}
      className="grimoire-sheet relative overflow-hidden p-4 sm:p-5"
    >
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col gap-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="heading-section">{t('stats:scripts.title')}</h2>
          {selectedScript && (
            <button
              type="button"
              onClick={() => onToggleScriptFilter(selectedScript)}
              className="btn-ghost px-2 py-1 text-xs text-[var(--accent-soft)]"
            >
              {t('stats:scripts.clearFilter', { name: selectedScript })}
            </button>
          )}
        </div>

        {scripts.length === 0 ? (
          <p className="rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/40 px-4 py-8 text-center text-xs text-[var(--ink-muted)]">
            {t('stats:scripts.empty')}
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] lg:items-start">
            <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-3">
              <p className="mb-1 text-xs font-medium text-[var(--ink-muted)]">
                {t('stats:scripts.barTitle', { count: chartScripts.length })}
              </p>
              <Suspense
                fallback={
                  <div
                    style={{ height: '240px' }}
                    className="w-full rounded-[2px] bg-[var(--bg-deep)]/35"
                    aria-hidden="true"
                  />
                }
              >
                <EChartBox
                  option={barOption}
                  height={240}
                  ariaLabel={t('stats:scripts.barAria')}
                />
              </Suspense>
            </div>

            <div className="overflow-x-auto rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)]">
              <table className="w-full min-w-[36rem] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--line)] bg-[var(--bg-deep)]/65 text-[var(--ink-muted)]">
                    <th className="w-11 px-2.5 py-2 text-center font-medium">
                      {t('stats:observatory.colRank')}
                    </th>
                    <th className="px-3 py-2 font-medium">{t('stats:scripts.colScript')}</th>
                    <th className="px-2.5 py-2 font-medium text-right">{t('stats:scripts.colGames')}</th>
                    <th className="px-2.5 py-2 font-medium text-right">{t('stats:scripts.colGoodWinRate')}</th>
                    <th className="px-2.5 py-2 font-medium text-right">{t('stats:scripts.colEvilWinRate')}</th>
                    <th className="px-2.5 py-2 font-medium text-right">{t('stats:scripts.colAvgPlayers')}</th>
                    <th className="px-2.5 py-2 font-medium text-right">{t('stats:scripts.colAvgDuration')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]/60 tabular-nums">
                  {scripts.map((row, idx) => {
                    const active = selectedScript === row.scriptName
                    const hasMultipleVersions = row.versions.length > 1
                    const isExpanded =
                      hasMultipleVersions &&
                      Boolean(expandedScripts[row.scriptName] || (active && selectedVersion))
                    return (
                      <Fragment key={row.scriptName}>
                        <tr
                          onClick={() => onToggleScriptFilter(row.scriptName)}
                          className={`cursor-pointer transition-colors ${
                            active && !selectedVersion
                              ? 'bg-[var(--accent)]/8'
                              : 'hover:bg-[var(--bg-deep)]/45'
                          }`}
                        >
                          <td className="px-2.5 py-2.5 text-center">
                            <div className="flex items-center justify-center">
                              <CopperplateRankSeal rank={idx + 1} />
                            </div>
                          </td>
                          <td className="px-3 py-2.5 font-medium text-[var(--ink)]">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {hasMultipleVersions ? (
                                <button
                                  type="button"
                                  data-testid={`stats-script-expand-${row.scriptName}`}
                                  aria-expanded={isExpanded}
                                  aria-label={
                                    isExpanded
                                      ? t('stats:scripts.collapseVersionsAria', { name: row.scriptName })
                                      : t('stats:scripts.expandVersionsAria', { name: row.scriptName })
                                  }
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    setExpandedScripts((prev) => ({
                                      ...prev,
                                      [row.scriptName]: !prev[row.scriptName],
                                    }))
                                  }}
                                  className="inline-flex size-5 items-center justify-center rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:border-[var(--brass)] hover:text-[var(--ink)]"
                                >
                                  <DisclosureChevronIcon
                                    open={isExpanded}
                                    motionOn={motionOn}
                                    className="size-3"
                                  />
                                </button>
                              ) : null}
                              <span>{row.scriptName}</span>
                              {hasMultipleVersions ? (
                                <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 py-0.2 text-[10px] font-normal text-[var(--ink-muted)]">
                                  {t('stats:scripts.versionCount', {
                                    count: row.versions.length,
                                  })}
                                </span>
                              ) : null}
                              {row.ongoing > 0 && (
                                <span className="text-[10px] font-normal text-[var(--ink-muted)]">
                                  {t('stats:scripts.ongoing', { count: row.ongoing })}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-2.5 py-2.5 text-right">{row.games}</td>
                          <td className="px-2.5 py-2.5 text-right text-[var(--good)]">
                            <div>
                              {formatPct(row.goodWinRate)}
                              <span className="ml-1 text-[10px] text-[var(--ink-muted)]">
                                ({row.goodWins})
                              </span>
                            </div>
                            <ObservatoryRateBar
                              ratio={row.goodWinRate}
                              color="var(--good)"
                              secondaryColor="var(--evil)"
                              className="mt-1 h-[2px]"
                            />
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
                        {isExpanded
                          ? row.versions.map((ver) => {
                              const verActive =
                                active && selectedVersion === ver.versionKey
                              const verText =
                                ver.versionLabel ?? t('stats:scripts.defaultVersion')
                              return (
                                <motion.tr
                                  key={`${row.scriptName}::${ver.versionKey}`}
                                  data-testid={`stats-script-version-row-${ver.versionKey}`}
                                  initial={motionOn ? { opacity: 0, y: -4 } : false}
                                  animate={{ opacity: 1, y: 0 }}
                                  transition={motionTransition(motionOn, 0.16)}
                                  onClick={() =>
                                    onSelectScriptVersion?.(row.scriptName, ver.versionKey)
                                  }
                                  className={`cursor-pointer transition-colors ${
                                    verActive
                                      ? 'bg-[var(--accent)]/10'
                                      : 'bg-[var(--bg-deep)]/35 hover:bg-[var(--bg-deep)]/65'
                                  }`}
                                >
                                  <td className="border-l-[3px] border-l-[var(--brass)]/75 px-2.5 py-2 text-center text-[10px] text-[var(--ink-muted)]">
                                    ·
                                  </td>
                                  <td className="py-2 pr-3 pl-5 text-[11px] text-[var(--ink)]">
                                    <span className="inline-flex items-center gap-1.5">
                                      <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.2 font-medium">
                                        {verText}
                                      </span>
                                      {ver.ongoing > 0 && (
                                        <span className="text-[10px] text-[var(--ink-muted)]">
                                          {t('stats:scripts.ongoing', { count: ver.ongoing })}
                                        </span>
                                      )}
                                    </span>
                                  </td>
                                  <td className="px-2.5 py-2 text-right text-[11px]">
                                    {ver.games}
                                  </td>
                                  <td className="px-2.5 py-2 text-right text-[11px] text-[var(--good)]">
                                    <div>
                                      {formatPct(ver.goodWinRate)}
                                      <span className="ml-1 text-[10px] text-[var(--ink-muted)]">
                                        ({ver.goodWins})
                                      </span>
                                    </div>
                                    <ObservatoryRateBar
                                      ratio={ver.goodWinRate}
                                      color="var(--good)"
                                      secondaryColor="var(--evil)"
                                      className="mt-1 h-[2px]"
                                    />
                                  </td>
                                  <td className="px-2.5 py-2 text-right text-[11px] text-[var(--evil)]">
                                    {formatPct(ver.evilWinRate)}
                                    <span className="ml-1 text-[10px] text-[var(--ink-muted)]">
                                      ({ver.evilWins})
                                    </span>
                                  </td>
                                  <td className="px-2.5 py-2 text-right text-[11px]">
                                    {ver.avgPlayers.toFixed(1)}
                                  </td>
                                  <td className="px-2.5 py-2 text-right text-[11px] text-[var(--ink-muted)]">
                                    {ver.avgNights.toFixed(1)} / {ver.avgDays.toFixed(1)}
                                  </td>
                                </motion.tr>
                              )
                            })
                          : null}
                      </Fragment>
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
