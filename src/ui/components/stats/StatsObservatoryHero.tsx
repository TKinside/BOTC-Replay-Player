import { useMemo } from 'react'
import { motion } from 'motion/react'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { MOTION_SPRINGS, motionSpring } from '../../lib/motionPrefs'
import {
  buildBezelTicks,
  buildSvgArcPath,
  computeObservatoryDialGeometry,
  OBSERVATORY_DIAL_END_DEG,
  OBSERVATORY_DIAL_SPAN_DEG,
  OBSERVATORY_DIAL_START_DEG,
} from '../../lib/observatoryDial'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { CountUp } from './CountUp'
import { ObservatoryRateBar } from './StatsLedgerTabs'

export interface ObservatoryTelemetryMetric {
  id: string
  label: string
  value: number
  decimals?: number
  suffix?: string
  emptyPlaceholder?: string
  hasValue?: boolean
  sublabel?: string
  ratio?: number | null
  tone?: 'brass' | 'good' | 'evil' | 'crystal'
}

export interface StatsObservatoryHeroProps {
  theme: 'personal' | 'global'
  eyebrow?: string
  ariaLabel: string
  goodWins: number
  evilWins: number
  otherCount?: number
  goodRate: number | null
  evilRate: number | null
  dialTitle: string
  dialBreakdown: string
  goodLabel: string
  evilLabel: string
  metrics: readonly ObservatoryTelemetryMetric[]
  testId?: string
}

const DIAL_CX = 100
const DIAL_CY = 112
const DIAL_OUTER_R = 76
const DIAL_TICK_INNER_R = 64
const DIAL_TICK_OUTER_R = 73
const DIAL_ARC_R = 54
const DIAL_INNER_GUIDE_R = 42

const THEME_RULE_COLOR = {
  personal: '#8E3B36',
  global: '#35536B',
} as const

const METRIC_TONE_COLOR: Record<
  NonNullable<ObservatoryTelemetryMetric['tone']>,
  string
> = {
  brass: 'var(--brass)',
  good: 'var(--good)',
  evil: 'var(--evil)',
  crystal: 'var(--crystal)',
}

const RULER_TICK_MARKS = Array.from({ length: 13 }, (_, idx) => idx)

/**
 * Copperplate observatory instrument hero: left dual-ring brass equilibrium dial
 * paired with a 3-column calibrated telemetry deck.
 */
