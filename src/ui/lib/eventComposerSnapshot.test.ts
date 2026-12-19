import { describe, expect, it } from 'vitest'
import { officialRoleLibrary } from '@/adapters/script'
import { createEmptyMatch } from '@/application/createEmptyMatch'
import type { GameEvent, Match } from '@/domain'
import { inferAbilitySuggestions } from '@/lib/abilitySuggestions'
import { makeSubBranchPickKey } from '@/lib/customRoleQuickActions'
import { derivePlayerTimeline } from '@/lib/playerTimeline'
import { parseShorthandLogInput } from '@/lib/shorthandLogParser'
import { GROUP_SUB_ACTIONS } from './groupRecordActions'
import {
  buildSnapshotFromShorthand,
  captureComposerSnapshot,
  COMPOSER_SNAPSHOT_PAYLOAD_KEY,
  resolveEventEditState,
  stripComposerSnapshotFromPayload,
} from './eventComposerSnapshot'
import {
  INITIAL_COMPOSER_STATE,
  reduceRecordComposer,
  type RecordComposerAction,
  type RecordComposerContext,
  type RecordComposerState,
} from './recordComposerMachine'

function makeMatch(): Match {
  const base = createEmptyMatch({
    title: '快照编辑测试',
    script: officialRoleLibrary.buildTroubleBrewingSnapshot(),
  })
  return {
    ...base,
    players: [
      { id: 'p1', seatIndex: 0, name: '川流', roleId: 'washerwoman' },
      { id: 'p2', seatIndex: 1, name: '2号玩家', roleId: 'poisoner' },
      { id: 'p3', seatIndex: 2, name: '3号玩家', roleId: 'fortuneteller' },
      { id: 'p4', seatIndex: 3, name: '4号玩家', roleId: 'imp' },
    ],
    phases: [
      ...base.phases,
      { id: 'night-1', kind: 'night', index: 1 },
      { id: 'day-1', kind: 'day', index: 1 },
    ],
  }
}

function dispatchAll(
  initial: RecordComposerState,
  actions: readonly RecordComposerAction[],
  ctx: RecordComposerContext,
) {
  let state = initial
  let lastCommit: ReturnType<typeof reduceRecordComposer>['commitEvent']
  for (const act of actions) {
    const res = reduceRecordComposer(state, act, ctx)
    state = res.state
    if (res.commitEvent) lastCommit = res.commitEvent
  }
  return { state, lastCommit }
}

