/**
 * Pure architectural drafting & horological geometry engine for the
 * warm-parchment slender Big Ben blueprint and kinetic concentric ring cover.
 * Zero React or DOM dependencies.
 */

export const DRAFTING_VIEWBOX = { width: 820, height: 820 } as const

export const MAIN_CENTER = { cx: 410, cy: 410 } as const

export const DIAL_CENTER = { cx: 410, cy: 330 } as const

export const BIG_BEN_METRICS = {
  topY: 42,
  baseY: 778,
  totalHeight: 736,
  shaftWidth: 88,
  clockStageWidth: 124,
  dialRadius: 46,
} as const

export const MINI_GEAR_MODULE = 1.65
export const MINI_GEAR_ADDENDUM = 1.25
export const MINI_GEAR_DEDENDUM = 1.55
export const MINI_BASE_GEAR_PERIOD_SEC = 28

export interface SpokedGearGeometryInput {
  teeth: number
  pitchRadius: number
  addendum: number
  dedendum: number
  innerRimRadius: number
  hubRadius: number
  spokeCount: number
}

export interface MiniDialGearSpec {
  id: 'great' | 'pinion'
  teeth: number
  pitchRadius: number
  outerRadius: number
  rootRadius: number
  innerRimRadius: number
  hubRadius: number
  spokes: number
  dx: number
  dy: number
  direction: 1 | -1
  durationSec: number
  initialAngleDeg: number
  path: string
}

export interface DraftingArcSpec {
  id: 'outer-brass' | 'mid-sapphire' | 'inner-carmine' | 'upper-dial-brass'
  cx: number
  cy: number
  innerR: number
  outerR: number
  startDeg: number
  endDeg: number
  fill: string
  stroke: string
  strokeWidth: number
  startSweepDeg: number
  sweepDurationSec: number
  sweepDelaySec: number
  path: string
}

export interface AzimuthTickPoint {
  index: number
  x1: number
  y1: number
  x2: number
  y2: number
  isMajor: boolean
}

export interface DialTickPoint {
  index: number
  x1: number
  y1: number
  x2: number
  y2: number
  isMidnight: boolean
  isCardinal: boolean
}

export interface DraftingNodeSpec {
  id: string
  kind: 'diamond' | 'dot' | 'ring'
  x: number
  y: number
  size: number
  fill: string
  stroke?: string
  delaySec: number
}

export interface PaperSpeckleSpec {
  id: number
  x: number
  y: number
  r: number
  opacity: number
}

function fmt(n: number): string {
  return Number(n.toFixed(2)).toString()
}

function normalizeDeg(deg: number): number {
  const m = deg % 360
  return m < 0 ? m + 360 : m
}

/**
 * Generates a closed flat annular circular arc wedge centered strictly at (0, 0).
 * 0 deg points straight up (12 o'clock) and angles advance clockwise.
 */
export function generateArcWedgePath(
  innerR: number,
  outerR: number,
  startDeg: number,
  endDeg: number,
): string {
  const a1 = (startDeg * Math.PI) / 180
  const a2 = (endDeg * Math.PI) / 180
  const span = normalizeDeg(endDeg - startDeg)
  const largeArc = span > 180 ? 1 : 0
  const x1 = Math.sin(a1) * outerR
  const y1 = -Math.cos(a1) * outerR
  const x2 = Math.sin(a2) * outerR
  const y2 = -Math.cos(a2) * outerR
  const x3 = Math.sin(a2) * innerR
  const y3 = -Math.cos(a2) * innerR
  const x4 = Math.sin(a1) * innerR
  const y4 = -Math.cos(a1) * innerR
  return [
    `M ${fmt(x1)} ${fmt(y1)}`,
    `A ${fmt(outerR)} ${fmt(outerR)} 0 ${largeArc} 1 ${fmt(x2)} ${fmt(y2)}`,
    `L ${fmt(x3)} ${fmt(y3)}`,
    `A ${fmt(innerR)} ${fmt(innerR)} 0 ${largeArc} 0 ${fmt(x4)} ${fmt(y4)}`,
    'Z',
  ].join(' ')
}

