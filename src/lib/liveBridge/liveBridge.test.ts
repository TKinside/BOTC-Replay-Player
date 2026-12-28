import { describe, expect, it } from 'vitest'
import { officialRoleLibrary } from '@/adapters/script'
import type { Match, Phase, Player } from '@/domain'
import { deriveLivePlayerStatuses } from '@/lib/playerStatusSync'
import {
  DEFAULT_BRIDGE_DEBOUNCE_MS,
  aggregateChatTurnsToPendingCards,
  applyRosterSyncPlan,
  buildHudPassiveChatCards,
  buildHudSyncReviewItems,
  buildOccupancyMapFromSnapshot,
  buildSyncReviewItemsFromSeatDiff,
  classifyBridgeChatMessage,
  collectReferencedPlayerIds,
  createBridgeDebouncer,
  detectMissingNightInfoCards,
  detectSnapshotConflict,
  isWraithMirrorMessage,
  resolveInitialSyncMode,
  translateBridgePhaseToggle,
  translateBridgeSeatDiff,
  translateBridgeSnapshot,
  translateBridgeVoteEvent,
  type BridgeSeatOccupancyEntry,
  type GrimoireBridgeExecutionMarkedEvent,
  type GrimoireBridgePhaseToggleEvent,
  type GrimoireBridgeRosterSyncEvent,
  type GrimoireBridgeSeatStateDiffEvent,
  type GrimoireBridgeSnapshotEvent,
  type GrimoireBridgeStChatMessageEvent,
  type GrimoireBridgeVoteRecordedEvent,
} from './index'

