import type { GroupEntityId } from './groupRecordActions'
import type {
  AlignmentChangeOptionId,
  DeathReviveCategoryId,
  DeathReviveOptionId,
  MadnessOptionId,
  NominateExecuteOptionId,
  PlayerRecordActionId,
  RoleChangeOptionId,
  StatusAnomalyOptionId,
} from './playerRecordActions'

export type RecordPicker =
  | 'root'
  | 'ready'
  | 'group-menu'
  | 'group-submenu'
  | 'group-player-target'
  | 'group-role-picker'
  | 'group-multi-role-picker'
  | 'global-announce-winner'
  | 'global-announce-winner-custom'
  | 'global-field-stats'
  | 'player'
  | 'nominate-execute'
  | 'nominate-target'
  | 'nominate-votes'
  | 'status-anomaly'
  | 'status-anomaly-custom'
  | 'death-revive'
  | 'death-revive-option'
  | 'death-revive-target'
  | 'role-change'
  | 'role-change-role'
  | 'role-change-alignment'
  | 'role-change-alignment-custom'
  | 'claim-role-picker'
  | 'claim-role-custom'
  | 'gain-ability-picker'
  | 'gain-ability-custom'
  | 'mad'
  | 'mad-role'
  | 'mad-target'
  | 'mad-custom'

export interface RecordStepPendingState {
  pendingPlayerId: string | null
  pendingGroupId: GroupEntityId | null
  pendingGroupParentActionId: string | null
  pendingGroupActionId: string | null
  pendingGroupTargetPlayerId: string | null
  pendingGroupRoleIds: string[]
  customWinnerText: string
  pendingNominateOptionId: NominateExecuteOptionId | null
  pendingNominateTargetId: string | null
  nominateVoteCount: string
  pendingStatusOptionId: StatusAnomalyOptionId | null
  customStatusText: string
  pendingDeathReviveCategoryId: DeathReviveCategoryId | null
  pendingDeathReviveOptionId: DeathReviveOptionId | null
  pendingRoleChangeOptionId: RoleChangeOptionId | null
  pendingRoleChangeRoleId: string | null
  roleChangeQuery: string
  pendingAlignmentOptionId: AlignmentChangeOptionId | null
  customAlignmentText: string
  customClaimText: string
  customAbilityText: string
  pendingMadOptionId: MadnessOptionId | null
  customMadText: string
}

export const EMPTY_RECORD_STEP_PENDING: RecordStepPendingState = {
  pendingPlayerId: null,
  pendingGroupId: null,
  pendingGroupParentActionId: null,
  pendingGroupActionId: null,
  pendingGroupTargetPlayerId: null,
  pendingGroupRoleIds: [],
  customWinnerText: '',
  pendingNominateOptionId: null,
  pendingNominateTargetId: null,
  nominateVoteCount: '0',
  pendingStatusOptionId: null,
  customStatusText: '',
  pendingDeathReviveCategoryId: null,
  pendingDeathReviveOptionId: null,
  pendingRoleChangeOptionId: null,
  pendingRoleChangeRoleId: null,
  roleChangeQuery: '',
  pendingAlignmentOptionId: null,
  customAlignmentText: '',
  customClaimText: '',
  customAbilityText: '',
  pendingMadOptionId: null,
  customMadText: '',
}

export interface RecordFlowSnapshot {
  /** Draft text immediately before this step appended a clause. */
  prevText: string
  /** Draft icons immediately before this step appended a clause. */
  prevDraftIcons: PlayerRecordActionId[]
  /** Picker screen active when the step was confirmed. */
  picker: RecordPicker
  /** Full pending state on that picker screen so returning restores it cleanly. */
  pending: RecordStepPendingState
}

export interface RecordHomeTarget {
  picker: 'player' | 'root'
  playerId: string | null
}

function clonePendingState(
  pending: RecordStepPendingState,
): RecordStepPendingState {
  return {
    ...pending,
    pendingGroupRoleIds: [...pending.pendingGroupRoleIds],
  }
}

export function pushRecordFlowSnapshot(
  stack: readonly RecordFlowSnapshot[],
  snapshot: RecordFlowSnapshot,
): RecordFlowSnapshot[] {
  return [
    ...stack,
    {
      prevText: snapshot.prevText,
      prevDraftIcons: [...snapshot.prevDraftIcons],
      picker: snapshot.picker,
      pending: clonePendingState(snapshot.pending),
    },
  ]
}

export function popRecordFlowSnapshot(
  stack: readonly RecordFlowSnapshot[],
): { snapshot: RecordFlowSnapshot; rest: RecordFlowSnapshot[] } | null {
  if (stack.length === 0) return null
  const top = stack[stack.length - 1]
  return {
    snapshot: {
      prevText: top.prevText,
      prevDraftIcons: [...top.prevDraftIcons],
      picker: top.picker,
      pending: clonePendingState(top.pending),
    },
    rest: stack.slice(0, -1),
  }
}

/**
 * Resolves the home screen for 「清空重选」 and 「继续追加」.
 * Single-player modal sessions stay scoped to that player's action menu;
 * phase-level 「添加记录」 sessions return to the group/global root screen.
 */
export function resolveRecordHomeTarget(
  entryPlayerId: string | undefined,
  availablePlayerIds: readonly string[],
): RecordHomeTarget {
  if (entryPlayerId && availablePlayerIds.includes(entryPlayerId)) {
    return { picker: 'player', playerId: entryPlayerId }
  }
  return { picker: 'root', playerId: null }
}

/**
 * Resolves the updated `entryPlayerId` when a user clicks a different seat on
 * the round table while a record composer is already open.
 */
export function resolveEntryPlayerOnSeatClick(input: {
  currentEntryPlayerId?: string
  draftText: string
  historyLength: number
  clickedPlayerId: string
}): string | undefined {
  const isFreshDraft =
    input.draftText.trim().length === 0 && input.historyLength === 0
  if (isFreshDraft && input.currentEntryPlayerId) {
    return input.clickedPlayerId
  }
  return input.currentEntryPlayerId
}

/**
 * Resolves the active target phase ID for round-table seat clicks.
 * Preserves the user's explicitly selected phase while it still exists,
 * otherwise defaults to the latest phase in the match.
 */
export function resolveSelectedPhaseId(
  selectedPhaseId: string | null | undefined,
  phases: readonly { id: string }[],
): string | undefined {
  if (selectedPhaseId && phases.some((p) => p.id === selectedPhaseId)) {
    return selectedPhaseId
  }
  return phases[phases.length - 1]?.id
}

/**
 * Computes the next selected phase ID when the phase list changes (e.g.
 * advancing to a new phase or removing the last phase).
 */
export function syncSelectedPhaseAfterListChange(input: {
  currentSelectedPhaseId: string | null
  prevPhaseIds: readonly string[]
  nextPhaseIds: readonly string[]
}): string | null {
  const nextLast = input.nextPhaseIds[input.nextPhaseIds.length - 1] ?? null
  if (!nextLast) return null

  const prevLast = input.prevPhaseIds[input.prevPhaseIds.length - 1] ?? null
  const appendedNewPhase =
    input.nextPhaseIds.length > input.prevPhaseIds.length &&
    nextLast !== prevLast
  if (appendedNewPhase) {
    return nextLast
  }

  if (
    input.currentSelectedPhaseId &&
    input.nextPhaseIds.includes(input.currentSelectedPhaseId)
  ) {
    return input.currentSelectedPhaseId
  }

  return nextLast
}