describe('eventComposerSnapshot', () => {
  it('restores direct choose-players commit directly on choose-players (Figure 2 flow)', () => {
    const match = makeMatch()
    const timeline = derivePlayerTimeline(match)
    const ctx: RecordComposerContext = {
      match,
      activePhasePlayers: timeline.latestPlayers,
    }

    const { lastCommit } = dispatchAll(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'night-1', playerId: 'p1' },
        {
          type: 'PICK_CHOOSE_OPTION',
          option: { id: 'choose-players', label: '选择玩家', hint: '' },
        },
        { type: 'TOGGLE_CHOOSE_PLAYER', playerId: 'p2' },
        { type: 'CONFIRM_CHOOSE_PLAYERS', commitDirectly: true },
      ],
      ctx,
    )

    expect(lastCommit).toBeDefined()
    const ev: GameEvent = {
      id: 'ev-fig2',
      typeId: lastCommit!.typeId,
      phaseId: lastCommit!.phaseId,
      at: match.createdAt,
      text: lastCommit!.text,
      actorPlayerIds: lastCommit!.actorPlayerIds,
      targetPlayerIds: lastCommit!.targetPlayerIds,
      payload: lastCommit!.payload ?? {},
    }

    const resolved = resolveEventEditState(ev, match, timeline.latestPlayers)
    expect(resolved?.source).toBe('snapshot')
    expect(resolved?.state.recordPicker).toBe('choose-players')
    expect(resolved?.state.pending.pendingPlayerId).toBe('p1')
    expect(resolved?.state.pending.choosePlayerIds).toEqual(['p2'])
    expect(resolved?.state.session?.editingEventId).toBe('ev-fig2')
    expect(resolved?.state.editDirty).toBe(false)
  })

  it('smart-rewinds ready commits back to the last interactive step (Figure 1 flow)', () => {
    const match = makeMatch()
    const timeline = derivePlayerTimeline(match)
    const ctx: RecordComposerContext = {
      match,
      activePhasePlayers: timeline.latestPlayers,
    }
    const washerwoman = match.script.roles.find((r) => r.id === 'washerwoman')!

    // Flow: pick player -> choose -> choose-player-and-role -> pick p2 -> pick washerwoman -> ready -> COMMIT_RECORD
    const { state: atReady } = dispatchAll(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'day-1', playerId: 'p1' },
        {
          type: 'PICK_CHOOSE_OPTION',
          option: { id: 'choose-player-and-role', label: '选择玩家和角色', hint: '' },
        },
        {
          type: 'PICK_CHOOSE_PLAYER_ROLE_TARGET',
          target: match.players[1]!,
        },
        { type: 'PICK_CHOOSE_ROLE', role: washerwoman },
      ],
      ctx,
    )
    expect(atReady.recordPicker).toBe('ready')
    const snapshot = captureComposerSnapshot(atReady)
    const { lastCommit } = dispatchAll(atReady, [{ type: 'COMMIT_RECORD' }], ctx)

    const ev: GameEvent = {
      id: 'ev-fig1',
      typeId: 'announce',
      phaseId: 'day-1',
      at: match.createdAt,
      text: lastCommit!.text,
      actorPlayerIds: lastCommit!.actorPlayerIds,
      payload: {
        ...(lastCommit!.payload ?? {}),
        ...(snapshot ? { [COMPOSER_SNAPSHOT_PAYLOAD_KEY]: snapshot } : {}),
      },
    }

    const resolved = resolveEventEditState(ev, match, timeline.latestPlayers)
    expect(resolved?.source).toBe('snapshot')
    expect(resolved?.state.recordPicker).toBe('choose-player-role-role')
    expect(resolved?.state.pending.pendingPlayerId).toBe('p1')
    expect(resolved?.state.pending.choosePlayerIds).toEqual(['p2'])
    expect(resolved?.state.text).toBe('')
  })

  it('builds valid wizard snapshots from structured shorthand commits', () => {
    const match = makeMatch()
    const timeline = derivePlayerTimeline(match)

    const parsedPoison = parseShorthandLogInput('2 毒 3', match)
    expect(parsedPoison?.kind).toBe('event')
    if (parsedPoison?.kind !== 'event') throw new Error('expected event')
    const poisonSnap = buildSnapshotFromShorthand(parsedPoison)
    expect(poisonSnap).toBeDefined()

    const evPoison: GameEvent = {
      id: 'ev-short-poison',
      typeId: 'announce',
      phaseId: 'night-1',
      at: match.createdAt,
      text: parsedPoison.text,
      actorPlayerIds: parsedPoison.actorPlayerIds,
      targetPlayerIds: parsedPoison.targetPlayerIds,
      payload: {
        ...(parsedPoison.payload ?? {}),
        [COMPOSER_SNAPSHOT_PAYLOAD_KEY]: poisonSnap,
      },
    }
    const restoredPoison = resolveEventEditState(
      evPoison,
      match,
      timeline.latestPlayers,
    )
    expect(restoredPoison?.source).toBe('snapshot')
    expect(restoredPoison?.state.recordPicker).toBe('choose-players')
    expect(restoredPoison?.state.pending.pendingPlayerId).toBe('p2')
    expect(restoredPoison?.state.pending.choosePlayerIds).toEqual(['p3'])
    expect(restoredPoison?.state.abilityChain.chooseFollowUp?.kind).toBe(
      'target-poisoned',
    )
    expect(restoredPoison?.state.abilityChain.chooseSyncTargetEffect).toBe(true)

    const parsedNom = parseShorthandLogInput('3 提 4 2票 1 2', match, {
      nominateVoterMode: 'stats-only',
    })
    if (parsedNom?.kind !== 'event') throw new Error('expected event')
    const nomSnap = buildSnapshotFromShorthand(parsedNom, 'stats-only')
    const evNom: GameEvent = {
      id: 'ev-short-nom',
      typeId: 'announce',
      phaseId: 'day-1',
      at: match.createdAt,
      text: parsedNom.text,
      payload: { [COMPOSER_SNAPSHOT_PAYLOAD_KEY]: nomSnap },
    }
    const restoredNom = resolveEventEditState(evNom, match, timeline.latestPlayers)
    expect(restoredNom?.state.recordPicker).toBe('nominate-votes')
    expect(restoredNom?.state.pending.nominateVoteCount).toBe('2')
    expect(restoredNom?.state.pending.nominateVoterIds).toEqual(['p1', 'p2'])
    expect(restoredNom?.state.pending.nominateVoterMode).toBe('stats-only')
  })

  it('infers wizard state for legacy events and returns null for colored or custom prose', () => {
    const match = makeMatch()
    const timeline = derivePlayerTimeline(match)

    const legacyChooseRole: GameEvent = {
      id: 'leg-1',
      typeId: 'announce',
      phaseId: 'day-1',
      at: match.createdAt,
      text: '@#p2选择了@#p1和@洗衣妇。',
      payload: {},
    }
    const r1 = resolveEventEditState(legacyChooseRole, match, timeline.latestPlayers)
    expect(r1?.source).toBe('inferred')
    expect(r1?.state.recordPicker).toBe('choose-player-role-role')
    expect(r1?.state.pending.pendingPlayerId).toBe('p2')
    expect(r1?.state.pending.choosePlayerIds).toEqual(['p1'])

    const legacyChoosePlayers: GameEvent = {
      id: 'leg-2',
      typeId: 'announce',
      phaseId: 'night-1',
      at: match.createdAt,
      text: '@#p1选择了@#p2、@#p3。',
      payload: {},
    }
    const r2 = resolveEventEditState(
      legacyChoosePlayers,
      match,
      timeline.latestPlayers,
    )
    expect(r2?.source).toBe('inferred')
    expect(r2?.state.recordPicker).toBe('choose-players')
    expect(r2?.state.pending.choosePlayerIds).toEqual(['p2', 'p3'])

    const legacyNomStats: GameEvent = {
      id: 'leg-3',
      typeId: 'announce',
      phaseId: 'day-1',
      at: match.createdAt,
      text: '@#p1提名了@#p4（3票）。',
      payload: {
        voteRecords: [
          {
            voterIds: ['p1', 'p2', 'p3'],
            nomineeId: 'p4',
            votes: 3,
            hiddenInText: true,
          },
        ],
      },
    }
    const r3 = resolveEventEditState(legacyNomStats, match, timeline.latestPlayers)
    expect(r3?.source).toBe('inferred')
    expect(r3?.state.recordPicker).toBe('nominate-votes')
    expect(r3?.state.pending.nominateVoteCount).toBe('3')
    expect(r3?.state.pending.nominateVoterIds).toEqual(['p1', 'p2', 'p3'])
    expect(r3?.state.pending.nominateVoterMode).toBe('stats-only')

    // Inline color markup falls back cleanly to null (EditEventModal)
    const colored: GameEvent = {
      id: 'leg-color',
      typeId: 'custom',
      phaseId: 'day-1',
      at: match.createdAt,
      text: '@#p1 {#8E3B36|暗中私聊} @#p2。',
      payload: {},
    }
    expect(resolveEventEditState(colored, match, timeline.latestPlayers)).toBeNull()

    // Unrecognized prose falls back to null
    const prose: GameEvent = {
      id: 'leg-prose',
      typeId: 'custom',
      phaseId: 'day-1',
      at: match.createdAt,
      text: '今天大家讨论非常激烈，无人被处决。',
      payload: {},
    }
    expect(resolveEventEditState(prose, match, timeline.latestPlayers)).toBeNull()
  })

  it('safely drops deleted players/roles and strips stale snapshot on plain-text edit', () => {
    const match = makeMatch()
    const matchWithoutP2: Match = {
      ...match,
      players: match.players.filter((p) => p.id !== 'p2'),
    }
    const timeline = derivePlayerTimeline(matchWithoutP2)

    const legacyDeletedTarget: GameEvent = {
      id: 'del-1',
      typeId: 'announce',
      phaseId: 'day-1',
      at: match.createdAt,
      text: '@#p1选择了@#p2和@洗衣妇。',
      payload: {},
    }
    // Deleted target causes inference to reject & cleanly fall back to null -> EditEventModal
    expect(
      resolveEventEditState(legacyDeletedTarget, matchWithoutP2, timeline.latestPlayers),
    ).toBeNull()

    // Snapshot whose target player was later deleted falls back to choose-player-role-target
    const brokenSnapEvent: GameEvent = {
      id: 'del-2',
      typeId: 'announce',
      phaseId: 'day-1',
      at: match.createdAt,
      text: '@#p1选择了@#p2和@洗衣妇。',
      payload: {
        [COMPOSER_SNAPSHOT_PAYLOAD_KEY]: {
          v: 1,
          mode: 'record',
          sessionMeta: { entryPlayerId: 'p1' },
          actorIds: [''],
          actionId: '',
          customActionText: '',
          customActionColor: '#CA8A04',
          targetIds: ['p1'],
          text: '',
          endWithPeriod: true,
          recordPicker: 'choose-player-role-role',
          pending: {
            pendingPlayerId: 'p1',
            pendingChooseOptionId: 'choose-player-and-role',
            choosePlayerIds: ['p2'],
          },
          abilityChain: {},
          draftIcons: [],
          draftStatusPatches: [],
          draftVoteRecords: [],
          recordStepHistory: [],
        },
      },
    }
    const restored = resolveEventEditState(
      brokenSnapEvent,
      matchWithoutP2,
      timeline.latestPlayers,
    )
    expect(restored?.state.recordPicker).toBe('choose-player-role-target')
    expect(restored?.state.pending.choosePlayerIds).toEqual([])

    const stripped = stripComposerSnapshotFromPayload(brokenSnapEvent.payload)
    expect(COMPOSER_SNAPSHOT_PAYLOAD_KEY in stripped).toBe(false)
  })

  it('preserves valid pendingGroupRecipient and clears deleted player recipient on snapshot restore', () => {
    const match = makeMatch()
    const timeline = derivePlayerTimeline(match)
    const ctx: RecordComposerContext = {
      match,
      activePhasePlayers: timeline.latestPlayers,
    }
    const roleInPlay = GROUP_SUB_ACTIONS.storyteller.find(
      (a) => a.id === 'st-role-in-play',
    )!

    const { lastCommit } = dispatchAll(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'night-1', mode: 'record' },
        { type: 'OPEN_GROUP_PICKER', groupId: 'storyteller' },
        { type: 'SET_GROUP_RECIPIENT', recipient: 'p2' },
        { type: 'PICK_GROUP_SUB_ACTION', action: roleInPlay },
        {
          type: 'PICK_GROUP_ROLE',
          role: match.script.roles.find((r) => r.id === 'washerwoman')!,
        },
        { type: 'COMMIT_RECORD' },
      ],
      ctx,
    )

    expect(lastCommit).toBeDefined()
    const ev: GameEvent = {
      id: 'ev-st-rec',
      typeId: lastCommit!.typeId,
      phaseId: lastCommit!.phaseId,
      at: match.createdAt,
      text: lastCommit!.text,
      payload: lastCommit!.payload ?? {},
    }

    const restoredValid = resolveEventEditState(
      ev,
      match,
      timeline.latestPlayers,
    )
    expect(restoredValid?.state.pending.pendingGroupRecipient).toBe('p2')

    const matchWithoutP2: Match = {
      ...match,
      players: match.players.filter((p) => p.id !== 'p2'),
    }
    const timelineNoP2 = derivePlayerTimeline(matchWithoutP2)
    const restoredDeleted = resolveEventEditState(
      ev,
      matchWithoutP2,
      timelineNoP2.latestPlayers,
    )
    expect(restoredDeleted?.state.pending.pendingGroupRecipient).toBeNull()
  })

  it('commits and structuredClones Snake Charmer (舞蛇人) custom-effect followUp in 梦陨春宵 without DataCloneError', () => {
    const snvBase = createEmptyMatch({
      title: '梦陨春宵舞蛇人测试',
      script: officialRoleLibrary.buildEditionSnapshot('snv'),
    })
    const snakeCharmerRole = snvBase.script.roles.find(
      (r) => r.id === 'snakecharmer',
    )!
    const match: Match = {
      ...snvBase,
      players: [
        { id: 'p1', seatIndex: 0, name: '1号玩家', roleId: 'snakecharmer' },
        { id: 'p2', seatIndex: 1, name: '2号玩家', roleId: 'fanggu' },
        { id: 'p3', seatIndex: 2, name: '3号玩家', roleId: 'clockmaker' },
      ],
      phases: [
        ...snvBase.phases,
        { id: 'night-1', kind: 'night', index: 1 },
      ],
    }
    const timeline = derivePlayerTimeline(match)
    const ctx: RecordComposerContext = {
      match,
      activePhasePlayers: timeline.latestPlayers,
    }
    const suggestion = inferAbilitySuggestions(snakeCharmerRole, {
      locale: 'zh-CN',
      phaseKind: 'night',
      phaseIndex: 1,
      scriptRoles: match.script.roles,
    })[0]!
    expect(suggestion.action.kind).toBe('choose-players')

    const { lastCommit } = dispatchAll(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'night-1', playerId: 'p1' },
        {
          type: 'APPLY_ABILITY_SUGGESTION',
          suggestion,
        },
        { type: 'TOGGLE_CHOOSE_PLAYER', playerId: 'p2' },
        { type: 'CONFIRM_CHOOSE_PLAYERS', commitDirectly: true },
      ],
      ctx,
    )

    expect(lastCommit).toBeDefined()
    expect(lastCommit!.text).toContain('@#p1选择了@#p2')
    expect(lastCommit!.text).toContain('@#p1与@#p2交换了角色和阵营，@#p2中毒了')

    // IndexedDB puts require structuredClone compatibility across the entire commit payload.
    const clonedPayload = structuredClone(lastCommit!.payload)
    const ev: GameEvent = {
      id: 'ev-snakecharmer',
      typeId: lastCommit!.typeId,
      phaseId: lastCommit!.phaseId,
      at: match.createdAt,
      text: lastCommit!.text,
      payload: clonedPayload ?? {},
    }
    const restored = resolveEventEditState(ev, match, timeline.latestPlayers)
    expect(restored?.source).toBe('snapshot')
    expect(restored?.state.recordPicker).toBe('choose-players')
    expect(restored?.state.pending.choosePlayerIds).toEqual(['p2'])
    expect(restored?.state.abilityChain.chooseFollowUp?.kind).toBe(
      'custom-effect',
    )
    expect(restored?.state.abilityChain.chooseSyncTargetEffect).toBe(true)
  })

  it('losslessly snapshots and restores multi-step, 2-level branch, {choices}, and colored custom quick actions', () => {
    const match = makeMatch()
    const timeline = derivePlayerTimeline(match)
    const ctx: RecordComposerContext = {
      match,
      activePhasePlayers: timeline.latestPlayers,
    }
    const subKey = makeSubBranchPickKey('s2', 'b1')
    const suggestion = {
      id: 'cqa-pipe-1',
      label: '多步分支测试',
      hint: '含两级分支与多选',
      icon: 'custom' as const,
      isCustom: true,
      action: {
        kind: 'custom-quick-action' as const,
        actionId: 'qa-pipe-1',
        label: '多步分支测试',
        template: '{actor}选择了{target}',
        isStatic: false,
        oncePerGame: false,
        steps: [
          {
            kind: 'template' as const,
            id: 's1',
            template: '{actor}选择了{target}',
          },
          {
            kind: 'branch' as const,
            id: 's2',
            branches: [
              {
                id: 'b1',
                label: '[#DC2626|触发]',
                template: '标记了{choices:词条=[#DC2626|红]|[#16A34A|绿]|蓝}',
                subBranches: [
                  {
                    id: 'sb1',
                    label: '中毒',
                    template: '{target}[#16A34A|中毒]',
                    statusEffect: { target: 'target' as const, kind: 'poisoned' as const },
                  },
                ],
              },
              {
                id: 'b2',
                label: '跳过',
                subBranches: [{ id: 'sb2', label: '无效果' }],
              },
            ],
          },
        ],
      },
    }

    // Exercise branch switching cleanup, step index jumping, and multi-select choice toggling.
    const intermediate = dispatchAll(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'night-1', playerId: 'p1' },
        { type: 'APPLY_ABILITY_SUGGESTION', suggestion },
        { type: 'SET_CUSTOM_QUICK_ACTION_VALUE', key: 'target', value: 'p2' },
        {
          type: 'SELECT_CUSTOM_QUICK_ACTION_BRANCH',
          stepId: 's2',
          branchId: 'b1',
          multiSelect: false,
        },
        {
          type: 'SELECT_CUSTOM_QUICK_ACTION_BRANCH',
          stepId: 's2',
          branchId: 'sb1',
          parentBranchId: 'b1',
          multiSelect: false,
        },
        // Switch parent branch to b2 -> must clear stale b1 sub-branch pick.
        {
          type: 'SELECT_CUSTOM_QUICK_ACTION_BRANCH',
          stepId: 's2',
          branchId: 'b2',
          multiSelect: false,
        },
      ],
      ctx,
    )
    expect(intermediate.state.pending.customQuickActionBranchPicks.s2).toEqual(['b2'])
    expect(intermediate.state.pending.customQuickActionBranchPicks[subKey]).toBeUndefined()

    const committed = dispatchAll(
      intermediate.state,
      [
        {
          type: 'SELECT_CUSTOM_QUICK_ACTION_BRANCH',
          stepId: 's2',
          branchId: 'b1',
          multiSelect: false,
        },
        {
          type: 'SELECT_CUSTOM_QUICK_ACTION_BRANCH',
          stepId: 's2',
          branchId: 'sb1',
          parentBranchId: 'b1',
          multiSelect: false,
        },
        {
          type: 'TOGGLE_CUSTOM_QUICK_ACTION_CHOICE',
          key: 'choices',
          option: '[#16A34A|绿]',
        },
        {
          type: 'TOGGLE_CUSTOM_QUICK_ACTION_CHOICE',
          key: 'choices',
          option: '[#DC2626|红]',
        },
        { type: 'SET_CUSTOM_QUICK_ACTION_STEP_INDEX', stepIndex: 1 },
        { type: 'CONFIRM_CUSTOM_QUICK_ACTION', commitDirectly: true },
      ],
      ctx,
    )

    expect(committed.lastCommit).toBeDefined()
    expect(committed.lastCommit!.text).toContain('@#p1选择了@#p2')
    expect(committed.lastCommit!.text).toContain('标记了[#16A34A|绿]、[#DC2626|红]')
    expect(committed.lastCommit!.text).toContain('@#p2[#16A34A|中毒]')
    expect(committed.lastCommit!.statusApply).toEqual([
      { playerId: 'p2', statusId: 'poisoned', op: 'add' },
    ])

    const clonedPayload = structuredClone(committed.lastCommit!.payload)
    const ev: GameEvent = {
      id: 'ev-pipe-qa',
      typeId: committed.lastCommit!.typeId,
      phaseId: committed.lastCommit!.phaseId,
      at: match.createdAt,
      text: committed.lastCommit!.text,
      payload: clonedPayload ?? {},
    }
    const restored = resolveEventEditState(ev, match, timeline.latestPlayers)
    expect(restored?.source).toBe('snapshot')
    expect(restored?.state.recordPicker).toBe('custom-quick-action')
    expect(restored?.state.pending.customQuickActionStepIndex).toBe(1)
    expect(restored?.state.pending.customQuickActionBranchPicks.s2).toEqual(['b1'])
    expect(restored?.state.pending.customQuickActionBranchPicks[subKey]).toEqual(['sb1'])
    expect(restored?.state.pending.customQuickActionValues).toEqual({
      target: 'p2',
      choices: ['[#16A34A|绿]', '[#DC2626|红]'],
    })
  })

  it('losslessly restores shorthand lose-ability and cognitive-override role-change snapshots', () => {
    const match = makeMatch()
    const parsedLose = parseShorthandLogInput('1 失去 投毒者能力', match)
    expect(parsedLose?.kind).toBe('event')
    if (parsedLose?.kind === 'event' && parsedLose.shorthandMeta) {
      const snap = buildSnapshotFromShorthand(parsedLose)
      expect(snap?.recordPicker).toBe('gain-ability-picker')
      expect(snap?.pending.pendingAbilityMode).toBe('lose')
    }

    const parsedOverride = parseShorthandLogInput('1 变 酒鬼(以为洗衣妇)', match)
    expect(parsedOverride?.kind).toBe('event')
    if (parsedOverride?.kind === 'event' && parsedOverride.shorthandMeta) {
      const snap = buildSnapshotFromShorthand(parsedOverride)
      expect(snap?.recordPicker).toBe('role-change-role')
      expect(snap?.pending.pendingRoleChangeOverrideEnabled).toBe(true)
      expect(snap?.pending.pendingRoleChangeOverrideRoleId).toBe('drunk')
      expect(snap?.pending.pendingRoleChangeRoleId).toBe('washerwoman')
    }
  })
})
