/**
 * Pure horological geometry engine for the Gothic mechanical clocktower opening.
 * Zero React or DOM dependencies so unit tests and SVG layers share exact math.
 */

export const TOWER_VIEWBOX = { width: 640, height: 860 } as const

export const DIAL_CENTER = { cx: 320, cy: 468 } as const

export const DIAL_RADII = {
  stoneArch: 206,
  outerBezel: 190,
  minuteTrackOuter: 181,
  minuteTrackInner: 171,
  romanRing: 150,
  innerBezel: 128,
  cavityClip: 124,
  hubOuter: 15,
  hubInner: 7,
} as const

export const GEAR_MODULE = 4.6
export const GEAR_ADDENDUM = 3.8
export const GEAR_DEDENDUM = 4.6
export const BASE_GEAR_PERIOD_SEC = 36

export type GearDepthPlane = 'front' | 'mid' | 'deep'

export interface SpokedGearGeometryInput {
  teeth: number
  pitchRadius: number
  addendum: number
  dedendum: number
  innerRimRadius: number
  hubRadius: number
  spokeCount: number
}

export interface MeshingGearSpec {
  id: 'great' | 'upper-left' | 'lower-right' | 'upper-right'
  teeth: number
  depth: GearDepthPlane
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

export interface RomanNumeralPoint {
  label: string
  hourIndex: number
  angleDeg: number
  x: number
  y: number
  isMidnight: boolean
}

export interface MinuteTickPoint {
  index: number
  angleDeg: number
  x1: number
  y1: number
  x2: number
  y2: number
  isHour: boolean
}

export interface DustMoteSpec {
  id: number
  leftPct: number
  topPct: number
  sizePx: number
  durationSec: number
  delaySec: number
  driftX: number
  driftY: number
  tone: 'brass' | 'moon'
}

const ROMAN_NUMERAL_LABELS = [
  'XII',
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
  'XI',
] as const

function fmt(n: number): string {
  return Number(n.toFixed(2)).toString()
}

function normalizeDeg(deg: number): number {
  const m = deg % 360
  return m < 0 ? m + 360 : m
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
  if (spokeCount <= 0 || rimR <= hubR + 3) return ''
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
 * Generates an SVG compound path centered strictly at (0, 0) for use with `fillRule="evenodd"`.
 */
export function generateSpokedGearPath(input: SpokedGearGeometryInput): string {
  const rOuter = input.pitchRadius + input.addendum
  const rRoot = Math.max(input.innerRimRadius + 2, input.pitchRadius - input.dedendum)
  const outline = appendGearToothOutline(input.teeth, rRoot, rOuter)
  const cutouts = appendSpokeCutouts(
    input.spokeCount,
    input.hubRadius,
    input.innerRimRadius,
  )
  const bore = appendCenterBore(Math.max(2.2, input.hubRadius * 0.36))
  return [outline, cutouts, bore].filter(Boolean).join(' ')
}

function createBaseGear(): MeshingGearSpec {
  const teeth = 24
  const pitchRadius = (GEAR_MODULE * teeth) / 2
  const innerRimRadius = 41
  const hubRadius = 14
  const spokes = 6
  return {
    id: 'great',
    teeth,
    depth: 'front',
    pitchRadius,
    outerRadius: pitchRadius + GEAR_ADDENDUM,
    rootRadius: pitchRadius - GEAR_DEDENDUM,
    innerRimRadius,
    hubRadius,
    spokes,
    dx: 0,
    dy: 0,
    direction: 1,
    durationSec: BASE_GEAR_PERIOD_SEC,
    initialAngleDeg: 0,
    path: generateSpokedGearPath({
      teeth,
      pitchRadius,
      addendum: GEAR_ADDENDUM,
      dedendum: GEAR_DEDENDUM,
      innerRimRadius,
      hubRadius,
      spokeCount: spokes,
    }),
  }
}

function placeSatelliteGear(
  parent: MeshingGearSpec,
  id: Exclude<MeshingGearSpec['id'], 'great'>,
  teeth: number,
  contactAngleDeg: number,
  depth: GearDepthPlane,
  spokes: number,
): MeshingGearSpec {
  const pitchRadius = (GEAR_MODULE * teeth) / 2
  const outerRadius = pitchRadius + GEAR_ADDENDUM
  const rootRadius = pitchRadius - GEAR_DEDENDUM
  const innerRimRadius = Number((rootRadius - 7.5).toFixed(2))
  const hubRadius = Number(Math.max(7.5, teeth * 0.62).toFixed(2))
  const centerDistance = parent.pitchRadius + pitchRadius
  const rad = (contactAngleDeg * Math.PI) / 180
  const dx = Number((parent.dx + Math.cos(rad) * centerDistance).toFixed(2))
  const dy = Number((parent.dy + Math.sin(rad) * centerDistance).toFixed(2))
  const direction = (parent.direction === 1 ? -1 : 1) as 1 | -1
  const durationSec = Number(
    (parent.durationSec * (teeth / parent.teeth)).toFixed(4),
  )
  const parentPhase =
    (contactAngleDeg - parent.initialAngleDeg) / (360 / parent.teeth)
  const initialAngleDeg = Number(
    normalizeDeg(
      contactAngleDeg + 180 - (-parentPhase + 0.5) * (360 / teeth),
    ).toFixed(2),
  )
  return {
    id,
    teeth,
    depth,
    pitchRadius,
    outerRadius,
    rootRadius,
    innerRimRadius,
    hubRadius,
    spokes,
    dx,
    dy,
    direction,
    durationSec,
    initialAngleDeg,
    path: generateSpokedGearPath({
      teeth,
      pitchRadius,
      addendum: GEAR_ADDENDUM,
      dedendum: GEAR_DEDENDUM,
      innerRimRadius,
      hubRadius,
      spokeCount: spokes,
    }),
  }
}

/** Computes 4 true pitch-meshing gears inside the recessed dial chamber. */
export function computeMeshingGears(): readonly MeshingGearSpec[] {
  const great = createBaseGear()
  const upperLeft = placeSatelliteGear(great, 'upper-left', 16, -140, 'mid', 5)
  const lowerRight = placeSatelliteGear(great, 'lower-right', 14, 35, 'mid', 5)
  const upperRight = placeSatelliteGear(great, 'upper-right', 12, -45, 'deep', 4)
  return [great, upperLeft, lowerRight, upperRight]
}

export const CLOCKTOWER_GEARS: readonly MeshingGearSpec[] = computeMeshingGears()

/** Computes polar coordinates for upright Roman numerals I..XII around the dial center. */
export function generateRomanNumerals(
  cx: number,
  cy: number,
  radius: number,
): readonly RomanNumeralPoint[] {
  return ROMAN_NUMERAL_LABELS.map((label, hourIndex) => {
    const angleDeg = hourIndex * 30
    const rad = (angleDeg * Math.PI) / 180
    return {
      label,
      hourIndex,
      angleDeg,
      x: Number((cx + Math.sin(rad) * radius).toFixed(2)),
      y: Number((cy - Math.cos(rad) * radius).toFixed(2)),
      isMidnight: hourIndex === 0,
    }
  })
}

/** Computes all 60 minute ticks and 12 major hour ticks around the bezel track. */
export function generateMinuteTicks(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  majorInnerR: number,
): readonly MinuteTickPoint[] {
  return Array.from({ length: 60 }, (_, index) => {
    const angleDeg = index * 6
    const rad = (angleDeg * Math.PI) / 180
    const isHour = index % 5 === 0
    const rStart = isHour ? majorInnerR : innerR
    const sin = Math.sin(rad)
    const cos = Math.cos(rad)
    return {
      index,
      angleDeg,
      x1: Number((cx + sin * rStart).toFixed(2)),
      y1: Number((cy - cos * rStart).toFixed(2)),
      x2: Number((cx + sin * outerR).toFixed(2)),
      y2: Number((cy - cos * outerR).toFixed(2)),
      isHour,
    }
  })
}

export const OPENING_DUST_MOTES: readonly DustMoteSpec[] = Array.from(
  { length: 18 },
  (_, index) => {
    const seed = (index * 37 + 13) % 100
    const seedB = (index * 53 + 29) % 100
    return {
      id: index,
      leftPct: 12 + ((seed * 0.76) | 0),
      topPct: 10 + ((seedB * 0.78) | 0),
      sizePx: 2 + (index % 3) * 0.8,
      durationSec: 6.5 + (index % 5) * 1.1,
      delaySec: -((index * 0.9) % 5),
      driftX: (index % 2 === 0 ? 1 : -1) * (8 + (index % 4) * 3),
      driftY: -(12 + (index % 4) * 4),
      tone: index % 3 === 0 ? 'moon' : 'brass',
    }
  },
)
