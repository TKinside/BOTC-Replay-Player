/**
 * Pure dialog, step-slide, and view-fade motion tokens & directional helpers.
 * No React, no DOM access.
 */

export type DialogMotionVariant = 'center' | 'sheet' | 'top' | 'lightbox'

/**
 * Shared asymmetric timing tokens (seconds / px).
 * Exits are intentionally 25%-30% faster than entrances so closing feels crisp.
 */
export const DIALOG_MOTION_TOKENS = {
  backdropEnter: 0.18,
  backdropExit: 0.13,
  panelEnter: {
    center: 0.19,
    sheet: 0.2,
    top: 0.16,
    lightbox: 0.18,
  },
  panelExit: {
    center: 0.13,
    sheet: 0.14,
    top: 0.12,
    lightbox: 0.13,
  },
  perspectivePx: 1200,
  unfoldRotateXDeg: 3.5,
  exitRotateXDeg: 1.5,
  stepSlideDuration: 0.16,
  stepSlideOffsetPx: 10,
  viewFadeDuration: 0.15,
  viewFadeOffsetPx: 6,
  drawerRevealDuration: 0.18,
  drawerRevealOffsetPx: 4,
} as const

/**
 * Decide horizontal nudge direction for wizard steps:
 * - Returns `-1` when navigating backward (`nextDepth < prevDepth`).
 * - Returns `1` when advancing forward or switching at the same depth.
 */
export function resolveStepSlideDirection(
  prevDepth: number,
  nextDepth: number,
): 1 | -1 {
  return nextDepth < prevDepth ? -1 : 1
}

/**
 * Decide horizontal nudge direction when stepping between seats in batch mode:
 * - Returns `-1` when wrapping or stepping to an earlier seat index.
 * - Returns `1` when advancing forward.
 */
export function resolveSeatStepDirection(
  prevSeatIndex: number,
  nextSeatIndex: number,
): 1 | -1 {
  return nextSeatIndex < prevSeatIndex ? -1 : 1
}

/** Clamp role-assignment completion ratio to [0, 1] for pure GPU scaleX bars. */
export function computeAssignProgressRatio(
  assignedCount: number,
  totalCount: number,
): number {
  if (!Number.isFinite(totalCount) || totalCount <= 0) return 0
  if (!Number.isFinite(assignedCount)) return 0
  return Math.min(1, Math.max(0, assignedCount / totalCount))
}
