import { describe, expect, it } from 'vitest'
import { officialRoleLibrary } from '@/adapters/script'
import { createEmptyMatch } from '@/application/createEmptyMatch'
import type { Match } from '@/domain'
import { deriveLivePlayerStatuses } from '@/lib/playerStatusSync'
import { derivePlayerTimeline } from '@/lib/playerTimeline'
import {
  collectLoggedPlayerIdsInPhase,
  computeNightGuidedProgress,
  resolveNightKindForPhase,
} from './nightGuidedFlow'

function makeNightMatch(): Match {
  const base = createEmptyMatch({
    title: '夜序向导测试',
    script: officialRoleLibrary.buildTroubleBrewingSnapshot(),
  })
  const setupPhase = base.phases[0]!
  const night1 = { id: 'ph-n1', kind: 'night' as const, index: 1 }
  const day1 = { id: 'ph-d1', kind: 'day' as const, index: 1 }
  const night2 = { id: 'ph-n2', kind: 'night' as const, index: 2 }

  return {
    ...base,
    phases: [setupPhase, night1, day1, night2],
    players: [
      { id: 'p1', seatIndex: 0, name: '一号', roleId: 'poisoner' },
      { id: 'p2', seatIndex: 1, name: '二号', roleId: 'washerwoman' },
      { id: 'p3', seatIndex: 2, name: '三号', roleId: 'empath' },
      { id: 'p4', seatIndex: 3, name: '四号', roleId: 'imp' },
    ],
    events: [
      {
        id: 'e1',
        typeId: 'custom',
        phaseId: 'ph-n1',
        at: base.createdAt,
        text: '@#p1选择了@#p2，@#p2中毒了。',
        actorPlayerIds: ['p1'],
        targetPlayerIds: ['p2'],
        payload: {},
      },
      {
        id: 'e-death',
        typeId: 'custom',
        phaseId: 'ph-d1',
        at: base.createdAt,
        text: '@#p3被处决了。',
        actorPlayerIds: ['p3'],
        payload: {},
      },
    ],
  }
}

describe('nightGuidedFlow', () => {
  it('resolves first vs other night kind strictly by phase', () => {
    const match = makeNightMatch()
    expect(resolveNightKindForPhase(match.phases[0])).toBeNull()
    expect(resolveNightKindForPhase(match.phases[1])).toBe('first')
    expect(resolveNightKindForPhase(match.phases[2])).toBeNull()
    expect(resolveNightKindForPhase(match.phases[3])).toBe('other')
  })

  it('collects logged actors and points to the next unlogged alive actor', () => {
    const match = makeNightMatch()
    const timeline = derivePlayerTimeline(match)
    const liveStatusSync = deriveLivePlayerStatuses(match, timeline)

    expect(Array.from(collectLoggedPlayerIdsInPhase(match, 'ph-n1'))).toEqual([
      'p1',
    ])

    // Night 1: Poisoner (p1) logged -> next should be Washerwoman (p2)
    const n1 = computeNightGuidedProgress({
      match,
      phase: match.phases[1],
      players: timeline.latestPlayers,
      liveStatusSync,
    })
    expect(n1).not.toBeNull()
    expect(n1?.nightKind).toBe('first')
    expect(n1?.nextActor?.player.id).toBe('p2')
    expect(n1?.actors[0]?.logged).toBe(true)

    // Night 2: Imp + Empath + Poisoner; Empath (p3) died in Day 1, Poisoner (p1) skipped -> Imp (p4) is next!
    const n2 = computeNightGuidedProgress({
      match,
      phase: match.phases[3],
      players: timeline.latestPlayers,
      liveStatusSync,
      skippedPlayerIds: new Set(['p1']),
    })
    expect(n2?.nightKind).toBe('other')
    expect(n2?.actors.find((a) => a.player.id === 'p3')?.dead).toBe(true)
    expect(n2?.actors.find((a) => a.player.id === 'p1')?.skipped).toBe(true)
    expect(n2?.nextActor?.player.id).toBe('p4')
    expect(n2?.allAliveDone).toBe(false)
  })
})
