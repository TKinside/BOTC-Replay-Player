import { describe, expect, it } from 'vitest'
import {
  PLAYER_STATUS_OVERRIDES_META_KEY,
  setMatchDemonBluffs,
  type Match,
  type RoleDef,
} from '@/domain'
import {
  buildReplayTimeline,
  buildReplayVideoSchedule,
  computeReplayStepDurationMs,
  findSegmentStartMsForStep,
  jumpToPhaseStep,
  maskPlayersForBlindReplay,
  resolveFrameAtTimeMs,
  stepReplayIndex,
} from './replayPlayback'

const TEST_ROLES: RoleDef[] = [
  { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
  { id: 'poisoner', name: '投毒者', faction: 'minion', source: 'official' },
  { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official' },
  { id: 'empath', name: '共情者', faction: 'townsfolk', source: 'official' },
  { id: 'recluse', name: '陌客', faction: 'outsider', source: 'official' },
  { id: 'drunk', name: '酒鬼', faction: 'outsider', source: 'official' },
  { id: 'chef', name: '厨师', faction: 'townsfolk', source: 'official' },
  { id: 'investigator', name: '调查员', faction: 'townsfolk', source: 'official' },
]

function buildFixtureMatch(): Match {
  const base: Match = {
    schemaVersion: 1,
    id: 'm-replay-1',
    createdAt: '2026-12-15T10:00:00.000Z',
    updatedAt: '2026-12-15T10:20:00.000Z',
    title: '暗流涌动测试局',
    script: {
      origin: { kind: 'official-library', editionId: 'tb' },
      id: 'tb',
      name: '暗流涌动',
      author: 'The Pandemonium Institute',
      roles: TEST_ROLES,
    },
    settings: {
      showPrepPhase: true,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players: [
      { id: 'p1', seatIndex: 0, name: '阿明', roleId: 'washerwoman' },
      { id: 'p2', seatIndex: 1, name: '小红', roleId: 'poisoner' },
      {
        id: 'p3',
        seatIndex: 2,
        name: '阿强',
        roleId: 'empath',
        cognitiveOverrideRoleId: 'drunk',
      },
      { id: 'p4', seatIndex: 3, name: '老王', roleId: 'imp' },
      { id: 'p5', seatIndex: 4, name: '小李', roleId: 'recluse' },
    ],
    phases: [
      { id: 'ph-n1', kind: 'night', index: 1 },
      { id: 'ph-d1', kind: 'day', index: 1 },
      { id: 'ph-n2', kind: 'night', index: 2 },
    ],
    events: [
      {
        id: 'e1',
        typeId: 'poison',
        phaseId: 'ph-n1',
        at: '2026-12-15T10:01:00.000Z',
        actorPlayerIds: ['p2'],
        targetPlayerIds: ['p1'],
        payload: {},
        text: '@#p2 选择了 @#p1。@#p1 中毒。',
      },
      {
        id: 'e2',
        typeId: 'info',
        phaseId: 'ph-n1',
        at: '2026-12-15T10:02:00.000Z',
        actorPlayerIds: ['p1'],
        targetPlayerIds: ['p5'],
        payload: {},
        text: '@#p1 得知了 @#p5 是 @chef 。',
      },
      {
        id: 'e3',
        typeId: 'execute',
        phaseId: 'ph-d1',
        at: '2026-12-15T10:05:00.000Z',
        targetPlayerIds: ['p4'],
        payload: {},
        text: '@#p4 死亡。',
      },
      {
        id: 'e4',
        typeId: 'custom',
        phaseId: 'ph-n2',
        at: '2026-12-15T10:08:00.000Z',
        actorPlayerIds: ['p2'],
        payload: {},
        text: '@#p2 现在是 @imp 。善良阵营获胜。',
      },
    ],
    perspective: 'storyteller-omniscient',
    meta: {
      [PLAYER_STATUS_OVERRIDES_META_KEY]: {
        p5: { dead: { active: true } },
      },
    },
  }
  return setMatchDemonBluffs(base, ['chef', 'investigator'])
}

describe('replayPlayback', () => {
  it('builds spoiler-free chronological frames and delays manual overrides until final frame', () => {
    const match = buildFixtureMatch()
    const tl = buildReplayTimeline(match, { locale: 'zh-CN', showPhaseWeb: true })

    expect(tl.totalSteps).toBe(4)
    expect(tl.frames).toHaveLength(5)
    expect(tl.demonBluffRoleIds).toEqual(['chef', 'investigator'])

    // Step 0: opening state is completely clean
    const opening = tl.frames[0]!
    expect(opening.event).toBeNull()
    expect(opening.statusesAfter.get('p1')?.conditions).toEqual([])
    expect(opening.statusesAfter.get('p5')?.dead).toBe(false)

    // Step 1: p2 poisons p1 — narrativeArcs in Night 1 must NOT include step 2 (e2) yet!
    const step1 = tl.frames[1]!
    expect(step1.phaseCode).toBe('N1')
    expect(step1.isPhaseTransition).toBe(true)
    expect(step1.statusesAfter.get('p1')?.conditions).toContain('poisoned')
    expect(step1.statusesAfter.get('p5')?.dead).toBe(false)
    expect(step1.narrativeArcs?.arcs.map((a) => a.eventId)).toEqual(['e1'])

    // Step 2: same phase Night 1 accumulates e1 + e2 arcs when showPhaseWeb is on
    const step2 = tl.frames[2]!
    expect(step2.isPhaseTransition).toBe(false)
    expect(step2.narrativeArcs?.arcs.map((a) => a.eventId)).toEqual(['e1', 'e2'])

    // Step 3: Day 1 execution marks p4 dead immediately; p5 manual override still hidden!
    const step3 = tl.frames[3]!
    expect(step3.phaseCode).toBe('D1')
    expect(step3.isPhaseTransition).toBe(true)
    expect(step3.diff.diedIds).toEqual(['p4'])
    expect(step3.statusesAfter.get('p4')?.dead).toBe(true)
    expect(step3.statusesAfter.get('p5')?.dead).toBe(false)

    // Step 4 (final): p2 changes role on playersAfter (while playersBefore keeps poisoner)
    // and final manual override on p5 appears only here
    const step4 = tl.frames[4]!
    expect(step4.phaseCode).toBe('N2')
    expect(step4.playersBefore.find((p) => p.id === 'p2')?.roleId).toBe('poisoner')
    expect(step4.playersAfter.find((p) => p.id === 'p2')?.roleId).toBe('imp')
    expect(step4.diff.roleChangedIds).toEqual(['p2'])
    expect(step4.statusesAfter.get('p5')?.dead).toBe(true)
  })

  it('masks role, cognitive override, alignment, and gained abilities in blind mode', () => {
    const match = buildFixtureMatch()
    const tl = buildReplayTimeline(match, { locale: 'zh-CN' })
    const masked = maskPlayersForBlindReplay(tl.frames[4]!.playersAfter)

    expect(masked).toHaveLength(5)
    for (const seat of masked) {
      expect(seat.roleId).toBeUndefined()
      expect(seat.cognitiveOverrideRoleId).toBeUndefined()
      expect(seat.alignment).toBeUndefined()
      expect(seat.alignmentColor).toBeUndefined()
      expect(seat.gainedAbilities).toBeUndefined()
    }
    expect(masked.map((p) => p.name)).toEqual(['阿明', '小红', '阿强', '老王', '小李'])
  })

  it('handles step clamping, phase anchor jumping, speed scaling, and video schedule resolution', () => {
    const match = buildFixtureMatch()
    const tl = buildReplayTimeline(match, { locale: 'zh-CN' })

    expect(stepReplayIndex(0, -1, tl.totalSteps)).toBe(0)
    expect(stepReplayIndex(3, 5, tl.totalSteps)).toBe(4)
    expect(jumpToPhaseStep(tl, 'ph-d1')).toBe(3)
    expect(jumpToPhaseStep(tl, 'missing')).toBe(0)

    const d1x = computeReplayStepDurationMs(tl.frames[1]!, 1)
    const d2x = computeReplayStepDurationMs(tl.frames[1]!, 2)
    expect(d2x).toBeLessThan(d1x)

    const schedule = buildReplayVideoSchedule(tl, {
      aspectRatio: '16:9',
      perspective: 'omniscient',
      speed: 1,
      openingHoldMs: 1500,
      endingHoldMs: 2000,
    })

    // Defaults to 60fps and inserts phase-cut segments on N1 (step 1), D1 (step 3), N2 (step 4)
    expect(schedule.fps).toBe(60)
    expect(schedule.segments.map((s) => `${s.kind}:${s.frameIndex}`)).toEqual([
      'opening:0',
      'phase-cut:1',
      'step:1',
      'step:2',
      'phase-cut:3',
      'step:3',
      'phase-cut:4',
      'step:4',
      'ending:4',
    ])
    expect(schedule.totalFrames).toBe(Math.ceil((schedule.totalDurationMs / 1000) * 60))

    const openCursor = resolveFrameAtTimeMs(tl, schedule, 750)
    expect(openCursor.segment.kind).toBe('opening')
    expect(openCursor.frame.stepIndex).toBe(0)
    expect(openCursor.scrollFloatIndex).toBe(0)
    expect(openCursor.localProgress).toBeCloseTo(0.5, 4)

    const phaseCutCursor = resolveFrameAtTimeMs(tl, schedule, 1600)
    expect(phaseCutCursor.segment.kind).toBe('phase-cut')
    expect(phaseCutCursor.frame.stepIndex).toBe(1)
    expect(phaseCutCursor.scrollFloatIndex).toBe(0)

    const step1Start = findSegmentStartMsForStep(schedule, 1)
    expect(step1Start).toBeGreaterThan(1500)
    const step1Mid = resolveFrameAtTimeMs(tl, schedule, step1Start + 190)
    expect(step1Mid.segment.kind).toBe('step')
    expect(step1Mid.scrollFloatIndex).toBeGreaterThan(0.5)
    expect(step1Mid.scrollFloatIndex).toBeLessThan(1)
    const step1Settled = resolveFrameAtTimeMs(tl, schedule, step1Start + 450)
    expect(step1Settled.scrollFloatIndex).toBe(1)

    expect(findSegmentStartMsForStep(schedule, 0)).toBe(0)
    expect(findSegmentStartMsForStep(schedule, 99)).toBe(schedule.totalDurationMs)

    const endCursor = resolveFrameAtTimeMs(tl, schedule, schedule.totalDurationMs - 100)
    expect(endCursor.segment.kind).toBe('ending')
    expect(endCursor.frame.stepIndex).toBe(4)
  })
})
