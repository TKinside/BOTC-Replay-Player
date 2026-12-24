import { useMemo, useRef, type KeyboardEvent } from 'react'
import { Link } from 'react-router-dom'
import { motion } from 'motion/react'
import {
  buildProfilePath,
  type PublicMatchFeedItem,
  type PublicMatchesTimelineBucket,
} from '@/lib/socialContent'
import { useLocale } from '../../../hooks/useLocale'
import { useMotionEnabled } from '../../../hooks/useMotionLevel'
import { resolveFolioBinding } from '../../../lib/folioTheme'
import {
  buildChronometerArcPoints,
  DEFAULT_CHRONOMETER_HEIGHT,
  DEFAULT_CHRONOMETER_WIDTH,
  deriveFallbackTimelineBuckets,
  evaluateChronometerArc,
  getChronometerArcControlPoints,
  groupMatchesByChronicleDate,
  type ChronometerDotOutcome,
} from '../../../lib/chronicleTimeline'
import {
  MOTION_SPRINGS,
  motionSpring,
  motionTransition,
} from '../../../lib/motionPrefs'
import { DraftingEmptyEmblem } from '../../DraftingEmptyEmblem'
import { TarotCornerBrackets } from '../../GrimoireOrnaments'
import { UserAvatar } from '../UserAvatar'
import { UserGroupBadge } from '../UserGroupBadge'

const MINERAL_GOOD = '#35536B'
const MINERAL_EVIL = '#8E3B36'
const MINERAL_OTHER = '#9C7A3C'

const STACKED_PAGE_STYLE = {
  backgroundColor: '#EFE8D8',
  backgroundImage:
    'repeating-linear-gradient(90deg, rgb(251 248 240 / 0.92) 0, rgb(251 248 240 / 0.92) 1px, rgb(191 169 138 / 0.45) 1px, rgb(191 169 138 / 0.45) 2px)',
} as const

function outcomeColor(winner: string | null | ChronometerDotOutcome): string {
  if (winner === 'good') return MINERAL_GOOD
  if (winner === 'evil') return MINERAL_EVIL
  return MINERAL_OTHER
}

function winnerBadge(winner: string | null, t: (k: string) => string) {
  if (winner === 'good') {
    return {
      label: t('common:publicPlaza.winnerGood'),
      cls: 'border-[var(--good)]/35 bg-[var(--good)]/10 text-[var(--good)]',
    }
  }
  if (winner === 'evil') {
    return {
      label: t('common:publicPlaza.winnerEvil'),
      cls: 'border-[var(--evil)]/35 bg-[var(--evil)]/10 text-[var(--evil)]',
    }
  }
  return {
    label: t('common:publicPlaza.winnerOther'),
    cls: 'border-[var(--line)] bg-[var(--bg-deep)]/75 text-[var(--ink-muted)]',
  }
}

function ChevronIcon({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-3.5">
      <path
        d={direction === 'left' ? 'M10 3.5L5.5 8L10 12.5' : 'M6 3.5L10.5 8L6 12.5'}
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="square"
      />
    </svg>
  )
}

export interface PublicChronicleTimelineProps {
  items: readonly PublicMatchFeedItem[]
  timelineBuckets?: readonly PublicMatchesTimelineBucket[]
  totalMatches: number
  selectedDate: string | null
  onSelectDate: (date: string | null) => void
  onOpenMatch: (authorHandle: string, clientId: string) => void
}

/**
 * Two-deck parchment chronicle view for Public Replays:
 * - Upper deck: Astrolabe Chronometer with clickable brass arc ticks and mechanical needle.
 * - Lower deck: Centered copperplate chronicle axis with embossed date seals and alternating 3D folio cards.
 */
