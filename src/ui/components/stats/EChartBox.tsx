import { useEffect, useRef } from 'react'
import {
  echarts,
  type EChartsCoreOption,
  type EChartsType,
} from '../../lib/echartsSetup'

interface EChartBoxProps {
  option: EChartsCoreOption
  height?: number
  ariaLabel: string
  className?: string
}

/**
 * Responsive SVG-backed ECharts container tuned for the single light vellum theme.
 * Cleans up ResizeObserver and chart instance deterministically on unmount.
 */
export function EChartBox({
  option,
  height = 260,
  ariaLabel,
  className,
}: EChartBoxProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<EChartsType | null>(null)
  const optionRef = useRef<EChartsCoreOption>(option)

  useEffect(() => {
    optionRef.current = option
  }, [option])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const instance = echarts.init(el, undefined, { renderer: 'svg' })
    chartRef.current = instance
    instance.setOption(optionRef.current, { notMerge: true })

    let ro: ResizeObserver | null = null
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        instance.resize()
      })
      ro.observe(el)
    }

    return () => {
      ro?.disconnect()
      instance.dispose()
      chartRef.current = null
    }
  }, [])

  useEffect(() => {
    const instance = chartRef.current
    if (!instance) return
    instance.setOption(option, { notMerge: true })
  }, [option])

  return (
    <div
      ref={containerRef}
      role="img"
      aria-label={ariaLabel}
      style={{ height: `${height}px`, width: '100%' }}
      className={className}
    />
  )
}
