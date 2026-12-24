import { describe, expect, it } from 'vitest'
import {
  BALANCE_HALF_BEAM,
  BALANCE_MAX_TILT_DEG,
  buildBezelTicks,
  buildSvgArcPath,
  computeBalanceScaleGeometry,
  computeObservatoryDialGeometry,
  OBSERVATORY_DIAL_END_DEG,
  OBSERVATORY_DIAL_START_DEG,
} from './observatoryDial'

describe('computeObservatoryDialGeometry', () => {
  it('returns neutral equilibrium when no Good/Evil matches are decided', () => {
    const geom = computeObservatoryDialGeometry(0, 0, 3)
    expect(geom).toEqual({
      totalDecided: 0,
      goodRate: null,
      evilRate: null,
      goodPct: null,
      evilPct: null,
      splitAngleDeg: 0,
      needleAngleDeg: 0,
      hasData: false,
    })
  })

  it('centers split and needle at 0° for 50/50 balance', () => {
    const geom = computeObservatoryDialGeometry(5, 5)
    expect(geom.hasData).toBe(true)
    expect(geom.totalDecided).toBe(10)
    expect(geom.goodRate).toBe(0.5)
    expect(geom.evilRate).toBe(0.5)
    expect(geom.goodPct).toBe(50)
    expect(geom.evilPct).toBe(50)
    expect(geom.splitAngleDeg).toBe(0)
    expect(geom.needleAngleDeg).toBe(0)
  })

  it('aligns needle with split angle (+105° at 100% Good wins, -105° at 100% Evil wins)', () => {
    const allGood = computeObservatoryDialGeometry(8, 0)
    expect(allGood.goodPct).toBe(100)
    expect(allGood.evilPct).toBe(0)
    expect(allGood.splitAngleDeg).toBe(OBSERVATORY_DIAL_END_DEG)
    expect(allGood.needleAngleDeg).toBe(OBSERVATORY_DIAL_END_DEG)

    const allEvil = computeObservatoryDialGeometry(0, 6)
    expect(allEvil.goodPct).toBe(0)
    expect(allEvil.evilPct).toBe(100)
    expect(allEvil.splitAngleDeg).toBe(OBSERVATORY_DIAL_START_DEG)
    expect(allEvil.needleAngleDeg).toBe(OBSERVATORY_DIAL_START_DEG)
  })

  it('computes asymmetric split and needle angles accurately', () => {
    const geom = computeObservatoryDialGeometry(7, 3)
    expect(geom.totalDecided).toBe(10)
    expect(geom.goodPct).toBe(70)
    expect(geom.evilPct).toBe(30)
    expect(geom.splitAngleDeg).toBe(42)
    expect(geom.needleAngleDeg).toBe(42)
  })

  it('sanitizes negative or non-finite inputs safely', () => {
    const geom = computeObservatoryDialGeometry(-4, Number.NaN, -2)
    expect(geom.hasData).toBe(false)
    expect(geom.totalDecided).toBe(0)
    expect(geom.needleAngleDeg).toBe(0)
  })
})

describe('buildSvgArcPath', () => {
  it('uses 12 o clock as 0° and clockwise positive sweep', () => {
    const quarterCw = buildSvgArcPath(100, 100, 50, 0, 90)
    expect(quarterCw).toBe('M 100 50 A 50 50 0 0 1 150 100')

    const quarterCcw = buildSvgArcPath(100, 100, 50, -90, 0)
    expect(quarterCcw).toBe('M 50 100 A 50 50 0 0 1 100 50')
  })

  it('sets large-arc flag for spans exceeding 180°', () => {
    const fullDial = buildSvgArcPath(
      100,
      112,
      56,
      OBSERVATORY_DIAL_START_DEG,
      OBSERVATORY_DIAL_END_DEG,
    )
    expect(fullDial).toContain('A 56 56 0 1 1')
  })

  it('returns empty string for degenerate arcs or invalid radius', () => {
    expect(buildSvgArcPath(100, 100, 50, 30, 30)).toBe('')
    expect(buildSvgArcPath(100, 100, 0, -90, 90)).toBe('')
  })
})

