import type {
  CustomQuickActionStatusEffect,
  CustomQuickActionStep,
  StatusPatch,
} from '@/domain'
import { cloneCustomQuickAction } from '@/lib/customRoleQuickActions'
import type { PhaseVoteRecord } from './fieldStatsReport'
import type { GroupEntityId } from './groupRecordActions'
import type {
  AlignmentChangeOptionId,
  ChooseOptionId,
  DeathReviveCategoryId,
  DeathReviveOptionId,
  LearnOptionId,
  MadnessOptionId,
  NominateExecuteOptionId,
  PlayerRecordActionId,
  RoleChangeOptionId,
  StatusAnomalyOptionId,
} from './playerRecordActions'

export type RecordPicker =
  | 'root'
  | 'ready'
  | 'multi-player-select'
  | 'group-menu'
  | 'group-submenu'
  | 'group-player-target'
  | 'group-role-picker'
  | 'group-multi-role-picker'
  | 'group-award-picker'
  | 'group-storyteller-ability'
  | 'global-announce-winner'
  | 'global-announce-winner-custom'
  | 'global-field-stats'
  | 'global-field-stats-today-votes'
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
  | 'claim-role-followup'
  | 'gain-ability-picker'
  | 'gain-ability-custom'
  | 'mad'
  | 'mad-role'
  | 'mad-target'
  | 'mad-custom'
  | 'custom-quick-action'
  | 'choose'
  | 'choose-players'
  | 'choose-role'
  | 'choose-player-role-target'
  | 'choose-player-role-role'
  | 'choose-custom'
  | 'learn'
  | 'learn-number'
  | 'learn-yes-no'
  | 'learn-player-is-role-target'
  | 'learn-player-is-role-role'
  | 'learn-two-players-targets'
  | 'learn-two-players-role'
  | 'learn-players'
  | 'learn-roles'
  | 'learn-alignment'
  | 'learn-custom'

export type MultiPlayerTogetherMode = 'auto' | 'on' | 'off'

export type NominateVoterRecordMode = 'none' | 'show' | 'stats-only'

export interface RecordStepPendingState {
  pendingPlayerId: string | null
  pendingMultiPlayerIds: string[]
  multiPlayerTogetherMode: MultiPlayerTogetherMode
  pendingCausePlayerId: string | null
  claimActionMode: boolean
  pendingClaimFollowUpRoleId: string | null
  selectedClaimedRoleId: string | null
  pendingGroupId: GroupEntityId | null
  pendingGroupParentActionId: string | null
  pendingGroupActionId: string | null
  pendingGroupRecipient: string | null
  pendingGroupTargetPlayerId: string | null
  pendingGroupRoleIds: string[]
  pendingStorytellerAbilityRoleId: string | null
  customWinnerText: string
  todayVotesAutoIds: string[]
  todayVotesSelectedIds: string[]
  pendingNominateOptionId: NominateExecuteOptionId | null
  pendingNominateTargetId: string | null
  nominateVoteCount: string
  nominateVoteCountManual: boolean
  nominateVoterMode: NominateVoterRecordMode
  nominateVoterIds: string[]
  pendingStatusOptionId: StatusAnomalyOptionId | null
  customStatusText: string
  pendingDeathReviveCategoryId: DeathReviveCategoryId | null
  pendingDeathReviveOptionId: DeathReviveOptionId | null
  pendingRoleChangeOptionId: RoleChangeOptionId | null
  pendingRoleChangeRoleId: string | null
  pendingRoleChangeOverrideEnabled: boolean
  pendingRoleChangeOverrideRoleId: string | null
  pendingRoleChangeTargetPlayerId: string | null
  pendingRoleChangeFromStoryteller: boolean
  pendingChooseRoleAlignmentId: AlignmentChangeOptionId | null
  pendingChooseRoleCustomAlignment: string
  roleChangeQuery: string
  pendingAlignmentOptionId: AlignmentChangeOptionId | null
  customAlignmentText: string
  customClaimText: string
  pendingAbilityMode: 'gain' | 'lose'
  pendingAbilityTargetPlayerId: string | null
  customAbilityText: string
  pendingMadOptionId: MadnessOptionId | null
  customMadText: string
  pendingChooseOptionId: ChooseOptionId | null
  choosePlayerIds: string[]
  chooseNoteText: string
  customChooseText: string
  pendingLearnOptionId: LearnOptionId | null
  learnNumberValue: string
  learnNumberSuffix: string
  learnYesNoNote: string
  learnPlayerIds: string[]
  learnRoleIds: string[]
  learnNoteText: string
  learnAlignmentTargetId: string
  customLearnText: string
  pendingCustomQuickAction: {
    actionId: string
    label: string
    template: string
    oncePerGame?: boolean
    isScriptGlobal?: boolean
    groupActorId?: GroupEntityId
    statusEffect?: CustomQuickActionStatusEffect
    steps?: CustomQuickActionStep[]
  } | null
  customQuickActionValues: Record<string, string | string[]>
  customQuickActionSyncStatus: boolean
  customQuickActionStepIndex: number
  customQuickActionBranchPicks: Record<string, string[]>
}