export function StatsObservatoryHero({
  theme,
  eyebrow,
  ariaLabel,
  goodWins,
  evilWins,
  otherCount = 0,
  goodRate,
  evilRate,
  dialTitle,
  dialBreakdown,
  goodLabel,
  evilLabel,
  metrics,
  testId,
}: StatsObservatoryHeroProps) {
  const motionOn = useMotionEnabled()
  const ruleColor = THEME_RULE_COLOR[theme]

  const dial = useMemo(() => {
    const geom = computeObservatoryDialGeometry(goodWins, evilWins, otherCount)
    const normalizedGood =
      goodRate !== null && Number.isFinite(goodRate)
        ? Math.max(0, Math.min(1, goodRate))
        : geom.goodRate
    const hasData = normalizedGood !== null
    const safeGoodRate = normalizedGood ?? 0.5
    const safeEvilRate =
      evilRate !== null && Number.isFinite(evilRate)
        ? Math.max(0, Math.min(1, evilRate))
        : 1 - safeGoodRate
    const goodPct = hasData ? Math.round(safeGoodRate * 100) : null
    const evilPct =
      hasData && goodPct !== null
        ? Math.max(0, Math.min(100, 100 - goodPct))
        : null
    const splitAngleDeg = hasData
      ? OBSERVATORY_DIAL_START_DEG + safeGoodRate * OBSERVATORY_DIAL_SPAN_DEG
      : 0
    const needleAngleDeg = hasData
      ? (0.5 - safeGoodRate) * OBSERVATORY_DIAL_SPAN_DEG
      : 0

    return {
      hasData,
      goodRate: safeGoodRate,
      evilRate: safeEvilRate,
      goodPct,
      evilPct,
      splitAngleDeg,
      needleAngleDeg,
    }
  }, [goodWins, evilWins, otherCount, goodRate, evilRate])

  const staticPaths = useMemo(() => {
    return {
      outerBezel: buildSvgArcPath(
        DIAL_CX,
        DIAL_CY,
        DIAL_OUTER_R,
        OBSERVATORY_DIAL_START_DEG,
        OBSERVATORY_DIAL_END_DEG,
      ),
      trackArc: buildSvgArcPath(
        DIAL_CX,
        DIAL_CY,
        DIAL_ARC_R,
        OBSERVATORY_DIAL_START_DEG,
        OBSERVATORY_DIAL_END_DEG,
      ),
      innerGuide: buildSvgArcPath(
        DIAL_CX,
        DIAL_CY,
        DIAL_INNER_GUIDE_R,
        OBSERVATORY_DIAL_START_DEG,
        OBSERVATORY_DIAL_END_DEG,
      ),
      ticks: buildBezelTicks(
        DIAL_CX,
        DIAL_CY,
        DIAL_TICK_INNER_R,
        DIAL_TICK_OUTER_R,
        OBSERVATORY_DIAL_START_DEG,
        OBSERVATORY_DIAL_END_DEG,
        12,
      ),
    }
  }, [])

  const goodArcPath = useMemo(() => {
    if (!dial.hasData || dial.goodRate <= 0) return ''
    return buildSvgArcPath(
      DIAL_CX,
      DIAL_CY,
      DIAL_ARC_R,
      OBSERVATORY_DIAL_START_DEG,
      dial.splitAngleDeg,
    )
  }, [dial.hasData, dial.goodRate, dial.splitAngleDeg])

  const evilArcPath = useMemo(() => {
    if (!dial.hasData || dial.evilRate <= 0) return ''
    return buildSvgArcPath(
      DIAL_CX,
      DIAL_CY,
      DIAL_ARC_R,
      dial.splitAngleDeg,
      OBSERVATORY_DIAL_END_DEG,
    )
  }, [dial.hasData, dial.evilRate, dial.splitAngleDeg])

  return (
    <section
      aria-label={ariaLabel}
      data-testid={testId ?? `stats-observatory-hero-${theme}`}
      className="grimoire-sheet relative overflow-hidden"
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-20 h-[2px]"
        style={{ backgroundColor: ruleColor }}
      />
      <TarotCornerBrackets />

      <div className="relative z-10 grid grid-cols-1 lg:grid-cols-[290px_minmax(0,1fr)]">
        {/* Left Observatory Dial Bay */}
        <div className="flex flex-col items-center justify-between border-b border-[var(--line)] bg-[var(--bg-elevated)]/75 px-4 pt-3.5 pb-3 lg:border-r lg:border-b-0">
          <div className="flex w-full items-center justify-between gap-2 text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[var(--ink)]">
              <span
                aria-hidden="true"
                className="size-1.5 rotate-45"
                style={{ backgroundColor: ruleColor }}
              />
              <span>{dialTitle}</span>
            </span>
            {eyebrow ? (
              <span className="truncate font-mono text-[10px] text-[var(--ink-muted)]">
                {eyebrow}
              </span>
            ) : null}
          </div>

          <div className="relative mt-1 flex w-full max-w-[228px] flex-col items-center">
            <svg
              role="img"
              aria-label={
                dial.goodPct !== null && dial.evilPct !== null
                  ? `${dialTitle}: ${goodLabel} ${dial.goodPct}%, ${evilLabel} ${dial.evilPct}%`
                  : `${dialTitle}: —`
              }
              viewBox="0 0 200 164"
              className="h-auto w-full select-none"
              fill="none"
            >
              {/* Outer calibrated brass bezel */}
              <path
                d={staticPaths.outerBezel}
                stroke="var(--brass)"
                strokeWidth="0.9"
                strokeOpacity="0.65"
              />
              {/* 13 radial calibration ticks */}
              {staticPaths.ticks.map((tick) => (
                <line
                  key={tick.index}
                  x1={tick.x1}
                  y1={tick.y1}
                  x2={tick.x2}
                  y2={tick.y2}
                  stroke={tick.index === 6 ? ruleColor : 'var(--brass)'}
                  strokeWidth={tick.isMajor ? 1.15 : 0.7}
                  strokeOpacity={tick.isMajor ? 0.85 : 0.5}
                />
              ))}
              {/* Zenith 50/50 brass diamond */}
              <polygon
                points="100,31 102.6,34.5 100,38 97.4,34.5"
                fill="var(--brass)"
                fillOpacity="0.85"
              />
              {/* Recessed track arc */}
              <path
                d={staticPaths.trackArc}
                stroke="var(--line)"
                strokeWidth="7"
                strokeOpacity="0.55"
                strokeLinecap="butt"
              />
              {/* Good / Evil mineral arcs */}
              {goodArcPath ? (
                <path
                  d={goodArcPath}
                  stroke="var(--good)"
                  strokeWidth="7"
                  strokeLinecap="butt"
                />
              ) : null}
              {evilArcPath ? (
                <path
                  d={evilArcPath}
                  stroke="var(--evil)"
                  strokeWidth="7"
                  strokeLinecap="butt"
                />
              ) : null}
              {/* Inner dashed brass guide ring */}
              <path
                d={staticPaths.innerGuide}
                stroke="var(--brass)"
                strokeWidth="0.75"
                strokeOpacity="0.5"
                strokeDasharray="2.5 3.5"
              />
              {/* Baseline reference chord */}
              <line
                x1="28"
                y1="133"
                x2="172"
                y2="133"
                stroke="var(--line)"
                strokeWidth="0.75"
                strokeOpacity="0.7"
              />
              {/* Central brass equilibrium needle */}
              <motion.g
                data-testid="observatory-dial-needle"
                initial={motionOn ? { rotate: 0 } : false}
                animate={{ rotate: dial.needleAngleDeg }}
                transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                style={{
                  transformBox: 'fill-box',
                  transformOrigin: 'center',
                }}
              >
                <circle
                  cx={DIAL_CX}
                  cy={DIAL_CY}
                  r={DIAL_OUTER_R}
                  fill="none"
                  stroke="none"
                />
                <polygon
                  points="100,52 102.4,112 100,122 97.6,112"
                  fill="var(--brass)"
                />
                <polygon
                  points="100,52 101.2,112 100,112"
                  fill="var(--ink)"
                  fillOpacity="0.32"
                />
              </motion.g>
              {/* Pivot hub */}
              <circle
                cx={DIAL_CX}
                cy={DIAL_CY}
                r="5.5"
                fill="var(--bg-elevated)"
                stroke="var(--brass)"
                strokeWidth="1.25"
              />
              <circle cx={DIAL_CX} cy={DIAL_CY} r="2" fill={ruleColor} />

              {/* Subtle Good/Evil hemisphere ticks at base corners */}
              <circle cx="34" cy="143" r="2.2" fill="var(--good)" />
              <circle cx="166" cy="143" r="2.2" fill="var(--evil)" />
            </svg>

            {/* Clean tabular-nums Good / Evil readout below the needle */}
            <div className="-mt-4 flex w-full items-baseline justify-between gap-2 px-1 tabular-nums">
              <div className="flex items-baseline gap-1">
                <span className="text-[11px] text-[var(--ink-muted)]">
                  {goodLabel}
                </span>
                <span className="font-manuscript text-lg font-semibold text-[var(--good)]">
                  {dial.goodPct !== null ? (
                    <>
                      <CountUp value={dial.goodPct} />%
                    </>
                  ) : (
                    '—'
                  )}
                </span>
              </div>

              <span aria-hidden="true" className="h-3 w-px bg-[var(--line)]" />

              <div className="flex items-baseline gap-1">
                <span className="font-manuscript text-lg font-semibold text-[var(--evil)]">
                  {dial.evilPct !== null ? (
                    <>
                      <CountUp value={dial.evilPct} />%
                    </>
                  ) : (
                    '—'
                  )}
                </span>
                <span className="text-[11px] text-[var(--ink-muted)]">
                  {evilLabel}
                </span>
              </div>
            </div>

            <p className="mt-1 text-center text-[11px] text-[var(--ink-muted)] tabular-nums">
              {dialBreakdown}
            </p>
          </div>
        </div>

        {/* Right 3-Column Precision Telemetry Rulers */}
        <div className="grid grid-cols-1 divide-y divide-[var(--line)] bg-[var(--bg-elevated)]/45 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          {metrics.map((metric) => {
            const toneColor = METRIC_TONE_COLOR[metric.tone ?? 'brass']
            const showValue =
              metric.hasValue !== false && Number.isFinite(metric.value)
            return (
              <div
                key={metric.id}
                data-testid={`observatory-metric-${metric.id}`}
                className="flex flex-col justify-between px-4 pt-3 pb-3.5"
              >
                {/* Top copperplate ruler tick rail */}
                <div
                  aria-hidden="true"
                  className="flex items-end justify-between border-b border-[var(--line)]/85 pb-1"
                >
                  {RULER_TICK_MARKS.map((idx) => (
                    <span
                      key={idx}
                      className="w-px bg-[var(--brass)]"
                      style={{
                        height: idx % 4 === 0 ? 6 : 3,
                        opacity: idx % 4 === 0 ? 0.65 : 0.35,
                      }}
                    />
                  ))}
                </div>

                {/* Balanced centered label + numeral + sublabel stack */}
                <div className="flex flex-1 flex-col justify-center gap-1.5 py-3">
                  <div className="flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="size-1.5 shrink-0 rotate-45"
                      style={{ backgroundColor: toneColor }}
                    />
                    <p className="truncate text-[11px] font-medium text-[var(--ink-muted)]">
                      {metric.label}
                    </p>
                  </div>

                  <p className="font-manuscript text-3xl leading-none font-semibold text-[var(--ink)] tabular-nums sm:text-[2rem]">
                    {showValue ? (
                      <>
                        <CountUp
                          value={metric.value}
                          decimals={metric.decimals ?? 0}
                        />
                        {metric.suffix ? (
                          <span className="ml-1 font-sans text-xs font-normal text-[var(--ink-muted)]">
                            {metric.suffix}
                          </span>
                        ) : null}
                      </>
                    ) : (
                      <span className="text-[var(--ink-muted)]">
                        {metric.emptyPlaceholder ?? '—'}
                      </span>
                    )}
                  </p>
                  {metric.sublabel ? (
                    <p className="text-xs text-[var(--ink-muted)] tabular-nums">
                      {metric.sublabel}
                    </p>
                  ) : null}
                </div>

                <div className="pt-1">
                  {metric.ratio !== undefined ? (
                    <ObservatoryRateBar
                      ratio={metric.ratio}
                      color={toneColor}
                      className="h-[2px]"
                    />
                  ) : (
                    <div
                      aria-hidden="true"
                      className="h-[2px] w-full bg-[var(--line)]/55"
                    />
                  )}
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </section>
  )
}
