import { describe, expect, it } from 'vitest'
import {
  CONSTELLATIONS,
  generateStarField,
  ORBITS,
  STAR_FIELD,
} from './maintenanceOrreryGeometry'

describe('maintenanceOrreryGeometry', () => {
  it('defines three staggered orbits with 36s, 60s, and 90s periods', () => {
    expect(ORBITS).toHaveLength(3)
    expect(ORBITS.map((o) => o.periodSec)).toEqual([36, 60, 90])
    expect(ORBITS.map((o) => o.id)).toEqual(['moon', 'sun', 'planet'])
    const phases = new Set(ORBITS.map((o) => o.phaseDeg))
    expect(phases.size).toBe(3)
    for (const orbit of ORBITS) {
      expect(orbit.rx).toBeGreaterThan(orbit.ry)
      expect(orbit.phaseFrac).toBeCloseTo(orbit.phaseDeg / 360, 6)
    }
  })

  it('generates a deterministic star field inside normalized bounds', () => {
    const a = generateStarField(72, 20261224)
    const b = generateStarField(72, 20261224)
    expect(a).toEqual(b)
    expect(STAR_FIELD.length).toBeGreaterThanOrEqual(65)
    expect(STAR_FIELD.length).toBeLessThanOrEqual(80)
    for (const star of STAR_FIELD) {
      expect(star.x).toBeGreaterThanOrEqual(0)
      expect(star.x).toBeLessThanOrEqual(1)
      expect(star.y).toBeGreaterThanOrEqual(0)
      expect(star.y).toBeLessThanOrEqual(1)
      expect(star.twinkleSec).toBeGreaterThanOrEqual(4)
      expect(star.twinkleSec).toBeLessThanOrEqual(7)
      expect(star.delaySec).toBeLessThanOrEqual(0)
    }
  })

  it('defines Big Dipper, Orion, and Cassiopeia inside normalized bounds', () => {
    expect(CONSTELLATIONS.map((c) => c.id)).toEqual([
      'big-dipper',
      'orion',
      'cassiopeia',
    ])
    expect(CONSTELLATIONS[0]!.stars).toHaveLength(7)
    expect(CONSTELLATIONS[1]!.stars.length).toBeGreaterThanOrEqual(9)
    expect(CONSTELLATIONS[2]!.stars).toHaveLength(5)
    for (const c of CONSTELLATIONS) {
      expect(c.anchor.x).toBeGreaterThanOrEqual(0)
      expect(c.anchor.y).toBeGreaterThanOrEqual(0)
      expect(c.anchor.x + c.anchor.width).toBeLessThanOrEqual(1)
      expect(c.anchor.y + c.anchor.height).toBeLessThanOrEqual(1)
      for (const star of c.stars) {
        expect(star.x).toBeGreaterThanOrEqual(0)
        expect(star.x).toBeLessThanOrEqual(1)
        expect(star.y).toBeGreaterThanOrEqual(0)
        expect(star.y).toBeLessThanOrEqual(1)
      }
      for (const [from, to] of c.segments) {
        expect(from).toBeGreaterThanOrEqual(0)
        expect(from).toBeLessThan(c.stars.length)
        expect(to).toBeGreaterThanOrEqual(0)
        expect(to).toBeLessThan(c.stars.length)
      }
    }
  })
})
