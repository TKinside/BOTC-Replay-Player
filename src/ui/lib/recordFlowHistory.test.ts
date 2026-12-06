import { describe, expect, it } from 'vitest'
import {
  EMPTY_RECORD_STEP_PENDING,
  popRecordFlowSnapshot,
  pushRecordFlowSnapshot,
  resolveEntryPlayerOnSeatClick,
  resolveRecordHomeTarget,
  resolveSelectedPhaseId,
  syncSelectedPhaseAfterListChange,
  type RecordFlowSnapshot,
} from './recordFlowHistory'

describe('recordFlowHistory stack', () => {
  it('returns null when popping an empty stack', () => {
    expect(popRecordFlowSnapshot([])).toBeNull()
  })

  it('pushes and pops multi-step snapshots without mutating prior entries', () => {
    const firstPending = {
      ...EMPTY_RECORD_STEP_PENDING,
      pendingPlayerId: 'p1',
    }
    const secondPending = {
      ...EMPTY_RECORD_STEP_PENDING,
      pendingPlayerId: 'p1',
      pendingMadOptionId: 'mad-about-role' as const,
      roleChangeQuery: '洗',
    }

    let stack: RecordFlowSnapshot[] = []
    stack = pushRecordFlowSnapshot(stack, {
      prevText: '',
      prevDraftIcons: [],
      picker: 'status-anomaly',
      pending: firstPending,
    })
    stack = pushRecordFlowSnapshot(stack, {
      prevText: '@#p1中毒了',
      prevDraftIcons: ['poison-drunk'],
      picker: 'mad-role',
      pending: secondPending,
    })

    // Mutating original objects must not corrupt stored snapshots.
    secondPending.roleChangeQuery = 'changed'

    const poppedSecond = popRecordFlowSnapshot(stack)
    expect(poppedSecond).not.toBeNull()
    expect(poppedSecond!.snapshot.prevText).toBe('@#p1中毒了')
    expect(poppedSecond!.snapshot.prevDraftIcons).toEqual(['poison-drunk'])
    expect(poppedSecond!.snapshot.picker).toBe('mad-role')
    expect(poppedSecond!.snapshot.pending.roleChangeQuery).toBe('洗')
    expect(poppedSecond!.rest).toHaveLength(1)

    const poppedFirst = popRecordFlowSnapshot(poppedSecond!.rest)
    expect(poppedFirst).not.toBeNull()
    expect(poppedFirst!.snapshot.prevText).toBe('')
    expect(poppedFirst!.snapshot.prevDraftIcons).toEqual([])
    expect(poppedFirst!.snapshot.picker).toBe('status-anomaly')
    expect(poppedFirst!.snapshot.pending.pendingPlayerId).toBe('p1')
    expect(poppedFirst!.rest).toEqual([])
  })

  it('clones group multi-role arrays defensively', () => {
    const roleIds = ['imp', 'poisoner']
    const stack = pushRecordFlowSnapshot([], {
      prevText: '',
      prevDraftIcons: [],
      picker: 'group-multi-role-picker',
      pending: {
        ...EMPTY_RECORD_STEP_PENDING,
        pendingGroupId: 'demons',
        pendingGroupActionId: 'demon-bluffs',
        pendingGroupRoleIds: roleIds,
      },
    })
    roleIds.push('spy')
    const popped = popRecordFlowSnapshot(stack)
    expect(popped?.snapshot.pending.pendingGroupRoleIds).toEqual([
      'imp',
      'poisoner',
    ])
  })

  it('clones nomination voter, today-votes, and choose/learn multi-select arrays defensively', () => {
    const voters = ['p1', 'p2']
    const choosePlayers = ['p2']
    const learnPlayers = ['p1', 'p3']
    const learnRoles = ['imp']
    const todayAuto = ['p1']
    const todaySelected = ['p1', 'p2']
    const stack = pushRecordFlowSnapshot([], {
      prevText: '',
      prevDraftIcons: [],
      picker: 'nominate-votes',
      pending: {
        ...EMPTY_RECORD_STEP_PENDING,
        nominateVoterMode: 'stats-only',
        nominateVoterIds: voters,
        choosePlayerIds: choosePlayers,
        learnPlayerIds: learnPlayers,
        learnRoleIds: learnRoles,
        todayVotesAutoIds: todayAuto,
        todayVotesSelectedIds: todaySelected,
      },
    })
    voters.push('p3')
    choosePlayers.push('p4')
    learnPlayers.pop()
    learnRoles.push('drunk')
    todayAuto.push('p4')
    todaySelected.pop()
    const popped = popRecordFlowSnapshot(stack)
    expect(popped?.snapshot.pending.nominateVoterMode).toBe('stats-only')
    expect(popped?.snapshot.pending.nominateVoterIds).toEqual(['p1', 'p2'])
    expect(popped?.snapshot.pending.choosePlayerIds).toEqual(['p2'])
    expect(popped?.snapshot.pending.learnPlayerIds).toEqual(['p1', 'p3'])
    expect(popped?.snapshot.pending.learnRoleIds).toEqual(['imp'])
    expect(popped?.snapshot.pending.todayVotesAutoIds).toEqual(['p1'])
    expect(popped?.snapshot.pending.todayVotesSelectedIds).toEqual(['p1', 'p2'])
  })
})

