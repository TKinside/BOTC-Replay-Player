import { describe, expect, it } from 'vitest'
import type { GameEvent, Player, RoleDef } from '@/domain'
import {
  buildAstrolabeArcGeometries,
  buildSeatingNarrativeArcs,
  classifyAstrolabeArcTone,
  extractEventAstrolabeFocus,
  formatPhaseDraftingCode,
} from './astrolabeArcs'

const SAMPLE_ROLES: RoleDef[] = [
  { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
  { id: 'empath', name: '共情者', faction: 'townsfolk', source: 'official' },
  { id: 'monk', name: '僧侣', faction: 'townsfolk', source: 'official' },
]

const SAMPLE_PLAYERS: Player[] = Array.from({ length: 8 }, (_, idx) => ({
  id: `p${idx + 1}`,
  seatIndex: idx,
  name: `${idx + 1}号玩家`,
  roleId: idx === 0 ? 'imp' : idx === 4 ? 'empath' : 'monk',
}))

function makeEvent(overrides: Partial<GameEvent>): GameEvent {
  return {
    id: overrides.id ?? 'ev-1',
    typeId: overrides.typeId ?? 'custom',
    phaseId: overrides.phaseId ?? 'phase-n2',
    at: '2026-12-13T00:00:00.000Z',
    payload: {},
    ...overrides,
  }
}

describe('astrolabeArcs', () => {
  it('formats drafting codes for setup, night, and day phases', () => {
    expect(formatPhaseDraftingCode('setup', 1)).toBe('S')
    expect(formatPhaseDraftingCode('night', 1)).toBe('N1')
    expect(formatPhaseDraftingCode('day', 3)).toBe('D3')
  })

  it('classifies events into carmine, crystal, and brass mineral tones', () => {
    expect(
      classifyAstrolabeArcTone(
        makeEvent({ typeId: 'custom', text: '@#p1 击杀了 @#p5' }),
      ),
    ).toBe('carmine')
    expect(
      classifyAstrolabeArcTone(
        makeEvent({ typeId: 'nomination', text: 'p1 nominated p5' }),
      ),
    ).toBe('carmine')
    expect(
      classifyAstrolabeArcTone(
        makeEvent({ typeId: 'info', text: '@#p5 得知了数字 1' }),
      ),
    ).toBe('crystal')
    expect(
      classifyAstrolabeArcTone(
        makeEvent({ typeId: 'custom', text: 'Alice protected Bob' }),
      ),
    ).toBe('crystal')
    expect(
      classifyAstrolabeArcTone(
        makeEvent({ typeId: 'custom', text: '@#p2 与 @#p6 私聊' }),
      ),
    ).toBe('brass')
  })

  it('extracts explicit actor/target arcs, falls back to mentions, and skips >6 summary mentions', () => {
    const explicit = extractEventAstrolabeFocus(
      makeEvent({
        id: 'ev-kill',
        actorPlayerIds: ['p1'],
        targetPlayerIds: ['p5', 'p1'],
        text: '@#p1(小恶魔) 选择了 @#p5(共情者)，@#p5 死亡了。',
      }),
      SAMPLE_PLAYERS,
      SAMPLE_ROLES,
    )
    expect(explicit.arcs).toHaveLength(1)
    expect(explicit.arcs[0]).toMatchObject({
      fromPlayerId: 'p1',
      toPlayerId: 'p5',
      tone: 'carmine',
    })

    const fallback = extractEventAstrolabeFocus(
      makeEvent({
        id: 'ev-chat',
        text: '@#p2 与 @#p4 私聊',
      }),
      SAMPLE_PLAYERS,
      SAMPLE_ROLES,
    )
    expect(fallback.arcs).toHaveLength(1)
    expect(fallback.arcs[0]).toMatchObject({
      fromPlayerId: 'p2',
      toPlayerId: 'p4',
      tone: 'brass',
    })

    const summary = extractEventAstrolabeFocus(
      makeEvent({
        id: 'ev-stats',
        text: '存活：@#p1、@#p2、@#p3、@#p4、@#p5、@#p6、@#p7',
      }),
      SAMPLE_PLAYERS,
      SAMPLE_ROLES,
    )
    expect(summary.arcs).toHaveLength(0)

    const singleSeat = extractEventAstrolabeFocus(
      makeEvent({
        id: 'ev-single',
        actorPlayerIds: ['p3'],
        text: '@#p3 得知了一个数字：1。',
      }),
      SAMPLE_PLAYERS,
      SAMPLE_ROLES,
    )
    expect(singleSeat.arcs).toHaveLength(0)
    expect(singleSeat.involvedPlayerIds).toEqual(['p3'])

    const selfTargetChain = extractEventAstrolabeFocus(
      makeEvent({
        id: 'ev-self-chain',
        typeId: 'announce',
        actorPlayerIds: ['p5'],
        targetPlayerIds: ['p5'],
        text: '@#p5选择了@僧侣，@#p4死亡了。',
      }),
      SAMPLE_PLAYERS,
      SAMPLE_ROLES,
    )
    expect(selfTargetChain.arcs).toHaveLength(1)
    expect(selfTargetChain.arcs[0]).toMatchObject({
      fromPlayerId: 'p5',
      toPlayerId: 'p4',
      tone: 'carmine',
    })
  })

  it('curves opposite-seat arcs around the central crystal ball and staggers duplicates', () => {
    const built = buildSeatingNarrativeArcs({
      phaseEvents: [
        makeEvent({
          id: 'e1',
          actorPlayerIds: ['p1'],
          targetPlayerIds: ['p5'],
          text: '@#p1 击杀了 @#p5',
        }),
        makeEvent({
          id: 'e2',
          actorPlayerIds: ['p5'],
          targetPlayerIds: ['p1'],
          text: '@#p5 保护了 @#p1',
        }),
      ],
      activeEventId: 'e1',
      showPhaseWeb: true,
      players: SAMPLE_PLAYERS,
      roles: SAMPLE_ROLES,
    })
    expect(built).not.toBeNull()
    const geoms = buildAstrolabeArcGeometries(
      built!.arcs,
      SAMPLE_PLAYERS,
      39.5,
      'e1',
    )
    expect(geoms).toHaveLength(2)
    expect(geoms[0].emphasized).toBe(true)
    expect(geoms[1].emphasized).toBe(false)
    expect(geoms[0].pathD).not.toBe(geoms[1].pathD)

    for (const g of geoms) {
      const m = g.pathD.match(/Q\s+([\d.]+)\s+([\d.]+)/)
      expect(m).not.toBeNull()
      const cpx = Number(m![1])
      const cpy = Number(m![2])
      const mx = (g.startX + g.endX) / 2
      const my = (g.startY + g.endY) / 2
      const apexDist = Math.hypot((mx + cpx) / 2 - 400, (my + cpy) / 2 - 400)
      expect(apexDist).toBeGreaterThanOrEqual(165)
      expect(g.arrowD).toContain(`${g.endX} ${g.endY}`)
    }
  })
})