function appendGearToothOutline(
  teeth: number,
  rRoot: number,
  rOuter: number,
): string {
  const step = (Math.PI * 2) / teeth
  const cmds: string[] = []
  for (let i = 0; i < teeth; i += 1) {
    const base = i * step
    const a0 = base + step * 0.08
    const a1 = base + step * 0.24
    const a2 = base + step * 0.48
    const a3 = base + step * 0.64
    const cmd = i === 0 ? 'M' : 'L'
    cmds.push(
      `${cmd} ${fmt(Math.cos(a0) * rRoot)} ${fmt(Math.sin(a0) * rRoot)}`,
      `L ${fmt(Math.cos(a1) * rOuter)} ${fmt(Math.sin(a1) * rOuter)}`,
      `L ${fmt(Math.cos(a2) * rOuter)} ${fmt(Math.sin(a2) * rOuter)}`,
      `L ${fmt(Math.cos(a3) * rRoot)} ${fmt(Math.sin(a3) * rRoot)}`,
    )
  }
  cmds.push('Z')
  return cmds.join(' ')
}

function appendSpokeCutouts(
  spokeCount: number,
  hubR: number,
  rimR: number,
): string {
  if (spokeCount <= 0 || rimR <= hubR + 1.5) return ''
  const sector = (Math.PI * 2) / spokeCount
  const spokeHalfAngle = Math.min(0.24, sector * 0.16)
  const parts: string[] = []
  for (let i = 0; i < spokeCount; i += 1) {
    const start = i * sector + spokeHalfAngle
    const end = (i + 1) * sector - spokeHalfAngle
    if (end <= start + 0.12) continue
    const x1 = Math.cos(start) * rimR
    const y1 = Math.sin(start) * rimR
    const x2 = Math.cos(end) * rimR
    const y2 = Math.sin(end) * rimR
    const x3 = Math.cos(end) * hubR
    const y3 = Math.sin(end) * hubR
    const x4 = Math.cos(start) * hubR
    const y4 = Math.sin(start) * hubR
    const largeArc = end - start > Math.PI ? 1 : 0
    parts.push(
      `M ${fmt(x1)} ${fmt(y1)} A ${fmt(rimR)} ${fmt(rimR)} 0 ${largeArc} 1 ${fmt(x2)} ${fmt(y2)} L ${fmt(x3)} ${fmt(y3)} A ${fmt(hubR)} ${fmt(hubR)} 0 ${largeArc} 0 ${fmt(x4)} ${fmt(y4)} Z`,
    )
  }
  return parts.join(' ')
}

function appendCenterBore(boreR: number): string {
  const r = fmt(boreR)
  return `M ${r} 0 A ${r} ${r} 0 1 0 -${r} 0 A ${r} ${r} 0 1 0 ${r} 0 Z`
}

/**
 * Generates an SVG compound path centered strictly at (0, 0).
 */
export function generateSpokedGearPath(input: SpokedGearGeometryInput): string {
  const rOuter = input.pitchRadius + input.addendum
  const rRoot = Math.max(input.innerRimRadius + 1.4, input.pitchRadius - input.dedendum)
  const outline = appendGearToothOutline(input.teeth, rRoot, rOuter)
  const cutouts = appendSpokeCutouts(
    input.spokeCount,
    input.hubRadius,
    input.innerRimRadius,
  )
  const bore = appendCenterBore(Math.max(1.2, input.hubRadius * 0.38))
  return [outline, cutouts, bore].filter(Boolean).join(' ')
}

