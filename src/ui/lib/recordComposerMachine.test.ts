import { describe, expect, it } from 'vitest'
import type { GameEvent, Match } from '@/domain'
import {
  COMPOSER_SNAPSHOT_PAYLOAD_KEY,
  resolveEventEditState,
} from './eventComposerSnapshot'
import {
  CUSTOM_ACTION_DEFAULT_COLOR,
  CUSTOM_ACTION_OPTION_ID,
} from '@/lib/customTextCompose'
import { deriveLivePlayerStatuses } from '@/lib/playerStatusSync'
import { derivePlayerTimeline } from '@/lib/playerTimeline'
import {
  inferAbilitySuggestionReport,
  type AbilitySuggestion,
} from '@/lib/abilitySuggestions'
import { WIKI_ROLE_INDEX } from '@/lib/wikiRoleIndex'
import {
  GLOBAL_RECORD_ACTIONS,
  GROUP_SUB_ACTIONS,
  groupEntitySelectValue,
} from './groupRecordActions'
import {
  LEARN_OPTIONS,
  NOMINATE_EXECUTE_OPTIONS,
  PLAYER_RECORD_ACTIONS,
  ROLE_CHANGE_OPTIONS,
  STATUS_ANOMALY_OPTIONS,
} from './playerRecordActions'
import {
  computeLiveStepPreview,
  INITIAL_COMPOSER_STATE,
  reduceRecordComposer,
  type RecordComposerAction,
  type RecordComposerContext,
  type RecordComposerState,
} from './recordComposerMachine'

function createTestMatch(): Match {
  return {
    schemaVersion: 1,
    id: 'm1',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    script: {
      origin: { kind: 'official-library', editionId: 'tb' },
      id: 'tb',
      name: '暗流涌动',
      roles: [
        {
          id: 'washerwoman',
          name: '洗衣妇',
          faction: 'townsfolk',
          source: 'official',
        },
        {
          id: 'fortuneteller',
          name: '占卜师',
          faction: 'townsfolk',
          source: 'official',
        },
        {
          id: 'drunk',
          name: '酒鬼',
          faction: 'outsider',
          source: 'official',
          ability: '你以为你是一个镇民角色，但其实你不是。',
        },
        {
          id: 'poisoner',
          name: '投毒者',
          faction: 'minion',
          source: 'official',
        },
        {
          id: 'imp',
          name: '小恶魔',
          faction: 'demon',
          source: 'official',
        },
      ],
    },
    settings: {
      showPrepPhase: false,
      showSeatNumbers: true,
      allowAliases: false,
    },
    players: [
      { id: 'p1', seatIndex: 0, name: '阿徒', roleId: 'washerwoman' },
      { id: 'p2', seatIndex: 1, name: '小果', roleId: 'fortuneteller' },
      { id: 'p3', seatIndex: 2, name: '夜枭', roleId: 'poisoner' },
      { id: 'p4', seatIndex: 3, name: '木木', roleId: 'imp' },
    ],
    phases: [
      { id: 'setup', kind: 'setup', index: 0, label: '准备阶段' },
      { id: 'n1', kind: 'night', index: 1, label: '第 1 夜' },
      { id: 'd1', kind: 'day', index: 1, label: '第 1 天' },
    ],
    events: [],
    perspective: 'storyteller-omniscient',
  }
}

function makeCtx(match = createTestMatch()): RecordComposerContext {
  const timeline = derivePlayerTimeline(match)
  return { match, activePhasePlayers: timeline.latestPlayers }
}

function runSteps(
  initial: RecordComposerState,
  actions: readonly RecordComposerAction[],
  ctx: RecordComposerContext,
) {
  let state = initial
  let lastCommit: ReturnType<typeof reduceRecordComposer>['commitEvent']
  let lastUpdate: ReturnType<typeof reduceRecordComposer>['updateEvent']
  for (const action of actions) {
    const res = reduceRecordComposer(state, action, ctx)
    state = res.state
    if (res.commitEvent) lastCommit = res.commitEvent
    if (res.updateEvent) lastUpdate = res.updateEvent
  }
  return { state, commitEvent: lastCommit, updateEvent: lastUpdate }
}

