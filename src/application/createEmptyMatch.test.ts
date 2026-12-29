import { describe, expect, it, vi } from 'vitest'
import { addPlayer } from '@/domain'
import { createEmptyMatch } from './createEmptyMatch'
import { newId } from './ids'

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

  it('falls back cleanly when crypto.randomUUID is unavailable (Hermes)', () => {
    const originalCrypto = globalThis.crypto
    vi.stubGlobal('crypto', { getRandomValues: originalCrypto.getRandomValues.bind(originalCrypto) })
    try {
      const id = newId('match')
      expect(id).toMatch(/^match-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
      const match = createEmptyMatch()
      const updated = addPlayer(match, '测试玩家')
      expect(updated.players[0]?.id).toMatch(/^player-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
    } finally {
      vi.stubGlobal('crypto', originalCrypto)
    }
  })
})