describe('resolveRecordHomeTarget', () => {
  it('returns player menu when opened for a single player who exists', () => {
    expect(resolveRecordHomeTarget('p1', ['p1', 'p2'])).toEqual({
      picker: 'player',
      playerId: 'p1',
    })
  })

  it('returns root menu when opened from phase 添加记录', () => {
    expect(resolveRecordHomeTarget(undefined, ['p1', 'p2'])).toEqual({
      picker: 'root',
      playerId: null,
    })
  })

  it('falls back to root when entry player no longer exists', () => {
    expect(resolveRecordHomeTarget('removed', ['p1', 'p2'])).toEqual({
      picker: 'root',
      playerId: null,
    })
  })
})

describe('resolveEntryPlayerOnSeatClick', () => {
  it('switches single-player context when clicking another seat on an empty draft', () => {
    expect(
      resolveEntryPlayerOnSeatClick({
        currentEntryPlayerId: 'p1',
        draftText: '',
        historyLength: 0,
        clickedPlayerId: 'p2',
      }),
    ).toBe('p2')
  })

  it('preserves original entry player when appending another player to an existing draft', () => {
    expect(
      resolveEntryPlayerOnSeatClick({
        currentEntryPlayerId: 'p1',
        draftText: '@#p1中毒了',
        historyLength: 1,
        clickedPlayerId: 'p2',
      }),
    ).toBe('p1')
  })

  it('stays in global/root mode when opened from phase 添加记录', () => {
    expect(
      resolveEntryPlayerOnSeatClick({
        currentEntryPlayerId: undefined,
        draftText: '',
        historyLength: 0,
        clickedPlayerId: 'p2',
      }),
    ).toBeUndefined()
  })
})

describe('resolveSelectedPhaseId', () => {
  const phases = [{ id: 'setup' }, { id: 'night-1' }, { id: 'day-1' }]

  it('keeps an explicitly selected phase when it exists', () => {
    expect(resolveSelectedPhaseId('night-1', phases)).toBe('night-1')
  })

  it('defaults to the last phase when nothing is selected or selected phase was removed', () => {
    expect(resolveSelectedPhaseId(null, phases)).toBe('day-1')
    expect(resolveSelectedPhaseId(undefined, phases)).toBe('day-1')
    expect(resolveSelectedPhaseId('deleted-phase', phases)).toBe('day-1')
  })

  it('returns undefined when there are no phases', () => {
    expect(resolveSelectedPhaseId('setup', [])).toBeUndefined()
  })
})

describe('syncSelectedPhaseAfterListChange', () => {
  it('auto-selects a newly appended phase when advancing', () => {
    expect(
      syncSelectedPhaseAfterListChange({
        currentSelectedPhaseId: 'setup',
        prevPhaseIds: ['setup', 'night-1'],
        nextPhaseIds: ['setup', 'night-1', 'day-1'],
      }),
    ).toBe('day-1')
  })

  it('preserves user selection when phase list did not append a new phase', () => {
    expect(
      syncSelectedPhaseAfterListChange({
        currentSelectedPhaseId: 'setup',
        prevPhaseIds: ['setup', 'night-1', 'day-1'],
        nextPhaseIds: ['setup', 'night-1', 'day-1'],
      }),
    ).toBe('setup')
  })

  it('preserves earlier selection when deleting the last phase, and falls back if selected phase was deleted', () => {
    expect(
      syncSelectedPhaseAfterListChange({
        currentSelectedPhaseId: 'setup',
        prevPhaseIds: ['setup', 'night-1', 'day-1'],
        nextPhaseIds: ['setup', 'night-1'],
      }),
    ).toBe('setup')

    expect(
      syncSelectedPhaseAfterListChange({
        currentSelectedPhaseId: 'day-1',
        prevPhaseIds: ['setup', 'night-1', 'day-1'],
        nextPhaseIds: ['setup', 'night-1'],
      }),
    ).toBe('night-1')
  })
})
