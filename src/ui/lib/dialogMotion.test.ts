import { describe, expect, it } from 'vitest'
import {
  DIALOG_MOTION_TOKENS,
  computeAssignProgressRatio,
  resolveSeatStepDirection,
  resolveStepSlideDirection,
  type DialogMotionVariant,
} from './dialogMotion'

describe('dialogMotion', () => {
  it('enforces exits strictly faster than entrances across all dialog variants', () => {
    expect(DIALOG_MOTION_TOKENS.backdropExit).toBeLessThan(
      DIALOG_MOTION_TOKENS.backdropEnter,
    )
    const variants: DialogMotionVariant[] = [
      'center',
      'sheet',
      'top',
      'lightbox',
    ]
    for (const variant of variants) {
      expect(DIALOG_MOTION_TOKENS.panelExit[variant]).toBeLessThan(
        DIALOG_MOTION_TOKENS.panelEnter[variant],
      )
    }
  })

  it('resolves wizard step slide direction cleanly for forward, peer, and back transitions', () => {
    expect(resolveStepSlideDirection(0, 1)).toBe(1)
    expect(resolveStepSlideDirection(1, 1)).toBe(1)
    expect(resolveStepSlideDirection(2, 1)).toBe(-1)
    expect(resolveStepSlideDirection(1, 0)).toBe(-1)
  })

  it('resolves batch seat slide direction for forward advance and wrap-around', () => {
    expect(resolveSeatStepDirection(0, 1)).toBe(1)
    expect(resolveSeatStepDirection(2, 2)).toBe(1)
    expect(resolveSeatStepDirection(5, 0)).toBe(-1)
    expect(resolveSeatStepDirection(4, 2)).toBe(-1)
  })

  it('clamps role assignment progress ratio to [0, 1]', () => {
    expect(computeAssignProgressRatio(0, 0)).toBe(0)
    expect(computeAssignProgressRatio(3, 0)).toBe(0)
    expect(computeAssignProgressRatio(-2, 5)).toBe(0)
    expect(computeAssignProgressRatio(3, 6)).toBe(0.5)
    expect(computeAssignProgressRatio(6, 6)).toBe(1)
    expect(computeAssignProgressRatio(9, 6)).toBe(1)
  })
})
