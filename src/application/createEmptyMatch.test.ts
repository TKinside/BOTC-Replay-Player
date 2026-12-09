import { describe, expect, it } from 'vitest'
import { createEmptyMatch } from './createEmptyMatch'

describe('createEmptyMatch', () => {
  it('defaults to empty players and setup-only phase', () => {
    const match = createEmptyMatch()
    expect(match.players).toEqual([])
    expect(match.phases.map((p) => [p.kind, p.index])).toEqual([['setup', 0]])
  })

  it('pre-populates seats and supports setup-and-night1 and night1-only modes', () => {
    const withNight = createEmptyMatch({
      initialSeatNames: ['座位1', '座位2', '  '],
      initialPhaseMode: 'setup-and-night1',
    })
    expect(withNight.players.map((p) => [p.seatIndex, p.name])).toEqual([
      [0, '座位1'],
      [1, '座位2'],
    ])
    expect(withNight.phases.map((p) => [p.kind, p.index, p.label])).toEqual([
      ['setup', 0, '准备阶段'],
      ['night', 1, '第 1 夜'],
    ])

    const directNight = createEmptyMatch({
      initialPhaseMode: 'night1-only',
    })
    expect(directNight.phases.map((p) => [p.kind, p.index])).toEqual([['night', 1]])
  })
})
