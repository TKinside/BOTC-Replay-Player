/**
 * Pure geometry helpers for the dual-ring brass observatory win-rate dial.
 *
 * Angle convention: 0° = 12 o'clock (top zenith / 50-50 equilibrium),
 * positive angles sweep clockwise (+105° = lower-right Evil end),
 * negative angles sweep counter-clockwise (-105° = lower-left Good end).
 */

export const OBSERVATORY_DIAL_START_DEG = -105
export const OBSERVATORY_DIAL_END_DEG = 105
export const OBSERVATORY_DIAL_SPAN_DEG = 210

export interface ObservatoryDialGeometry {
  totalDecided: number
  goodRate: number | null
  evilRate: number | null
  goodPct: number | null
  evilPct: number | null
  splitAngleDeg: number
  needleAngleDeg: number
  hasData: boolean
}

export interface ObservatoryBezelTick {
  index: number
  angleDeg: number
  x1: number
  y1: number
  x2: number
  y2: number
  isMajor: boolean
}

function roundCoord(value: number): number {
  return Math.round(value * 100) / 100
}

function sanitizeCount(raw: number | undefined): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw <= 0) return 0
  return raw
}

function polarPoint(cx: number, cy: number, r: number, deg: number): [number, number] {
  const rad = (deg * Math.PI) / 180
  return [roundCoord(cx + r * Math.sin(rad)), roundCoord(cy - r * Math.cos(rad))]
}

/**
 * Computes normalized Good/Evil rates, percentages, arc split angle, and
 * equilibrium needle angle on a 210° (-105° to +105°) observatory dial.
 */
export function computeObservatoryDialGeometry(
  goodWins: number,
  evilWins: number,
  otherCount = 0,
): ObservatoryDialGeometry {
  const safeGood = sanitizeCount(goodWins)
  const safeEvil = sanitizeCount(evilWins)
  // Sanitize otherCount for defensive consistency; undecided/other outcomes do not skew Good vs Evil equilibrium.
  void sanitizeCount(otherCount)
  const totalDecided = safeGood + safeEvil
  const hasData = totalDecided > 0

  if (!hasData) {
    return {
      totalDecided: 0,
      goodRate: null,
      evilRate: null,
      goodPct: null,
      evilPct: null,
      splitAngleDeg: 0,
      needleAngleDeg: 0,
      hasData: false,
    }
  }

  const goodRate = safeGood / totalDecided
  const evilRate = safeEvil / totalDecided
  const goodPct = Math.round(goodRate * 100)
  const evilPct = 100 - goodPct
  const splitAngleDeg = roundCoord(
    OBSERVATORY_DIAL_START_DEG + goodRate * OBSERVATORY_DIAL_SPAN_DEG,
  )
  const needleAngleDeg = roundCoord((0.5 - goodRate) * OBSERVATORY_DIAL_SPAN_DEG)

  return {
    totalDecided,
    goodRate,
    evilRate,
    goodPct,
    evilPct,
    splitAngleDeg,
    needleAngleDeg,
    hasData: true,
  }
}

/**
 * Builds an SVG arc path string (`M ... A ...`) using 0° = 12 o'clock and CW positive angles.
 */
export function buildSvgArcPath(
  cx: number,
  cy: number,
  r: number,
  startDeg: number,
  endDeg: number,
): string {
  if (
    !Number.isFinite(cx) ||
    !Number.isFinite(cy) ||
    !Number.isFinite(r) ||
    r <= 0 ||
    !Number.isFinite(startDeg) ||
    !Number.isFinite(endDeg)
  ) {
    return ''
  }

  const delta = endDeg - startDeg
  if (Math.abs(delta) < 1e-4) return ''

  // Clamp near-full circles slightly short of 360° so SVG arc endpoints never collapse.
  const clampedEnd =
    Math.abs(delta) >= 360 ? startDeg + Math.sign(delta) * 359.99 : endDeg
  const actualDelta = clampedEnd - startDeg
  const [x1, y1] = polarPoint(cx, cy, r, startDeg)
  const [x2, y2] = polarPoint(cx, cy, r, clampedEnd)
  const largeArcFlag = Math.abs(actualDelta) > 180 ? 1 : 0
  const sweepFlag = actualDelta >= 0 ? 1 : 0
  const radius = roundCoord(r)

  return `M ${x1} ${y1} A ${radius} ${radius} 0 ${largeArcFlag} ${sweepFlag} ${x2} ${y2}`
}

/**
 * Generates evenly spaced radial bezel ticks along an arc (`steps` intervals = `steps + 1` ticks).
 * Major ticks span full `rInner..rOuter`; minor ticks are slightly recessed from `rOuter`.
 */
export function buildBezelTicks(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  startDeg: number,
  endDeg: number,
  steps: number,
): ObservatoryBezelTick[] {
  if (
    !Number.isFinite(steps) ||
    steps <= 0 ||
    !Number.isFinite(rInner) ||
    !Number.isFinite(rOuter) ||
    rOuter <= rInner
  ) {
    return []
  }

  const totalIntervals = Math.floor(steps)
  const span = endDeg - startDeg
  const tickDepth = rOuter - rInner
  const minorInner = rInner + tickDepth * 0.38
  const ticks: ObservatoryBezelTick[] = []

  for (let i = 0; i <= totalIntervals; i += 1) {
    const ratio = i / totalIntervals
    const angleDeg = roundCoord(startDeg + span * ratio)
    const isMajor =
      i === 0 ||
      i === totalIntervals ||
      i * 2 === totalIntervals ||
      (totalIntervals % 4 === 0 && i % (totalIntervals / 4) === 0)
    const innerRadius = isMajor ? rInner : minorInner
    const [x1, y1] = polarPoint(cx, cy, innerRadius, angleDeg)
    const [x2, y2] = polarPoint(cx, cy, rOuter, angleDeg)

    ticks.push({
      index: i,
      angleDeg,
      x1,
      y1,
      x2,
      y2,
      isMajor,
    })
  }

  return ticks
}
