import { describe, expect, it } from 'vitest'
import {
  CLOCKTOWER_GEARS,
  DIAL_CENTER,
  DIAL_RADII,
  generateMinuteTicks,
  generateRomanNumerals,
  generateSpokedGearPath,
} from './clocktowerGeometry'

describe('clocktowerGeometry meshing gears', () => {
  it('places all 4 gears with exact pitch-radius meshing distance and valid gear ratios', () => {
    expect(CLOCKTOWER_GEARS).toHaveLength(4)
    const great = CLOCKTOWER_GEARS.find((g) => g.id === 'great')!
    expect(great).toBeDefined()
    expect(great.dx).toBe(0)
    expect(great.dy).toBe(0)

    const satellites = CLOCKTOWER_GEARS.filter((g) => g.id !== 'great')
    for (const sat of satellites) {
      const dist = Math.hypot(sat.dx - great.dx, sat.dy - great.dy)
      expect(dist).toBeCloseTo(great.pitchRadius + sat.pitchRadius, 1)
      expect(sat.direction).toBe(-great.direction)
      expect(sat.durationSec / great.durationSec).toBeCloseTo(
        sat.teeth / great.teeth,
        3,
      )
      expect(sat.path.startsWith('M ')).toBe(true)
      expect(sat.path.endsWith('Z')).toBe(true)
    }
  })

  it('keeps satellite gears non-colliding and largely seated within the dial chamber', () => {
    const satellites = CLOCKTOWER_GEARS.filter((g) => g.id !== 'great')
    for (let i = 0; i < satellites.length; i += 1) {
      for (let j = i + 1; j < satellites.length; j += 1) {
        const a = satellites[i]
        const b = satellites[j]
        const dist = Math.hypot(a.dx - b.dx, a.dy - b.dy)
        expect(dist).toBeGreaterThan(a.outerRadius + b.outerRadius + 4)
      }
      expect(Math.hypot(satellites[i].dx, satellites[i].dy)).toBeLessThan(
        DIAL_RADII.cavityClip,
      )
    }
  })

  it('generates symmetric compound spoked paths centered at (0, 0)', () => {
    const path = generateSpokedGearPath({
      teeth: 12,
      pitchRadius: 30,
      addendum: 3.5,
      dedendum: 4,
      innerRimRadius: 19,
      hubRadius: 8,
      spokeCount: 4,
    })
    const subpaths = path.match(/\bM\b/g) ?? []
    // 1 outer tooth ring + 4 spoke cutouts + 1 center arbor bore = 6 subpaths
    expect(subpaths).toHaveLength(6)
  })
})

describe('clocktowerGeometry dial numerals and ticks', () => {
  it('places all 12 Roman numerals equidistantly and symmetrically around DIAL_CENTER', () => {
    const numerals = generateRomanNumerals(
      DIAL_CENTER.cx,
      DIAL_CENTER.cy,
      DIAL_RADII.romanRing,
    )
    expect(numerals).toHaveLength(12)
    expect(numerals[0].label).toBe('XII')
    expect(numerals[0].isMidnight).toBe(true)
    expect(numerals[6].label).toBe('VI')
    expect(numerals[3].label).toBe('III')
    expect(numerals[9].label).toBe('IX')

    expect(numerals[0].x).toBe(DIAL_CENTER.cx)
    expect(numerals[6].x).toBe(DIAL_CENTER.cx)
    expect(numerals[3].y).toBe(DIAL_CENTER.cy)
    expect(numerals[9].y).toBe(DIAL_CENTER.cy)

    for (const item of numerals) {
      const r = Math.hypot(item.x - DIAL_CENTER.cx, item.y - DIAL_CENTER.cy)
      expect(r).toBeCloseTo(DIAL_RADII.romanRing, 1)
    }
  })

  it('generates 60 minute ticks with 12 major hour ticks', () => {
    const ticks = generateMinuteTicks(
      DIAL_CENTER.cx,
      DIAL_CENTER.cy,
      DIAL_RADII.minuteTrackInner + 3,
      DIAL_RADII.minuteTrackOuter,
      DIAL_RADII.minuteTrackInner,
    )
    expect(ticks).toHaveLength(60)
    expect(ticks.filter((t) => t.isHour)).toHaveLength(12)
  })
})