describe('recordComposerMachine', () => {
  it('opens/closes, anchors single-player seat clicks, and handles go-home/seat-switch', () => {
    const ctx = makeCtx()
    let { state } = runSteps(
      INITIAL_COMPOSER_STATE,
      [{ type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'n1' }],
      ctx,
    )
    expect(state.session).toEqual({
      phaseId: 'n1',
      mode: 'record',
      entryPlayerId: 'p1',
    })
    expect(state.recordPicker).toBe('player')
    expect(state.pending.pendingPlayerId).toBe('p1')

    // Fresh draft switches entryPlayerId when clicking another seat
    state = reduceRecordComposer(
      state,
      { type: 'SELECT_SEAT', playerId: 'p2' },
      ctx,
    ).state
    expect(state.session?.entryPlayerId).toBe('p2')
    expect(state.pending.pendingPlayerId).toBe('p2')

    // After appending a step, clicking another seat keeps entryPlayerId anchored to p2
    const votedOpt = NOMINATE_EXECUTE_OPTIONS.find((o) => o.id === 'voted')!
    const nomAction = PLAYER_RECORD_ACTIONS.find(
      (a) => a.id === 'nominate-execute',
    )!
    state = runSteps(
      state,
      [
        { type: 'PICK_PLAYER_ACTION', action: nomAction },
        { type: 'PICK_NOMINATE_EXECUTE_OPTION', option: votedOpt },
      ],
      ctx,
    ).state
    expect(state.recordPicker).toBe('ready')
    expect(state.text).toContain('@#p2')

    state = reduceRecordComposer(
      state,
      { type: 'SELECT_SEAT', playerId: 'p3' },
      ctx,
    ).state
    expect(state.session?.entryPlayerId).toBe('p2')
    expect(state.pending.pendingPlayerId).toBe('p3')

    // GO_TO_HOME(false) returns to anchored entryPlayerId (p2) while keeping draft
    state = reduceRecordComposer(
      state,
      { type: 'GO_TO_HOME', clearDraft: false },
      ctx,
    ).state
    expect(state.recordPicker).toBe('player')
    expect(state.pending.pendingPlayerId).toBe('p2')
    expect(state.text).toContain('@#p2')

    // GO_TO_HOME(true) clears draft and patches while staying on anchored entryPlayerId
    state = reduceRecordComposer(
      state,
      { type: 'GO_TO_HOME', clearDraft: true },
      ctx,
    ).state
    expect(state.text).toBe('')
    expect(state.draftStatusPatches).toEqual([])
    expect(state.recordPicker).toBe('player')

    // CLOSE_COMPOSER resets session
    state = reduceRecordComposer(state, { type: 'CLOSE_COMPOSER' }, ctx).state
    expect(state.session).toBeNull()
  })

  it('handles nominate -> target -> voter checkboxes syncing vote count -> commit', () => {
    const ctx = makeCtx()
    const nominateAction = PLAYER_RECORD_ACTIONS.find(
      (a) => a.id === 'nominate-execute',
    )!
    const nominatePlayerOpt = NOMINATE_EXECUTE_OPTIONS.find(
      (o) => o.id === 'nominate-player-with-votes',
    )!
    const target = ctx.match.players[2]!

    const { state, commitEvent } = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'd1' },
        { type: 'PICK_PLAYER_ACTION', action: nominateAction },
        { type: 'PICK_NOMINATE_EXECUTE_OPTION', option: nominatePlayerOpt },
        { type: 'PICK_NOMINATE_TARGET', target },
        { type: 'SET_NOMINATE_VOTER_MODE', mode: 'show' },
        { type: 'TOGGLE_NOMINATE_VOTER', playerId: 'p1' },
        { type: 'TOGGLE_NOMINATE_VOTER', playerId: 'p2' },
        { type: 'CONFIRM_NOMINATE_VOTES', commitDirectly: true },
      ],
      ctx,
    )

    expect(state.session).toBeNull()
    expect(commitEvent).toBeDefined()
    expect(commitEvent!.phaseId).toBe('d1')
    expect(commitEvent!.text).toContain('@#p1提名了@#p3')
    expect(commitEvent!.text).toContain('2票')
    expect(commitEvent!.text).toContain('@#p2')
    expect(commitEvent!.payload?.voteRecords).toEqual([
      {
        voterIds: ['p1', 'p2'],
        votes: 2,
        nomineeId: 'p3',
        hiddenInText: false,
      },
    ])
  })

  it('evaluates ability choose-players condition, auto-advances wizard, and restores lastWizardFollowUp on undo', () => {
    const ctx = makeCtx()
    // 1. Condition evaluation on choose-players
    const condSuggestion: AbilitySuggestion = {
      id: 's-cond',
      label: '选择并判定邪恶',
      hint: '',
      icon: 'choose',
      action: {
        kind: 'choose-players',
        followUp: {
          kind: 'target-poisoned',
          condition: { kind: 'target-alignment', alignment: 'evil', label: '选中邪恶' },
        },
      },
    }
    let state = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p2', defaultPhaseId: 'n1' },
        { type: 'APPLY_ABILITY_SUGGESTION', suggestion: condSuggestion },
      ],
      ctx,
    ).state
    expect(state.abilityChain.chooseSyncTargetEffect).toBe(false)

    // Pick evil player p3 -> condition met
    state = reduceRecordComposer(
      state,
      { type: 'TOGGLE_CHOOSE_PLAYER', playerId: 'p3' },
      ctx,
    ).state
    expect(state.abilityChain.chooseSyncTargetEffect).toBe(true)

    // 2. Wizard auto-advance on expectedCount (2 players -> learn-yes-no) + undo restore
    const wizardSuggestion: AbilitySuggestion = {
      id: 's-wiz',
      label: '查验两人',
      hint: '',
      icon: 'choose',
      action: {
        kind: 'choose-players',
        expectedCount: 2,
        followUp: { kind: 'learn-yes-no' },
      },
    }
    state = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p2', defaultPhaseId: 'n1' },
        { type: 'APPLY_ABILITY_SUGGESTION', suggestion: wizardSuggestion },
        { type: 'TOGGLE_CHOOSE_PLAYER', playerId: 'p1' },
        { type: 'TOGGLE_CHOOSE_PLAYER', playerId: 'p4' },
      ],
      ctx,
    ).state
    expect(state.recordPicker).toBe('learn-yes-no')
    expect(state.abilityChain.chainOmitActor).toBe(true)
    expect(state.abilityChain.lastWizardFollowUp?.followUp.kind).toBe(
      'learn-yes-no',
    )

    // Undo restores choose-players with wizard followUp & expectedCount intact
    state = reduceRecordComposer(state, { type: 'UNDO_STEP' }, ctx).state
    expect(state.recordPicker).toBe('choose-players')
    expect(state.abilityChain.chooseFollowUp?.kind).toBe('learn-yes-no')
    expect(state.abilityChain.chooseExpectedCount).toBe(2)

    // Re-pick to reach learn-yes-no and finish
    const res = runSteps(
      state,
      [
        { type: 'TOGGLE_CHOOSE_PLAYER', playerId: 'p4' },
        { type: 'PICK_LEARN_YES_NO', yesNo: 'yes' },
        { type: 'COMMIT_RECORD' },
      ],
      ctx,
    )
    expect(res.commitEvent?.text).toContain('选择了@#p1、@#p4')
    expect(res.commitEvent?.text).toContain('得知了：「是」')
  })

  it('auto-advances learn-two-players-targets to role picker and commits', () => {
    const ctx = makeCtx()
    const learnAction = PLAYER_RECORD_ACTIONS.find((a) => a.id === 'learn')!
    const impRole = ctx.match.script.roles.find((r) => r.id === 'imp')!

    const { state, commitEvent } = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'n1' },
        { type: 'PICK_PLAYER_ACTION', action: learnAction },
        {
          type: 'PICK_LEARN_OPTION',
          option: LEARN_OPTIONS.find((o) => o.id === 'learn-two-players-role')!,
        },
        { type: 'TOGGLE_LEARN_TWO_PLAYERS_TARGET', playerId: 'p2' },
        { type: 'TOGGLE_LEARN_TWO_PLAYERS_TARGET', playerId: 'p3' },
      ],
      ctx,
    )
    expect(state.recordPicker).toBe('learn-two-players-role')
    expect(commitEvent).toBeUndefined()

    const finished = runSteps(
      state,
      [
        { type: 'PICK_LEARN_TWO_PLAYERS_ROLE', role: impRole },
        { type: 'COMMIT_RECORD' },
      ],
      ctx,
    )
    expect(finished.commitEvent?.text).toContain('@#p2和@#p3')
    expect(finished.commitEvent?.text).toContain('@小恶魔')
  })

  it('holds perceived role until cognitive-override role is picked in role-change', () => {
    const ctx = makeCtx()
    const roleChangeAction = PLAYER_RECORD_ACTIONS.find(
      (a) => a.id === 'role-change',
    )!
    const roleOnlyOpt = ROLE_CHANGE_OPTIONS.find((o) => o.id === 'role-only')!
    const washerwoman = ctx.match.script.roles.find(
      (r) => r.id === 'washerwoman',
    )!
    const drunk = ctx.match.script.roles.find((r) => r.id === 'drunk')!

    let state = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'n1' },
        { type: 'PICK_PLAYER_ACTION', action: roleChangeAction },
        { type: 'PICK_ROLE_CHANGE_OPTION', option: roleOnlyOpt },
        { type: 'TOGGLE_ROLE_CHANGE_OVERRIDE', checked: true },
        { type: 'PICK_ROLE_CHANGE_ROLE', role: washerwoman },
      ],
      ctx,
    ).state
    // Waiting for override role
    expect(state.recordPicker).toBe('role-change-role')
    expect(state.pending.pendingRoleChangeRoleId).toBe('washerwoman')

    state = reduceRecordComposer(
      state,
      { type: 'PICK_ROLE_CHANGE_OVERRIDE_ROLE', role: drunk },
      ctx,
    ).state
    expect(state.recordPicker).toBe('ready')
    expect(state.text).toContain('@酒鬼')
    expect(state.text).toContain('洗衣妇')
  })

  it('adds and removes custom status patches', () => {
    const ctx = makeCtx()
    const statusAction = PLAYER_RECORD_ACTIONS.find(
      (a) => a.id === 'poison-drunk',
    )!
    const customStatusOpt = STATUS_ANOMALY_OPTIONS.find(
      (o) => o.id === 'custom-status',
    )!

    const added = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'n1' },
        { type: 'PICK_PLAYER_ACTION', action: statusAction },
        { type: 'PICK_STATUS_ANOMALY_OPTION', option: customStatusOpt },
        { type: 'SET_CUSTOM_STATUS_TEXT', value: '被保护' },
        { type: 'CONFIRM_CUSTOM_STATUS', commitDirectly: true },
      ],
      ctx,
    )
    expect(added.commitEvent?.text).toContain('@#p1获得状态：【被保护】')
    expect(added.commitEvent?.statusApply).toEqual([
      { playerId: 'p1', statusId: 'custom:被保护', op: 'add' },
    ])

    const removed = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'n1' },
        {
          type: 'RELEASE_CUSTOM_STATUS',
          playerId: 'p1',
          customLabel: '被保护',
        },
        { type: 'COMMIT_RECORD' },
      ],
      ctx,
    )
    expect(removed.commitEvent?.text).toContain('解除状态：【被保护】')
    expect(removed.commitEvent?.statusApply).toEqual([
      { playerId: 'p1', statusId: 'custom:被保护', op: 'remove' },
    ])

    const removedViaMode = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'n1' },
        { type: 'PICK_PLAYER_ACTION', action: statusAction },
        { type: 'PICK_STATUS_ANOMALY_OPTION', option: customStatusOpt },
        {
          type: 'SET_STATUS_ANOMALY_CUSTOM_MODE',
          optionId: 'release-custom-status',
        },
        { type: 'SET_CUSTOM_STATUS_TEXT', value: '【倒吊人】' },
        { type: 'CONFIRM_CUSTOM_STATUS', commitDirectly: true },
      ],
      ctx,
    )
    expect(removedViaMode.commitEvent?.text).toContain('@#p1解除状态：【倒吊人】')
    expect(removedViaMode.commitEvent?.statusApply).toEqual([
      { playerId: 'p1', statusId: 'custom:倒吊人', op: 'remove' },
    ])
  })

  it('enforces group multi-role max limit, live preview, and custom composer round-trip', () => {
    const ctx = makeCtx()
    const demonBluffs = GROUP_SUB_ACTIONS.demons.find(
      (a) => a.id === 'demons-three-bluffs',
    )!
    const demonCustom = GROUP_SUB_ACTIONS.demons.find(
      (a) => a.kind === 'custom-composer',
    )!

    // Multi-role limit (max 3) & liveStepPreview
    let state = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'n1', mode: 'record' },
        { type: 'OPEN_GROUP_PICKER', groupId: 'demons' },
        { type: 'PICK_GROUP_SUB_ACTION', action: demonBluffs },
        { type: 'TOGGLE_GROUP_MULTI_ROLE', roleId: 'washerwoman', maxRoles: 3 },
        {
          type: 'TOGGLE_GROUP_MULTI_ROLE',
          roleId: 'fortuneteller',
          maxRoles: 3,
        },
        { type: 'TOGGLE_GROUP_MULTI_ROLE', roleId: 'drunk', maxRoles: 3 },
        { type: 'TOGGLE_GROUP_MULTI_ROLE', roleId: 'poisoner', maxRoles: 3 },
      ],
      ctx,
    ).state
    expect(state.pending.pendingGroupRoleIds).toEqual([
      'washerwoman',
      'fortuneteller',
      'drunk',
    ])
    expect(computeLiveStepPreview(state, ctx)?.snippet).toContain('@洗衣妇')

    const committedGroup = reduceRecordComposer(
      state,
      { type: 'CONFIRM_GROUP_MULTI_ROLES', commitDirectly: true },
      ctx,
    )
    expect(committedGroup.commitEvent?.text).toContain('3个不在场角色')

    // Group -> custom composer -> return restores returnRecordDraft
    state = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'n1', mode: 'record' },
        { type: 'SET_TEXT', text: '已有草稿' },
        { type: 'OPEN_GROUP_PICKER', groupId: 'demons' },
        { type: 'PICK_GROUP_SUB_ACTION', action: demonCustom },
      ],
      ctx,
    ).state
    expect(state.session?.mode).toBe('custom')
    expect(state.session?.lockedActorGroupId).toBe('demons')

    state = reduceRecordComposer(
      state,
      { type: 'RETURN_FROM_CUSTOM_TO_GROUP' },
      ctx,
    ).state
    expect(state.session?.mode).toBe('record')
    expect(state.recordPicker).toBe('group-menu')
    expect(state.text).toBe('已有草稿')
  })

  it('submits custom and image composer modes cleanly', () => {
    const ctx = makeCtx()
    const customRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'd1', mode: 'custom' },
        { type: 'SET_ACTOR_AT', index: 0, actorId: 'p1' },
        { type: 'SET_TEXT', text: '发言可疑' },
        { type: 'SUBMIT_COMPOSER' },
      ],
      ctx,
    )
    expect(customRes.state.session).toBeNull()
    expect(customRes.commitEvent?.typeId).toBe('custom')
    expect(customRes.commitEvent?.actorPlayerIds).toEqual(['p1'])
    expect(customRes.commitEvent?.text).toContain('发言可疑。')

    const imgRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'n1', mode: 'image' },
        {
          type: 'FINISH_IMAGE_UPLOAD',
          added: [
            {
              id: 'img1',
              dataUrl: 'data:image/png;base64,AAA',
              width: 100,
              height: 100,
            },
          ],
          error: null,
        },
        { type: 'SET_TEXT', text: '魔典截图' },
        { type: 'SUBMIT_COMPOSER' },
      ],
      ctx,
    )
    expect(imgRes.state.session).toBeNull()
    expect(imgRes.commitEvent?.images).toHaveLength(1)
    expect(imgRes.commitEvent?.text).toBe('魔典截图。')
  })

  it('navigates back from choose and learn menus to player action menu', () => {
    const ctx = makeCtx()
    const chooseAction = PLAYER_RECORD_ACTIONS.find((a) => a.id === 'choose')!
    const learnAction = PLAYER_RECORD_ACTIONS.find((a) => a.id === 'learn')!

    const afterChooseBack = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'n1' },
        { type: 'PICK_PLAYER_ACTION', action: chooseAction },
        { type: 'NAVIGATE_BACK', target: 'player-from-choose' },
      ],
      ctx,
    ).state
    expect(afterChooseBack.recordPicker).toBe('player')
    expect(afterChooseBack.pending.pendingChooseOptionId).toBeNull()

    const afterLearnBack = runSteps(
      afterChooseBack,
      [
        { type: 'PICK_PLAYER_ACTION', action: learnAction },
        { type: 'NAVIGATE_BACK', target: 'player-from-learn' },
      ],
      ctx,
    ).state
    expect(afterLearnBack.recordPicker).toBe('player')
    expect(afterLearnBack.pending.pendingLearnOptionId).toBeNull()
  })

  it('supports multi-actor slots, custom action color, and removing to zero slots', () => {
    const ctx = makeCtx()
    let state = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'd1', mode: 'custom' },
        { type: 'SELECT_SEAT', playerId: 'p1' },
        { type: 'ADD_ACTOR_SLOT' },
        { type: 'SELECT_SEAT', playerId: 'p2' },
        { type: 'SET_ACTION_ID', actionId: CUSTOM_ACTION_OPTION_ID },
        { type: 'SET_CUSTOM_ACTION_TEXT', value: '私聊了' },
      ],
      ctx,
    ).state

    expect(state.actorIds).toEqual(['p1', 'p2'])
    expect(state.customActionColor).toBe(CUSTOM_ACTION_DEFAULT_COLOR)

    const res = reduceRecordComposer(
      { ...state, customActionColor: '#DC2626' },
      { type: 'SUBMIT_COMPOSER' },
      ctx,
    )
    expect(res.commitEvent?.actorPlayerIds).toEqual(['p1', 'p2'])
    expect(res.commitEvent?.payload).toMatchObject({
      actionId: CUSTOM_ACTION_OPTION_ID,
      customActionText: '私聊了',
    })
    expect(res.commitEvent?.payload?.[COMPOSER_SNAPSHOT_PAYLOAD_KEY]).toBeDefined()
    expect(res.commitEvent?.text).toContain('@#p1、@#p2')
    expect(res.commitEvent?.text).toContain('[#DC2626|私聊了]')

    // Removing all actor slots leaves [] safely
    state = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'd1', mode: 'custom' },
        { type: 'REMOVE_ACTOR_SLOT', index: 0 },
      ],
      ctx,
    ).state
    expect(state.actorIds).toEqual([])
  })

  it('locks player custom view, inserts #player mentions, and restores returnRecordDraft', () => {
    const ctx = makeCtx()
    const customAction = PLAYER_RECORD_ACTIONS.find((a) => a.id === 'custom')!

    let state = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'd1' },
        { type: 'SET_TEXT', text: '前置草稿' },
        { type: 'PICK_PLAYER_ACTION', action: customAction },
      ],
      ctx,
    ).state
    expect(state.session?.mode).toBe('custom')
    expect(state.session?.lockedActorPlayerId).toBe('p1')

    // Seat click inserts #玩家引用 instead of switching entry player
    state = reduceRecordComposer(
      state,
      { type: 'SELECT_SEAT', playerId: 'p2' },
      ctx,
    ).state
    expect(state.text).toBe('#小果')

    // Returning restores saved draft
    const returned = reduceRecordComposer(
      state,
      { type: 'RETURN_FROM_CUSTOM_TO_PLAYER' },
      ctx,
    ).state
    expect(returned.session?.mode).toBe('record')
    expect(returned.recordPicker).toBe('player')
    expect(returned.text).toBe('前置草稿')

    // Submitting merges returnRecordDraft and locked player snippet
    const submitted = runSteps(
      state,
      [
        { type: 'SET_TEXT', text: '与 #小果 互换信息' },
        { type: 'SUBMIT_COMPOSER' },
      ],
      ctx,
    )
    expect(submitted.commitEvent?.actorPlayerIds).toEqual(['p1'])
    expect(submitted.commitEvent?.text).toBe(
      '前置草稿，@#p1与 #小果 互换信息。',
    )
  })

  it('opens nested mad menu from status-anomaly and navigates back to status-anomaly', () => {
    const ctx = makeCtx()
    const statusAction = PLAYER_RECORD_ACTIONS.find(
      (a) => a.id === 'poison-drunk',
    )!
    const madOption = STATUS_ANOMALY_OPTIONS.find((o) => o.opensMadnessMenu)!

    let state = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'd1' },
        { type: 'PICK_PLAYER_ACTION', action: statusAction },
        { type: 'PICK_STATUS_ANOMALY_OPTION', option: madOption },
      ],
      ctx,
    ).state
    expect(state.recordPicker).toBe('mad')

    state = reduceRecordComposer(
      state,
      { type: 'NAVIGATE_BACK', target: 'status-from-mad' },
      ctx,
    ).state
    expect(state.recordPicker).toBe('status-anomaly')
  })

  it('supports cause attribution across status anomalies and execution deaths (需求①)', () => {
    const ctx = makeCtx()
    const statusAction = PLAYER_RECORD_ACTIONS.find(
      (a) => a.id === 'poison-drunk',
    )!
    const drunkOpt = STATUS_ANOMALY_OPTIONS.find((o) => o.id === 'drunk')!
    const drunkRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'n1' },
        { type: 'PICK_PLAYER_ACTION', action: statusAction },
        { type: 'SET_CAUSE_PLAYER_ID', playerId: 'p3' },
        { type: 'PICK_STATUS_ANOMALY_OPTION', option: drunkOpt },
        { type: 'COMMIT_RECORD' },
      ],
      ctx,
    )
    expect(drunkRes.commitEvent?.text).toBe('@#p1因@#p3的能力而醉酒了。')

    const deathAction = PLAYER_RECORD_ACTIONS.find(
      (a) => a.id === 'death-revive',
    )!
    const execCat = { id: 'death' as const, label: '死亡', options: [] }
    const resExec = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p2', defaultPhaseId: 'd1' },
        { type: 'PICK_PLAYER_ACTION', action: deathAction },
        { type: 'PICK_DEATH_REVIVE_CATEGORY', category: execCat },
        { type: 'SET_CAUSE_PLAYER_ID', playerId: 'p3' },
        {
          type: 'PICK_DEATH_REVIVE_OPTION',
          option: {
            id: 'died-by-execution',
            categoryId: 'death',
            label: '死于处决',
            needsTargetPlayer: false,
          },
        },
        { type: 'COMMIT_RECORD' },
      ],
      ctx,
    )
    expect(resExec.commitEvent?.text).toBe('@#p2因@#p3的能力而死于处决了。')
  })

  it('shares universal actions with player groups and syncs custom statuses to all group members (需求②)', () => {
    const ctx = makeCtx()
    const statusAction = PLAYER_RECORD_ACTIONS.find(
      (a) => a.id === 'poison-drunk',
    )!
    const customStatusOpt = STATUS_ANOMALY_OPTIONS.find(
      (o) => o.id === 'custom-status',
    )!

    const groupRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'n1', mode: 'record' },
        { type: 'OPEN_GROUP_PICKER', groupId: 'townsfolk' },
        { type: 'PICK_PLAYER_ACTION', action: statusAction },
        { type: 'PICK_STATUS_ANOMALY_OPTION', option: customStatusOpt },
        { type: 'SET_CUSTOM_STATUS_TEXT', value: '受保护' },
        { type: 'CONFIRM_CUSTOM_STATUS', commitDirectly: true },
      ],
      ctx,
    )
    expect(groupRes.commitEvent?.text).toBe('镇民们（@#p1、@#p2）获得状态：【受保护】。')
    expect(groupRes.commitEvent?.statusApply).toEqual([
      { playerId: 'p1', statusId: 'custom:受保护', op: 'add' },
      { playerId: 'p2', statusId: 'custom:受保护', op: 'add' },
    ])
  })

  it('supports multi-player checkbox selection, smart 一起 prefix, and custom quick multi-actor sync (需求③)', () => {
    const ctx = makeCtx()
    const chooseAction = PLAYER_RECORD_ACTIONS.find((a) => a.id === 'choose')!
    const statusAction = PLAYER_RECORD_ACTIONS.find(
      (a) => a.id === 'poison-drunk',
    )!

    // Active action defaults to 一起
    const activeRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'n1', mode: 'record' },
        { type: 'OPEN_MULTI_PLAYER_SELECT' },
        { type: 'SET_MULTI_PLAYER_IDS', playerIds: ['p1', 'p2', 'p3'] },
        { type: 'CONFIRM_MULTI_PLAYERS' },
        { type: 'PICK_PLAYER_ACTION', action: chooseAction },
        {
          type: 'PICK_CHOOSE_OPTION',
          option: {
            id: 'choose-players',
            label: '选择玩家（可多选）',
            hint: '',
          },
        },
        { type: 'TOGGLE_CHOOSE_PLAYER', playerId: 'p4' },
        { type: 'CONFIRM_CHOOSE_PLAYERS', commitDirectly: true },
      ],
      ctx,
    )
    expect(activeRes.commitEvent?.text).toBe('@#p1、@#p2、@#p3一起选择了@#p4。')

    // Passive action defaults to NO 一起, plus cause player
    const passiveRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'n1', mode: 'record' },
        { type: 'OPEN_MULTI_PLAYER_SELECT' },
        { type: 'SET_MULTI_PLAYER_IDS', playerIds: ['p1', 'p2'] },
        { type: 'CONFIRM_MULTI_PLAYERS' },
        { type: 'PICK_PLAYER_ACTION', action: statusAction },
        { type: 'SET_CAUSE_PLAYER_ID', playerId: 'p3' },
        {
          type: 'PICK_STATUS_ANOMALY_OPTION',
          option: STATUS_ANOMALY_OPTIONS.find((o) => o.id === 'drunk')!,
        },
        { type: 'COMMIT_RECORD' },
      ],
      ctx,
    )
    expect(passiveRes.commitEvent?.text).toBe('@#p1、@#p2因@#p3的能力而醉酒了。')

    // Custom quick multi-actor sync
    const customState = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'd1', mode: 'custom' },
        { type: 'SET_CUSTOM_ACTOR_IDS', actorIds: ['p1', 'p2', 'p4'] },
      ],
      ctx,
    ).state
    expect(customState.actorIds).toEqual(['p1', 'p2', 'p4'])
  })

  it('opens claim-role-followup after claiming a role, commits claim + standalone 【声称】 action with zero statusApply (需求④)', () => {
    const match = createTestMatch()
    match.script.roles.push({
      id: 'empath',
      name: '共情者',
      faction: 'townsfolk',
      ability: '每个夜晚，你会得知与你邻近的两名存活的玩家中邪恶玩家的数量。',
      source: 'official',
    })
    const ctx = makeCtx(match)
    const claimAction = PLAYER_RECORD_ACTIONS.find(
      (a) => a.id === 'claim-role',
    )!
    const empathRole = match.script.roles.find((r) => r.id === 'empath')!

    const afterPickClaim = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'd1' },
        { type: 'PICK_PLAYER_ACTION', action: claimAction },
        { type: 'PICK_CLAIM_ROLE', role: empathRole },
      ],
      ctx,
    ).state
    expect(afterPickClaim.recordPicker).toBe('claim-role-followup')
    expect(afterPickClaim.pending.pendingClaimFollowUpRoleId).toBe('empath')
    expect(afterPickClaim.text).toBe('@#p1声称自己是@共情者')

    // Commit standalone claim and keep modal open for follow-up 【声称】 action
    const step1 = reduceRecordComposer(
      afterPickClaim,
      { type: 'COMMIT_CLAIM_AND_CONTINUE_ACTIONS' },
      ctx,
    )
    expect(step1.commitEvent?.text).toBe('@#p1声称自己是@共情者。')
    expect(step1.state.session).not.toBeNull()
    expect(step1.state.recordPicker).toBe('claim-role-followup')
    expect(step1.state.text).toBe('')

    // Apply claimed empath suggestion -> 【声称】得知了一个数字：1
    const claimedSuggestion: AbilitySuggestion = {
      id: 'empath-num',
      label: '得知数字',
      hint: '',
      icon: 'learn',
      action: { kind: 'learn-number', suggestedSuffix: '名邪恶玩家' },
    }
    const step2 = runSteps(
      step1.state,
      [
        {
          type: 'APPLY_CLAIMED_ABILITY_SUGGESTION',
          suggestion: claimedSuggestion,
        },
        { type: 'SET_LEARN_NUMBER_VALUE', value: '1' },
        { type: 'CONFIRM_LEARN_NUMBER', commitDirectly: true },
      ],
      ctx,
    )
    expect(step2.commitEvent?.text).toBe('@#p1【声称】得知了一个数字：1。')
    expect(step2.commitEvent?.statusApply).toBeUndefined()
  })

  it('supports negative vote counts and stats-only voter recording feeding into 今日投票 report (需求②③)', () => {
    const match = createTestMatch()
    const ctx = makeCtx(match)
    const nominateAction = PLAYER_RECORD_ACTIONS.find(
      (a) => a.id === 'nominate-execute',
    )!
    const nominatePlayerOpt = NOMINATE_EXECUTE_OPTIONS.find(
      (o) => o.id === 'nominate-player-with-votes',
    )!
    const target = match.players[2]!

    const statsOnlyRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'd1' },
        { type: 'PICK_PLAYER_ACTION', action: nominateAction },
        { type: 'PICK_NOMINATE_EXECUTE_OPTION', option: nominatePlayerOpt },
        { type: 'PICK_NOMINATE_TARGET', target },
        { type: 'SET_NOMINATE_VOTER_MODE', mode: 'stats-only' },
        { type: 'TOGGLE_NOMINATE_VOTER', playerId: 'p1' },
        { type: 'TOGGLE_NOMINATE_VOTER', playerId: 'p4' },
        { type: 'SET_NOMINATE_VOTE_COUNT', value: '-1' },
        { type: 'CONFIRM_NOMINATE_VOTES', commitDirectly: true },
      ],
      ctx,
    )

    expect(statsOnlyRes.commitEvent?.text).toBe('@#p1提名了@#p3（-1票）。')
    expect(statsOnlyRes.commitEvent?.text).not.toContain('投票：')
    expect(statsOnlyRes.commitEvent?.payload?.voteRecords).toEqual([
      {
        voterIds: ['p1', 'p4'],
        votes: -1,
        nomineeId: 'p3',
        hiddenInText: true,
      },
    ])

    // Persist the committed event into the match and open 今日投票 in d1
    match.events.push({
      id: 'ev-vote-1',
      phaseId: 'd1',
      typeId: statsOnlyRes.commitEvent!.typeId,
      text: statsOnlyRes.commitEvent!.text,
      at: '2026-01-01T00:05:00.000Z',
      payload: statsOnlyRes.commitEvent!.payload ?? {},
    })
    const ctxWithVote = makeCtx(match)

    const fieldStatsAction = GLOBAL_RECORD_ACTIONS.find(
      (a) => a.id === 'field-stats-report',
    )!
    const todayVotesOpened = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'd1', mode: 'record' },
        { type: 'PICK_GLOBAL_ACTION', action: fieldStatsAction },
        { type: 'PICK_FIELD_STATS_REPORT', optionId: 'today-votes' },
      ],
      ctxWithVote,
    ).state

    expect(todayVotesOpened.recordPicker).toBe('global-field-stats-today-votes')
    expect(todayVotesOpened.pending.todayVotesAutoIds).toEqual(['p1', 'p4'])
    expect(todayVotesOpened.pending.todayVotesSelectedIds).toEqual(['p1', 'p4'])
    expect(computeLiveStepPreview(todayVotesOpened, ctxWithVote)?.snippet).toBe(
      '今日投票玩家（共2人）：@#p1、@#p4',
    )

    // Manually check p2, then confirm directly
    const todayVotesCommitted = runSteps(
      todayVotesOpened,
      [
        { type: 'TOGGLE_TODAY_VOTE_PLAYER', playerId: 'p2' },
        { type: 'CONFIRM_TODAY_VOTES', commitDirectly: true },
      ],
      ctxWithVote,
    )
    expect(todayVotesCommitted.state.session).toBeNull()
    expect(todayVotesCommitted.commitEvent?.text).toBe(
      '今日投票玩家（共3人）：@#p1、@#p2、@#p4。',
    )
  })

  it('auto-commits filled record content on CLOSE_COMPOSER when autoCommit is enabled and discards when disabled (需求⑤)', () => {
    const ctx = makeCtx()
    const chooseAction = PLAYER_RECORD_ACTIONS.find((a) => a.id === 'choose')!

    // Example: Player A chooses Player B -> click Close with autoCommit: true -> committed!
    const inProgressChoose = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'n1' },
        { type: 'PICK_PLAYER_ACTION', action: chooseAction },
        {
          type: 'PICK_CHOOSE_OPTION',
          option: { id: 'choose-players', label: '选择玩家（可多选）', hint: '' },
        },
        { type: 'TOGGLE_CHOOSE_PLAYER', playerId: 'p2' },
      ],
      ctx,
    ).state

    const autoCommitted = reduceRecordComposer(
      inProgressChoose,
      { type: 'CLOSE_COMPOSER', autoCommit: true },
      ctx,
    )
    expect(autoCommitted.state.session).toBeNull()
    expect(autoCommitted.commitEvent?.text).toBe('@#p1选择了@#p2。')
    expect(autoCommitted.commitEvent?.phaseId).toBe('n1')

    // With autoCommit: false, closing discards the in-progress selection
    const discarded = reduceRecordComposer(
      inProgressChoose,
      { type: 'CLOSE_COMPOSER', autoCommit: false },
      ctx,
    )
    expect(discarded.state.session).toBeNull()
    expect(discarded.commitEvent).toBeUndefined()

    // Empty record menu with autoCommit: true does NOT commit empty event
    const emptyOpened = reduceRecordComposer(
      INITIAL_COMPOSER_STATE,
      { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'n1' },
      ctx,
    ).state
    const closedEmpty = reduceRecordComposer(
      emptyOpened,
      { type: 'CLOSE_COMPOSER', autoCommit: true },
      ctx,
    )
    expect(closedEmpty.state.session).toBeNull()
    expect(closedEmpty.commitEvent).toBeUndefined()

    // Custom mode auto-commits when text is present
    const customFilled = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'd1', mode: 'custom' },
        { type: 'SET_ACTOR_AT', index: 0, actorId: 'p1' },
        { type: 'SET_TEXT', text: '临时备注' },
      ],
      ctx,
    ).state
    const customAutoCommitted = reduceRecordComposer(
      customFilled,
      { type: 'CLOSE_COMPOSER', autoCommit: true },
      ctx,
    )
    expect(customAutoCommitted.state.session).toBeNull()
    expect(customAutoCommitted.commitEvent?.text).toContain('临时备注。')
  })

  it('supports OPEN_PLAYER_DIRECT, OPEN_QUICK_FIELD_STATS, defaultNominateVoterMode, and smart nominate vote sync', () => {
    const ctx = makeCtx()
    const direct = reduceRecordComposer(
      INITIAL_COMPOSER_STATE,
      { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p2' },
      ctx,
    )
    expect(direct.state.session).toEqual({
      phaseId: 'n1',
      mode: 'record',
      entryPlayerId: 'p2',
    })
    expect(direct.state.recordPicker).toBe('player')

    const quickDeath = reduceRecordComposer(
      INITIAL_COMPOSER_STATE,
      {
        type: 'OPEN_QUICK_FIELD_STATS',
        phaseId: 'd1',
        optionId: 'last-night-death-revive',
      },
      ctx,
    )
    expect(quickDeath.state.recordPicker).toBe('ready')
    expect(quickDeath.state.text).toBe('昨晚平安夜，无人死亡')

    const quickVotes = reduceRecordComposer(
      INITIAL_COMPOSER_STATE,
      { type: 'OPEN_QUICK_FIELD_STATS', phaseId: 'd1', optionId: 'today-votes' },
      ctx,
    )
    expect(quickVotes.state.recordPicker).toBe('global-field-stats-today-votes')

    const quickFaction = reduceRecordComposer(
      INITIAL_COMPOSER_STATE,
      {
        type: 'OPEN_QUICK_FIELD_STATS',
        phaseId: 'setup',
        optionId: 'faction-summary',
      },
      ctx,
    )
    expect(quickFaction.state.recordPicker).toBe('ready')
    expect(quickFaction.state.text).toContain('已指派')
    expect(quickFaction.state.text).toContain('镇民')

    const quickWinner = reduceRecordComposer(
      INITIAL_COMPOSER_STATE,
      { type: 'OPEN_QUICK_ANNOUNCE_WINNER', phaseId: 'd1' },
      ctx,
    )
    expect(quickWinner.state.recordPicker).toBe('global-announce-winner')

    const nomAction = PLAYER_RECORD_ACTIONS.find(
      (a) => a.id === 'nominate-execute',
    )!
    const nomOpt = NOMINATE_EXECUTE_OPTIONS.find(
      (o) => o.id === 'nominate-player-with-votes',
    )!
    const ctxWithDefault: RecordComposerContext = {
      ...ctx,
      defaultNominateVoterMode: 'stats-only',
    }
    const atVotes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'd1', playerId: 'p1' },
        { type: 'PICK_PLAYER_ACTION', action: nomAction },
        { type: 'PICK_NOMINATE_EXECUTE_OPTION', option: nomOpt },
        { type: 'PICK_NOMINATE_TARGET', target: ctx.match.players[1]! },
        { type: 'TOGGLE_NOMINATE_VOTER', playerId: 'p1' },
        { type: 'TOGGLE_NOMINATE_VOTER', playerId: 'p3' },
      ],
      ctxWithDefault,
    ).state
    expect(atVotes.pending.nominateVoterMode).toBe('stats-only')
    expect(atVotes.pending.nominateVoteCount).toBe('2')

    const afterManual = runSteps(
      atVotes,
      [
        { type: 'SET_NOMINATE_VOTE_COUNT', value: '5' },
        { type: 'TOGGLE_NOMINATE_VOTER', playerId: 'p4' },
      ],
      ctxWithDefault,
    ).state
    expect(afterManual.pending.nominateVoterIds).toHaveLength(3)
    expect(afterManual.pending.nominateVoteCount).toBe('5')
  })

  it('supports editing existing events in-place, preserving editingEventId across custom mode, and guarding CLOSE_COMPOSER', () => {
    const ctx = makeCtx()
    // 1. Commit a choose-players record (`p1` chooses `p2`) -> verify snapshot stored
    const created = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p1' },
        {
          type: 'PICK_PLAYER_ACTION',
          action: PLAYER_RECORD_ACTIONS.find((a) => a.id === 'choose')!,
        },
        {
          type: 'PICK_CHOOSE_OPTION',
          option: { id: 'choose-players', label: '选择玩家', hint: '' },
        },
        { type: 'TOGGLE_CHOOSE_PLAYER', playerId: 'p2' },
        { type: 'CONFIRM_CHOOSE_PLAYERS', commitDirectly: true },
      ],
      ctx,
    )
    expect(created.commitEvent?.payload?.[COMPOSER_SNAPSHOT_PAYLOAD_KEY]).toBeDefined()

    const savedEvent: GameEvent = {
      id: 'ev-edit-1',
      typeId: created.commitEvent!.typeId,
      phaseId: created.commitEvent!.phaseId,
      at: ctx.match.createdAt,
      text: created.commitEvent!.text,
      actorPlayerIds: created.commitEvent!.actorPlayerIds,
      targetPlayerIds: created.commitEvent!.targetPlayerIds,
      payload: created.commitEvent!.payload ?? {},
    }

    const resolved = resolveEventEditState(
      savedEvent,
      ctx.match,
      ctx.activePhasePlayers,
    )
    expect(resolved).not.toBeNull()

    // 2. Open edit, leave untouched -> CLOSE_COMPOSER with autoCommit MUST NOT emit updateEvent
    const opened = reduceRecordComposer(
      INITIAL_COMPOSER_STATE,
      { type: 'OPEN_EDIT_EVENT', restoredState: resolved!.state },
      ctx,
    )
    expect(opened.state.editDirty).toBe(false)
    const untouchedClose = reduceRecordComposer(
      opened.state,
      { type: 'CLOSE_COMPOSER', autoCommit: true },
      ctx,
    )
    expect(untouchedClose.updateEvent).toBeUndefined()
    expect(untouchedClose.state.session).toBeNull()

    // 3. Uncheck p2 leaving empty -> CLOSE_COMPOSER autoCommit does NOT overwrite event with blank text
    const deselected = reduceRecordComposer(
      opened.state,
      { type: 'TOGGLE_CHOOSE_PLAYER', playerId: 'p2' },
      ctx,
    )
    expect(deselected.state.editDirty).toBe(true)
    const emptyClose = reduceRecordComposer(
      deselected.state,
      { type: 'CLOSE_COMPOSER', autoCommit: true },
      ctx,
    )
    expect(emptyClose.updateEvent).toBeUndefined()

    // 4. Phase-only change with empty text emits { phaseId } only
    const phaseChanged = reduceRecordComposer(
      deselected.state,
      { type: 'SET_SESSION_PHASE_ID', phaseId: 'd1' },
      ctx,
    )
    const phaseClose = reduceRecordComposer(
      phaseChanged.state,
      { type: 'CLOSE_COMPOSER', autoCommit: true },
      ctx,
    )
    expect(phaseClose.updateEvent).toEqual({
      eventId: 'ev-edit-1',
      patch: { phaseId: 'd1' },
    })

    // 5. Modify target from p2 -> p3 and switch phase -> submit emits updateEvent
    const edited = runSteps(
      opened.state,
      [
        { type: 'TOGGLE_CHOOSE_PLAYER', playerId: 'p2' },
        { type: 'TOGGLE_CHOOSE_PLAYER', playerId: 'p3' },
        { type: 'SET_SESSION_PHASE_ID', phaseId: 'd1' },
        { type: 'CONFIRM_CHOOSE_PLAYERS', commitDirectly: true },
      ],
      ctx,
    )
    expect(edited.commitEvent).toBeUndefined()
    expect(edited.updateEvent?.eventId).toBe('ev-edit-1')
    expect(edited.updateEvent?.patch.phaseId).toBe('d1')
    expect(edited.updateEvent?.patch.text).toBe('@#p1选择了@#p3。')

    // 6. Switching record -> custom -> record preserves editingEventId
    const customAction = PLAYER_RECORD_ACTIONS.find((a) => a.id === 'custom')!
    const reRecord = reduceRecordComposer(
      INITIAL_COMPOSER_STATE,
      { type: 'OPEN_RE_RECORD_EVENT', event: savedEvent, anchorPlayerId: 'p1' },
      ctx,
    )
    expect(reRecord.state.session?.editingEventId).toBe('ev-edit-1')
    const inCustom = reduceRecordComposer(
      reRecord.state,
      { type: 'PICK_PLAYER_ACTION', action: customAction },
      ctx,
    )
    expect(inCustom.state.session?.mode).toBe('custom')
    expect(inCustom.state.session?.editingEventId).toBe('ev-edit-1')
    const backToRecord = reduceRecordComposer(
      inCustom.state,
      { type: 'RETURN_FROM_CUSTOM_TO_PLAYER' },
      ctx,
    )
    expect(backToRecord.state.session?.mode).toBe('record')
    expect(backToRecord.state.session?.editingEventId).toBe('ev-edit-1')
  })

  it('supports optional recipient selection for Storyteller inform actions and status sync for ruling actions', () => {
    const ctx = makeCtx()
    const st = GROUP_SUB_ACTIONS.storyteller
    const findAction = (id: string) => st.find((a) => a.id === id)!

    // 1. Default recipient -> 玩家
    const defaultMinions = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'n1', mode: 'record' },
        { type: 'OPEN_GROUP_PICKER', groupId: 'storyteller' },
        { type: 'PICK_GROUP_SUB_ACTION', action: findAction('st-which-minions') },
        { type: 'COMMIT_RECORD' },
      ],
      ctx,
    )
    expect(defaultMinions.commitEvent?.text).toBe('说书人告知了玩家：爪牙是@#p3。')

    // 2. Specific group recipient -> 恶魔们(...) on st-three-out (live preview & commit)
    const demonBluffsPreview = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'n1', mode: 'record' },
        { type: 'OPEN_GROUP_PICKER', groupId: 'storyteller' },
        {
          type: 'SET_GROUP_RECIPIENT',
          recipient: groupEntitySelectValue('demons'),
        },
        { type: 'PICK_GROUP_SUB_ACTION', action: findAction('st-three-out') },
        { type: 'TOGGLE_GROUP_MULTI_ROLE', roleId: 'washerwoman', maxRoles: 3 },
        { type: 'TOGGLE_GROUP_MULTI_ROLE', roleId: 'fortuneteller', maxRoles: 3 },
      ],
      ctx,
    )
    expect(computeLiveStepPreview(demonBluffsPreview.state, ctx)).toEqual({
      snippet: '说书人告知了恶魔们（@#p4）3个不在场角色：@洗衣妇、@占卜师',
      icon: 'learn',
    })

    const demonBluffs = reduceRecordComposer(
      demonBluffsPreview.state,
      { type: 'CONFIRM_GROUP_MULTI_ROLES', commitDirectly: true },
      ctx,
    )
    expect(demonBluffs.commitEvent?.text).toBe(
      '说书人告知了恶魔们（@#p4）3个不在场角色：@洗衣妇、@占卜师。',
    )

    // 3. Specific player recipient on st-player-is-role
    const rolePing = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'n1', mode: 'record' },
        { type: 'OPEN_GROUP_PICKER', groupId: 'storyteller' },
        { type: 'SET_GROUP_RECIPIENT', recipient: 'p1' },
        { type: 'PICK_GROUP_SUB_ACTION', action: findAction('st-player-is-role') },
        { type: 'PICK_GROUP_TARGET_PLAYER', player: ctx.match.players[1]! },
        {
          type: 'PICK_GROUP_ROLE',
          role: ctx.match.script.roles.find((r) => r.id === 'poisoner')!,
        },
        { type: 'COMMIT_RECORD' },
      ],
      ctx,
    )
    expect(rolePing.commitEvent?.text).toBe('说书人告知了@#p1：@#p2是@投毒者。')

    // 4. Status patches emitted by Storyteller ruling actions sync round-table live status
    const poisonRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'n1', mode: 'record' },
        { type: 'OPEN_GROUP_PICKER', groupId: 'storyteller' },
        { type: 'PICK_GROUP_SUB_ACTION', action: findAction('st-make-poisoned') },
        { type: 'PICK_GROUP_TARGET_PLAYER', player: ctx.match.players[0]! },
        { type: 'COMMIT_RECORD' },
      ],
      ctx,
    )
    expect(poisonRes.commitEvent?.statusApply).toEqual([
      { playerId: 'p1', op: 'add', statusId: 'poisoned' },
    ])

    const executeRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'd1', mode: 'record' },
        { type: 'OPEN_GROUP_PICKER', groupId: 'storyteller' },
        { type: 'PICK_GROUP_SUB_ACTION', action: findAction('st-execute-player') },
        { type: 'PICK_GROUP_TARGET_PLAYER', player: ctx.match.players[0]! },
        { type: 'COMMIT_RECORD' },
      ],
      ctx,
    )
    expect(executeRes.commitEvent?.statusApply).toEqual([
      { playerId: 'p1', op: 'add', statusId: 'dead' },
    ])

    const liveAfterRulings = deriveLivePlayerStatuses({
      ...ctx.match,
      events: [
        {
          id: 'ev-st-poison',
          typeId: poisonRes.commitEvent!.typeId,
          phaseId: poisonRes.commitEvent!.phaseId,
          at: ctx.match.createdAt,
          text: poisonRes.commitEvent!.text,
          payload: poisonRes.commitEvent!.payload ?? {},
          statusApply: poisonRes.commitEvent!.statusApply,
        },
        {
          id: 'ev-st-exec',
          typeId: executeRes.commitEvent!.typeId,
          phaseId: executeRes.commitEvent!.phaseId,
          at: ctx.match.createdAt,
          text: executeRes.commitEvent!.text,
          payload: executeRes.commitEvent!.payload ?? {},
          statusApply: executeRes.commitEvent!.statusApply,
        },
      ],
    })
    expect(liveAfterRulings.byPlayerId.get('p1')?.conditions).toContain('poisoned')
    expect(liveAfterRulings.byPlayerId.get('p1')?.dead).toBe(true)

    // 5. Clear anomalies removes poisoned/drunk/mad and revive marks alive
    const clearRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'd1', mode: 'record' },
        { type: 'OPEN_GROUP_PICKER', groupId: 'storyteller' },
        { type: 'PICK_GROUP_SUB_ACTION', action: findAction('st-clear-status') },
        { type: 'PICK_GROUP_TARGET_PLAYER', player: ctx.match.players[0]! },
        { type: 'COMMIT_RECORD' },
      ],
      ctx,
    )
    expect(clearRes.commitEvent?.statusApply).toEqual([
      { playerId: 'p1', op: 'remove', statusId: 'poisoned' },
      { playerId: 'p1', op: 'remove', statusId: 'drunk' },
      { playerId: 'p1', op: 'remove', statusId: 'mad' },
    ])
  })

  it('suppresses automatic side-effect sync when suppressSideEffects is set on APPLY_ABILITY_SUGGESTION', () => {
    const ctx = makeCtx()
    const poisonSuggestion: AbilitySuggestion = {
      id: 'choose-poison',
      label: '选择1名玩家（下毒）',
      hint: '中毒',
      icon: 'choose',
      action: {
        kind: 'choose-players',
        expectedCount: 1,
        followUp: { kind: 'target-poisoned' },
      },
    }

    const res = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p3' },
        {
          type: 'APPLY_ABILITY_SUGGESTION',
          suggestion: poisonSuggestion,
          suppressSideEffects: true,
        },
        { type: 'TOGGLE_CHOOSE_PLAYER', playerId: 'p1' },
      ],
      ctx,
    )
    expect(res.state.abilityChain.chooseSuppressAutoSync).toBe(true)
    expect(res.state.abilityChain.chooseSyncTargetEffect).toBe(false)

    // Conditional choose-players also stays unsynced after TOGGLE_CHOOSE_PLAYER
    const condSuggestion: AbilitySuggestion = {
      id: 'choose-cond-poison',
      label: '选择1名玩家',
      hint: '若是善良则中毒',
      icon: 'choose',
      action: {
        kind: 'choose-players',
        expectedCount: 1,
        followUp: {
          kind: 'target-poisoned',
          condition: { kind: 'target-alignment', alignment: 'good', label: '善良' },
        },
      },
    }
    const condRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p3' },
        {
          type: 'APPLY_ABILITY_SUGGESTION',
          suggestion: condSuggestion,
          suppressSideEffects: true,
        },
        { type: 'TOGGLE_CHOOSE_PLAYER', playerId: 'p1' },
      ],
      ctx,
    )
    expect(condRes.state.abilityChain.chooseSyncTargetEffect).toBe(false)
  })

  it('chains Village Idiot choose-players -> learn-alignment with actor omission and commits clean snippet', () => {
    const ctx = makeCtx()
    const viSuggestion: AbilitySuggestion = {
      id: 'choose-then-learn-alignment',
      label: '选择 1 名玩家 → 得知其阵营',
      hint: '点选目标玩家后直接选善良/邪恶',
      icon: 'choose',
      action: {
        kind: 'choose-players',
        expectedCount: 1,
        followUp: { kind: 'learn-alignment' },
      },
    }

    const picked = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p1' },
        { type: 'APPLY_ABILITY_SUGGESTION', suggestion: viSuggestion },
        { type: 'TOGGLE_CHOOSE_PLAYER', playerId: 'p4' },
      ],
      ctx,
    )
    expect(picked.state.recordPicker).toBe('learn-alignment')
    expect(picked.state.pending.learnAlignmentTargetId).toBe('p4')

    const committed = runSteps(
      picked.state,
      [
        { type: 'PICK_LEARN_ALIGNMENT', alignment: 'evil' },
        { type: 'COMMIT_RECORD' },
      ],
      ctx,
    )
    expect(committed.commitEvent?.text).toBe('@#p1选择了@#p4，得知了：@#p4是邪恶阵营。')
  })

  it('handles Fang Gu 3-mode auto-switching across quick recommendation, manual choose-players, and edit revert', () => {
    const baseMatch = createTestMatch()
    const matchWithFangGu: Match = {
      ...baseMatch,
      script: {
        ...baseMatch.script,
        roles: [
          ...baseMatch.script.roles,
          { id: 'fanggu', name: '方古', faction: 'demon', source: 'official' },
        ],
      },
      players: [
        { id: 'p1', seatIndex: 0, name: '一号', roleId: 'fanggu' },
        { id: 'p2', seatIndex: 1, name: '二号', roleId: 'washerwoman' },
        { id: 'p3', seatIndex: 2, name: '三号', roleId: 'drunk' },
        { id: 'p4', seatIndex: 3, name: '四号', roleId: 'fortuneteller', cognitiveOverrideRoleId: 'drunk' },
      ],
    }
    const timeline = derivePlayerTimeline(matchWithFangGu)
    const liveStatusSync = deriveLivePlayerStatuses(matchWithFangGu, timeline)
    const ctx: RecordComposerContext = {
      match: matchWithFangGu,
      activePhasePlayers: timeline.latestPlayers,
      liveStatusSync,
      timeline,
    }

    // 1. Manual 选择 -> 选择玩家 auto-attaches Fang Gu 3-mode selector & detects cognitive-override Drunk p4
    const jumpDraft = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p1' },
        {
          type: 'PICK_PLAYER_ACTION',
          action: PLAYER_RECORD_ACTIONS.find((a) => a.id === 'choose')!,
        },
        {
          type: 'PICK_CHOOSE_OPTION',
          option: { id: 'choose-players', label: '选择玩家', hint: '' },
        },
        { type: 'TOGGLE_CHOOSE_PLAYER', playerId: 'p4' },
      ],
      ctx,
    )
    expect(jumpDraft.state.abilityChain.chooseFangGuMode).toBe('jump')

    const committedJump = reduceRecordComposer(
      jumpDraft.state,
      { type: 'CONFIRM_CHOOSE_PLAYERS', commitDirectly: true },
      ctx,
    )
    expect(committedJump.commitEvent?.text).toBe(
      '@#p1选择了@#p4，@#p4现在是邪恶阵营的@方古，@#p1代替@#p4死亡了。',
    )
    expect(committedJump.commitEvent?.payload?.fangGuJump).toBe(true)

    // 2. Editing that jump event and switching manually to 'kill' clears payload.fangGuJump
    const savedJump: GameEvent = {
      id: 'ev-fg-1',
      typeId: 'announce',
      phaseId: 'n1',
      at: matchWithFangGu.createdAt,
      text: committedJump.commitEvent!.text,
      actorPlayerIds: committedJump.commitEvent!.actorPlayerIds,
      targetPlayerIds: committedJump.commitEvent!.targetPlayerIds,
      payload: committedJump.commitEvent!.payload ?? {},
    }
    const restored = resolveEventEditState(
      savedJump,
      matchWithFangGu,
      timeline.latestPlayers,
    )!
    const editedToKill = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_EDIT_EVENT', restoredState: restored.state },
        { type: 'SET_CHOOSE_FANGGU_MODE', mode: 'kill' },
        { type: 'CONFIRM_CHOOSE_PLAYERS', commitDirectly: true },
      ],
      ctx,
    )
    expect(editedToKill.updateEvent?.patch.text).toBe(
      '@#p1选择了@#p4，@#p4死亡了。',
    )
    expect(editedToKill.updateEvent?.patch.payload?.fangGuJump).toBeUndefined()

    // 3. After an active Fang Gu jump exists, a 2nd Fang Gu choosing Outsider p3 defaults to 'kill'
    const postJumpMatch: Match = {
      ...matchWithFangGu,
      events: [savedJump],
    }
    const postTimeline = derivePlayerTimeline(postJumpMatch)
    const postSync = deriveLivePlayerStatuses(postJumpMatch, postTimeline)
    const postCtx: RecordComposerContext = {
      match: postJumpMatch,
      activePhasePlayers: postTimeline.latestPlayers,
      liveStatusSync: postSync,
      timeline: postTimeline,
    }
    const secondFangGuPick = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'd1', playerId: 'p4' },
        {
          type: 'APPLY_ABILITY_SUGGESTION',
          suggestion: {
            id: 'choose-fanggu-kill',
            label: '选择 1 名玩家',
            hint: '',
            icon: 'death-revive',
            action: {
              kind: 'choose-players',
              expectedCount: 1,
              followUp: { kind: 'fanggu-kill' },
            },
          },
        },
        { type: 'TOGGLE_CHOOSE_PLAYER', playerId: 'p3' },
      ],
      postCtx,
    )
    expect(secondFangGuPick.state.abilityChain.chooseFangGuMode).toBe('kill')

    // 4. Impaired (poisoned) Fang Gu defaults to 'none'
    const poisonedMatch: Match = {
      ...matchWithFangGu,
      events: [
        {
          id: 'ev-poison',
          typeId: 'announce',
          phaseId: 'n1',
          at: matchWithFangGu.createdAt,
          text: '@#p1中毒了。',
          payload: {},
        },
      ],
    }
    const poisonedTimeline = derivePlayerTimeline(poisonedMatch)
    const poisonedSync = deriveLivePlayerStatuses(poisonedMatch, poisonedTimeline)
    const poisonedPick = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p1' },
        {
          type: 'APPLY_ABILITY_SUGGESTION',
          suggestion: {
            id: 'choose-fanggu-kill',
            label: '选择 1 名玩家',
            hint: '',
            icon: 'death-revive',
            action: {
              kind: 'choose-players',
              expectedCount: 1,
              followUp: { kind: 'fanggu-kill' },
            },
          },
          suppressSideEffects: true,
        },
        { type: 'TOGGLE_CHOOSE_PLAYER', playerId: 'p3' },
      ],
      {
        match: poisonedMatch,
        activePhasePlayers: poisonedTimeline.latestPlayers,
        liveStatusSync: poisonedSync,
        timeline: poisonedTimeline,
      },
    )
    expect(poisonedPick.state.abilityChain.chooseFangGuMode).toBe('none')
  })

  it('commits static custom quick actions in 1 click when draft is empty, appends when non-empty, handles slotted templates with live status sync, and preserves edit rewind', () => {
    const baseMatch = createTestMatch()
    const match: Match = {
      ...baseMatch,
      script: {
        ...baseMatch.script,
        roles: [
          ...baseMatch.script.roles,
          { id: 'customhero', name: '英雄', faction: 'townsfolk', source: 'script-json' },
        ],
      },
      players: [
        { id: 'p1', seatIndex: 0, name: '阿徒', roleId: 'customhero' },
        { id: 'p2', seatIndex: 1, name: '小果', roleId: 'fortuneteller' },
        { id: 'p3', seatIndex: 2, name: '夜枭', roleId: 'poisoner' },
      ],
    }
    const timeline = derivePlayerTimeline(match)
    const liveStatusSync = deriveLivePlayerStatuses(match, timeline)
    const ctx: RecordComposerContext = {
      match,
      activePhasePlayers: timeline.latestPlayers,
      timeline,
      liveStatusSync,
    }

    const staticSuggestion: AbilitySuggestion = {
      id: 'custom-qa:qa-static',
      label: '规则宣告',
      hint: '',
      icon: 'claim-role',
      isCustom: true,
      action: {
        kind: 'custom-quick-action',
        actionId: 'qa-static',
        label: '规则宣告',
        template: '{actor}宣告了：「今晚无人能被处决」',
        isStatic: true,
      },
    }

    // 1. Static quick action when draft is empty commits immediately (formatted with terminal punctuation)
    const directRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p1' },
        { type: 'APPLY_ABILITY_SUGGESTION', suggestion: staticSuggestion },
      ],
      ctx,
    )
    expect(directRes.commitEvent?.text).toBe('@#p1宣告了：「今晚无人能被处决」。')
    expect(directRes.commitEvent?.payload?.customQuickActionIds).toEqual(['qa-static'])

    // 2. Static quick action when draft already has text appends instead of overwriting
    const withExistingDraft = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p1' },
        {
          type: 'APPLY_ABILITY_SUGGESTION',
          suggestion: {
            id: 'custom-qa:qa-pre',
            label: '前置',
            hint: '',
            icon: 'claim-role',
            isCustom: true,
            action: {
              kind: 'custom-quick-action',
              actionId: 'qa-pre',
              label: '前置',
              template: '{actor}查看了{target}',
              isStatic: false,
            },
          },
          suppressSideEffects: true,
        },
        { type: 'SET_CUSTOM_QUICK_ACTION_VALUE', key: 'target', value: 'p2' },
        { type: 'CONFIRM_CUSTOM_QUICK_ACTION', commitDirectly: false },
        { type: 'GO_TO_HOME', clearDraft: false },
        {
          type: 'APPLY_ABILITY_SUGGESTION',
          suggestion: staticSuggestion,
        },
      ],
      ctx,
    )
    expect(withExistingDraft.state.text).toContain('@#p1查看了@#p2')
    expect(withExistingDraft.state.text).toContain('@#p1宣告了：「今晚无人能被处决」')
    expect(withExistingDraft.state.draftCustomQuickActionIds).toEqual(['qa-pre', 'qa-static'])

    // 3. Slotted quick action fills deduplicated {target}, syncs poisoned status, and preserves edit rewind
    const slottedSuggestion: AbilitySuggestion = {
      id: 'custom-qa:qa-poison',
      label: '致毒选择',
      hint: '',
      icon: 'custom',
      isCustom: true,
      action: {
        kind: 'custom-quick-action',
        actionId: 'qa-poison',
        label: '致毒选择',
        template: '{actor}选择了{target}，{target}中毒了',
        isStatic: false,
      },
    }
    const slottedRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p1' },
        { type: 'APPLY_ABILITY_SUGGESTION', suggestion: slottedSuggestion },
        { type: 'SET_CUSTOM_QUICK_ACTION_VALUE', key: 'target', value: 'p2' },
        { type: 'CONFIRM_CUSTOM_QUICK_ACTION', commitDirectly: true },
      ],
      ctx,
    )
    expect(slottedRes.commitEvent?.text).toBe('@#p1选择了@#p2，@#p2中毒了。')
    expect(slottedRes.commitEvent?.payload?.customQuickActionIds).toEqual(['qa-poison'])

    // Verify live status sync infers p2 poisoned from the rendered sentence
    const committedEvent: GameEvent = {
      id: 'ev-qa-1',
      typeId: 'ability',
      phaseId: 'n1',
      at: match.createdAt,
      actorPlayerIds: slottedRes.commitEvent!.actorPlayerIds,
      targetPlayerIds: slottedRes.commitEvent!.targetPlayerIds,
      text: slottedRes.commitEvent!.text,
      payload: slottedRes.commitEvent!.payload ?? {},
    }
    const afterMatch: Match = { ...match, events: [committedEvent] }
    const afterTimeline = derivePlayerTimeline(afterMatch)
    const afterSync = deriveLivePlayerStatuses(afterMatch, afterTimeline)
    expect(afterSync.byPlayerId.get('p2')?.conditions).toContain('poisoned')

    // Verify snapshot edit rewind restores custom-quick-action and allows updating target
    const restored = resolveEventEditState(
      committedEvent,
      afterMatch,
      afterTimeline.latestPlayers,
    )
    expect(restored).not.toBeNull()
    if (restored) {
      const updatedRes = runSteps(
        INITIAL_COMPOSER_STATE,
        [
          { type: 'OPEN_EDIT_EVENT', restoredState: restored.state },
          { type: 'SET_CUSTOM_QUICK_ACTION_VALUE', key: 'target', value: 'p3' },
          { type: 'CONFIRM_CUSTOM_QUICK_ACTION', commitDirectly: true },
        ],
        { ...ctx, match: afterMatch, timeline: afterTimeline, liveStatusSync: afterSync },
      )
      expect(updatedRes.updateEvent?.patch.text).toBe('@#p1选择了@#p3，@#p3中毒了。')
    }
  })

  it('auto-commits single-slot custom actions on empty draft, syncs custom status with poison suppression, and supports script-global quick actions', () => {
    const match = createTestMatch()
    const ctx = makeCtx(match)

    // 1. Single-slot {choice:...} auto-commits immediately when draft is empty
    const singleChoiceSuggestion: AbilitySuggestion = {
      id: 'custom-qa:qa-choice',
      label: '阵营裁定',
      hint: '',
      icon: 'custom',
      isCustom: true,
      action: {
        kind: 'custom-quick-action',
        actionId: 'qa-choice',
        label: '阵营裁定',
        template: '{actor}得知了{choice:阵营=善良|邪恶}',
        isStatic: false,
      },
    }
    const autoCommitRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p1' },
        { type: 'APPLY_ABILITY_SUGGESTION', suggestion: singleChoiceSuggestion },
        {
          type: 'SET_CUSTOM_QUICK_ACTION_VALUE',
          key: 'choice',
          value: '善良',
          autoCommitIfSingleSlot: true,
        },
      ],
      ctx,
    )
    expect(autoCommitRes.commitEvent?.text).toBe('@#p1得知了善良。')

    // 2. When draft already has text, autoCommitIfSingleSlot updates value without committing
    const partialRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p1' },
        { type: 'SET_TEXT', text: '前置说明' },
        { type: 'APPLY_ABILITY_SUGGESTION', suggestion: singleChoiceSuggestion },
        {
          type: 'SET_CUSTOM_QUICK_ACTION_VALUE',
          key: 'choice',
          value: '邪恶',
          autoCommitIfSingleSlot: true,
        },
      ],
      ctx,
    )
    expect(partialRes.commitEvent).toBeUndefined()
    expect(partialRes.state.recordPicker).toBe('custom-quick-action')
    expect(partialRes.state.pending.customQuickActionValues.choice).toBe('邪恶')

    // 3. Status sync (custom:禁言) + poison suppression default off & manual override on
    const statusTargetSuggestion: AbilitySuggestion = {
      id: 'custom-qa:qa-mute',
      label: '禁言某人',
      hint: '',
      icon: 'custom',
      isCustom: true,
      action: {
        kind: 'custom-quick-action',
        actionId: 'qa-mute',
        label: '禁言某人',
        template: '{actor}禁言了{target}',
        isStatic: false,
        statusEffect: { target: 'target', kind: 'custom', customLabel: '禁言' },
      },
    }
    const healthyStatusRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p1' },
        { type: 'APPLY_ABILITY_SUGGESTION', suggestion: statusTargetSuggestion },
        {
          type: 'SET_CUSTOM_QUICK_ACTION_VALUE',
          key: 'target',
          value: 'p2',
          autoCommitIfSingleSlot: true,
        },
      ],
      ctx,
    )
    // Final step with statusEffect stays on preview for confirmation instead of auto-committing.
    expect(healthyStatusRes.commitEvent).toBeUndefined()
    expect(healthyStatusRes.state.recordPicker).toBe('custom-quick-action')
    const confirmedHealthyRes = reduceRecordComposer(
      healthyStatusRes.state,
      { type: 'CONFIRM_CUSTOM_QUICK_ACTION', commitDirectly: true },
      ctx,
    )
    expect(confirmedHealthyRes.commitEvent?.targetPlayerIds).toEqual(['p2'])
    expect(confirmedHealthyRes.commitEvent?.statusApply).toEqual([
      { playerId: 'p2', statusId: 'custom:禁言', op: 'add' },
    ])
    const statusMatch: Match = {
      ...match,
      events: [
        {
          id: 'ev-mute-1',
          typeId: 'ability',
          phaseId: 'n1',
          at: match.createdAt,
          actorPlayerIds: confirmedHealthyRes.commitEvent!.actorPlayerIds,
          targetPlayerIds: confirmedHealthyRes.commitEvent!.targetPlayerIds,
          text: confirmedHealthyRes.commitEvent!.text,
          statusApply: confirmedHealthyRes.commitEvent!.statusApply,
          payload: confirmedHealthyRes.commitEvent!.payload ?? {},
        },
      ],
    }
    const statusSync = deriveLivePlayerStatuses(
      statusMatch,
      derivePlayerTimeline(statusMatch),
    )
    expect(statusSync.byPlayerId.get('p2')?.customStatuses).toContain('禁言')

    // Poisoned actor defaults customQuickActionSyncStatus to false, suppressing statusApply until enabled
    const poisonedMatch: Match = {
      ...match,
      events: [
        {
          id: 'ev-poison-p1',
          typeId: 'ability',
          phaseId: 'n1',
          at: match.createdAt,
          actorPlayerIds: ['p3'],
          targetPlayerIds: ['p1'],
          text: '@#p3选择了@#p1，@#p1中毒了。',
          statusApply: [{ playerId: 'p1', statusId: 'poisoned', op: 'add' }],
          payload: {},
        },
      ],
    }
    const poisonedTimeline = derivePlayerTimeline(poisonedMatch)
    const poisonedSync = deriveLivePlayerStatuses(poisonedMatch, poisonedTimeline)
    const poisonedCtx: RecordComposerContext = {
      match: poisonedMatch,
      activePhasePlayers: poisonedTimeline.playersAfterPhase.get('n1')!,
      liveStatusSync: poisonedSync,
    }
    const suppressedRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p1' },
        {
          type: 'APPLY_ABILITY_SUGGESTION',
          suggestion: statusTargetSuggestion,
          suppressSideEffects: true,
        },
      ],
      poisonedCtx,
    )
    expect(suppressedRes.state.pending.customQuickActionSyncStatus).toBe(false)
    const overrideEnabledRes = runSteps(
      suppressedRes.state,
      [
        { type: 'SET_CUSTOM_QUICK_ACTION_SYNC_STATUS', checked: true },
        {
          type: 'SET_CUSTOM_QUICK_ACTION_VALUE',
          key: 'target',
          value: 'p2',
          autoCommitIfSingleSlot: true,
        },
        { type: 'CONFIRM_CUSTOM_QUICK_ACTION', commitDirectly: true },
      ],
      poisonedCtx,
    )
    expect(overrideEnabledRes.commitEvent?.statusApply).toEqual([
      { playerId: 'p2', statusId: 'custom:禁言', op: 'add' },
    ])

    // 4. Script-global (__script__) quick action with no actor + target + choice + edit rewind
    const globalSuggestion: AbilitySuggestion = {
      id: 'custom-qa:qa-global',
      label: '全局裁定',
      hint: '',
      icon: 'custom',
      isCustom: true,
      action: {
        kind: 'custom-quick-action',
        actionId: 'qa-global',
        label: '全局裁定',
        template: '说书人向{target}裁定：{choice:是|否}',
        isStatic: false,
        isScriptGlobal: true,
        statusEffect: { target: 'target', kind: 'mad' },
      },
    }
    const globalRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'd1', mode: 'record' },
        { type: 'APPLY_SCRIPT_GLOBAL_QUICK_ACTION', suggestion: globalSuggestion },
        { type: 'SET_CUSTOM_QUICK_ACTION_VALUE', key: 'target', value: 'p2' },
        { type: 'SET_CUSTOM_QUICK_ACTION_VALUE', key: 'choice', value: '是' },
        { type: 'CONFIRM_CUSTOM_QUICK_ACTION', commitDirectly: true },
      ],
      ctx,
    )
    expect(globalRes.commitEvent?.actorPlayerIds).toBeUndefined()
    expect(globalRes.commitEvent?.targetPlayerIds).toEqual(['p2'])
    expect(globalRes.commitEvent?.text).toBe('说书人向@#p2裁定：是。')
    expect(globalRes.commitEvent?.statusApply).toEqual([
      { playerId: 'p2', statusId: 'mad', op: 'add' },
    ])

    const globalEvent: GameEvent = {
      id: 'ev-global-1',
      typeId: 'custom',
      phaseId: 'd1',
      at: match.createdAt,
      actorPlayerIds: globalRes.commitEvent!.actorPlayerIds,
      targetPlayerIds: globalRes.commitEvent!.targetPlayerIds,
      text: globalRes.commitEvent!.text,
      statusApply: globalRes.commitEvent!.statusApply,
      payload: globalRes.commitEvent!.payload ?? {},
    }
    const globalMatch: Match = { ...match, events: [globalEvent] }
    const globalTimeline = derivePlayerTimeline(globalMatch)
    const restoredGlobal = resolveEventEditState(
      globalEvent,
      globalMatch,
      globalTimeline.latestPlayers,
    )
    expect(restoredGlobal).not.toBeNull()
    if (restoredGlobal) {
      const editedGlobal = runSteps(
        INITIAL_COMPOSER_STATE,
        [
          { type: 'OPEN_EDIT_EVENT', restoredState: restoredGlobal.state },
          { type: 'SET_CUSTOM_QUICK_ACTION_VALUE', key: 'choice', value: '否' },
          { type: 'CONFIRM_CUSTOM_QUICK_ACTION', commitDirectly: true },
        ],
        {
          ...ctx,
          match: globalMatch,
          timeline: globalTimeline,
          liveStatusSync: deriveLivePlayerStatuses(globalMatch, globalTimeline),
        },
      )
      expect(editedGlobal.updateEvent?.patch.text).toBe('说书人向@#p2裁定：否。')
    }
  })

  it('auto-triggers cognitive override on role change (keep/skip perceived + alignment), supports target switching, storyteller role change, and gain/lose ability', () => {
    const match = createTestMatch()
    const ctx: RecordComposerContext = {
      match,
      activePhasePlayers: match.players,
    }
    const drunk = match.script.roles.find((r) => r.id === 'drunk')!
    const washerwoman = match.script.roles.find((r) => r.id === 'washerwoman')!
    const poisoner = match.script.roles.find((r) => r.id === 'poisoner')!

    // 1. choose-player-and-role (target-role-change) picking drunk auto-opens override & supports keep perceived + alignment
    const chooseOverrideRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p2' },
        {
          type: 'APPLY_ABILITY_SUGGESTION',
          suggestion: {
            id: 'pit-hag-style',
            label: '选择玩家和角色',
            hint: '',
            icon: 'role-change',
            action: { kind: 'choose-player-and-role', followUp: 'target-role-change' },
          },
        },
        { type: 'PICK_CHOOSE_PLAYER_ROLE_TARGET', target: match.players[0]! },
        { type: 'SET_CHOOSE_ROLE_ALIGNMENT', alignmentId: 'evil' },
        { type: 'PICK_CHOOSE_ROLE', role: drunk },
      ],
      ctx,
    )
    // Auto-stays in picker awaiting perceived role
    expect(chooseOverrideRes.state.recordPicker).toBe('choose-player-role-role')
    expect(chooseOverrideRes.state.pending.pendingRoleChangeOverrideEnabled).toBe(true)
    expect(chooseOverrideRes.state.pending.pendingRoleChangeOverrideRoleId).toBe('drunk')

    const keepPerceived = reduceRecordComposer(
      chooseOverrideRes.state,
      { type: 'CONFIRM_ROLE_CHANGE_KEEP_PERCEIVED' },
      ctx,
    )
    expect(keepPerceived.state.text).toContain('@#p2选择了@#p1和@酒鬼')
    expect(keepPerceived.state.text).toContain('@#p1现在是邪恶阵营的@酒鬼（以为自己是@洗衣妇）')

    // 2. Player role-change targeting another player + skip perceived
    const otherRoleRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p2' },
        {
          type: 'PICK_PLAYER_ACTION',
          action: { id: 'role-change', label: '角色/阵营发生变化', tag: '通用' },
        },
        { type: 'SET_ROLE_CHANGE_TARGET_PLAYER', playerId: 'p1' },
        {
          type: 'PICK_ROLE_CHANGE_OPTION',
          option: { id: 'role-only', label: '角色变化', needsRole: true, needsAlignment: false },
        },
        { type: 'PICK_ROLE_CHANGE_ROLE', role: drunk },
        { type: 'CONFIRM_ROLE_CHANGE_SKIP_PERCEIVED' },
      ],
      ctx,
    )
    expect(otherRoleRes.state.text).toBe('@#p1因@#p2的能力现在是@酒鬼')

    // 3. Storyteller st-change-player-role
    const stRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'n1', mode: 'record' },
        { type: 'OPEN_GROUP_PICKER', groupId: 'storyteller' },
        {
          type: 'PICK_GROUP_SUB_ACTION',
          action: {
            id: 'st-change-player-role',
            label: '变更玩家角色/阵营',
            hint: '',
            icon: 'add-role',
            logIcon: 'role-change',
            kind: 'pick-player',
          },
        },
        { type: 'PICK_GROUP_TARGET_PLAYER', player: match.players[0]! },
        {
          type: 'PICK_ROLE_CHANGE_OPTION',
          option: { id: 'role-only', label: '角色变化', needsRole: true, needsAlignment: false },
        },
        { type: 'PICK_ROLE_CHANGE_ROLE', role: washerwoman },
      ],
      ctx,
    )
    expect(stRes.state.text).toBe('说书人使@#p1现在是@洗衣妇')

    const stBackRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_COMPOSER', phaseId: 'n1', mode: 'record' },
        { type: 'OPEN_GROUP_PICKER', groupId: 'storyteller' },
        {
          type: 'PICK_GROUP_SUB_ACTION',
          action: {
            id: 'st-change-player-role',
            label: '变更玩家角色/阵营',
            hint: '',
            icon: 'add-role',
            logIcon: 'role-change',
            kind: 'pick-player',
          },
        },
        { type: 'PICK_GROUP_TARGET_PLAYER', player: match.players[0]! },
        { type: 'NAVIGATE_BACK', target: 'player-from-role-change' },
      ],
      ctx,
    )
    expect(stBackRes.state.recordPicker).toBe('group-player-target')

    // 4. Gain / Lose ability dual-mode & targeting another player
    const loseRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p2' },
        {
          type: 'PICK_PLAYER_ACTION',
          action: { id: 'gain-ability', label: '获得 / 失去能力', tag: '通用' },
        },
        { type: 'SET_ABILITY_TARGET_PLAYER', playerId: 'p1' },
        { type: 'SET_ABILITY_MODE', mode: 'lose' },
        { type: 'PICK_LOSE_ABILITY_ROLE', role: poisoner },
      ],
      ctx,
    )
    expect(loseRes.state.text).toBe('@#p1因@#p2的能力失去了@投毒者的能力')

    const loseOwnRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p1' },
        {
          type: 'PICK_PLAYER_ACTION',
          action: { id: 'gain-ability', label: '获得 / 失去能力', tag: '通用' },
        },
        { type: 'SET_ABILITY_MODE', mode: 'lose' },
        { type: 'PICK_LOSE_ABILITY_SPECIAL', kind: 'own' },
      ],
      ctx,
    )
    expect(loseOwnRes.state.text).toBe('@#p1失去了自身能力')
  })

  it('opens player picker for Widow N1 chained quick action and guards stale isStatic flags', () => {
    const ctx = makeCtx()
    const widowWiki = WIKI_ROLE_INDEX.roles.find((r) => r.id === 'widow')
    if (!widowWiki) throw new Error('Missing widow wiki role')
    const widowRep = inferAbilitySuggestionReport(
      {
        id: widowWiki.id,
        name: widowWiki.name,
        ability: widowWiki.ability,
      },
      { phaseKind: 'night', phaseIndex: 1, actorDead: false, locale: 'zh-CN' },
    )
    const chainSug = widowRep.primarySuggestions.find(
      (s) => s.id === 'curated-widow-grimoire-poison',
    )
    const informSug = widowRep.primarySuggestions.find(
      (s) => s.id === 'curated-widow-inform-good',
    )
    if (!chainSug || !informSug) throw new Error('Missing Widow suggestions')

    // 1. Clicking chained Grimoire + poison opens custom-quick-action picker instead of committing
    const openChain = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p1' },
        { type: 'APPLY_ABILITY_SUGGESTION', suggestion: chainSug },
      ],
      ctx,
    )
    expect(openChain.commitEvent).toBeUndefined()
    expect(openChain.state.recordPicker).toBe('custom-quick-action')
    expect(openChain.state.pending.pendingCustomQuickAction?.statusEffect).toEqual({
      target: 'target',
      kind: 'poisoned',
    })
    expect(openChain.state.pending.customQuickActionSyncStatus).toBe(true)

    // 2. Picking p2 and confirming commits full text and poisoned status patch
    const committedChain = runSteps(
      openChain.state,
      [
        { type: 'SET_CUSTOM_QUICK_ACTION_VALUE', key: 'target', value: 'p2' },
        { type: 'CONFIRM_CUSTOM_QUICK_ACTION', commitDirectly: true },
      ],
      ctx,
    )
    expect(committedChain.commitEvent?.text).toBe(
      '@#p1查看了魔典并选择了@#p2，@#p2中毒了。',
    )
    expect(committedChain.commitEvent?.statusApply).toEqual([
      { playerId: 'p2', statusId: 'poisoned', op: 'add' },
    ])

    // 3. Widow inform good opens picker and commits on single-tap selection
    const informRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p1' },
        { type: 'APPLY_ABILITY_SUGGESTION', suggestion: informSug },
      ],
      ctx,
    )
    expect(informRes.commitEvent).toBeUndefined()
    expect(informRes.state.recordPicker).toBe('custom-quick-action')
    const informDone = runSteps(
      informRes.state,
      [
        {
          type: 'SET_CUSTOM_QUICK_ACTION_VALUE',
          key: 'target',
          value: 'p2',
          autoCommitIfSingleSlot: true,
        },
      ],
      ctx,
    )
    expect(informDone.commitEvent?.text).toBe(
      '@#p2得知了@寡妇在场（放置「得知」标记）。',
    )

    // 4. Defense-in-depth: stale isStatic=true with {target} still opens picker
    const staleStatic: AbilitySuggestion = {
      id: 'stale-static-target',
      label: '错误静态标记测试',
      hint: '',
      icon: 'choose',
      action: {
        kind: 'custom-quick-action',
        actionId: 'stale-static-target',
        label: '错误静态标记测试',
        template: '{actor}选择了{target:目标玩家}',
        isStatic: true,
      },
    }
    const staleRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p1' },
        { type: 'APPLY_ABILITY_SUGGESTION', suggestion: staleStatic },
      ],
      ctx,
    )
    expect(staleRes.commitEvent).toBeUndefined()
    expect(staleRes.state.recordPicker).toBe('custom-quick-action')
  })

  it('commits No Dashii setup quick action with poisoned status patches on confirm and autoCommit close', () => {
    const base = createTestMatch()
    const match: Match = {
      ...base,
      script: {
        ...base.script,
        roles: [
          ...base.script.roles,
          {
            id: 'nodashii',
            name: '诺-达鲺',
            faction: 'demon',
            source: 'official',
            ability: '每个夜晚*，你要选择一名玩家：他死亡。与你邻近的两名镇民中毒。',
          },
        ],
      },
      players: [
        { id: 'p1', seatIndex: 0, name: '1号', roleId: 'nodashii' },
        { id: 'p2', seatIndex: 1, name: '2号', roleId: 'washerwoman' },
        { id: 'p3', seatIndex: 2, name: '3号', roleId: 'fortuneteller' },
        { id: 'p4', seatIndex: 3, name: '4号', roleId: 'poisoner' },
      ],
    }
    const ctx = makeCtx(match)
    const ndRole = match.script.roles.find((r) => r.id === 'nodashii')!
    const ndSetup = inferAbilitySuggestionReport(ndRole, {
      phaseKind: 'setup',
      phaseIndex: 0,
    }).primarySuggestions.find(
      (s) => s.id === 'curated-nodashii-poison-neighbors',
    )!
    expect(ndSetup).toBeDefined()

    const openState = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'setup', playerId: 'p1' },
        { type: 'APPLY_ABILITY_SUGGESTION', suggestion: ndSetup },
        { type: 'SET_CUSTOM_QUICK_ACTION_VALUE', key: 'target:1', value: 'p2' },
        { type: 'SET_CUSTOM_QUICK_ACTION_VALUE', key: 'target:2', value: 'p3' },
      ],
      ctx,
    ).state

    // 1. Explicit confirm commits full text, targets, custom action ID, and poisoned patches
    const confirmed = reduceRecordComposer(
      openState,
      { type: 'CONFIRM_CUSTOM_QUICK_ACTION', commitDirectly: true },
      ctx,
    )
    expect(confirmed.state.session).toBeNull()
    expect(confirmed.commitEvent?.text).toBe(
      '受@#p1能力影响，邻近的两名镇民@#p2和@#p3开局中毒。',
    )
    expect(confirmed.commitEvent?.targetPlayerIds).toEqual(['p2', 'p3'])
    expect(confirmed.commitEvent?.statusApply).toEqual([
      { playerId: 'p2', statusId: 'poisoned', op: 'add' },
      { playerId: 'p3', statusId: 'poisoned', op: 'add' },
    ])
    expect(confirmed.commitEvent?.payload?.customQuickActionIds).toEqual([
      'curated-nodashii-poison-neighbors',
    ])

    // 2. CLOSE_COMPOSER with autoCommit (create mode) preserves status patches & targets
    const autoCommitted = reduceRecordComposer(
      openState,
      { type: 'CLOSE_COMPOSER', autoCommit: true },
      ctx,
    )
    expect(autoCommitted.state.session).toBeNull()
    expect(autoCommitted.commitEvent?.targetPlayerIds).toEqual(['p2', 'p3'])
    expect(autoCommitted.commitEvent?.statusApply).toEqual([
      { playerId: 'p2', statusId: 'poisoned', op: 'add' },
      { playerId: 'p3', statusId: 'poisoned', op: 'add' },
    ])
    expect(autoCommitted.commitEvent?.payload?.customQuickActionIds).toEqual([
      'curated-nodashii-poison-neighbors',
    ])

    // 3. CLOSE_COMPOSER with autoCommit (edit mode) preserves status patches & targets
    const editState: RecordComposerState = {
      ...openState,
      session: {
        ...openState.session!,
        editingEventId: 'ev-edit-nd',
        editingOriginal: {
          phaseId: 'setup',
          text: '旧文本',
          imagesCount: 0,
        },
      },
      editDirty: true,
    }
    const autoUpdated = reduceRecordComposer(
      editState,
      { type: 'CLOSE_COMPOSER', autoCommit: true },
      ctx,
    )
    expect(autoUpdated.state.session).toBeNull()
    expect(autoUpdated.updateEvent?.eventId).toBe('ev-edit-nd')
    expect(autoUpdated.updateEvent?.patch.targetPlayerIds).toEqual(['p2', 'p3'])
    expect(autoUpdated.updateEvent?.patch.statusApply).toEqual([
      { playerId: 'p2', statusId: 'poisoned', op: 'add' },
      { playerId: 'p3', statusId: 'poisoned', op: 'add' },
    ])
    expect(
      autoUpdated.updateEvent?.patch.payload?.customQuickActionIds,
    ).toEqual(['curated-nodashii-poison-neighbors'])
  })

  it('auto-commits Fortune Teller Red Herring and Lycanthrope Faux Paw directly without "选择了"', () => {
    const baseMatch = createTestMatch()
    const match: Match = {
      ...baseMatch,
      script: {
        ...baseMatch.script,
        roles: [
          ...baseMatch.script.roles,
          {
            id: 'lycanthrope',
            name: '半兽人',
            faction: 'townsfolk',
            source: 'official',
            ability: '每个夜晚*，你要选择一名存活玩家：如果他是善良的，他死亡，并且当晚恶魔不会造成死亡。会有一名善良玩家始终被当作邪恶阵营。',
          },
        ],
      },
      players: [
        { id: 'p1', seatIndex: 0, name: '1号', roleId: 'fortuneteller' },
        { id: 'p2', seatIndex: 1, name: '2号', roleId: 'lycanthrope' },
        { id: 'p3', seatIndex: 2, name: '3号', roleId: 'washerwoman' },
      ],
    }
    const ctx = makeCtx(match)

    const ftRole = match.script.roles.find((r) => r.id === 'fortuneteller')!
    const ftSetup = inferAbilitySuggestionReport(ftRole, {
      phaseKind: 'setup',
      phaseIndex: 0,
    }).primarySuggestions.find((s) => s.id === 'curated-ft-red-herring')!
    expect(ftSetup).toBeDefined()

    const ftCommitted = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'setup', playerId: 'p1' },
        { type: 'APPLY_ABILITY_SUGGESTION', suggestion: ftSetup },
        {
          type: 'SET_CUSTOM_QUICK_ACTION_VALUE',
          key: 'target',
          value: 'p3',
          autoCommitIfSingleSlot: true,
        },
      ],
      ctx,
    )
    expect(ftCommitted.state.session).toBeNull()
    expect(ftCommitted.commitEvent?.text).toBe('@#p3是@#p1的「干扰项」。')
    expect(ftCommitted.commitEvent?.actorPlayerIds).toEqual(['p1'])
    expect(ftCommitted.commitEvent?.targetPlayerIds).toEqual(['p3'])

    const lycRole = match.script.roles.find((r) => r.id === 'lycanthrope')!
    const lycSetup = inferAbilitySuggestionReport(lycRole, {
      phaseKind: 'setup',
      phaseIndex: 0,
    }).primarySuggestions.find((s) => s.id === 'curated-lycanthrope-faux-paw')!
    expect(lycSetup).toBeDefined()

    const lycCommitted = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'setup', playerId: 'p2' },
        { type: 'APPLY_ABILITY_SUGGESTION', suggestion: lycSetup },
        {
          type: 'SET_CUSTOM_QUICK_ACTION_VALUE',
          key: 'target',
          value: 'p3',
          autoCommitIfSingleSlot: true,
        },
      ],
      ctx,
    )
    expect(lycCommitted.state.session).toBeNull()
    expect(lycCommitted.commitEvent?.text).toBe('@#p3是@#p2的「失足」。')
    expect(lycCommitted.commitEvent?.actorPlayerIds).toEqual(['p2'])
    expect(lycCommitted.commitEvent?.targetPlayerIds).toEqual(['p3'])
  })

  it('auto-commits Pixie Role Model directly in 1 click', () => {
    const baseMatch = createTestMatch()
    const match: Match = {
      ...baseMatch,
      script: {
        ...baseMatch.script,
        roles: [
          ...baseMatch.script.roles,
          {
            id: 'pixie',
            name: '小精灵',
            faction: 'townsfolk',
            source: 'official',
            ability: '在你的首个夜晚，你会得知一个在场的镇民角色。如果你“疯狂”地证明自己是该角色，当他死亡时你获得该角色的能力。',
          },
        ],
      },
      players: [
        { id: 'p1', seatIndex: 0, name: '1号', roleId: 'pixie' },
        { id: 'p2', seatIndex: 1, name: '2号', roleId: 'imp' },
        { id: 'p3', seatIndex: 2, name: '3号', roleId: 'washerwoman' },
      ],
    }
    const ctx = makeCtx(match)
    const pixieRole = match.script.roles.find((r) => r.id === 'pixie')!
    const pixieSetup = inferAbilitySuggestionReport(pixieRole, {
      phaseKind: 'setup',
      phaseIndex: 0,
    }).primarySuggestions.find((s) => s.id === 'curated-pixie-role-model')!
    expect(pixieSetup).toBeDefined()

    const committed = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'setup', playerId: 'p1' },
        { type: 'APPLY_ABILITY_SUGGESTION', suggestion: pixieSetup },
        {
          type: 'SET_CUSTOM_QUICK_ACTION_VALUE',
          key: 'target',
          value: 'p3',
          autoCommitIfSingleSlot: true,
        },
      ],
      ctx,
    )
    expect(committed.state.session).toBeNull()
    expect(committed.commitEvent?.text).toBe('@#p3是@#p1的「榜样」。')
    expect(committed.commitEvent?.actorPlayerIds).toEqual(['p1'])
    expect(committed.commitEvent?.targetPlayerIds).toEqual(['p3'])
  })

  it('supports storyteller using a role ability directly, via quick suggestion, and navigating back', () => {
    const match = createTestMatch()
    const ctx = makeCtx(match)
    const ftRole = match.script.roles.find((r) => r.id === 'fortuneteller')!
    const useAbilityAction = GROUP_SUB_ACTIONS.storyteller.find(
      (a) => a.id === 'st-use-role-ability',
    )!

    // 1. Direct commit from storyteller role ability screen
    const directRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p1' },
        { type: 'SWITCH_TO_ROOT_PICKER' },
        { type: 'OPEN_GROUP_PICKER', groupId: 'storyteller' },
        { type: 'PICK_GROUP_SUB_ACTION', action: useAbilityAction },
        { type: 'PICK_GROUP_ROLE', role: ftRole },
        { type: 'CONFIRM_STORYTELLER_USE_ROLE_ABILITY', commitDirectly: true },
      ],
      ctx,
    )
    expect(directRes.state.session).toBeNull()
    expect(directRes.commitEvent?.text).toBe('说书人使用了@占卜师的能力。')
    expect(directRes.commitEvent?.actorPlayerIds ?? []).toEqual([])

    // 2. Back navigation: change role and return to storyteller menu
    const changeRoleBack = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_GROUP_PICKER', groupId: 'storyteller' },
        { type: 'PICK_GROUP_SUB_ACTION', action: useAbilityAction },
        { type: 'PICK_GROUP_ROLE', role: ftRole },
        {
          type: 'NAVIGATE_BACK',
          target: 'group-storyteller-ability-change-role',
        },
      ],
      ctx,
    )
    expect(changeRoleBack.state.recordPicker).toBe('group-role-picker')
    expect(changeRoleBack.state.pending.pendingStorytellerAbilityRoleId).toBeNull()

    const menuBack = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_GROUP_PICKER', groupId: 'storyteller' },
        { type: 'PICK_GROUP_SUB_ACTION', action: useAbilityAction },
        { type: 'PICK_GROUP_ROLE', role: ftRole },
        { type: 'NAVIGATE_BACK', target: 'group-from-storyteller-ability' },
      ],
      ctx,
    )
    expect(menuBack.state.recordPicker).toBe('group-menu')
    expect(menuBack.state.pending.pendingStorytellerAbilityRoleId).toBeNull()
    expect(menuBack.state.pending.pendingGroupActionId).toBeNull()

    // 3. Applying a role suggestion (e.g. Poisoner poisoning p1) preserves storyteller actor and statusApply
    const poisonerRole = match.script.roles.find((r) => r.id === 'poisoner')!
    const poisonReport = inferAbilitySuggestionReport(poisonerRole, {
      phaseKind: 'night',
      phaseIndex: 1,
    })
    const poisonSuggestion = poisonReport.primarySuggestions.find(
      (s) => s.action.kind === 'choose-players',
    )!
    expect(poisonSuggestion).toBeDefined()

    const abilityRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'OPEN_PLAYER_DIRECT', phaseId: 'n1', playerId: 'p2' },
        { type: 'SWITCH_TO_ROOT_PICKER' },
        { type: 'OPEN_GROUP_PICKER', groupId: 'storyteller' },
        { type: 'PICK_GROUP_SUB_ACTION', action: useAbilityAction },
        { type: 'PICK_GROUP_ROLE', role: poisonerRole },
        { type: 'APPLY_ABILITY_SUGGESTION', suggestion: poisonSuggestion },
        { type: 'TOGGLE_CHOOSE_PLAYER', playerId: 'p1' },
        { type: 'CONFIRM_CHOOSE_PLAYERS', commitDirectly: true },
      ],
      ctx,
    )
    expect(abilityRes.state.session).toBeNull()
    expect(abilityRes.commitEvent?.actorPlayerIds ?? []).toEqual([])
    expect(abilityRes.commitEvent?.text).toContain('说书人（使用@投毒者的能力）')
    expect(abilityRes.commitEvent?.text).toContain('@#p1')
    expect(abilityRes.commitEvent?.text).toContain('@#p1中毒了')
  })

  it('supports split nomination open (player & storyteller), session speech/dialogue, and independent vote close (#5)', () => {
    const ctx = makeCtx()
    const nomAction = PLAYER_RECORD_ACTIONS.find(
      (a) => a.id === 'nominate-execute',
    )!
    const target = ctx.match.players[2]! // p3

    // 1. Open split nomination against player target -> immediate commit with nominationSession
    const openPlayer = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'd1' },
        { type: 'PICK_PLAYER_ACTION', action: nomAction },
        { type: 'START_NOMINATE_SPLIT' },
        { type: 'PICK_NOMINATE_TARGET', target, sessionId: 'nom-test-1' },
      ],
      ctx,
    )
    expect(openPlayer.state.session).toBeNull()
    expect(openPlayer.commitEvent?.text).toBe('@#p1提名了@#p3。')
    expect(openPlayer.commitEvent?.actorPlayerIds).toEqual(['p1'])
    expect(openPlayer.commitEvent?.targetPlayerIds).toEqual(['p3'])
    expect(openPlayer.commitEvent?.payload?.nominationSession).toEqual({
      id: 'nom-test-1',
      nominatorId: 'p1',
      targetId: 'p3',
      status: 'open',
    })

    // 2. Open split nomination against Storyteller
    const openSt = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p2', defaultPhaseId: 'd1' },
        { type: 'PICK_PLAYER_ACTION', action: nomAction },
        { type: 'START_NOMINATE_SPLIT' },
        { type: 'PICK_NOMINATE_SPLIT_STORYTELLER', sessionId: 'nom-st-1' },
      ],
      ctx,
    )
    expect(openSt.commitEvent?.text).toBe('@#p2提名了说书人。')
    expect(openSt.commitEvent?.payload?.nominationSession).toEqual({
      id: 'nom-st-1',
      nominatorId: 'p2',
      targetStoryteller: true,
      status: 'open',
    })

    const sessionRecord = {
      id: 'nom-test-1',
      nominatorId: 'p1',
      targetId: 'p3',
      status: 'open' as const,
      eventId: 'ev-open-1',
      phaseId: 'd1',
    }

    // 3. Nominator speech prefill + commit carries nominationSessionId
    const nomSpeech = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        {
          type: 'OPEN_NOMINATION_SESSION_SPEECH',
          phaseId: 'd1',
          session: sessionRecord,
          speaker: 'nominator',
        },
      ],
      ctx,
    )
    expect(nomSpeech.state.recordPicker).toBe('ready')
    expect(nomSpeech.state.editingRawText).toBe(true)
    expect(nomSpeech.state.text).toBe('@#p1 发言：')
    const nomSpeechCommit = runSteps(
      nomSpeech.state,
      [
        { type: 'SET_TEXT', text: '@#p1 发言：他首夜信息矛盾' },
        { type: 'COMMIT_RECORD' },
      ],
      ctx,
    )
    expect(nomSpeechCommit.commitEvent?.text).toBe('@#p1 发言：他首夜信息矛盾。')
    expect(nomSpeechCommit.commitEvent?.payload?.nominationSessionId).toBe(
      'nom-test-1',
    )

    // 4. Nominee speech prefill
    const defSpeech = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        {
          type: 'OPEN_NOMINATION_SESSION_SPEECH',
          phaseId: 'd1',
          session: sessionRecord,
          speaker: 'nominee',
        },
      ],
      ctx,
    )
    expect(defSpeech.state.text).toBe('@#p3 发言：')

    // 5. Dialogue/note entry attaches nominationSessionId in custom mode
    const dialogue = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        {
          type: 'OPEN_NOMINATION_SESSION_DIALOGUE',
          phaseId: 'd1',
          session: sessionRecord,
        },
        { type: 'SET_TEXT', text: '场上多人对跳洗衣妇' },
        { type: 'SUBMIT_COMPOSER' },
      ],
      ctx,
    )
    expect(dialogue.commitEvent?.text).toBe('场上多人对跳洗衣妇。')
    expect(dialogue.commitEvent?.payload?.nominationSessionId).toBe('nom-test-1')

    // 6. Close session & count votes -> emits nominationVote + compatible voteRecords
    const voteOpen = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        {
          type: 'OPEN_NOMINATION_SESSION_VOTE',
          phaseId: 'd1',
          session: sessionRecord,
        },
        { type: 'SET_NOMINATE_VOTER_MODE', mode: 'show' },
        { type: 'TOGGLE_NOMINATE_VOTER', playerId: 'p1' },
        { type: 'TOGGLE_NOMINATE_VOTER', playerId: 'p2' },
        { type: 'TOGGLE_NOMINATE_VOTER', playerId: 'p4' },
      ],
      ctx,
    )
    expect(voteOpen.state.recordPicker).toBe('nominate-votes')
    expect(computeLiveStepPreview(voteOpen.state, ctx)?.snippet).toBe(
      '@#p1提名@#p3投票结果：3票（投票：@#p1、@#p2、@#p4）',
    )

    const voteDone = reduceRecordComposer(
      voteOpen.state,
      { type: 'CONFIRM_NOMINATE_VOTES', commitDirectly: true },
      ctx,
    )
    expect(voteDone.state.session).toBeNull()
    expect(voteDone.commitEvent?.text).toBe(
      '@#p1提名@#p3投票结果：3票（投票：@#p1、@#p2、@#p4）。',
    )
    expect(voteDone.commitEvent?.payload?.nominationSessionId).toBe('nom-test-1')
    expect(voteDone.commitEvent?.payload?.nominationVote).toEqual({
      sessionId: 'nom-test-1',
      nominatorId: 'p1',
      targetId: 'p3',
      voteCount: 3,
    })
    expect(voteDone.commitEvent?.payload?.voteRecords).toEqual([
      {
        voterIds: ['p1', 'p2', 'p4'],
        nomineeId: 'p3',
        votes: 3,
        hiddenInText: false,
        sessionId: 'nom-test-1',
      },
    ])
  })

  it('supports isolated proxy reports (role-only and player+role), quick faction/alignment claims, and direct claimed learn (#6)', () => {
    const match = createTestMatch()
    match.script.roles.push(
      { id: 'towncrier', name: '城镇公告员', faction: 'townsfolk', source: 'official' },
      { id: 'empath', name: '共情者', faction: 'townsfolk', source: 'official' },
    )
    const ctx = makeCtx(match)
    const townCrier = match.script.roles.find((r) => r.id === 'towncrier')!
    const empath = match.script.roles.find((r) => r.id === 'empath')!
    const poisoner = match.script.roles.find((r) => r.id === 'poisoner')!

    // 1. Proxy report without target player (role-only)
    const proxyRoleOnly = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'd1' },
        { type: 'OPEN_PROXY_REPORT' },
        { type: 'PICK_PROXY_ROLE', role: townCrier },
        {
          type: 'OPEN_PROXY_UNIVERSAL_ACTION',
          actionId: 'learn',
          learnOptionId: 'learn-yes-no',
        },
        { type: 'PICK_LEARN_YES_NO', yesNo: 'yes' },
        { type: 'COMMIT_RECORD' },
      ],
      ctx,
    )
    expect(proxyRoleOnly.commitEvent?.text).toBe(
      '@#p1【代报】@@towncrier得知了：「是」。',
    )
    expect(proxyRoleOnly.commitEvent?.statusApply).toBeUndefined()

    // 2. Proxy report with specific target player
    const proxyWithTarget = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'd1' },
        { type: 'OPEN_PROXY_REPORT' },
        { type: 'SET_PROXY_TARGET_PLAYER', playerId: 'p3' },
        { type: 'PICK_PROXY_ROLE', role: empath },
        {
          type: 'OPEN_PROXY_UNIVERSAL_ACTION',
          actionId: 'learn',
          learnOptionId: 'learn-number',
        },
        { type: 'SET_LEARN_NUMBER_VALUE', value: '1' },
        { type: 'CONFIRM_LEARN_NUMBER', commitDirectly: true },
      ],
      ctx,
    )
    expect(proxyWithTarget.commitEvent?.text).toBe(
      '@#p1【代报】@#p3（@@empath）得知了一个数字：1。',
    )

    // 3. Proxy ability suggestion strips side effects (Poisoner proxy does not poison target)
    const poisonSuggestion: AbilitySuggestion = {
      id: 'proxy-poison',
      label: '选择目标投毒',
      hint: '',
      icon: 'choose',
      action: {
        kind: 'choose-players',
        followUp: { kind: 'target-poisoned' },
      },
    }
    const proxyIsolated = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'd1' },
        { type: 'OPEN_PROXY_REPORT' },
        { type: 'PICK_PROXY_ROLE', role: poisoner },
        { type: 'APPLY_PROXY_ABILITY_SUGGESTION', suggestion: poisonSuggestion },
        { type: 'TOGGLE_CHOOSE_PLAYER', playerId: 'p2' },
        { type: 'CONFIRM_CHOOSE_PLAYERS', commitDirectly: true },
      ],
      ctx,
    )
    expect(proxyIsolated.commitEvent?.text).toBe(
      '@#p1【代报】@@poisoner选择了@#p2。',
    )
    expect(proxyIsolated.commitEvent?.text).not.toContain('中毒')

    // 4. Quick claim faction/alignment chip
    const claimAction = PLAYER_RECORD_ACTIONS.find((a) => a.id === 'claim-role')!
    const quickClaimRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'd1' },
        { type: 'PICK_PLAYER_ACTION', action: claimAction },
        { type: 'PICK_CLAIM_FACTION_OR_ALIGNMENT', kind: 'townsfolk' },
        { type: 'COMMIT_RECORD' },
      ],
      ctx,
    )
    expect(quickClaimRes.commitEvent?.text).toBe('@#p1【声称】自己是镇民。')

    const quickGoodRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p2', defaultPhaseId: 'd1' },
        { type: 'PICK_PLAYER_ACTION', action: claimAction },
        { type: 'PICK_CLAIM_FACTION_OR_ALIGNMENT', kind: 'good' },
        { type: 'COMMIT_RECORD' },
      ],
      ctx,
    )
    expect(quickGoodRes.commitEvent?.text).toBe('@#p2【声称】自己是善良阵营。')

    // 5. Direct「【声称】得知 xx」from claim-role-picker without choosing a specific role
    const directClaimLearn = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'd1' },
        { type: 'PICK_PLAYER_ACTION', action: claimAction },
        { type: 'OPEN_CLAIM_DIRECT_LEARN' },
        {
          type: 'PICK_LEARN_OPTION',
          option: LEARN_OPTIONS.find((o) => o.id === 'learn-yes-no')!,
        },
        { type: 'PICK_LEARN_YES_NO', yesNo: 'no' },
        { type: 'COMMIT_RECORD' },
      ],
      ctx,
    )
    expect(directClaimLearn.commitEvent?.text).toBe('@#p1【声称】得知了：「否」。')
  })

  it('supports fake-dead and living-corpse death menu options with optional cause attribution (#3)', () => {
    const ctx = makeCtx()
    const deathAction = PLAYER_RECORD_ACTIONS.find(
      (a) => a.id === 'death-revive',
    )!

    const fakeDeadRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p4', defaultPhaseId: 'd1' },
        { type: 'PICK_PLAYER_ACTION', action: deathAction },
        { type: 'PICK_SPECIAL_DEATH_STATE', stateKind: 'fake-dead' },
        { type: 'COMMIT_RECORD' },
      ],
      ctx,
    )
    expect(fakeDeadRes.commitEvent?.text).toBe('@#p4假死了。')

    const livingCorpseRes = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p4', defaultPhaseId: 'd1' },
        { type: 'PICK_PLAYER_ACTION', action: deathAction },
        { type: 'SET_CAUSE_PLAYER_ID', playerId: 'p3' },
        { type: 'PICK_SPECIAL_DEATH_STATE', stateKind: 'living-corpse' },
        { type: 'COMMIT_RECORD' },
      ],
      ctx,
    )
    expect(livingCorpseRes.commitEvent?.text).toBe(
      '@#p4因@#p3的能力而进入了活尸状态。',
    )
  })
})
