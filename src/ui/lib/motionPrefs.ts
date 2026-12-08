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

/** Duration tokens in seconds. */
export const MOTION_DURATION = {
  feedback: 0.16,
  enter: 0.24,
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
