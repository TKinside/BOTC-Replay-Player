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
  evil: '#9E2A2B',
  evilSoft: 'rgba(158, 42, 43, 0.16)',
  brass: '#9C7A3C',
  brassSoft: 'rgba(156, 122, 60, 0.22)',
  crystal: '#35536B',
  crystalSoft: 'rgba(53, 83, 107, 0.18)',
  draw: '#8B7D6B',
  custom: '#6D3F8C',
  ink: '#2B241D',
  inkMuted: '#6B6052',
  line: '#CFC4AE',
  gridLine: 'rgba(207, 196, 174, 0.55)',
  paper: '#FBF8F0',
} as const

export const GRIMOIRE_TOOLTIP_STYLE = {
  backgroundColor: GRIMOIRE_CHART_PALETTE.paper,
  borderColor: GRIMOIRE_CHART_PALETTE.line,
  borderWidth: 1,
  textStyle: {
    color: GRIMOIRE_CHART_PALETTE.ink,
    fontSize: 12,
  },
} as const

export function formatPct(rate: number | null, digits = 0): string {
  if (rate === null || !Number.isFinite(rate)) return '—'
  return `${(rate * 100).toFixed(digits)}%`
}