/** Computes 2 miniature 1px meshing gears nested inside Big Ben's dial chamber. */
export function computeMiniDialGears(): readonly MiniDialGearSpec[] {
  const greatTeeth = 16
  const greatPitch = (MINI_GEAR_MODULE * greatTeeth) / 2
  const greatRim = 8.6
  const greatHub = 3.8
  const great: MiniDialGearSpec = {
    id: 'great',
    teeth: greatTeeth,
    pitchRadius: greatPitch,
    outerRadius: Number((greatPitch + MINI_GEAR_ADDENDUM).toFixed(2)),
    rootRadius: Number((greatPitch - MINI_GEAR_DEDENDUM).toFixed(2)),
    innerRimRadius: greatRim,
    hubRadius: greatHub,
    spokes: 5,
    dx: 0,
    dy: 0,
    direction: 1,
    durationSec: MINI_BASE_GEAR_PERIOD_SEC,
    initialAngleDeg: 0,
    path: generateSpokedGearPath({
      teeth: greatTeeth,
      pitchRadius: greatPitch,
      addendum: MINI_GEAR_ADDENDUM,
      dedendum: MINI_GEAR_DEDENDUM,
      innerRimRadius: greatRim,
      hubRadius: greatHub,
      spokeCount: 5,
    }),
  }

  const pinionTeeth = 10
  const pinionPitch = (MINI_GEAR_MODULE * pinionTeeth) / 2
  const pinionRim = 4.6
  const pinionHub = 2.4
  const contactAngleDeg = -42
  const centerDist = greatPitch + pinionPitch
  const rad = (contactAngleDeg * Math.PI) / 180
  const parentPhase = contactAngleDeg / (360 / greatTeeth)
  const initialAngleDeg = Number(
    normalizeDeg(
      contactAngleDeg + 180 - (-parentPhase + 0.5) * (360 / pinionTeeth),
    ).toFixed(2),
  )

  const pinion: MiniDialGearSpec = {
    id: 'pinion',
    teeth: pinionTeeth,
    pitchRadius: pinionPitch,
    outerRadius: Number((pinionPitch + MINI_GEAR_ADDENDUM).toFixed(2)),
    rootRadius: Number((pinionPitch - MINI_GEAR_DEDENDUM).toFixed(2)),
    innerRimRadius: pinionRim,
    hubRadius: pinionHub,
    spokes: 4,
    dx: Number((Math.cos(rad) * centerDist).toFixed(2)),
    dy: Number((Math.sin(rad) * centerDist).toFixed(2)),
    direction: -1,
    durationSec: Number(
      (MINI_BASE_GEAR_PERIOD_SEC * (pinionTeeth / greatTeeth)).toFixed(4),
    ),
    initialAngleDeg,
    path: generateSpokedGearPath({
      teeth: pinionTeeth,
      pitchRadius: pinionPitch,
      addendum: MINI_GEAR_ADDENDUM,
      dedendum: MINI_GEAR_DEDENDUM,
      innerRimRadius: pinionRim,
      hubRadius: pinionHub,
      spokeCount: 4,
    }),
  }

  return [great, pinion]
}

export const MINI_DIAL_GEARS: readonly MiniDialGearSpec[] = computeMiniDialGears()

export const AZIMUTH_RING_MOTION = {
  cx: MAIN_CENTER.cx,
  cy: MAIN_CENTER.cy,
  radius: 298,
  startSweepDeg: 42,
  sweepDurationSec: 1.22,
  sweepDelaySec: 0.06,
} as const

export const DRAFTING_ARCS: readonly DraftingArcSpec[] = [
  {
    id: 'outer-brass',
    cx: MAIN_CENTER.cx,
    cy: MAIN_CENTER.cy,
    innerR: 263,
    outerR: 272,
    startDeg: 18,
    endDeg: 130,
    fill: '#C9A96E',
    stroke: '#2B241D',
    strokeWidth: 0.9,
    startSweepDeg: -125,
    sweepDurationSec: 1.18,
    sweepDelaySec: 0.08,
    path: generateArcWedgePath(263, 272, 18, 130),
  },
  {
    id: 'mid-sapphire',
    cx: MAIN_CENTER.cx,
    cy: MAIN_CENTER.cy,
    innerR: 205,
    outerR: 211,
    startDeg: 214,
    endDeg: 290,
    fill: '#35536B',
    stroke: 'none',
    strokeWidth: 0,
    startSweepDeg: 108,
    sweepDurationSec: 1.12,
    sweepDelaySec: 0.12,
    path: generateArcWedgePath(205, 211, 214, 290),
  },
  {
    id: 'inner-carmine',
    cx: MAIN_CENTER.cx,
    cy: MAIN_CENTER.cy,
    innerR: 151,
    outerR: 156,
    startDeg: 304,
    endDeg: 368,
    fill: '#8E3B36',
    stroke: 'none',
    strokeWidth: 0,
    startSweepDeg: -140,
    sweepDurationSec: 1.04,
    sweepDelaySec: 0.16,
    path: generateArcWedgePath(151, 156, 304, 368),
  },
  {
    id: 'upper-dial-brass',
    cx: DIAL_CENTER.cx,
    cy: DIAL_CENTER.cy,
    innerR: 71,
    outerR: 76,
    startDeg: 16,
    endDeg: 148,
    fill: '#C9A96E',
    stroke: '#2B241D',
    strokeWidth: 0.85,
    startSweepDeg: 150,
    sweepDurationSec: 1.08,
    sweepDelaySec: 0.1,
    path: generateArcWedgePath(71, 76, 16, 148),
  },
]