export const EMPTY_RECORD_STEP_PENDING: RecordStepPendingState = {
  pendingPlayerId: null,
  pendingMultiPlayerIds: [],
  multiPlayerTogetherMode: 'auto',
  pendingCausePlayerId: null,
  claimActionMode: false,
  pendingClaimFollowUpRoleId: null,
  selectedClaimedRoleId: null,
  pendingGroupId: null,
  pendingGroupParentActionId: null,
  pendingGroupActionId: null,
  pendingGroupRecipient: null,
  pendingGroupTargetPlayerId: null,
  pendingGroupRoleIds: [],
  pendingStorytellerAbilityRoleId: null,
  customWinnerText: '',
  todayVotesAutoIds: [],
  todayVotesSelectedIds: [],
  pendingNominateOptionId: null,
  pendingNominateTargetId: null,
  nominateVoteCount: '0',
  nominateVoteCountManual: false,
  nominateVoterMode: 'none',
  nominateVoterIds: [],
  pendingStatusOptionId: null,
  customStatusText: '',
  pendingDeathReviveCategoryId: null,
  pendingDeathReviveOptionId: null,
  pendingRoleChangeOptionId: null,
  pendingRoleChangeRoleId: null,
  pendingRoleChangeOverrideEnabled: false,
  pendingRoleChangeOverrideRoleId: null,
  pendingRoleChangeTargetPlayerId: null,
  pendingRoleChangeFromStoryteller: false,
  pendingChooseRoleAlignmentId: null,
  pendingChooseRoleCustomAlignment: '',
  roleChangeQuery: '',
  pendingAlignmentOptionId: null,
  customAlignmentText: '',
  customClaimText: '',
  pendingAbilityMode: 'gain',
  pendingAbilityTargetPlayerId: null,
  customAbilityText: '',
  pendingMadOptionId: null,
  customMadText: '',
  pendingChooseOptionId: null,
  choosePlayerIds: [],
  chooseNoteText: '',
  customChooseText: '',
  pendingLearnOptionId: null,
  learnNumberValue: '0',
  learnNumberSuffix: '',
  learnYesNoNote: '',
  learnPlayerIds: [],
  learnRoleIds: [],
  learnNoteText: '',
  learnAlignmentTargetId: '',
  customLearnText: '',
  pendingCustomQuickAction: null,
  customQuickActionValues: {},
  customQuickActionSyncStatus: true,
  customQuickActionStepIndex: 0,
  customQuickActionBranchPicks: {},
}

export interface RecordFlowSnapshot {
  /** Draft text immediately before this step appended a clause. */
  prevText: string
  /** Draft icons immediately before this step appended a clause. */
  prevDraftIcons: PlayerRecordActionId[]
  /** Optional status patches prior to this step. */
  prevDraftStatusPatches?: StatusPatch[]
  /** Optional vote records prior to this step. */
  prevDraftVoteRecords?: PhaseVoteRecord[]
  /** Optional Fang Gu jump flag prior to this step. */
  prevDraftFangGuJump?: boolean
  /** Optional committed custom quick-action IDs prior to this step. */
  prevDraftCustomQuickActionIds?: string[]
  /** Optional serialized abilityChain snapshot prior to this step. */
  abilityChainSnapshot?: Record<string, unknown>
  /** Picker screen active when the step was confirmed. */
  picker: RecordPicker
  /** Full pending state on that picker screen so returning restores it cleanly. */
  pending: RecordStepPendingState
}

export interface RecordHomeTarget {
  picker: 'player' | 'root'
  playerId: string | null
}

