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
export {
  formatPct,
  GRIMOIRE_AXIS_LINE,
  GRIMOIRE_AXIS_POINTER_LINE,
  GRIMOIRE_AXIS_POINTER_SHADOW,
  GRIMOIRE_AXIS_TICK,
  GRIMOIRE_CHART_PALETTE,
  GRIMOIRE_LEGEND_STYLE,
  GRIMOIRE_SPLIT_LINE,
  GRIMOIRE_TOOLTIP_STYLE,
} from './formatPct'
