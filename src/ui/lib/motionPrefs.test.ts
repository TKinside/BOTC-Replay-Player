import { describe, expect, it } from 'vitest'
import {
  isAmbientMotionEnabled,
  isMotionEnabled,
  motionExitTransition,
  motionSpring,
  motionTransition,
  normalizeMotionLevel,
  resolveEffectiveMotionLevel,
  staggerDelay,
  MOTION_DURATION,
  MOTION_SPRINGS,
  MOTION_STAGGER_MAX_ITEMS,
} from './motionPrefs'

describe('motionPrefs', () => {
  it('normalizes unknown values to the immersive default', () => {
    expect(normalizeMotionLevel('narrative')).toBe('narrative')
    expect(normalizeMotionLevel('off')).toBe('off')
    expect(normalizeMotionLevel('loud')).toBe('immersive')
    expect(normalizeMotionLevel(undefined)).toBe('immersive')
  })

  it('forces off when the OS requests reduced motion', () => {
    expect(resolveEffectiveMotionLevel('immersive', true)).toBe('off')
    expect(resolveEffectiveMotionLevel('narrative', false)).toBe('narrative')
  })

  it('gates ambient motion to the immersive level only', () => {
    expect(isAmbientMotionEnabled('immersive')).toBe(true)
    expect(isAmbientMotionEnabled('narrative')).toBe(false)
    expect(isMotionEnabled('narrative')).toBe(true)
    expect(isMotionEnabled('off')).toBe(false)
  })

  it('caps stagger delay and rejects invalid indices', () => {
    expect(staggerDelay(0)).toBe(0)
    expect(staggerDelay(-3)).toBe(0)
    expect(staggerDelay(Number.NaN)).toBe(0)
    expect(staggerDelay(100)).toBeCloseTo(
      MOTION_STAGGER_MAX_ITEMS * MOTION_DURATION.stagger,
    )
  })

  it('collapses durations to zero when motion is disabled', () => {
    expect(motionTransition(false, 0.3, 0.1)).toMatchObject({ duration: 0, delay: 0 })
    expect(motionTransition(true, 0.3, 0.1)).toMatchObject({ duration: 0.3, delay: 0.1 })
    expect(motionExitTransition(false)).toMatchObject({ duration: 0 })
    expect(motionExitTransition(true)).toMatchObject({ duration: MOTION_DURATION.exit })
  })

  it('resolves spring presets when enabled and 0 duration when disabled', () => {
    expect(motionSpring(true, MOTION_SPRINGS.smooth)).toEqual(MOTION_SPRINGS.smooth)
    expect(motionSpring(false, MOTION_SPRINGS.snappy)).toEqual({ duration: 0 })
  })
})
