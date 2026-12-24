/**
 * Pure deterministic celestial orrery geometry for the maintenance fallback page
 * and in-app maintenance notice dialog.
 * Zero React or DOM dependencies; uses relative imports only for tsx script compatibility.
 */

export const ORRERY_VIEWBOX = { width: 820, height: 820 } as const

export const ORRERY_CENTER = { cx: 410, cy: 430 } as const

export const STARFIELD_VIEWBOX = { width: 1600, height: 1000 } as const

export const CONSTELLATION_CYCLE_SEC = 54

export type CelestialBodyKind = 'moon' | 'sun' | 'planet'

export interface OrreryOrbitSpec {
  id: CelestialBodyKind
  rx: number
  ry: number
  tiltDeg: number
  periodSec: number
  /** Starting phase in degrees (0..360) so bodies start staggered and never overlap on load. */
  phaseDeg: number
  /** Normalized phase fraction (0..1) used in CSS negative animation-delay. */
  phaseFrac: number
  body: CelestialBodyKind
}

export const ORBITS: readonly OrreryOrbitSpec[] = [
  {
    id: 'moon',
    rx: 170,
    ry: Math.round(170 * 0.34),
    tiltDeg: -12,
    periodSec: 36,
    phaseDeg: 38,
    phaseFrac: 38 / 360,
    body: 'moon',
  },
  {
    id: 'sun',
    rx: 250,
    ry: Math.round(250 * 0.3),
    tiltDeg: -8,
    periodSec: 60,
    phaseDeg: 145,
    phaseFrac: 145 / 360,
    body: 'sun',
  },
  {
    id: 'planet',
    rx: 330,
    ry: Math.round(330 * 0.26),
    tiltDeg: 6,
    periodSec: 90,
    phaseDeg: 292,
    phaseFrac: 292 / 360,
    body: 'planet',
  },
]

export interface StarSpec {
  id: number
  /** Normalized viewport x (0..1). */
  x: number
  /** Normalized viewport y (0..1). */
  y: number
  /** Radius in starfield viewBox pixels. */
  r: number
  /** Base opacity (0.16..0.52). */
  opacity: number
  /** Twinkle period in seconds (4..7). */
  twinkleSec: number
  /** Negative animation delay in seconds so stars twinkle out of phase. */
  delaySec: number
  /** Use brass tint for a minority of brighter stars. */
  tint: 'ink' | 'brass'
}

export function generateStarField(count = 72, seed = 20261224): StarSpec[] {
  let s = seed >>> 0
  const next = () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0
    return s / 0x100000000
  }

  const stars: StarSpec[] = []
  for (let i = 0; i < count; i += 1) {
    const x = Number((0.02 + next() * 0.96).toFixed(4))
    const y = Number((0.03 + next() * 0.94).toFixed(4))
    const sizeMix = next()
    const r = Number((0.8 + sizeMix * 1.2).toFixed(2))
    const opacity = Number((0.22 + sizeMix * 0.3).toFixed(3))
    const twinkleSec = Number((4 + next() * 3).toFixed(2))
    const delaySec = Number((-next() * twinkleSec).toFixed(2))
    const tint: 'ink' | 'brass' = sizeMix > 0.72 ? 'brass' : 'ink'
    stars.push({ id: i, x, y, r, opacity, twinkleSec, delaySec, tint })
  }
  return stars
}

export const STAR_FIELD: readonly StarSpec[] = generateStarField(72, 20261224)

export interface ConstellationStar {
  /** Normalized local x inside unit box (0..1). */
  x: number
  /** Normalized local y inside unit box (0..1). */
  y: number
  /** Relative apparent magnitude radius multiplier (0.8..1.6). */
  mag: number
}

export interface ConstellationSpec {
  id: 'big-dipper' | 'orion' | 'cassiopeia'
  /** Anchor top-left corner and scale in normalized viewport space (0..1). */
  anchor: { x: number; y: number; width: number; height: number }
  /** Group animation start offset in seconds within the 54s cycle. */
  cycleDelaySec: number
  stars: readonly ConstellationStar[]
  /** Pairs of indices into `stars`. */
  segments: readonly (readonly [number, number])[]
}

/**
 * Real star patterns normalized inside unit boxes (no text labels rendered).
 * Placed away from the left-center copy block so text remains calm and legible.
 */
export const CONSTELLATIONS: readonly ConstellationSpec[] = [
  {
    id: 'big-dipper',
    anchor: { x: 0.05, y: 0.06, width: 0.2, height: 0.14 },
    cycleDelaySec: 0,
    stars: [
      { x: 0.02, y: 0.22, mag: 1.3 }, // Dubhe
      { x: 0.11, y: 0.62, mag: 1.15 }, // Merak
      { x: 0.34, y: 0.72, mag: 1.1 }, // Phecda
      { x: 0.38, y: 0.36, mag: 0.95 }, // Megrez
      { x: 0.58, y: 0.31, mag: 1.35 }, // Alioth
      { x: 0.77, y: 0.24, mag: 1.2 }, // Mizar
      { x: 0.98, y: 0.42, mag: 1.3 }, // Alkaid
    ],
    segments: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 0],
      [3, 4],
      [4, 5],
      [5, 6],
    ],
  },
  {
    id: 'orion',
    anchor: { x: 0.855, y: 0.04, width: 0.11, height: 0.22 },
    cycleDelaySec: 18,
    stars: [
      { x: 0.24, y: 0.12, mag: 1.5 }, // Betelgeuse
      { x: 0.78, y: 0.18, mag: 1.25 }, // Bellatrix
      { x: 0.5, y: 0.04, mag: 0.9 }, // Meissa
      { x: 0.38, y: 0.49, mag: 1.15 }, // Alnitak
      { x: 0.5, y: 0.46, mag: 1.25 }, // Alnilam
      { x: 0.63, y: 0.43, mag: 1.1 }, // Mintaka
      { x: 0.21, y: 0.88, mag: 1.15 }, // Saiph
      { x: 0.76, y: 0.94, mag: 1.55 }, // Rigel
      { x: 0.46, y: 0.61, mag: 0.82 }, // Sword middle
      { x: 0.48, y: 0.69, mag: 0.88 }, // Sword lower
    ],
    segments: [
      [2, 0],
      [2, 1],
      [0, 1],
      [0, 3],
      [1, 5],
      [3, 4],
      [4, 5],
      [3, 6],
      [5, 7],
      [6, 7],
      [3, 8],
      [8, 9],
    ],
  },
  {
    id: 'cassiopeia',
    anchor: { x: 0.06, y: 0.81, width: 0.18, height: 0.11 },
    cycleDelaySec: 36,
    stars: [
      { x: 0.04, y: 0.24, mag: 1.15 }, // Caph
      { x: 0.27, y: 0.76, mag: 1.25 }, // Schedar
      { x: 0.52, y: 0.34, mag: 1.3 }, // Gamma Cas
      { x: 0.75, y: 0.82, mag: 1.1 }, // Ruchbah
      { x: 0.96, y: 0.18, mag: 0.95 }, // Segin
    ],
    segments: [
      [0, 1],
      [1, 2],
      [2, 3],
      [3, 4],
    ],
  },
]