describe('buildBezelTicks', () => {
  it('generates 13 ticks for 12 intervals with major ticks at ends, quarters, and zenith', () => {
    const ticks = buildBezelTicks(
      100,
      112,
      64,
      73,
      OBSERVATORY_DIAL_START_DEG,
      OBSERVATORY_DIAL_END_DEG,
      12,
    )
    expect(ticks).toHaveLength(13)
    expect(ticks[0]?.angleDeg).toBe(-105)
    expect(ticks[6]?.angleDeg).toBe(0)
    expect(ticks[12]?.angleDeg).toBe(105)

    const majorIndices = ticks.filter((t) => t.isMajor).map((t) => t.index)
    expect(majorIndices).toEqual([0, 3, 6, 9, 12])

    // Zenith tick at 0° should lie straight up on cx = 100
    expect(ticks[6]?.x1).toBe(100)
    expect(ticks[6]?.x2).toBe(100)
    expect(ticks[6]?.y1).toBe(48)
    expect(ticks[6]?.y2).toBe(39)
  })

  it('returns empty list for invalid step count or radii', () => {
    expect(buildBezelTicks(100, 112, 64, 73, -105, 105, 0)).toEqual([])
    expect(buildBezelTicks(100, 112, 73, 64, -105, 105, 12)).toEqual([])
  })
})

describe('computeBalanceScaleGeometry', () => {
  it('returns level equilibrium for null, NaN, or 50/50 balance', () => {
    expect(computeBalanceScaleGeometry(null)).toEqual({
      tiltAngleDeg: 0,
      leftOffsetX: 0,
      leftOffsetY: 0,
      rightOffsetX: 0,
      rightOffsetY: 0,
      dominantSide: 'even',
    })
    expect(computeBalanceScaleGeometry(Number.NaN).dominantSide).toBe('even')
    expect(computeBalanceScaleGeometry(0.5)).toEqual({
      tiltAngleDeg: 0,
      leftOffsetX: 0,
      leftOffsetY: 0,
      rightOffsetX: 0,
      rightOffsetY: 0,
      dominantSide: 'even',
    })
  })

  it('sinks left Good pan when goodRate > 0.5 (62/38)', () => {
    const geom = computeBalanceScaleGeometry(0.62)
    expect(geom.dominantSide).toBe('good')
    expect(geom.tiltAngleDeg).toBeLessThan(0)
    expect(geom.tiltAngleDeg).toBeGreaterThan(-BALANCE_MAX_TILT_DEG)
    expect(geom.leftOffsetY).toBeGreaterThan(0)
    expect(geom.rightOffsetY).toBeLessThan(0)
    expect(geom.leftOffsetX).toBeCloseTo(-geom.rightOffsetX, 2)
    expect(geom.leftOffsetY).toBeCloseTo(-geom.rightOffsetY, 2)
  })

  it('sinks right Evil pan when goodRate < 0.5 (30/70)', () => {
    const geom = computeBalanceScaleGeometry(0.3)
    expect(geom.dominantSide).toBe('evil')
    expect(geom.tiltAngleDeg).toBeGreaterThan(0)
    expect(geom.leftOffsetY).toBeLessThan(0)
    expect(geom.rightOffsetY).toBeGreaterThan(0)
  })

  it('clamps extreme 100/0 and 0/100 ratios to ±12° with exact trig offsets', () => {
    const fullGood = computeBalanceScaleGeometry(1)
    expect(fullGood.tiltAngleDeg).toBe(-BALANCE_MAX_TILT_DEG)
    expect(fullGood.dominantSide).toBe('good')
    const rad = (-BALANCE_MAX_TILT_DEG * Math.PI) / 180
    expect(fullGood.leftOffsetX).toBeCloseTo(BALANCE_HALF_BEAM * (1 - Math.cos(rad)), 1)
    expect(fullGood.leftOffsetY).toBeCloseTo(-BALANCE_HALF_BEAM * Math.sin(rad), 1)

    const fullEvil = computeBalanceScaleGeometry(0)
    expect(fullEvil.tiltAngleDeg).toBe(BALANCE_MAX_TILT_DEG)
    expect(fullEvil.dominantSide).toBe('evil')
  })
})
