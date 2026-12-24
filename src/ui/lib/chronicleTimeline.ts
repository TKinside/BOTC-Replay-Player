import type {
  PublicMatchFeedItem,
  PublicMatchesTimelineBucket,
} from '@/lib/socialContent'

export const MAX_CHRONOMETER_TICKS = 28
export const DEFAULT_CHRONOMETER_WIDTH = 680
export const DEFAULT_CHRONOMETER_HEIGHT = 76
export const MAX_TICK_OUTCOME_DOTS = 4

export type ChronometerDotOutcome = 'good' | 'evil' | 'other'

export interface ChronometerArcControlPoints {
  p0: { x: number; y: number }
  p1: { x: number; y: number }
  p2: { x: number; y: number }
}

export interface ChronometerArcSample {
  t: number
  x: number
  y: number
  nx: number
  ny: number
  angleDeg: number
}

export interface ChronometerArcPoint extends ChronometerArcSample {
  bucket: PublicMatchesTimelineBucket
  tickLength: number
  dots: ChronometerDotOutcome[]
}

export interface ChronicleDateGroupEntry {
  item: PublicMatchFeedItem
  globalIndex: number
  side: 'left' | 'right'
}

export interface ChronicleDateGroup {
  date: string
  year: string
  monthDay: string
  count: number
  goodWins: number
  evilWins: number
  otherCount: number
  entries: ChronicleDateGroupEntry[]
}

const ISO_DATE_PREFIX_RE = /^\d{4}-\d{2}-\d{2}$/

function extractIsoDate(raw: string | null | undefined): string {
  if (typeof raw !== 'string' || raw.length < 10) return ''
  const prefix = raw.slice(0, 10)
  return ISO_DATE_PREFIX_RE.test(prefix) ? prefix : ''
}

/**
 * Derive daily timeline buckets from the currently loaded feed page when backend
 * `timelineBuckets` is absent (backward compatibility with older API responses).
 */
export function deriveFallbackTimelineBuckets(
  items: readonly PublicMatchFeedItem[],
): PublicMatchesTimelineBucket[] {
  const byDate = new Map<string, PublicMatchesTimelineBucket>()

  for (const item of items) {
    const date = extractIsoDate(item.updatedAt)
    if (!date) continue
    let bucket = byDate.get(date)
    if (!bucket) {
      bucket = { date, count: 0, goodWins: 0, evilWins: 0, otherCount: 0 }
      byDate.set(date, bucket)
    }
    bucket.count += 1
    if (item.winner === 'good') bucket.goodWins += 1
    else if (item.winner === 'evil') bucket.evilWins += 1
    else bucket.otherCount += 1
  }

  return Array.from(byDate.values()).sort((a, b) => b.date.localeCompare(a.date))
}

/**
 * Quadratic Bezier control points for the brass celestial chronometer arch.
 * Arch rises cleanly at center (t = 0.5) leaving top headroom for outward ticks and micro-dots.
 */
export function getChronometerArcControlPoints(
  width = DEFAULT_CHRONOMETER_WIDTH,
  height = DEFAULT_CHRONOMETER_HEIGHT,
): ChronometerArcControlPoints {
  const padX = Math.max(24, width * 0.055)
  return {
    p0: { x: padX, y: height * 0.8 },
    p1: { x: width * 0.5, y: height * 0.24 },
    p2: { x: width - padX, y: height * 0.8 },
  }
}

/** Evaluate point, outward (upward) unit normal, and tilt angle (deg from vertical) at parameter `t`. */
export function evaluateChronometerArc(
  t: number,
  width = DEFAULT_CHRONOMETER_WIDTH,
  height = DEFAULT_CHRONOMETER_HEIGHT,
): ChronometerArcSample {
  const clampedT = Math.max(0, Math.min(1, t))
  const { p0, p1, p2 } = getChronometerArcControlPoints(width, height)
  const u = 1 - clampedT

  const x = u * u * p0.x + 2 * u * clampedT * p1.x + clampedT * clampedT * p2.x
  const y = u * u * p0.y + 2 * u * clampedT * p1.y + clampedT * clampedT * p2.y

  const dx = 2 * u * (p1.x - p0.x) + 2 * clampedT * (p2.x - p1.x)
  const dy = 2 * u * (p1.y - p0.y) + 2 * clampedT * (p2.y - p1.y)
  const len = Math.hypot(dx, dy) || 1

  // Upward/outward unit normal when moving left-to-right (dx > 0)
  const nx = dy / len
  const ny = -dx / len
  const angleDeg = (Math.atan2(nx, -ny) * 180) / Math.PI

  return { t: clampedT, x, y, nx, ny, angleDeg }
}

