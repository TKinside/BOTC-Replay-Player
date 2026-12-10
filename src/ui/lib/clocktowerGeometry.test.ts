import { describe, expect, it } from 'vitest'
import {
  AZIMUTH_RING_MOTION,
  BIG_BEN_METRICS,
  DIAL_CENTER,
  DRAFTING_ARCS,
  DRAFTING_NODES,
  MINI_DIAL_GEARS,
  PAPER_SPECKLES,
  generateArcWedgePath,
  generateAzimuthTicks,
  generateDialTicks,
  generateSpokedGearPath,
} from './clocktowerGeometry'

describe('slender Big Ben proportions and drafting arcs', () => {
  it('enforces slender Elizabeth Tower shaft aspect ratio > 7.5', () => {
    const slenderness =
      BIG_BEN_METRICS.totalHeight / BIG_BEN_METRICS.shaftWidth
    expect(slenderness).toBeGreaterThan(7.5)
    expect(BIG_BEN_METRICS.clockStageWidth).toBeLessThan(140)
  })

  it('builds closed annular wedge paths centered around (0, 0)', () => {
    const path = generateArcWedgePath(100, 110, 15, 135)
    expect(path.startsWith('M ')).toBe(true)
    expect(path.endsWith('Z')).toBe(true)
    expect(path.match(/\bA\b/g)).toHaveLength(2)
  })

  it('configures 4 flat mineral arcs plus rotating azimuth ring with mixed CW/CCW sweeps', () => {
    expect(DRAFTING_ARCS).toHaveLength(4)
    const cw = DRAFTING_ARCS.filter((a) => a.startSweepDeg < 0)
    const ccw = DRAFTING_ARCS.filter((a) => a.startSweepDeg > 0)
    expect(cw.length).toBeGreaterThan(0)
    expect(ccw.length).toBeGreaterThan(0)
    expect(AZIMUTH_RING_MOTION.startSweepDeg).toBeGreaterThan(0)
    expect(DRAFTING_NODES.length).toBeGreaterThanOrEqual(8)
    expect(PAPER_SPECKLES).toHaveLength(24)
  })
})

describe('miniature dial gears and ticks', () => {
  it('keeps 2 miniature 1px gears strictly inside Big Ben dial cavity with true pitch meshing', () => {
    expect(MINI_DIAL_GEARS).toHaveLength(2)
    const [great, pinion] = MINI_DIAL_GEARS
    expect(great.dx).toBe(0)
    expect(great.dy).toBe(0)
    const dist = Math.hypot(pinion.dx - great.dx, pinion.dy - great.dy)
    expect(dist).toBeCloseTo(great.pitchRadius + pinion.pitchRadius, 1)
    expect(pinion.direction).toBe(-great.direction)
    expect(pinion.durationSec / great.durationSec).toBeCloseTo(
      pinion.teeth / great.teeth,
      3,
    )
    expect(dist + pinion.outerRadius).toBeLessThan(33)
  })

  it('generates symmetric compound spoked paths, 48 azimuth ticks, and 12 dial ticks', () => {
    const gearPath = generateSpokedGearPath({
      teeth: 12,
      pitchRadius: 12,
      addendum: 1.2,
      dedendum: 1.5,
      innerRimRadius: 7.5,
      hubRadius: 3.2,
      spokeCount: 4,
    })
    expect(gearPath.match(/\bM\b/g)).toHaveLength(6)
    expect(generateAzimuthTicks(298, 48)).toHaveLength(48)

    const ticks = generateDialTicks(DIAL_CENTER.cx, DIAL_CENTER.cy, 36, 41)
    expect(ticks).toHaveLength(12)
    expect(ticks[0].isMidnight).toBe(true)
    expect(ticks[0].x1).toBe(DIAL_CENTER.cx)
    expect(ticks[6].x1).toBe(DIAL_CENTER.cx)
  })
})