/** Computes radial azimuth ticks centered strictly at (0, 0). */
export function generateAzimuthTicks(
  radius: number,
  count: number,
): readonly AzimuthTickPoint[] {
  return Array.from({ length: count }, (_, index) => {
    const angleDeg = (360 / count) * index
    const rad = (angleDeg * Math.PI) / 180
    const isMajor = index % 4 === 0
    const len = isMajor ? 10 : 4.5
    const r2 = radius + len
    return {
      index,
      x1: Number((Math.sin(rad) * radius).toFixed(2)),
      y1: Number((-Math.cos(rad) * radius).toFixed(2)),
      x2: Number((Math.sin(rad) * r2).toFixed(2)),
      y2: Number((-Math.cos(rad) * r2).toFixed(2)),
      isMajor,
    }
  })
}

/** Computes 12 crisp hour ticks around Big Ben's clock center. */
export function generateDialTicks(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
): readonly DialTickPoint[] {
  return Array.from({ length: 12 }, (_, index) => {
    const rad = (index * 30 * Math.PI) / 180
    const isMidnight = index === 0
    const isCardinal = index % 3 === 0
    const rStart = isCardinal ? innerR - 2.5 : innerR
    return {
      index,
      x1: Number((cx + Math.sin(rad) * rStart).toFixed(2)),
      y1: Number((cy - Math.cos(rad) * rStart).toFixed(2)),
      x2: Number((cx + Math.sin(rad) * outerR).toFixed(2)),
      y2: Number((cy - Math.cos(rad) * outerR).toFixed(2)),
      isMidnight,
      isCardinal,
    }
  })
}

export const DRAFTING_NODES: readonly DraftingNodeSpec[] = [
  { id: 'diag-ne-ring', kind: 'ring', x: 641, y: 179, size: 5.5, fill: '#DFD6C3', stroke: '#2B241D', delaySec: 0.36 },
  { id: 'diag-ne-dot', kind: 'dot', x: 599, y: 221, size: 3.4, fill: '#2B241D', delaySec: 0.42 },
  { id: 'diag-ne-diamond', kind: 'diamond', x: 519, y: 301, size: 4.5, fill: '#8E3B36', delaySec: 0.48 },
  { id: 'diag-sw-diamond', kind: 'diamond', x: 221, y: 599, size: 5.2, fill: '#2B241D', delaySec: 0.44 },
  { id: 'diag-sw-dot', kind: 'dot', x: 179, y: 641, size: 2.8, fill: '#9C7A3C', delaySec: 0.52 },
  { id: 'cross-nw-dot', kind: 'dot', x: 225, y: 311, size: 3.2, fill: '#35536B', delaySec: 0.56 },
  { id: 'cross-se-ring', kind: 'ring', x: 595, y: 509, size: 4.8, fill: '#DFD6C3', stroke: '#8E3B36', delaySec: 0.6 },
  { id: 'eq-west-diamond', kind: 'diamond', x: 84, y: 410, size: 4.2, fill: '#9C7A3C', delaySec: 0.5 },
  { id: 'eq-east-diamond', kind: 'diamond', x: 736, y: 410, size: 4.2, fill: '#9C7A3C', delaySec: 0.5 },
  { id: 'top-plumb-dot', kind: 'dot', x: 410, y: 26, size: 3.0, fill: '#8E3B36', delaySec: 0.64 },
]

export const PAPER_SPECKLES: readonly PaperSpeckleSpec[] = Array.from(
  { length: 24 },
  (_, index) => {
    const x = 44 + ((index * 173 + 57) % 732)
    const y = 38 + ((index * 211 + 83) % 744)
    return {
      id: index,
      x,
      y,
      r: Number((0.7 + (index % 3) * 0.32).toFixed(2)),
      opacity: Number((0.14 + (index % 4) * 0.05).toFixed(2)),
    }
  },
)
