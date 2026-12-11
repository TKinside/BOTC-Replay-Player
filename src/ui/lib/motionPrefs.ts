/**
 * Motion intensity preferences and shared motion tokens.
 *
 * - `immersive`: ambient layer + narrative animations + interaction micro-motion.
 * - `narrative`: narrative animations + interaction micro-motion (no ambient layer).
 * - `off`: every animation is skipped and final states render instantly.
 *
 * Pure module: no React, no DOM access.
 */

export type MotionLevel = 'immersive' | 'narrative' | 'off'

export const MOTION_LEVELS: readonly MotionLevel[] = ['immersive', 'narrative', 'off']

export const DEFAULT_MOTION_LEVEL: MotionLevel = 'immersive'

export const MOTION_LEVEL_LABEL: Record<MotionLevel, string> = {
  immersive: '沉浸',
  narrative: '仅叙事',
  off: '关闭',
}

/** Single easing curve shared by every interaction animation. */
export const MOTION_EASE = [0.22, 1, 0.36, 1] as const
/** Fast-start exponential deceleration for hero/editorial entrances. */
export const MOTION_EASE_OUT_EXPO = [0.16, 1, 0.3, 1] as const
/** Crisp accelerating ease for exits (20-30% faster than entrances). */
export const MOTION_EASE_IN = [0.4, 0, 1, 1] as const

/** Spring presets aligned with web-motion-engineering standards. */
export const MOTION_SPRINGS = {
  /** Tactile buttons, toggles, and instant actions with near-zero overshoot. */
  snappy: { type: 'spring', stiffness: 450, damping: 32, mass: 0.8 },
  /** Shared layoutId tab indicators, segmented pills, and list reflows. */
  smooth: { type: 'spring', stiffness: 320, damping: 30, mass: 1 },
  /** Larger drawers, rails, and detail disclosures. */
  gentle: { type: 'spring', stiffness: 240, damping: 28, mass: 1 },
  /** Ceremonial needle/blueprint detents (opening visual only). */
  mechanical: { type: 'spring', stiffness: 380, damping: 24, mass: 0.9 },
} as const

export type MotionSpringPreset =
  (typeof MOTION_SPRINGS)[keyof typeof MOTION_SPRINGS]

/** Duration tokens in seconds. */
export const MOTION_DURATION = {
  feedback: 0.16,
  enter: 0.24,
  exit: 0.15,
  page: 0.28,
  stagger: 0.05,
  countUp: 0.8,
} as const

/** Maximum number of staggered items; later items enter together with the last step. */
export const MOTION_STAGGER_MAX_ITEMS = 6

export function normalizeMotionLevel(raw: unknown): MotionLevel {
  return raw === 'immersive' || raw === 'narrative' || raw === 'off'
    ? raw
    : DEFAULT_MOTION_LEVEL
}

/**
 * Operating-system "reduce motion" always wins over the stored preference.
 */
export function resolveEffectiveMotionLevel(
  preferred: MotionLevel,
  prefersReducedMotion: boolean,
): MotionLevel {
  return prefersReducedMotion ? 'off' : preferred
}

/** Interaction and narrative motion run in every level except `off`. */
export function isMotionEnabled(level: MotionLevel): boolean {
  return level !== 'off'
}

/** Ambient atmosphere runs only in the `immersive` level. */
export function isAmbientMotionEnabled(level: MotionLevel): boolean {
  return level === 'immersive'
}

/** Stagger delay in seconds for list item `index`, capped at the max item count. */
export function staggerDelay(index: number): number {
  const safe = Number.isFinite(index) && index > 0 ? Math.floor(index) : 0
  return Math.min(safe, MOTION_STAGGER_MAX_ITEMS) * MOTION_DURATION.stagger
}

/** Builds a transition that collapses to zero duration when motion is disabled. */
export function motionTransition(
  enabled: boolean,
  duration: number,
  delay = 0,
): { duration: number; delay: number; ease: typeof MOTION_EASE } {
  return {
    duration: enabled ? duration : 0,
    delay: enabled ? delay : 0,
    ease: MOTION_EASE,
  }
}

/** Builds a crisp accelerating exit transition (faster than entrance), or 0 duration when off. */
export function motionExitTransition(
  enabled: boolean,
  duration: number = MOTION_DURATION.exit,
): { duration: number; ease: typeof MOTION_EASE_IN } {
  return {
    duration: enabled ? duration : 0,
    ease: MOTION_EASE_IN,
  }
}

/** Returns a spring preset when motion is enabled, or an instant 0-duration fallback. */
export function motionSpring(
  enabled: boolean,
  spring: MotionSpringPreset = MOTION_SPRINGS.smooth,
): MotionSpringPreset | { duration: 0 } {
  return enabled ? spring : { duration: 0 }
}