function makeTbMatch(overrides?: Partial<Match>): Match {
  const script = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN')
  const players: Player[] = [
    { id: 'p1', seatIndex: 0, name: 'Alice', roleId: 'chef' },
    { id: 'p2', seatIndex: 1, name: 'Bob', roleId: 'empath' },
    { id: 'p3', seatIndex: 2, name: 'Carol', roleId: 'fortuneteller' },
    { id: 'p4', seatIndex: 3, name: 'Dave', roleId: 'poisoner' },
    { id: 'p5', seatIndex: 4, name: 'Eve', roleId: 'imp' },
    { id: 'p6', seatIndex: 5, name: 'Frank', roleId: 'monk' },
    {
      id: 'p7',
      seatIndex: 6,
      name: 'Grace',
      roleId: 'fortuneteller',
      cognitiveOverrideRoleId: 'drunk',
    },
    { id: 'p8', seatIndex: 7, name: 'Heidi', roleId: 'ravenkeeper' },
  ]
  const phases: Phase[] = [
    { id: 'ph-setup', kind: 'setup', index: 0, label: '准备阶段' },
    { id: 'ph-n1', kind: 'night', index: 1, label: '第 1 夜' },
    { id: 'ph-d1', kind: 'day', index: 1, label: '第 1 天' },
    { id: 'ph-n2', kind: 'night', index: 2, label: '第 2 夜' },
  ]
  return {
    schemaVersion: 1,
    id: 'match-tb-1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    title: 'TB Live Bridge Test',
    script,
    settings: {
      showPrepPhase: true,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players,
    phases,
    events: [],
    perspective: 'storyteller-omniscient',
    ...overrides,
  }
}

function makeSnvMatch(): Match {
  const script = officialRoleLibrary.buildEditionSnapshot('snv', 'zh-CN')
  const players: Player[] = [
    { id: 'p1', seatIndex: 0, name: 'SavantPlayer', roleId: 'savant' },
    { id: 'p2', seatIndex: 1, name: 'ClockPlayer', roleId: 'clockmaker' },
    { id: 'p3', seatIndex: 2, name: 'WitchPlayer', roleId: 'witch' },
    { id: 'p4', seatIndex: 3, name: 'FangGuPlayer', roleId: 'fanggu' },
  ]
  const phases: Phase[] = [
    { id: 'ph-n1', kind: 'night', index: 1, label: '第 1 夜' },
    { id: 'ph-d1', kind: 'day', index: 1, label: '第 1 天' },
  ]
  return {
    schemaVersion: 1,
    id: 'match-snv-1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    script,
    settings: {
      showPrepPhase: true,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players,
    phases,
    events: [],
    perspective: 'storyteller-omniscient',
  }
}

describe('liveBridge debouncer', () => {
  it('uses 6000ms default debounce window and deduplicates repeated seqs idempotently', () => {
    expect(DEFAULT_BRIDGE_DEBOUNCE_MS).toBe(6000)
    const debouncer = createBridgeDebouncer()
    expect(debouncer.debounceMs).toBe(6000)

    const diff: GrimoireBridgeSeatStateDiffEvent = {
      kind: 'seat_state_diff',
      seq: 10,
      sessionNonce: 'sess-a',
      occurredAt: '2026-01-01T00:00:01.000Z',
      seatIndex: 2,
      playerName: 'Carol',
      addedReminders: [{ role: 'poisoner', name: '中毒' }],
    }

    const first = debouncer.push(diff, 1000)
    expect(first.accepted).toBe(true)
    expect(first.duplicate).toBe(false)
    expect(debouncer.getPendingCount()).toBe(1)

    const dup = debouncer.push(diff, 1500)
    expect(dup.accepted).toBe(false)
    expect(dup.duplicate).toBe(true)
    expect(debouncer.getPendingCount()).toBe(1)

    // Before 6000ms deadline, nothing flushes
    expect(debouncer.flushDue(6999)).toEqual([])
    expect(debouncer.getPendingCount()).toBe(1)

    // At 7000ms (1000 + 6000), flushes cleanly
    const flushed = debouncer.flushDue(7000)
    expect(flushed).toHaveLength(1)
    expect(flushed[0]?.kind).toBe('seat_state_diff')
    if (flushed[0]?.kind === 'seat_state_diff') {
      expect(flushed[0].addedReminders).toEqual([{ role: 'poisoner', name: '中毒' }])
    }
    expect(debouncer.getPendingCount()).toBe(0)

    // New sessionNonce may reuse seq=10
    const nextSession = debouncer.push(
      { ...diff, sessionNonce: 'sess-b' },
      8000,
    )
    expect(nextSession.accepted).toBe(true)
    expect(nextSession.duplicate).toBe(false)
  })

  it('cancels reminder add+remove flip-flop within 6s window', () => {
    const debouncer = createBridgeDebouncer()

    debouncer.push(
      {
        kind: 'seat_state_diff',
        seq: 1,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:00:00.000Z',
        seatIndex: 1,
        playerName: 'Bob',
        addedReminders: [{ role: 'poisoner', name: '中毒' }],
      },
      1000,
    )
    expect(debouncer.getPendingCount()).toBe(1)

    const undo = debouncer.push(
      {
        kind: 'seat_state_diff',
        seq: 2,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:00:03.000Z',
        seatIndex: 1,
        playerName: 'Bob',
        removedReminders: [{ role: 'poisoner', name: '中毒' }],
      },
      4000,
    )
    expect(undo.accepted).toBe(true)
    expect(undo.cancelled).toBe(true)
    expect(debouncer.getPendingCount()).toBe(0)
    expect(debouncer.flushAll()).toEqual([])
  })

  it('cancels isDead and roleId flip-flops within 6s while preserving surviving diffs', () => {
    const debouncer = createBridgeDebouncer()

    debouncer.push(
      {
        kind: 'seat_state_diff',
        seq: 1,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:00:00.000Z',
        seatIndex: 0,
        playerName: 'Alice',
        prevIsDead: false,
        isDead: true,
        addedReminders: [{ role: 'monk', name: '受保护' }],
      },
      0,
    )
    // Revert isDead back to false within 6s, keeping the protection reminder
    const partial = debouncer.push(
      {
        kind: 'seat_state_diff',
        seq: 2,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:00:02.000Z',
        seatIndex: 0,
        playerName: 'Alice',
        prevIsDead: true,
        isDead: false,
      },
      2000,
    )
    expect(partial.cancelled).toBe(false)
    expect(debouncer.getPendingCount()).toBe(1)

    const flushed = debouncer.flushAll()
    expect(flushed).toHaveLength(1)
    expect(flushed[0]?.kind).toBe('seat_state_diff')
    if (flushed[0]?.kind === 'seat_state_diff') {
      expect(flushed[0].isDead).toBeUndefined()
      expect(flushed[0].addedReminders).toEqual([{ role: 'monk', name: '受保护' }])
    }

    // Full roleId flip-flop cancels completely
    debouncer.push(
      {
        kind: 'seat_state_diff',
        seq: 3,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:00:10.000Z',
        seatIndex: 2,
        playerName: 'Carol',
        prevRoleId: 'fortuneteller',
        roleId: 'empath',
      },
      10000,
    )
    const reverted = debouncer.push(
      {
        kind: 'seat_state_diff',
        seq: 4,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:00:12.000Z',
        seatIndex: 2,
        playerName: 'Carol',
        prevRoleId: 'empath',
        roleId: 'fortuneteller',
      },
      12000,
    )
    expect(reverted.cancelled).toBe(true)
    expect(debouncer.getPendingCount()).toBe(0)
  })

  it('flushes pending diffs immediately before phase_toggle', () => {
    const debouncer = createBridgeDebouncer()
    debouncer.push(
      {
        kind: 'seat_state_diff',
        seq: 1,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:00:00.000Z',
        seatIndex: 4,
        playerName: 'Eve',
        isDead: true,
        prevIsDead: false,
      },
      1000,
    )

    const toggle: GrimoireBridgePhaseToggleEvent = {
      kind: 'phase_toggle',
      seq: 2,
      sessionNonce: 's1',
      occurredAt: '2026-01-01T00:00:02.000Z',
      isNight: false,
    }
    const res = debouncer.push(toggle, 3000)
    expect(res.immediate.map((e) => e.kind)).toEqual([
      'seat_state_diff',
      'phase_toggle',
    ])
    expect(debouncer.getPendingCount()).toBe(0)
  })

  it('supports optional phaseToggleDebounceMs flip-flop cancellation and immediate roster_sync pass-through', () => {
    const debouncer = createBridgeDebouncer({
      debounceMs: 6000,
      phaseToggleDebounceMs: 3000,
    })

    // Seed night parity from snapshot
    debouncer.push(
      {
        kind: 'snapshot',
        seq: 1,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:00:00.000Z',
        grimoireJson: '{}',
        isNight: true,
      },
      1000,
    )

    // roster_sync passes through immediately
    const rosterEv: GrimoireBridgeRosterSyncEvent = {
      kind: 'roster_sync',
      seq: 2,
      sessionNonce: 's1',
      occurredAt: '2026-01-01T00:00:01.000Z',
      reason: 'seat_swap',
      swapIndices: [0, 1],
      seats: [],
    }
    const rosterRes = debouncer.push(rosterEv, 1500)
    expect(rosterRes.immediate).toEqual([rosterEv])

    // Slip to Day then revert to Night within 3s cancels both
    const slipDay = debouncer.push(
      { kind: 'phase_toggle', seq: 3, sessionNonce: 's1', occurredAt: '', isNight: false },
      2000,
    )
    expect(slipDay.immediate).toEqual([])
    expect(debouncer.getPendingCount()).toBe(1)

    const revertNight = debouncer.push(
      { kind: 'phase_toggle', seq: 4, sessionNonce: 's1', occurredAt: '', isNight: true },
      3500,
    )
    expect(revertNight.cancelled).toBe(true)
    expect(debouncer.getPendingCount()).toBe(0)
    expect(debouncer.flushDue(10_000)).toEqual([])

    // Real transition to Day flushes prior seat_state_diff first when due
    debouncer.push(
      {
        kind: 'seat_state_diff',
        seq: 5,
        sessionNonce: 's1',
        occurredAt: '',
        seatIndex: 1,
        playerName: 'Bob',
        isDead: true,
        prevIsDead: false,
      },
      10_000,
    )
    debouncer.push(
      { kind: 'phase_toggle', seq: 6, sessionNonce: 's1', occurredAt: '', isNight: false },
      11_000,
    )
    expect(debouncer.flushDue(13_999)).toEqual([])
    const due = debouncer.flushDue(14_000)
    expect(due.map((e) => e.kind)).toEqual(['seat_state_diff', 'phase_toggle'])
  })
})

describe('liveBridge chatFilter (4 layers & Q&A aggregation)', () => {
  it('detects Wraith mirror messages with or without leading whitespace', () => {
    expect(isWraithMirrorMessage('[亡魂][Alice] 选2和5')).toBe(true)
    expect(isWraithMirrorMessage('   [亡魂][说书人] 是')).toBe(true)
    expect(isWraithMirrorMessage('普通消息 [亡魂][Alice]')).toBe(false)
    expect(isWraithMirrorMessage('选2和5')).toBe(false)
  })

  it('enforces all 4 anti-chatter layers including cognitive override perceived role', () => {
    const match = makeTbMatch()
    const n1 = match.phases[1]!
    const d1 = match.phases[2]!
    const n2 = match.phases[3]!

    const baseChat = (
      overrides: Partial<GrimoireBridgeStChatMessageEvent>,
    ): GrimoireBridgeStChatMessageEvent => ({
      kind: 'st_chat_message',
      seq: 1,
      sessionNonce: 's1',
      occurredAt: '2026-01-01T00:01:00.000Z',
      playerId: 'p3',
      seatIndex: 2,
      playerName: 'Carol',
      direction: 'player_to_st',
      senderName: 'Carol',
      text: '2 5',
      ...overrides,
    })

    // Layer 1: Wraith mirror discarded
    const l1 = classifyBridgeChatMessage(
      baseChat({ text: '[亡魂][Carol] 2 5' }),
      { match, phase: n1 },
    )
    expect(l1).toMatchObject({
      disposition: 'discard',
      layer: 1,
      reason: 'wraith_mirror',
    })

    // Layer 2: Fortune Teller passes on N1, filtered on D1
    expect(
      classifyBridgeChatMessage(baseChat({}), { match, phase: n1 }),
    ).toMatchObject({ disposition: 'accept', matchedPlayerId: 'p3' })

    expect(
      classifyBridgeChatMessage(baseChat({}), { match, phase: d1 }),
    ).toMatchObject({
      disposition: 'filter',
      layer: 2,
      reason: 'role_not_active_in_phase',
    })

    // Layer 2: Chef active on N1, filtered on N2
    expect(
      classifyBridgeChatMessage(
        baseChat({ playerId: 'p1', seatIndex: 0, playerName: 'Alice', direction: 'st_to_player', text: '1' }),
        { match, phase: n1 },
      ),
    ).toMatchObject({ disposition: 'accept' })
    expect(
      classifyBridgeChatMessage(
        baseChat({ playerId: 'p1', seatIndex: 0, playerName: 'Alice', direction: 'st_to_player', text: '1' }),
        { match, phase: n2 },
      ),
    ).toMatchObject({
      disposition: 'filter',
      layer: 2,
      reason: 'role_not_active_in_phase',
    })

    // Layer 2: Cognitive override (Drunk thinking they are Fortune Teller) passes on N2
    expect(
      classifyBridgeChatMessage(
        baseChat({
          playerId: 'p7',
          seatIndex: 6,
          playerName: 'Grace',
          text: '1 4',
        }),
        { match, phase: n2 },
      ),
    ).toMatchObject({
      disposition: 'accept',
      matchedPlayerId: 'p7',
      perceivedRoleId: 'fortuneteller',
      trueRoleId: 'drunk',
    })

    // Layer 2: Dead Empath without dead-ability is filtered on N2
    const matchWithDeadBob = makeTbMatch({
      events: [
        {
          id: 'ev-dead-bob',
          typeId: 'death',
          phaseId: 'ph-n1',
          at: '2026-01-01T00:02:00.000Z',
          targetPlayerIds: ['p2'],
          payload: {},
          statusApply: [{ playerId: 'p2', statusId: 'dead', op: 'add' }],
          text: '@#p2死亡了。',
        },
      ],
    })
    expect(
      classifyBridgeChatMessage(
        baseChat({ playerId: 'p2', seatIndex: 1, playerName: 'Bob', text: '1' }),
        { match: matchWithDeadBob, phase: n2 },
      ),
    ).toMatchObject({
      disposition: 'filter',
      layer: 2,
      reason: 'dead_no_ability',
    })

    // Layer 2 (Day): Savant passes during Day in SnV
    const snvMatch = makeSnvMatch()
    const snvD1 = snvMatch.phases[1]!
    expect(
      classifyBridgeChatMessage(
        baseChat({
          playerId: 'p1',
          seatIndex: 0,
          playerName: 'SavantPlayer',
          direction: 'st_to_player',
          senderName: 'ST',
          text: '1. 场上没有外来者；2. 1号和3号阵营相同',
        }),
        { match: snvMatch, phase: snvD1 },
      ),
    ).toMatchObject({ disposition: 'accept' })

    // Layer 3: Question/rule veto regex
    for (const qText of [
      '请问如果我中毒了算不算触发？',
      '这个机制怎么玩',
      '能不能选自己吗',
      '什么意思?',
    ]) {
      expect(
        classifyBridgeChatMessage(baseChat({ text: qText }), {
          match,
          phase: n1,
        }),
      ).toMatchObject({
        disposition: 'filter',
        layer: 3,
        reason: 'question_or_rule_veto',
      })
    }

    // Layer 4: Settled lock
    expect(
      classifyBridgeChatMessage(baseChat({}), {
        match,
        phase: n1,
        settledPlayerIds: new Set(['p3']),
      }),
    ).toMatchObject({
      disposition: 'filter',
      layer: 4,
      reason: 'already_settled',
    })
  })

  it('aggregates simple Q&A vs complex freeform chat and preserves filtered chatter', () => {
    const match = makeTbMatch({
      events: [
        {
          id: 'ev-poison-carol',
          typeId: 'poison',
          phaseId: 'ph-n1',
          at: '2026-01-01T00:00:30.000Z',
          targetPlayerIds: ['p3'],
          payload: {},
          statusApply: [{ playerId: 'p3', statusId: 'poisoned', op: 'add' }],
          text: '@#p3中毒了。',
        },
      ],
    })
    const n1 = match.phases[1]!

    const messages: GrimoireBridgeStChatMessageEvent[] = [
      {
        kind: 'st_chat_message',
        seq: 1,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:01:00.000Z',
        playerId: 'p3',
        seatIndex: 2,
        playerName: 'Carol',
        direction: 'player_to_st',
        senderName: 'Carol',
        text: '选2号和5号',
      },
      {
        kind: 'st_chat_message',
        seq: 2,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:01:05.000Z',
        playerId: 'p3',
        seatIndex: 2,
        playerName: 'Carol',
        direction: 'st_to_player',
        senderName: 'ST',
        text: '是',
      },
      {
        kind: 'st_chat_message',
        seq: 3,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:01:10.000Z',
        playerId: 'p3',
        seatIndex: 2,
        playerName: 'Carol',
        direction: 'player_to_st',
        senderName: 'Carol',
        text: '[亡魂][Carol] 选2号和5号',
      },
      {
        kind: 'st_chat_message',
        seq: 4,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:01:15.000Z',
        playerId: 'p3',
        seatIndex: 2,
        playerName: 'Carol',
        direction: 'player_to_st',
        senderName: 'Carol',
        text: '请问占卜师查到干扰项算不算恶魔？',
      },
    ]

    // Default autoCommitSimpleQa is false
    const resDefault = aggregateChatTurnsToPendingCards(messages, {
      match,
      phase: n1,
      locale: 'zh-CN',
    })
    expect(resDefault.discardedWraithCount).toBe(1)
    expect(resDefault.filteredChatter).toHaveLength(1)
    expect(resDefault.filteredChatter[0]).toMatchObject({
      reason: 'question_or_rule_veto',
      layer: 3,
      text: '请问占卜师查到干扰项算不算恶魔？',
    })
    expect(resDefault.pendingCards).toHaveLength(1)
    const card = resDefault.pendingCards[0]!
    expect(card.turns).toHaveLength(2)
    expect(card.isSimpleQa).toBe(true)
    expect(card.needsByokPolish).toBe(false)
    expect(card.autoCommitEligible).toBe(false)
    expect(card.suggestedText).toBe('@#p3选择了@#p2、@#p5，得知了：是。')
    expect(card.truthHint?.prefill).toEqual({ kind: 'yes-no', yesNo: 'yes' })
    expect(card.truthHint?.interferenceWarnings.some((w) => w.includes('中毒'))).toBe(true)

    // Opting in enables autoCommitEligible on simple Q&A
    const resOptIn = aggregateChatTurnsToPendingCards(
      messages,
      { match, phase: n1, locale: 'zh-CN' },
      { autoCommitSimpleQa: true },
    )
    expect(resOptIn.pendingCards[0]?.autoCommitEligible).toBe(true)

    // Complex Savant freeform text sets needsByokPolish = true and never auto-commits
    const snvMatch = makeSnvMatch()
    const savantRes = aggregateChatTurnsToPendingCards(
      [
        {
          kind: 'st_chat_message',
          seq: 10,
          sessionNonce: 's1',
          occurredAt: '2026-01-01T00:05:00.000Z',
          playerId: 'p1',
          seatIndex: 0,
          playerName: 'SavantPlayer',
          direction: 'st_to_player',
          senderName: 'ST',
          text: '今日两条信息：第一条场上没有外来者，第二条邪恶玩家相邻而坐。',
        },
      ],
      { match: snvMatch, phase: snvMatch.phases[1]!, locale: 'zh-CN' },
      { autoCommitSimpleQa: true },
    )
    expect(savantRes.pendingCards).toHaveLength(1)
    expect(savantRes.pendingCards[0]?.isSimpleQa).toBe(false)
    expect(savantRes.pendingCards[0]?.needsByokPolish).toBe(true)
    expect(savantRes.pendingCards[0]?.autoCommitEligible).toBe(false)
  })
})

describe('liveBridge translator & missing night info cards', () => {
  it('translates snapshot JSON via parseGrimoireStateJsonText', () => {
    const currentScript = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN')
    const snapshotEvent: GrimoireBridgeSnapshotEvent = {
      kind: 'snapshot',
      seq: 1,
      sessionNonce: 's1',
      occurredAt: '2026-01-01T00:00:00.000Z',
      isNight: true,
      roomLabel: 'TB-Room-1',
      grimoireJson: JSON.stringify({
        edition: { id: 'tb', name: '暗流涌动' },
        bluffs: ['washerwoman', 'librarian', 'investigator'],
        players: [
          { name: 'Alice', role: 'chef' },
          { name: 'Bob', role: 'empath', reminders: [{ role: 'drunk', name: '是酒鬼' }] },
          { name: 'Eve', role: 'imp' },
        ],
      }),
    }

    const res = translateBridgeSnapshot(snapshotEvent, {
      currentScript,
      locale: 'zh-CN',
    })
    expect(res.ok).toBe(true)
    if (res.ok) {
      expect(res.seats).toHaveLength(3)
      expect(res.seats[1]?.player.cognitiveOverrideRoleId).toBe('drunk')
      expect(res.demonBluffRoleIds).toEqual([
        'washerwoman',
        'librarian',
        'investigator',
      ])
      expect(res.initialPhaseShortLabel).toBe('N1')
      expect(res.roomLabel).toBe('TB-Room-1')
    }

    const bad = translateBridgeSnapshot(
      { ...snapshotEvent, grimoireJson: '{not-json' },
      { currentScript, locale: 'zh-CN' },
    )
    expect(bad.ok).toBe(false)
  })

  it('propagates autoAssembledScript and unresolvedRoleCount through translateBridgeSnapshot', () => {
    const currentScript = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN')

    // 1. Missing custom script with empty roles -> auto-assembled from seats/bluffs
    const autoAssembled = translateBridgeSnapshot(
      {
        kind: 'snapshot',
        seq: 2,
        sessionNonce: 's2',
        occurredAt: '2026-01-01T00:01:00.000Z',
        isNight: true,
        grimoireJson: JSON.stringify({
          edition: { id: 'custom', name: '未知自制本' },
          roles: [],
          bluffs: ['noble'],
          players: [
            { name: 'Alice', role: 'clockmaker' },
            {
              name: 'Bob',
              role: {
                id: 'moon_oracle',
                name: '月谕者',
                team: 'townsfolk',
                ability: '每个夜晚得知一条月相信息。',
              },
            },
            { name: 'Carol', role: 'mystery_unknown_role' },
          ],
        }),
      },
      { currentScript, locale: 'zh-CN' },
    )
    expect(autoAssembled.ok).toBe(true)
    if (autoAssembled.ok) {
      expect(autoAssembled.autoAssembledScript).toBe(true)
      expect(autoAssembled.unresolvedRoleCount).toBe(1)
      expect(autoAssembled.scriptChanged).toBe(true)
      expect(autoAssembled.scriptSnapshot.name).toBe('未知自制本')
      expect(autoAssembled.seats.map((s) => s.player.roleId)).toEqual([
        'clockmaker',
        'moonoracle',
        undefined,
      ])
      expect(autoAssembled.demonBluffRoleIds).toEqual(['noble'])
    }

    // 2. Official script with out-of-script seat role auto-merged
    const mergedOutOfScript = translateBridgeSnapshot(
      {
        kind: 'snapshot',
        seq: 3,
        sessionNonce: 's2',
        occurredAt: '2026-01-01T00:02:00.000Z',
        isNight: false,
        grimoireJson: JSON.stringify({
          edition: { id: 'tb' },
          players: [
            { name: 'Alice', role: 'chef' },
            { name: 'Bob', role: 'bonecollector' },
          ],
        }),
      },
      { currentScript, locale: 'zh-CN' },
    )
    expect(mergedOutOfScript.ok).toBe(true)
    if (mergedOutOfScript.ok) {
      expect(mergedOutOfScript.autoAssembledScript).toBe(false)
      expect(mergedOutOfScript.unresolvedRoleCount).toBe(0)
      expect(mergedOutOfScript.seats.map((s) => s.player.roleId)).toEqual([
        'chef',
        'bonecollector',
      ])
      expect(mergedOutOfScript.warnings.some((w) => w.includes('剧本外角色'))).toBe(true)
    }

    // 3. Saved local script takes priority over synthesis
    const savedScript = {
      id: 'saved-bridge-1',
      name: '已收藏剧本',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      snapshot: {
        origin: { kind: 'townsquare-json' as const },
        id: 'saved-bridge-1',
        name: '已收藏剧本',
        roles: [
          { id: 'noble', name: '贵族', faction: 'townsfolk' as const, source: 'official' as const },
          { id: 'fanggu', name: '方古', faction: 'demon' as const, source: 'official' as const },
        ],
      },
    }
    const savedHit = translateBridgeSnapshot(
      {
        kind: 'snapshot',
        seq: 4,
        sessionNonce: 's2',
        occurredAt: '2026-01-01T00:03:00.000Z',
        isNight: true,
        grimoireJson: JSON.stringify({
          edition: { id: 'custom', name: '已收藏剧本' },
          roles: [],
          players: [{ name: 'Alice', role: 'noble' }],
        }),
      },
      { currentScript, savedScripts: [savedScript], locale: 'zh-CN' },
    )
    expect(savedHit.ok).toBe(true)
    if (savedHit.ok) {
      expect(savedHit.autoAssembledScript).toBe(false)
      expect(savedHit.unresolvedRoleCount).toBe(0)
      expect(savedHit.scriptSnapshot.meta?.savedScriptId).toBe('saved-bridge-1')
      expect(savedHit.scriptSnapshot.roles.map((r) => r.id)).toEqual([
        'noble',
        'fanggu',
      ])
    }
  })

  it('computes phase transitions N1 -> D1 -> N2 and idempotent repeats', () => {
    const setupOnly: Phase[] = [{ id: 'ph0', kind: 'setup', index: 0 }]
    const toN1 = translateBridgePhaseToggle(
      { kind: 'phase_toggle', seq: 1, sessionNonce: 's1', occurredAt: '', isNight: true },
      setupOnly,
      'zh-CN',
    )
    expect(toN1).toMatchObject({ changed: true, kind: 'night', index: 1, shortLabel: 'N1' })

    const n1Phases: Phase[] = [...setupOnly, { id: 'ph1', kind: 'night', index: 1 }]
    const sameN1 = translateBridgePhaseToggle(
      { kind: 'phase_toggle', seq: 2, sessionNonce: 's1', occurredAt: '', isNight: true },
      n1Phases,
      'zh-CN',
    )
    expect(sameN1).toMatchObject({ changed: false, shortLabel: 'N1', existingPhaseId: 'ph1' })

    const toD1 = translateBridgePhaseToggle(
      { kind: 'phase_toggle', seq: 3, sessionNonce: 's1', occurredAt: '', isNight: false },
      n1Phases,
      'zh-CN',
    )
    expect(toD1).toMatchObject({ changed: true, kind: 'day', index: 1, shortLabel: 'D1' })

    const d1Phases: Phase[] = [...n1Phases, { id: 'ph2', kind: 'day', index: 1 }]
    const toN2 = translateBridgePhaseToggle(
      { kind: 'phase_toggle', seq: 4, sessionNonce: 's1', occurredAt: '', isNight: true },
      d1Phases,
      'zh-CN',
    )
    expect(toN2).toMatchObject({ changed: true, kind: 'night', index: 2, shortLabel: 'N2' })
  })

  it('translates vote_recorded into bilingual log text with voteRecords metadata', () => {
    const match = makeTbMatch()
    const voteEv: GrimoireBridgeVoteRecordedEvent = {
      kind: 'vote_recorded',
      seq: 20,
      sessionNonce: 's1',
      occurredAt: '2026-01-01T00:10:00.000Z',
      nominator: 'Alice',
      nominee: 'Eve',
      type: '处决',
      mode: '睁眼',
      votes: 4,
      majority: 4,
      votedPlayers: ['Alice', 'Bob', 'Carol', 'Frank'],
    }

    const zh = translateBridgeVoteEvent(voteEv, {
      players: match.players,
      locale: 'zh-CN',
    })
    expect(zh.typeId).toBe('nomination')
    expect(zh.actorPlayerIds).toEqual(['p1'])
    expect(zh.targetPlayerIds).toEqual(['p5'])
    expect(zh.text).toBe(
      '@#p1提名了@#p5（4票/4票，睁眼，投票：@#p1、@#p2、@#p3、@#p6）。',
    )
    expect(zh.payload.voteRecords).toEqual([
      expect.objectContaining({
        voterIds: ['p1', 'p2', 'p3', 'p6'],
        nomineeId: 'p5',
        votes: 4,
        majority: 4,
        passed: true,
      }),
    ])

    const en = translateBridgeVoteEvent(
      { ...voteEv, type: '流放', mode: '闭眼' },
      { players: match.players, locale: 'en' },
    )
    expect(en.text).toContain('@#p1 called for exile on @#p5')
    expect(en.text).toContain('closed-eyes')
  })

  it('translates seat_state_diff & execution_marked with compatible statusApply patches', () => {
    const match = makeTbMatch()
    const diff: GrimoireBridgeSeatStateDiffEvent = {
      kind: 'seat_state_diff',
      seq: 30,
      sessionNonce: 's1',
      occurredAt: '2026-01-01T00:15:00.000Z',
      seatIndex: 1,
      playerName: 'Bob',
      roleId: 'monk',
      prevRoleId: 'empath',
      isDead: true,
      prevIsDead: false,
      addedReminders: [
        { role: 'poisoner', name: '中毒' },
        { role: 'fortuneteller', name: '干扰项' },
      ],
      removedReminders: [{ role: 'monk', name: '受保护' }],
    }

    const inputs = translateBridgeSeatDiff(diff, { match, locale: 'zh-CN' })
    expect(inputs).toHaveLength(5)
    expect(inputs[0]?.text).toContain('@#p2现在是僧侣')
    expect(inputs[1]).toMatchObject({
      typeId: 'death',
      statusApply: [{ playerId: 'p2', statusId: 'dead', op: 'add' }],
    })
    expect(inputs[2]).toMatchObject({
      typeId: 'poison',
      statusApply: [{ playerId: 'p2', statusId: 'poisoned', op: 'add' }],
    })
    expect(inputs[3]).toMatchObject({
      typeId: 'custom',
      statusApply: [{ playerId: 'p2', statusId: 'custom:干扰项', op: 'add' }],
    })
    expect(inputs[4]).toMatchObject({
      typeId: 'custom',
      statusApply: [{ playerId: 'p2', statusId: 'custom:受保护', op: 'remove' }],
    })

    // Verify playerStatusSync interprets our statusApply cleanly
    const updatedMatch: Match = {
      ...match,
      events: inputs.map((inp, idx) => ({
        id: `ev-${idx}`,
        phaseId: 'ph-n1',
        at: inp.occurredAt ?? '2026-01-01T00:15:00.000Z',
        typeId: inp.typeId,
        actorPlayerIds: inp.actorPlayerIds,
        targetPlayerIds: inp.targetPlayerIds,
        payload: inp.payload,
        text: inp.text,
        statusApply: inp.statusApply,
      })),
    }
    const sync = deriveLivePlayerStatuses(updatedMatch)
    const bobStatus = sync.byPlayerId.get('p2')
    expect(bobStatus?.dead).toBe(true)
    expect(bobStatus?.conditions).toContain('poisoned')
    expect(bobStatus?.customStatuses).toContain('干扰项')

    // Execution marked event
    const execEv: GrimoireBridgeExecutionMarkedEvent = {
      kind: 'execution_marked',
      seq: 31,
      sessionNonce: 's1',
      occurredAt: '2026-01-01T00:16:00.000Z',
      seatIndex: 4,
      playerName: 'Eve',
    }
    const execInputs = translateBridgeSeatDiff(execEv, { match, locale: 'zh-CN' })
    expect(execInputs).toHaveLength(1)
    expect(execInputs[0]).toMatchObject({
      typeId: 'execution',
      text: '@#p5被处决了。',
      statusApply: [{ playerId: 'p5', statusId: 'dead', op: 'add' }],
    })
  })

  it('detects missing night info cards with truth hints and excludes covered or day phases', () => {
    const match = makeTbMatch({
      events: [
        {
          id: 'ev-chef-logged',
          typeId: 'ability',
          phaseId: 'ph-n1',
          at: '2026-01-01T00:01:00.000Z',
          actorPlayerIds: ['p1'],
          payload: {},
          text: '@#p1得知了：1对相邻邪恶玩家。',
        },
      ],
    })
    const n1 = match.phases[1]!
    const d1 = match.phases[2]!

    // Day phase returns empty
    expect(detectMissingNightInfoCards({ match, phase: d1 })).toEqual([])

    // Pending card covers Carol (p3)
    const pendingRes = aggregateChatTurnsToPendingCards(
      [
        {
          kind: 'st_chat_message',
          seq: 1,
          sessionNonce: 's1',
          occurredAt: '2026-01-01T00:01:00.000Z',
          playerId: 'p3',
          seatIndex: 2,
          playerName: 'Carol',
          direction: 'player_to_st',
          senderName: 'Carol',
          text: '1 5',
        },
      ],
      { match, phase: n1, locale: 'zh-CN' },
    )

    const missing = detectMissingNightInfoCards({
      match,
      phase: n1,
      pendingCards: pendingRes.pendingCards,
      locale: 'zh-CN',
    })
    const missingIds = missing.map((m) => m.playerId)
    // Alice (chef) already logged -> excluded
    expect(missingIds).not.toContain('p1')
    // Carol (fortuneteller) has pending card -> excluded
    expect(missingIds).not.toContain('p3')
    // Bob (empath) & Grace (Drunk perceived as fortuneteller) should be detected
    expect(missingIds).toContain('p2')
    expect(missingIds).toContain('p7')

    const bobCard = missing.find((m) => m.playerId === 'p2')!
    expect(bobCard.truthHint?.prefill).toMatchObject({ kind: 'number', value: '0' })
    expect(bobCard.suggestedText).toBe('@#p2得知了：0名邪恶玩家。')

    const graceCard = missing.find((m) => m.playerId === 'p7')!
    expect(graceCard.cognitiveOverrideRoleId).toBe('drunk')
    expect(graceCard.truthHint?.interferenceWarnings.some((w) => w.includes('酒鬼'))).toBe(true)
  })
})

describe('liveBridge syncEngine (Sync v2)', () => {
  it('resolves initial sync mode, collects referenced player IDs, and builds occupancy map from snapshot', () => {
    const setupMatch = makeTbMatch({
      phases: [
        { id: 'ph-setup', kind: 'setup', index: 0 },
        { id: 'ph-n1', kind: 'night', index: 1 },
      ],
      events: [
        {
          id: 'ev-setup',
          typeId: 'custom',
          phaseId: 'ph-setup',
          at: '2026-01-01T00:00:00.000Z',
          payload: {},
          text: '开局备注',
        },
      ],
    })
    expect(resolveInitialSyncMode(setupMatch)).toBe('setup_calibration')

    const dayMatch = makeTbMatch() // has Day 1
    expect(resolveInitialSyncMode(dayMatch)).toBe('live_recording')

    const withEvents = makeTbMatch({
      phases: [{ id: 'ph-n1', kind: 'night', index: 1 }],
      events: [
        {
          id: 'ev-1',
          typeId: 'ability',
          phaseId: 'ph-n1',
          at: '2026-01-01T00:01:00.000Z',
          actorPlayerIds: ['p1'],
          targetPlayerIds: ['p2'],
          payload: { voteRecords: [{ voterIds: ['p3'], nomineeId: 'p4' }] },
          statusApply: [{ playerId: 'p5', statusId: 'poisoned', op: 'add' }],
          text: '@#p1指向@#p6。',
        },
      ],
    })
    expect(resolveInitialSyncMode(withEvents)).toBe('live_recording')
    expect([...collectReferencedPlayerIds(withEvents)].sort()).toEqual([
      'p1',
      'p2',
      'p3',
      'p4',
      'p5',
      'p6',
    ])

    const translated = translateBridgeSnapshot(
      {
        kind: 'snapshot',
        seq: 1,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:00:00.000Z',
        isNight: true,
        grimoireJson: JSON.stringify({
          edition: { id: 'tb' },
          players: [
            { id: 'g1', name: 'Alice', role: 'chef' },
            { id: '', name: 'Bob', role: 'empath' },
          ],
        }),
      },
      { currentScript: setupMatch.script, locale: 'zh-CN' },
    )
    expect(translated.ok).toBe(true)
    if (translated.ok) {
      const occ = buildOccupancyMapFromSnapshot(setupMatch, translated)
      expect(occ.p1).toEqual({ grimoirePlayerId: 'g1', isSeated: true })
      expect(occ.p2).toEqual({ grimoirePlayerId: '', isSeated: false })
    }
  })

  it('applies roster_sync plans losslessly across swap, move, occupancy/name, relocation, add, remove, and bluffs', () => {
    const match = makeTbMatch({
      events: [
        {
          id: 'ev-ref-alice',
          typeId: 'ability',
          phaseId: 'ph-n1',
          at: '2026-01-01T00:01:00.000Z',
          actorPlayerIds: ['p1'],
          payload: {},
          text: '@#p1得知了：1。',
        },
      ],
    })
    const initialOcc: Record<string, BridgeSeatOccupancyEntry> = Object.fromEntries(
      match.players.map((p, idx) => [
        p.id,
        { grimoirePlayerId: `g-${idx + 1}`, isSeated: true },
      ]),
    )
    const makeSeats = (players = match.players) =>
      players.map((p, idx) => ({
        seatIndex: idx,
        grimoirePlayerId: `g-${idx + 1}`,
        playerName: p.name,
        roleId: p.roleId ?? '',
        isDead: false,
        isSeated: true,
      }))

    // 1. seat_swap preserves UUIDs
    const swapPlan = applyRosterSyncPlan(
      match,
      {
        kind: 'roster_sync',
        seq: 10,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:02:00.000Z',
        reason: 'seat_swap',
        swapIndices: [0, 1],
        seats: [makeSeats()[1]!, makeSeats()[0]!, ...makeSeats().slice(2)].map(
          (s, i) => ({ ...s, seatIndex: i }),
        ),
      },
      initialOcc,
      'live_recording',
      'zh-CN',
    )
    expect(swapPlan.matchChanged).toBe(true)
    expect(swapPlan.nextMatch.players[0]?.id).toBe('p2')
    expect(swapPlan.nextMatch.players[1]?.id).toBe('p1')

    // 2. seat_move preserves UUIDs
    const movePlan = applyRosterSyncPlan(
      match,
      {
        kind: 'roster_sync',
        seq: 11,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:02:01.000Z',
        reason: 'seat_move',
        moveFrom: 0,
        moveTo: 2,
        seats: [
          makeSeats()[1]!,
          makeSeats()[2]!,
          makeSeats()[0]!,
          ...makeSeats().slice(3),
        ].map((s, i) => ({ ...s, seatIndex: i })),
      },
      initialOcc,
      'live_recording',
      'zh-CN',
    )
    expect(movePlan.nextMatch.players.slice(0, 3).map((p) => p.id)).toEqual([
      'p2',
      'p3',
      'p1',
    ])

    // 3. occupancy_or_name: referenced Alice keeps name when vacated in live_recording; unreferenced Bob reverts to 玩家2
    const occSeats = makeSeats()
    occSeats[0] = { ...occSeats[0]!, grimoirePlayerId: '', playerName: '', isSeated: false }
    occSeats[1] = { ...occSeats[1]!, grimoirePlayerId: '', playerName: '', isSeated: false }
    const occPlan = applyRosterSyncPlan(
      match,
      {
        kind: 'roster_sync',
        seq: 12,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:02:02.000Z',
        reason: 'occupancy_or_name',
        seats: occSeats,
        relocatedPlayer: {
          grimoirePlayerId: 'g-1',
          playerName: 'Alice',
          fromSeatIndex: 0,
          toSeatIndex: 3,
        },
      },
      initialOcc,
      'live_recording',
      'zh-CN',
    )
    expect(occPlan.nextMatch.players[0]?.name).toBe('Alice')
    expect(occPlan.nextOccupancyMap.p1?.isSeated).toBe(false)
    expect(occPlan.nextMatch.players[1]?.name).toBe('玩家2')
    expect(occPlan.reviewItems).toHaveLength(1)
    expect(occPlan.reviewItems[0]).toMatchObject({
      kind: 'seat_relocated',
      fromPlayerId: 'p1',
      toPlayerId: 'p4',
      fromSeatIndex: 0,
      toSeatIndex: 3,
    })
    expect(occPlan.reviewItems[0]?.actions.map((a) => a.id)).toEqual([
      'migrate_role_to_new_seat',
      'dismiss',
    ])

    // 4. seat_removed: silent in setup_calibration, review card in live_recording
    const fewerSeats = makeSeats().slice(0, 7)
    const removeSetup = applyRosterSyncPlan(
      match,
      {
        kind: 'roster_sync',
        seq: 13,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:02:03.000Z',
        reason: 'seat_removed',
        seats: fewerSeats,
      },
      initialOcc,
      'setup_calibration',
      'zh-CN',
    )
    expect(removeSetup.nextMatch.players).toHaveLength(7)
    expect(removeSetup.reviewItems).toHaveLength(0)

    const removeLive = applyRosterSyncPlan(
      match,
      {
        kind: 'roster_sync',
        seq: 14,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:02:04.000Z',
        reason: 'seat_removed',
        seats: fewerSeats,
      },
      initialOcc,
      'live_recording',
      'zh-CN',
    )
    expect(removeLive.nextMatch.players).toHaveLength(8)
    expect(removeLive.reviewItems).toHaveLength(1)
    expect(removeLive.reviewItems[0]?.kind).toBe('seat_removed')
    expect(removeLive.reviewItems[0]?.actions.map((a) => a.id)).toEqual([
      'remove_seat',
      'dismiss',
    ])

    // 5. seat_added keeps existing UUIDs and appends new seat
    const addedSeats = [
      ...makeSeats(),
      {
        seatIndex: 8,
        grimoirePlayerId: 'g-9',
        playerName: 'Ivan',
        roleId: 'butler',
        isDead: false,
        isSeated: true,
      },
    ]
    const addPlan = applyRosterSyncPlan(
      match,
      {
        kind: 'roster_sync',
        seq: 15,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:02:05.000Z',
        reason: 'seat_added',
        seats: addedSeats,
      },
      initialOcc,
      'live_recording',
      'zh-CN',
    )
    expect(addPlan.nextMatch.players).toHaveLength(9)
    expect(addPlan.nextMatch.players[0]?.id).toBe('p1')
    expect(addPlan.nextMatch.players[8]?.name).toBe('Ivan')

    // 6. bluffs_changed updates demon bluffs
    const bluffPlan = applyRosterSyncPlan(
      match,
      {
        kind: 'roster_sync',
        seq: 16,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:02:06.000Z',
        reason: 'bluffs_changed',
        seats: makeSeats(),
        bluffs: ['washerwoman', 'librarian', 'slayer'],
      },
      initialOcc,
      'setup_calibration',
      'zh-CN',
    )
    expect(bluffPlan.matchChanged).toBe(true)
    expect(bluffPlan.nextMatch.meta?.demonBluffRoleIds).toEqual([
      'washerwoman',
      'librarian',
      'slayer',
    ])
  })

  it('builds sync review items with guided dedupe, execution dedupeKey, snapshot conflict, and HUD projections', () => {
    const match = makeTbMatch()
    const nowMs = 50_000

    // Role change gets 3 actions: commit_log, patch_base_setup, dismiss
    const roleReview = buildSyncReviewItemsFromSeatDiff(
      {
        kind: 'seat_state_diff',
        seq: 20,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:03:00.000Z',
        seatIndex: 1,
        playerName: 'Bob',
        prevRoleId: 'empath',
        roleId: 'monk',
      },
      match,
      'ph-n1',
      [],
      nowMs,
      'zh-CN',
    )
    expect(roleReview.items).toHaveLength(1)
    expect(roleReview.items[0]?.kind).toBe('role_change')
    expect(roleReview.items[0]?.actions.map((a) => a.id)).toEqual([
      'commit_log',
      'patch_base_setup',
      'dismiss',
    ])
    expect(roleReview.items[0]?.detail).not.toContain('@#')

    // Poison reminder suppressed when matching Guided Console commit within 20s
    const suppressed = buildSyncReviewItemsFromSeatDiff(
      {
        kind: 'seat_state_diff',
        seq: 21,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:03:05.000Z',
        seatIndex: 1,
        playerName: 'Bob',
        addedReminders: [{ role: 'poisoner', name: '中毒' }],
      },
      match,
      'ph-n1',
      [
        {
          committedAtMs: nowMs - 5000,
          patches: [{ playerId: 'p2', statusId: 'poisoned', op: 'add' }],
        },
      ],
      nowMs,
      'zh-CN',
    )
    expect(suppressed.items).toHaveLength(0)

    // Execution mark uses phase dedupeKey, and seatIndex < 0 clears it
    const execMark = buildSyncReviewItemsFromSeatDiff(
      {
        kind: 'execution_marked',
        seq: 22,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:04:00.000Z',
        seatIndex: 4,
        playerName: 'Eve',
      },
      match,
      'ph-d1',
      [],
      nowMs,
      'zh-CN',
    )
    expect(execMark.items[0]?.dedupeKey).toBe('ph-d1:execution_mark')
    expect(execMark.items[0]?.kind).toBe('execution_mark')

    const execClear = buildSyncReviewItemsFromSeatDiff(
      {
        kind: 'execution_marked',
        seq: 23,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:04:05.000Z',
        seatIndex: -1,
      },
      match,
      'ph-d1',
      [],
      nowMs,
      'zh-CN',
    )
    expect(execClear.items).toEqual([])
    expect(execClear.clearDedupKeys).toEqual(['ph-d1:execution_mark'])

    // Day death on a seat that already has an execution_mark card merges into 1 execution_mark card
    const mergedDayExec = buildSyncReviewItemsFromSeatDiff(
      {
        kind: 'seat_state_diff',
        seq: 24,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:04:10.000Z',
        seatIndex: 4,
        playerName: 'Eve',
        prevIsDead: false,
        isDead: true,
      },
      match,
      'ph-d1',
      [],
      nowMs,
      'zh-CN',
      execMark.items,
    )
    expect(mergedDayExec.items).toHaveLength(1)
    expect(mergedDayExec.items[0]).toMatchObject({
      kind: 'execution_mark',
      dedupeKey: 'ph-d1:execution_mark',
      seatIndex: 4,
      playerId: 'p5',
      title: '处决死亡确认：5号 Eve',
    })
    expect(mergedDayExec.items[0]?.eventInput).toMatchObject({
      typeId: 'execution',
      text: '@#p5被处决了。',
      statusApply: [{ playerId: 'p5', statusId: 'dead', op: 'add' }],
    })
    expect(mergedDayExec.items[0]?.actions.map((a) => a.id)).toEqual([
      'commit_log',
      'dismiss',
    ])

    // Night death or unmarked Day death remains normal life_change
    const nightDeath = buildSyncReviewItemsFromSeatDiff(
      {
        kind: 'seat_state_diff',
        seq: 25,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:05:00.000Z',
        seatIndex: 4,
        playerName: 'Eve',
        prevIsDead: false,
        isDead: true,
      },
      match,
      'ph-n2',
      [],
      nowMs,
      'zh-CN',
      execMark.items,
    )
    expect(nightDeath.items).toHaveLength(1)
    expect(nightDeath.items[0]?.kind).toBe('life_change')

    const unmarkedDayDeath = buildSyncReviewItemsFromSeatDiff(
      {
        kind: 'seat_state_diff',
        seq: 26,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:04:12.000Z',
        seatIndex: 1,
        playerName: 'Bob',
        prevIsDead: false,
        isDead: true,
      },
      match,
      'ph-d1',
      [],
      nowMs,
      'zh-CN',
      execMark.items,
    )
    expect(unmarkedDayDeath.items).toHaveLength(1)
    expect(unmarkedDayDeath.items[0]?.kind).toBe('life_change')

    // Cognitive override recognition: "是酒鬼" / role='drunk' -> cognitive_override; generic "醉酒" -> reminder_change
    const cogDrunk = buildSyncReviewItemsFromSeatDiff(
      {
        kind: 'seat_state_diff',
        seq: 27,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:05:10.000Z',
        seatIndex: 1,
        playerName: 'Bob',
        addedReminders: [{ role: 'drunk', name: '是酒鬼' }],
      },
      match,
      'ph-n1',
      [],
      nowMs,
      'zh-CN',
    )
    expect(cogDrunk.items).toHaveLength(1)
    expect(cogDrunk.items[0]).toMatchObject({
      kind: 'cognitive_override',
      cognitiveOverrideRoleId: 'drunk',
      playerId: 'p2',
      seatIndex: 1,
      dedupeKey: 'ph-n1:cog:p2',
      title: '认知覆盖识别：2号 Bob → 酒鬼',
    })
    expect(cogDrunk.items[0]?.actions.map((a) => a.id)).toEqual([
      'set_cognitive_override',
      'commit_log',
      'dismiss',
    ])
    expect(cogDrunk.items[0]?.eventInput).toBeDefined()

    const cogLunaticByName = buildSyncReviewItemsFromSeatDiff(
      {
        kind: 'seat_state_diff',
        seq: 28,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:05:12.000Z',
        seatIndex: 2,
        playerName: 'Carol',
        addedReminders: [{ role: 'custom', name: '是疯子' }],
      },
      match,
      'ph-n1',
      [],
      nowMs,
      'zh-CN',
    )
    expect(cogLunaticByName.items).toHaveLength(1)
    expect(cogLunaticByName.items[0]).toMatchObject({
      kind: 'cognitive_override',
      cognitiveOverrideRoleId: 'lunatic',
    })

    const genericDrunkReminder = buildSyncReviewItemsFromSeatDiff(
      {
        kind: 'seat_state_diff',
        seq: 29,
        sessionNonce: 's1',
        occurredAt: '2026-01-01T00:05:14.000Z',
        seatIndex: 1,
        playerName: 'Bob',
        addedReminders: [{ role: 'sailor', name: '醉酒' }],
      },
      match,
      'ph-n1',
      [],
      nowMs,
      'zh-CN',
    )
    expect(genericDrunkReminder.items).toHaveLength(1)
    expect(genericDrunkReminder.items[0]?.kind).toBe('reminder_change')
    expect(genericDrunkReminder.items[0]?.cognitiveOverrideRoleId).toBeUndefined()

    // Snapshot conflict detection
    const matchWithLog = makeTbMatch({
      events: [
        {
          id: 'ev-1',
          typeId: 'ability',
          phaseId: 'ph-n1',
          at: '2026-01-01T00:01:00.000Z',
          payload: {},
          text: '@#p1得知了：0。',
        },
      ],
    })
    const snvSnap = translateBridgeSnapshot(
      {
        kind: 'snapshot',
        seq: 30,
        sessionNonce: 's2',
        occurredAt: '2026-01-01T00:10:00.000Z',
        isNight: true,
        grimoireJson: JSON.stringify({
          edition: { id: 'snv' },
          players: [{ name: 'A', role: 'savant' }],
        }),
      },
      { currentScript: matchWithLog.script, locale: 'zh-CN' },
    )
    expect(snvSnap.ok).toBe(true)
    if (snvSnap.ok) {
      // No events -> no conflict
      expect(detectSnapshotConflict(match, snvSnap).hasConflict).toBe(false)
      // >=1 non-setup event + script changed -> conflict
      expect(detectSnapshotConflict(matchWithLog, snvSnap)).toMatchObject({
        hasConflict: true,
        reason: 'script_changed',
        scriptChanged: true,
      })
    }

    const divergedSameScript = translateBridgeSnapshot(
      {
        kind: 'snapshot',
        seq: 31,
        sessionNonce: 's2',
        occurredAt: '2026-01-01T00:10:05.000Z',
        isNight: true,
        grimoireJson: JSON.stringify({
          edition: { id: 'tb' },
          players: [
            { name: 'Alice', role: 'washerwoman' },
            { name: 'Bob', role: 'librarian' },
            { name: 'Carol', role: 'investigator' },
            { name: 'Dave', role: 'spy' },
            { name: 'Eve', role: 'scarletwoman' },
            { name: 'Frank', role: 'monk' },
            { name: 'Grace', role: 'fortuneteller' },
            { name: 'Heidi', role: 'ravenkeeper' },
          ],
        }),
      },
      { currentScript: matchWithLog.script, locale: 'zh-CN' },
    )
    expect(divergedSameScript.ok).toBe(true)
    if (divergedSameScript.ok) {
      expect(
        detectSnapshotConflict(matchWithLog, divergedSameScript),
      ).toMatchObject({
        hasConflict: true,
        reason: 'roster_roles_diverged',
        scriptChanged: false,
      })
    }

    // HUD projections
    const hudReviews = buildHudSyncReviewItems(roleReview.items)
    expect(hudReviews).toHaveLength(1)
    expect(hudReviews[0]?.actions).toHaveLength(3)

    const chatRes = aggregateChatTurnsToPendingCards(
      [
        {
          kind: 'st_chat_message',
          seq: 40,
          sessionNonce: 's1',
          occurredAt: '2026-01-01T00:11:00.000Z',
          playerId: 'p2',
          seatIndex: 1,
          playerName: 'Bob',
          direction: 'st_to_player',
          senderName: 'ST',
          text: '1',
        },
      ],
      { match, phase: match.phases[1]!, locale: 'zh-CN' },
    )
    const hudChats = buildHudPassiveChatCards(chatRes.pendingCards, 'zh-CN')
    expect(hudChats).toHaveLength(1)
    expect(hudChats[0]?.seatNumber).toBe(2)
    expect(hudChats[0]?.suggestedText).not.toContain('@#')
  })
})
