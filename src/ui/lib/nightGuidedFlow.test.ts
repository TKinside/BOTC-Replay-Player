import { describe, expect, it } from 'vitest'
import { officialRoleLibrary } from '@/adapters/script'
import { createEmptyMatch } from '@/application/createEmptyMatch'
import type { Match } from '@/domain'
import {
  deriveLivePlayerStatuses,
  toggleOnceAbilityOverride,
} from '@/lib/playerStatusSync'
import { derivePlayerTimeline } from '@/lib/playerTimeline'
import {
  collectLoggedPlayerIdsInPhase,
  computeNightGuidedProgress,
  computeTableNightViewState,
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

  it('handles Philosopher Night 1 gaining Snake Charmer: dims Philosopher immediately, inserts Snake Charmer, and skips Philosopher in Night 2', () => {
    const base = createEmptyMatch({
      title: '哲学家舞蛇人测试',
      script: officialRoleLibrary.buildEditionSnapshot('snv'),
    })
    const setup = base.phases[0]!
    const n1 = { id: 'ph-n1', kind: 'night' as const, index: 1 }
    const d1 = { id: 'ph-d1', kind: 'day' as const, index: 1 }
    const n2 = { id: 'ph-n2', kind: 'night' as const, index: 2 }

    const baseMatch: Match = {
      ...base,
      phases: [setup, n1, d1, n2],
      players: [
        { id: 'p1', seatIndex: 0, name: '玩家A', roleId: 'philosopher' },
        { id: 'p2', seatIndex: 1, name: '玩家B', roleId: 'clockmaker' },
        { id: 'p3', seatIndex: 2, name: '玩家C', roleId: 'vigormortis' },
      ],
      events: [
        {
          id: 'e-phil-gain',
          typeId: 'announce',
          phaseId: 'ph-n1',
          at: base.createdAt,
          text: '@#p1选择了@舞蛇人，获得了@舞蛇人的能力。',
          actorPlayerIds: ['p1'],
          payload: { nightSlotKey: 'p1::main' },
        },
      ],
    }

    const t1 = derivePlayerTimeline(baseMatch)
    const s1 = deriveLivePlayerStatuses(baseMatch, t1)
    const n1Progress = computeNightGuidedProgress({
      match: baseMatch,
      phase: n1,
      players: t1.playersAfterPhase.get('ph-n1')!,
      liveStatusSync: s1,
      timeline: t1,
    })

    // Philosopher slot is exhausted & removed from active strip, while badge stays in allSlotsByPlayerId
    const p1AllN1 = n1Progress?.allSlotsByPlayerId.get('p1') ?? []
    expect(
      p1AllN1.map((s) => `${s.abilityKey}:exhausted=${s.exhausted}:logged=${s.logged}`),
    ).toEqual([
      'main:exhausted=true:logged=false',
      'gained:snakecharmer:exhausted=false:logged=false',
    ])
    expect(n1Progress?.actors.map((a) => a.slotKey)).toEqual([
      'p1::gained:snakecharmer',
      'p2::main',
    ])
    expect(n1Progress?.nextActor?.slotKey).toBe('p1::gained:snakecharmer')

    // Now log Snake Charmer in Night 1 and Clockmaker in Night 1 -> check Night 2
    const night2Match: Match = {
      ...baseMatch,
      events: [
        ...baseMatch.events,
        {
          id: 'e-snake-n1',
          typeId: 'announce',
          phaseId: 'ph-n1',
          at: base.createdAt,
          text: '@#p1选择了@#p2。',
          actorPlayerIds: ['p1'],
          targetPlayerIds: ['p2'],
          payload: { nightSlotKey: 'p1::gained:snakecharmer' },
        },
      ],
    }
    const t2 = derivePlayerTimeline(night2Match)
    const s2 = deriveLivePlayerStatuses(night2Match, t2)
    const n2Progress = computeNightGuidedProgress({
      match: night2Match,
      phase: n2,
      players: t2.playersAfterPhase.get('ph-n2')!,
      liveStatusSync: s2,
      timeline: t2,
    })

    expect(n2Progress?.actors.map((a) => a.slotKey)).toEqual([
      'p1::gained:snakecharmer',
      'p3::main',
    ])
    expect(
      n2Progress?.allSlotsByPlayerId
        .get('p1')
        ?.map((s) => `${s.abilityKey}:exhausted=${s.exhausted}`),
    ).toEqual(['main:exhausted=true', 'gained:snakecharmer:exhausted=false'])
    expect(n2Progress?.nextActor?.slotKey).toBe('p1::gained:snakecharmer')
  })

  it('inserts a one-time wake-up slot when Philosopher gains a first-night-only role on Night 2 and exhausts it after use / Night 3', () => {
    const snv = officialRoleLibrary.buildEditionSnapshot('snv')
    const washerwoman = officialRoleLibrary.getRoleSync('washerwoman')!
    const base = createEmptyMatch({
      title: '次夜获首夜角色测试',
      script: {
        ...snv,
        roles: [...snv.roles, washerwoman],
      },
    })
    const setup = base.phases[0]!
    const n1 = { id: 'ph-n1', kind: 'night' as const, index: 1 }
    const d1 = { id: 'ph-d1', kind: 'day' as const, index: 1 }
    const n2 = { id: 'ph-n2', kind: 'night' as const, index: 2 }
    const d2 = { id: 'ph-d2', kind: 'day' as const, index: 2 }
    const n3 = { id: 'ph-n3', kind: 'night' as const, index: 3 }

    const beforeUseMatch: Match = {
      ...base,
      phases: [setup, n1, d1, n2, d2, n3],
      players: [
        { id: 'p1', seatIndex: 0, name: '玩家A', roleId: 'philosopher' },
        { id: 'p2', seatIndex: 1, name: '恶魔', roleId: 'vigormortis' },
      ],
      events: [
        {
          id: 'e-phil-n2',
          typeId: 'announce',
          phaseId: 'ph-n2',
          at: base.createdAt,
          text: '@#p1选择了@洗衣妇，获得了@洗衣妇的能力。',
          actorPlayerIds: ['p1'],
          payload: { nightSlotKey: 'p1::main' },
        },
      ],
    }

    const t1 = derivePlayerTimeline(beforeUseMatch)
    const s1 = deriveLivePlayerStatuses(beforeUseMatch, t1)

    // Rewinding to Night 1 must NOT show Night 2's gained Washerwoman
    const n1Progress = computeNightGuidedProgress({
      match: beforeUseMatch,
      phase: n1,
      players: t1.latestPlayers,
      liveStatusSync: s1,
      timeline: t1,
    })
    expect(n1Progress?.actors.map((a) => a.slotKey)).toEqual(['p1::main'])

    // In Night 2, Philosopher exhausted; Washerwoman is inserted once as nextActor
    const n2Progress = computeNightGuidedProgress({
      match: beforeUseMatch,
      phase: n2,
      players: t1.playersAfterPhase.get('ph-n2')!,
      liveStatusSync: s1,
      timeline: t1,
    })
    expect(n2Progress?.actors.map((a) => a.slotKey)).toEqual([
      'p1::gained:washerwoman',
      'p2::main',
    ])
    expect(n2Progress?.nextActor?.slotKey).toBe('p1::gained:washerwoman')

    // After logging Washerwoman in Night 2, it exhausts and is absent in Night 3
    const afterUseMatch: Match = {
      ...beforeUseMatch,
      events: [
        ...beforeUseMatch.events,
        {
          id: 'e-ww-n2',
          typeId: 'announce',
          phaseId: 'ph-n2',
          at: base.createdAt,
          text: '@#p1得知了@#p2是@洗衣妇。',
          actorPlayerIds: ['p1'],
          payload: { nightSlotKey: 'p1::gained:washerwoman' },
        },
      ],
    }
    const t2 = derivePlayerTimeline(afterUseMatch)
    const s2 = deriveLivePlayerStatuses(afterUseMatch, t2)
    const n3Progress = computeNightGuidedProgress({
      match: afterUseMatch,
      phase: n3,
      players: t2.playersAfterPhase.get('ph-n3')!,
      liveStatusSync: s2,
      timeline: t2,
    })
    expect(n3Progress?.actors.map((a) => a.slotKey)).toEqual(['p2::main'])
    expect(
      n3Progress?.allSlotsByPlayerId
        .get('p1')
        ?.every((s) => s.exhausted),
    ).toBe(true)
  })

  it('tracks multi-ability Imp + Fortune Teller slots independently without external gain consuming Imp, and respects negated use + manual overrides', () => {
    const tb = officialRoleLibrary.buildTroubleBrewingSnapshot()
    const assassin = officialRoleLibrary.getRoleSync('assassin')!
    const base = createEmptyMatch({
      title: '多能力同夜与兜底开关测试',
      script: {
        ...tb,
        roles: [...tb.roles, assassin],
      },
    })
    const setup = base.phases[0]!
    const n1 = { id: 'ph-n1', kind: 'night' as const, index: 1 }
    const d1 = { id: 'ph-d1', kind: 'day' as const, index: 1 }
    const n2 = { id: 'ph-n2', kind: 'night' as const, index: 2 }

    const match: Match = {
      ...base,
      phases: [setup, n1, d1, n2],
      players: [
        { id: 'pB', seatIndex: 0, name: '小恶魔B', roleId: 'imp' },
        { id: 'pC', seatIndex: 1, name: '科学怪人C', roleId: 'soldier' },
        { id: 'pD', seatIndex: 2, name: '刺客D', roleId: 'assassin' },
      ],
      events: [
        // External gain in Setup -> should NOT consume Imp in Night 2
        {
          id: 'e-boffin',
          typeId: 'announce',
          phaseId: setup.id,
          at: base.createdAt,
          text: '@#pB（因@#pC的能力）获得了@占卜师的能力。',
          actorPlayerIds: ['pB'],
          payload: {},
        },
        // Negated use for Assassin in Night 2 -> does NOT exhaust Assassin
        {
          id: 'e-assassin-neg',
          typeId: 'announce',
          phaseId: 'ph-n2',
          at: base.createdAt,
          text: '@#pD今晚未使用能力。',
          actorPlayerIds: ['pD'],
          payload: {},
        },
        // Imp kills in Night 2 -> marks only pB::main logged, NOT pB::gained:fortuneteller
        {
          id: 'e-imp-kill',
          typeId: 'announce',
          phaseId: 'ph-n2',
          at: base.createdAt,
          text: '@#pB选择了@#pC，@#pC死亡了。',
          actorPlayerIds: ['pB'],
          payload: {},
        },
      ],
    }

    const t = derivePlayerTimeline(match)
    const s = deriveLivePlayerStatuses(match, t)
    const view = computeTableNightViewState({
      match,
      phase: n2,
      players: t.playersAfterPhase.get('ph-n2')!,
      liveStatusSync: s,
      timeline: t,
    })

    // Assassin was negated -> logged for tonight but NOT exhausted
    const pDSlot = view.otherSlotsByPlayerId.get('pD')?.[0]
    expect(pDSlot?.exhausted).toBe(false)
    expect(pDSlot?.logged).toBe(true)

    // Imp has 2 slots in Night 2: main is logged, gained:fortuneteller is nextActor!
    const pBSlots = view.otherSlotsByPlayerId.get('pB') ?? []
    expect(
      pBSlots.map((slot) => `${slot.abilityKey}:logged=${slot.logged}`),
    ).toEqual(['main:logged=true', 'gained:fortuneteller:logged=false'])
    expect(view.progress?.nextActor?.slotKey).toBe('pB::gained:fortuneteller')

    // Manual override toggles Assassin to exhausted without polluting customStatuses
    const overrides = toggleOnceAbilityOverride(match, 'pD', 'main', false, false)
    const overriddenMatch: Match = {
      ...match,
      meta: { ...(match.meta ?? {}), playerStatusOverrides: overrides },
    }
    const sOverridden = deriveLivePlayerStatuses(overriddenMatch, t)
    expect(sOverridden.byPlayerId.get('pD')?.customStatuses).toEqual([])
    expect(sOverridden.byPlayerId.get('pD')?.hasManualOverride).toBe(true)

    const n2Overridden = computeNightGuidedProgress({
      match: overriddenMatch,
      phase: n2,
      players: t.playersAfterPhase.get('ph-n2')!,
      liveStatusSync: sOverridden,
      timeline: t,
    })
    expect(n2Overridden?.allSlotsByPlayerId.get('pD')?.[0]?.exhausted).toBe(true)
    expect(n2Overridden?.actors.some((a) => a.player.id === 'pD')).toBe(false)
  })

  it('auto-dims subsequent nights when ALL custom quick actions on a role are oncePerGame and used', () => {
    const base = makeNightMatch()
    const n1 = base.phases[1]!
    const n2 = base.phases[3]!
    const match: Match = {
      ...base,
      players: [
        { id: 'p1', seatIndex: 0, name: '一号', roleId: 'poisoner' },
        { id: 'p2', seatIndex: 1, name: '二号', roleId: 'empath' },
      ],
      events: [
        {
          id: 'ev-p1-n1',
          typeId: 'ability',
          phaseId: 'ph-n1',
          at: base.createdAt,
          text: '@#p1使用了限时致毒。',
          actorPlayerIds: ['p1'],
          payload: { customQuickActionIds: ['qa-once-p'] },
        },
        {
          id: 'ev-p2-n1',
          typeId: 'ability',
          phaseId: 'ph-n1',
          at: base.createdAt,
          text: '@#p2使用了限次共情。',
          actorPlayerIds: ['p2'],
          payload: { customQuickActionIds: ['qa-once-e'] },
        },
      ],
    }

    const customQuickActionsByRoleId = {
      // All configured custom actions on poisoner are oncePerGame -> dim & skip on Night 2
      poisoner: [{ id: 'qa-once-p', label: '限次毒', template: '{actor}毒', oncePerGame: true }],
      // Empath has 1 oncePerGame + 1 reusable -> composite role does NOT auto-dim
      empath: [
        { id: 'qa-once-e', label: '限次查', template: '{actor}查', oncePerGame: true },
        { id: 'qa-reuse-e', label: '常规查', template: '{actor}看', oncePerGame: false },
      ],
    }

    const timeline = derivePlayerTimeline(match)
    const status = deriveLivePlayerStatuses(match, timeline)

    // In Night 1 (phase of use), poisoner completes via once-per-game exhaustion count & marks allAliveDone once empath logs
    const n1Progress = computeNightGuidedProgress({
      match,
      phase: n1,
      players: timeline.playersAfterPhase.get('ph-n1')!,
      liveStatusSync: status,
      timeline,
      customQuickActionsByRoleId,
    })
    expect(n1Progress?.allSlotsByPlayerId.get('p1')?.[0]?.isOncePerGame).toBe(true)
    expect(n1Progress?.allSlotsByPlayerId.get('p1')?.[0]?.exhausted).toBe(true)
    expect(n1Progress?.exhaustedThisPhaseAliveCount).toBe(1)
    expect(n1Progress?.allAliveDone).toBe(true)

    // In Night 2, poisoner is auto-exhausted and skipped, while empath remains active
    const n2Progress = computeNightGuidedProgress({
      match,
      phase: n2,
      players: timeline.playersAfterPhase.get('ph-n2')!,
      liveStatusSync: status,
      timeline,
      customQuickActionsByRoleId,
    })
    expect(n2Progress?.allSlotsByPlayerId.get('p1')?.[0]?.exhausted).toBe(true)
    expect(n2Progress?.actors.some((a) => a.player.id === 'p1')).toBe(false)
    expect(n2Progress?.allSlotsByPlayerId.get('p2')?.[0]?.exhausted).toBe(false)
    expect(n2Progress?.actors.some((a) => a.player.id === 'p2')).toBe(true)

    // Manual override restores p1 back into Night 2 wake order
    const restoredMatch: Match = {
      ...match,
      meta: {
        ...(match.meta ?? {}),
        playerStatusOverrides: toggleOnceAbilityOverride(match, 'p1', 'main', true, true),
      },
    }
    const n2Restored = computeNightGuidedProgress({
      match: restoredMatch,
      phase: n2,
      players: timeline.playersAfterPhase.get('ph-n2')!,
      liveStatusSync: deriveLivePlayerStatuses(restoredMatch, timeline),
      timeline,
      customQuickActionsByRoleId,
    })
    expect(n2Restored?.allSlotsByPlayerId.get('p1')?.[0]?.exhausted).toBe(false)
    expect(n2Restored?.actors.some((a) => a.player.id === 'p1')).toBe(true)
  })

  it('allows manually muting and restoring any non-once-per-game recurring night role immediately across current and subsequent nights', () => {
    const base = makeNightMatch()
    const n1 = base.phases[1]!
    const n2 = base.phases[3]!
    const timeline = derivePlayerTimeline(base)

    // Empath (p3) is NOT once-per-game, yet manual override can remove & restore it in both N1 & N2
    const mutedMatch: Match = {
      ...base,
      events: base.events.filter((e) => e.id !== 'e-death'),
      meta: {
        ...(base.meta ?? {}),
        playerStatusOverrides: toggleOnceAbilityOverride(base, 'p3', 'main', false, false),
      },
    }
    const statusMuted = deriveLivePlayerStatuses(mutedMatch, timeline)

    const n2Muted = computeNightGuidedProgress({
      match: mutedMatch,
      phase: n2,
      players: timeline.latestPlayers,
      liveStatusSync: statusMuted,
      timeline,
    })
    expect(n2Muted?.allSlotsByPlayerId.get('p3')?.[0]?.isOncePerGame).toBe(false)
    expect(n2Muted?.allSlotsByPlayerId.get('p3')?.[0]?.exhausted).toBe(true)
    expect(n2Muted?.allSlotsByPlayerId.get('p3')?.[0]?.hasManualExhaustedOverride).toBe(true)
    expect(n2Muted?.actors.some((a) => a.player.id === 'p3')).toBe(false)

    // Restore Empath back into N1 / N2 active queues
    const restoredMatch: Match = {
      ...mutedMatch,
      meta: {
        ...(mutedMatch.meta ?? {}),
        playerStatusOverrides: toggleOnceAbilityOverride(mutedMatch, 'p3', 'main', true, false),
      },
    }
    const statusRestored = deriveLivePlayerStatuses(restoredMatch, timeline)
    const n1Restored = computeNightGuidedProgress({
      match: restoredMatch,
      phase: n1,
      players: timeline.latestPlayers,
      liveStatusSync: statusRestored,
      timeline,
    })
    const n2Restored = computeNightGuidedProgress({
      match: restoredMatch,
      phase: n2,
      players: timeline.latestPlayers,
      liveStatusSync: statusRestored,
      timeline,
    })
    expect(n1Restored?.allSlotsByPlayerId.get('p3')?.[0]?.exhausted).toBe(false)
    expect(n2Restored?.allSlotsByPlayerId.get('p3')?.[0]?.exhausted).toBe(false)
    expect(n2Restored?.actors.some((a) => a.player.id === 'p3')).toBe(true)
  })

  it('mutes main night slot on own ability loss (restorable via once-used:main) and removes lost gained ability slots', () => {
    const base = makeNightMatch()
    const n1 = base.phases[1]!
    const n2 = base.phases[3]!
    const match: Match = {
      ...base,
      events: [
        {
          id: 'ev-gain',
          typeId: 'ability',
          phaseId: n1.id,
          at: base.createdAt,
          text: '@#p3获得了@投毒者的能力。',
          actorPlayerIds: ['p3'],
          payload: {},
        },
        {
          id: 'ev-lose-gained',
          typeId: 'ability',
          phaseId: n2.id,
          at: base.createdAt,
          text: '@#p3失去了@投毒者的能力。',
          actorPlayerIds: ['p3'],
          payload: {},
        },
        {
          id: 'ev-lose-own',
          typeId: 'ability',
          phaseId: n2.id,
          at: base.createdAt,
          text: '@#p3失去了自身能力。',
          actorPlayerIds: ['p3'],
          payload: {},
        },
      ],
    }
    const timeline = derivePlayerTimeline(match)
    const status = deriveLivePlayerStatuses(match, timeline)
    const n2View = computeTableNightViewState({
      match,
      phase: n2,
      players: timeline.playersAfterPhase.get(n2.id)!,
      liveStatusSync: status,
      timeline,
    })
    const p3Slots = n2View.otherSlotsByPlayerId.get('p3') ?? []
    expect(p3Slots.some((s) => s.abilityKey === 'gained:poisoner')).toBe(false)
    expect(p3Slots.find((s) => s.abilityKey === 'main')?.exhausted).toBe(true)

    // Manual override restores p3's muted main slot
    const restoredMatch: Match = {
      ...match,
      meta: {
        ...(match.meta ?? {}),
        playerStatusOverrides: toggleOnceAbilityOverride(match, 'p3', 'main', true, true),
      },
    }
    const n2Restored = computeTableNightViewState({
      match: restoredMatch,
      phase: n2,
      players: timeline.playersAfterPhase.get(n2.id)!,
      liveStatusSync: deriveLivePlayerStatuses(restoredMatch, timeline),
      timeline,
    })
    expect(
      n2Restored.otherSlotsByPlayerId.get('p3')?.find((s) => s.abilityKey === 'main')?.exhausted,
    ).toBe(false)
  })

  it('keeps fake-dead players waking at night while skipping living-corpse players unless worksWhileDead is true', () => {
    const bmr = officialRoleLibrary.buildEditionSnapshot('bmr')
    const base = createEmptyMatch({
      title: '假死与活尸夜序测试',
      script: bmr,
    })
    const setup = base.phases[0]!
    const n1 = { id: 'ph-n1', kind: 'night' as const, index: 1 }
    const d1 = { id: 'ph-d1', kind: 'day' as const, index: 1 }
    const n2 = { id: 'ph-n2', kind: 'night' as const, index: 2 }

    const match: Match = {
      ...base,
      phases: [setup, n1, d1, n2],
      players: [
        // Zombuul (fake-dead) -> alive in real grimoire -> MUST still wake!
        { id: 'p1', seatIndex: 0, name: '一号', roleId: 'zombuul' },
        // Gambler (living-corpse) -> dead in real grimoire, worksWhileDead=false -> MUST skip!
        { id: 'p2', seatIndex: 1, name: '二号', roleId: 'gambler' },
        // Moonchild (living-corpse) -> dead in real grimoire, worksWhileDead=true -> MUST still wake!
        { id: 'p3', seatIndex: 2, name: '三号', roleId: 'moonchild' },
      ],
      events: [
        {
          id: 'e-p1-fake',
          typeId: 'announce',
          phaseId: d1.id,
          at: base.createdAt,
          text: '@#p1首次假死了（真实存活，城镇广场显死）。',
          payload: {},
        },
        {
          id: 'e-p2-corpse',
          typeId: 'announce',
          phaseId: d1.id,
          at: base.createdAt,
          text: '@#p2进入了活尸状态。',
          payload: {},
        },
        {
          id: 'e-p3-corpse',
          typeId: 'announce',
          phaseId: d1.id,
          at: base.createdAt,
          text: '@#p3进入了活尸状态。',
          payload: {},
        },
      ],
    }

    const timeline = derivePlayerTimeline(match)
    const status = deriveLivePlayerStatuses(match, timeline)
    const n2Progress = computeNightGuidedProgress({
      match,
      phase: n2,
      players: timeline.playersAfterPhase.get(n2.id)!,
      liveStatusSync: status,
      timeline,
    })

    const p1Actor = n2Progress?.actors.find((a) => a.player.id === 'p1')
    const p2Actor = n2Progress?.actors.find((a) => a.player.id === 'p2')
    const p3Actor = n2Progress?.actors.find((a) => a.player.id === 'p3')

    // Fake-dead Zombuul is NOT dead in real grimoire
    expect(p1Actor?.dead).toBe(false)
    // Living-corpse Gambler is dead in real grimoire and skipped
    expect(p2Actor?.dead).toBe(true)
    expect(p2Actor?.worksWhileDead).toBeUndefined()
    // Living-corpse Moonchild is dead in real grimoire yet stays active due to worksWhileDead
    expect(p3Actor?.dead).toBe(true)
    expect(p3Actor?.worksWhileDead).toBe(true)

    // Gambler is skipped, so only Zombuul + Moonchild count toward active night actors
    expect(n2Progress?.totalAliveCount).toBe(2)
    expect(n2Progress?.nextActor?.player.id).not.toBe('p2')
  })
})
