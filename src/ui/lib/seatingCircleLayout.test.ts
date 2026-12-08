import { describe, expect, it } from 'vitest'
import {
  computeSeatingCircleGeometry,
  getDefaultSeatingViewMode,
} from './seatingCircleLayout'

function remValue(remStr: string): number {
  return Number.parseFloat(remStr.replace('rem', ''))
}

describe('getDefaultSeatingViewMode', () => {
  it('defaults to circle for desktop sidebar panel and list for mobile bottom sheet', () => {
    expect(getDefaultSeatingViewMode('panel')).toBe('circle')
    expect(getDefaultSeatingViewMode('sheet')).toBe('list')
  })
})

describe('computeSeatingCircleGeometry', () => {
  it('expands orbit radius and shrinks token width cleanly as player count grows in embedded mode', () => {
    const g5 = computeSeatingCircleGeometry(5, 'embedded')
    const g11 = computeSeatingCircleGeometry(11, 'embedded')
    const g15 = computeSeatingCircleGeometry(15, 'embedded')
    const g18 = computeSeatingCircleGeometry(18, 'embedded')

    expect(g5.radius).toBeLessThanOrEqual(g11.radius)
    expect(g11.radius).toBeLessThanOrEqual(g15.radius)
    expect(g15.radius).toBeLessThanOrEqual(g18.radius)

    expect(remValue(g5.tokenWidth)).toBeGreaterThanOrEqual(remValue(g11.tokenWidth))
    expect(remValue(g11.tokenWidth)).toBeGreaterThan(remValue(g15.tokenWidth))
    expect(remValue(g15.tokenWidth)).toBeGreaterThan(remValue(g18.tokenWidth))

    expect(g5.iconSize).toBeGreaterThan(g11.iconSize)
    expect(g11.iconSize).toBeGreaterThan(g15.iconSize)
    expect(g15.iconSize).toBeGreaterThan(g18.iconSize)
  })

  it('shrinks seats smoothly in compact mobile circular view', () => {
    const g8 = computeSeatingCircleGeometry(8, 'compact')
    const g12 = computeSeatingCircleGeometry(12, 'compact')
    const g15 = computeSeatingCircleGeometry(15, 'compact')

    expect(remValue(g8.tokenWidth)).toBeGreaterThan(remValue(g12.tokenWidth))
    expect(remValue(g12.tokenWidth)).toBeGreaterThan(remValue(g15.tokenWidth))
    expect(g8.iconSize).toBeGreaterThan(g12.iconSize)
    expect(g12.iconSize).toBeGreaterThan(g15.iconSize)
  })

  it('preserves full round-table baseline sizing across thresholds and keeps badgeSize readable', () => {
    expect(computeSeatingCircleGeometry(0, 'full').radius).toBe(37.5)
    expect(computeSeatingCircleGeometry(11, 'full').radius).toBe(39.5)
    expect(computeSeatingCircleGeometry(15, 'full').radius).toBe(41.5)
    expect(computeSeatingCircleGeometry(15, 'full').tokenWidth).toBe('4.1rem')

    for (const mode of ['full', 'embedded', 'compact'] as const) {
      for (const count of [5, 8, 11, 13, 16]) {
        expect(computeSeatingCircleGeometry(count, mode).badgeSize).toBeGreaterThanOrEqual(19)
      }
    }
  })
})