function buildOutcomeDots(
  bucket: PublicMatchesTimelineBucket,
  maxDots = MAX_TICK_OUTCOME_DOTS,
): ChronometerDotOutcome[] {
  const good = Math.max(0, Math.floor(bucket.goodWins))
  const evil = Math.max(0, Math.floor(bucket.evilWins))
  const other = Math.max(0, Math.floor(bucket.otherCount))
  const sum = good + evil + other

  if (sum === 0) {
    return bucket.count > 0 ? ['other'] : []
  }

  if (sum <= maxDots) {
    return [
      ...Array<ChronometerDotOutcome>(good).fill('good'),
      ...Array<ChronometerDotOutcome>(evil).fill('evil'),
      ...Array<ChronometerDotOutcome>(other).fill('other'),
    ]
  }

  const entries: Array<{ kind: ChronometerDotOutcome; raw: number; allocated: number }> = [
    { kind: 'good', raw: good, allocated: good > 0 ? 1 : 0 },
    { kind: 'evil', raw: evil, allocated: evil > 0 ? 1 : 0 },
    { kind: 'other', raw: other, allocated: other > 0 ? 1 : 0 },
  ]

  let remaining = Math.max(0, maxDots - entries.reduce((acc, e) => acc + e.allocated, 0))
  while (remaining > 0) {
    let best: (typeof entries)[number] | null = null
    let bestScore = -1
    for (const entry of entries) {
      if (entry.raw <= entry.allocated) continue
      const score = entry.raw / (entry.allocated + 1)
      if (score > bestScore) {
        bestScore = score
        best = entry
      }
    }
    if (!best) break
    best.allocated += 1
    remaining -= 1
  }

  const dots: ChronometerDotOutcome[] = []
  for (const entry of entries) {
    for (let i = 0; i < entry.allocated; i += 1) {
      dots.push(entry.kind)
    }
  }
  return dots
}

/**
 * Map up to the 28 most recent active date buckets onto the brass celestial arc,
 * arranged chronologically from LEFT (older) to RIGHT (newest).
 */
export function buildChronometerArcPoints(
  buckets: readonly PublicMatchesTimelineBucket[],
  width = DEFAULT_CHRONOMETER_WIDTH,
  height = DEFAULT_CHRONOMETER_HEIGHT,
): ChronometerArcPoint[] {
  if (buckets.length === 0) return []

  const deduped = new Map<string, PublicMatchesTimelineBucket>()
  for (const bucket of buckets) {
    const cleanDate = extractIsoDate(bucket.date)
    if (!cleanDate || bucket.count <= 0) continue
    if (!deduped.has(cleanDate)) {
      deduped.set(cleanDate, { ...bucket, date: cleanDate })
    }
  }

  const recentDesc = Array.from(deduped.values())
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, MAX_CHRONOMETER_TICKS)

  const chronological = recentDesc.reverse()
  const total = chronological.length

  return chronological.map((bucket, idx) => {
    const t = total === 1 ? 0.5 : idx / (total - 1)
    const sample = evaluateChronometerArc(t, width, height)
    const tickLength = Math.min(
      12,
      Math.max(6, Math.round(6 + Math.log2(Math.max(1, bucket.count) + 1) * 2.2)),
    )
    return {
      bucket,
      ...sample,
      tickLength,
      dots: buildOutcomeDots(bucket),
    }
  })
}

/**
 * Group feed items by adjacent same-day dates while preserving incoming descending order,
 * assigning alternating left/right sides by global item index.
 */
export function groupMatchesByChronicleDate(
  items: readonly PublicMatchFeedItem[],
): ChronicleDateGroup[] {
  const groups: ChronicleDateGroup[] = []

  items.forEach((item, globalIndex) => {
    const cleanDate = extractIsoDate(item.updatedAt)
    const date = cleanDate || 'unknown'
    const side: 'left' | 'right' = globalIndex % 2 === 0 ? 'left' : 'right'
    const last = groups[groups.length - 1]

    if (last && last.date === date) {
      last.count += 1
      if (item.winner === 'good') last.goodWins += 1
      else if (item.winner === 'evil') last.evilWins += 1
      else last.otherCount += 1
      last.entries.push({ item, globalIndex, side })
      return
    }

    groups.push({
      date,
      year: cleanDate ? cleanDate.slice(0, 4) : '',
      monthDay: cleanDate ? cleanDate.slice(5, 10) : '—',
      count: 1,
      goodWins: item.winner === 'good' ? 1 : 0,
      evilWins: item.winner === 'evil' ? 1 : 0,
      otherCount: item.winner !== 'good' && item.winner !== 'evil' ? 1 : 0,
      entries: [{ item, globalIndex, side }],
    })
  })

  return groups
}
