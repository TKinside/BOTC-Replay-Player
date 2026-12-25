import { describe, expect, it } from 'vitest'
import type { GameEvent, Player, RoleDef } from '@/domain'
import type { ReplayFrame } from '@/lib/replayPlayback'
import {
  computeRadialSafeShift,
  REPLAY_BUBBLE_LONG_TEXT_THRESHOLD,
  resolveBubbleAnchorPlayerId,
  resolveReplayBubbleLayout,
} from './replayBubbleLayout'

const ROLES: RoleDef[] = [
  { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
  { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official' },
  { id: 'poisoner', name: '投毒者', faction: 'minion', source: 'official' },
]

function makePlayers(count: number): Player[] {
  return Array.from({ length: count }, (_, i) => ({
    id: `p${i + 1}`,
    seatIndex: i,
    name: `玩家${i + 1}`,
    roleId: i === 0 ? 'imp' : i % 2 === 0 ? 'washerwoman' : 'poisoner',
  }))
}

function makeEvent(partial: Partial<GameEvent>): GameEvent {
  return {
    id: partial.id ?? 'e1',
    typeId: partial.typeId ?? 'custom',
    phaseId: partial.phaseId ?? 'ph1',
    at: '2026-12-25T08:00:00.000Z',
    payload: {},
    ...partial,
  }
}

function makeFrame(event: GameEvent | null, players: Player[]): ReplayFrame {
  return {
    stepIndex: event ? 1 : 0,
    event,
    phase: { id: 'ph1', kind: 'night', index: 1 },
    phaseCode: 'N1',
    phaseLabel: '第1夜',
    phaseEnLabel: 'Night 1',
    playersBefore: players,
    playersAfter: players,
    statusesBefore: new Map(),
    statusesAfter: new Map(),
    diff: {
      roleChangedIds: [],
      alignmentChangedIds: [],
      diedIds: [],
      revivedIds: [],
      statusChangedIds: [],
      gainedAbilityIds: [],
    },
    isPhaseTransition: false,
    narrativeArcs: null,
  }
}

describe('replayBubbleLayout', () => {
  it('returns none for opening and phase-cut segments and centered ending seal', () => {
    const players = makePlayers(8)
    const open = resolveReplayBubbleLayout({
      frame: makeFrame(null, players),
      segmentKind: 'opening',
      players,
      roles: ROLES,
    })
    expect(open.mode).toBe('none')
    expect(open.kind).toBe('none')

    const cut = resolveReplayBubbleLayout({
      frame: makeFrame(makeEvent({ text: '测试' }), players),
      segmentKind: 'phase-cut',
      players,
      roles: ROLES,
    })
    expect(cut.mode).toBe('none')

    const ending = resolveReplayBubbleLayout({
      frame: makeFrame(makeEvent({ text: '善良阵营获胜' }), players),
      segmentKind: 'ending',
      players,
      roles: ROLES,
    })
    expect(ending.mode).toBe('centered')
    expect(ending.kind).toBe('ending')
    expect(ending.pointerSide).toBeNull()
  })

  it('resolves anchor player id accurately across actor, target, text prefix, and storyteller logs', () => {
    const players = makePlayers(8)

    expect(
      resolveBubbleAnchorPlayerId(
        makeEvent({ actorPlayerIds: ['p2'], targetPlayerIds: ['p3'], text: '行动' }),
        players,
        ROLES,
      ),
    ).toBe('p2')

    expect(
      resolveBubbleAnchorPlayerId(
        makeEvent({ actorPlayerIds: ['p2', 'p3'], text: '多人私聊' }),
        players,
        ROLES,
      ),
    ).toBeNull()

    expect(
      resolveBubbleAnchorPlayerId(
        makeEvent({ targetPlayerIds: ['p4'], text: '@#p4 死亡。' }),
        players,
        ROLES,
      ),
    ).toBe('p4')

    expect(
      resolveBubbleAnchorPlayerId(
        makeEvent({ text: '@#p5 发言：我觉得3号有问题。' }),
        players,
        ROLES,
      ),
    ).toBe('p5')

    expect(
      resolveBubbleAnchorPlayerId(
        makeEvent({ text: '说书人：天亮了，请睁眼。' }),
        players,
        ROLES,
      ),
    ).toBeNull()

    expect(
      resolveBubbleAnchorPlayerId(
        makeEvent({ text: '活死人轮盘结束。' }),
        players,
        ROLES,
      ),
    ).toBeNull()
  })

  it('centers long text (>48 chars) and image attachments while preserving directional pointer for single actor', () => {
    const players = makePlayers(10)
    const longText = `说明${'一'.repeat(REPLAY_BUBBLE_LONG_TEXT_THRESHOLD + 5)}`
    const longLayout = resolveReplayBubbleLayout({
      frame: makeFrame(
        makeEvent({ actorPlayerIds: ['p1'], text: longText }),
        players,
      ),
      segmentKind: 'step',
      players,
      roles: ROLES,
    })
    expect(longLayout.mode).toBe('centered')
    expect(longLayout.anchorPlayerId).toBe('p1')
    expect(longLayout.pointerSide).toBe('top')
    expect(longLayout.offsetXRatio).toBe(0)
    expect(longLayout.offsetYRatio).toBe(0)

    const imageLayout = resolveReplayBubbleLayout({
      frame: makeFrame(
        makeEvent({
          actorPlayerIds: ['p3'],
          text: '附图',
          images: [{ id: 'img1', dataUrl: 'data:image/png;base64,AA==', width: 100, height: 100 }],
        }),
        players,
      ),
      segmentKind: 'step',
      players,
      roles: ROLES,
    })
    expect(imageLayout.mode).toBe('centered')
    expect(imageLayout.anchorPlayerId).toBe('p3')
    expect(imageLayout.pointerSide).toBe('right')
  })

  it('keeps all 4 bubble corners strictly within innerSafeRatio across 5, 8, 12, and 15 players', () => {
    expect(computeRadialSafeShift(1, 0, 0.35, 0.2, 0.3)).toBe(0)

    for (const count of [5, 8, 12, 15]) {
      const players = makePlayers(count)
      const innerSafeR = count <= 12 ? 0.295 : 0.305
      const estHalfH = 0.105

      for (const p of players) {
        const layout = resolveReplayBubbleLayout({
          frame: makeFrame(
            makeEvent({ actorPlayerIds: [p.id], text: '选择了目标。' }),
            players,
          ),
          segmentKind: 'step',
          players,
          roles: ROLES,
        })
        expect(layout.mode).toBe('seat-anchored')
        expect(layout.anchorPlayerId).toBe(p.id)
        expect(layout.pointerOffsetPct).toBeGreaterThanOrEqual(24)
        expect(layout.pointerOffsetPct).toBeLessThanOrEqual(76)

        const halfW = layout.maxWidthRatio / 2
        const corners = [
          [layout.offsetXRatio - halfW, layout.offsetYRatio - estHalfH],
          [layout.offsetXRatio + halfW, layout.offsetYRatio - estHalfH],
          [layout.offsetXRatio - halfW, layout.offsetYRatio + estHalfH],
          [layout.offsetXRatio + halfW, layout.offsetYRatio + estHalfH],
        ]
        for (const [cx, cy] of corners) {
          expect(Math.hypot(cx!, cy!)).toBeLessThanOrEqual(innerSafeR + 1e-3)
        }
      }
    }
  })
})
