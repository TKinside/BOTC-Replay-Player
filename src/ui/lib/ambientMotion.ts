import { isAmbientMotionEnabled, type MotionLevel } from './motionPrefs'

/**
 * Pure helpers and particle physics for the ambient atmosphere layer:
 * constellations, drifting warm-gold dust canvas, candlelight vignette,
 * round-table crystal mist, and one-shot masthead gilded shimmer.
 *
 * Pure module: no React, no DOM access.
 */

export const AMBIENT_DESKTOP_MIN_WIDTH = 1024
export const AMBIENT_DUST_COUNT = 26
export const AMBIENT_DUST_MAX_DPR = 2

export interface AmbientRuntimeState {
  motionLevel: MotionLevel
  pageHidden: boolean
  modalOpen: boolean
  viewportWidth: number
}

export interface AmbientActiveFlags {
  ambientEnabled: boolean
  paused: boolean
  showDesktopAtmosphere: boolean
  runConstellations: boolean
  runDustCanvas: boolean
  runCandleVignette: boolean
  runCrystalMist: boolean
  runTitleShimmer: boolean
}

export interface DustMote {
  x: number
  y: number
  radius: number
  vx: number
  vy: number
  baseAlpha: number
  phase: number
  twinkleSpeed: number
}

/**
 * Resolves per-feature ambient motion flags from user preference, visibility,
 * active modal dialogs, and viewport width.
 */
export function resolveAmbientFlags(
  state: AmbientRuntimeState,
): AmbientActiveFlags {
  const ambientEnabled = isAmbientMotionEnabled(state.motionLevel)
  const isDesktop = state.viewportWidth >= AMBIENT_DESKTOP_MIN_WIDTH
  const paused = !ambientEnabled || state.pageHidden || state.modalOpen
  const showDesktopAtmosphere = ambientEnabled && isDesktop

  return {
    ambientEnabled,
    paused,
    showDesktopAtmosphere,
    runConstellations: ambientEnabled && !paused,
    runDustCanvas: showDesktopAtmosphere && !paused,
    runCandleVignette: showDesktopAtmosphere && !paused,
    runCrystalMist: ambientEnabled && !paused,
    runTitleShimmer: ambientEnabled,
  }
}

function createRng(seed: number): () => number {
  let s = (seed >>> 0) || 1
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0
    return s / 0x100000000
  }
}

/**
 * Generates deterministic warm-gold dust particles across a `width x height` canvas.
 */
export function createDustMotes(
  count: number,
  width: number,
  height: number,
  seed = 1796,
): DustMote[] {
  const safeCount = Math.max(0, Math.floor(count))
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  const rand = createRng(seed)
  const motes: DustMote[] = []

  for (let i = 0; i < safeCount; i += 1) {
    const dir = rand() < 0.5 ? -1 : 1
    motes.push({
      x: rand() * w,
      y: rand() * h,
      radius: 1.1 + rand() * 1.3,
      vx: dir * (3 + rand() * 5),
      vy: -(5 + rand() * 8),
      baseAlpha: 0.22 + rand() * 0.26,
      phase: rand() * Math.PI * 2,
      twinkleSpeed: 0.6 + rand() * 1.0,
    })
  }

  return motes
}

/**
 * Advances a single dust particle by `dtSec`, clamping delta time to prevent jumps
 * after tab throttling and wrapping seamlessly across canvas edges.
 */
export function stepDustMote(
  mote: DustMote,
  dtSec: number,
  width: number,
  height: number,
): DustMote {
  const safeDt = Number.isFinite(dtSec) ? Math.min(0.05, Math.max(0, dtSec)) : 0
  const w = Math.max(1, width)
  const h = Math.max(1, height)
  const margin = mote.radius * 2 + 4

  let x = mote.x + mote.vx * safeDt
  let y = mote.y + mote.vy * safeDt
  const phase = (mote.phase + mote.twinkleSpeed * safeDt) % (Math.PI * 2)

  if (x < -margin) x = w + margin
  else if (x > w + margin) x = -margin

  if (y < -margin) y = h + margin
  else if (y > h + margin) y = -margin

  return {
    ...mote,
    x,
    y,
    phase,
  }
}