export function PublicChronicleTimeline({
  items,
  timelineBuckets,
  totalMatches,
  selectedDate,
  onSelectDate,
  onOpenMatch,
}: PublicChronicleTimelineProps) {
  const { locale, t } = useLocale()
  const motionOn = useMotionEnabled()
  const tickButtonRefs = useRef<Array<HTMLButtonElement | null>>([])

  const effectiveBuckets = useMemo(() => {
    if (timelineBuckets && timelineBuckets.length > 0) return timelineBuckets
    return deriveFallbackTimelineBuckets(items)
  }, [timelineBuckets, items])

  const arcPoints = useMemo(
    () =>
      buildChronometerArcPoints(
        effectiveBuckets,
        DEFAULT_CHRONOMETER_WIDTH,
        DEFAULT_CHRONOMETER_HEIGHT,
      ),
    [effectiveBuckets],
  )

  const arcControl = useMemo(
    () =>
      getChronometerArcControlPoints(
        DEFAULT_CHRONOMETER_WIDTH,
        DEFAULT_CHRONOMETER_HEIGHT,
      ),
    [],
  )

  const restCenter = useMemo(
    () =>
      evaluateChronometerArc(
        0.5,
        DEFAULT_CHRONOMETER_WIDTH,
        DEFAULT_CHRONOMETER_HEIGHT,
      ),
    [],
  )

  const activeIndex = selectedDate
    ? arcPoints.findIndex((pt) => pt.bucket.date === selectedDate)
    : -1
  const activePoint = activeIndex >= 0 ? (arcPoints[activeIndex] ?? null) : null
  const needleTarget = activePoint ?? restCenter

  const fullDatasetTotal = useMemo(() => {
    if (!selectedDate && totalMatches > 0) return totalMatches
    const sum = effectiveBuckets.reduce((acc, b) => acc + b.count, 0)
    return sum > 0 ? sum : totalMatches
  }, [selectedDate, effectiveBuckets, totalMatches])

  const dateGroups = useMemo(() => groupMatchesByChronicleDate(items), [items])

  const earliestDate = arcPoints[0]?.bucket.date ?? null
  const latestDate = arcPoints[arcPoints.length - 1]?.bucket.date ?? null

  const canStepPrev =
    arcPoints.length > 0 && (activeIndex === -1 || activeIndex > 0)
  const canStepNext =
    arcPoints.length > 0 &&
    (activeIndex === -1 || activeIndex < arcPoints.length - 1)

  const handleStepDate = (delta: -1 | 1) => {
    if (arcPoints.length === 0) return
    if (activeIndex === -1) {
      const entryIdx = delta < 0 ? arcPoints.length - 1 : 0
      const target = arcPoints[entryIdx]
      if (target) onSelectDate(target.bucket.date)
      return
    }
    const nextIdx = Math.max(0, Math.min(arcPoints.length - 1, activeIndex + delta))
    const target = arcPoints[nextIdx]
    if (target) onSelectDate(target.bucket.date)
  }

  const handleTickKeyDown = (
    e: KeyboardEvent<HTMLButtonElement>,
    idx: number,
  ) => {
    if (arcPoints.length === 0) return
    let nextIdx: number | null = null
    if (e.key === 'ArrowLeft') {
      nextIdx = Math.max(0, idx - 1)
    } else if (e.key === 'ArrowRight') {
      nextIdx = Math.min(arcPoints.length - 1, idx + 1)
    } else if (e.key === 'Home') {
      nextIdx = 0
    } else if (e.key === 'End') {
      nextIdx = arcPoints.length - 1
    }
    if (nextIdx === null || nextIdx === idx) return
    e.preventDefault()
    const target = arcPoints[nextIdx]
    if (target) {
      onSelectDate(target.bucket.date)
      tickButtonRefs.current[nextIdx]?.focus()
    }
  }

  const mainArcPath = `M ${arcControl.p0.x} ${arcControl.p0.y} Q ${arcControl.p1.x} ${arcControl.p1.y} ${arcControl.p2.x} ${arcControl.p2.y}`
  const innerArcPath = `M ${arcControl.p0.x + 10} ${arcControl.p0.y + 6} Q ${arcControl.p1.x} ${arcControl.p1.y + 8} ${arcControl.p2.x - 10} ${arcControl.p2.y + 6}`

  return (
    <section
      aria-label={t('common:publicPlaza.chronicle.regionAria')}
      className="space-y-5"
    >
      {/* Upper Deck: Astrolabe Chronometer */}
      <div
        data-testid="public-chronometer-deck"
        aria-label={t('common:publicPlaza.chronicle.chronometerAria')}
        className="grimoire-sheet relative overflow-hidden px-3.5 py-2.5 sm:px-5 sm:py-3"
      >
        <TarotCornerBrackets />

        {/* Top Bar: Summary + Legend + Controls */}
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            {selectedDate ? (
              <div className="flex flex-wrap items-center gap-2 tabular-nums">
                <span className="font-manuscript text-sm font-semibold text-[var(--accent)]">
                  {t('common:publicPlaza.chronicle.summaryDate', {
                    date: selectedDate,
                    count: activePoint?.bucket.count ?? totalMatches,
                  })}
                </span>
                {activePoint ? (
                  <span className="inline-flex items-center gap-2 text-[11px] text-[var(--ink-muted)]">
                    <span className="inline-flex items-center gap-1">
                      <span
                        aria-hidden="true"
                        className="size-1.5 rounded-full"
                        style={{ backgroundColor: MINERAL_GOOD }}
                      />
                      {t('common:publicPlaza.chronicle.legendGood')}{' '}
                      {activePoint.bucket.goodWins}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <span
                        aria-hidden="true"
                        className="size-1.5 rounded-full"
                        style={{ backgroundColor: MINERAL_EVIL }}
                      />
                      {t('common:publicPlaza.chronicle.legendEvil')}{' '}
                      {activePoint.bucket.evilWins}
                    </span>
                    {activePoint.bucket.otherCount > 0 ? (
                      <span className="inline-flex items-center gap-1">
                        <span
                          aria-hidden="true"
                          className="size-1.5 rounded-full"
                          style={{ backgroundColor: MINERAL_OTHER }}
                        />
                        {t('common:publicPlaza.chronicle.legendOther')}{' '}
                        {activePoint.bucket.otherCount}
                      </span>
                    ) : null}
                  </span>
                ) : null}
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-manuscript text-sm font-semibold text-[var(--ink)] tabular-nums">
                  {t('common:publicPlaza.chronicle.summaryAll', {
                    days: effectiveBuckets.length,
                    total: fullDatasetTotal,
                  })}
                </span>
                <span className="hidden items-center gap-2.5 text-[11px] text-[var(--ink-muted)] sm:inline-flex">
                  <span className="inline-flex items-center gap-1">
                    <span
                      aria-hidden="true"
                      className="size-1.5 rounded-full"
                      style={{ backgroundColor: MINERAL_GOOD }}
                    />
                    {t('common:publicPlaza.chronicle.legendGood')}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span
                      aria-hidden="true"
                      className="size-1.5 rounded-full"
                      style={{ backgroundColor: MINERAL_EVIL }}
                    />
                    {t('common:publicPlaza.chronicle.legendEvil')}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <span
                      aria-hidden="true"
                      className="size-1.5 rounded-full"
                      style={{ backgroundColor: MINERAL_OTHER }}
                    />
                    {t('common:publicPlaza.chronicle.legendOther')}
                  </span>
                </span>
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {selectedDate ? (
              <button
                type="button"
                data-testid="chronometer-reset-date"
                onClick={() => onSelectDate(null)}
                className="btn-secondary min-h-7 border-[var(--brass)]/65 px-2.5 text-[11px] font-medium text-[var(--accent)]"
              >
                {t('common:publicPlaza.chronicle.allDates')}
              </button>
            ) : null}
            <button
              type="button"
              disabled={!canStepPrev}
              aria-label={t('common:publicPlaza.chronicle.prevDate')}
              onClick={() => handleStepDate(-1)}
              className="btn-secondary size-7 p-0"
            >
              <ChevronIcon direction="left" />
            </button>
            <button
              type="button"
              disabled={!canStepNext}
              aria-label={t('common:publicPlaza.chronicle.nextDate')}
              onClick={() => handleStepDate(1)}
              className="btn-secondary size-7 p-0"
            >
              <ChevronIcon direction="right" />
            </button>
          </div>
        </div>

        {/* Middle: Brass Celestial Arc + Ticks + Outcome Micro-Dots + Mechanical Needle */}
        <div className="relative z-10 mx-auto mt-1 aspect-[680/76] w-full max-w-[680px]">
          <svg
            aria-hidden="true"
            viewBox={`0 0 ${DEFAULT_CHRONOMETER_WIDTH} ${DEFAULT_CHRONOMETER_HEIGHT}`}
            className="pointer-events-none h-full w-full overflow-visible"
          >
            {/* Dashed inner calibration arc */}
            <path
              d={innerArcPath}
              fill="none"
              stroke="#BFA98A"
              strokeOpacity="0.58"
              strokeWidth="0.85"
              strokeDasharray="3 3"
            />

            {/* Main 1px brass celestial arc */}
            <path
              d={mainArcPath}
              fill="none"
              stroke="#9C7A3C"
              strokeOpacity="0.72"
              strokeWidth="1.15"
            />

            {/* End calibration finials */}
            <circle
              cx={arcControl.p0.x}
              cy={arcControl.p0.y}
              r="2.2"
              fill="#FBF8F0"
              stroke="#9C7A3C"
              strokeWidth="1"
            />
            <circle
              cx={arcControl.p2.x}
              cy={arcControl.p2.y}
              r="2.2"
              fill="#FBF8F0"
              stroke="#9C7A3C"
              strokeWidth="1"
            />

            {/* Center resting calibration diamond */}
            <polygon
              points={`${restCenter.x},${restCenter.y - 3.8} ${restCenter.x + 3.8},${restCenter.y} ${restCenter.x},${restCenter.y + 3.8} ${restCenter.x - 3.8},${restCenter.y}`}
              fill="#FBF8F0"
              stroke="#9C7A3C"
              strokeOpacity="0.75"
              strokeWidth="1"
            />

            {/* Daily tick marks and 3px mineral micro-dots */}
            {arcPoints.map((pt) => {
              const isActive = pt.bucket.date === selectedDate
              const tipX = pt.x + pt.nx * pt.tickLength
              const tipY = pt.y + pt.ny * pt.tickLength
              return (
                <g key={pt.bucket.date}>
                  <line
                    x1={pt.x}
                    y1={pt.y}
                    x2={tipX}
                    y2={tipY}
                    stroke={isActive ? MINERAL_EVIL : MINERAL_OTHER}
                    strokeOpacity={isActive ? 1 : 0.78}
                    strokeWidth={isActive ? 1.7 : 1.15}
                    strokeLinecap="round"
                  />
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isActive ? 2.5 : 1.65}
                    fill={isActive ? MINERAL_EVIL : MINERAL_OTHER}
                    fillOpacity={isActive ? 1 : 0.85}
                  />
                  {pt.dots.map((dot, dotIdx) => {
                    const dist = pt.tickLength + 4.2 + dotIdx * 4.1
                    return (
                      <circle
                        key={`${pt.bucket.date}-d-${dotIdx}`}
                        cx={pt.x + pt.nx * dist}
                        cy={pt.y + pt.ny * dist}
                        r="1.5"
                        fill={outcomeColor(dot)}
                        fillOpacity={isActive ? 1 : 0.86}
                      />
                    )
                  })}
                </g>
              )
            })}

            {/* Mechanical brass needle (symmetric transparent bounding circle prevents rotation wobble) */}
            <motion.g
              initial={false}
              animate={{ x: needleTarget.x, y: needleTarget.y }}
              transition={motionSpring(motionOn, MOTION_SPRINGS.mechanical)}
            >
              <motion.g
                initial={false}
                animate={{ rotate: needleTarget.angleDeg }}
                transition={motionSpring(motionOn, MOTION_SPRINGS.mechanical)}
                style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
              >
                <circle cx="0" cy="0" r="18" fill="transparent" />
                <line
                  x1="0"
                  y1="7"
                  x2="0"
                  y2="-12"
                  stroke={activePoint ? MINERAL_EVIL : MINERAL_OTHER}
                  strokeWidth="1.35"
                  strokeLinecap="round"
                />
                <polygon
                  points="0,-16 2.7,-10.5 -2.7,-10.5"
                  fill={activePoint ? MINERAL_EVIL : MINERAL_OTHER}
                />
                <polygon
                  points="0,-4.4 4.4,0 0,4.4 -4.4,0"
                  fill="#FBF8F0"
                  stroke={activePoint ? MINERAL_EVIL : MINERAL_OTHER}
                  strokeWidth="1.2"
                />
                <circle
                  cx="0"
                  cy="0"
                  r="1.45"
                  fill={activePoint ? MINERAL_EVIL : MINERAL_OTHER}
                />
              </motion.g>
            </motion.g>
          </svg>

          {/* Interactive hit targets positioned over every arc tick */}
          {arcPoints.map((pt, idx) => {
            const isActive = pt.bucket.date === selectedDate
            const leftPct = (pt.x / DEFAULT_CHRONOMETER_WIDTH) * 100
            const topPct = (pt.y / DEFAULT_CHRONOMETER_HEIGHT) * 100
            return (
              <button
                key={pt.bucket.date}
                ref={(el) => {
                  tickButtonRefs.current[idx] = el
                }}
                type="button"
                data-testid={`chronometer-tick-${pt.bucket.date}`}
                aria-pressed={isActive}
                aria-label={t('common:publicPlaza.chronicle.tickAria', {
                  date: pt.bucket.date,
                  count: pt.bucket.count,
                  good: pt.bucket.goodWins,
                  evil: pt.bucket.evilWins,
                })}
                title={`${pt.bucket.date} · ${t('common:publicPlaza.chronicle.dayMatchCount', { count: pt.bucket.count })}`}
                onClick={() =>
                  onSelectDate(isActive ? null : pt.bucket.date)
                }
                onKeyDown={(e) => handleTickKeyDown(e, idx)}
                style={{
                  left: `${leftPct}%`,
                  top: `${topPct}%`,
                  transform: 'translate(-50%, -50%)',
                }}
                className="group absolute inline-flex size-6 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-[var(--brass)]"
              >
                <span
                  aria-hidden="true"
                  className={`size-2.5 rounded-full border transition-opacity ${
                    isActive
                      ? 'border-[var(--accent)]/60 bg-[var(--accent)]/12 opacity-100'
                      : 'border-[var(--brass)]/70 bg-[var(--bg-elevated)]/70 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100'
                  }`}
                />
              </button>
            )
          })}
        </div>

        {/* Bottom Edge: Earliest & Latest Date Labels */}
        <div className="relative z-10 mt-0.5 flex items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)] tabular-nums">
          <span className="truncate">{earliestDate ?? ''}</span>
          {latestDate && latestDate !== earliestDate ? (
            <span className="truncate text-right">{latestDate}</span>
          ) : null}
        </div>
      </div>

      {/* Lower Deck: Centered Copperplate Chronicle Axis */}
      <div
        data-testid="public-chronicle-axis"
        className="relative"
      >
        {dateGroups.length === 0 ? (
          <div className="grimoire-sheet relative px-6 py-10 text-center">
            <TarotCornerBrackets />
            <div className="relative z-10 flex flex-col items-center gap-2.5">
              <DraftingEmptyEmblem variant="folio" className="size-9 opacity-75" />
              <p className="font-manuscript text-sm text-[var(--ink)]">
                {t('common:publicPlaza.chronicle.emptySelectedDate')}
              </p>
              {selectedDate ? (
                <button
                  type="button"
                  onClick={() => onSelectDate(null)}
                  className="btn-secondary min-h-8 px-3 text-xs"
                >
                  {t('common:publicPlaza.chronicle.clearDateFilter')}
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="relative space-y-5 py-2">
            {/* Desktop centered vertical brass axis + top/bottom diamond finials */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-1 bottom-1 left-1/2 hidden w-px -translate-x-1/2 bg-[var(--brass)]/45 md:block"
            >
              <span className="absolute -top-1 left-1/2 size-2 -translate-x-1/2 rotate-45 border border-[var(--brass)] bg-[var(--bg-elevated)]" />
              <span className="absolute -bottom-1 left-1/2 size-2 -translate-x-1/2 rotate-45 border border-[var(--brass)] bg-[var(--bg-elevated)]" />
            </div>

            {/* Narrow (<md) single-side left vertical brass axis + finials */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute top-1 bottom-1 left-2.5 w-px bg-[var(--brass)]/45 md:hidden"
            >
              <span className="absolute -top-1 left-1/2 size-2 -translate-x-1/2 rotate-45 border border-[var(--brass)] bg-[var(--bg-elevated)]" />
              <span className="absolute -bottom-1 left-1/2 size-2 -translate-x-1/2 rotate-45 border border-[var(--brass)] bg-[var(--bg-elevated)]" />
            </div>

            {dateGroups.map((group) => {
              const isDateSelected = selectedDate === group.date
              const canFilterDate = group.date !== 'unknown'
              return (
                <div key={group.date} className="space-y-3.5">
                  {/* Embossed Brass Date Seal */}
                  <div className="relative z-10 flex items-center pl-6 md:justify-center md:pl-0">
                    <span
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 left-2.5 h-px w-3.5 -translate-y-1/2 bg-[var(--brass)]/55 md:hidden"
                    />
                    <button
                      type="button"
                      disabled={!canFilterDate}
                      data-testid={`chronicle-date-seal-${group.date}`}
                      aria-pressed={isDateSelected}
                      aria-label={t('common:publicPlaza.chronicle.sealAria', {
                        date: group.date,
                        count: group.count,
                      })}
                      onClick={() => {
                        if (!canFilterDate) return
                        onSelectDate(isDateSelected ? null : group.date)
                      }}
                      className={`inline-flex items-center gap-2 rounded-[2px] border px-3 py-1 text-xs shadow-[inset_0_0_0_1px_rgb(251_248_240_/_0.7)] transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brass)] ${
                        isDateSelected
                          ? 'border-[var(--accent)]/75 bg-[var(--bg-elevated)] text-[var(--accent)]'
                          : 'border-[var(--brass)]/60 bg-[var(--bg-panel)] text-[var(--ink)] hover:border-[var(--brass)]'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`size-1.5 rotate-45 ${
                          isDateSelected ? 'bg-[var(--accent)]' : 'bg-[var(--brass)]'
                        }`}
                      />
                      <span className="font-manuscript font-semibold tracking-wide tabular-nums">
                        {group.year ? (
                          <span className="mr-1 font-normal text-[var(--ink-muted)]">
                            {group.year}
                          </span>
                        ) : null}
                        {group.monthDay}
                      </span>
                      <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                        · {t('common:publicPlaza.chronicle.dayMatchCount', { count: group.count })}
                      </span>
                      <span className="inline-flex items-center gap-1" aria-hidden="true">
                        {group.goodWins > 0 ? (
                          <span
                            className="size-1.5 rounded-full"
                            style={{ backgroundColor: MINERAL_GOOD }}
                          />
                        ) : null}
                        {group.evilWins > 0 ? (
                          <span
                            className="size-1.5 rounded-full"
                            style={{ backgroundColor: MINERAL_EVIL }}
                          />
                        ) : null}
                        {group.otherCount > 0 ? (
                          <span
                            className="size-1.5 rounded-full"
                            style={{ backgroundColor: MINERAL_OTHER }}
                          />
                        ) : null}
                      </span>
                    </button>
                  </div>

                  {/* Alternating Match Folio Cards */}
                  <div className="space-y-3.5">
                    {group.entries.map(({ item, globalIndex, side }) => {
                      const badge = winnerBadge(item.winner, (k) =>
                        t(k as 'common:publicPlaza.winnerGood'),
                      )
                      const binding = resolveFolioBinding(
                        item.author.handle,
                        item.author.groupBadge?.tone ?? null,
                      )
                      const nodeColor = outcomeColor(item.winner)
                      const itemKey = `${item.author.handle}:${item.clientId}`
                      const stagger = Math.min(globalIndex, 6) * 0.045

                      const card = (
                        <motion.div
                          initial={motionOn ? { opacity: 0, y: 8 } : false}
                          animate={{ opacity: 1, y: 0 }}
                          transition={motionTransition(motionOn, 0.24, stagger)}
                          className="min-w-0"
                        >
                          <article
                            data-testid={`public-feed-card-${item.clientId}`}
                            className="grimoire-sheet-interactive folio-cloth-texture relative flex flex-col justify-between gap-3 overflow-hidden px-4.5 py-3.5"
                          >
                            {/* Inner-edge 3px mineral spine bar (faces central axis on desktop, left axis on narrow) */}
                            <span
                              aria-hidden="true"
                              style={{ backgroundColor: binding.spineBg }}
                              className={`pointer-events-none absolute inset-y-0 z-10 w-[3px] ${
                                side === 'left'
                                  ? 'left-0 md:right-0 md:left-auto'
                                  : 'left-0'
                              }`}
                            />

                            {/* Outer thin stacked-page edge accent */}
                            <span
                              aria-hidden="true"
                              style={STACKED_PAGE_STYLE}
                              className={`pointer-events-none absolute inset-y-[2px] z-10 w-[3px] border-[var(--line)]/75 ${
                                side === 'left'
                                  ? 'right-0 border-l md:right-auto md:left-0 md:border-r md:border-l-0'
                                  : 'right-0 border-l'
                              }`}
                            />

                            <TarotCornerBrackets className="z-10" />

                            <button
                              type="button"
                              onClick={() =>
                                onOpenMatch(item.author.handle, item.clientId)
                              }
                              className="relative z-10 flex flex-1 cursor-pointer flex-col gap-1.5 text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brass)]"
                            >
                              <div className="flex items-start justify-between gap-2">
                                <h3 className="font-manuscript min-w-0 flex-1 truncate text-base font-semibold text-[var(--ink)]">
                                  {item.title || item.scriptName}
                                </h3>
                                <span
                                  className={`shrink-0 rounded-[2px] border px-1.5 py-0.5 text-[10px] font-medium ${badge.cls}`}
                                >
                                  {badge.label}
                                </span>
                              </div>
                              <p className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--ink-muted)] tabular-nums">
                                <span>{item.scriptName}</span>
                                {item.scriptVersion ? (
                                  <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1 font-mono text-[10px]">
                                    {item.scriptVersion}
                                  </span>
                                ) : null}
                                <span>· {item.playerCount}P</span>
                                <span>
                                  · {item.eventCount}{' '}
                                  {locale === 'en' ? 'logs' : '条'}
                                </span>
                              </p>
                            </button>

                            <div className="relative z-10 flex items-center justify-between gap-2 border-t border-[var(--line)]/65 pt-2.5 text-xs">
                              <Link
                                to={buildProfilePath(item.author.handle)}
                                className="inline-flex min-w-0 items-center gap-2 text-[var(--ink)] transition-colors hover:text-[var(--accent)]"
                              >
                                <UserAvatar
                                  avatarUrl={item.author.avatarUrl}
                                  displayName={item.author.displayName}
                                  handle={item.author.handle}
                                  size="xs"
                                />
                                <span className="truncate font-medium">
                                  {item.author.displayName}
                                </span>
                                <UserGroupBadge
                                  badge={item.author.groupBadge ?? null}
                                />
                              </Link>
                              <button
                                type="button"
                                onClick={() =>
                                  onOpenMatch(item.author.handle, item.clientId)
                                }
                                className="btn-secondary min-h-7 shrink-0 px-2.5 text-[11px]"
                              >
                                {t('common:profile.viewMatch')} →
                              </button>
                            </div>
                          </article>
                        </motion.div>
                      )

                      return (
                        <div
                          key={itemKey}
                          className="relative pl-6 md:grid md:grid-cols-[minmax(0,1fr)_40px_minmax(0,1fr)] md:items-center md:pl-0"
                        >
                          {/* Narrow (<md) left-axis horizontal connector + outcome diamond */}
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute top-1/2 left-2.5 h-px w-3.5 -translate-y-1/2 bg-[var(--brass)]/55 md:hidden"
                          />
                          <span
                            aria-hidden="true"
                            style={{ backgroundColor: nodeColor }}
                            className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-[var(--bg-elevated)] shadow-[0_0_0_1px_rgb(156_122_60_/_0.5)] md:hidden"
                          />

                          {/* Desktop Left Column */}
                          <div className="min-w-0">
                            {side === 'left' ? card : null}
                          </div>

                          {/* Desktop Center 40px Connector Track */}
                          <div
                            aria-hidden="true"
                            className="relative hidden h-full items-center justify-center md:flex"
                          >
                            <span
                              className={`pointer-events-none absolute top-1/2 h-px -translate-y-1/2 bg-[var(--brass)]/60 ${
                                side === 'left'
                                  ? 'right-1/2 left-0'
                                  : 'right-0 left-1/2'
                              }`}
                            />
                            <span
                              style={{ backgroundColor: nodeColor }}
                              className="relative z-10 size-2.5 rotate-45 border border-[var(--bg-elevated)] shadow-[0_0_0_1px_rgb(156_122_60_/_0.5)]"
                            />
                          </div>

                          {/* Desktop Right Column (and narrow card fallback when side === 'right') */}
                          <div className="min-w-0">
                            {side === 'right' ? card : null}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </section>
  )
}