export function clonePendingState(
  pending: RecordStepPendingState,
): RecordStepPendingState {
  return {
    ...pending,
    pendingMultiPlayerIds: [...pending.pendingMultiPlayerIds],
    pendingGroupRoleIds: [...pending.pendingGroupRoleIds],
    todayVotesAutoIds: [...pending.todayVotesAutoIds],
    todayVotesSelectedIds: [...pending.todayVotesSelectedIds],
    nominateVoterIds: [...pending.nominateVoterIds],
    choosePlayerIds: [...pending.choosePlayerIds],
    learnPlayerIds: [...pending.learnPlayerIds],
    learnRoleIds: [...pending.learnRoleIds],
    pendingCustomQuickAction: pending.pendingCustomQuickAction
      ? (() => {
          const cloned = cloneCustomQuickAction({
            id: pending.pendingCustomQuickAction.actionId,
            label: pending.pendingCustomQuickAction.label,
            template: pending.pendingCustomQuickAction.template,
            oncePerGame: pending.pendingCustomQuickAction.oncePerGame,
            statusEffect: pending.pendingCustomQuickAction.statusEffect,
            steps: pending.pendingCustomQuickAction.steps,
          })
          return {
            actionId: cloned.id,
            label: cloned.label,
            template: cloned.template,
            ...(cloned.oncePerGame ? { oncePerGame: true } : {}),
            ...(pending.pendingCustomQuickAction.isScriptGlobal
              ? { isScriptGlobal: true }
              : {}),
            ...(pending.pendingCustomQuickAction.groupActorId
              ? { groupActorId: pending.pendingCustomQuickAction.groupActorId }
              : {}),
            ...(cloned.statusEffect ? { statusEffect: cloned.statusEffect } : {}),
            ...(cloned.steps ? { steps: cloned.steps } : {}),
          }
        })()
      : null,
    customQuickActionValues: Object.fromEntries(
      Object.entries(pending.customQuickActionValues).map(([k, v]) => [
        k,
        Array.isArray(v) ? [...v] : v,
      ]),
    ),
    customQuickActionSyncStatus: pending.customQuickActionSyncStatus,
    customQuickActionStepIndex: pending.customQuickActionStepIndex,
    customQuickActionBranchPicks: Object.fromEntries(
      Object.entries(pending.customQuickActionBranchPicks).map(([k, v]) => [
        k,
        [...v],
      ]),
    ),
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
      ...(snapshot.prevDraftStatusPatches !== undefined
        ? {
            prevDraftStatusPatches: snapshot.prevDraftStatusPatches.map((p) => ({
              ...p,
            })),
          }
        : {}),
      ...(snapshot.prevDraftVoteRecords !== undefined
        ? {
            prevDraftVoteRecords: snapshot.prevDraftVoteRecords.map((v) => ({
              ...v,
              voterIds: [...v.voterIds],
            })),
          }
        : {}),
      ...(snapshot.prevDraftFangGuJump !== undefined
        ? { prevDraftFangGuJump: snapshot.prevDraftFangGuJump }
        : {}),
      ...(snapshot.prevDraftCustomQuickActionIds !== undefined
        ? {
            prevDraftCustomQuickActionIds: [
              ...snapshot.prevDraftCustomQuickActionIds,
            ],
          }
        : {}),
      ...(snapshot.abilityChainSnapshot !== undefined
        ? { abilityChainSnapshot: { ...snapshot.abilityChainSnapshot } }
        : {}),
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
      ...(top.prevDraftStatusPatches !== undefined
        ? {
            prevDraftStatusPatches: top.prevDraftStatusPatches.map((p) => ({
              ...p,
            })),
          }
        : {}),
      ...(top.prevDraftVoteRecords !== undefined
        ? {
            prevDraftVoteRecords: top.prevDraftVoteRecords.map((v) => ({
              ...v,
              voterIds: [...v.voterIds],
            })),
          }
        : {}),
      ...(top.prevDraftFangGuJump !== undefined
        ? { prevDraftFangGuJump: top.prevDraftFangGuJump }
        : {}),
      ...(top.prevDraftCustomQuickActionIds !== undefined
        ? {
            prevDraftCustomQuickActionIds: [
              ...top.prevDraftCustomQuickActionIds,
            ],
          }
        : {}),
      ...(top.abilityChainSnapshot !== undefined
        ? { abilityChainSnapshot: { ...top.abilityChainSnapshot } }
        : {}),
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
