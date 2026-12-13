import * as echarts from 'echarts/core'
import { BarChart, LineChart, PieChart, RadarChart } from 'echarts/charts'
import {
  GridComponent,
  LegendComponent,
  TooltipComponent,
} from 'echarts/components'
import { SVGRenderer } from 'echarts/renderers'
import type { EChartsCoreOption, EChartsType } from 'echarts/core'

echarts.use([
  LineChart,
  BarChart,
  PieChart,
  RadarChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  SVGRenderer,
])

export { echarts, type EChartsCoreOption, type EChartsType }

export const GRIMOIRE_CHART_PALETTE = {
  good: '#255387',
  goodSoft: 'rgba(37, 83, 135, 0.16)',
  goodWash: 'rgba(37, 83, 135, 0.08)',
  evil: '#9E2A2B',
  evilSoft: 'rgba(158, 42, 43, 0.16)',
  evilWash: 'rgba(158, 42, 43, 0.08)',
  brass: '#9C7A3C',
  brassSoft: 'rgba(156, 122, 60, 0.22)',
  brassHover: 'rgba(156, 122, 60, 0.09)',
  crystal: '#35536B',
  crystalSoft: 'rgba(53, 83, 107, 0.18)',
  draw: '#8B7D6B',
  custom: '#6D3F8C',
  ink: '#2B241D',
  inkMuted: '#6B6052',
  line: '#CFC4AE',
  lineOrnament: '#BFA98A',
  gridLine: 'rgba(207, 196, 174, 0.55)',
  paper: '#FBF8F0',
} as const

export const GRIMOIRE_TOOLTIP_STYLE = {
  backgroundColor: GRIMOIRE_CHART_PALETTE.paper,
  borderColor: GRIMOIRE_CHART_PALETTE.lineOrnament,
  borderWidth: 1,
  padding: [8, 10],
  extraCssText:
    'border-radius: 2px; box-shadow: 0 4px 14px rgba(43, 36, 29, 0.10); font-variant-numeric: lining-nums tabular-nums;',
  textStyle: {
    color: GRIMOIRE_CHART_PALETTE.ink,
    fontSize: 12,
  },
} as const

export const GRIMOIRE_SPLIT_LINE = {
  lineStyle: {
    color: GRIMOIRE_CHART_PALETTE.gridLine,
    width: 1,
    type: [3, 4] as [number, number],
  },
}

export const GRIMOIRE_AXIS_LINE = {
  lineStyle: { color: GRIMOIRE_CHART_PALETTE.line, width: 1 },
}

export const GRIMOIRE_AXIS_TICK = {
  show: true,
  length: 4,
  lineStyle: { color: GRIMOIRE_CHART_PALETTE.line },
}

export const GRIMOIRE_AXIS_POINTER_LINE = {
  type: 'line' as const,
  lineStyle: {
    color: GRIMOIRE_CHART_PALETTE.brass,
    width: 1,
    type: [3, 3] as [number, number],
  },
}

export const GRIMOIRE_AXIS_POINTER_SHADOW = {
  type: 'shadow' as const,
  shadowStyle: { color: GRIMOIRE_CHART_PALETTE.brassHover },
}

export const GRIMOIRE_LEGEND_STYLE = {
  icon: 'diamond',
  itemWidth: 8,
  itemHeight: 8,
  itemGap: 14,
  textStyle: { color: GRIMOIRE_CHART_PALETTE.inkMuted, fontSize: 11 },
}

export function formatPct(rate: number | null, digits = 0): string {
  if (rate === null || !Number.isFinite(rate)) return '—'
  return `${(rate * 100).toFixed(digits)}%`
}
