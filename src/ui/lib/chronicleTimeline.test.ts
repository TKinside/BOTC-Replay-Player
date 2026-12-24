import { describe, expect, it } from 'vitest'
import type {
  PublicMatchFeedItem,
  PublicMatchesTimelineBucket,
} from '@/lib/socialContent'
import {
  buildChronometerArcPoints,
  deriveFallbackTimelineBuckets,
  evaluateChronometerArc,
  groupMatchesByChronicleDate,
  MAX_CHRONOMETER_TICKS,
} from './chronicleTimeline'

function makeFeedItem(
  clientId: string,
  updatedAt: string,
  winner: PublicMatchFeedItem['winner'] = 'good',
): PublicMatchFeedItem {
  return {
    clientId,
    title: `Match ${clientId}`,
    scriptName: '暗流涌动',
    scriptVersion: 'v1.0',
    playerCount: 10,
    eventCount: 18,
    winner,
    createdAt: updatedAt,
    updatedAt,
    author: {
      handle: 'storyteller',
      displayName: 'Storyteller',
      avatarUrl: null,
      groupBadge: null,
    },
  }
}

describe('chronicleTimeline', () => {
  it('derives fallback daily buckets sorted newest first with accurate outcome tallies', () => {
    const items = [
      makeFeedItem('m1', '2026-12-23T14:00:00.000Z', 'good'),
      makeFeedItem('m2', '2026-12-21T09:00:00.000Z', 'evil'),
      makeFeedItem('m3', '2026-12-21T16:00:00.000Z', 'unset'),
      makeFeedItem('m4', '2026-12-21T20:00:00.000Z', 'good'),
      makeFeedItem('m5', 'invalid-date', 'good'),
    ]

    expect(deriveFallbackTimelineBuckets(items)).toEqual([
      { date: '2026-12-23', count: 1, goodWins: 1, evilWins: 0, otherCount: 0 },
      { date: '2026-12-21', count: 3, goodWins: 1, evilWins: 1, otherCount: 1 },
    ])
  })

  it('handles empty inputs cleanly', () => {
    expect(deriveFallbackTimelineBuckets([])).toEqual([])
    expect(buildChronometerArcPoints([])).toEqual([])
    expect(groupMatchesByChronicleDate([])).toEqual([])
  })

  it('orders chronometer arc points chronologically left (older) to right (newest) and centers single points', () => {
    const single = buildChronometerArcPoints([
      { date: '2026-12-22', count: 2, goodWins: 1, evilWins: 1, otherCount: 0 },
    ])
    expect(single).toHaveLength(1)
    expect(single[0]?.t).toBe(0.5)
    expect(single[0]?.angleDeg).toBeCloseTo(0, 5)
    expect(single[0]?.dots).toEqual(['good', 'evil'])

    const multi = buildChronometerArcPoints([
      { date: '2026-12-24', count: 3, goodWins: 2, evilWins: 1, otherCount: 0 },
      { date: '2026-12-20', count: 1, goodWins: 0, evilWins: 0, otherCount: 1 },
      { date: '2026-12-22', count: 2, goodWins: 1, evilWins: 1, otherCount: 0 },
    ])
    expect(multi.map((p) => p.bucket.date)).toEqual([
      '2026-12-20',
      '2026-12-22',
      '2026-12-24',
    ])
    expect(multi[0]!.x).toBeLessThan(multi[1]!.x)
    expect(multi[1]!.x).toBeLessThan(multi[2]!.x)
    expect(multi[1]!.y).toBeLessThan(multi[0]!.y)
    expect(multi[0]!.angleDeg).toBeLessThan(0)
    expect(multi[1]!.angleDeg).toBeCloseTo(0, 5)
    expect(multi[2]!.angleDeg).toBeGreaterThan(0)
  })

  it('caps chronometer ticks at the 28 most recent active dates', () => {
    const buckets: PublicMatchesTimelineBucket[] = Array.from({ length: 35 }, (_, idx) => {
      const day = String(idx + 1).padStart(2, '0')
      const month = idx < 31 ? '10' : '11'
      const dom = idx < 31 ? day : String(idx - 30).padStart(2, '0')
      return {
        date: `2026-${month}-${dom}`,
        count: 1,
        goodWins: 1,
        evilWins: 0,
        otherCount: 0,
      }
    })

    const points = buildChronometerArcPoints(buckets)
    expect(points).toHaveLength(MAX_CHRONOMETER_TICKS)
    // Oldest 7 dates (2026-10-01 .. 2026-10-07) dropped; earliest kept is 2026-10-08, latest is 2026-11-04
    expect(points[0]?.bucket.date).toBe('2026-10-08')
    expect(points[points.length - 1]?.bucket.date).toBe('2026-11-04')
    expect(points[0]?.t).toBe(0)
    expect(points[points.length - 1]?.t).toBe(1)
  })

  it('builds representative outcome micro-dots for small and high-volume days', () => {
    const points = buildChronometerArcPoints([
      { date: '2026-12-20', count: 3, goodWins: 2, evilWins: 1, otherCount: 0 },
      { date: '2026-12-21', count: 10, goodWins: 6, evilWins: 3, otherCount: 1 },
      { date: '2026-12-22', count: 2, goodWins: 0, evilWins: 0, otherCount: 0 },
    ])
    expect(points[0]?.dots).toEqual(['good', 'good', 'evil'])
    expect(points[1]?.dots).toHaveLength(4)
    expect(points[1]?.dots).toContain('good')
    expect(points[1]?.dots).toContain('evil')
    expect(points[1]?.dots).toContain('other')
    expect(points[2]?.dots).toEqual(['other'])
  })

  it('evaluates arc outward normal cleanly across [0, 1]', () => {
    const mid = evaluateChronometerArc(0.5, 680, 76)
    expect(mid.x).toBeCloseTo(340, 4)
    expect(mid.nx).toBeCloseTo(0, 4)
    expect(mid.ny).toBeCloseTo(-1, 4)
    expect(mid.angleDeg).toBeCloseTo(0, 4)
  })

  it('groups adjacent same-day matches preserving descending order and alternating left/right sides by globalIndex', () => {
    const items = [
      makeFeedItem('a1', '2026-12-24T18:00:00.000Z', 'good'),
      makeFeedItem('a2', '2026-12-24T12:00:00.000Z', 'evil'),
      makeFeedItem('b1', '2026-12-22T20:00:00.000Z', null),
      makeFeedItem('c1', '2026-12-20T10:00:00.000Z', 'good'),
      makeFeedItem('c2', '2026-12-20T09:00:00.000Z', 'good'),
    ]

    const groups = groupMatchesByChronicleDate(items)
    expect(groups).toHaveLength(3)

    expect(groups[0]).toMatchObject({
      date: '2026-12-24',
      year: '2026',
      monthDay: '12-24',
      count: 2,
      goodWins: 1,
      evilWins: 1,
      otherCount: 0,
    })
    expect(groups[0]!.entries.map((e) => [e.item.clientId, e.globalIndex, e.side])).toEqual([
      ['a1', 0, 'left'],
      ['a2', 1, 'right'],
    ])

    expect(groups[1]).toMatchObject({
      date: '2026-12-22',
      count: 1,
      goodWins: 0,
      evilWins: 0,
      otherCount: 1,
    })
    expect(groups[1]!.entries.map((e) => [e.item.clientId, e.globalIndex, e.side])).toEqual([
      ['b1', 2, 'left'],
    ])

    expect(groups[2]).toMatchObject({
      date: '2026-12-20',
      count: 2,
      goodWins: 2,
      evilWins: 0,
      otherCount: 0,
    })
    expect(groups[2]!.entries.map((e) => [e.item.clientId, e.globalIndex, e.side])).toEqual([
      ['c1', 3, 'right'],
      ['c2', 4, 'left'],
    ])
  })
})
