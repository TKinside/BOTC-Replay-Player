import { describe, expect, it } from 'vitest'
import type { Match } from '@/domain'
import {
  CUSTOM_ACTION_DEFAULT_COLOR,
  CUSTOM_ACTION_OPTION_ID,
} from '@/lib/customTextCompose'
import { derivePlayerTimeline } from '@/lib/playerTimeline'
import type { AbilitySuggestion } from '@/lib/abilitySuggestions'
import { GROUP_SUB_ACTIONS } from './groupRecordActions'
import {
  LEARN_OPTIONS,
  NOMINATE_EXECUTE_OPTIONS,
  PLAYER_RECORD_ACTIONS,
  ROLE_CHANGE_OPTIONS,
  STATUS_ANOMALY_OPTIONS,
} from './playerRecordActions'
import {
  computeLiveStepPreview,
  deriveSeatSelectionMode,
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
  for (const action of actions) {
    const res = reduceRecordComposer(state, action, ctx)
    state = res.state
    if (res.commitEvent) lastCommit = res.commitEvent
  }
  return { state, commitEvent: lastCommit }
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
        { type: 'SET_RECORD_NOMINATE_VOTERS', checked: true },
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
    expect(added.commitEvent?.text).toContain('@#p1被保护')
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
    expect(removed.commitEvent?.text).toContain('解除「被保护」状态')
    expect(removed.commitEvent?.statusApply).toEqual([
      { playerId: 'p1', statusId: 'custom:被保护', op: 'remove' },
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
    expect(res.commitEvent?.payload).toEqual({
      actionId: CUSTOM_ACTION_OPTION_ID,
      customActionText: '私聊了',
    })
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

  it('locks player custom view, inserts &player mentions, and restores returnRecordDraft', () => {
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

    // Seat click inserts &玩家引用 instead of switching entry player
    state = reduceRecordComposer(
      state,
      { type: 'SELECT_SEAT', playerId: 'p2' },
      ctx,
    ).state
    expect(state.text).toBe('&小果')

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
        { type: 'SET_TEXT', text: '与 &小果 互换信息' },
        { type: 'SUBMIT_COMPOSER' },
      ],
      ctx,
    )
    expect(submitted.commitEvent?.actorPlayerIds).toEqual(['p1'])
    expect(submitted.commitEvent?.text).toBe(
      '前置草稿，@#p1与 &小果 互换信息。',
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

  it('derives seat selection mode, picks candidates or dimmed seats, and cancels/switches mode cleanly', () => {
    const ctx = makeCtx()
    expect(deriveSeatSelectionMode(INITIAL_COMPOSER_STATE, ctx)).toBeNull()

    // Image mode disables seat selection
    const imgOpen = reduceRecordComposer(
      INITIAL_COMPOSER_STATE,
      { type: 'OPEN_COMPOSER', phaseId: 'n1', mode: 'image' },
      ctx,
    ).state
    expect(deriveSeatSelectionMode(imgOpen, ctx)).toBeNull()

    // SWITCH_MODE toggles off when clicking active mode & phase, switches cleanly otherwise
    const switchedToCustom = reduceRecordComposer(
      imgOpen,
      { type: 'SWITCH_MODE', phaseId: 'n1', mode: 'custom' },
      ctx,
    ).state
    expect(switchedToCustom.session?.mode).toBe('custom')
    expect(deriveSeatSelectionMode(switchedToCustom, ctx)?.selectionKind).toBe(
      'slot',
    )
    const toggledClosed = reduceRecordComposer(
      switchedToCustom,
      { type: 'SWITCH_MODE', phaseId: 'n1', mode: 'custom' },
      ctx,
    ).state
    expect(toggledClosed.session).toBeNull()

    // Nominate-target excludes actor from candidates but still accepts dimmed seat clicks
    const nominateAction = PLAYER_RECORD_ACTIONS.find(
      (a) => a.id === 'nominate-execute',
    )!
    const nomWithVotes = NOMINATE_EXECUTE_OPTIONS.find(
      (o) => o.id === 'nominate-player-with-votes',
    )!
    let nomState = runSteps(
      INITIAL_COMPOSER_STATE,
      [
        { type: 'SELECT_SEAT', playerId: 'p1', defaultPhaseId: 'd1' },
        { type: 'PICK_PLAYER_ACTION', action: nominateAction },
        { type: 'PICK_NOMINATE_EXECUTE_OPTION', option: nomWithVotes },
      ],
      ctx,
    ).state
    const nomMode = deriveSeatSelectionMode(nomState, ctx)
    expect(nomMode?.active).toBe(true)
    expect(nomMode?.selectionKind).toBe('single')
    expect(nomMode?.candidateIds).not.toContain('p1')
    expect(nomMode?.candidateIds).toContain('p2')

    // Cancelling returns to nominate-execute menu
    const afterCancelNom = reduceRecordComposer(
      nomState,
      { type: 'CANCEL_SEAT_SELECTION' },
      ctx,
    ).state
    expect(afterCancelNom.recordPicker).toBe('nominate-execute')

    // Dimmed self-seat is still accepted without restriction
    nomState = reduceRecordComposer(
      nomState,
      { type: 'PICK_SEAT_IN_MODE', playerId: 'p1' },
      ctx,
    ).state
    expect(nomState.recordPicker).toBe('nominate-votes')
    expect(nomState.pending.pendingNominateTargetId).toBe('p1')

    // Multi-select mode when recordNominateVoters is toggled on
    nomState = runSteps(
      nomState,
      [
        { type: 'SET_RECORD_NOMINATE_VOTERS', checked: true },
        { type: 'PICK_SEAT_IN_MODE', playerId: 'p2' },
        { type: 'PICK_SEAT_IN_MODE', playerId: 'p3' },
      ],
      ctx,
    ).state
    const voterMode = deriveSeatSelectionMode(nomState, ctx)
    expect(voterMode?.selectionKind).toBe('multi')
    expect(voterMode?.selectedIds).toEqual(['p2', 'p3'])

    // Cancel on nominate-votes closes voter checklist without leaving screen
    nomState = reduceRecordComposer(
      nomState,
      { type: 'CANCEL_SEAT_SELECTION' },
      ctx,
    ).state
    expect(nomState.pending.recordNominateVoters).toBe(false)
    expect(deriveSeatSelectionMode(nomState, ctx)).toBeNull()

    // SET_SESSION_PHASE updates phaseId
    const phaseChanged = reduceRecordComposer(
      nomState,
      { type: 'SET_SESSION_PHASE', phaseId: 'n1' },
      ctx,
    ).state
    expect(phaseChanged.session?.phaseId).toBe('n1')
  })
})
