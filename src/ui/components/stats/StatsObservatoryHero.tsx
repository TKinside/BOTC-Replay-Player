import { useMemo } from 'react'
import { motion } from 'motion/react'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { MOTION_SPRINGS, motionSpring } from '../../lib/motionPrefs'
import {
  BALANCE_HALF_BEAM,
  computeBalanceScaleGeometry,
  computeObservatoryDialGeometry,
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

const SCALE_PIVOT_X = 110
const SCALE_PIVOT_Y = 34
const SCALE_LEFT_X = SCALE_PIVOT_X - BALANCE_HALF_BEAM
const SCALE_RIGHT_X = SCALE_PIVOT_X + BALANCE_HALF_BEAM
const SCALE_PAN_DROP = 34
const SCALE_BEAM_TICKS = [-48, -32, -16, 16, 32, 48] as const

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

  const balance = useMemo(() => {
    const geom = computeObservatoryDialGeometry(goodWins, evilWins, otherCount)
    const normalizedGood =
      goodRate !== null && Number.isFinite(goodRate)
        ? Math.max(0, Math.min(1, goodRate))
        : geom.goodRate
    const hasData = normalizedGood !== null
    const safeGoodRate = normalizedGood ?? 0.5
    const goodPct = hasData ? Math.round(safeGoodRate * 100) : null
    const evilPct =
      hasData && goodPct !== null
        ? Math.max(0, Math.min(100, 100 - goodPct))
        : evilRate !== null && Number.isFinite(evilRate)
          ? Math.max(0, Math.min(100, Math.round(evilRate * 100)))
          : null
    const scale = computeBalanceScaleGeometry(
      hasData ? safeGoodRate : null,
      BALANCE_HALF_BEAM,
    )

    return {
      hasData,
      goodRate: safeGoodRate,
      goodPct,
      evilPct,
      ...scale,
    }
  }, [goodWins, evilWins, otherCount, goodRate, evilRate])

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
        {/* Left 1px Copperplate Balance Scale Bay */}
        <div className="flex flex-col items-center justify-between border-b border-[var(--line)] bg-[var(--bg-elevated)]/75 px-4 pt-3.5 pb-3.5 lg:border-r lg:border-b-0">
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

          <div className="mt-2 flex w-full max-w-[236px] flex-col items-center">
            <svg
              role="img"
              aria-label={
                balance.goodPct !== null && balance.evilPct !== null
                  ? `${dialTitle}: ${goodLabel} ${balance.goodPct}%, ${evilLabel} ${balance.evilPct}%`
                  : `${dialTitle}: —`
              }
              viewBox="0 0 220 112"
              className="h-auto w-full select-none"
              fill="none"
            >
              {/* Faint horizontal equilibrium reference guide */}
              <line
                x1="28"
                y1={SCALE_PIVOT_Y}
                x2="192"
                y2={SCALE_PIVOT_Y}
                stroke="var(--line)"
                strokeWidth="0.75"
                strokeDasharray="2.5 3.5"
                strokeOpacity="0.75"
              />

              {/* Top hollow brass zenith finial */}
              <polygon
                points={`${SCALE_PIVOT_X},7 ${SCALE_PIVOT_X + 3.5},11 ${SCALE_PIVOT_X},15 ${SCALE_PIVOT_X - 3.5},11`}
                fill="var(--bg-elevated)"
                stroke="var(--brass)"
                strokeWidth="0.9"
              />

              {/* Static 1px vertical brass pillar & architectural twin base */}
              <line
                x1={SCALE_PIVOT_X}
                y1="15"
                x2={SCALE_PIVOT_X}
                y2="96"
                stroke="var(--brass)"
                strokeWidth="1"
                strokeOpacity="0.82"
              />
              <line
                x1="82"
                y1="96"
                x2="138"
                y2="96"
                stroke="var(--brass)"
                strokeWidth="1"
                strokeOpacity="0.78"
              />
              <line
                x1="72"
                y1="99.5"
                x2="148"
                y2="99.5"
                stroke="var(--brass)"
                strokeWidth="0.75"
                strokeOpacity="0.45"
              />

              {/* Tilting 1px copperplate balance beam */}
              <motion.g
                data-testid="observatory-balance-beam"
                initial={motionOn ? { rotate: 0 } : false}
                animate={{ rotate: balance.tiltAngleDeg }}
                transition={motionSpring(motionOn, MOTION_SPRINGS.gentle)}
                style={{
                  transformBox: 'fill-box',
                  transformOrigin: 'center',
                }}
              >
                <circle
                  cx={SCALE_PIVOT_X}
                  cy={SCALE_PIVOT_Y}
                  r="76"
                  fill="none"
                  stroke="none"
                />
                {/* Fine upward calibration pointer */}
                <line
                  x1={SCALE_PIVOT_X}
                  y1={SCALE_PIVOT_Y - 13}
                  x2={SCALE_PIVOT_X}
                  y2={SCALE_PIVOT_Y}
                  stroke="var(--brass)"
                  strokeWidth="0.9"
                />
                {/* Primary 1.25px brass beam */}
                <line
                  x1={SCALE_LEFT_X}
                  y1={SCALE_PIVOT_Y}
                  x2={SCALE_RIGHT_X}
                  y2={SCALE_PIVOT_Y}
                  stroke="var(--brass)"
                  strokeWidth="1.25"
                />
                {/* Symmetric hair-thin beam ticks */}
                {SCALE_BEAM_TICKS.map((dx) => (
                  <line
                    key={dx}
                    x1={SCALE_PIVOT_X + dx}
                    y1={SCALE_PIVOT_Y - 2.4}
                    x2={SCALE_PIVOT_X + dx}
                    y2={SCALE_PIVOT_Y + 2.4}
                    stroke="var(--brass)"
                    strokeWidth="0.7"
                    strokeOpacity="0.55"
                  />
                ))}
                {/* End suspension eyelets */}
                <circle
                  cx={SCALE_LEFT_X}
                  cy={SCALE_PIVOT_Y}
                  r="2.2"
                  fill="var(--bg-elevated)"
                  stroke="var(--good)"
                  strokeWidth="1"
                />
                <circle
                  cx={SCALE_RIGHT_X}
                  cy={SCALE_PIVOT_Y}
                  r="2.2"
                  fill="var(--bg-elevated)"
                  stroke="var(--evil)"
                  strokeWidth="1"
                />
              </motion.g>

              {/* Center pivot hub (stationary on top of beam) */}
              <circle
                cx={SCALE_PIVOT_X}
                cy={SCALE_PIVOT_Y}
                r="3.8"
                fill="var(--bg-elevated)"
                stroke="var(--brass)"
                strokeWidth="1.15"
              />
              <circle cx={SCALE_PIVOT_X} cy={SCALE_PIVOT_Y} r="1.4" fill={ruleColor} />

              {/* Left gravity-vertical Good pan */}
              <motion.g
                initial={false}
                animate={{ x: balance.leftOffsetX, y: balance.leftOffsetY }}
                transition={motionSpring(motionOn, MOTION_SPRINGS.gentle)}
              >
                <line
                  x1={SCALE_LEFT_X}
                  y1={SCALE_PIVOT_Y + 2}
                  x2={SCALE_LEFT_X}
                  y2={SCALE_PIVOT_Y + 14}
                  stroke="var(--good)"
                  strokeWidth="0.8"
                  strokeOpacity="0.65"
                />
                <line
                  x1={SCALE_LEFT_X}
                  y1={SCALE_PIVOT_Y + 14}
                  x2={SCALE_LEFT_X - 18}
                  y2={SCALE_PIVOT_Y + SCALE_PAN_DROP}
                  stroke="var(--good)"
                  strokeWidth="0.75"
                  strokeOpacity="0.55"
                />
                <line
                  x1={SCALE_LEFT_X}
                  y1={SCALE_PIVOT_Y + 14}
                  x2={SCALE_LEFT_X + 18}
                  y2={SCALE_PIVOT_Y + SCALE_PAN_DROP}
                  stroke="var(--good)"
                  strokeWidth="0.75"
                  strokeOpacity="0.55"
                />
                <line
                  x1={SCALE_LEFT_X - 20}
                  y1={SCALE_PIVOT_Y + SCALE_PAN_DROP}
                  x2={SCALE_LEFT_X + 20}
                  y2={SCALE_PIVOT_Y + SCALE_PAN_DROP}
                  stroke="var(--good)"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
                <path
                  d={`M ${SCALE_LEFT_X - 16} ${SCALE_PIVOT_Y + SCALE_PAN_DROP + 1} Q ${SCALE_LEFT_X} ${SCALE_PIVOT_Y + SCALE_PAN_DROP + 7} ${SCALE_LEFT_X + 16} ${SCALE_PIVOT_Y + SCALE_PAN_DROP + 1}`}
                  stroke="var(--good)"
                  strokeWidth="0.75"
                  strokeOpacity="0.45"
                />
                {balance.dominantSide === 'good' ? (
                  <polygon
                    points={`${SCALE_LEFT_X},${SCALE_PIVOT_Y + SCALE_PAN_DROP - 10} ${SCALE_LEFT_X + 4.5},${SCALE_PIVOT_Y + SCALE_PAN_DROP - 5.5} ${SCALE_LEFT_X},${SCALE_PIVOT_Y + SCALE_PAN_DROP - 1} ${SCALE_LEFT_X - 4.5},${SCALE_PIVOT_Y + SCALE_PAN_DROP - 5.5}`}
                    fill="var(--bg-elevated)"
                    stroke="var(--good)"
                    strokeWidth="1"
                  />
                ) : null}
              </motion.g>

              {/* Right gravity-vertical Evil pan */}
              <motion.g
                initial={false}
                animate={{ x: balance.rightOffsetX, y: balance.rightOffsetY }}
                transition={motionSpring(motionOn, MOTION_SPRINGS.gentle)}
              >
                <line
                  x1={SCALE_RIGHT_X}
                  y1={SCALE_PIVOT_Y + 2}
                  x2={SCALE_RIGHT_X}
                  y2={SCALE_PIVOT_Y + 14}
                  stroke="var(--evil)"
                  strokeWidth="0.8"
                  strokeOpacity="0.65"
                />
                <line
                  x1={SCALE_RIGHT_X}
                  y1={SCALE_PIVOT_Y + 14}
                  x2={SCALE_RIGHT_X - 18}
                  y2={SCALE_PIVOT_Y + SCALE_PAN_DROP}
                  stroke="var(--evil)"
                  strokeWidth="0.75"
                  strokeOpacity="0.55"
                />
                <line
                  x1={SCALE_RIGHT_X}
                  y1={SCALE_PIVOT_Y + 14}
                  x2={SCALE_RIGHT_X + 18}
                  y2={SCALE_PIVOT_Y + SCALE_PAN_DROP}
                  stroke="var(--evil)"
                  strokeWidth="0.75"
                  strokeOpacity="0.55"
                />
                <line
                  x1={SCALE_RIGHT_X - 20}
                  y1={SCALE_PIVOT_Y + SCALE_PAN_DROP}
                  x2={SCALE_RIGHT_X + 20}
                  y2={SCALE_PIVOT_Y + SCALE_PAN_DROP}
                  stroke="var(--evil)"
                  strokeWidth="1.75"
                  strokeLinecap="round"
                />
                <path
                  d={`M ${SCALE_RIGHT_X - 16} ${SCALE_PIVOT_Y + SCALE_PAN_DROP + 1} Q ${SCALE_RIGHT_X} ${SCALE_PIVOT_Y + SCALE_PAN_DROP + 7} ${SCALE_RIGHT_X + 16} ${SCALE_PIVOT_Y + SCALE_PAN_DROP + 1}`}
                  stroke="var(--evil)"
                  strokeWidth="0.75"
                  strokeOpacity="0.45"
                />
                {balance.dominantSide === 'evil' ? (
                  <polygon
                    points={`${SCALE_RIGHT_X},${SCALE_PIVOT_Y + SCALE_PAN_DROP - 10} ${SCALE_RIGHT_X + 4.5},${SCALE_PIVOT_Y + SCALE_PAN_DROP - 5.5} ${SCALE_RIGHT_X},${SCALE_PIVOT_Y + SCALE_PAN_DROP - 1} ${SCALE_RIGHT_X - 4.5},${SCALE_PIVOT_Y + SCALE_PAN_DROP - 5.5}`}
                    fill="var(--bg-elevated)"
                    stroke="var(--evil)"
                    strokeWidth="1"
                  />
                ) : null}
              </motion.g>
            </svg>

            {/* Facing serif Good / Evil readout directly below the scale */}
            <div className="mt-1.5 flex w-full items-baseline justify-between gap-2 px-0.5 tabular-nums">
              <div className="flex items-baseline gap-1.5">
                <span className="text-[11px] text-[var(--ink-muted)]">
                  {goodLabel}
                </span>
                <span className="font-manuscript text-xl leading-none font-semibold text-[var(--good)]">
                  {balance.goodPct !== null ? (
                    <>
                      <CountUp value={balance.goodPct} />%
                    </>
                  ) : (
                    '—'
                  )}
                </span>
              </div>

              <span aria-hidden="true" className="h-3 w-px bg-[var(--line)]" />

              <div className="flex items-baseline gap-1.5">
                <span className="font-manuscript text-xl leading-none font-semibold text-[var(--evil)]">
                  {balance.evilPct !== null ? (
                    <>
                      <CountUp value={balance.evilPct} />%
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

            {/* 2px GPU scaleX equilibrium bar with crisp 50% brass center tick */}
            <div className="relative mt-2 w-full">
              <ObservatoryRateBar
                ratio={balance.hasData ? balance.goodRate : null}
                color="var(--good)"
                secondaryColor="var(--evil)"
                className="h-[2px]"
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-1/2 h-2 w-px -translate-x-1/2 -translate-y-1/2 bg-[var(--brass)]"
              />
            </div>

            <p className="mt-1.5 text-center text-[11px] text-[var(--ink-muted)] tabular-nums">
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
