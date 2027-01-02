import {
  AWARD_GRANT_EVENT_PAYLOAD_KEY,
  formatPhaseEnLabel,
  formatPhaseLabel,
  type AwardGrantEventPayload,
  type CustomAwardDef,
  type EventImageAttachment,
  type GameEvent,
  type Match,
  type Player,
  type RoleDef,
  type StatusPatch,
  type UpdateEventPatch,
} from '@/domain'
import { normalizeAwardNote } from '@/lib/customAwards'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import {
  buildCustomEffectSnippet,
  evaluateAbilityCondition,
  type AbilityCondition,
  type AbilitySuggestion,
  type ChoosePlayerAndRoleFollowUp,
  type ChoosePlayersFollowUp,
  type ChooseRoleInPlayFollowUp,
} from '@/lib/abilitySuggestions'
import {
  buildCustomQuickActionStatusPatches,
  canQuickActionStepAutoAdvance,
  cloneCustomQuickAction,
  collectCustomQuickActionPipelineStatusEffects,
  CUSTOM_QUICK_ACTION_GROUP_PAYLOAD_KEY,
  CUSTOM_QUICK_ACTION_PAYLOAD_KEY,
  extractCustomQuickActionPipelineTargets,
  hasAnyPipelineStatusEffect,
  isCustomQuickActionPipelineComplete,
  isCustomQuickActionStatic,
  makeSubBranchPickKey,
  normalizeQuickActionSteps,
  renderCustomQuickActionPipeline,
  renderCustomQuickActionTemplate,
} from '@/lib/customRoleQuickActions'
import {
  composeCustomTextLog,
  CUSTOM_ACTION_DEFAULT_COLOR,
  CUSTOM_ACTION_OPTION_ID,
  playerMentionToken,
} from '@/lib/customTextCompose'
import {
  getClaimPrefixTag,
  getProxyReportPrefixTag,
  resolveGroupLabelMemberIds,
} from '@/lib/logSubjectParse'
import { isCognitiveOverrideRole } from '@/lib/cognitiveOverride'
import {
  buildFangGuJumpSnippet,
  deriveGlobalFangGuJumpState,
  FANG_GU_JUMP_PAYLOAD_KEY,
  playerHasFangGuAbility,
  resolveDefaultFangGuMode,
  type FangGuChooseEffectMode,
} from '@/lib/fangGu'
import {
  customStatusKey,
  type PlayerStatusSyncResult,
} from '@/lib/playerStatusSync'
import type { EffectivePlayer, PlayerTimeline } from '@/lib/playerTimeline'
import { localizeRoleName } from '@/lib/roleLocalization'
import {
  allPlayerRefs,
  buildTodayVotesReport,
  composeFieldStatsReportOption,
  demonRefs,
  evilCampRefs,
  extractPhaseVotedPlayerIds,
  goodCampRefs,
  minionRefs,
  NOMINATION_SESSION_ID_PAYLOAD_KEY,
  NOMINATION_SESSION_PAYLOAD_KEY,
  NOMINATION_VOTE_PAYLOAD_KEY,
  outsiderRefs,
  townsfolkRefs,
  type FieldStatsReportOptionId,
  type NominationSessionPayload,
  type NominationSessionRecord,
  type NominationVotePayload,
  type PhaseVoteRecord,
} from './fieldStatsReport'
import {
  composeAnnounceWinnerSnippet,
  composeGrantAwardLogText,
  composeGroupSubActionSnippet,
  formatGroupActorLabel,
  getGroupEntity,
  getGroupSubActions,
  groupEntitySelectValue,
  isPlayerActorOrTargetId,
  isPlayerGroupId,
  parseGroupEntitySelectValue,
  resolveActorOrTargetMention,
  type AnnounceWinnerOption,
  type GlobalRecordActionDef,
  type GroupEntityId,
  type GroupSubAction,
  type GroupSubActionStatusEffect,
} from './groupRecordActions'
import {
  appendRecordSnippet,
  composeChooseSnippet,
  composeClaimRoleSnippet,
  composeDeathReviveSnippet,
  composeGainAbilitySnippet,
  composeLearnSnippet,
  composeLoseAbilitySnippet,
  composeMadnessSnippet,
  composeNominateExecuteSnippet,
  composeRoleChangeSnippet,
  composeStatusAnomalySnippet,
  formatRecordFinalText,
  getDeathReviveCategories,
  getDeathReviveOptions,
  getNominateExecuteOptions,
  isPlayerRecordActionId,
  mergeRecordIcons,
  normalizeCustomStatusLabel,
  type AlignmentChangeOption,
  type AlignmentChangeOptionId,
  type ChooseOption,
  type DeathReviveCategory,
  type DeathReviveOption,
  type LearnOption,
  type MadnessOption,
  type NominateExecuteOption,
  type PlayerRecordAction,
  type PlayerRecordActionId,
  type RoleChangeOption,
  type StatusAnomalyOption,
} from './playerRecordActions'
import {
  EMPTY_RECORD_STEP_PENDING,
  popRecordFlowSnapshot,
  pushRecordFlowSnapshot,
  resolveEntryPlayerOnSeatClick,
  resolveRecordHomeTarget,
  type MultiPlayerTogetherMode,
  type NominateVoterRecordMode,
  type RecordFlowSnapshot,
  type RecordPicker,
  type RecordStepPendingState,
} from './recordFlowHistory'
import {
  buildReRecordEditState,
  captureComposerSnapshot,
  COMPOSER_SNAPSHOT_PAYLOAD_KEY,
} from './eventComposerSnapshot'

export type PickField = 'actor' | 'target'

export type ComposerMode = 'record' | 'custom' | 'image'

export interface ComposerSession {
  phaseId: string
  mode: ComposerMode
  /** Anchors single-player record mode so reset/append stay on that player. */
  entryPlayerId?: string
  /** Role ID of the focused night-order ability slot when opened via Night Guide. */
  focusAbilityRoleId?: string
  /** Canonical night-order slot key (`playerId::main` or `playerId::gained:roleId`). */
  focusNightSlotKey?: string
  /** Locks 行动者 in custom mode to a fixed group/storyteller entity. */
  lockedActorGroupId?: GroupEntityId
  /** Locks 行动者 in custom mode to a fixed player seat. */
  lockedActorPlayerId?: string
  /** Locks 行动者 in custom mode to a multi-player subset. */
  lockedActorPlayerIds?: string[]
  /** Return path when custom mode was opened from a group sub-menu. */
  returnToGroup?: {
    groupId: GroupEntityId
    parentActionId?: string
  }
  /** Return path when custom mode was opened from a single player's menu. */
  returnToPlayerId?: string
  /** Return path when custom mode was opened from multi-player universal actions. */
  returnToMultiPlayerIds?: string[]
  /** Preserves an in-progress record draft when jumping into custom mode. */
  returnRecordDraft?: {
    text: string
    draftIcons: PlayerRecordActionId[]
  }
  /** Present when editing an existing match log event in-place. */
  editingEventId?: string
  /** Original fields captured when entering edit mode (for dirty/empty guards). */
  editingOriginal?: {
    phaseId: string
    text: string
    imagesCount: number
  }
}

export interface RecordEventInput {
  typeId: string
  text?: string
  phaseId: string
  actorPlayerIds?: string[]
  targetPlayerIds?: string[]
  payload?: Record<string, unknown>
  images?: EventImageAttachment[]
  statusApply?: StatusPatch[]
}

export interface RecordComposerContext {
  match: Match
  activePhasePlayers: readonly EffectivePlayer[]
  defaultNominateVoterMode?: NominateVoterRecordMode
  liveStatusSync?: PlayerStatusSyncResult
  timeline?: PlayerTimeline
}

export interface AbilityChainState {
  chooseExpectedCount: number | null
  chooseFollowUp: ChoosePlayersFollowUp | null
  chooseSyncTargetEffect: boolean
  chooseFangGuMode: FangGuChooseEffectMode
  chooseRoleGainAbility: boolean
  chooseRoleInPlayFollowUp: ChooseRoleInPlayFollowUp | null
  chooseRoleCondition: AbilityCondition | null
  choosePlayerRoleFollowUp: ChoosePlayerAndRoleFollowUp | null
  choosePlayerRoleCondition: AbilityCondition | null
  chooseRoleAutoCondition: boolean
  chooseSuppressAutoSync: boolean
  chainOmitActor: boolean
  suggestedNumberSuffix: string | null
  lastWizardFollowUp: {
    followUp: ChoosePlayersFollowUp
    expectedCount: number | null
  } | null
}

export const INITIAL_ABILITY_CHAIN_STATE: AbilityChainState = {
  chooseExpectedCount: null,
  chooseFollowUp: null,
  chooseSyncTargetEffect: true,
  chooseFangGuMode: 'kill',
  chooseRoleGainAbility: false,
  chooseRoleInPlayFollowUp: null,
  chooseRoleCondition: null,
  choosePlayerRoleFollowUp: null,
  choosePlayerRoleCondition: null,
  chooseRoleAutoCondition: true,
  chooseSuppressAutoSync: false,
  chainOmitActor: false,
  suggestedNumberSuffix: null,
  lastWizardFollowUp: null,
}

export const NOMINATE_SPLIT_START_OPTION_ID = 'nominate-split-start' as const

export type NominationSplitModeState =
  | { kind: 'start' }
  | {
      kind: 'session-note'
      sessionId: string
      nominatorId: string
      targetId?: string
      targetStoryteller?: boolean
    }
  | {
      kind: 'vote'
      sessionId: string
      nominatorId: string
      targetId?: string
      targetStoryteller?: boolean
    }

export interface ProxyReportState {
  active: boolean
  step: 'role-picker' | 'followup'
  roleId: string | null
  targetPlayerId: string | null
}

export type ClaimFactionOrAlignmentKind =
  | 'townsfolk'
  | 'outsider'
  | 'minion'
  | 'demon'
  | 'traveler'
  | 'good'
  | 'evil'

export type SpecialDeathStateKind = 'fake-dead' | 'living-corpse'

export interface ClaimQuickChipDef {
  kind: ClaimFactionOrAlignmentKind
  label: string
  tone: 'good' | 'evil' | 'neutral'
}

export function getClaimFactionOrAlignmentChips(
  locale: AppLocale = getCurrentLocale(),
): ClaimQuickChipDef[] {
  if (locale === 'en') {
    return [
      { kind: 'townsfolk', label: 'Townsfolk', tone: 'good' },
      { kind: 'outsider', label: 'Outsider', tone: 'good' },
      { kind: 'minion', label: 'Minion', tone: 'evil' },
      { kind: 'demon', label: 'Demon', tone: 'evil' },
      { kind: 'traveler', label: 'Traveler', tone: 'neutral' },
      { kind: 'good', label: 'Good', tone: 'good' },
      { kind: 'evil', label: 'Evil', tone: 'evil' },
    ]
  }
  return [
    { kind: 'townsfolk', label: '镇民', tone: 'good' },
    { kind: 'outsider', label: '外来者', tone: 'good' },
    { kind: 'minion', label: '爪牙', tone: 'evil' },
    { kind: 'demon', label: '恶魔', tone: 'evil' },
    { kind: 'traveler', label: '旅行者', tone: 'neutral' },
    { kind: 'good', label: '善良', tone: 'good' },
    { kind: 'evil', label: '邪恶', tone: 'evil' },
  ]
}

export function composeClaimFactionOrAlignmentSnippet(
  input: {
    actorName: string
    kind: ClaimFactionOrAlignmentKind
  },
  locale: AppLocale = getCurrentLocale(),
): string {
  const actor = input.actorName.trim()
  const tag = getClaimPrefixTag(locale)
  if (locale === 'en') {
    const labelMap: Record<ClaimFactionOrAlignmentKind, string> = {
      townsfolk: 'a Townsfolk',
      outsider: 'an Outsider',
      minion: 'a Minion',
      demon: 'a Demon',
      traveler: 'a Traveler',
      good: 'Good',
      evil: 'Evil',
    }
    return `${actor} ${tag} to be ${labelMap[input.kind]}`
  }
  const labelMap: Record<ClaimFactionOrAlignmentKind, string> = {
    townsfolk: '镇民',
    outsider: '外来者',
    minion: '爪牙',
    demon: '恶魔',
    traveler: '旅行者',
    good: '善良阵营',
    evil: '邪恶阵营',
  }
  return `${actor}${tag}自己是${labelMap[input.kind]}`
}

export function buildProxyReportPrefix(
  proxyReport: ProxyReportState,
  locale: AppLocale = getCurrentLocale(),
): string {
  const tag = getProxyReportPrefixTag(locale)
  if (!proxyReport.roleId) return tag
  const roleTok = `@@${proxyReport.roleId}`
  if (proxyReport.targetPlayerId) {
    const targetTok = playerMentionToken(proxyReport.targetPlayerId)
    return locale === 'en'
      ? `${tag} ${targetTok} (${roleTok})`
      : `${tag}${targetTok}（${roleTok}）`
  }
  return locale === 'en' ? `${tag} ${roleTok}` : `${tag}${roleTok}`
}

export function createNominationSessionId(): string {
  return `nom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

export function composeSplitNominationOpenSnippet(
  input: {
    nominatorToken: string
    targetToken?: string
    targetStoryteller?: boolean
  },
  locale: AppLocale = getCurrentLocale(),
): string {
  const nominator = input.nominatorToken.trim()
  if (locale === 'en') {
    const target = input.targetStoryteller
      ? 'the Storyteller'
      : input.targetToken?.trim() || '?'
    return `${nominator} nominated ${target}`
  }
  const target = input.targetStoryteller
    ? '说书人'
    : input.targetToken?.trim() || '?'
  return `${nominator}提名了${target}`
}

export function composeSplitNominationVoteSnippet(
  input: {
    nominatorToken: string
    targetToken?: string
    targetStoryteller?: boolean
    voteCount: number
    voterTokens?: readonly string[]
  },
  locale: AppLocale = getCurrentLocale(),
): string {
  const nominator = input.nominatorToken.trim()
  const safeVotes = Number.isFinite(input.voteCount)
    ? Math.trunc(input.voteCount)
    : 0
  const voters = (input.voterTokens ?? [])
    .map((v) => v.trim())
    .filter((v) => v.length > 0)
  if (locale === 'en') {
    const target = input.targetStoryteller
      ? 'the Storyteller'
      : input.targetToken?.trim() || '?'
    const voterSuffix =
      voters.length > 0 ? ` (voters: ${voters.join(', ')})` : ''
    return `Vote on ${nominator}'s nomination of ${target}: ${safeVotes} ${safeVotes === 1 ? 'vote' : 'votes'}${voterSuffix}`
  }
  const target = input.targetStoryteller
    ? '说书人'
    : input.targetToken?.trim() || '?'
  const voterSuffix =
    voters.length > 0 ? `（投票：${voters.join('、')}）` : ''
  return `${nominator}提名${target}投票结果：${safeVotes}票${voterSuffix}`
}

export function composeSpecialDeathStateSnippet(
  input: {
    actorName: string
    stateKind: SpecialDeathStateKind
    causePlayerName?: string
    actionPrefix?: string
  },
  locale: AppLocale = getCurrentLocale(),
): string {
  const actor = input.actorName.trim()
  const prefix = actor ? (input.actionPrefix?.trim() ?? '') : ''
  const cause = input.causePlayerName?.trim()
  if (locale === 'en') {
    const lead = [actor, prefix].filter(Boolean).join(' ')
    const head = lead ? `${lead} ` : ''
    const causeEn = cause ? `due to ${cause}'s ability, ` : ''
    return input.stateKind === 'fake-dead'
      ? `${head}${causeEn}fake died`
      : `${head}${causeEn}entered living corpse state`
  }
  const causeEr = cause ? `因${cause}的能力而` : ''
  return input.stateKind === 'fake-dead'
    ? `${actor}${prefix}${causeEr}假死了`
    : `${actor}${prefix}${causeEr}进入了活尸状态`
}

export interface RecordComposerState {
  session: ComposerSession | null
  actorIds: string[]
  actorSlotIndex: number
  actionId: string
  customActionText: string
  customActionColor: string
  targetIds: string[]
  targetSlotIndex: number
  pickField: PickField
  text: string
  endWithPeriod: boolean
  editingRawText: boolean
  recordPicker: RecordPicker
  pending: RecordStepPendingState
  abilityChain: AbilityChainState
  draftIcons: PlayerRecordActionId[]
  draftStatusPatches: StatusPatch[]
  draftVoteRecords: PhaseVoteRecord[]
  draftFangGuJump: boolean
  draftCustomQuickActionIds: string[]
  draftCustomQuickActionGroupId?: GroupEntityId
  recordStepHistory: RecordFlowSnapshot[]
  draftImages: EventImageAttachment[]
  uploadingImages: boolean
  imageUploadError: string | null
  /** Tracks whether content/selection/phase was changed during an edit session. */
  editDirty: boolean
  /** Active state for split nomination / session speech / session vote flow (#5). */
  nominationSplit?: NominationSplitModeState | null
  /** Active state for isolated proxy-report flow (#6). */
  proxyReport?: ProxyReportState | null
}

export const INITIAL_COMPOSER_STATE: RecordComposerState = {
  session: null,
  actorIds: [''],
  actorSlotIndex: 0,
  actionId: '',
  customActionText: '',
  customActionColor: CUSTOM_ACTION_DEFAULT_COLOR,
  targetIds: [''],
  targetSlotIndex: 0,
  pickField: 'actor',
  text: '',
  endWithPeriod: true,
  editingRawText: false,
  recordPicker: 'root',
  pending: EMPTY_RECORD_STEP_PENDING,
  abilityChain: INITIAL_ABILITY_CHAIN_STATE,
  draftIcons: [],
  draftStatusPatches: [],
  draftVoteRecords: [],
  draftFangGuJump: false,
  draftCustomQuickActionIds: [],
  recordStepHistory: [],
  draftImages: [],
  uploadingImages: false,
  imageUploadError: null,
  editDirty: false,
}

export type RecordComposerAction =
  | { type: 'OPEN_COMPOSER'; phaseId: string; mode: ComposerMode }
  | {
      type: 'OPEN_PLAYER_DIRECT'
      phaseId: string
      playerId: string
      focusAbilityRoleId?: string
      focusNightSlotKey?: string
    }
  | { type: 'OPEN_EDIT_EVENT'; restoredState: RecordComposerState }
  | {
      type: 'OPEN_RE_RECORD_EVENT'
      event: GameEvent
      anchorPlayerId?: string
    }
  | { type: 'SET_SESSION_PHASE_ID'; phaseId: string }
  | {
      type: 'OPEN_QUICK_FIELD_STATS'
      phaseId: string
      optionId: 'last-night-death-revive' | 'today-votes' | 'faction-summary'
    }
  | { type: 'OPEN_QUICK_ANNOUNCE_WINNER'; phaseId: string }
  | { type: 'CLOSE_COMPOSER'; autoCommit?: boolean }
  | { type: 'SELECT_SEAT'; playerId: string; defaultPhaseId?: string }
  | { type: 'SET_TEXT'; text: string }
  | { type: 'SET_END_WITH_PERIOD'; endWithPeriod: boolean }
  | { type: 'TOGGLE_EDITING_RAW_TEXT' }
  | { type: 'SET_ACTOR_AT'; index: number; actorId: string }
  | { type: 'SET_ACTOR_SLOT_INDEX'; index: number }
  | { type: 'ADD_ACTOR_SLOT' }
  | { type: 'REMOVE_ACTOR_SLOT'; index: number }
  | { type: 'SET_ACTION_ID'; actionId: string }
  | { type: 'SET_CUSTOM_ACTION_TEXT'; value: string }
  | { type: 'SET_CUSTOM_ACTION_COLOR'; value: string }
  | { type: 'SET_PICK_FIELD'; pickField: PickField }
  | { type: 'SET_TARGET_AT'; index: number; playerId: string }
  | { type: 'SET_TARGET_SLOT_INDEX'; index: number }
  | { type: 'ADD_TARGET_SLOT' }
  | { type: 'REMOVE_TARGET_SLOT'; index: number }
  | { type: 'START_IMAGE_UPLOAD' }
  | {
      type: 'FINISH_IMAGE_UPLOAD'
      added: EventImageAttachment[]
      error: string | null
    }
  | { type: 'REMOVE_DRAFT_IMAGE'; id: string }
  | { type: 'COMMIT_RECORD' }
  | { type: 'SUBMIT_COMPOSER' }
  | { type: 'UNDO_STEP' }
  | { type: 'GO_TO_HOME'; clearDraft: boolean }
  | { type: 'ENTER_READY'; openEditor?: boolean }
  | { type: 'SWITCH_TO_ROOT_PICKER'; clearEntryPlayer?: boolean }
  | { type: 'OPEN_GROUP_PICKER'; groupId: GroupEntityId }
  | { type: 'SET_GROUP_RECIPIENT'; recipient: string | null }
  | { type: 'PICK_GROUP_SUB_ACTION'; action: GroupSubAction }
  | { type: 'PICK_GROUP_TARGET_PLAYER'; player: Player }
  | { type: 'PICK_GROUP_ROLE'; role: RoleDef }
  | { type: 'CONFIRM_STORYTELLER_USE_ROLE_ABILITY'; commitDirectly: boolean }
  | { type: 'TOGGLE_GROUP_MULTI_ROLE'; roleId: string; maxRoles: number }
  | { type: 'CLEAR_GROUP_MULTI_ROLES' }
  | { type: 'CONFIRM_GROUP_MULTI_ROLES'; commitDirectly: boolean }
  | {
      type: 'COMMIT_GROUP_AWARD_GRANT'
      award: CustomAwardDef
      playerId: string
      note?: string
    }
  | { type: 'PICK_GLOBAL_ACTION'; action: GlobalRecordActionDef }
  | { type: 'PICK_FIELD_STATS_REPORT'; optionId: FieldStatsReportOptionId }
  | { type: 'TOGGLE_TODAY_VOTE_PLAYER'; playerId: string }
  | { type: 'RESET_TODAY_VOTES_TO_AUTO' }
  | { type: 'SELECT_ALL_TODAY_VOTES' }
  | { type: 'CLEAR_TODAY_VOTES' }
  | { type: 'CONFIRM_TODAY_VOTES'; commitDirectly: boolean }
  | { type: 'PICK_ANNOUNCE_WINNER'; option: AnnounceWinnerOption }
  | { type: 'SET_CUSTOM_WINNER_TEXT'; value: string }
  | { type: 'CONFIRM_CUSTOM_WINNER'; commitDirectly: boolean }
  | { type: 'OPEN_MULTI_PLAYER_SELECT' }
  | { type: 'TOGGLE_MULTI_PLAYER'; playerId: string }
  | { type: 'SET_MULTI_PLAYER_IDS'; playerIds: string[] }
  | { type: 'CONFIRM_MULTI_PLAYERS' }
  | { type: 'SET_MULTI_PLAYER_TOGETHER_MODE'; mode: MultiPlayerTogetherMode }
  | { type: 'SET_CUSTOM_ACTOR_IDS'; actorIds: string[] }
  | { type: 'SET_CAUSE_PLAYER_ID'; playerId: string | null }
  | {
      type: 'APPLY_ABILITY_SUGGESTION'
      suggestion: AbilitySuggestion
      suppressSideEffects?: boolean
    }
  | { type: 'APPLY_SCRIPT_GLOBAL_QUICK_ACTION'; suggestion: AbilitySuggestion }
  | {
      type: 'APPLY_GROUP_QUICK_ACTION'
      groupId: GroupEntityId
      suggestion: AbilitySuggestion
    }
  | { type: 'APPLY_CLAIMED_ABILITY_SUGGESTION'; suggestion: AbilitySuggestion }
  | {
      type: 'SET_CUSTOM_QUICK_ACTION_VALUE'
      key: string
      value: string
      autoCommitIfSingleSlot?: boolean
    }
  | { type: 'TOGGLE_CUSTOM_QUICK_ACTION_PLAYER'; key: string; playerId: string }
  | { type: 'TOGGLE_CUSTOM_QUICK_ACTION_CHOICE'; key: string; option: string }
  | {
      type: 'SELECT_CUSTOM_QUICK_ACTION_BRANCH'
      stepId: string
      branchId: string
      parentBranchId?: string
      multiSelect: boolean
      autoAdvance?: boolean
    }
  | { type: 'SET_CUSTOM_QUICK_ACTION_STEP_INDEX'; stepIndex: number }
  | { type: 'SET_CUSTOM_QUICK_ACTION_SYNC_STATUS'; checked: boolean }
  | { type: 'CONFIRM_CUSTOM_QUICK_ACTION'; commitDirectly: boolean }
  | { type: 'SELECT_CLAIMED_ROLE_TAB'; roleId: string }
  | { type: 'COMMIT_CLAIM_AND_CONTINUE_ACTIONS' }
  | {
      type: 'OPEN_CLAIMED_UNIVERSAL_ACTION'
      actionId: 'choose' | 'learn' | 'custom'
    }
  | { type: 'PICK_PLAYER_ACTION'; action: PlayerRecordAction }
  | { type: 'PICK_CHOOSE_OPTION'; option: ChooseOption }
  | { type: 'TOGGLE_CHOOSE_PLAYER'; playerId: string }
  | { type: 'CLEAR_CHOOSE_PLAYERS' }
  | { type: 'SET_CHOOSE_NOTE_TEXT'; value: string }
  | { type: 'SET_CHOOSE_SYNC_TARGET_EFFECT'; checked: boolean }
  | { type: 'SET_CHOOSE_FANGGU_MODE'; mode: FangGuChooseEffectMode }
  | { type: 'ADVANCE_CHOOSE_FOLLOW_UP' }
  | { type: 'CONFIRM_CHOOSE_PLAYERS'; commitDirectly: boolean }
  | { type: 'PICK_CHOOSE_PLAYER_ROLE_TARGET'; target: Player }
  | { type: 'PICK_CHOOSE_ROLE'; role: RoleDef }
  | { type: 'SET_CHOOSE_ROLE_AUTO_CONDITION'; checked: boolean }
  | { type: 'SET_CUSTOM_CHOOSE_TEXT'; value: string }
  | { type: 'CONFIRM_CUSTOM_CHOOSE'; commitDirectly: boolean }
  | { type: 'PICK_LEARN_OPTION'; option: LearnOption }
  | { type: 'SET_LEARN_NUMBER_VALUE'; value: string }
  | { type: 'SET_LEARN_NUMBER_SUFFIX'; value: string; togglePreset?: boolean }
  | { type: 'CONFIRM_LEARN_NUMBER'; commitDirectly: boolean }
  | { type: 'SET_LEARN_YES_NO_NOTE'; value: string }
  | { type: 'PICK_LEARN_YES_NO'; yesNo: 'yes' | 'no' }
  | { type: 'PICK_LEARN_PLAYER_IS_ROLE_TARGET'; target: Player }
  | { type: 'PICK_LEARN_PLAYER_IS_ROLE_ROLE'; role: RoleDef }
  | { type: 'TOGGLE_LEARN_TWO_PLAYERS_TARGET'; playerId: string }
  | { type: 'CLEAR_LEARN_PLAYERS' }
  | { type: 'PICK_LEARN_TWO_PLAYERS_ROLE'; role: RoleDef }
  | { type: 'TOGGLE_LEARN_PLAYER'; playerId: string }
  | { type: 'SET_LEARN_PLAYER_IDS'; playerIds: string[] }
  | { type: 'SET_LEARN_NOTE_TEXT'; value: string }
  | { type: 'CONFIRM_LEARN_PLAYERS'; commitDirectly: boolean }
  | { type: 'TOGGLE_LEARN_ROLE'; roleId: string }
  | { type: 'SET_LEARN_ROLE_IDS'; roleIds: string[] }
  | { type: 'CLEAR_LEARN_ROLES' }
  | { type: 'CONFIRM_LEARN_ROLES'; commitDirectly: boolean }
  | { type: 'SET_LEARN_ALIGNMENT_TARGET_ID'; playerId: string }
  | { type: 'PICK_LEARN_ALIGNMENT'; alignment: 'good' | 'evil' }
  | { type: 'SET_CUSTOM_LEARN_TEXT'; value: string }
  | { type: 'CONFIRM_CUSTOM_LEARN'; commitDirectly: boolean }
  | { type: 'PICK_NOMINATE_EXECUTE_OPTION'; option: NominateExecuteOption }
  | { type: 'START_NOMINATE_SPLIT' }
  | { type: 'PICK_NOMINATE_SPLIT_STORYTELLER'; sessionId?: string }
  | { type: 'PICK_NOMINATE_TARGET'; target: Player; sessionId?: string }
  | {
      type: 'OPEN_NOMINATION_SESSION_SPEECH'
      phaseId: string
      session: NominationSessionRecord
      speaker: 'nominator' | 'nominee'
    }
  | {
      type: 'OPEN_NOMINATION_SESSION_DIALOGUE'
      phaseId: string
      session: NominationSessionRecord
    }
  | {
      type: 'OPEN_NOMINATION_SESSION_VOTE'
      phaseId: string
      session: NominationSessionRecord
    }
  | { type: 'SET_NOMINATE_VOTE_COUNT'; value: string }
  | { type: 'SET_NOMINATE_VOTER_MODE'; mode: NominateVoterRecordMode }
  | { type: 'TOGGLE_NOMINATE_VOTER'; playerId: string }
  | { type: 'SYNC_NOMINATE_VOTE_COUNT_TO_VOTERS' }
  | { type: 'CLEAR_NOMINATE_VOTERS' }
  | { type: 'CONFIRM_NOMINATE_VOTES'; commitDirectly: boolean }
  | { type: 'PICK_STATUS_ANOMALY_OPTION'; option: StatusAnomalyOption }
  | {
      type: 'SET_STATUS_ANOMALY_CUSTOM_MODE'
      optionId: 'custom-status' | 'release-custom-status'
    }
  | { type: 'RELEASE_CUSTOM_STATUS'; playerId: string; customLabel: string }
  | { type: 'SET_CUSTOM_STATUS_TEXT'; value: string }
  | { type: 'CONFIRM_CUSTOM_STATUS'; commitDirectly: boolean }
  | { type: 'PICK_DEATH_REVIVE_CATEGORY'; category: DeathReviveCategory }
  | { type: 'PICK_DEATH_REVIVE_OPTION'; option: DeathReviveOption }
  | { type: 'PICK_DEATH_REVIVE_TARGET'; target: Player }
  | { type: 'PICK_SPECIAL_DEATH_STATE'; stateKind: SpecialDeathStateKind }
  | { type: 'PICK_ROLE_CHANGE_OPTION'; option: RoleChangeOption }
  | { type: 'SET_ROLE_CHANGE_TARGET_PLAYER'; playerId: string | null }
  | { type: 'TOGGLE_ROLE_CHANGE_OVERRIDE'; checked: boolean }
  | { type: 'PICK_ROLE_CHANGE_ROLE'; role: RoleDef }
  | { type: 'PICK_ROLE_CHANGE_OVERRIDE_ROLE'; role: RoleDef }
  | { type: 'CONFIRM_ROLE_CHANGE_KEEP_PERCEIVED' }
  | { type: 'CONFIRM_ROLE_CHANGE_SKIP_PERCEIVED' }
  | { type: 'SET_CHOOSE_ROLE_ALIGNMENT'; alignmentId: AlignmentChangeOptionId | null }
  | { type: 'SET_CHOOSE_ROLE_CUSTOM_ALIGNMENT'; value: string }
  | { type: 'PICK_ALIGNMENT_OPTION'; option: AlignmentChangeOption }
  | { type: 'SET_CUSTOM_ALIGNMENT_TEXT'; value: string }
  | { type: 'CONFIRM_CUSTOM_ALIGNMENT'; commitDirectly: boolean }
  | { type: 'PICK_CLAIM_ROLE'; role: RoleDef }
  | {
      type: 'PICK_CLAIM_FACTION_OR_ALIGNMENT'
      kind: ClaimFactionOrAlignmentKind
    }
  | { type: 'OPEN_CLAIM_DIRECT_LEARN' }
  | { type: 'OPEN_CLAIM_CUSTOM' }
  | { type: 'SET_CUSTOM_CLAIM_TEXT'; value: string }
  | { type: 'CONFIRM_CUSTOM_CLAIM'; commitDirectly: boolean }
  | { type: 'OPEN_PROXY_REPORT' }
  | { type: 'SET_PROXY_TARGET_PLAYER'; playerId: string | null }
  | { type: 'PICK_PROXY_ROLE'; role: RoleDef }
  | { type: 'APPLY_PROXY_ABILITY_SUGGESTION'; suggestion: AbilitySuggestion }
  | {
      type: 'OPEN_PROXY_UNIVERSAL_ACTION'
      actionId: 'choose' | 'learn' | 'custom'
      learnOptionId?: LearnOption['id']
    }
  | { type: 'SET_ABILITY_MODE'; mode: 'gain' | 'lose' }
  | { type: 'SET_ABILITY_TARGET_PLAYER'; playerId: string | null }
  | { type: 'PICK_GAIN_ABILITY_ROLE'; role: RoleDef }
  | { type: 'PICK_LOSE_ABILITY_ROLE'; role: RoleDef }
  | {
      type: 'PICK_LOSE_ABILITY_SPECIAL'
      kind: 'all-gained' | 'own' | 'restore-own'
    }
  | { type: 'OPEN_GAIN_ABILITY_CUSTOM' }
  | { type: 'SET_CUSTOM_ABILITY_TEXT'; value: string }
  | { type: 'CONFIRM_CUSTOM_ABILITY'; commitDirectly: boolean }
  | { type: 'PICK_MADNESS_OPTION'; option: MadnessOption }
  | { type: 'PICK_MADNESS_ROLE'; role: RoleDef }
  | { type: 'PICK_MADNESS_TARGET'; target: Player }
  | { type: 'SET_CUSTOM_MAD_TEXT'; value: string }
  | { type: 'CONFIRM_CUSTOM_MAD'; commitDirectly: boolean }
  | { type: 'SET_ROLE_CHANGE_QUERY'; query: string }
  | { type: 'RETURN_FROM_CUSTOM_TO_GROUP' }
  | { type: 'RETURN_FROM_CUSTOM_TO_PLAYER' }
  | { type: 'RETURN_FROM_CUSTOM_TO_MULTI_PLAYER' }
  | {
      type: 'NAVIGATE_BACK'
      target:
        | 'group-menu-from-submenu'
        | 'group-from-player-target'
        | 'group-from-role-picker'
        | 'group-from-multi-role'
        | 'group-from-award'
        | 'group-storyteller-ability-change-role'
        | 'group-from-storyteller-ability'
        | 'root-from-global'
        | 'root-from-multi-select'
        | 'announce-winner'
        | 'field-stats-from-today-votes'
        | 'nominate-execute'
        | 'nominate-votes-back'
        | 'player-from-choose'
        | 'choose-from-players'
        | 'choose-from-role-or-target'
        | 'choose-from-custom'
        | 'player-from-learn'
        | 'learn-from-number'
        | 'learn-from-yes-no'
        | 'learn-from-player-target'
        | 'learn-from-two-targets'
        | 'learn-from-role-picker'
        | 'learn-from-players'
        | 'learn-from-roles'
        | 'learn-from-alignment'
        | 'learn-from-custom'
        | 'status-from-custom'
        | 'player-from-status'
        | 'player-from-death-revive'
        | 'death-revive-from-option'
        | 'death-revive-from-target'
        | 'player-from-role-change'
        | 'role-change-from-role'
        | 'role-change-from-alignment'
        | 'role-change-alignment-from-custom'
        | 'player-from-claim-picker'
        | 'claim-picker-from-custom'
        | 'claim-followup-to-picker'
        | 'proxy-followup-to-picker'
        | 'player-from-gain-ability'
        | 'gain-ability-from-custom'
        | 'status-from-mad'
        | 'mad-from-substep'
        | 'mad-from-custom'
        | 'player-from-custom-quick-action'
    }

export interface RecordComposerTransition {
  state: RecordComposerState
  commitEvent?: RecordEventInput
  updateEvent?: { eventId: string; patch: UpdateEventPatch }
}

const ROLE_FACTION_ORDER = [
  'townsfolk',
  'outsider',
  'minion',
  'demon',
  'traveler',
  'fabled',
  'loric',
  'unknown',
] as const

export function groupScriptRoles(
  roles: readonly RoleDef[],
): [string, RoleDef[]][] {
  const map = new Map<string, RoleDef[]>()
  for (const role of roles) {
    const list = map.get(role.faction) ?? []
    list.push(role)
    map.set(role.faction, list)
  }
  return ROLE_FACTION_ORDER.filter((f) => map.has(f)).map(
    (f) => [f, map.get(f)!] as [string, RoleDef[]],
  )
}

function roleMention(role: Pick<RoleDef, 'id' | 'name'>): string {
  return `@${localizeRoleName(role, getCurrentLocale())}`
}

export function playerLogLabel(
  match: Match,
  player: Player,
  locale: AppLocale = getCurrentLocale(),
): string {
  const role = match.script.roles.find((r) => r.id === player.roleId)
  if (!role?.name) return player.name
  const locName = localizeRoleName(role, locale)
  return locale === 'en' ? `${player.name} (${locName})` : `${player.name}（${locName}）`
}

export function readLogIcons(
  payload: Record<string, unknown> | undefined,
): string[] {
  const raw = payload?.logIcons
  if (!Array.isArray(raw)) return []
  return raw.filter(isPlayerRecordActionId)
}

export function toneClass(
  tone: 'neutral' | 'all' | 'good' | 'evil' | 'storyteller',
): string {
  if (tone === 'all') return 'text-[#166534]'
  if (tone === 'good') return 'text-[var(--good)]'
  if (tone === 'evil') return 'text-[var(--evil)]'
  if (tone === 'storyteller') return 'text-[#8C6214]'
  return 'text-[var(--ink)]'
}

export function playerOptionLabel(
  match: Match,
  player: Player,
  locale: AppLocale = getCurrentLocale(),
): string {
  const role = match.script.roles.find((r) => r.id === player.roleId)
  const seat = match.settings.showSeatNumbers
    ? `${player.seatIndex + 1}. `
    : ''
  const roleLabel = role
    ? localizeRoleName(role, locale)
    : locale === 'en'
      ? 'Unassigned'
      : '未指派'
  return `${seat}${player.name} · ${roleLabel}`
}

export function memberTokensForGroup(
  match: Match,
  activePhasePlayers: readonly EffectivePlayer[],
  groupId: GroupEntityId,
): string[] {
  switch (groupId) {
    case 'all-players':
      return allPlayerRefs(match)
    case 'townsfolk':
      return townsfolkRefs(match, activePhasePlayers)
    case 'minions':
      return minionRefs(match, activePhasePlayers)
    case 'outsiders':
      return outsiderRefs(match, activePhasePlayers)
    case 'demons':
      return demonRefs(match, activePhasePlayers)
    case 'good-players':
      return goodCampRefs(match, activePhasePlayers)
    case 'evil-players':
      return evilCampRefs(match, activePhasePlayers)
    default:
      return []
  }
}

export type ActiveActorSubject =
  | {
      kind: 'player'
      player: EffectivePlayer
      actorToken: string
      memberPlayerIds: string[]
      displayLabel: string
    }
  | {
      kind: 'multi-player'
      players: EffectivePlayer[]
      actorToken: string
      memberPlayerIds: string[]
      displayLabel: string
    }
  | {
      kind: 'group'
      groupId: GroupEntityId
      actorToken: string
      memberPlayerIds: string[]
      displayLabel: string
    }

/**
 * Resolve the currently active structured-record subject across single player,
 * multi-player checkbox selection, and the 7 player groups.
 */
export function resolveActiveSubject(
  state: RecordComposerState,
  ctx: RecordComposerContext,
): ActiveActorSubject | null {
  const { pending } = state
  if (pending.pendingPlayerId) {
    const player = ctx.activePhasePlayers.find(
      (p) => p.id === pending.pendingPlayerId,
    )
    if (!player) return null
    return {
      kind: 'player',
      player,
      actorToken: playerMentionToken(player.id),
      memberPlayerIds: [player.id],
      displayLabel: playerLogLabel(ctx.match, player),
    }
  }
  if (pending.pendingMultiPlayerIds.length > 0) {
    const locale = getCurrentLocale()
    const isEn = locale === 'en'
    const sep = isEn ? ', ' : '、'
    const idSet = new Set(pending.pendingMultiPlayerIds)
    const players = ctx.activePhasePlayers
      .filter((p) => idSet.has(p.id))
      .slice()
      .sort((a, b) => a.seatIndex - b.seatIndex)
    if (players.length === 0) return null
    const names = players.map((p) => p.name).join(sep)
    return {
      kind: 'multi-player',
      players,
      actorToken: players.map((p) => playerMentionToken(p.id)).join(sep),
      memberPlayerIds: players.map((p) => p.id),
      displayLabel: isEn
        ? `Selected ${players.length} (${names})`
        : `已选 ${players.length} 人（${names}）`,
    }
  }
  if (pending.pendingGroupId && isPlayerGroupId(pending.pendingGroupId)) {
    const locale = getCurrentLocale()
    const groupDef = getGroupEntity(pending.pendingGroupId, locale)
    const memberTokens = memberTokensForGroup(
      ctx.match,
      ctx.activePhasePlayers,
      pending.pendingGroupId,
    )
    const memberPlayerIds = resolveGroupLabelMemberIds(
      groupDef.label,
      ctx.activePhasePlayers,
      ctx.match.script.roles,
    )
    return {
      kind: 'group',
      groupId: pending.pendingGroupId,
      actorToken: formatGroupActorLabel(
        pending.pendingGroupId,
        memberTokens,
        locale,
      ),
      memberPlayerIds,
      displayLabel: groupDef.label,
    }
  }
  if (
    pending.pendingGroupId === 'storyteller' &&
    pending.pendingStorytellerAbilityRoleId
  ) {
    const role = ctx.match.script.roles.find(
      (r) => r.id === pending.pendingStorytellerAbilityRoleId,
    )
    if (!role) return null
    const locale = getCurrentLocale()
    const isEn = locale === 'en'
    const roleToken = roleMention(role)
    const locName = localizeRoleName(role, locale)
    return {
      kind: 'group',
      groupId: 'storyteller',
      actorToken: isEn
        ? `Storyteller (using ${roleToken}’s ability)`
        : `说书人（使用${roleToken}的能力）`,
      memberPlayerIds: [],
      displayLabel: isEn
        ? `Storyteller · ${locName}`
        : `说书人 · 使用${locName}的能力`,
    }
  }
  if (
    pending.pendingRoleChangeFromStoryteller &&
    pending.pendingRoleChangeTargetPlayerId
  ) {
    const targetPlayer = ctx.activePhasePlayers.find(
      (p) => p.id === pending.pendingRoleChangeTargetPlayerId,
    )
    if (!targetPlayer) return null
    const locale = getCurrentLocale()
    return {
      kind: 'player',
      player: targetPlayer,
      actorToken: playerMentionToken(targetPlayer.id),
      memberPlayerIds: [],
      displayLabel: `${getGroupEntity('storyteller', locale).label} → ${playerLogLabel(ctx.match, targetPlayer, locale)}`,
    }
  }
  return null
}

/**
 * Resolve the prefix inserted right after `actorToken`:
 * - `【声称】` / `[Claimed]` in claimed-ability mode (always takes precedence and isolates side effects)
 * - `一起` / `together` for multi-player active actions (or forced via `multiPlayerTogetherMode`)
 */
export function resolveActionPrefix(
  state: RecordComposerState,
  subject: ActiveActorSubject,
  verbCategory: 'active' | 'passive',
): string {
  const locale = getCurrentLocale()
  const isEn = locale === 'en'
  if (state.proxyReport?.active && state.proxyReport.roleId) {
    return buildProxyReportPrefix(state.proxyReport, locale)
  }
  if (state.pending.claimActionMode) return getClaimPrefixTag(locale)
  if (subject.kind === 'multi-player' && subject.memberPlayerIds.length > 1) {
    const together = isEn ? 'together' : '一起'
    if (state.pending.multiPlayerTogetherMode === 'on') return together
    if (state.pending.multiPlayerTogetherMode === 'off') return ''
    return verbCategory === 'active' ? together : ''
  }
  return ''
}

function resolveCauseToken(state: RecordComposerState): string | undefined {
  return state.pending.pendingCausePlayerId
    ? playerMentionToken(state.pending.pendingCausePlayerId)
    : undefined
}

/** Strip side-effect follow-ups so claimed-ability suggestions never mutate real status/death/roles. */
export function sanitizeClaimSuggestion(
  suggestion: AbilitySuggestion,
): AbilitySuggestion {
  const { action } = suggestion
  if (action.kind === 'choose-players') {
    const safeFollowUp = isChooseWizardFollowUp(action.followUp ?? null)
      ? action.followUp
      : undefined
    return {
      ...suggestion,
      action: { ...action, followUp: safeFollowUp },
    }
  }
  if (action.kind === 'choose-role') {
    return {
      ...suggestion,
      action: {
        kind: 'choose-role',
        condition: undefined,
        gainAbilityAfter: false,
        inPlayFollowUp: undefined,
      },
    }
  }
  if (action.kind === 'choose-player-and-role') {
    return {
      ...suggestion,
      action: {
        kind: 'choose-player-and-role',
        condition: undefined,
        followUp: undefined,
      },
    }
  }
  return suggestion
}

export function findActiveGroupSubAction(
  groupId: GroupEntityId | null,
  actionId: string | null,
  locale: AppLocale = getCurrentLocale(),
): GroupSubAction | undefined {
  if (!groupId || !actionId) return undefined
  const list = getGroupSubActions(groupId, locale)
  for (const item of list) {
    if (item.id === actionId) return item
    const child = item.children?.find((c) => c.id === actionId)
    if (child) return child
  }
  return undefined
}

export function isChooseWizardFollowUp(
  followUp: ChoosePlayersFollowUp | null,
): followUp is Extract<
  ChoosePlayersFollowUp,
  {
    kind:
      | 'learn-yes-no'
      | 'learn-number'
      | 'learn-role-of-chosen'
      | 'learn-roles'
      | 'learn-alignment'
  }
> {
  return (
    followUp !== null &&
    (followUp.kind === 'learn-yes-no' ||
      followUp.kind === 'learn-number' ||
      followUp.kind === 'learn-role-of-chosen' ||
      followUp.kind === 'learn-roles' ||
      followUp.kind === 'learn-alignment')
  )
}

export function isChooseFangGuFollowUp(
  followUp: ChoosePlayersFollowUp | null,
): followUp is Extract<ChoosePlayersFollowUp, { kind: 'fanggu-kill' }> {
  return followUp !== null && followUp.kind === 'fanggu-kill'
}

function isActorImpairedForAutoSync(
  actor: EffectivePlayer | undefined,
  liveStatusSync: PlayerStatusSyncResult | undefined,
): boolean {
  if (!actor) return false
  if (actor.cognitiveOverrideRoleId) return true
  const status = liveStatusSync?.byPlayerId.get(actor.id)
  if (!status) return false
  return (
    status.conditions.includes('poisoned') ||
    status.conditions.includes('drunk')
  )
}

export function isChooseTargetEffectFollowUp(
  followUp: ChoosePlayersFollowUp | null,
): followUp is Extract<
  ChoosePlayersFollowUp,
  {
    kind:
      | 'target-poisoned'
      | 'target-drunk'
      | 'target-died'
      | 'target-revived'
      | 'actor-died'
      | 'custom-effect'
  }
> {
  return (
    followUp !== null &&
    (followUp.kind === 'target-poisoned' ||
      followUp.kind === 'target-drunk' ||
      followUp.kind === 'target-died' ||
      followUp.kind === 'target-revived' ||
      followUp.kind === 'actor-died' ||
      followUp.kind === 'custom-effect')
  )
}

export function buildChoosePlayersSnippet(input: {
  actorToken: string
  targetIds: readonly string[]
  note?: string
  followUp: ChoosePlayersFollowUp | null
  syncTargetEffect: boolean
  fangGuMode?: FangGuChooseEffectMode
  scriptRoles?: readonly RoleDef[]
  actionPrefix?: string
}): { snippet: string; icons: PlayerRecordActionId[]; isFangGuJump?: boolean } {
  if (input.followUp?.kind === 'fanggu-kill') {
    const mode = input.fangGuMode ?? 'kill'
    if (mode === 'jump' && input.targetIds.length >= 1) {
      return {
        snippet: buildFangGuJumpSnippet({
          actorToken: input.actorToken,
          targetToken: playerMentionToken(input.targetIds[0]!),
          scriptRoles: input.scriptRoles ?? [],
          note: input.note,
          actionPrefix: input.actionPrefix,
        }),
        icons: ['choose', 'role-change', 'death-revive'],
        isFangGuJump: true,
      }
    }
    let snippet = composeChooseSnippet({
      actorName: input.actorToken,
      optionId: 'choose-players',
      targetNames: input.targetIds.map(playerMentionToken),
      note: input.note,
      actionPrefix: input.actionPrefix,
    })
    const icons: PlayerRecordActionId[] = ['choose']
    if (mode === 'kill') {
      for (const tid of input.targetIds) {
        snippet = appendRecordSnippet(
          snippet,
          composeDeathReviveSnippet({
            actorName: playerMentionToken(tid),
            optionId: 'died',
          }),
        )
      }
      icons.push('death-revive')
    }
    return { snippet, icons, isFangGuJump: false }
  }

  let snippet = composeChooseSnippet({
    actorName: input.actorToken,
    optionId: 'choose-players',
    targetNames: input.targetIds.map(playerMentionToken),
    note: input.note,
    actionPrefix: input.actionPrefix,
  })
  const icons: PlayerRecordActionId[] = ['choose']
  if (input.syncTargetEffect && input.followUp) {
    if (input.followUp.kind === 'target-poisoned') {
      for (const tid of input.targetIds) {
        snippet = appendRecordSnippet(
          snippet,
          composeStatusAnomalySnippet({
            actorName: playerMentionToken(tid),
            optionId: 'poisoned',
          }),
        )
      }
      icons.push('poison-drunk')
    } else if (input.followUp.kind === 'target-drunk') {
      for (const tid of input.targetIds) {
        snippet = appendRecordSnippet(
          snippet,
          composeStatusAnomalySnippet({
            actorName: playerMentionToken(tid),
            optionId: 'drunk',
          }),
        )
      }
      icons.push('poison-drunk')
    } else if (input.followUp.kind === 'target-died') {
      for (const tid of input.targetIds) {
        snippet = appendRecordSnippet(
          snippet,
          composeDeathReviveSnippet({
            actorName: playerMentionToken(tid),
            optionId: 'died',
          }),
        )
      }
      icons.push('death-revive')
    } else if (input.followUp.kind === 'target-revived') {
      for (const tid of input.targetIds) {
        snippet = appendRecordSnippet(
          snippet,
          composeDeathReviveSnippet({
            actorName: playerMentionToken(tid),
            optionId: 'revived',
          }),
        )
      }
      icons.push('death-revive')
    } else if (input.followUp.kind === 'actor-died') {
      snippet = appendRecordSnippet(
        snippet,
        composeDeathReviveSnippet({
          actorName: input.actorToken,
          optionId: 'died',
        }),
      )
      icons.push('death-revive')
    } else if (input.followUp.kind === 'custom-effect') {
      const effectText = buildCustomEffectSnippet(input.followUp, {
        actorToken: input.actorToken,
        targetTokens: input.targetIds.map(playerMentionToken),
      })
      if (effectText) {
        snippet = appendRecordSnippet(snippet, effectText)
      }
      icons.push(input.followUp.effectIcon)
      if (input.followUp.extraIcons) {
        icons.push(...input.followUp.extraIcons)
      }
    }
  }
  return { snippet, icons }
}

export function computeLiveStepPreview(
  state: RecordComposerState,
  ctx: RecordComposerContext,
): { snippet: string; icon?: PlayerRecordActionId } | null {
  const { match, activePhasePlayers } = ctx
  const { pending, abilityChain, recordPicker } = state

  if (
    recordPicker === 'group-multi-role-picker' &&
    pending.pendingGroupId &&
    pending.pendingGroupActionId &&
    pending.pendingGroupRoleIds.length > 0
  ) {
    const groupAction = findActiveGroupSubAction(
      pending.pendingGroupId,
      pending.pendingGroupActionId,
    )
    const mentions = pending.pendingGroupRoleIds
      .map((id) => match.script.roles.find((r) => r.id === id))
      .filter((r): r is RoleDef => Boolean(r))
      .map(roleMention)
    if (mentions.length > 0) {
      const recipientToken = groupAction?.supportsRecipient
        ? resolveGroupRecipientToken(
            pending.pendingGroupRecipient,
            match,
            activePhasePlayers,
          )
        : undefined
      return {
        snippet: composeGroupSubActionSnippet({
          groupId: pending.pendingGroupId,
          actionId: pending.pendingGroupActionId,
          recipientToken,
          roleMentions: mentions,
          actorMemberTokens: memberTokensForGroup(
            match,
            activePhasePlayers,
            pending.pendingGroupId,
          ),
        }),
        icon: groupAction?.logIcon,
      }
    }
  }

  if (
    recordPicker === 'global-announce-winner-custom' &&
    pending.customWinnerText.trim()
  ) {
    return {
      snippet: composeAnnounceWinnerSnippet({
        optionId: 'custom-wins',
        customAlignment: pending.customWinnerText.trim(),
      }),
    }
  }

  if (recordPicker === 'global-field-stats-today-votes') {
    return {
      snippet: buildTodayVotesReport(pending.todayVotesSelectedIds, match),
    }
  }

  if (
    recordPicker === 'custom-quick-action' &&
    pending.pendingCustomQuickAction?.isScriptGlobal &&
    isCustomQuickActionPipelineComplete(
      pending.pendingCustomQuickAction,
      pending.customQuickActionValues,
      pending.customQuickActionBranchPicks,
    )
  ) {
    const snippet = renderCustomQuickActionPipeline(
      pending.pendingCustomQuickAction,
      {
        actorToken: '',
        values: pending.customQuickActionValues,
        branchPicks: pending.customQuickActionBranchPicks,
        roles: match.script.roles,
      },
    )
    if (snippet) {
      return { snippet, icon: 'custom' }
    }
  }

  const subject = resolveActiveSubject(state, ctx)
  if (!subject) return null
  const actorToken = subject.actorToken
  const causePlayerName = resolveCauseToken(state)

  if (recordPicker === 'nominate-votes' && pending.pendingNominateOptionId) {
    const votes = Number.parseInt(pending.nominateVoteCount, 10)
    const safeVotes = Number.isFinite(votes) ? votes : 0
    const voterTokens =
      pending.nominateVoterMode === 'show'
        ? pending.nominateVoterIds.map(playerMentionToken)
        : undefined
    if (state.nominationSplit?.kind === 'vote') {
      return {
        snippet: composeSplitNominationVoteSnippet({
          nominatorToken: playerMentionToken(state.nominationSplit.nominatorId),
          targetToken: state.nominationSplit.targetId
            ? playerMentionToken(state.nominationSplit.targetId)
            : undefined,
          targetStoryteller: state.nominationSplit.targetStoryteller,
          voteCount: safeVotes,
          voterTokens,
        }),
        icon: 'nominate-execute',
      }
    }
    const nominateOpt = getNominateExecuteOptions().find(
      (o) => o.id === pending.pendingNominateOptionId,
    )
    if (
      nominateOpt &&
      (!nominateOpt.needsTargetPlayer || pending.pendingNominateTargetId)
    ) {
      return {
        snippet: composeNominateExecuteSnippet({
          actorName: actorToken,
          optionId: pending.pendingNominateOptionId,
          targetName: pending.pendingNominateTargetId
            ? playerMentionToken(pending.pendingNominateTargetId)
            : undefined,
          votes: safeVotes,
          voterNames: voterTokens,
          actionPrefix: resolveActionPrefix(state, subject, 'active'),
        }),
        icon: 'nominate-execute',
      }
    }
  }

  if (recordPicker === 'choose-players' && pending.choosePlayerIds.length > 0) {
    const { snippet } = buildChoosePlayersSnippet({
      actorToken,
      targetIds: pending.choosePlayerIds,
      note: pending.chooseNoteText.trim() || undefined,
      followUp: pending.claimActionMode ? null : abilityChain.chooseFollowUp,
      syncTargetEffect: pending.claimActionMode
        ? false
        : abilityChain.chooseSyncTargetEffect,
      fangGuMode: pending.claimActionMode ? 'none' : abilityChain.chooseFangGuMode,
      scriptRoles: match.script.roles,
      actionPrefix: resolveActionPrefix(state, subject, 'active'),
    })
    return { snippet, icon: 'choose' }
  }

  if (recordPicker === 'choose-custom' && pending.customChooseText.trim()) {
    return {
      snippet: composeChooseSnippet({
        actorName: actorToken,
        optionId: 'choose-custom',
        customText: pending.customChooseText.trim(),
        actionPrefix: resolveActionPrefix(state, subject, 'active'),
      }),
      icon: 'choose',
    }
  }

  if (recordPicker === 'learn-number' && pending.learnNumberValue.trim()) {
    return {
      snippet: composeLearnSnippet({
        actorName: abilityChain.chainOmitActor ? '' : actorToken,
        optionId: 'learn-number',
        numberValue: pending.learnNumberValue.trim(),
        numberSuffix: pending.learnNumberSuffix.trim() || undefined,
        actionPrefix: abilityChain.chainOmitActor
          ? undefined
          : resolveActionPrefix(state, subject, 'active'),
      }),
      icon: 'learn',
    }
  }

  if (recordPicker === 'learn-players' && pending.learnPlayerIds.length > 0) {
    return {
      snippet: composeLearnSnippet({
        actorName: actorToken,
        optionId: 'learn-players',
        targetNames: pending.learnPlayerIds.map(playerMentionToken),
        note: pending.learnNoteText.trim() || undefined,
        actionPrefix: resolveActionPrefix(state, subject, 'active'),
      }),
      icon: 'learn',
    }
  }

  if (recordPicker === 'learn-roles' && pending.learnRoleIds.length > 0) {
    const mentions = pending.learnRoleIds
      .map((id) => match.script.roles.find((r) => r.id === id))
      .filter((r): r is RoleDef => Boolean(r))
      .map(roleMention)
    if (mentions.length > 0) {
      return {
        snippet: composeLearnSnippet({
          actorName: abilityChain.chainOmitActor ? '' : actorToken,
          optionId: 'learn-roles',
          roleNames: mentions,
          note: pending.learnNoteText.trim() || undefined,
          actionPrefix: abilityChain.chainOmitActor
            ? undefined
            : resolveActionPrefix(state, subject, 'active'),
        }),
        icon: 'learn',
      }
    }
  }

  if (recordPicker === 'learn-custom' && pending.customLearnText.trim()) {
    return {
      snippet: composeLearnSnippet({
        actorName: actorToken,
        optionId: 'learn-custom',
        customText: pending.customLearnText.trim(),
        actionPrefix: resolveActionPrefix(state, subject, 'active'),
      }),
      icon: 'learn',
    }
  }

  if (
    recordPicker === 'status-anomaly-custom' &&
    pending.pendingStatusOptionId &&
    normalizeCustomStatusLabel(pending.customStatusText)
  ) {
    const normalized = normalizeCustomStatusLabel(pending.customStatusText)
    return {
      snippet: composeStatusAnomalySnippet({
        actorName: actorToken,
        optionId: pending.pendingStatusOptionId,
        customText: normalized,
        causePlayerName,
        actionPrefix: resolveActionPrefix(state, subject, 'passive'),
      }),
      icon: 'poison-drunk',
    }
  }

  if (
    recordPicker === 'role-change-alignment-custom' &&
    pending.pendingRoleChangeOptionId &&
    pending.pendingAlignmentOptionId &&
    pending.customAlignmentText.trim()
  ) {
    const pendingRole = pending.pendingRoleChangeRoleId
      ? match.script.roles.find((r) => r.id === pending.pendingRoleChangeRoleId)
      : undefined
    const pendingOverrideRole =
      pending.pendingRoleChangeOverrideEnabled &&
      pending.pendingRoleChangeOverrideRoleId
        ? match.script.roles.find(
            (r) => r.id === pending.pendingRoleChangeOverrideRoleId,
          )
        : undefined
    return {
      snippet: composeRoleChangeSnippet({
        actorName: actorToken,
        optionId: pending.pendingRoleChangeOptionId,
        roleName: pendingRole ? roleMention(pendingRole) : undefined,
        overrideRoleName: pendingOverrideRole
          ? roleMention(pendingOverrideRole)
          : undefined,
        alignmentId: pending.pendingAlignmentOptionId,
        customAlignment: pending.customAlignmentText.trim(),
        causePlayerName,
        actionPrefix: resolveActionPrefix(state, subject, 'passive'),
      }),
      icon: 'role-change',
    }
  }

  if (recordPicker === 'claim-role-custom' && pending.customClaimText.trim()) {
    return {
      snippet: composeClaimRoleSnippet({
        actorName: actorToken,
        customClaim: pending.customClaimText.trim(),
        actionPrefix: resolveActionPrefix(state, subject, 'active'),
      }),
      icon: 'claim-role',
    }
  }

  if (
    recordPicker === 'gain-ability-custom' &&
    pending.customAbilityText.trim()
  ) {
    const abilityTarget = pending.pendingAbilityTargetPlayerId
      ? playerMentionToken(pending.pendingAbilityTargetPlayerId)
      : actorToken
    const effectiveCause = pending.pendingAbilityTargetPlayerId
      ? resolveCauseToken(state) ?? actorToken
      : causePlayerName
    const effectivePrefix = pending.pendingAbilityTargetPlayerId
      ? ''
      : resolveActionPrefix(state, subject, 'passive')
    return {
      snippet:
        pending.pendingAbilityMode === 'lose'
          ? composeLoseAbilitySnippet({
              actorName: abilityTarget,
              kind: 'custom',
              customAbility: pending.customAbilityText.trim(),
              causePlayerName: effectiveCause,
              actionPrefix: effectivePrefix,
            })
          : composeGainAbilitySnippet({
              actorName: abilityTarget,
              customAbility: pending.customAbilityText.trim(),
              causePlayerName: effectiveCause,
              actionPrefix: effectivePrefix,
            }),
      icon: 'gain-ability',
    }
  }

  if (recordPicker === 'mad-custom' && pending.customMadText.trim()) {
    return {
      snippet: composeMadnessSnippet({
        actorName: actorToken,
        optionId: 'mad-custom',
        customText: pending.customMadText.trim(),
        causePlayerName,
        actionPrefix: resolveActionPrefix(state, subject, 'passive'),
      }),
      icon: 'mad',
    }
  }

  if (
    recordPicker === 'custom-quick-action' &&
    pending.pendingCustomQuickAction &&
    isCustomQuickActionPipelineComplete(
      pending.pendingCustomQuickAction,
      pending.customQuickActionValues,
      pending.customQuickActionBranchPicks,
    )
  ) {
    const snippet = renderCustomQuickActionPipeline(
      pending.pendingCustomQuickAction,
      {
        actorToken,
        actionPrefix: resolveActionPrefix(state, subject, 'active'),
        claimMode: pending.claimActionMode,
        values: pending.customQuickActionValues,
        branchPicks: pending.customQuickActionBranchPicks,
        roles: match.script.roles,
      },
    )
    if (snippet) {
      return { snippet, icon: 'custom' }
    }
  }

  return null
}

function withClearedSteps(state: RecordComposerState): RecordComposerState {
  return {
    ...state,
    pending: EMPTY_RECORD_STEP_PENDING,
    abilityChain: INITIAL_ABILITY_CHAIN_STATE,
    nominationSplit: null,
    proxyReport: null,
  }
}

function preserveEditSessionFields(
  prev: ComposerSession,
): Pick<ComposerSession, 'editingEventId' | 'editingOriginal'> {
  return {
    ...(prev.editingEventId ? { editingEventId: prev.editingEventId } : {}),
    ...(prev.editingOriginal ? { editingOriginal: prev.editingOriginal } : {}),
  }
}

function resetComposerFields(
  state: RecordComposerState,
  overrides?: Partial<RecordComposerState>,
): RecordComposerState {
  return {
    ...state,
    actorIds: [''],
    actorSlotIndex: 0,
    actionId: '',
    customActionText: '',
    customActionColor: CUSTOM_ACTION_DEFAULT_COLOR,
    targetIds: [''],
    targetSlotIndex: 0,
    text: '',
    draftIcons: [],
    draftStatusPatches: [],
    draftVoteRecords: [],
    draftFangGuJump: false,
    draftCustomQuickActionIds: [],
    draftCustomQuickActionGroupId: undefined,
    draftImages: [],
    imageUploadError: null,
    uploadingImages: false,
    editingRawText: false,
    recordStepHistory: [],
    pending: EMPTY_RECORD_STEP_PENDING,
    abilityChain: INITIAL_ABILITY_CHAIN_STATE,
    recordPicker: 'root',
    editDirty: false,
    nominationSplit: null,
    proxyReport: null,
    ...overrides,
  }
}

function pushCurrentStep(state: RecordComposerState): RecordFlowSnapshot[] {
  return pushRecordFlowSnapshot(state.recordStepHistory, {
    prevText: state.text,
    prevDraftIcons: state.draftIcons,
    prevDraftStatusPatches: state.draftStatusPatches,
    prevDraftVoteRecords: state.draftVoteRecords,
    prevDraftFangGuJump: state.draftFangGuJump,
    prevDraftCustomQuickActionIds: state.draftCustomQuickActionIds,
    abilityChainSnapshot: {
      ...state.abilityChain,
      ...(state.proxyReport ? { __proxyReport: { ...state.proxyReport } } : {}),
    },
    picker: state.recordPicker,
    pending: state.pending,
  })
}

function enterReady(
  state: RecordComposerState,
  openEditor = false,
): RecordComposerState {
  return {
    ...withClearedSteps(state),
    editingRawText: openEditor,
    recordPicker: 'ready',
  }
}

function finishRecordAction(
  state: RecordComposerState,
  snippet: string,
  icon?: PlayerRecordActionId | readonly PlayerRecordActionId[],
  openEditor = false,
  statusPatches?: readonly StatusPatch[],
  voteRecords?: readonly PhaseVoteRecord[],
  isFangGuJump = false,
  extraCustomQuickActionIds?: readonly string[],
  extraCustomQuickActionGroupId?: GroupEntityId,
): RecordComposerState {
  const nextHistory = pushCurrentStep(state)
  const nextText = appendRecordSnippet(state.text, snippet)
  const iconList = icon ? (Array.isArray(icon) ? icon : [icon]) : []
  const nextIcons = iconList.reduce(mergeRecordIcons, state.draftIcons)
  const nextPatches =
    statusPatches && statusPatches.length > 0
      ? [...state.draftStatusPatches, ...statusPatches]
      : state.draftStatusPatches
  const nextVoteRecords =
    voteRecords && voteRecords.length > 0
      ? [...state.draftVoteRecords, ...voteRecords]
      : state.draftVoteRecords
  const nextCustomQuickActionIds =
    extraCustomQuickActionIds && extraCustomQuickActionIds.length > 0
      ? Array.from(
          new Set([
            ...state.draftCustomQuickActionIds,
            ...extraCustomQuickActionIds,
          ]),
        )
      : state.draftCustomQuickActionIds

  return enterReady(
    {
      ...state,
      recordStepHistory: nextHistory,
      text: nextText,
      draftIcons: nextIcons,
      draftStatusPatches: nextPatches,
      draftVoteRecords: nextVoteRecords,
      draftFangGuJump: state.draftFangGuJump || isFangGuJump,
      draftCustomQuickActionIds: nextCustomQuickActionIds,
      ...(extraCustomQuickActionGroupId
        ? { draftCustomQuickActionGroupId: extraCustomQuickActionGroupId }
        : {}),
    },
    openEditor,
  )
}

function resolveSubjectHomePicker(state: RecordComposerState): RecordPicker {
  if (state.proxyReport?.active && state.proxyReport.roleId) {
    return 'claim-role-followup'
  }
  if (state.pending.pendingClaimFollowUpRoleId) {
    return 'claim-role-followup'
  }
  if (
    state.pending.pendingGroupId === 'storyteller' &&
    state.pending.pendingStorytellerAbilityRoleId
  ) {
    return 'group-storyteller-ability'
  }
  if (
    state.pending.pendingPlayerId ||
    state.pending.pendingMultiPlayerIds.length > 0
  ) {
    return 'player'
  }
  if (state.pending.pendingGroupId) {
    return 'group-menu'
  }
  return 'root'
}

function navigateToSubjectHome(state: RecordComposerState): RecordComposerState {
  if (state.proxyReport?.active && state.proxyReport.roleId) {
    return {
      ...state,
      abilityChain: INITIAL_ABILITY_CHAIN_STATE,
      pending: {
        ...state.pending,
        pendingCausePlayerId: null,
        claimActionMode: true,
        roleChangeQuery: '',
      },
      proxyReport: { ...state.proxyReport, step: 'followup' },
      recordPicker: 'claim-role-followup',
    }
  }
  return {
    ...state,
    abilityChain: INITIAL_ABILITY_CHAIN_STATE,
    nominationSplit: null,
    proxyReport: null,
    pending: {
      ...state.pending,
      pendingCausePlayerId: null,
      claimActionMode: false,
      roleChangeQuery: '',
    },
    recordPicker: resolveSubjectHomePicker(state),
  }
}

function commitRecordEvent(
  state: RecordComposerState,
  draftText: string,
  icons: readonly PlayerRecordActionId[],
  extraStatusPatches?: readonly StatusPatch[],
  ctx?: RecordComposerContext,
  extraVoteRecords?: readonly PhaseVoteRecord[],
  extraFangGuJump = false,
  extraCustomQuickActionIds?: readonly string[],
  extraCustomQuickActionGroupId?: GroupEntityId,
  extraPayload?: Record<string, unknown>,
): RecordComposerTransition {
  if (!state.session) return { state }
  const finalText = formatRecordFinalText(draftText, state.endWithPeriod)
  if (!finalText && state.draftImages.length === 0) return { state }
  const filledActors = state.actorIds.filter(isPlayerActorOrTargetId)
  const isStorytellerContext =
    state.pending.pendingGroupId === 'storyteller' ||
    state.session.lockedActorGroupId === 'storyteller'
  const resolvedSubjectActors =
    filledActors.length > 0 || !ctx
      ? filledActors
      : (resolveActiveSubject(state, ctx)?.memberPlayerIds ?? [])
  const subjectActors =
    resolvedSubjectActors.length > 0
      ? resolvedSubjectActors
      : !isStorytellerContext && state.session.entryPlayerId
        ? [state.session.entryPlayerId]
        : []
  const filledTargets = state.targetIds.filter((id) => id.length > 0)
  const statusApply = [
    ...state.draftStatusPatches,
    ...(extraStatusPatches ?? []),
  ]
  const voteRecords = [
    ...state.draftVoteRecords,
    ...(extraVoteRecords ?? []),
  ]
  const payloadObj: Record<string, unknown> = {}
  if (icons.length > 0) payloadObj.logIcons = [...icons]
  if (voteRecords.length > 0) payloadObj.voteRecords = voteRecords
  if (state.draftFangGuJump || extraFangGuJump) {
    payloadObj[FANG_GU_JUMP_PAYLOAD_KEY] = true
  }
  const mergedCustomQuickActionIds = Array.from(
    new Set([
      ...state.draftCustomQuickActionIds,
      ...(extraCustomQuickActionIds ?? []),
    ]),
  )
  if (mergedCustomQuickActionIds.length > 0) {
    payloadObj[CUSTOM_QUICK_ACTION_PAYLOAD_KEY] = mergedCustomQuickActionIds
  }
  const mergedGroupQuickActionId =
    extraCustomQuickActionGroupId ?? state.draftCustomQuickActionGroupId
  if (mergedGroupQuickActionId) {
    payloadObj[CUSTOM_QUICK_ACTION_GROUP_PAYLOAD_KEY] = mergedGroupQuickActionId
  }
  if (
    !state.session.editingEventId &&
    state.session.focusNightSlotKey &&
    subjectActors.some((pid) =>
      state.session!.focusNightSlotKey!.startsWith(`${pid}::`),
    )
  ) {
    payloadObj.nightSlotKey = state.session.focusNightSlotKey
  }
  if (state.nominationSplit?.kind === 'session-note') {
    payloadObj[NOMINATION_SESSION_ID_PAYLOAD_KEY] =
      state.nominationSplit.sessionId
  }
  if (extraPayload) {
    Object.assign(payloadObj, extraPayload)
  }
  const snapshot = captureComposerSnapshot(state)
  if (snapshot) {
    payloadObj[COMPOSER_SNAPSHOT_PAYLOAD_KEY] = snapshot
  }

  if (state.session.editingEventId) {
    return {
      state: resetComposerFields(state, { session: null }),
      updateEvent: {
        eventId: state.session.editingEventId,
        patch: {
          phaseId: state.session.phaseId,
          text: finalText,
          images: state.draftImages,
          actorPlayerIds: subjectActors,
          targetPlayerIds: filledTargets,
          payload: payloadObj,
          statusApply,
        },
      },
    }
  }

  const commitEvent: RecordEventInput = {
    phaseId: state.session.phaseId,
    typeId: 'announce',
    text: finalText,
    actorPlayerIds: subjectActors.length > 0 ? subjectActors : undefined,
    targetPlayerIds: filledTargets.length > 0 ? filledTargets : undefined,
    payload: Object.keys(payloadObj).length > 0 ? payloadObj : undefined,
    images: state.draftImages.length > 0 ? state.draftImages : undefined,
    statusApply: statusApply.length > 0 ? statusApply : undefined,
  }
  return {
    state: resetComposerFields(state, { session: null }),
    commitEvent,
  }
}

function openPlayerPicker(
  state: RecordComposerState,
  player: Player,
): RecordComposerState {
  return {
    ...withClearedSteps(state),
    pending: {
      ...EMPTY_RECORD_STEP_PENDING,
      pendingPlayerId: player.id,
    },
    targetIds: [player.id],
    targetSlotIndex: 0,
    editingRawText: false,
    recordPicker: 'player',
  }
}

function fallbackToRoot(state: RecordComposerState): RecordComposerState {
  return {
    ...state,
    abilityChain: INITIAL_ABILITY_CHAIN_STATE,
    recordPicker: 'root',
    pending: {
      ...EMPTY_RECORD_STEP_PENDING,
    },
  }
}

function setActorAtIndex(
  state: RecordComposerState,
  index: number,
  nextActorId: string,
): RecordComposerState {
  if (index < 0 || index >= state.actorIds.length) {
    return { ...state, actorSlotIndex: index, pickField: 'actor' }
  }
  const next = state.actorIds.slice()
  next[index] = nextActorId
  return {
    ...state,
    actorIds: next,
    actorSlotIndex: index,
    pickField: 'actor',
  }
}

function setTargetAtIndex(
  state: RecordComposerState,
  index: number,
  playerId: string,
): RecordComposerState {
  if (index < 0 || index >= state.targetIds.length) {
    return { ...state, targetSlotIndex: index, pickField: 'target' }
  }
  const next = state.targetIds.slice()
  next[index] = playerId
  return {
    ...state,
    targetIds: next,
    targetSlotIndex: index,
    pickField: 'target',
  }
}

function advanceChoosePlayersFollowUpState(
  state: RecordComposerState,
  ctx: RecordComposerContext,
  selectedTargetIds: readonly string[],
  snapshotBaseState: RecordComposerState = state,
): RecordComposerState {
  const subject = resolveActiveSubject(state, ctx)
  const followUp = state.pending.claimActionMode
    ? isChooseWizardFollowUp(state.abilityChain.chooseFollowUp)
      ? state.abilityChain.chooseFollowUp
      : null
    : state.abilityChain.chooseFollowUp
  if (
    !subject ||
    selectedTargetIds.length === 0 ||
    !isChooseWizardFollowUp(followUp)
  ) {
    return state
  }
  const snippet = composeChooseSnippet({
    actorName: subject.actorToken,
    optionId: 'choose-players',
    targetNames: selectedTargetIds.map(playerMentionToken),
    note: state.pending.chooseNoteText.trim() || undefined,
    actionPrefix: resolveActionPrefix(state, subject, 'active'),
  })
  const nextHistory = pushCurrentStep(snapshotBaseState)
  const nextText = appendRecordSnippet(state.text, snippet)
  const nextIcons = mergeRecordIcons(state.draftIcons, 'choose')
  const baseState: RecordComposerState = {
    ...state,
    recordStepHistory: nextHistory,
    text: nextText,
    draftIcons: nextIcons,
    pending: {
      ...state.pending,
      roleChangeQuery: '',
    },
    abilityChain: {
      ...state.abilityChain,
      lastWizardFollowUp: {
        followUp,
        expectedCount: state.abilityChain.chooseExpectedCount,
      },
      chooseFollowUp: null,
      chooseExpectedCount: null,
      chainOmitActor: true,
    },
  }

  if (followUp.kind === 'learn-yes-no') {
    return {
      ...baseState,
      pending: {
        ...baseState.pending,
        pendingLearnOptionId: 'learn-yes-no',
        learnYesNoNote: '',
      },
      recordPicker: 'learn-yes-no',
    }
  }
  if (followUp.kind === 'learn-number') {
    return {
      ...baseState,
      pending: {
        ...baseState.pending,
        pendingLearnOptionId: 'learn-number',
        learnNumberValue: '0',
        learnNumberSuffix: '',
      },
      abilityChain: {
        ...baseState.abilityChain,
        suggestedNumberSuffix: followUp.suggestedSuffix ?? null,
      },
      recordPicker: 'learn-number',
    }
  }
  if (followUp.kind === 'learn-role-of-chosen') {
    return {
      ...baseState,
      pending: {
        ...baseState.pending,
        pendingLearnOptionId: 'learn-player-is-role',
        learnPlayerIds: [selectedTargetIds[0]!],
      },
      recordPicker: 'learn-player-is-role-role',
    }
  }
  if (followUp.kind === 'learn-alignment') {
    return {
      ...baseState,
      pending: {
        ...baseState.pending,
        pendingLearnOptionId: 'learn-alignment',
        learnAlignmentTargetId: selectedTargetIds[0] ?? '',
      },
      recordPicker: 'learn-alignment',
    }
  }
  return {
    ...baseState,
    pending: {
      ...baseState.pending,
      pendingLearnOptionId: 'learn-roles',
      learnRoleIds: [],
      learnNoteText: followUp.note ?? '',
    },
    recordPicker: 'learn-roles',
  }
}

function resolveRoleChangeTarget(
  state: RecordComposerState,
  subject: ActiveActorSubject,
): {
  targetToken: string
  causePlayerName?: string
  actionPrefix: string
  storytellerPrefix: boolean
} {
  const { pending } = state
  if (pending.pendingRoleChangeFromStoryteller && pending.pendingRoleChangeTargetPlayerId) {
    return {
      targetToken: playerMentionToken(pending.pendingRoleChangeTargetPlayerId),
      causePlayerName: undefined,
      actionPrefix: '',
      storytellerPrefix: true,
    }
  }
  if (pending.pendingRoleChangeTargetPlayerId && subject.kind === 'player' && pending.pendingRoleChangeTargetPlayerId !== subject.player.id) {
    return {
      targetToken: playerMentionToken(pending.pendingRoleChangeTargetPlayerId),
      causePlayerName: resolveCauseToken(state) ?? subject.actorToken,
      actionPrefix: '',
      storytellerPrefix: false,
    }
  }
  return {
    targetToken: subject.actorToken,
    causePlayerName: resolveCauseToken(state),
    actionPrefix: resolveActionPrefix(state, subject, 'passive'),
    storytellerPrefix: false,
  }
}

function advanceAfterRoleChangeRolePickedState(
  state: RecordComposerState,
  subject: ActiveActorSubject,
  perceivedRole: RoleDef | undefined,
  overrideRole?: RoleDef,
): RecordComposerState {
  const optionId = state.pending.pendingRoleChangeOptionId
  if (!optionId) {
    return { ...state, recordPicker: 'role-change' }
  }
  if (optionId === 'role-and-alignment') {
    return {
      ...state,
      pending: {
        ...state.pending,
        pendingRoleChangeRoleId: perceivedRole?.id ?? overrideRole?.id ?? null,
        pendingRoleChangeOverrideRoleId: perceivedRole ? (overrideRole?.id ?? null) : null,
        pendingRoleChangeOverrideEnabled: Boolean(perceivedRole && overrideRole),
        pendingAlignmentOptionId: null,
        customAlignmentText: '',
      },
      recordPicker: 'role-change-alignment',
    }
  }
  const actualRole = perceivedRole ?? overrideRole
  if (!actualRole) return state
  const rcTarget = resolveRoleChangeTarget(state, subject)
  return finishRecordAction(
    {
      ...state,
      pending: {
        ...state.pending,
        pendingRoleChangeTargetPlayerId: null,
        pendingRoleChangeFromStoryteller: false,
        pendingRoleChangeOverrideEnabled: false,
        pendingRoleChangeOverrideRoleId: null,
        pendingRoleChangeRoleId: null,
      },
    },
    composeRoleChangeSnippet({
      actorName: rcTarget.targetToken,
      optionId,
      roleName: roleMention(actualRole),
      overrideRoleName: perceivedRole && overrideRole ? roleMention(overrideRole) : undefined,
      causePlayerName: rcTarget.causePlayerName,
      actionPrefix: rcTarget.actionPrefix,
      storytellerPrefix: rcTarget.storytellerPrefix,
    }),
    'role-change',
  )
}

function finalizeChoosePlayerRoleChange(
  state: RecordComposerState,
  ctx: RecordComposerContext,
  subject: ActiveActorSubject,
  targetId: string,
  perceivedRole: RoleDef,
  overrideRole?: RoleDef,
): RecordComposerState {
  const { pending, abilityChain } = state
  const sortedPlayers = ctx.activePhasePlayers
    .slice()
    .sort((a, b) => a.seatIndex - b.seatIndex)
  const targetEffective = sortedPlayers.find((p) => p.id === targetId)
  const targetToken = playerMentionToken(targetId)
  const trueRole = overrideRole ?? perceivedRole
  const actionPrefix = resolveActionPrefix(state, subject, 'active')
  let snippet = composeChooseSnippet({
    actorName: subject.actorToken,
    optionId: 'choose-player-and-role',
    targetNames: [targetToken],
    roleName: roleMention(trueRole),
    actionPrefix,
  })
  const icons: PlayerRecordActionId[] = ['choose']

  const condEval = abilityChain.choosePlayerRoleCondition
    ? evaluateAbilityCondition(abilityChain.choosePlayerRoleCondition, {
        selectedPlayers: targetEffective ? [targetEffective] : [],
        selectedRole: trueRole,
        allPlayers: sortedPlayers,
        roles: ctx.match.script.roles,
      })
    : null
  const shouldApplyFollowUp = abilityChain.choosePlayerRoleCondition
    ? abilityChain.chooseRoleAutoCondition && condEval?.status === 'met'
    : true

  if (shouldApplyFollowUp) {
    const alignId = pending.pendingChooseRoleAlignmentId
    const customAlign = pending.pendingChooseRoleCustomAlignment.trim()
    const useAlign =
      alignId === 'good' ||
      alignId === 'evil' ||
      (alignId === 'custom' && customAlign.length > 0)
    snippet = appendRecordSnippet(
      snippet,
      composeRoleChangeSnippet({
        actorName: targetToken,
        optionId: useAlign ? 'role-and-alignment' : 'role-only',
        roleName: roleMention(perceivedRole),
        overrideRoleName: overrideRole ? roleMention(overrideRole) : undefined,
        ...(useAlign ? { alignmentId: alignId, customAlignment: customAlign } : {}),
      }),
    )
    icons.push('role-change')
  }

  return finishRecordAction(
    {
      ...state,
      pending: {
        ...pending,
        pendingRoleChangeRoleId: null,
        pendingRoleChangeOverrideEnabled: false,
        pendingRoleChangeOverrideRoleId: null,
        pendingChooseRoleAlignmentId: null,
        pendingChooseRoleCustomAlignment: '',
      },
    },
    snippet,
    icons,
  )
}

function reduceSubmitComposer(
  state: RecordComposerState,
  ctx: RecordComposerContext,
): RecordComposerTransition {
  const { session } = state
  if (!session) return { state }

  if (session.mode === 'image') {
    if (state.draftImages.length === 0) return { state }
    const caption = formatRecordFinalText(state.text, state.endWithPeriod)
    const snapshot = captureComposerSnapshot(state)
    const payloadObj: Record<string, unknown> = snapshot
      ? { [COMPOSER_SNAPSHOT_PAYLOAD_KEY]: snapshot }
      : {}
    if (session.editingEventId) {
      return {
        state: resetComposerFields(state, { session: null }),
        updateEvent: {
          eventId: session.editingEventId,
          patch: {
            phaseId: session.phaseId,
            text: caption,
            images: state.draftImages,
            payload: payloadObj,
          },
        },
      }
    }
    const commitEvent: RecordEventInput = {
      phaseId: session.phaseId,
      typeId: 'custom',
      text: caption,
      ...(Object.keys(payloadObj).length > 0 ? { payload: payloadObj } : {}),
      images: state.draftImages,
    }
    return {
      state: resetComposerFields(state, { session: null }),
      commitEvent,
    }
  }

  if (session.mode === 'custom') {
    const lockedIds =
      session.lockedActorPlayerId
        ? [session.lockedActorPlayerId]
        : session.lockedActorPlayerIds && session.lockedActorPlayerIds.length > 0
          ? session.lockedActorPlayerIds
          : null
    if (lockedIds) {
      const trimmedBody = state.text.trim()
      const rawSnippet = trimmedBody
        ? composeCustomTextLog({
            actorNames: lockedIds.map(playerMentionToken),
            text: trimmedBody,
          })
        : ''
      const mergedDraft = session.returnRecordDraft?.text.trim()
        ? appendRecordSnippet(session.returnRecordDraft.text, rawSnippet)
        : rawSnippet
      const finalText = formatRecordFinalText(mergedDraft, state.endWithPeriod)
      if (!finalText && state.draftImages.length === 0) return { state }
      const mergedIcons = mergeRecordIcons(
        session.returnRecordDraft?.draftIcons ?? [],
        'custom',
      )
      const snapshot = captureComposerSnapshot(state)
      const payloadObj: Record<string, unknown> = {
        logIcons: mergedIcons,
        ...(snapshot ? { [COMPOSER_SNAPSHOT_PAYLOAD_KEY]: snapshot } : {}),
      }
      if (
        !session.editingEventId &&
        session.focusNightSlotKey &&
        lockedIds.some((pid) =>
          session.focusNightSlotKey!.startsWith(`${pid}::`),
        )
      ) {
        payloadObj.nightSlotKey = session.focusNightSlotKey
      }
      if (session.editingEventId) {
        return {
          state: resetComposerFields(state, { session: null }),
          updateEvent: {
            eventId: session.editingEventId,
            patch: {
              phaseId: session.phaseId,
              text: finalText,
              actorPlayerIds: lockedIds,
              targetPlayerIds: [],
              payload: payloadObj,
              images: state.draftImages,
              statusApply: [],
            },
          },
        }
      }
      const commitEvent: RecordEventInput = {
        phaseId: session.phaseId,
        typeId: 'custom',
        text: finalText,
        actorPlayerIds: lockedIds,
        payload: payloadObj,
        images: state.draftImages.length > 0 ? state.draftImages : undefined,
      }
      return {
        state: resetComposerFields(state, {
          session: null,
          actorIds: [''],
          actorSlotIndex: 0,
          actionId: '',
          customActionText: '',
          customActionColor: CUSTOM_ACTION_DEFAULT_COLOR,
          targetIds: [''],
          targetSlotIndex: 0,
        }),
        commitEvent,
      }
    }

    const customActorMentions = session.lockedActorGroupId
      ? [
          formatGroupActorLabel(
            session.lockedActorGroupId,
            memberTokensForGroup(
              ctx.match,
              ctx.activePhasePlayers,
              session.lockedActorGroupId,
            ),
          ),
        ]
      : state.actorIds.map((id) => resolveActorOrTargetMention(id))
    const rawText = composeCustomTextLog({
      actorNames: customActorMentions,
      actionId: state.actionId,
      customActionText: state.customActionText,
      customActionColor: state.customActionColor,
      targetNames: state.targetIds.map((id) => resolveActorOrTargetMention(id)),
      text: state.text,
    })
    const finalText = formatRecordFinalText(rawText, state.endWithPeriod)
    if (!finalText && state.draftImages.length === 0) return { state }
    const filledActorPlayerIds = state.actorIds.filter(isPlayerActorOrTargetId)
    const filledTargetPlayerIds = state.targetIds.filter(isPlayerActorOrTargetId)
    const snapshot = captureComposerSnapshot(state)
    const payloadObj: Record<string, unknown> = {
      ...(state.actionId ? { actionId: state.actionId } : {}),
      ...(state.actionId === CUSTOM_ACTION_OPTION_ID &&
      state.customActionText.trim()
        ? { customActionText: state.customActionText.trim() }
        : {}),
      ...(state.nominationSplit?.kind === 'session-note'
        ? {
            [NOMINATION_SESSION_ID_PAYLOAD_KEY]:
              state.nominationSplit.sessionId,
          }
        : {}),
      ...(snapshot ? { [COMPOSER_SNAPSHOT_PAYLOAD_KEY]: snapshot } : {}),
    }
    if (
      !session.editingEventId &&
      session.focusNightSlotKey &&
      filledActorPlayerIds.some((pid) =>
        session.focusNightSlotKey!.startsWith(`${pid}::`),
      )
    ) {
      payloadObj.nightSlotKey = session.focusNightSlotKey
    }
    if (session.editingEventId) {
      return {
        state: resetComposerFields(state, { session: null }),
        updateEvent: {
          eventId: session.editingEventId,
          patch: {
            phaseId: session.phaseId,
            text: finalText,
            actorPlayerIds: filledActorPlayerIds,
            targetPlayerIds: filledTargetPlayerIds,
            payload: payloadObj,
            images: state.draftImages,
            statusApply: [],
          },
        },
      }
    }
    const commitEvent: RecordEventInput = {
      phaseId: session.phaseId,
      typeId: 'custom',
      text: finalText,
      actorPlayerIds:
        filledActorPlayerIds.length > 0 ? filledActorPlayerIds : undefined,
      targetPlayerIds:
        filledTargetPlayerIds.length > 0 ? filledTargetPlayerIds : undefined,
      payload: payloadObj,
      images: state.draftImages.length > 0 ? state.draftImages : undefined,
    }
    return {
      state: resetComposerFields(state, {
        session: null,
        actorIds: [''],
        actorSlotIndex: 0,
        actionId: '',
        customActionText: '',
        customActionColor: CUSTOM_ACTION_DEFAULT_COLOR,
        targetIds: [''],
        targetSlotIndex: 0,
      }),
      commitEvent,
    }
  }

  return commitRecordEvent(state, state.text, state.draftIcons, undefined, ctx)
}

function reduceSelectSeat(
  state: RecordComposerState,
  ctx: RecordComposerContext,
  playerId: string,
  defaultPhaseId?: string,
): RecordComposerState {
  const player = ctx.match.players.find((p) => p.id === playerId)
  if (!state.session) {
    if (!defaultPhaseId || !player) return state
    const fresh = resetComposerFields(state, {
      session: {
        phaseId: defaultPhaseId,
        mode: 'record',
        entryPlayerId: player.id,
      },
      actorIds: [''],
      actorSlotIndex: 0,
      actionId: '',
      customActionText: '',
      customActionColor: CUSTOM_ACTION_DEFAULT_COLOR,
      pickField: 'target',
      endWithPeriod: true,
    })
    return openPlayerPicker(fresh, player)
  }

  if (state.session.mode === 'record') {
    if (!player) return state
    const nextEntryPlayerId = resolveEntryPlayerOnSeatClick({
      currentEntryPlayerId: state.session.entryPlayerId,
      draftText: state.text,
      historyLength: state.recordStepHistory.length,
      clickedPlayerId: player.id,
    })
    const nextSession =
      nextEntryPlayerId !== state.session.entryPlayerId
        ? { ...state.session, entryPlayerId: nextEntryPlayerId }
        : state.session
    return openPlayerPicker({ ...state, session: nextSession }, player)
  }

  if (state.session.mode === 'image') {
    return state
  }

  if (
    state.session.lockedActorPlayerId ||
    (state.session.lockedActorPlayerIds &&
      state.session.lockedActorPlayerIds.length > 0)
  ) {
    if (!player) return state
    return { ...state, text: `${state.text}#${player.name}` }
  }

  const isActorLocked = Boolean(
    state.session.lockedActorGroupId ||
    state.session.lockedActorPlayerId ||
    (state.session.lockedActorPlayerIds &&
      state.session.lockedActorPlayerIds.length > 0),
  )
  if (state.pickField === 'actor' && !isActorLocked) {
    if (state.actorIds.length === 0) {
      return {
        ...state,
        actorIds: [playerId],
        actorSlotIndex: 0,
      }
    }
    return setActorAtIndex(state, state.actorSlotIndex, playerId)
  }
  if (state.targetIds.length === 0) {
    return {
      ...state,
      targetIds: [playerId],
      targetSlotIndex: 0,
    }
  }
  return setTargetAtIndex(state, state.targetSlotIndex, playerId)
}

function resolveGroupRecipientToken(
  recipient: string | null | undefined,
  match: Match,
  activePhasePlayers: readonly EffectivePlayer[],
): string | undefined {
  const trimmed = recipient?.trim()
  if (!trimmed) return undefined
  const groupId = parseGroupEntitySelectValue(trimmed)
  if (groupId) {
    return formatGroupActorLabel(
      groupId,
      memberTokensForGroup(match, activePhasePlayers, groupId),
    )
  }
  const hit = activePhasePlayers.find((p) => p.id === trimmed)
  return hit ? playerMentionToken(hit.id) : undefined
}

function buildGroupStatusPatches(
  playerId: string,
  effect?: GroupSubActionStatusEffect,
): StatusPatch[] | undefined {
  switch (effect) {
    case 'dead':
      return [{ playerId, op: 'add', statusId: 'dead' }]
    case 'alive':
      return [{ playerId, op: 'add', statusId: 'alive' }]
    case 'poisoned':
      return [{ playerId, op: 'add', statusId: 'poisoned' }]
    case 'drunk':
      return [{ playerId, op: 'add', statusId: 'drunk' }]
    case 'mad':
      return [{ playerId, op: 'add', statusId: 'mad' }]
    case 'clear-anomalies':
      return [
        { playerId, op: 'remove', statusId: 'poisoned' },
        { playerId, op: 'remove', statusId: 'drunk' },
        { playerId, op: 'remove', statusId: 'mad' },
      ]
    default:
      return undefined
  }
}

function reduceGroupAction(
  state: RecordComposerState,
  action: RecordComposerAction,
  ctx: RecordComposerContext,
): RecordComposerTransition {
  const { pending } = state
  switch (action.type) {
    case 'OPEN_GROUP_PICKER':
      return {
        state: {
          ...withClearedSteps(state),
          pending: { ...EMPTY_RECORD_STEP_PENDING, pendingGroupId: action.groupId },
          editingRawText: false,
          recordPicker: 'group-menu',
        },
      }
    case 'SET_GROUP_RECIPIENT':
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            pendingGroupRecipient: action.recipient,
          },
        },
      }
    case 'PICK_GROUP_SUB_ACTION': {
      const groupId = pending.pendingGroupId
      if (!groupId || !state.session) {
        return { state: { ...state, recordPicker: 'root' } }
      }
      const sub = action.action
      const recipientToken = sub.supportsRecipient
        ? resolveGroupRecipientToken(
            pending.pendingGroupRecipient,
            ctx.match,
            ctx.activePhasePlayers,
          )
        : undefined
      switch (sub.kind) {
        case 'sub-menu':
          return {
            state: {
              ...state,
              pending: {
                ...pending,
                pendingGroupParentActionId: sub.id,
                pendingGroupActionId: null,
              },
              recordPicker: 'group-submenu',
            },
          }
        case 'instant':
          return {
            state: finishRecordAction(
              state,
              composeGroupSubActionSnippet({
                groupId,
                actionId: sub.id,
                recipientToken,
                actorMemberTokens: memberTokensForGroup(
                  ctx.match,
                  ctx.activePhasePlayers,
                  groupId,
                ),
              }),
              sub.logIcon,
            ),
          }
        case 'instant-minions':
          return {
            state: finishRecordAction(
              state,
              composeGroupSubActionSnippet({
                groupId,
                actionId: sub.id,
                recipientToken,
                minionTokens: minionRefs(ctx.match, ctx.activePhasePlayers),
                actorMemberTokens: memberTokensForGroup(
                  ctx.match,
                  ctx.activePhasePlayers,
                  groupId,
                ),
              }),
              sub.logIcon,
            ),
          }
        case 'pick-player':
        case 'pick-player-then-role':
          return {
            state: {
              ...state,
              pending: {
                ...pending,
                pendingGroupActionId: sub.id,
                pendingGroupTargetPlayerId: null,
              },
              recordPicker: 'group-player-target',
            },
          }
        case 'pick-role':
          return {
            state: {
              ...state,
              pending: {
                ...pending,
                pendingGroupActionId: sub.id,
                roleChangeQuery: '',
              },
              recordPicker: 'group-role-picker',
            },
          }
        case 'pick-multi-roles':
          return {
            state: {
              ...state,
              pending: {
                ...pending,
                pendingGroupActionId: sub.id,
                pendingGroupRoleIds: [],
                roleChangeQuery: '',
              },
              recordPicker: 'group-multi-role-picker',
            },
          }
        case 'grant-award':
          return {
            state: {
              ...state,
              pending: {
                ...pending,
                pendingGroupActionId: sub.id,
                pendingGroupTargetPlayerId: null,
              },
              recordPicker: 'group-award-picker',
            },
          }
        case 'custom-composer':
          return {
            state: {
              ...state,
              actorIds: [groupEntitySelectValue(groupId)],
              actorSlotIndex: 0,
              actionId: sub.defaultActionId ?? '',
              customActionText: '',
              customActionColor: CUSTOM_ACTION_DEFAULT_COLOR,
              targetIds: [''],
              targetSlotIndex: 0,
              pickField: 'target',
              text: '',
              session: {
                phaseId: state.session.phaseId,
                mode: 'custom',
                entryPlayerId: state.session.entryPlayerId,
                lockedActorGroupId: groupId,
                returnToGroup: {
                  groupId,
                  parentActionId: pending.pendingGroupParentActionId ?? undefined,
                },
                returnRecordDraft: {
                  text: state.text,
                  draftIcons: [...state.draftIcons],
                },
                ...preserveEditSessionFields(state.session),
              },
            },
          }
      }
    }
    case 'PICK_GROUP_TARGET_PLAYER': {
      const groupId = pending.pendingGroupId
      const groupAction = findActiveGroupSubAction(
        groupId,
        pending.pendingGroupActionId,
      )
      if (!groupId || !groupAction) {
        return { state: { ...state, recordPicker: 'group-menu' } }
      }
      if (groupAction.id === 'st-change-player-role') {
        return {
          state: {
            ...state,
            pending: {
              ...pending,
              pendingGroupTargetPlayerId: action.player.id,
              pendingRoleChangeTargetPlayerId: action.player.id,
              pendingRoleChangeFromStoryteller: true,
              pendingRoleChangeOptionId: null,
              pendingRoleChangeRoleId: null,
              pendingRoleChangeOverrideEnabled: false,
              pendingRoleChangeOverrideRoleId: null,
              pendingAlignmentOptionId: null,
              customAlignmentText: '',
              pendingCausePlayerId: null,
              roleChangeQuery: '',
            },
            recordPicker: 'role-change',
          },
        }
      }
      if (groupAction.kind === 'pick-player-then-role') {
        return {
          state: {
            ...state,
            pending: {
              ...pending,
              pendingGroupTargetPlayerId: action.player.id,
              roleChangeQuery: '',
            },
            recordPicker: 'group-role-picker',
          },
        }
      }
      const recipientToken = groupAction.supportsRecipient
        ? resolveGroupRecipientToken(
            pending.pendingGroupRecipient,
            ctx.match,
            ctx.activePhasePlayers,
          )
        : undefined
      const statusPatches = buildGroupStatusPatches(
        action.player.id,
        groupAction.statusEffect,
      )
      return {
        state: finishRecordAction(
          state,
          composeGroupSubActionSnippet({
            groupId,
            actionId: groupAction.id,
            recipientToken,
            playerToken: playerMentionToken(action.player.id),
            actorMemberTokens: memberTokensForGroup(
              ctx.match,
              ctx.activePhasePlayers,
              groupId,
            ),
          }),
          groupAction.logIcon,
          false,
          statusPatches,
        ),
      }
    }
    case 'PICK_GROUP_ROLE': {
      const groupId = pending.pendingGroupId
      const groupAction = findActiveGroupSubAction(
        groupId,
        pending.pendingGroupActionId,
      )
      if (!groupId || !groupAction) {
        return { state: { ...state, recordPicker: 'group-menu' } }
      }
      if (groupAction.id === 'st-use-role-ability') {
        return {
          state: {
            ...state,
            pending: {
              ...pending,
              pendingStorytellerAbilityRoleId: action.role.id,
              roleChangeQuery: '',
            },
            recordPicker: 'group-storyteller-ability',
          },
        }
      }
      const recipientToken = groupAction.supportsRecipient
        ? resolveGroupRecipientToken(
            pending.pendingGroupRecipient,
            ctx.match,
            ctx.activePhasePlayers,
          )
        : undefined
      return {
        state: finishRecordAction(
          state,
          composeGroupSubActionSnippet({
            groupId,
            actionId: groupAction.id,
            recipientToken,
            playerToken: pending.pendingGroupTargetPlayerId
              ? playerMentionToken(pending.pendingGroupTargetPlayerId)
              : undefined,
            roleMention: roleMention(action.role),
            actorMemberTokens: memberTokensForGroup(
              ctx.match,
              ctx.activePhasePlayers,
              groupId,
            ),
          }),
          groupAction.logIcon,
        ),
      }
    }
    case 'CONFIRM_STORYTELLER_USE_ROLE_ABILITY': {
      const roleId = pending.pendingStorytellerAbilityRoleId
      const role = roleId
        ? ctx.match.script.roles.find((r) => r.id === roleId)
        : undefined
      if (!state.session || pending.pendingGroupId !== 'storyteller' || !role) {
        return { state: { ...state, recordPicker: 'group-menu' } }
      }
      const snippet = composeGroupSubActionSnippet({
        groupId: 'storyteller',
        actionId: 'st-use-role-ability',
        roleMention: roleMention(role),
      })
      const baseStState: RecordComposerState = {
        ...state,
        actorIds: [groupEntitySelectValue('storyteller')],
        targetIds: [],
      }
      if (action.commitDirectly) {
        return commitRecordEvent(
          baseStState,
          appendRecordSnippet(baseStState.text, snippet),
          mergeRecordIcons(baseStState.draftIcons, 'custom'),
          undefined,
          ctx,
        )
      }
      return {
        state: finishRecordAction(baseStState, snippet, 'custom'),
      }
    }
    case 'TOGGLE_GROUP_MULTI_ROLE': {
      const cur = pending.pendingGroupRoleIds
      let next: string[]
      if (cur.includes(action.roleId)) {
        next = cur.filter((id) => id !== action.roleId)
      } else if (cur.length >= action.maxRoles) {
        next = cur
      } else {
        next = [...cur, action.roleId]
      }
      return {
        state: {
          ...state,
          pending: { ...pending, pendingGroupRoleIds: next },
        },
      }
    }
    case 'CLEAR_GROUP_MULTI_ROLES':
      return {
        state: {
          ...state,
          pending: { ...pending, pendingGroupRoleIds: [] },
        },
      }
    case 'COMMIT_GROUP_AWARD_GRANT': {
      if (!state.session) return { state }
      const { award, playerId } = action
      const cleanNote = normalizeAwardNote(action.note)
      const locale = getCurrentLocale()
      const text = formatRecordFinalText(
        composeGrantAwardLogText(
          {
            awardName: award.name,
            awardTone: award.tone,
            playerToken: playerMentionToken(playerId),
            note: cleanNote,
          },
          locale,
        ),
        state.endWithPeriod,
      )
      const grantPayload: AwardGrantEventPayload = {
        awardId: award.id,
        playerId,
        snapshotName: award.name,
        snapshotTone: award.tone,
        ...(award.icon ? { snapshotIcon: award.icon } : {}),
        ...(award.description ? { snapshotDescription: award.description } : {}),
        ...(cleanNote ? { note: cleanNote } : {}),
      }
      return {
        state: resetComposerFields(state, { session: null }),
        commitEvent: {
          phaseId: state.session.phaseId,
          typeId: 'announce',
          text,
          targetPlayerIds: [playerId],
          payload: { [AWARD_GRANT_EVENT_PAYLOAD_KEY]: grantPayload },
        },
      }
    }
    case 'CONFIRM_GROUP_MULTI_ROLES': {
      const groupId = pending.pendingGroupId
      const groupAction = findActiveGroupSubAction(
        groupId,
        pending.pendingGroupActionId,
      )
      if (
        !groupId ||
        !groupAction ||
        pending.pendingGroupRoleIds.length === 0
      ) {
        return { state }
      }
      const mentions = pending.pendingGroupRoleIds
        .map((id) => ctx.match.script.roles.find((r) => r.id === id))
        .filter((r): r is RoleDef => Boolean(r))
        .map(roleMention)
      const recipientToken = groupAction.supportsRecipient
        ? resolveGroupRecipientToken(
            pending.pendingGroupRecipient,
            ctx.match,
            ctx.activePhasePlayers,
          )
        : undefined
      const snippet = composeGroupSubActionSnippet({
        groupId,
        actionId: groupAction.id,
        recipientToken,
        roleMentions: mentions,
        actorMemberTokens: memberTokensForGroup(
          ctx.match,
          ctx.activePhasePlayers,
          groupId,
        ),
      })
      if (action.commitDirectly) {
        return commitRecordEvent(
          state,
          appendRecordSnippet(state.text, snippet),
          groupAction.logIcon
            ? mergeRecordIcons(state.draftIcons, groupAction.logIcon)
            : state.draftIcons,
          undefined,
          ctx,
        )
      }
      return {
        state: finishRecordAction(state, snippet, groupAction.logIcon),
      }
    }
    default:
      return { state }
  }
}

function reduceChooseAction(
  state: RecordComposerState,
  action: RecordComposerAction,
  ctx: RecordComposerContext,
): RecordComposerTransition {
  const { pending, abilityChain } = state
  switch (action.type) {
    case 'PICK_CHOOSE_OPTION': {
      const cleared = { ...state, abilityChain: INITIAL_ABILITY_CHAIN_STATE }
      const subject = resolveActiveSubject(cleared, ctx)
      if (!subject) return { state: fallbackToRoot(cleared) }
      const opt = action.option
      const nextBase: RecordComposerState = {
        ...cleared,
        pending: {
          ...cleared.pending,
          pendingChooseOptionId: opt.id,
          choosePlayerIds: [],
          chooseNoteText: '',
          customChooseText: '',
          roleChangeQuery: '',
        },
      }
      if (opt.id === 'choose-no-one') {
        return {
          state: finishRecordAction(
            nextBase,
            composeChooseSnippet({
              actorName: subject.actorToken,
              optionId: 'choose-no-one',
              actionPrefix: resolveActionPrefix(nextBase, subject, 'active'),
            }),
            'choose',
          ),
        }
      }
      if (opt.id === 'choose-players') {
        if (
          !nextBase.pending.claimActionMode &&
          subject.memberPlayerIds.length === 1
        ) {
          const actorEffective = ctx.activePhasePlayers.find(
            (p) => p.id === subject.memberPlayerIds[0],
          )
          if (playerHasFangGuAbility(actorEffective, ctx.match.script.roles)) {
            const suppress = isActorImpairedForAutoSync(
              actorEffective,
              ctx.liveStatusSync,
            )
            return {
              state: {
                ...nextBase,
                abilityChain: {
                  ...nextBase.abilityChain,
                  chooseExpectedCount: 1,
                  chooseFollowUp: { kind: 'fanggu-kill' },
                  chooseFangGuMode: suppress ? 'none' : 'kill',
                  chooseSyncTargetEffect: !suppress,
                  chooseSuppressAutoSync: suppress,
                },
                recordPicker: 'choose-players',
              },
            }
          }
        }
        return { state: { ...nextBase, recordPicker: 'choose-players' } }
      }
      if (opt.id === 'choose-role') {
        return { state: { ...nextBase, recordPicker: 'choose-role' } }
      }
      if (opt.id === 'choose-player-and-role') {
        return {
          state: { ...nextBase, recordPicker: 'choose-player-role-target' },
        }
      }
      return { state: { ...nextBase, recordPicker: 'choose-custom' } }
    }
    case 'TOGGLE_CHOOSE_PLAYER': {
      const sortedPlayers = ctx.activePhasePlayers
        .slice()
        .sort((a, b) => a.seatIndex - b.seatIndex)
      const nextIds = pending.choosePlayerIds.includes(action.playerId)
        ? pending.choosePlayerIds.filter((id) => id !== action.playerId)
        : [...pending.choosePlayerIds, action.playerId]
      let nextSync = abilityChain.chooseSyncTargetEffect
      let nextFangGuMode = abilityChain.chooseFangGuMode
      if (abilityChain.chooseFollowUp?.kind === 'fanggu-kill') {
        const jumpUsed = deriveGlobalFangGuJumpState(ctx.match, {
          upToPhaseId: state.session?.phaseId,
          excludeEventId: state.session?.editingEventId,
          timeline: ctx.timeline,
        }).used
        nextFangGuMode = resolveDefaultFangGuMode({
          targetIds: nextIds,
          players: sortedPlayers,
          roles: ctx.match.script.roles,
          fangGuJumpUsed: jumpUsed,
          suppressAutoSync: abilityChain.chooseSuppressAutoSync,
        })
        nextSync = nextFangGuMode !== 'none'
      } else if (
        abilityChain.chooseFollowUp?.condition &&
        !abilityChain.chooseSuppressAutoSync
      ) {
        const nextPlayers = nextIds
          .map((id) => sortedPlayers.find((p) => p.id === id))
          .filter((p): p is EffectivePlayer => Boolean(p))
        const evalResult = evaluateAbilityCondition(
          abilityChain.chooseFollowUp.condition,
          {
            selectedPlayers: nextPlayers,
            allPlayers: sortedPlayers,
            roles: ctx.match.script.roles,
          },
        )
        nextSync = evalResult.status === 'met'
      }
      const nextState: RecordComposerState = {
        ...state,
        pending: { ...pending, choosePlayerIds: nextIds },
        abilityChain: {
          ...abilityChain,
          chooseSyncTargetEffect: nextSync,
          chooseFangGuMode: nextFangGuMode,
        },
      }
      if (
        isChooseWizardFollowUp(abilityChain.chooseFollowUp) &&
        !abilityChain.chooseFollowUp.condition &&
        abilityChain.chooseExpectedCount !== null &&
        nextIds.length === abilityChain.chooseExpectedCount &&
        !pending.chooseNoteText.trim()
      ) {
        return {
          state: advanceChoosePlayersFollowUpState(
            nextState,
            ctx,
            nextIds,
            state,
          ),
        }
      }
      return { state: nextState }
    }
    case 'CLEAR_CHOOSE_PLAYERS':
      return {
        state: {
          ...state,
          pending: { ...pending, choosePlayerIds: [] },
          abilityChain:
            abilityChain.chooseFollowUp?.kind === 'fanggu-kill'
              ? {
                  ...abilityChain,
                  chooseFangGuMode: abilityChain.chooseSuppressAutoSync
                    ? 'none'
                    : 'kill',
                  chooseSyncTargetEffect: !abilityChain.chooseSuppressAutoSync,
                }
              : abilityChain.chooseFollowUp?.condition
                ? { ...abilityChain, chooseSyncTargetEffect: false }
                : abilityChain,
        },
      }
    case 'SET_CHOOSE_NOTE_TEXT':
      return {
        state: { ...state, pending: { ...pending, chooseNoteText: action.value } },
      }
    case 'SET_CHOOSE_SYNC_TARGET_EFFECT':
      return {
        state: {
          ...state,
          abilityChain: {
            ...abilityChain,
            chooseSyncTargetEffect: action.checked,
          },
        },
      }
    case 'SET_CHOOSE_FANGGU_MODE':
      return {
        state: {
          ...state,
          abilityChain: {
            ...abilityChain,
            chooseFangGuMode: action.mode,
            chooseSyncTargetEffect: action.mode !== 'none',
          },
        },
      }
    case 'ADVANCE_CHOOSE_FOLLOW_UP':
      return {
        state: advanceChoosePlayersFollowUpState(
          state,
          ctx,
          pending.choosePlayerIds,
        ),
      }
    case 'CONFIRM_CHOOSE_PLAYERS': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject || pending.choosePlayerIds.length === 0) return { state }
      const { snippet, icons, isFangGuJump } = buildChoosePlayersSnippet({
        actorToken: subject.actorToken,
        targetIds: pending.choosePlayerIds,
        note: pending.chooseNoteText.trim() || undefined,
        followUp: pending.claimActionMode ? null : abilityChain.chooseFollowUp,
        syncTargetEffect: pending.claimActionMode
          ? false
          : abilityChain.chooseSyncTargetEffect,
        fangGuMode: pending.claimActionMode ? 'none' : abilityChain.chooseFangGuMode,
        scriptRoles: ctx.match.script.roles,
        actionPrefix: resolveActionPrefix(state, subject, 'active'),
      })
      const effectiveJump = Boolean(!pending.claimActionMode && isFangGuJump)
      if (action.commitDirectly) {
        return commitRecordEvent(
          state,
          appendRecordSnippet(state.text, snippet),
          icons.reduce(mergeRecordIcons, state.draftIcons),
          undefined,
          ctx,
          undefined,
          effectiveJump,
        )
      }
      return {
        state: finishRecordAction(
          state,
          snippet,
          icons,
          false,
          undefined,
          undefined,
          effectiveJump,
        ),
      }
    }
    case 'PICK_CHOOSE_PLAYER_ROLE_TARGET':
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            choosePlayerIds: [action.target.id],
            pendingRoleChangeRoleId: null,
            pendingRoleChangeOverrideEnabled: false,
            pendingRoleChangeOverrideRoleId: null,
            pendingChooseRoleAlignmentId: null,
            pendingChooseRoleCustomAlignment: '',
            roleChangeQuery: '',
          },
          recordPicker: 'choose-player-role-role',
        },
      }
    case 'PICK_CHOOSE_ROLE': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      const actionPrefix = resolveActionPrefix(state, subject, 'active')
      const sortedPlayers = ctx.activePhasePlayers
        .slice()
        .sort((a, b) => a.seatIndex - b.seatIndex)
      if (pending.pendingChooseOptionId === 'choose-player-and-role') {
        const targetId = pending.choosePlayerIds[0]
        if (!targetId) {
          return { state: { ...state, recordPicker: 'choose-player-role-target' } }
        }
        const isRoleChangeFollowUp =
          !pending.claimActionMode &&
          abilityChain.choosePlayerRoleFollowUp === 'target-role-change'
        if (isRoleChangeFollowUp) {
          if (!pending.pendingRoleChangeOverrideEnabled) {
            if (isCognitiveOverrideRole(action.role)) {
              return {
                state: {
                  ...state,
                  pending: {
                    ...pending,
                    pendingRoleChangeOverrideEnabled: true,
                    pendingRoleChangeOverrideRoleId: action.role.id,
                    pendingRoleChangeRoleId: null,
                  },
                },
              }
            }
            return {
              state: finalizeChoosePlayerRoleChange(
                state,
                ctx,
                subject,
                targetId,
                action.role,
                undefined,
              ),
            }
          }
          const overrideRole = pending.pendingRoleChangeOverrideRoleId
            ? ctx.match.script.roles.find(
                (r) => r.id === pending.pendingRoleChangeOverrideRoleId,
              )
            : undefined
          if (!overrideRole) {
            return {
              state: {
                ...state,
                pending: {
                  ...pending,
                  pendingRoleChangeRoleId: action.role.id,
                },
              },
            }
          }
          return {
            state: finalizeChoosePlayerRoleChange(
              state,
              ctx,
              subject,
              targetId,
              action.role,
              overrideRole,
            ),
          }
        }
        const targetToken = playerMentionToken(targetId)
        const targetEffective = sortedPlayers.find((p) => p.id === targetId)
        let snippet = composeChooseSnippet({
          actorName: subject.actorToken,
          optionId: 'choose-player-and-role',
          targetNames: [targetToken],
          roleName: roleMention(action.role),
          actionPrefix,
        })
        const icons: PlayerRecordActionId[] = ['choose']
        if (!pending.claimActionMode) {
          const condEval = abilityChain.choosePlayerRoleCondition
            ? evaluateAbilityCondition(abilityChain.choosePlayerRoleCondition, {
                selectedPlayers: targetEffective ? [targetEffective] : [],
                selectedRole: action.role,
                allPlayers: sortedPlayers,
                roles: ctx.match.script.roles,
              })
            : null
          const shouldApplyFollowUp = abilityChain.choosePlayerRoleCondition
            ? abilityChain.chooseRoleAutoCondition && condEval?.status === 'met'
            : true

          if (
            abilityChain.choosePlayerRoleFollowUp === 'target-mad-about-role' &&
            shouldApplyFollowUp
          ) {
            snippet = appendRecordSnippet(
              snippet,
              composeMadnessSnippet({
                actorName: targetToken,
                optionId: 'mad-about-role',
                roleName: roleMention(action.role),
              }),
            )
            icons.push('mad')
          } else if (
            abilityChain.choosePlayerRoleFollowUp ===
              'actor-died-on-wrong-guess' &&
            shouldApplyFollowUp
          ) {
            snippet = appendRecordSnippet(
              snippet,
              composeDeathReviveSnippet({
                actorName: subject.actorToken,
                optionId: 'died',
              }),
            )
            icons.push('death-revive')
          }
        }
        return { state: finishRecordAction(state, snippet, icons) }
      }

      let snippet = composeChooseSnippet({
        actorName: subject.actorToken,
        optionId: 'choose-role',
        roleName: roleMention(action.role),
        actionPrefix,
      })
      const icons: PlayerRecordActionId[] = ['choose']
      if (!pending.claimActionMode) {
        if (abilityChain.chooseRoleGainAbility) {
          snippet = appendRecordSnippet(
            snippet,
            composeGainAbilitySnippet({
              actorName: '',
              roleName: roleMention(action.role),
            }),
          )
          icons.push('gain-ability')
        }
        if (
          abilityChain.chooseRoleInPlayFollowUp &&
          abilityChain.chooseRoleAutoCondition
        ) {
          const condEval = evaluateAbilityCondition(
            abilityChain.chooseRoleCondition ?? {
              kind: 'role-in-play',
              label:
                getCurrentLocale() === 'en'
                  ? 'Chosen role is in play'
                  : '所选角色在场',
            },
            {
              selectedRole: action.role,
              allPlayers: sortedPlayers,
              roles: ctx.match.script.roles,
            },
          )
          if (
            condEval.status === 'met' &&
            condEval.matchedPlayerIds &&
            condEval.matchedPlayerIds.length > 0
          ) {
            for (const holderId of condEval.matchedPlayerIds) {
              const holderToken = playerMentionToken(holderId)
              if (abilityChain.chooseRoleInPlayFollowUp === 'holder-drunk') {
                snippet = appendRecordSnippet(
                  snippet,
                  composeStatusAnomalySnippet({
                    actorName: holderToken,
                    optionId: 'drunk',
                  }),
                )
                icons.push('poison-drunk')
              } else if (
                abilityChain.chooseRoleInPlayFollowUp ===
                'holder-poison-and-death'
              ) {
                snippet = appendRecordSnippet(
                  snippet,
                  composeStatusAnomalySnippet({
                    actorName: holderToken,
                    optionId: 'poisoned',
                  }),
                )
                snippet = appendRecordSnippet(
                  snippet,
                  composeDeathReviveSnippet({
                    actorName: holderToken,
                    optionId: 'died',
                  }),
                )
                icons.push('poison-drunk', 'death-revive')
              } else if (
                abilityChain.chooseRoleInPlayFollowUp === 'holder-death'
              ) {
                snippet = appendRecordSnippet(
                  snippet,
                  composeDeathReviveSnippet({
                    actorName: holderToken,
                    optionId: 'died',
                  }),
                )
                icons.push('death-revive')
              }
            }
          }
        }
      }
      return { state: finishRecordAction(state, snippet, icons) }
    }
    case 'SET_CHOOSE_ROLE_AUTO_CONDITION':
      return {
        state: {
          ...state,
          abilityChain: {
            ...abilityChain,
            chooseRoleAutoCondition: action.checked,
          },
        },
      }
    case 'SET_CUSTOM_CHOOSE_TEXT':
      return {
        state: {
          ...state,
          pending: { ...pending, customChooseText: action.value },
        },
      }
    case 'CONFIRM_CUSTOM_CHOOSE': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      const trimmed = pending.customChooseText.trim()
      if (!trimmed) return { state }
      const snippet = composeChooseSnippet({
        actorName: subject.actorToken,
        optionId: 'choose-custom',
        customText: trimmed,
        actionPrefix: resolveActionPrefix(state, subject, 'active'),
      })
      if (action.commitDirectly) {
        return commitRecordEvent(
          state,
          appendRecordSnippet(state.text, snippet),
          mergeRecordIcons(state.draftIcons, 'choose'),
          undefined,
          ctx,
        )
      }
      return { state: finishRecordAction(state, snippet, 'choose') }
    }
    default:
      return { state }
  }
}

function reduceLearnAction(
  state: RecordComposerState,
  action: RecordComposerAction,
  ctx: RecordComposerContext,
): RecordComposerTransition {
  const { pending, abilityChain } = state
  switch (action.type) {
    case 'PICK_LEARN_OPTION': {
      const cleared = { ...state, abilityChain: INITIAL_ABILITY_CHAIN_STATE }
      const subject = resolveActiveSubject(cleared, ctx)
      if (!subject) return { state: fallbackToRoot(cleared) }
      const pickerByOpt: Record<LearnOption['id'], RecordPicker> = {
        'learn-number': 'learn-number',
        'learn-yes-no': 'learn-yes-no',
        'learn-player-is-role': 'learn-player-is-role-target',
        'learn-two-players-role': 'learn-two-players-targets',
        'learn-players': 'learn-players',
        'learn-roles': 'learn-roles',
        'learn-alignment': 'learn-alignment',
        'learn-custom': 'learn-custom',
      }
      return {
        state: {
          ...cleared,
          pending: {
            ...cleared.pending,
            pendingLearnOptionId: action.option.id,
            learnNumberValue: '0',
            learnNumberSuffix: '',
            learnYesNoNote: '',
            learnPlayerIds: [],
            learnRoleIds: [],
            learnNoteText: '',
            learnAlignmentTargetId: '',
            customLearnText: '',
            roleChangeQuery: '',
          },
          recordPicker: pickerByOpt[action.option.id],
        },
      }
    }
    case 'SET_LEARN_NUMBER_VALUE':
      return {
        state: {
          ...state,
          pending: { ...pending, learnNumberValue: action.value },
        },
      }
    case 'SET_LEARN_NUMBER_SUFFIX': {
      const nextSuffix =
        action.togglePreset && pending.learnNumberSuffix === action.value
          ? ''
          : action.value
      return {
        state: {
          ...state,
          pending: { ...pending, learnNumberSuffix: nextSuffix },
        },
      }
    }
    case 'CONFIRM_LEARN_NUMBER': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject || !pending.learnNumberValue.trim()) return { state }
      const snippet = composeLearnSnippet({
        actorName: abilityChain.chainOmitActor ? '' : subject.actorToken,
        optionId: 'learn-number',
        numberValue: pending.learnNumberValue.trim(),
        numberSuffix: pending.learnNumberSuffix.trim() || undefined,
        actionPrefix: abilityChain.chainOmitActor
          ? undefined
          : resolveActionPrefix(state, subject, 'active'),
      })
      if (action.commitDirectly) {
        return commitRecordEvent(
          state,
          appendRecordSnippet(state.text, snippet),
          mergeRecordIcons(state.draftIcons, 'learn'),
          undefined,
          ctx,
        )
      }
      return { state: finishRecordAction(state, snippet, 'learn') }
    }
    case 'SET_LEARN_YES_NO_NOTE':
      return {
        state: { ...state, pending: { ...pending, learnYesNoNote: action.value } },
      }
    case 'PICK_LEARN_YES_NO': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      return {
        state: finishRecordAction(
          state,
          composeLearnSnippet({
            actorName: abilityChain.chainOmitActor ? '' : subject.actorToken,
            optionId: 'learn-yes-no',
            yesNo: action.yesNo,
            note: pending.learnYesNoNote.trim() || undefined,
            actionPrefix: abilityChain.chainOmitActor
              ? undefined
              : resolveActionPrefix(state, subject, 'active'),
          }),
          'learn',
        ),
      }
    }
    case 'PICK_LEARN_PLAYER_IS_ROLE_TARGET':
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            learnPlayerIds: [action.target.id],
            roleChangeQuery: '',
          },
          recordPicker: 'learn-player-is-role-role',
        },
      }
    case 'PICK_LEARN_PLAYER_IS_ROLE_ROLE': {
      const subject = resolveActiveSubject(state, ctx)
      const targetId = pending.learnPlayerIds[0]
      if (!subject || !targetId) {
        return {
          state: { ...state, recordPicker: 'learn-player-is-role-target' },
        }
      }
      return {
        state: finishRecordAction(
          state,
          composeLearnSnippet({
            actorName: abilityChain.chainOmitActor ? '' : subject.actorToken,
            optionId: 'learn-player-is-role',
            targetNames: [playerMentionToken(targetId)],
            roleNames: [roleMention(action.role)],
            actionPrefix: abilityChain.chainOmitActor
              ? undefined
              : resolveActionPrefix(state, subject, 'active'),
          }),
          'learn',
        ),
      }
    }
    case 'TOGGLE_LEARN_TWO_PLAYERS_TARGET': {
      const prev = pending.learnPlayerIds
      if (prev.includes(action.playerId)) {
        return {
          state: {
            ...state,
            pending: {
              ...pending,
              learnPlayerIds: prev.filter((id) => id !== action.playerId),
            },
          },
        }
      }
      if (prev.length >= 2) {
        return {
          state: {
            ...state,
            pending: {
              ...pending,
              learnPlayerIds: [prev[1]!, action.playerId],
            },
          },
        }
      }
      const next = [...prev, action.playerId]
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            learnPlayerIds: next,
            roleChangeQuery:
              next.length === 2 ? '' : pending.roleChangeQuery,
          },
          recordPicker:
            next.length === 2 ? 'learn-two-players-role' : state.recordPicker,
        },
      }
    }
    case 'CLEAR_LEARN_PLAYERS':
      return {
        state: {
          ...state,
          pending: { ...pending, learnPlayerIds: [] },
        },
      }
    case 'PICK_LEARN_TWO_PLAYERS_ROLE': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject || pending.learnPlayerIds.length < 2) {
        return {
          state: { ...state, recordPicker: 'learn-two-players-targets' },
        }
      }
      return {
        state: finishRecordAction(
          state,
          composeLearnSnippet({
            actorName: subject.actorToken,
            optionId: 'learn-two-players-role',
            targetNames: pending.learnPlayerIds
              .slice(0, 2)
              .map(playerMentionToken),
            roleNames: [roleMention(action.role)],
            actionPrefix: resolveActionPrefix(state, subject, 'active'),
          }),
          'learn',
        ),
      }
    }
    case 'TOGGLE_LEARN_PLAYER': {
      const prev = pending.learnPlayerIds
      const next = prev.includes(action.playerId)
        ? prev.filter((id) => id !== action.playerId)
        : [...prev, action.playerId]
      return {
        state: { ...state, pending: { ...pending, learnPlayerIds: next } },
      }
    }
    case 'SET_LEARN_PLAYER_IDS':
      return {
        state: {
          ...state,
          pending: { ...pending, learnPlayerIds: action.playerIds },
        },
      }
    case 'SET_LEARN_NOTE_TEXT':
      return {
        state: { ...state, pending: { ...pending, learnNoteText: action.value } },
      }
    case 'CONFIRM_LEARN_PLAYERS': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject || pending.learnPlayerIds.length === 0) return { state }
      const snippet = composeLearnSnippet({
        actorName: subject.actorToken,
        optionId: 'learn-players',
        targetNames: pending.learnPlayerIds.map(playerMentionToken),
        note: pending.learnNoteText.trim() || undefined,
        actionPrefix: resolveActionPrefix(state, subject, 'active'),
      })
      if (action.commitDirectly) {
        return commitRecordEvent(
          state,
          appendRecordSnippet(state.text, snippet),
          mergeRecordIcons(state.draftIcons, 'learn'),
          undefined,
          ctx,
        )
      }
      return { state: finishRecordAction(state, snippet, 'learn') }
    }
    case 'TOGGLE_LEARN_ROLE': {
      const prev = pending.learnRoleIds
      const next = prev.includes(action.roleId)
        ? prev.filter((id) => id !== action.roleId)
        : [...prev, action.roleId]
      return {
        state: { ...state, pending: { ...pending, learnRoleIds: next } },
      }
    }
    case 'SET_LEARN_ROLE_IDS':
      return {
        state: {
          ...state,
          pending: { ...pending, learnRoleIds: action.roleIds },
        },
      }
    case 'CLEAR_LEARN_ROLES':
      return {
        state: { ...state, pending: { ...pending, learnRoleIds: [] } },
      }
    case 'CONFIRM_LEARN_ROLES': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject || pending.learnRoleIds.length === 0) return { state }
      const roleMentions = pending.learnRoleIds
        .map((id) => ctx.match.script.roles.find((r) => r.id === id))
        .filter((r): r is RoleDef => Boolean(r))
        .map(roleMention)
      if (roleMentions.length === 0) return { state }
      const snippet = composeLearnSnippet({
        actorName: abilityChain.chainOmitActor ? '' : subject.actorToken,
        optionId: 'learn-roles',
        roleNames: roleMentions,
        note: pending.learnNoteText.trim() || undefined,
        actionPrefix: abilityChain.chainOmitActor
          ? undefined
          : resolveActionPrefix(state, subject, 'active'),
      })
      if (action.commitDirectly) {
        return commitRecordEvent(
          state,
          appendRecordSnippet(state.text, snippet),
          mergeRecordIcons(state.draftIcons, 'learn'),
          undefined,
          ctx,
        )
      }
      return { state: finishRecordAction(state, snippet, 'learn') }
    }
    case 'SET_LEARN_ALIGNMENT_TARGET_ID':
      return {
        state: {
          ...state,
          pending: { ...pending, learnAlignmentTargetId: action.playerId },
        },
      }
    case 'PICK_LEARN_ALIGNMENT': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      return {
        state: finishRecordAction(
          state,
          composeLearnSnippet({
            actorName: abilityChain.chainOmitActor ? '' : subject.actorToken,
            optionId: 'learn-alignment',
            targetNames: pending.learnAlignmentTargetId
              ? [playerMentionToken(pending.learnAlignmentTargetId)]
              : undefined,
            alignment: action.alignment,
            actionPrefix: abilityChain.chainOmitActor
              ? undefined
              : resolveActionPrefix(state, subject, 'active'),
          }),
          'learn',
        ),
      }
    }
    case 'SET_CUSTOM_LEARN_TEXT':
      return {
        state: {
          ...state,
          pending: { ...pending, customLearnText: action.value },
        },
      }
    case 'CONFIRM_CUSTOM_LEARN': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      const trimmed = pending.customLearnText.trim()
      if (!trimmed) return { state }
      const snippet = composeLearnSnippet({
        actorName: subject.actorToken,
        optionId: 'learn-custom',
        customText: trimmed,
        actionPrefix: resolveActionPrefix(state, subject, 'active'),
      })
      if (action.commitDirectly) {
        return commitRecordEvent(
          state,
          appendRecordSnippet(state.text, snippet),
          mergeRecordIcons(state.draftIcons, 'learn'),
          undefined,
          ctx,
        )
      }
      return { state: finishRecordAction(state, snippet, 'learn') }
    }
    default:
      return { state }
  }
}

function reduceNavigateBack(
  state: RecordComposerState,
  target: Extract<RecordComposerAction, { type: 'NAVIGATE_BACK' }>['target'],
): RecordComposerState {
  const { pending, abilityChain } = state
  switch (target) {
    case 'group-menu-from-submenu':
      return {
        ...state,
        pending: {
          ...pending,
          pendingGroupParentActionId: null,
          pendingGroupActionId: null,
        },
        recordPicker: 'group-menu',
      }
    case 'group-from-player-target':
      return {
        ...state,
        pending: {
          ...pending,
          pendingGroupActionId: null,
          pendingGroupTargetPlayerId: null,
        },
        recordPicker: pending.pendingGroupParentActionId
          ? 'group-submenu'
          : 'group-menu',
      }
    case 'group-from-role-picker': {
      const groupAction = findActiveGroupSubAction(
        pending.pendingGroupId,
        pending.pendingGroupActionId,
      )
      if (groupAction?.kind === 'pick-player-then-role') {
        return {
          ...state,
          pending: {
            ...pending,
            roleChangeQuery: '',
            pendingGroupTargetPlayerId: null,
          },
          recordPicker: 'group-player-target',
        }
      }
      return {
        ...state,
        pending: {
          ...pending,
          roleChangeQuery: '',
          pendingGroupActionId: null,
        },
        recordPicker: pending.pendingGroupParentActionId
          ? 'group-submenu'
          : 'group-menu',
      }
    }
    case 'group-from-multi-role':
    case 'group-from-award':
      return {
        ...state,
        pending: {
          ...pending,
          pendingGroupRoleIds: [],
          pendingGroupActionId: null,
          pendingGroupTargetPlayerId: null,
          roleChangeQuery: '',
        },
        recordPicker: 'group-menu',
      }
    case 'group-storyteller-ability-change-role':
      return {
        ...state,
        pending: {
          ...pending,
          pendingStorytellerAbilityRoleId: null,
          roleChangeQuery: '',
        },
        recordPicker: 'group-role-picker',
      }
    case 'group-from-storyteller-ability':
      return {
        ...state,
        pending: {
          ...pending,
          pendingStorytellerAbilityRoleId: null,
          pendingGroupActionId: null,
          roleChangeQuery: '',
        },
        recordPicker: 'group-menu',
      }
    case 'root-from-global':
    case 'root-from-multi-select':
      return { ...withClearedSteps(state), recordPicker: 'root' }
    case 'announce-winner':
      return {
        ...state,
        pending: { ...pending, customWinnerText: '' },
        recordPicker: 'global-announce-winner',
      }
    case 'field-stats-from-today-votes':
      return {
        ...state,
        pending: {
          ...pending,
          todayVotesAutoIds: [],
          todayVotesSelectedIds: [],
        },
        recordPicker: 'global-field-stats',
      }
    case 'nominate-execute':
      if (state.recordPicker === 'nominate-target') {
        return {
          ...state,
          nominationSplit: null,
          pending: {
            ...pending,
            pendingNominateOptionId: null,
            pendingNominateTargetId: null,
          },
          recordPicker: 'nominate-execute',
        }
      }
      return navigateToSubjectHome({
        ...state,
        nominationSplit: null,
        pending: {
          ...pending,
          pendingNominateOptionId: null,
          pendingNominateTargetId: null,
        },
      })
    case 'nominate-votes-back': {
      if (state.nominationSplit?.kind === 'vote') {
        return resetComposerFields(state, { session: null })
      }
      const isSt = pending.pendingNominateOptionId === 'nominate-storyteller'
      return {
        ...state,
        pending: {
          ...pending,
          nominateVoteCount: '0',
          nominateVoterMode: 'none',
          nominateVoterIds: [],
          pendingNominateOptionId: isSt ? null : pending.pendingNominateOptionId,
        },
        recordPicker: isSt ? 'nominate-execute' : 'nominate-target',
      }
    }
    case 'player-from-choose':
      return navigateToSubjectHome({
        ...state,
        pending: { ...pending, pendingChooseOptionId: null },
      })
    case 'choose-from-players':
      if (isChooseWizardFollowUp(abilityChain.chooseFollowUp)) {
        return navigateToSubjectHome({
          ...state,
          pending: { ...pending, choosePlayerIds: [], chooseNoteText: '' },
        })
      }
      return {
        ...state,
        abilityChain: INITIAL_ABILITY_CHAIN_STATE,
        pending: { ...pending, choosePlayerIds: [], chooseNoteText: '' },
        recordPicker: 'choose',
      }
    case 'choose-from-role-or-target':
      if (state.recordPicker === 'choose-player-role-role') {
        return {
          ...state,
          pending: {
            ...pending,
            roleChangeQuery: '',
            pendingRoleChangeRoleId: null,
            pendingRoleChangeOverrideEnabled: false,
            pendingRoleChangeOverrideRoleId: null,
            pendingChooseRoleAlignmentId: null,
            pendingChooseRoleCustomAlignment: '',
          },
          recordPicker: 'choose-player-role-target',
        }
      }
      return {
        ...state,
        pending: {
          ...pending,
          roleChangeQuery: '',
          choosePlayerIds: [],
        },
        recordPicker: 'choose',
      }
    case 'choose-from-custom':
      return {
        ...state,
        pending: { ...pending, customChooseText: '' },
        recordPicker: 'choose',
      }
    case 'player-from-learn':
      return navigateToSubjectHome({
        ...state,
        pending: { ...pending, pendingLearnOptionId: null },
      })
    case 'learn-from-number':
      if (abilityChain.chainOmitActor) return reduceUndoStep(state)
      return {
        ...state,
        abilityChain: { ...abilityChain, suggestedNumberSuffix: null },
        pending: { ...pending, learnNumberValue: '0', learnNumberSuffix: '' },
        recordPicker: 'learn',
      }
    case 'learn-from-yes-no':
      if (abilityChain.chainOmitActor) return reduceUndoStep(state)
      return {
        ...state,
        pending: { ...pending, learnYesNoNote: '' },
        recordPicker: 'learn',
      }
    case 'learn-from-player-target':
      return {
        ...state,
        pending: { ...pending, learnPlayerIds: [] },
        recordPicker: 'learn',
      }
    case 'learn-from-two-targets':
      return {
        ...state,
        pending: { ...pending, learnPlayerIds: [] },
        recordPicker: 'learn',
      }
    case 'learn-from-role-picker':
      if (abilityChain.chainOmitActor) return reduceUndoStep(state)
      if (state.recordPicker === 'learn-two-players-role') {
        return {
          ...state,
          pending: { ...pending, roleChangeQuery: '', learnPlayerIds: [] },
          recordPicker: 'learn-two-players-targets',
        }
      }
      return {
        ...state,
        pending: { ...pending, roleChangeQuery: '' },
        recordPicker: 'learn-player-is-role-target',
      }
    case 'learn-from-players':
      return {
        ...state,
        pending: { ...pending, learnPlayerIds: [], learnNoteText: '' },
        recordPicker: 'learn',
      }
    case 'learn-from-roles':
      if (abilityChain.chainOmitActor) return reduceUndoStep(state)
      return {
        ...state,
        pending: {
          ...pending,
          learnRoleIds: [],
          learnNoteText: '',
          roleChangeQuery: '',
        },
        recordPicker: 'learn',
      }
    case 'learn-from-alignment':
      if (abilityChain.chainOmitActor) return reduceUndoStep(state)
      return {
        ...state,
        pending: { ...pending, learnAlignmentTargetId: '' },
        recordPicker: 'learn',
      }
    case 'learn-from-custom':
      return {
        ...state,
        pending: { ...pending, customLearnText: '' },
        recordPicker: 'learn',
      }
    case 'status-from-custom':
      return {
        ...state,
        pending: {
          ...pending,
          customStatusText: '',
          pendingStatusOptionId: null,
        },
        recordPicker: 'status-anomaly',
      }
    case 'player-from-status':
      return navigateToSubjectHome({
        ...state,
        pending: {
          ...pending,
          pendingStatusOptionId: null,
          customStatusText: '',
        },
      })
    case 'player-from-death-revive':
      return navigateToSubjectHome({
        ...state,
        pending: {
          ...pending,
          pendingDeathReviveCategoryId: null,
          pendingDeathReviveOptionId: null,
        },
      })
    case 'death-revive-from-option':
      return {
        ...state,
        pending: {
          ...pending,
          pendingDeathReviveCategoryId: null,
          pendingDeathReviveOptionId: null,
        },
        recordPicker: 'death-revive',
      }
    case 'death-revive-from-target':
      return {
        ...state,
        pending: { ...pending, pendingDeathReviveOptionId: null },
        recordPicker: 'death-revive-option',
      }
    case 'player-from-role-change':
      if (pending.pendingRoleChangeFromStoryteller) {
        return {
          ...state,
          pending: {
            ...pending,
            pendingRoleChangeOptionId: null,
            pendingRoleChangeRoleId: null,
            pendingRoleChangeOverrideEnabled: false,
            pendingRoleChangeOverrideRoleId: null,
            pendingRoleChangeTargetPlayerId: null,
            pendingRoleChangeFromStoryteller: false,
            roleChangeQuery: '',
            pendingAlignmentOptionId: null,
            customAlignmentText: '',
          },
          recordPicker: 'group-player-target',
        }
      }
      return navigateToSubjectHome({
        ...state,
        pending: {
          ...pending,
          pendingRoleChangeOptionId: null,
          pendingRoleChangeRoleId: null,
          pendingRoleChangeOverrideEnabled: false,
          pendingRoleChangeOverrideRoleId: null,
          pendingRoleChangeTargetPlayerId: null,
          pendingRoleChangeFromStoryteller: false,
          roleChangeQuery: '',
          pendingAlignmentOptionId: null,
          customAlignmentText: '',
        },
      })
    case 'role-change-from-role':
      return {
        ...state,
        pending: {
          ...pending,
          pendingRoleChangeRoleId: null,
          pendingRoleChangeOverrideEnabled: false,
          pendingRoleChangeOverrideRoleId: null,
          roleChangeQuery: '',
        },
        recordPicker: 'role-change',
      }
    case 'role-change-from-alignment':
      if (pending.pendingRoleChangeOptionId === 'role-and-alignment') {
        return {
          ...state,
          pending: {
            ...pending,
            pendingAlignmentOptionId: null,
            customAlignmentText: '',
          },
          recordPicker: 'role-change-role',
        }
      }
      return {
        ...state,
        pending: {
          ...pending,
          pendingAlignmentOptionId: null,
          customAlignmentText: '',
          pendingRoleChangeOptionId: null,
        },
        recordPicker: 'role-change',
      }
    case 'role-change-alignment-from-custom':
      return {
        ...state,
        pending: {
          ...pending,
          customAlignmentText: '',
          pendingAlignmentOptionId: null,
        },
        recordPicker: 'role-change-alignment',
      }
    case 'player-from-claim-picker':
      return navigateToSubjectHome({
        ...state,
        proxyReport: null,
        pending: { ...pending, roleChangeQuery: '', customClaimText: '' },
      })
    case 'claim-picker-from-custom':
      return {
        ...state,
        pending: { ...pending, customClaimText: '' },
        recordPicker: 'claim-role-picker',
      }
    case 'claim-followup-to-picker':
      return {
        ...state,
        abilityChain: INITIAL_ABILITY_CHAIN_STATE,
        proxyReport: null,
        pending: {
          ...pending,
          pendingClaimFollowUpRoleId: null,
          claimActionMode: false,
          roleChangeQuery: '',
        },
        recordPicker: pending.pendingGroupId ? 'group-menu' : 'player',
      }
    case 'proxy-followup-to-picker':
      return {
        ...state,
        abilityChain: INITIAL_ABILITY_CHAIN_STATE,
        proxyReport: state.proxyReport
          ? { ...state.proxyReport, step: 'role-picker', roleId: null }
          : {
              active: true,
              step: 'role-picker',
              roleId: null,
              targetPlayerId: null,
            },
        pending: {
          ...pending,
          claimActionMode: false,
          roleChangeQuery: '',
        },
        recordPicker: 'claim-role-picker',
      }
    case 'player-from-gain-ability':
      return navigateToSubjectHome({
        ...state,
        pending: {
          ...pending,
          roleChangeQuery: '',
          customAbilityText: '',
          pendingAbilityMode: 'gain',
          pendingAbilityTargetPlayerId: null,
        },
      })
    case 'gain-ability-from-custom':
      return {
        ...state,
        pending: { ...pending, customAbilityText: '' },
        recordPicker: 'gain-ability-picker',
      }
    case 'status-from-mad':
      return {
        ...state,
        pending: {
          ...pending,
          pendingMadOptionId: null,
          customMadText: '',
        },
        recordPicker: 'status-anomaly',
      }
    case 'mad-from-substep':
      return {
        ...state,
        pending: { ...pending, roleChangeQuery: '' },
        recordPicker: 'mad',
      }
    case 'mad-from-custom':
      return {
        ...state,
        pending: { ...pending, customMadText: '', pendingMadOptionId: null },
        recordPicker: 'mad',
      }
    case 'player-from-custom-quick-action':
      return {
        ...state,
        pending: {
          ...pending,
          pendingCustomQuickAction: null,
          customQuickActionValues: {},
          customQuickActionSyncStatus: true,
        },
        recordPicker: pending.pendingCustomQuickAction?.isScriptGlobal
          ? 'root'
          : resolveSubjectHomePicker(state),
      }
  }
}

function reduceUndoStep(state: RecordComposerState): RecordComposerState {
  const popped = popRecordFlowSnapshot(state.recordStepHistory)
  if (!popped) return state
  const savedWizard =
    popped.snapshot.picker === 'choose-players'
      ? state.abilityChain.lastWizardFollowUp
      : null
  const rawSnapshotChain = popped.snapshot.abilityChainSnapshot as
    | (Partial<AbilityChainState> & { __proxyReport?: ProxyReportState })
    | undefined
  const restoredProxyReport = rawSnapshotChain?.__proxyReport
    ? { ...rawSnapshotChain.__proxyReport }
    : null
  const cleanedSnapshotChain = rawSnapshotChain
    ? (() => {
        const copy = { ...rawSnapshotChain }
        delete copy.__proxyReport
        return copy
      })()
    : undefined
  const nextChain: AbilityChainState = savedWizard
    ? {
        ...INITIAL_ABILITY_CHAIN_STATE,
        chooseFollowUp: savedWizard.followUp,
        chooseExpectedCount: savedWizard.expectedCount,
      }
    : cleanedSnapshotChain
      ? {
          ...INITIAL_ABILITY_CHAIN_STATE,
          ...cleanedSnapshotChain,
        }
      : INITIAL_ABILITY_CHAIN_STATE
  const nextTargetIds = popped.snapshot.pending.pendingPlayerId
    ? [popped.snapshot.pending.pendingPlayerId]
    : state.targetIds
  const nextTargetSlotIndex = popped.snapshot.pending.pendingPlayerId
    ? 0
    : state.targetSlotIndex

  return {
    ...state,
    recordStepHistory: popped.rest,
    text: popped.snapshot.prevText,
    draftIcons: popped.snapshot.prevDraftIcons,
    draftStatusPatches:
      popped.snapshot.prevDraftStatusPatches ?? state.draftStatusPatches,
    draftVoteRecords:
      popped.snapshot.prevDraftVoteRecords ?? state.draftVoteRecords,
    draftFangGuJump:
      popped.snapshot.prevDraftFangGuJump ?? state.draftFangGuJump,
    draftCustomQuickActionIds:
      popped.snapshot.prevDraftCustomQuickActionIds ??
      state.draftCustomQuickActionIds,
    editingRawText: false,
    pending: popped.snapshot.pending,
    abilityChain: nextChain,
    proxyReport: restoredProxyReport,
    targetIds: nextTargetIds,
    targetSlotIndex: nextTargetSlotIndex,
    recordPicker: popped.snapshot.picker,
  }
}

function reduceAbilitySuggestion(
  state: RecordComposerState,
  suggestion: AbilitySuggestion,
  ctx: RecordComposerContext,
  options?: { claimMode?: boolean; proxyMode?: boolean; suppressSideEffects?: boolean },
): RecordComposerTransition {
  const subject = resolveActiveSubject(state, ctx)
  if (!subject) return { state: fallbackToRoot(state) }
  const proxyMode = Boolean(options?.proxyMode && state.proxyReport?.active)
  const claimMode = Boolean(options?.claimMode || proxyMode)
  const suppressSync = claimMode || Boolean(options?.suppressSideEffects)
  const resolvedSuggestion = claimMode
    ? sanitizeClaimSuggestion(suggestion)
    : suggestion
  const { action } = resolvedSuggestion
  const base: RecordComposerState = {
    ...state,
    abilityChain: INITIAL_ABILITY_CHAIN_STATE,
    pending: {
      ...state.pending,
      roleChangeQuery: '',
      claimActionMode: claimMode,
      pendingCausePlayerId: null,
    },
  }
  const locale = getCurrentLocale()
  const claimTag =
    proxyMode && state.proxyReport
      ? buildProxyReportPrefix(state.proxyReport, locale)
      : getClaimPrefixTag(locale)
  const rawActionPrefix = resolveActionPrefix(base, subject, 'active')
  const actorWithPrefix = claimMode
    ? locale === 'en'
      ? `${subject.actorToken} ${claimTag}`
      : `${subject.actorToken}${claimTag}`
    : rawActionPrefix
      ? locale === 'en'
        ? `${subject.actorToken} ${rawActionPrefix}`
        : `${subject.actorToken}${rawActionPrefix}`
      : subject.actorToken

  switch (action.kind) {
    case 'instant-snippet':
      return {
        state: finishRecordAction(
          base,
          action.buildSnippet(actorWithPrefix),
          resolvedSuggestion.icon,
        ),
      }
    case 'custom-quick-action': {
      const allowSideEffect = !suppressSync
      if (action.isStatic && isCustomQuickActionStatic(action, locale)) {
        const rendered = renderCustomQuickActionTemplate(action.template, {
          actorToken: subject.actorToken,
          actionPrefix: claimMode ? claimTag : rawActionPrefix,
          claimMode,
          roles: ctx.match.script.roles,
          locale,
        })
        if (!rendered) return { state: base }
        const extraIds = [action.actionId]
        const extraPatches =
          allowSideEffect && action.statusEffect
            ? buildCustomQuickActionStatusPatches(action.statusEffect, {
                actorPlayerIds: subject.memberPlayerIds,
                targetPlayerIds: [],
              })
            : []
        const patchArg = extraPatches.length > 0 ? extraPatches : undefined
        if (!base.text.trim()) {
          return commitRecordEvent(
            base,
            rendered,
            mergeRecordIcons(base.draftIcons, 'custom'),
            patchArg,
            ctx,
            undefined,
            false,
            extraIds,
          )
        }
        return {
          state: finishRecordAction(
            base,
            rendered,
            'custom',
            false,
            patchArg,
            undefined,
            false,
            extraIds,
          ),
        }
      }
      const clonedAction = cloneCustomQuickAction({
        id: action.actionId,
        label: action.label,
        template: action.template,
        ...(action.oncePerGame ? { oncePerGame: true } : {}),
        ...(action.statusEffect ? { statusEffect: action.statusEffect } : {}),
        ...(action.steps ? { steps: action.steps } : {}),
      })
      return {
        state: {
          ...base,
          pending: {
            ...base.pending,
            pendingCustomQuickAction: {
              actionId: clonedAction.id,
              label: clonedAction.label,
              template: clonedAction.template,
              ...(clonedAction.oncePerGame ? { oncePerGame: true } : {}),
              ...(action.isScriptGlobal ? { isScriptGlobal: true } : {}),
              ...(clonedAction.statusEffect
                ? { statusEffect: clonedAction.statusEffect }
                : {}),
              ...(clonedAction.steps ? { steps: clonedAction.steps } : {}),
            },
            customQuickActionValues: {},
            customQuickActionSyncStatus: allowSideEffect,
            customQuickActionStepIndex: 0,
            customQuickActionBranchPicks: {},
          },
          recordPicker: 'custom-quick-action',
        },
      }
    }
    case 'choose-players':
      return {
        state: {
          ...base,
          pending: {
            ...base.pending,
            pendingChooseOptionId: 'choose-players',
            choosePlayerIds: [],
            chooseNoteText: action.defaultNote ?? '',
          },
          abilityChain: {
            ...base.abilityChain,
            chooseExpectedCount: action.expectedCount ?? null,
            chooseFollowUp: action.followUp ?? null,
            chooseSyncTargetEffect: suppressSync ? false : !action.followUp?.condition,
            chooseFangGuMode:
              action.followUp?.kind === 'fanggu-kill'
                ? suppressSync
                  ? 'none'
                  : 'kill'
                : 'kill',
            chooseSuppressAutoSync: suppressSync,
          },
          recordPicker: 'choose-players',
        },
      }
    case 'choose-role':
      return {
        state: {
          ...base,
          pending: {
            ...base.pending,
            pendingChooseOptionId: 'choose-role',
          },
          abilityChain: {
            ...base.abilityChain,
            chooseRoleGainAbility: Boolean(action.gainAbilityAfter),
            chooseRoleInPlayFollowUp: action.inPlayFollowUp ?? null,
            chooseRoleCondition: action.condition ?? null,
            chooseRoleAutoCondition: !suppressSync,
            chooseSuppressAutoSync: suppressSync,
          },
          recordPicker: 'choose-role',
        },
      }
    case 'choose-player-and-role':
      return {
        state: {
          ...base,
          pending: {
            ...base.pending,
            pendingChooseOptionId: 'choose-player-and-role',
            choosePlayerIds: [],
          },
          abilityChain: {
            ...base.abilityChain,
            choosePlayerRoleFollowUp: action.followUp ?? null,
            choosePlayerRoleCondition: action.condition ?? null,
            chooseRoleAutoCondition: !suppressSync,
            chooseSuppressAutoSync: suppressSync,
          },
          recordPicker: 'choose-player-role-target',
        },
      }
    case 'learn-number':
      return {
        state: {
          ...base,
          pending: {
            ...base.pending,
            pendingLearnOptionId: 'learn-number',
            learnNumberValue: '0',
            learnNumberSuffix: '',
          },
          abilityChain: {
            ...base.abilityChain,
            suggestedNumberSuffix: action.suggestedSuffix ?? null,
          },
          recordPicker: 'learn-number',
        },
      }
    case 'learn-yes-no':
      return {
        state: {
          ...base,
          pending: {
            ...base.pending,
            pendingLearnOptionId: 'learn-yes-no',
            learnYesNoNote: action.defaultNote ?? '',
          },
          recordPicker: 'learn-yes-no',
        },
      }
    case 'learn-two-players-role':
      return {
        state: {
          ...base,
          pending: {
            ...base.pending,
            pendingLearnOptionId: 'learn-two-players-role',
            learnPlayerIds: [],
          },
          recordPicker: 'learn-two-players-targets',
        },
      }
    case 'learn-player-is-role':
      return {
        state: {
          ...base,
          pending: {
            ...base.pending,
            pendingLearnOptionId: 'learn-player-is-role',
            learnPlayerIds: action.prefillTargetPlayerId
              ? [action.prefillTargetPlayerId]
              : [],
          },
          recordPicker: action.prefillTargetPlayerId
            ? 'learn-player-is-role-role'
            : 'learn-player-is-role-target',
        },
      }
    case 'learn-players':
      return {
        state: {
          ...base,
          pending: {
            ...base.pending,
            pendingLearnOptionId: 'learn-players',
            learnPlayerIds: [],
            learnNoteText: action.defaultNote ?? '',
          },
          recordPicker: 'learn-players',
        },
      }
    case 'learn-roles':
      return {
        state: {
          ...base,
          pending: {
            ...base.pending,
            pendingLearnOptionId: 'learn-roles',
            learnRoleIds: [],
            learnNoteText: action.defaultNote ?? '',
          },
          recordPicker: 'learn-roles',
        },
      }
    case 'learn-alignment':
      return {
        state: {
          ...base,
          pending: {
            ...base.pending,
            pendingLearnOptionId: 'learn-alignment',
            learnAlignmentTargetId: '',
          },
          recordPicker: 'learn-alignment',
        },
      }
    case 'mad':
      return {
        state: {
          ...base,
          pending: {
            ...base.pending,
            pendingMadOptionId: null,
            customMadText: '',
          },
          recordPicker: 'mad',
        },
      }
    case 'role-change':
      return {
        state: {
          ...base,
          pending: {
            ...base.pending,
            pendingRoleChangeOptionId: null,
            pendingRoleChangeRoleId: null,
            pendingRoleChangeOverrideEnabled: false,
            pendingRoleChangeOverrideRoleId: null,
            pendingRoleChangeTargetPlayerId: null,
            pendingRoleChangeFromStoryteller: false,
            pendingAlignmentOptionId: null,
            customAlignmentText: '',
          },
          recordPicker: 'role-change',
        },
      }
    case 'gain-ability':
      return {
        state: {
          ...base,
          pending: {
            ...base.pending,
            customAbilityText: '',
            pendingAbilityMode: 'gain',
            pendingAbilityTargetPlayerId: null,
          },
          recordPicker: 'gain-ability-picker',
        },
      }
  }
}

function reducePickPlayerAction(
  state: RecordComposerState,
  opt: PlayerRecordAction,
  ctx: RecordComposerContext,
): RecordComposerState {
  const cleared: RecordComposerState = {
    ...state,
    abilityChain: INITIAL_ABILITY_CHAIN_STATE,
    nominationSplit: null,
    proxyReport: null,
    pending: {
      ...state.pending,
      pendingCausePlayerId: null,
      claimActionMode: false,
      pendingClaimFollowUpRoleId: null,
    },
  }
  const subject = resolveActiveSubject(cleared, ctx)
  if (!subject) return fallbackToRoot(cleared)

  const who = subject.actorToken
  switch (opt.id) {
    case 'choose':
      return {
        ...cleared,
        pending: {
          ...cleared.pending,
          pendingChooseOptionId: null,
          choosePlayerIds: [],
          chooseNoteText: '',
          customChooseText: '',
          roleChangeQuery: '',
        },
        recordPicker: 'choose',
      }
    case 'learn':
      return {
        ...cleared,
        pending: {
          ...cleared.pending,
          pendingLearnOptionId: null,
          learnNumberValue: '0',
          learnNumberSuffix: '',
          learnYesNoNote: '',
          learnPlayerIds: [],
          learnRoleIds: [],
          learnNoteText: '',
          learnAlignmentTargetId: '',
          customLearnText: '',
          roleChangeQuery: '',
        },
        recordPicker: 'learn',
      }
    case 'nominate-execute':
      return {
        ...cleared,
        pending: {
          ...cleared.pending,
          pendingNominateOptionId: null,
          pendingNominateTargetId: null,
          nominateVoteCount: '0',
          nominateVoterMode: 'none',
          nominateVoterIds: [],
        },
        recordPicker: 'nominate-execute',
      }
    case 'poison-drunk':
      return {
        ...cleared,
        pending: {
          ...cleared.pending,
          pendingStatusOptionId: null,
          customStatusText: '',
        },
        recordPicker: 'status-anomaly',
      }
    case 'death-revive':
      return {
        ...cleared,
        pending: {
          ...cleared.pending,
          pendingDeathReviveCategoryId: null,
          pendingDeathReviveOptionId: null,
        },
        recordPicker: 'death-revive',
      }
    case 'role-change':
      return {
        ...cleared,
        pending: {
          ...cleared.pending,
          pendingRoleChangeOptionId: null,
          pendingRoleChangeRoleId: null,
          pendingRoleChangeOverrideEnabled: false,
          pendingRoleChangeOverrideRoleId: null,
          pendingRoleChangeTargetPlayerId: null,
          pendingRoleChangeFromStoryteller: false,
          roleChangeQuery: '',
          pendingAlignmentOptionId: null,
          customAlignmentText: '',
        },
        recordPicker: 'role-change',
      }
    case 'claim-role':
      return {
        ...cleared,
        pending: {
          ...cleared.pending,
          roleChangeQuery: '',
          customClaimText: '',
        },
        recordPicker: 'claim-role-picker',
      }
    case 'gain-ability':
      return {
        ...cleared,
        pending: {
          ...cleared.pending,
          roleChangeQuery: '',
          customAbilityText: '',
          pendingAbilityMode: 'gain',
          pendingAbilityTargetPlayerId: null,
        },
        recordPicker: 'gain-ability-picker',
      }
    case 'mad':
      return {
        ...cleared,
        pending: {
          ...cleared.pending,
          pendingMadOptionId: null,
          roleChangeQuery: '',
          customMadText: '',
        },
        recordPicker: 'mad',
      }
    case 'custom': {
      if (!cleared.session) return cleared
      if (subject.kind === 'group') {
        return {
          ...cleared,
          actorIds: [groupEntitySelectValue(subject.groupId)],
          actorSlotIndex: 0,
          actionId: '',
          customActionText: '',
          customActionColor: CUSTOM_ACTION_DEFAULT_COLOR,
          targetIds: [''],
          targetSlotIndex: 0,
          pickField: 'target',
          text: '',
          session: {
            phaseId: cleared.session.phaseId,
            mode: 'custom',
            entryPlayerId: cleared.session.entryPlayerId,
            lockedActorGroupId: subject.groupId,
            returnToGroup: { groupId: subject.groupId },
            returnRecordDraft: {
              text: cleared.text,
              draftIcons: [...cleared.draftIcons],
            },
            ...preserveEditSessionFields(cleared.session),
          },
        }
      }
      if (subject.kind === 'multi-player') {
        return {
          ...cleared,
          actorIds: [...subject.memberPlayerIds],
          actorSlotIndex: 0,
          actionId: '',
          customActionText: '',
          customActionColor: CUSTOM_ACTION_DEFAULT_COLOR,
          targetIds: [],
          targetSlotIndex: 0,
          pickField: 'actor',
          text: '',
          session: {
            phaseId: cleared.session.phaseId,
            mode: 'custom',
            entryPlayerId: cleared.session.entryPlayerId,
            lockedActorPlayerIds: [...subject.memberPlayerIds],
            returnToMultiPlayerIds: [...subject.memberPlayerIds],
            returnRecordDraft: {
              text: cleared.text,
              draftIcons: [...cleared.draftIcons],
            },
            ...preserveEditSessionFields(cleared.session),
          },
        }
      }
      return {
        ...cleared,
        actorIds: [subject.player.id],
        actorSlotIndex: 0,
        actionId: '',
        customActionText: '',
        customActionColor: CUSTOM_ACTION_DEFAULT_COLOR,
        targetIds: [],
        targetSlotIndex: 0,
        pickField: 'actor',
        text: '',
        session: {
          phaseId: cleared.session.phaseId,
          mode: 'custom',
          entryPlayerId: cleared.session.entryPlayerId,
          lockedActorPlayerId: subject.player.id,
          returnToPlayerId: subject.player.id,
          returnRecordDraft: {
            text: cleared.text,
            draftIcons: [...cleared.draftIcons],
          },
          ...preserveEditSessionFields(cleared.session),
        },
      }
    }
    default:
      return finishRecordAction(cleared, `${who}${opt.label}`, opt.id, false)
  }
}

function finalizeCustomQuickActionStep(
  state: RecordComposerState,
  ctx: RecordComposerContext,
  commitDirectly: boolean,
): RecordComposerTransition {
  const { pending } = state
  const qa = pending.pendingCustomQuickAction
  if (!qa) return { state: fallbackToRoot(state) }
  const isGlobal = Boolean(qa.isScriptGlobal)
  const groupActorId = qa.groupActorId
  const locale = getCurrentLocale()
  const subject =
    isGlobal
      ? null
      : groupActorId === 'storyteller'
        ? {
            actorToken: getGroupEntity('storyteller', locale).label,
            memberPlayerIds: [] as string[],
            actionPrefix: '',
          }
        : (() => {
            const resolved = resolveActiveSubject(state, ctx)
            if (!resolved) return null
            return {
              actorToken: resolved.actorToken,
              memberPlayerIds: resolved.memberPlayerIds,
              actionPrefix: resolveActionPrefix(state, resolved, 'active'),
            }
          })()
  if (!isGlobal && !subject) return { state: fallbackToRoot(state) }

  if (
    !isCustomQuickActionPipelineComplete(
      qa,
      pending.customQuickActionValues,
      pending.customQuickActionBranchPicks,
      locale,
    )
  ) {
    return { state }
  }

  const rendered = renderCustomQuickActionPipeline(qa, {
    actorToken: subject ? subject.actorToken : '',
    actionPrefix: subject ? subject.actionPrefix : '',
    claimMode: subject ? pending.claimActionMode : false,
    values: pending.customQuickActionValues,
    branchPicks: pending.customQuickActionBranchPicks,
    roles: ctx.match.script.roles,
    locale,
  })
  if (!rendered) return { state }

  const groupCtx = {
    players: ctx.activePhasePlayers,
    roles: ctx.match.script.roles,
  }
  const extractedTargets = extractCustomQuickActionPipelineTargets(
    qa,
    pending.customQuickActionValues,
    pending.customQuickActionBranchPicks,
    locale,
    groupCtx,
  )
  const statusPatches =
    pending.customQuickActionSyncStatus && !pending.claimActionMode
      ? collectCustomQuickActionPipelineStatusEffects(
          qa,
          pending.customQuickActionBranchPicks,
          {
            values: pending.customQuickActionValues,
            actorPlayerIds: subject?.memberPlayerIds ?? [],
            locale,
            players: ctx.activePhasePlayers,
            roles: ctx.match.script.roles,
          },
        )
      : []

  const baseState: RecordComposerState = {
    ...state,
    ...(isGlobal ? { actorIds: [] } : {}),
    ...(extractedTargets.length > 0 ? { targetIds: extractedTargets } : {}),
  }

  const nextState = finishRecordAction(
    baseState,
    rendered,
    'custom',
    false,
    statusPatches.length > 0 ? statusPatches : undefined,
    undefined,
    false,
    [qa.actionId],
    groupActorId,
  )
  if (commitDirectly) {
    return commitRecordEvent(
      nextState,
      nextState.text,
      nextState.draftIcons,
      undefined,
      ctx,
    )
  }
  return { state: nextState }
}

const NON_DIRTY_EDIT_ACTIONS = new Set<RecordComposerAction['type']>([
  'OPEN_COMPOSER',
  'OPEN_PLAYER_DIRECT',
  'OPEN_QUICK_FIELD_STATS',
  'OPEN_EDIT_EVENT',
  'OPEN_RE_RECORD_EVENT',
  'CLOSE_COMPOSER',
  'SET_ROLE_CHANGE_QUERY',
  'SET_ACTOR_SLOT_INDEX',
  'SET_TARGET_SLOT_INDEX',
  'SET_PICK_FIELD',
  'NAVIGATE_BACK',
  'START_IMAGE_UPLOAD',
])

export function reduceRecordComposer(
  state: RecordComposerState,
  action: RecordComposerAction,
  ctx: RecordComposerContext,
): RecordComposerTransition {
  const transition = reduceRecordComposerInner(state, action, ctx)
  if (
    state.session?.editingEventId &&
    transition.state.session?.editingEventId === state.session.editingEventId &&
    !transition.commitEvent &&
    !transition.updateEvent &&
    action.type !== 'SET_SESSION_PHASE_ID' &&
    !NON_DIRTY_EDIT_ACTIONS.has(action.type) &&
    transition.state !== state &&
    !transition.state.editDirty
  ) {
    return {
      ...transition,
      state: { ...transition.state, editDirty: true },
    }
  }
  return transition
}

function reduceRecordComposerInner(
  state: RecordComposerState,
  action: RecordComposerAction,
  ctx: RecordComposerContext,
): RecordComposerTransition {
  const { pending } = state

  switch (action.type) {
    case 'OPEN_COMPOSER':
      return {
        state: resetComposerFields(state, {
          session: { phaseId: action.phaseId, mode: action.mode },
          pickField: action.mode === 'custom' ? 'actor' : 'target',
          endWithPeriod: true,
        }),
      }
    case 'OPEN_EDIT_EVENT':
      return {
        state: {
          ...action.restoredState,
          editDirty: false,
        },
      }
    case 'OPEN_RE_RECORD_EVENT':
      return {
        state: buildReRecordEditState(
          action.event,
          ctx.match,
          ctx.activePhasePlayers,
          action.anchorPlayerId,
        ),
      }
    case 'SET_SESSION_PHASE_ID': {
      if (!state.session) return { state }
      if (!ctx.match.phases.some((p) => p.id === action.phaseId)) {
        return { state }
      }
      const phaseChanged =
        action.phaseId !== state.session.editingOriginal?.phaseId
      return {
        state: {
          ...state,
          session: { ...state.session, phaseId: action.phaseId },
          editDirty: state.editDirty || phaseChanged,
        },
      }
    }
    case 'OPEN_PLAYER_DIRECT': {
      const player = ctx.match.players.find((p) => p.id === action.playerId)
      if (!player) return { state }
      const fresh = resetComposerFields(state, {
        session: {
          phaseId: action.phaseId,
          mode: 'record',
          entryPlayerId: player.id,
          ...(action.focusAbilityRoleId
            ? { focusAbilityRoleId: action.focusAbilityRoleId }
            : {}),
          ...(action.focusNightSlotKey
            ? { focusNightSlotKey: action.focusNightSlotKey }
            : {}),
        },
        pickField: 'target',
        endWithPeriod: true,
      })
      return { state: openPlayerPicker(fresh, player) }
    }
    case 'OPEN_QUICK_FIELD_STATS': {
      const base = resetComposerFields(state, {
        session: { phaseId: action.phaseId, mode: 'record' },
        pickField: 'target',
        endWithPeriod: true,
      })
      if (action.optionId === 'today-votes') {
        const autoIds = extractPhaseVotedPlayerIds(ctx.match, action.phaseId)
        return {
          state: {
            ...base,
            pending: {
              ...base.pending,
              todayVotesAutoIds: autoIds,
              todayVotesSelectedIds: [...autoIds],
            },
            recordPicker: 'global-field-stats-today-votes',
          },
        }
      }
      const snippet = composeFieldStatsReportOption(
        action.optionId,
        ctx.match,
        action.phaseId,
        ctx.activePhasePlayers,
      )
      return {
        state: finishRecordAction(base, snippet, undefined, false),
      }
    }
    case 'OPEN_QUICK_ANNOUNCE_WINNER': {
      const base = resetComposerFields(state, {
        session: { phaseId: action.phaseId, mode: 'record' },
        pickField: 'target',
        endWithPeriod: true,
      })
      return {
        state: {
          ...base,
          recordPicker: 'global-announce-winner',
        },
      }
    }
    case 'CLOSE_COMPOSER': {
      if (state.session?.editingEventId) {
        if (!action.autoCommit || !state.editDirty) {
          return { state: resetComposerFields(state, { session: null }) }
        }
        const editingId = state.session.editingEventId
        const phaseChanged =
          state.session.phaseId !== state.session.editingOriginal?.phaseId
        if (state.session.mode === 'custom' || state.session.mode === 'image') {
          const submitted = reduceSubmitComposer(state, ctx)
          if (submitted.updateEvent) return submitted
          if (phaseChanged) {
            return {
              state: resetComposerFields(state, { session: null }),
              updateEvent: {
                eventId: editingId,
                patch: { phaseId: state.session.phaseId },
              },
            }
          }
          return { state: resetComposerFields(state, { session: null }) }
        }
        if (
          state.recordPicker === 'custom-quick-action' &&
          pending.pendingCustomQuickAction &&
          isCustomQuickActionPipelineComplete(
            pending.pendingCustomQuickAction,
            pending.customQuickActionValues,
            pending.customQuickActionBranchPicks,
            getCurrentLocale(),
          )
        ) {
          return finalizeCustomQuickActionStep(state, ctx, true)
        }
        const liveStep = computeLiveStepPreview(state, ctx)
        const combinedText = liveStep
          ? appendRecordSnippet(state.text, liveStep.snippet)
          : state.text
        const combinedIcons = liveStep
          ? mergeRecordIcons(state.draftIcons, liveStep.icon)
          : state.draftIcons
        const extraVoteRecords: PhaseVoteRecord[] = []
        if (
          state.recordPicker === 'nominate-votes' &&
          pending.nominateVoterMode !== 'none' &&
          pending.nominateVoterIds.length > 0
        ) {
          const parsedVotes = Number.parseInt(pending.nominateVoteCount, 10)
          extraVoteRecords.push({
            voterIds: [...pending.nominateVoterIds],
            ...(pending.pendingNominateTargetId
              ? { nomineeId: pending.pendingNominateTargetId }
              : {}),
            ...(pending.pendingNominateOptionId === 'nominate-storyteller'
              ? { nomineeStoryteller: true }
              : {}),
            votes: Number.isFinite(parsedVotes) ? parsedVotes : 0,
            hiddenInText: pending.nominateVoterMode === 'stats-only',
          })
        }
        if (combinedText.trim().length > 0 || state.draftImages.length > 0) {
          const extraCustomIds =
            state.recordPicker === 'custom-quick-action' &&
            liveStep &&
            pending.pendingCustomQuickAction
              ? [pending.pendingCustomQuickAction.actionId]
              : undefined
          return commitRecordEvent(
            state,
            combinedText,
            combinedIcons,
            undefined,
            ctx,
            extraVoteRecords.length > 0 ? extraVoteRecords : undefined,
            false,
            extraCustomIds,
          )
        }
        if (phaseChanged) {
          return {
            state: resetComposerFields(state, { session: null }),
            updateEvent: {
              eventId: editingId,
              patch: { phaseId: state.session.phaseId },
            },
          }
        }
        return { state: resetComposerFields(state, { session: null }) }
      }

      if (action.autoCommit && state.session) {
        if (state.session.mode === 'custom' || state.session.mode === 'image') {
          const submitted = reduceSubmitComposer(state, ctx)
          if (submitted.commitEvent) return submitted
          return { state: resetComposerFields(state, { session: null }) }
        }
        if (
          state.recordPicker === 'custom-quick-action' &&
          pending.pendingCustomQuickAction &&
          isCustomQuickActionPipelineComplete(
            pending.pendingCustomQuickAction,
            pending.customQuickActionValues,
            pending.customQuickActionBranchPicks,
            getCurrentLocale(),
          )
        ) {
          return finalizeCustomQuickActionStep(state, ctx, true)
        }
        const liveStep = computeLiveStepPreview(state, ctx)
        const combinedText = liveStep
          ? appendRecordSnippet(state.text, liveStep.snippet)
          : state.text
        const combinedIcons = liveStep
          ? mergeRecordIcons(state.draftIcons, liveStep.icon)
          : state.draftIcons
        const extraVoteRecords: PhaseVoteRecord[] = []
        let extraNominationPayload: Record<string, unknown> | undefined
        if (
          state.recordPicker === 'nominate-votes' &&
          state.nominationSplit?.kind === 'vote'
        ) {
          const parsedVotes = Number.parseInt(pending.nominateVoteCount, 10)
          const safeVotes = Number.isFinite(parsedVotes) ? parsedVotes : 0
          const nomVote: NominationVotePayload = {
            sessionId: state.nominationSplit.sessionId,
            nominatorId: state.nominationSplit.nominatorId,
            ...(state.nominationSplit.targetId
              ? { targetId: state.nominationSplit.targetId }
              : {}),
            ...(state.nominationSplit.targetStoryteller
              ? { targetStoryteller: true }
              : {}),
            voteCount: safeVotes,
          }
          extraNominationPayload = {
            [NOMINATION_VOTE_PAYLOAD_KEY]: nomVote,
            [NOMINATION_SESSION_ID_PAYLOAD_KEY]: state.nominationSplit.sessionId,
          }
          if (
            pending.nominateVoterMode !== 'none' &&
            pending.nominateVoterIds.length > 0
          ) {
            extraVoteRecords.push({
              voterIds: [...pending.nominateVoterIds],
              ...(state.nominationSplit.targetId
                ? { nomineeId: state.nominationSplit.targetId }
                : {}),
              ...(state.nominationSplit.targetStoryteller
                ? { nomineeStoryteller: true }
                : {}),
              votes: safeVotes,
              hiddenInText: pending.nominateVoterMode === 'stats-only',
              sessionId: state.nominationSplit.sessionId,
            })
          }
        } else if (
          state.recordPicker === 'nominate-votes' &&
          pending.nominateVoterMode !== 'none' &&
          pending.nominateVoterIds.length > 0
        ) {
          const parsedVotes = Number.parseInt(pending.nominateVoteCount, 10)
          extraVoteRecords.push({
            voterIds: [...pending.nominateVoterIds],
            ...(pending.pendingNominateTargetId
              ? { nomineeId: pending.pendingNominateTargetId }
              : {}),
            ...(pending.pendingNominateOptionId === 'nominate-storyteller'
              ? { nomineeStoryteller: true }
              : {}),
            votes: Number.isFinite(parsedVotes) ? parsedVotes : 0,
            hiddenInText: pending.nominateVoterMode === 'stats-only',
          })
        }
        if (combinedText.trim().length > 0 || state.draftImages.length > 0) {
          const extraCustomIds =
            state.recordPicker === 'custom-quick-action' &&
            liveStep &&
            pending.pendingCustomQuickAction
              ? [pending.pendingCustomQuickAction.actionId]
              : undefined
          return commitRecordEvent(
            state,
            combinedText,
            combinedIcons,
            undefined,
            ctx,
            extraVoteRecords.length > 0 ? extraVoteRecords : undefined,
            false,
            extraCustomIds,
            undefined,
            extraNominationPayload,
          )
        }
      }
      return { state: resetComposerFields(state, { session: null }) }
    }
    case 'SELECT_SEAT':
      return {
        state: reduceSelectSeat(
          state,
          ctx,
          action.playerId,
          action.defaultPhaseId,
        ),
      }
    case 'SET_TEXT':
      return { state: { ...state, text: action.text } }
    case 'SET_END_WITH_PERIOD':
      return { state: { ...state, endWithPeriod: action.endWithPeriod } }
    case 'TOGGLE_EDITING_RAW_TEXT':
      return { state: { ...state, editingRawText: !state.editingRawText } }
    case 'SET_ACTOR_AT':
      return { state: setActorAtIndex(state, action.index, action.actorId) }
    case 'SET_ACTOR_SLOT_INDEX':
      return {
        state: { ...state, actorSlotIndex: action.index, pickField: 'actor' },
      }
    case 'ADD_ACTOR_SLOT': {
      const next = [...state.actorIds, '']
      return {
        state: {
          ...state,
          actorIds: next,
          actorSlotIndex: next.length - 1,
          pickField: 'actor',
        },
      }
    }
    case 'REMOVE_ACTOR_SLOT': {
      if (state.actorIds.length === 0) return { state }
      const next = state.actorIds.filter((_, i) => i !== action.index)
      let nextSlot = state.actorSlotIndex
      if (next.length === 0) {
        nextSlot = 0
      } else if (nextSlot > action.index) {
        nextSlot = Math.min(nextSlot - 1, next.length - 1)
      } else if (nextSlot >= next.length) {
        nextSlot = next.length - 1
      }
      return {
        state: {
          ...state,
          actorIds: next,
          actorSlotIndex: nextSlot,
        },
      }
    }
    case 'SET_ACTION_ID': {
      const isPrivateChat = action.actionId === 'private-chat'
      const nextTargetIds =
        isPrivateChat && state.targetIds.length === 0 ? [''] : state.targetIds
      return {
        state: {
          ...state,
          actionId: action.actionId,
          targetIds: nextTargetIds,
          targetSlotIndex: isPrivateChat ? 0 : state.targetSlotIndex,
          pickField: isPrivateChat ? 'target' : state.pickField,
          customActionColor:
            action.actionId === CUSTOM_ACTION_OPTION_ID &&
            !state.customActionColor
              ? CUSTOM_ACTION_DEFAULT_COLOR
              : state.customActionColor,
        },
      }
    }
    case 'SET_CUSTOM_ACTION_TEXT':
      return { state: { ...state, customActionText: action.value } }
    case 'SET_CUSTOM_ACTION_COLOR':
      return { state: { ...state, customActionColor: action.value } }
    case 'SET_PICK_FIELD':
      return { state: { ...state, pickField: action.pickField } }
    case 'SET_TARGET_AT':
      return { state: setTargetAtIndex(state, action.index, action.playerId) }
    case 'SET_TARGET_SLOT_INDEX':
      return { state: { ...state, targetSlotIndex: action.index } }
    case 'ADD_TARGET_SLOT': {
      const next = [...state.targetIds, '']
      return {
        state: {
          ...state,
          targetIds: next,
          targetSlotIndex: next.length - 1,
          pickField: 'target',
        },
      }
    }
    case 'REMOVE_TARGET_SLOT': {
      if (state.targetIds.length === 0) return { state }
      const next = state.targetIds.filter((_, i) => i !== action.index)
      let nextSlot = state.targetSlotIndex
      if (next.length === 0) {
        nextSlot = 0
      } else if (nextSlot > action.index) {
        nextSlot = Math.min(nextSlot - 1, next.length - 1)
      } else if (nextSlot >= next.length) {
        nextSlot = next.length - 1
      }
      return {
        state: {
          ...state,
          targetIds: next,
          targetSlotIndex: nextSlot,
        },
      }
    }
    case 'START_IMAGE_UPLOAD':
      return {
        state: { ...state, uploadingImages: true, imageUploadError: null },
      }
    case 'FINISH_IMAGE_UPLOAD':
      return {
        state: {
          ...state,
          uploadingImages: false,
          imageUploadError: action.error,
          draftImages:
            action.added.length > 0
              ? [...state.draftImages, ...action.added].slice(0, 4)
              : state.draftImages,
        },
      }
    case 'REMOVE_DRAFT_IMAGE':
      return {
        state: {
          ...state,
          draftImages: state.draftImages.filter((img) => img.id !== action.id),
          imageUploadError: null,
        },
      }
    case 'COMMIT_RECORD':
      return commitRecordEvent(state, state.text, state.draftIcons, undefined, ctx)
    case 'SUBMIT_COMPOSER':
      return reduceSubmitComposer(state, ctx)
    case 'UNDO_STEP':
      return { state: reduceUndoStep(state) }
    case 'GO_TO_HOME': {
      const prevSnapshot =
        state.recordStepHistory[state.recordStepHistory.length - 1]
      const cleared = action.clearDraft
        ? resetComposerFields(state)
        : { ...withClearedSteps(state), editingRawText: false }
      const target = resolveRecordHomeTarget(
        cleared.session?.entryPlayerId,
        ctx.activePhasePlayers.map((p) => p.id),
      )
      if (target.picker === 'player' && target.playerId) {
        return {
          state: {
            ...cleared,
            pending: {
              ...EMPTY_RECORD_STEP_PENDING,
              pendingPlayerId: target.playerId,
            },
            targetIds: [target.playerId],
            targetSlotIndex: 0,
            recordPicker: 'player',
          },
        }
      }
      if (!action.clearDraft && prevSnapshot) {
        if (prevSnapshot.pending.pendingMultiPlayerIds.length > 0) {
          return {
            state: {
              ...cleared,
              pending: {
                ...EMPTY_RECORD_STEP_PENDING,
                pendingMultiPlayerIds: [
                  ...prevSnapshot.pending.pendingMultiPlayerIds,
                ],
                multiPlayerTogetherMode:
                  prevSnapshot.pending.multiPlayerTogetherMode,
              },
              recordPicker: 'player',
            },
          }
        }
        if (prevSnapshot.pending.pendingGroupId) {
          return {
            state: {
              ...cleared,
              pending: {
                ...EMPTY_RECORD_STEP_PENDING,
                pendingGroupId: prevSnapshot.pending.pendingGroupId,
              },
              recordPicker: 'group-menu',
            },
          }
        }
      }
      return { state: { ...cleared, recordPicker: 'root' } }
    }
    case 'ENTER_READY':
      return { state: enterReady(state, action.openEditor) }
    case 'SWITCH_TO_ROOT_PICKER':
      return {
        state: {
          ...withClearedSteps(state),
          session:
            action.clearEntryPlayer && state.session
              ? { phaseId: state.session.phaseId, mode: 'record' }
              : state.session,
          recordPicker: 'root',
        },
      }
    case 'OPEN_GROUP_PICKER':
    case 'SET_GROUP_RECIPIENT':
    case 'PICK_GROUP_SUB_ACTION':
    case 'PICK_GROUP_TARGET_PLAYER':
    case 'PICK_GROUP_ROLE':
    case 'CONFIRM_STORYTELLER_USE_ROLE_ABILITY':
    case 'TOGGLE_GROUP_MULTI_ROLE':
    case 'CLEAR_GROUP_MULTI_ROLES':
    case 'CONFIRM_GROUP_MULTI_ROLES':
    case 'COMMIT_GROUP_AWARD_GRANT':
      return reduceGroupAction(state, action, ctx)

    case 'PICK_GLOBAL_ACTION':
      switch (action.action.id) {
        case 'announce-winner':
          return {
            state: {
              ...withClearedSteps(state),
              recordPicker: 'global-announce-winner',
            },
          }
        case 'field-stats-report':
          return {
            state: {
              ...withClearedSteps(state),
              recordPicker: 'global-field-stats',
            },
          }
        case 'global-announcement':
          return {
            state: enterReady(
              { ...state, recordStepHistory: pushCurrentStep(state) },
              true,
            ),
          }
      }
    case 'PICK_FIELD_STATS_REPORT': {
      if (!state.session) return { state }
      if (action.optionId === 'today-votes') {
        const autoIds = extractPhaseVotedPlayerIds(
          ctx.match,
          state.session.phaseId,
        )
        return {
          state: {
            ...state,
            pending: {
              ...pending,
              todayVotesAutoIds: autoIds,
              todayVotesSelectedIds: [...autoIds],
            },
            recordPicker: 'global-field-stats-today-votes',
          },
        }
      }
      return {
        state: finishRecordAction(
          state,
          composeFieldStatsReportOption(
            action.optionId,
            ctx.match,
            state.session.phaseId,
            ctx.activePhasePlayers,
          ),
          undefined,
          false,
        ),
      }
    }
    case 'TOGGLE_TODAY_VOTE_PLAYER': {
      const prev = pending.todayVotesSelectedIds
      const next = prev.includes(action.playerId)
        ? prev.filter((id) => id !== action.playerId)
        : [...prev, action.playerId]
      return {
        state: {
          ...state,
          pending: { ...pending, todayVotesSelectedIds: next },
        },
      }
    }
    case 'RESET_TODAY_VOTES_TO_AUTO':
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            todayVotesSelectedIds: [...pending.todayVotesAutoIds],
          },
        },
      }
    case 'SELECT_ALL_TODAY_VOTES':
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            todayVotesSelectedIds: ctx.match.players
              .slice()
              .sort((a, b) => a.seatIndex - b.seatIndex)
              .map((p) => p.id),
          },
        },
      }
    case 'CLEAR_TODAY_VOTES':
      return {
        state: {
          ...state,
          pending: { ...pending, todayVotesSelectedIds: [] },
        },
      }
    case 'CONFIRM_TODAY_VOTES': {
      if (!state.session) return { state }
      const snippet = buildTodayVotesReport(
        pending.todayVotesSelectedIds,
        ctx.match,
      )
      if (action.commitDirectly) {
        return commitRecordEvent(
          state,
          appendRecordSnippet(state.text, snippet),
          state.draftIcons,
          undefined,
          ctx,
        )
      }
      return { state: finishRecordAction(state, snippet, undefined, false) }
    }
    case 'PICK_ANNOUNCE_WINNER':
      if (action.option.needsCustomText) {
        return {
          state: {
            ...state,
            pending: { ...pending, customWinnerText: '' },
            recordPicker: 'global-announce-winner-custom',
          },
        }
      }
      return {
        state: finishRecordAction(
          state,
          composeAnnounceWinnerSnippet({ optionId: action.option.id }),
        ),
      }
    case 'SET_CUSTOM_WINNER_TEXT':
      return {
        state: {
          ...state,
          pending: { ...pending, customWinnerText: action.value },
        },
      }
    case 'CONFIRM_CUSTOM_WINNER': {
      const trimmed = pending.customWinnerText.trim()
      if (!trimmed) return { state }
      const snippet = composeAnnounceWinnerSnippet({
        optionId: 'custom-wins',
        customAlignment: trimmed,
      })
      if (action.commitDirectly) {
        return commitRecordEvent(
          state,
          appendRecordSnippet(state.text, snippet),
          state.draftIcons,
        )
      }
      return { state: finishRecordAction(state, snippet) }
    }
    case 'OPEN_MULTI_PLAYER_SELECT':
      return {
        state: {
          ...state,
          abilityChain: INITIAL_ABILITY_CHAIN_STATE,
          pending: {
            ...EMPTY_RECORD_STEP_PENDING,
            pendingMultiPlayerIds: [...pending.pendingMultiPlayerIds],
            multiPlayerTogetherMode: pending.multiPlayerTogetherMode,
          },
          editingRawText: false,
          recordPicker: 'multi-player-select',
        },
      }
    case 'TOGGLE_MULTI_PLAYER': {
      const prev = pending.pendingMultiPlayerIds
      const next = prev.includes(action.playerId)
        ? prev.filter((id) => id !== action.playerId)
        : [...prev, action.playerId]
      return {
        state: {
          ...state,
          pending: { ...pending, pendingMultiPlayerIds: next },
        },
      }
    }
    case 'SET_MULTI_PLAYER_IDS':
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            pendingMultiPlayerIds: [...new Set(action.playerIds)],
          },
        },
      }
    case 'CONFIRM_MULTI_PLAYERS': {
      const idSet = new Set(pending.pendingMultiPlayerIds)
      const sortedPicked = ctx.activePhasePlayers
        .filter((p) => idSet.has(p.id))
        .slice()
        .sort((a, b) => a.seatIndex - b.seatIndex)
      if (sortedPicked.length === 0) return { state }
      if (sortedPicked.length === 1) {
        return {
          state: openPlayerPicker(state, sortedPicked[0]!),
        }
      }
      return {
        state: {
          ...withClearedSteps(state),
          pending: {
            ...EMPTY_RECORD_STEP_PENDING,
            pendingMultiPlayerIds: sortedPicked.map((p) => p.id),
            multiPlayerTogetherMode: pending.multiPlayerTogetherMode,
          },
          editingRawText: false,
          recordPicker: 'player',
        },
      }
    }
    case 'SET_MULTI_PLAYER_TOGETHER_MODE':
      return {
        state: {
          ...state,
          pending: { ...pending, multiPlayerTogetherMode: action.mode },
        },
      }
    case 'SET_CUSTOM_ACTOR_IDS':
      return {
        state: {
          ...state,
          actorIds: action.actorIds.length > 0 ? [...action.actorIds] : [''],
          actorSlotIndex: Math.max(0, action.actorIds.length - 1),
          pickField: 'actor',
        },
      }
    case 'SET_CAUSE_PLAYER_ID':
      return {
        state: {
          ...state,
          pending: { ...pending, pendingCausePlayerId: action.playerId },
        },
      }
    case 'APPLY_ABILITY_SUGGESTION':
      return reduceAbilitySuggestion(state, action.suggestion, ctx, {
        claimMode: false,
        suppressSideEffects: action.suppressSideEffects,
      })
    case 'APPLY_SCRIPT_GLOBAL_QUICK_ACTION': {
      const act = action.suggestion.action
      if (act.kind !== 'custom-quick-action') return { state }
      if (act.isStatic && isCustomQuickActionStatic(act, getCurrentLocale())) {
        const rendered = renderCustomQuickActionTemplate(act.template, {
          actorToken: '',
          roles: ctx.match.script.roles,
          locale: getCurrentLocale(),
        })
        if (!rendered) return { state }
        const baseNoActor: RecordComposerState = {
          ...state,
          actorIds: [],
          targetIds: [],
        }
        const extraIds = [act.actionId]
        if (!baseNoActor.text.trim()) {
          return commitRecordEvent(
            baseNoActor,
            rendered,
            mergeRecordIcons(baseNoActor.draftIcons, 'custom'),
            undefined,
            ctx,
            undefined,
            false,
            extraIds,
          )
        }
        return {
          state: finishRecordAction(
            baseNoActor,
            rendered,
            'custom',
            false,
            undefined,
            undefined,
            false,
            extraIds,
          ),
        }
      }
      const clonedGlobal = cloneCustomQuickAction({
        id: act.actionId,
        label: act.label,
        template: act.template,
        ...(act.oncePerGame ? { oncePerGame: true } : {}),
        ...(act.statusEffect ? { statusEffect: act.statusEffect } : {}),
        ...(act.steps ? { steps: act.steps } : {}),
      })
      return {
        state: {
          ...state,
          actorIds: [],
          targetIds: [],
          abilityChain: INITIAL_ABILITY_CHAIN_STATE,
          pending: {
            ...EMPTY_RECORD_STEP_PENDING,
            pendingCustomQuickAction: {
              actionId: clonedGlobal.id,
              label: clonedGlobal.label,
              template: clonedGlobal.template,
              ...(clonedGlobal.oncePerGame ? { oncePerGame: true } : {}),
              isScriptGlobal: true,
              ...(clonedGlobal.statusEffect
                ? { statusEffect: clonedGlobal.statusEffect }
                : {}),
              ...(clonedGlobal.steps ? { steps: clonedGlobal.steps } : {}),
            },
            customQuickActionValues: {},
            customQuickActionSyncStatus: true,
            customQuickActionStepIndex: 0,
            customQuickActionBranchPicks: {},
          },
          recordPicker: 'custom-quick-action',
        },
      }
    }
    case 'APPLY_GROUP_QUICK_ACTION': {
      const act = action.suggestion.action
      if (act.kind !== 'custom-quick-action') return { state }
      const locale = getCurrentLocale()
      const groupId = action.groupId
      const memberTokens =
        groupId === 'storyteller'
          ? []
          : memberTokensForGroup(ctx.match, ctx.activePhasePlayers, groupId)
      const actorToken = formatGroupActorLabel(groupId, memberTokens, locale)
      const hasStatus = hasAnyPipelineStatusEffect(act, {})
      if (act.isStatic && !hasStatus && isCustomQuickActionStatic(act, locale)) {
        const rendered = renderCustomQuickActionTemplate(act.template, {
          actorToken,
          roles: ctx.match.script.roles,
          locale,
        })
        if (!rendered) return { state }
        const baseGroupState: RecordComposerState = {
          ...state,
          actorIds: [groupEntitySelectValue(groupId)],
          targetIds: [],
        }
        const extraIds = [act.actionId]
        if (!baseGroupState.text.trim()) {
          return commitRecordEvent(
            baseGroupState,
            rendered,
            mergeRecordIcons(baseGroupState.draftIcons, 'custom'),
            undefined,
            ctx,
            undefined,
            false,
            extraIds,
            groupId,
          )
        }
        return {
          state: finishRecordAction(
            baseGroupState,
            rendered,
            'custom',
            false,
            undefined,
            undefined,
            false,
            extraIds,
            groupId,
          ),
        }
      }
      const clonedGroup = cloneCustomQuickAction({
        id: act.actionId,
        label: act.label,
        template: act.template,
        ...(act.oncePerGame ? { oncePerGame: true } : {}),
        ...(act.statusEffect ? { statusEffect: act.statusEffect } : {}),
        ...(act.steps ? { steps: act.steps } : {}),
      })
      return {
        state: {
          ...state,
          actorIds: [groupEntitySelectValue(groupId)],
          targetIds: [],
          abilityChain: INITIAL_ABILITY_CHAIN_STATE,
          pending: {
            ...EMPTY_RECORD_STEP_PENDING,
            pendingGroupId: groupId,
            pendingCustomQuickAction: {
              actionId: clonedGroup.id,
              label: clonedGroup.label,
              template: clonedGroup.template,
              ...(clonedGroup.oncePerGame ? { oncePerGame: true } : {}),
              isScriptGlobal: false,
              groupActorId: groupId,
              ...(clonedGroup.statusEffect
                ? { statusEffect: clonedGroup.statusEffect }
                : {}),
              ...(clonedGroup.steps ? { steps: clonedGroup.steps } : {}),
            },
            customQuickActionValues: {},
            customQuickActionSyncStatus: true,
            customQuickActionStepIndex: 0,
            customQuickActionBranchPicks: {},
          },
          recordPicker: 'custom-quick-action',
        },
      }
    }
    case 'APPLY_CLAIMED_ABILITY_SUGGESTION':
      return reduceAbilitySuggestion(state, action.suggestion, ctx, {
        claimMode: true,
      })
    case 'SET_CUSTOM_QUICK_ACTION_VALUE': {
      const nextState: RecordComposerState = {
        ...state,
        pending: {
          ...pending,
          customQuickActionValues: {
            ...pending.customQuickActionValues,
            [action.key]: action.value,
          },
        },
      }
      const qa = nextState.pending.pendingCustomQuickAction
      if (action.autoCommitIfSingleSlot && qa) {
        const steps = normalizeQuickActionSteps(qa)
        const outcome = canQuickActionStepAutoAdvance(
          steps,
          nextState.pending.customQuickActionStepIndex,
          nextState.pending.customQuickActionValues,
          nextState.pending.customQuickActionBranchPicks,
          {
            draftTextEmpty: !nextState.text.trim(),
            isEditing: Boolean(nextState.session?.editingEventId),
            hasStatusEffectToConfirm:
              !nextState.pending.claimActionMode &&
              hasAnyPipelineStatusEffect(
                qa,
                nextState.pending.customQuickActionBranchPicks,
              ),
            triggeredBySingleSelect: true,
          },
        )
        if (outcome === 'advance') {
          return {
            state: {
              ...nextState,
              pending: {
                ...nextState.pending,
                customQuickActionStepIndex: Math.min(
                  steps.length - 1,
                  nextState.pending.customQuickActionStepIndex + 1,
                ),
              },
            },
          }
        }
        if (outcome === 'commit') {
          return finalizeCustomQuickActionStep(nextState, ctx, true)
        }
      }
      return { state: nextState }
    }
    case 'TOGGLE_CUSTOM_QUICK_ACTION_CHOICE': {
      const curRaw = pending.customQuickActionValues[action.key]
      const curList = Array.isArray(curRaw) ? curRaw : []
      const nextList = curList.includes(action.option)
        ? curList.filter((item) => item !== action.option)
        : [...curList, action.option]
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            customQuickActionValues: {
              ...pending.customQuickActionValues,
              [action.key]: nextList,
            },
          },
        },
      }
    }
    case 'SELECT_CUSTOM_QUICK_ACTION_BRANCH': {
      const qa = pending.pendingCustomQuickAction
      if (!qa) return { state }
      const pickKey = action.parentBranchId
        ? makeSubBranchPickKey(action.stepId, action.parentBranchId)
        : action.stepId
      const prevList = pending.customQuickActionBranchPicks[pickKey] ?? []
      let nextList: string[]
      if (action.multiSelect) {
        nextList = prevList.includes(action.branchId)
          ? prevList.filter((id) => id !== action.branchId)
          : [...prevList, action.branchId]
      } else {
        nextList = prevList[0] === action.branchId ? [] : [action.branchId]
      }
      const nextPicks: Record<string, string[]> = {
        ...pending.customQuickActionBranchPicks,
      }
      if (nextList.length > 0) nextPicks[pickKey] = nextList
      else delete nextPicks[pickKey]
      if (!action.parentBranchId) {
        const nextSet = new Set(nextList)
        for (const oldId of prevList) {
          if (!nextSet.has(oldId)) {
            delete nextPicks[makeSubBranchPickKey(action.stepId, oldId)]
          }
        }
      }
      const nextState: RecordComposerState = {
        ...state,
        pending: { ...pending, customQuickActionBranchPicks: nextPicks },
      }
      if (action.autoAdvance && !action.multiSelect && nextList.length > 0) {
        const steps = normalizeQuickActionSteps(qa)
        const outcome = canQuickActionStepAutoAdvance(
          steps,
          nextState.pending.customQuickActionStepIndex,
          nextState.pending.customQuickActionValues,
          nextPicks,
          {
            draftTextEmpty: !nextState.text.trim(),
            isEditing: Boolean(nextState.session?.editingEventId),
            hasStatusEffectToConfirm:
              !nextState.pending.claimActionMode &&
              hasAnyPipelineStatusEffect(qa, nextPicks),
            triggeredBySingleSelect: true,
          },
        )
        if (outcome === 'advance') {
          return {
            state: {
              ...nextState,
              pending: {
                ...nextState.pending,
                customQuickActionStepIndex: Math.min(
                  steps.length - 1,
                  nextState.pending.customQuickActionStepIndex + 1,
                ),
              },
            },
          }
        }
        if (outcome === 'commit') {
          return finalizeCustomQuickActionStep(nextState, ctx, true)
        }
      }
      return { state: nextState }
    }
    case 'SET_CUSTOM_QUICK_ACTION_STEP_INDEX': {
      const qa = pending.pendingCustomQuickAction
      if (!qa) return { state }
      const steps = normalizeQuickActionSteps(qa)
      const clamped = Math.max(0, Math.min(action.stepIndex, steps.length - 1))
      return {
        state: {
          ...state,
          pending: { ...pending, customQuickActionStepIndex: clamped },
        },
      }
    }
    case 'TOGGLE_CUSTOM_QUICK_ACTION_PLAYER': {
      const curRaw = pending.customQuickActionValues[action.key]
      const curList = Array.isArray(curRaw) ? curRaw : []
      const nextList = curList.includes(action.playerId)
        ? curList.filter((id) => id !== action.playerId)
        : [...curList, action.playerId]
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            customQuickActionValues: {
              ...pending.customQuickActionValues,
              [action.key]: nextList,
            },
          },
        },
      }
    }
    case 'SET_CUSTOM_QUICK_ACTION_SYNC_STATUS':
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            customQuickActionSyncStatus: action.checked,
          },
        },
      }
    case 'CONFIRM_CUSTOM_QUICK_ACTION':
      return finalizeCustomQuickActionStep(state, ctx, action.commitDirectly)
    case 'SELECT_CLAIMED_ROLE_TAB':
      return {
        state: {
          ...state,
          pending: { ...pending, selectedClaimedRoleId: action.roleId },
        },
      }
    case 'COMMIT_CLAIM_AND_CONTINUE_ACTIONS': {
      const committed = commitRecordEvent(
        state,
        state.text,
        state.draftIcons,
        undefined,
        ctx,
      )
      if (!committed.commitEvent || !state.session) return { state }
      return {
        state: {
          ...committed.state,
          session: { ...state.session },
          pending: {
            ...EMPTY_RECORD_STEP_PENDING,
            pendingPlayerId: pending.pendingPlayerId,
            pendingMultiPlayerIds: [...pending.pendingMultiPlayerIds],
            multiPlayerTogetherMode: pending.multiPlayerTogetherMode,
            pendingGroupId: pending.pendingGroupId,
            pendingClaimFollowUpRoleId: pending.pendingClaimFollowUpRoleId,
          },
          recordPicker: 'claim-role-followup',
        },
        commitEvent: committed.commitEvent,
      }
    }
    case 'OPEN_CLAIMED_UNIVERSAL_ACTION': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      const claimedState: RecordComposerState = {
        ...state,
        abilityChain: INITIAL_ABILITY_CHAIN_STATE,
        pending: {
          ...pending,
          claimActionMode: true,
          pendingCausePlayerId: null,
          roleChangeQuery: '',
        },
      }
      if (action.actionId === 'choose') {
        return {
          state: {
            ...claimedState,
            pending: {
              ...claimedState.pending,
              pendingChooseOptionId: null,
              choosePlayerIds: [],
              chooseNoteText: '',
              customChooseText: '',
            },
            recordPicker: 'choose',
          },
        }
      }
      if (action.actionId === 'learn') {
        return {
          state: {
            ...claimedState,
            pending: {
              ...claimedState.pending,
              pendingLearnOptionId: null,
              learnNumberValue: '0',
              learnNumberSuffix: '',
              learnYesNoNote: '',
              learnPlayerIds: [],
              learnRoleIds: [],
              learnNoteText: '',
              learnAlignmentTargetId: '',
              customLearnText: '',
            },
            recordPicker: 'learn',
          },
        }
      }
      const nextHistory = pushCurrentStep(claimedState)
      const locale = getCurrentLocale()
      const claimTag = getClaimPrefixTag(locale)
      return {
        state: enterReady(
          {
            ...claimedState,
            recordStepHistory: nextHistory,
            text: appendRecordSnippet(
              claimedState.text,
              locale === 'en'
                ? `${subject.actorToken} ${claimTag}`
                : `${subject.actorToken}${claimTag}`,
            ),
            draftIcons: mergeRecordIcons(claimedState.draftIcons, 'claim-role'),
          },
          true,
        ),
      }
    }
    case 'PICK_PLAYER_ACTION':
      return { state: reducePickPlayerAction(state, action.action, ctx) }

    case 'PICK_CHOOSE_OPTION':
    case 'TOGGLE_CHOOSE_PLAYER':
    case 'CLEAR_CHOOSE_PLAYERS':
    case 'SET_CHOOSE_NOTE_TEXT':
    case 'SET_CHOOSE_SYNC_TARGET_EFFECT':
    case 'SET_CHOOSE_FANGGU_MODE':
    case 'ADVANCE_CHOOSE_FOLLOW_UP':
    case 'CONFIRM_CHOOSE_PLAYERS':
    case 'PICK_CHOOSE_PLAYER_ROLE_TARGET':
    case 'PICK_CHOOSE_ROLE':
    case 'SET_CHOOSE_ROLE_AUTO_CONDITION':
    case 'SET_CUSTOM_CHOOSE_TEXT':
    case 'CONFIRM_CUSTOM_CHOOSE':
      return reduceChooseAction(state, action, ctx)

    case 'PICK_LEARN_OPTION':
    case 'SET_LEARN_NUMBER_VALUE':
    case 'SET_LEARN_NUMBER_SUFFIX':
    case 'CONFIRM_LEARN_NUMBER':
    case 'SET_LEARN_YES_NO_NOTE':
    case 'PICK_LEARN_YES_NO':
    case 'PICK_LEARN_PLAYER_IS_ROLE_TARGET':
    case 'PICK_LEARN_PLAYER_IS_ROLE_ROLE':
    case 'TOGGLE_LEARN_TWO_PLAYERS_TARGET':
    case 'CLEAR_LEARN_PLAYERS':
    case 'PICK_LEARN_TWO_PLAYERS_ROLE':
    case 'TOGGLE_LEARN_PLAYER':
    case 'SET_LEARN_PLAYER_IDS':
    case 'SET_LEARN_NOTE_TEXT':
    case 'CONFIRM_LEARN_PLAYERS':
    case 'TOGGLE_LEARN_ROLE':
    case 'SET_LEARN_ROLE_IDS':
    case 'CLEAR_LEARN_ROLES':
    case 'CONFIRM_LEARN_ROLES':
    case 'SET_LEARN_ALIGNMENT_TARGET_ID':
    case 'PICK_LEARN_ALIGNMENT':
    case 'SET_CUSTOM_LEARN_TEXT':
    case 'CONFIRM_CUSTOM_LEARN':
      return reduceLearnAction(state, action, ctx)

    case 'PICK_NOMINATE_EXECUTE_OPTION': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      const opt = action.option
      if (opt.needsTargetPlayer) {
        return {
          state: {
            ...state,
            nominationSplit: null,
            pending: {
              ...pending,
              pendingNominateOptionId: opt.id,
              pendingNominateTargetId: null,
              nominateVoteCount: '0',
              nominateVoteCountManual: false,
              nominateVoterMode: ctx.defaultNominateVoterMode ?? 'none',
              nominateVoterIds: [],
            },
            recordPicker: 'nominate-target',
          },
        }
      }
      if (opt.needsVoteCount) {
        return {
          state: {
            ...state,
            nominationSplit: null,
            pending: {
              ...pending,
              pendingNominateOptionId: opt.id,
              pendingNominateTargetId: null,
              nominateVoteCount: '0',
              nominateVoteCountManual: false,
              nominateVoterMode: ctx.defaultNominateVoterMode ?? 'none',
              nominateVoterIds: [],
            },
            recordPicker: 'nominate-votes',
          },
        }
      }
      const isPassiveExecution = opt.id === 'executed-simple'
      const votedRecords: PhaseVoteRecord[] | undefined =
        opt.id === 'voted' &&
        !pending.claimActionMode &&
        subject.memberPlayerIds.length > 0
          ? [{ voterIds: [...subject.memberPlayerIds] }]
          : undefined
      return {
        state: finishRecordAction(
          state,
          composeNominateExecuteSnippet({
            actorName: subject.actorToken,
            optionId: opt.id,
            causePlayerName: isPassiveExecution
              ? resolveCauseToken(state)
              : undefined,
            actionPrefix: resolveActionPrefix(
              state,
              subject,
              isPassiveExecution ? 'passive' : 'active',
            ),
          }),
          'nominate-execute',
          false,
          undefined,
          votedRecords,
        ),
      }
    }
    case 'START_NOMINATE_SPLIT': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      return {
        state: {
          ...state,
          nominationSplit: { kind: 'start' },
          pending: {
            ...pending,
            pendingNominateOptionId: 'nominate-player-no-votes',
            pendingNominateTargetId: null,
            nominateVoteCount: '0',
            nominateVoteCountManual: false,
            nominateVoterMode: ctx.defaultNominateVoterMode ?? 'none',
            nominateVoterIds: [],
          },
          recordPicker: 'nominate-target',
        },
      }
    }
    case 'PICK_NOMINATE_SPLIT_STORYTELLER': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject || !state.session) return { state: fallbackToRoot(state) }
      const nominatorId =
        subject.kind === 'player'
          ? subject.player.id
          : subject.memberPlayerIds[0] ?? ''
      if (!nominatorId) return { state }
      const sessionId = action.sessionId?.trim() || createNominationSessionId()
      const nomSession: NominationSessionPayload = {
        id: sessionId,
        nominatorId,
        targetStoryteller: true,
        status: 'open',
      }
      const snippet = composeSplitNominationOpenSnippet({
        nominatorToken: subject.actorToken,
        targetStoryteller: true,
      })
      return commitRecordEvent(
        { ...state, actorIds: [nominatorId], targetIds: [] },
        appendRecordSnippet(state.text, snippet),
        mergeRecordIcons(state.draftIcons, 'nominate-execute'),
        undefined,
        ctx,
        undefined,
        false,
        undefined,
        undefined,
        {
          [NOMINATION_SESSION_PAYLOAD_KEY]: nomSession,
          [NOMINATION_SESSION_ID_PAYLOAD_KEY]: sessionId,
        },
      )
    }
    case 'PICK_NOMINATE_TARGET': {
      const subject = resolveActiveSubject(state, ctx)
      if (state.nominationSplit?.kind === 'start') {
        if (!subject || !state.session) {
          return { state: { ...state, nominationSplit: null, recordPicker: 'nominate-execute' } }
        }
        const nominatorId =
          subject.kind === 'player'
            ? subject.player.id
            : subject.memberPlayerIds[0] ?? ''
        if (!nominatorId) return { state }
        const sessionId = action.sessionId?.trim() || createNominationSessionId()
        const nomSession: NominationSessionPayload = {
          id: sessionId,
          nominatorId,
          targetId: action.target.id,
          status: 'open',
        }
        const snippet = composeSplitNominationOpenSnippet({
          nominatorToken: subject.actorToken,
          targetToken: playerMentionToken(action.target.id),
        })
        return commitRecordEvent(
          { ...state, actorIds: [nominatorId], targetIds: [action.target.id] },
          appendRecordSnippet(state.text, snippet),
          mergeRecordIcons(state.draftIcons, 'nominate-execute'),
          undefined,
          ctx,
          undefined,
          false,
          undefined,
          undefined,
          {
            [NOMINATION_SESSION_PAYLOAD_KEY]: nomSession,
            [NOMINATION_SESSION_ID_PAYLOAD_KEY]: sessionId,
          },
        )
      }
      const opt = pending.pendingNominateOptionId
        ? getNominateExecuteOptions().find(
            (o) => o.id === pending.pendingNominateOptionId,
          )
        : undefined
      if (!subject || !opt || !pending.pendingNominateOptionId) {
        return { state: { ...state, recordPicker: 'nominate-execute' } }
      }
      if (opt.needsVoteCount) {
        return {
          state: {
            ...state,
            pending: {
              ...pending,
              pendingNominateTargetId: action.target.id,
              nominateVoteCount: '0',
              nominateVoteCountManual: false,
              nominateVoterMode: ctx.defaultNominateVoterMode ?? 'none',
              nominateVoterIds: [],
            },
            recordPicker: 'nominate-votes',
          },
        }
      }
      return {
        state: finishRecordAction(
          state,
          composeNominateExecuteSnippet({
            actorName: subject.actorToken,
            optionId: pending.pendingNominateOptionId,
            targetName: playerMentionToken(action.target.id),
            actionPrefix: resolveActionPrefix(state, subject, 'active'),
          }),
          'nominate-execute',
        ),
      }
    }
    case 'OPEN_NOMINATION_SESSION_SPEECH': {
      const locale = getCurrentLocale()
      const isEn = locale === 'en'
      const { session: nom, speaker } = action
      const isNominator = speaker === 'nominator'
      const speakerId = isNominator
        ? nom.nominatorId
        : nom.targetStoryteller
          ? undefined
          : nom.targetId
      const prefill = isNominator
        ? isEn
          ? `${playerMentionToken(nom.nominatorId)} spoke: `
          : `${playerMentionToken(nom.nominatorId)} 发言：`
        : nom.targetStoryteller
          ? isEn
            ? 'Storyteller spoke: '
            : '说书人 发言：'
          : nom.targetId
            ? isEn
              ? `${playerMentionToken(nom.targetId)} spoke: `
              : `${playerMentionToken(nom.targetId)} 发言：`
            : isEn
              ? 'Defense speech: '
              : '被提名方发言：'
      return {
        state: resetComposerFields(state, {
          session: {
            phaseId: action.phaseId,
            mode: 'record',
            ...(speakerId ? { entryPlayerId: speakerId } : {}),
          },
          actorIds: speakerId ? [speakerId] : [''],
          targetIds: nom.targetId ? [nom.targetId] : [''],
          text: prefill,
          editingRawText: true,
          recordPicker: 'ready',
          endWithPeriod: true,
          nominationSplit: {
            kind: 'session-note',
            sessionId: nom.id,
            nominatorId: nom.nominatorId,
            ...(nom.targetId ? { targetId: nom.targetId } : {}),
            ...(nom.targetStoryteller ? { targetStoryteller: true } : {}),
          },
        }),
      }
    }
    case 'OPEN_NOMINATION_SESSION_DIALOGUE': {
      const { session: nom } = action
      return {
        state: resetComposerFields(state, {
          session: {
            phaseId: action.phaseId,
            mode: 'custom',
          },
          actorIds: [''],
          actorSlotIndex: 0,
          targetIds: [''],
          targetSlotIndex: 0,
          pickField: 'actor',
          text: '',
          endWithPeriod: true,
          nominationSplit: {
            kind: 'session-note',
            sessionId: nom.id,
            nominatorId: nom.nominatorId,
            ...(nom.targetId ? { targetId: nom.targetId } : {}),
            ...(nom.targetStoryteller ? { targetStoryteller: true } : {}),
          },
        }),
      }
    }
    case 'OPEN_NOMINATION_SESSION_VOTE': {
      const { session: nom } = action
      return {
        state: resetComposerFields(state, {
          session: {
            phaseId: action.phaseId,
            mode: 'record',
            entryPlayerId: nom.nominatorId,
          },
          actorIds: [nom.nominatorId],
          targetIds: nom.targetId ? [nom.targetId] : [''],
          endWithPeriod: true,
          pending: {
            ...EMPTY_RECORD_STEP_PENDING,
            pendingPlayerId: nom.nominatorId,
            pendingNominateOptionId: nom.targetStoryteller
              ? 'nominate-storyteller'
              : 'nominate-player-with-votes',
            pendingNominateTargetId: nom.targetStoryteller
              ? null
              : (nom.targetId ?? null),
            nominateVoteCount: '0',
            nominateVoteCountManual: false,
            nominateVoterMode: ctx.defaultNominateVoterMode ?? 'none',
            nominateVoterIds: [],
          },
          nominationSplit: {
            kind: 'vote',
            sessionId: nom.id,
            nominatorId: nom.nominatorId,
            ...(nom.targetId ? { targetId: nom.targetId } : {}),
            ...(nom.targetStoryteller ? { targetStoryteller: true } : {}),
          },
          recordPicker: 'nominate-votes',
        }),
      }
    }
    case 'SET_NOMINATE_VOTE_COUNT':
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            nominateVoteCount: action.value,
            nominateVoteCountManual: true,
          },
        },
      }
    case 'SET_NOMINATE_VOTER_MODE':
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            nominateVoterMode: action.mode,
            nominateVoterIds:
              action.mode === 'none' ? [] : pending.nominateVoterIds,
            nominateVoteCount:
              action.mode === 'none' && !pending.nominateVoteCountManual
                ? '0'
                : pending.nominateVoteCount,
          },
        },
      }
    case 'TOGGLE_NOMINATE_VOTER': {
      const prev = pending.nominateVoterIds
      const next = prev.includes(action.playerId)
        ? prev.filter((id) => id !== action.playerId)
        : [...prev, action.playerId]
      const nextVoteCount =
        !pending.nominateVoteCountManual ||
        pending.nominateVoteCount === String(prev.length)
          ? String(next.length)
          : pending.nominateVoteCount
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            nominateVoterIds: next,
            nominateVoteCount: nextVoteCount,
          },
        },
      }
    }
    case 'SYNC_NOMINATE_VOTE_COUNT_TO_VOTERS':
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            nominateVoteCount: String(pending.nominateVoterIds.length),
            nominateVoteCountManual: false,
          },
        },
      }
    case 'CLEAR_NOMINATE_VOTERS': {
      const nextVoteCount =
        !pending.nominateVoteCountManual ||
        pending.nominateVoteCount === String(pending.nominateVoterIds.length)
          ? '0'
          : pending.nominateVoteCount
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            nominateVoterIds: [],
            nominateVoteCount: nextVoteCount,
          },
        },
      }
    }
    case 'CONFIRM_NOMINATE_VOTES': {
      const parsedVotes = Number.parseInt(pending.nominateVoteCount, 10)
      const safeVotes = Number.isFinite(parsedVotes) ? parsedVotes : 0
      const voterNames =
        pending.nominateVoterMode === 'show'
          ? pending.nominateVoterIds.map(playerMentionToken)
          : undefined

      if (state.nominationSplit?.kind === 'vote') {
        const nom = state.nominationSplit
        const nomVote: NominationVotePayload = {
          sessionId: nom.sessionId,
          nominatorId: nom.nominatorId,
          ...(nom.targetId ? { targetId: nom.targetId } : {}),
          ...(nom.targetStoryteller ? { targetStoryteller: true } : {}),
          voteCount: safeVotes,
        }
        const voteRecords: PhaseVoteRecord[] | undefined =
          pending.nominateVoterMode !== 'none' &&
          pending.nominateVoterIds.length > 0
            ? [
                {
                  voterIds: [...pending.nominateVoterIds],
                  ...(nom.targetId ? { nomineeId: nom.targetId } : {}),
                  ...(nom.targetStoryteller
                    ? { nomineeStoryteller: true }
                    : {}),
                  votes: safeVotes,
                  hiddenInText: pending.nominateVoterMode === 'stats-only',
                  sessionId: nom.sessionId,
                },
              ]
            : undefined
        const snippet = composeSplitNominationVoteSnippet({
          nominatorToken: playerMentionToken(nom.nominatorId),
          targetToken: nom.targetId
            ? playerMentionToken(nom.targetId)
            : undefined,
          targetStoryteller: nom.targetStoryteller,
          voteCount: safeVotes,
          voterTokens: voterNames,
        })
        const extraPayload: Record<string, unknown> = {
          [NOMINATION_VOTE_PAYLOAD_KEY]: nomVote,
          [NOMINATION_SESSION_ID_PAYLOAD_KEY]: nom.sessionId,
        }
        if (action.commitDirectly) {
          return commitRecordEvent(
            state,
            appendRecordSnippet(state.text, snippet),
            mergeRecordIcons(state.draftIcons, 'nominate-execute'),
            undefined,
            ctx,
            voteRecords,
            false,
            undefined,
            undefined,
            extraPayload,
          )
        }
        const nextReady = finishRecordAction(
          state,
          snippet,
          'nominate-execute',
          false,
          undefined,
          voteRecords,
        )
        return {
          state: {
            ...nextReady,
            nominationSplit: {
              kind: 'session-note',
              sessionId: nom.sessionId,
              nominatorId: nom.nominatorId,
              ...(nom.targetId ? { targetId: nom.targetId } : {}),
              ...(nom.targetStoryteller ? { targetStoryteller: true } : {}),
            },
          },
        }
      }

      const subject = resolveActiveSubject(state, ctx)
      const opt = pending.pendingNominateOptionId
        ? getNominateExecuteOptions().find(
            (o) => o.id === pending.pendingNominateOptionId,
          )
        : undefined
      const target = pending.pendingNominateTargetId
        ? ctx.match.players.find(
            (p) => p.id === pending.pendingNominateTargetId,
          )
        : undefined
      if (!subject || !opt || !pending.pendingNominateOptionId) {
        return { state: { ...state, recordPicker: 'nominate-execute' } }
      }
      if (opt.needsTargetPlayer && !target) {
        return { state: { ...state, recordPicker: 'nominate-target' } }
      }
      const voteRecords: PhaseVoteRecord[] | undefined =
        pending.nominateVoterMode !== 'none' &&
        pending.nominateVoterIds.length > 0
          ? [
              {
                voterIds: [...pending.nominateVoterIds],
                ...(target ? { nomineeId: target.id } : {}),
                ...(pending.pendingNominateOptionId === 'nominate-storyteller'
                  ? { nomineeStoryteller: true }
                  : {}),
                votes: safeVotes,
                hiddenInText: pending.nominateVoterMode === 'stats-only',
              },
            ]
          : undefined
      const snippet = composeNominateExecuteSnippet({
        actorName: subject.actorToken,
        optionId: pending.pendingNominateOptionId,
        targetName: target ? playerMentionToken(target.id) : undefined,
        votes: safeVotes,
        voterNames,
        actionPrefix: resolveActionPrefix(state, subject, 'active'),
      })
      if (action.commitDirectly) {
        return commitRecordEvent(
          state,
          appendRecordSnippet(state.text, snippet),
          mergeRecordIcons(state.draftIcons, 'nominate-execute'),
          undefined,
          ctx,
          voteRecords,
        )
      }
      return {
        state: finishRecordAction(
          state,
          snippet,
          'nominate-execute',
          false,
          undefined,
          voteRecords,
        ),
      }
    }
    case 'PICK_STATUS_ANOMALY_OPTION': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      if (action.option.opensMadnessMenu) {
        return {
          state: {
            ...state,
            pending: {
              ...pending,
              pendingMadOptionId: null,
              roleChangeQuery: '',
              customMadText: '',
            },
            recordPicker: 'mad',
          },
        }
      }
      if (action.option.needsCustomText) {
        return {
          state: {
            ...state,
            pending: {
              ...pending,
              pendingStatusOptionId: action.option.id,
              customStatusText: '',
            },
            recordPicker: 'status-anomaly-custom',
          },
        }
      }
      return {
        state: finishRecordAction(
          state,
          composeStatusAnomalySnippet({
            actorName: subject.actorToken,
            optionId: action.option.id,
            causePlayerName: resolveCauseToken(state),
            actionPrefix: resolveActionPrefix(state, subject, 'passive'),
          }),
          'poison-drunk',
        ),
      }
    }
    case 'SET_STATUS_ANOMALY_CUSTOM_MODE':
      return {
        state: {
          ...state,
          pending: { ...pending, pendingStatusOptionId: action.optionId },
        },
      }
    case 'RELEASE_CUSTOM_STATUS': {
      const actor = ctx.match.players.find((p) => p.id === action.playerId)
      if (!actor) return { state }
      const cleanLabel =
        normalizeCustomStatusLabel(action.customLabel) ||
        action.customLabel.trim()
      return {
        state: finishRecordAction(
          state,
          composeStatusAnomalySnippet({
            actorName: playerMentionToken(actor.id),
            optionId: 'release-custom-status',
            customText: cleanLabel,
          }),
          'poison-drunk',
          false,
          [
            {
              playerId: actor.id,
              statusId: customStatusKey(cleanLabel),
              op: 'remove',
            },
          ],
        ),
      }
    }
    case 'SET_CUSTOM_STATUS_TEXT':
      return {
        state: {
          ...state,
          pending: { ...pending, customStatusText: action.value },
        },
      }
    case 'CONFIRM_CUSTOM_STATUS': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject || !pending.pendingStatusOptionId) {
        return { state: { ...state, recordPicker: 'status-anomaly' } }
      }
      const custom = normalizeCustomStatusLabel(pending.customStatusText)
      if (!custom) return { state }
      const optionId =
        pending.pendingStatusOptionId === 'release-custom-status'
          ? 'release-custom-status'
          : 'custom-status'
      const snippet = composeStatusAnomalySnippet({
        actorName: subject.actorToken,
        optionId,
        customText: custom,
        causePlayerName: resolveCauseToken(state),
        actionPrefix: resolveActionPrefix(state, subject, 'passive'),
      })
      const statusOp: 'add' | 'remove' =
        optionId === 'release-custom-status' ? 'remove' : 'add'
      const statusPatches: StatusPatch[] | undefined =
        !pending.claimActionMode && subject.memberPlayerIds.length > 0
          ? subject.memberPlayerIds.map((playerId) => ({
              playerId,
              statusId: customStatusKey(custom),
              op: statusOp,
            }))
          : undefined
      if (action.commitDirectly) {
        return commitRecordEvent(
          state,
          appendRecordSnippet(state.text, snippet),
          mergeRecordIcons(state.draftIcons, 'poison-drunk'),
          statusPatches,
          ctx,
        )
      }
      return {
        state: finishRecordAction(
          state,
          snippet,
          'poison-drunk',
          false,
          statusPatches,
        ),
      }
    }
    case 'PICK_DEATH_REVIVE_CATEGORY': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            pendingDeathReviveCategoryId: action.category.id,
            pendingDeathReviveOptionId: null,
          },
          recordPicker: 'death-revive-option',
        },
      }
    }
    case 'PICK_DEATH_REVIVE_OPTION': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      if (action.option.needsTargetPlayer) {
        return {
          state: {
            ...state,
            pending: {
              ...pending,
              pendingDeathReviveOptionId: action.option.id,
            },
            recordPicker: 'death-revive-target',
          },
        }
      }
      return {
        state: finishRecordAction(
          state,
          composeDeathReviveSnippet({
            actorName: subject.actorToken,
            optionId: action.option.id,
            causePlayerName: resolveCauseToken(state),
            actionPrefix: resolveActionPrefix(state, subject, 'passive'),
          }),
          'death-revive',
        ),
      }
    }
    case 'PICK_DEATH_REVIVE_TARGET': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject || !pending.pendingDeathReviveOptionId) {
        return { state: { ...state, recordPicker: 'death-revive-option' } }
      }
      return {
        state: finishRecordAction(
          state,
          composeDeathReviveSnippet({
            actorName: subject.actorToken,
            optionId: pending.pendingDeathReviveOptionId,
            targetName: playerMentionToken(action.target.id),
            causePlayerName: resolveCauseToken(state),
            actionPrefix: resolveActionPrefix(state, subject, 'passive'),
          }),
          'death-revive',
        ),
      }
    }
    case 'PICK_SPECIAL_DEATH_STATE': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      return {
        state: finishRecordAction(
          state,
          composeSpecialDeathStateSnippet({
            actorName: subject.actorToken,
            stateKind: action.stateKind,
            causePlayerName: resolveCauseToken(state),
            actionPrefix: resolveActionPrefix(state, subject, 'passive'),
          }),
          'death-revive',
        ),
      }
    }
    case 'PICK_ROLE_CHANGE_OPTION': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            pendingRoleChangeOptionId: action.option.id,
            pendingRoleChangeRoleId: null,
            pendingRoleChangeOverrideEnabled: false,
            pendingRoleChangeOverrideRoleId: null,
            roleChangeQuery: '',
            pendingAlignmentOptionId: null,
            customAlignmentText: '',
          },
          recordPicker: action.option.needsRole
            ? 'role-change-role'
            : 'role-change-alignment',
        },
      }
    }
    case 'SET_ROLE_CHANGE_TARGET_PLAYER': {
      const nextTargetId = action.playerId
      const selfId = pending.pendingPlayerId
      const nextCause =
        nextTargetId && selfId && nextTargetId !== selfId
          ? selfId
          : pending.pendingCausePlayerId === selfId
            ? null
            : pending.pendingCausePlayerId
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            pendingRoleChangeTargetPlayerId: nextTargetId,
            pendingCausePlayerId: nextCause,
          },
        },
      }
    }
    case 'SET_CHOOSE_ROLE_ALIGNMENT':
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            pendingChooseRoleAlignmentId: action.alignmentId,
            ...(action.alignmentId !== 'custom'
              ? { pendingChooseRoleCustomAlignment: '' }
              : {}),
          },
        },
      }
    case 'SET_CHOOSE_ROLE_CUSTOM_ALIGNMENT':
      return {
        state: {
          ...state,
          pending: { ...pending, pendingChooseRoleCustomAlignment: action.value },
        },
      }
    case 'CONFIRM_ROLE_CHANGE_KEEP_PERCEIVED': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      const overrideRole = pending.pendingRoleChangeOverrideRoleId
        ? ctx.match.script.roles.find(
            (r) => r.id === pending.pendingRoleChangeOverrideRoleId,
          )
        : undefined
      if (!overrideRole) return { state }
      if (state.recordPicker === 'choose-player-role-role') {
        const targetId = pending.choosePlayerIds[0]
        if (!targetId) return { state }
        const targetPlayer = ctx.activePhasePlayers.find((p) => p.id === targetId)
        const perceivedRole = targetPlayer?.roleId
          ? ctx.match.script.roles.find((r) => r.id === targetPlayer.roleId)
          : undefined
        if (!perceivedRole) return { state }
        return {
          state: finalizeChoosePlayerRoleChange(
            state,
            ctx,
            subject,
            targetId,
            perceivedRole,
            overrideRole,
          ),
        }
      }
      const targetId = pending.pendingRoleChangeTargetPlayerId ?? pending.pendingPlayerId
      const targetPlayer = targetId
        ? ctx.activePhasePlayers.find((p) => p.id === targetId)
        : undefined
      const perceivedRole = targetPlayer?.roleId
        ? ctx.match.script.roles.find((r) => r.id === targetPlayer.roleId)
        : undefined
      if (!perceivedRole) return { state }
      return {
        state: advanceAfterRoleChangeRolePickedState(
          state,
          subject,
          perceivedRole,
          overrideRole,
        ),
      }
    }
    case 'CONFIRM_ROLE_CHANGE_SKIP_PERCEIVED': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      const overrideRole = pending.pendingRoleChangeOverrideRoleId
        ? ctx.match.script.roles.find(
            (r) => r.id === pending.pendingRoleChangeOverrideRoleId,
          )
        : undefined
      if (!overrideRole) return { state }
      if (state.recordPicker === 'choose-player-role-role') {
        const targetId = pending.choosePlayerIds[0]
        if (!targetId) return { state }
        return {
          state: finalizeChoosePlayerRoleChange(
            state,
            ctx,
            subject,
            targetId,
            overrideRole,
            undefined,
          ),
        }
      }
      return {
        state: advanceAfterRoleChangeRolePickedState(
          state,
          subject,
          undefined,
          overrideRole,
        ),
      }
    }
    case 'TOGGLE_ROLE_CHANGE_OVERRIDE':
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            pendingRoleChangeOverrideEnabled: action.checked,
            pendingRoleChangeOverrideRoleId: action.checked
              ? pending.pendingRoleChangeOverrideRoleId
              : null,
          },
        },
      }
    case 'PICK_ROLE_CHANGE_ROLE': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject || !pending.pendingRoleChangeOptionId) {
        return { state: { ...state, recordPicker: 'role-change' } }
      }
      if (!pending.pendingRoleChangeOverrideEnabled && isCognitiveOverrideRole(action.role)) {
        return {
          state: {
            ...state,
            pending: {
              ...pending,
              pendingRoleChangeOverrideEnabled: true,
              pendingRoleChangeOverrideRoleId: action.role.id,
              pendingRoleChangeRoleId: null,
            },
          },
        }
      }
      if (pending.pendingRoleChangeOverrideEnabled) {
        const overrideRole = pending.pendingRoleChangeOverrideRoleId
          ? ctx.match.script.roles.find(
              (r) => r.id === pending.pendingRoleChangeOverrideRoleId,
            )
          : undefined
        if (!overrideRole) {
          return {
            state: {
              ...state,
              pending: {
                ...pending,
                pendingRoleChangeRoleId: action.role.id,
              },
            },
          }
        }
        return {
          state: advanceAfterRoleChangeRolePickedState(
            state,
            subject,
            action.role,
            overrideRole,
          ),
        }
      }
      return {
        state: advanceAfterRoleChangeRolePickedState(
          state,
          subject,
          action.role,
          undefined,
        ),
      }
    }
    case 'PICK_ROLE_CHANGE_OVERRIDE_ROLE': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) {
        return { state: { ...state, recordPicker: 'role-change' } }
      }
      if (state.recordPicker === 'choose-player-role-role') {
        const targetId = pending.choosePlayerIds[0]
        const nextOverrideId =
          pending.pendingRoleChangeOverrideRoleId === action.role.id
            ? null
            : action.role.id
        const nextState: RecordComposerState = {
          ...state,
          pending: {
            ...pending,
            pendingRoleChangeOverrideEnabled: true,
            pendingRoleChangeOverrideRoleId: nextOverrideId,
          },
        }
        if (nextOverrideId && targetId && pending.pendingRoleChangeRoleId) {
          const perceivedRole = ctx.match.script.roles.find(
            (r) => r.id === pending.pendingRoleChangeRoleId,
          )
          if (perceivedRole) {
            return {
              state: finalizeChoosePlayerRoleChange(
                nextState,
                ctx,
                subject,
                targetId,
                perceivedRole,
                action.role,
              ),
            }
          }
        }
        return { state: nextState }
      }
      if (!pending.pendingRoleChangeOptionId) {
        return { state: { ...state, recordPicker: 'role-change' } }
      }
      const nextOverrideId =
        pending.pendingRoleChangeOverrideRoleId === action.role.id
          ? null
          : action.role.id
      const nextState: RecordComposerState = {
        ...state,
        pending: {
          ...pending,
          pendingRoleChangeOverrideEnabled: true,
          pendingRoleChangeOverrideRoleId: nextOverrideId,
        },
      }
      if (nextOverrideId && pending.pendingRoleChangeRoleId) {
        const perceivedRole = ctx.match.script.roles.find(
          (r) => r.id === pending.pendingRoleChangeRoleId,
        )
        if (perceivedRole) {
          return {
            state: advanceAfterRoleChangeRolePickedState(
              nextState,
              subject,
              perceivedRole,
              action.role,
            ),
          }
        }
      }
      return { state: nextState }
    }
    case 'PICK_ALIGNMENT_OPTION': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject || !pending.pendingRoleChangeOptionId) {
        return { state: { ...state, recordPicker: 'role-change' } }
      }
      if (action.option.needsCustomText) {
        return {
          state: {
            ...state,
            pending: {
              ...pending,
              pendingAlignmentOptionId: action.option.id,
              customAlignmentText: '',
            },
            recordPicker: 'role-change-alignment-custom',
          },
        }
      }
      const selectedRole = pending.pendingRoleChangeRoleId
        ? ctx.match.script.roles.find(
            (r) => r.id === pending.pendingRoleChangeRoleId,
          )
        : undefined
      const selectedOverrideRole =
        pending.pendingRoleChangeOverrideEnabled &&
        pending.pendingRoleChangeOverrideRoleId
          ? ctx.match.script.roles.find(
              (r) => r.id === pending.pendingRoleChangeOverrideRoleId,
            )
          : undefined
      const rcTarget = resolveRoleChangeTarget(state, subject)
      return {
        state: finishRecordAction(
          {
            ...state,
            pending: {
              ...pending,
              pendingRoleChangeTargetPlayerId: null,
              pendingRoleChangeFromStoryteller: false,
            },
          },
          composeRoleChangeSnippet({
            actorName: rcTarget.targetToken,
            optionId: pending.pendingRoleChangeOptionId,
            roleName: selectedRole ? roleMention(selectedRole) : undefined,
            overrideRoleName: selectedOverrideRole
              ? roleMention(selectedOverrideRole)
              : undefined,
            alignmentId: action.option.id,
            causePlayerName: rcTarget.causePlayerName,
            actionPrefix: rcTarget.actionPrefix,
            storytellerPrefix: rcTarget.storytellerPrefix,
          }),
          'role-change',
        ),
      }
    }
    case 'SET_CUSTOM_ALIGNMENT_TEXT':
      return {
        state: {
          ...state,
          pending: { ...pending, customAlignmentText: action.value },
        },
      }
    case 'CONFIRM_CUSTOM_ALIGNMENT': {
      const subject = resolveActiveSubject(state, ctx)
      if (
        !subject ||
        !pending.pendingRoleChangeOptionId ||
        !pending.pendingAlignmentOptionId
      ) {
        return { state: { ...state, recordPicker: 'role-change-alignment' } }
      }
      const custom = pending.customAlignmentText.trim()
      if (!custom) return { state }
      const selectedRole = pending.pendingRoleChangeRoleId
        ? ctx.match.script.roles.find(
            (r) => r.id === pending.pendingRoleChangeRoleId,
          )
        : undefined
      const selectedOverrideRole =
        pending.pendingRoleChangeOverrideEnabled &&
        pending.pendingRoleChangeOverrideRoleId
          ? ctx.match.script.roles.find(
              (r) => r.id === pending.pendingRoleChangeOverrideRoleId,
            )
          : undefined
      const rcTarget = resolveRoleChangeTarget(state, subject)
      const snippet = composeRoleChangeSnippet({
        actorName: rcTarget.targetToken,
        optionId: pending.pendingRoleChangeOptionId,
        roleName: selectedRole ? roleMention(selectedRole) : undefined,
        overrideRoleName: selectedOverrideRole
          ? roleMention(selectedOverrideRole)
          : undefined,
        alignmentId: pending.pendingAlignmentOptionId,
        customAlignment: custom,
        causePlayerName: rcTarget.causePlayerName,
        actionPrefix: rcTarget.actionPrefix,
        storytellerPrefix: rcTarget.storytellerPrefix,
      })
      if (action.commitDirectly) {
        return commitRecordEvent(
          state,
          appendRecordSnippet(state.text, snippet),
          mergeRecordIcons(state.draftIcons, 'role-change'),
          undefined,
          ctx,
        )
      }
      return { state: finishRecordAction(state, snippet, 'role-change') }
    }
    case 'PICK_CLAIM_ROLE': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      const nextHistory = pushCurrentStep(state)
      const snippet = composeClaimRoleSnippet({
        actorName: subject.actorToken,
        roleName: roleMention(action.role),
        actionPrefix: resolveActionPrefix(state, subject, 'active'),
      })
      return {
        state: {
          ...state,
          proxyReport: null,
          recordStepHistory: nextHistory,
          text: appendRecordSnippet(state.text, snippet),
          draftIcons: mergeRecordIcons(state.draftIcons, 'claim-role'),
          editingRawText: false,
          abilityChain: INITIAL_ABILITY_CHAIN_STATE,
          pending: {
            ...pending,
            roleChangeQuery: '',
            customClaimText: '',
            claimActionMode: false,
            pendingClaimFollowUpRoleId: action.role.id,
          },
          recordPicker: 'claim-role-followup',
        },
      }
    }
    case 'PICK_CLAIM_FACTION_OR_ALIGNMENT': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      const snippet = composeClaimFactionOrAlignmentSnippet({
        actorName: subject.actorToken,
        kind: action.kind,
      })
      return {
        state: finishRecordAction(
          { ...state, proxyReport: null },
          snippet,
          'claim-role',
        ),
      }
    }
    case 'OPEN_CLAIM_DIRECT_LEARN': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      return {
        state: {
          ...state,
          proxyReport: null,
          abilityChain: INITIAL_ABILITY_CHAIN_STATE,
          pending: {
            ...pending,
            claimActionMode: true,
            pendingClaimFollowUpRoleId: null,
            pendingCausePlayerId: null,
            pendingLearnOptionId: null,
            learnNumberValue: '0',
            learnNumberSuffix: '',
            learnYesNoNote: '',
            learnPlayerIds: [],
            learnRoleIds: [],
            learnNoteText: '',
            learnAlignmentTargetId: '',
            customLearnText: '',
            roleChangeQuery: '',
          },
          recordPicker: 'learn',
        },
      }
    }
    case 'OPEN_PROXY_REPORT': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      return {
        state: {
          ...state,
          abilityChain: INITIAL_ABILITY_CHAIN_STATE,
          nominationSplit: null,
          proxyReport: {
            active: true,
            step: 'role-picker',
            roleId: null,
            targetPlayerId: null,
          },
          pending: {
            ...pending,
            roleChangeQuery: '',
            customClaimText: '',
            claimActionMode: false,
            pendingClaimFollowUpRoleId: null,
            pendingCausePlayerId: null,
          },
          recordPicker: 'claim-role-picker',
        },
      }
    }
    case 'SET_PROXY_TARGET_PLAYER': {
      const cur = state.proxyReport ?? {
        active: true,
        step: 'role-picker' as const,
        roleId: null,
        targetPlayerId: null,
      }
      return {
        state: {
          ...state,
          proxyReport: {
            ...cur,
            active: true,
            targetPlayerId: action.playerId,
          },
        },
      }
    }
    case 'PICK_PROXY_ROLE': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      const cur = state.proxyReport ?? {
        active: true,
        step: 'role-picker' as const,
        roleId: null,
        targetPlayerId: null,
      }
      return {
        state: {
          ...state,
          abilityChain: INITIAL_ABILITY_CHAIN_STATE,
          proxyReport: {
            active: true,
            step: 'followup',
            roleId: action.role.id,
            targetPlayerId: cur.targetPlayerId,
          },
          pending: {
            ...pending,
            roleChangeQuery: '',
            claimActionMode: true,
            pendingClaimFollowUpRoleId: null,
            pendingCausePlayerId: null,
          },
          recordPicker: 'claim-role-followup',
        },
      }
    }
    case 'APPLY_PROXY_ABILITY_SUGGESTION':
      return reduceAbilitySuggestion(state, action.suggestion, ctx, {
        claimMode: true,
        proxyMode: true,
      })
    case 'OPEN_PROXY_UNIVERSAL_ACTION': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject || !state.proxyReport?.active) {
        return { state: fallbackToRoot(state) }
      }
      const proxyBase: RecordComposerState = {
        ...state,
        abilityChain: INITIAL_ABILITY_CHAIN_STATE,
        pending: {
          ...pending,
          claimActionMode: true,
          pendingCausePlayerId: null,
          roleChangeQuery: '',
        },
      }
      if (action.actionId === 'choose') {
        return {
          state: {
            ...proxyBase,
            pending: {
              ...proxyBase.pending,
              pendingChooseOptionId: null,
              choosePlayerIds: [],
              chooseNoteText: '',
              customChooseText: '',
            },
            recordPicker: 'choose',
          },
        }
      }
      if (action.actionId === 'learn') {
        const pickerByOpt: Record<LearnOption['id'], RecordPicker> = {
          'learn-number': 'learn-number',
          'learn-yes-no': 'learn-yes-no',
          'learn-player-is-role': 'learn-player-is-role-target',
          'learn-two-players-role': 'learn-two-players-targets',
          'learn-players': 'learn-players',
          'learn-roles': 'learn-roles',
          'learn-alignment': 'learn-alignment',
          'learn-custom': 'learn-custom',
        }
        const nextPicker: RecordPicker = action.learnOptionId
          ? pickerByOpt[action.learnOptionId]
          : 'learn'
        return {
          state: {
            ...proxyBase,
            pending: {
              ...proxyBase.pending,
              pendingLearnOptionId: action.learnOptionId ?? null,
              learnNumberValue: '0',
              learnNumberSuffix: '',
              learnYesNoNote: '',
              learnPlayerIds: [],
              learnRoleIds: [],
              learnNoteText: '',
              learnAlignmentTargetId: '',
              customLearnText: '',
            },
            recordPicker: nextPicker,
          },
        }
      }
      const nextHistory = pushCurrentStep(proxyBase)
      const locale = getCurrentLocale()
      const proxyPrefix = buildProxyReportPrefix(state.proxyReport, locale)
      return {
        state: enterReady(
          {
            ...proxyBase,
            recordStepHistory: nextHistory,
            text: appendRecordSnippet(
              proxyBase.text,
              locale === 'en'
                ? `${subject.actorToken} ${proxyPrefix} `
                : `${subject.actorToken}${proxyPrefix}`,
            ),
            draftIcons: mergeRecordIcons(proxyBase.draftIcons, 'claim-role'),
          },
          true,
        ),
      }
    }
    case 'OPEN_CLAIM_CUSTOM':
      return {
        state: {
          ...state,
          pending: { ...pending, customClaimText: '' },
          recordPicker: 'claim-role-custom',
        },
      }
    case 'SET_CUSTOM_CLAIM_TEXT':
      return {
        state: {
          ...state,
          pending: { ...pending, customClaimText: action.value },
        },
      }
    case 'CONFIRM_CUSTOM_CLAIM': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      const trimmed = pending.customClaimText.trim()
      if (!trimmed) return { state }
      const snippet = composeClaimRoleSnippet({
        actorName: subject.actorToken,
        customClaim: trimmed,
        actionPrefix: resolveActionPrefix(state, subject, 'active'),
      })
      if (action.commitDirectly) {
        return commitRecordEvent(
          state,
          appendRecordSnippet(state.text, snippet),
          mergeRecordIcons(state.draftIcons, 'claim-role'),
          undefined,
          ctx,
        )
      }
      return { state: finishRecordAction(state, snippet, 'claim-role') }
    }
    case 'SET_ABILITY_MODE':
      return {
        state: {
          ...state,
          pending: { ...pending, pendingAbilityMode: action.mode },
        },
      }
    case 'SET_ABILITY_TARGET_PLAYER': {
      const nextTargetId = action.playerId
      const selfId = pending.pendingPlayerId
      const nextCause =
        nextTargetId && selfId && nextTargetId !== selfId
          ? selfId
          : pending.pendingCausePlayerId === selfId
            ? null
            : pending.pendingCausePlayerId
      return {
        state: {
          ...state,
          pending: {
            ...pending,
            pendingAbilityTargetPlayerId: nextTargetId,
            pendingCausePlayerId: nextCause,
          },
        },
      }
    }
    case 'PICK_GAIN_ABILITY_ROLE': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      const hasOther =
        Boolean(pending.pendingAbilityTargetPlayerId) &&
        subject.kind === 'player' &&
        pending.pendingAbilityTargetPlayerId !== subject.player.id
      return {
        state: finishRecordAction(
          {
            ...state,
            pending: {
              ...pending,
              pendingAbilityMode: 'gain',
              pendingAbilityTargetPlayerId: null,
            },
          },
          composeGainAbilitySnippet({
            actorName: hasOther
              ? playerMentionToken(pending.pendingAbilityTargetPlayerId!)
              : subject.actorToken,
            roleName: roleMention(action.role),
            causePlayerName: hasOther
              ? resolveCauseToken(state) ?? subject.actorToken
              : resolveCauseToken(state),
            actionPrefix: hasOther ? '' : resolveActionPrefix(state, subject, 'passive'),
          }),
          'gain-ability',
        ),
      }
    }
    case 'PICK_LOSE_ABILITY_ROLE': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      const hasOther =
        Boolean(pending.pendingAbilityTargetPlayerId) &&
        subject.kind === 'player' &&
        pending.pendingAbilityTargetPlayerId !== subject.player.id
      return {
        state: finishRecordAction(
          {
            ...state,
            pending: {
              ...pending,
              pendingAbilityMode: 'gain',
              pendingAbilityTargetPlayerId: null,
            },
          },
          composeLoseAbilitySnippet({
            actorName: hasOther
              ? playerMentionToken(pending.pendingAbilityTargetPlayerId!)
              : subject.actorToken,
            kind: 'role',
            roleName: roleMention(action.role),
            causePlayerName: hasOther
              ? resolveCauseToken(state) ?? subject.actorToken
              : resolveCauseToken(state),
            actionPrefix: hasOther ? '' : resolveActionPrefix(state, subject, 'passive'),
          }),
          'gain-ability',
        ),
      }
    }
    case 'PICK_LOSE_ABILITY_SPECIAL': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      const hasOther =
        Boolean(pending.pendingAbilityTargetPlayerId) &&
        subject.kind === 'player' &&
        pending.pendingAbilityTargetPlayerId !== subject.player.id
      return {
        state: finishRecordAction(
          {
            ...state,
            pending: {
              ...pending,
              pendingAbilityMode: 'gain',
              pendingAbilityTargetPlayerId: null,
            },
          },
          composeLoseAbilitySnippet({
            actorName: hasOther
              ? playerMentionToken(pending.pendingAbilityTargetPlayerId!)
              : subject.actorToken,
            kind: action.kind,
            causePlayerName: hasOther
              ? resolveCauseToken(state) ?? subject.actorToken
              : resolveCauseToken(state),
            actionPrefix: hasOther ? '' : resolveActionPrefix(state, subject, 'passive'),
          }),
          'gain-ability',
        ),
      }
    }
    case 'OPEN_GAIN_ABILITY_CUSTOM':
      return {
        state: {
          ...state,
          pending: { ...pending, customAbilityText: '' },
          recordPicker: 'gain-ability-custom',
        },
      }
    case 'SET_CUSTOM_ABILITY_TEXT':
      return {
        state: {
          ...state,
          pending: { ...pending, customAbilityText: action.value },
        },
      }
    case 'CONFIRM_CUSTOM_ABILITY': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      const trimmed = pending.customAbilityText.trim()
      if (!trimmed) return { state }
      const hasOther =
        Boolean(pending.pendingAbilityTargetPlayerId) &&
        subject.kind === 'player' &&
        pending.pendingAbilityTargetPlayerId !== subject.player.id
      const actorName = hasOther
        ? playerMentionToken(pending.pendingAbilityTargetPlayerId!)
        : subject.actorToken
      const causePlayerName = hasOther
        ? resolveCauseToken(state) ?? subject.actorToken
        : resolveCauseToken(state)
      const actionPrefix = hasOther
        ? ''
        : resolveActionPrefix(state, subject, 'passive')
      const snippet =
        pending.pendingAbilityMode === 'lose'
          ? composeLoseAbilitySnippet({
              actorName,
              kind: 'custom',
              customAbility: trimmed,
              causePlayerName,
              actionPrefix,
            })
          : composeGainAbilitySnippet({
              actorName,
              customAbility: trimmed,
              causePlayerName,
              actionPrefix,
            })
      if (action.commitDirectly) {
        return commitRecordEvent(
          state,
          appendRecordSnippet(state.text, snippet),
          mergeRecordIcons(state.draftIcons, 'gain-ability'),
          undefined,
          ctx,
        )
      }
      return { state: finishRecordAction(state, snippet, 'gain-ability') }
    }
    case 'PICK_MADNESS_OPTION': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      if (action.option.needsRole) {
        return {
          state: {
            ...state,
            pending: {
              ...pending,
              pendingMadOptionId: action.option.id,
              roleChangeQuery: '',
            },
            recordPicker: 'mad-role',
          },
        }
      }
      if (action.option.needsTargetPlayer) {
        return {
          state: {
            ...state,
            pending: { ...pending, pendingMadOptionId: action.option.id },
            recordPicker: 'mad-target',
          },
        }
      }
      if (action.option.needsCustomText) {
        return {
          state: {
            ...state,
            pending: {
              ...pending,
              pendingMadOptionId: action.option.id,
              customMadText: '',
            },
            recordPicker: 'mad-custom',
          },
        }
      }
      return {
        state: finishRecordAction(
          state,
          composeMadnessSnippet({
            actorName: subject.actorToken,
            optionId: action.option.id,
            causePlayerName: resolveCauseToken(state),
            actionPrefix: resolveActionPrefix(state, subject, 'passive'),
          }),
          'mad',
        ),
      }
    }
    case 'PICK_MADNESS_ROLE': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      return {
        state: finishRecordAction(
          state,
          composeMadnessSnippet({
            actorName: subject.actorToken,
            optionId: pending.pendingMadOptionId ?? 'mad-about-role',
            roleName: roleMention(action.role),
            causePlayerName: resolveCauseToken(state),
            actionPrefix: resolveActionPrefix(state, subject, 'passive'),
          }),
          'mad',
        ),
      }
    }
    case 'PICK_MADNESS_TARGET': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      return {
        state: finishRecordAction(
          state,
          composeMadnessSnippet({
            actorName: subject.actorToken,
            optionId: pending.pendingMadOptionId ?? 'mad-player-evil',
            targetName: playerMentionToken(action.target.id),
            causePlayerName: resolveCauseToken(state),
            actionPrefix: resolveActionPrefix(state, subject, 'passive'),
          }),
          'mad',
        ),
      }
    }
    case 'SET_CUSTOM_MAD_TEXT':
      return {
        state: { ...state, pending: { ...pending, customMadText: action.value } },
      }
    case 'CONFIRM_CUSTOM_MAD': {
      const subject = resolveActiveSubject(state, ctx)
      if (!subject) return { state: fallbackToRoot(state) }
      const trimmed = pending.customMadText.trim()
      if (!trimmed) return { state }
      const snippet = composeMadnessSnippet({
        actorName: subject.actorToken,
        optionId: 'mad-custom',
        customText: trimmed,
        causePlayerName: resolveCauseToken(state),
        actionPrefix: resolveActionPrefix(state, subject, 'passive'),
      })
      if (action.commitDirectly) {
        return commitRecordEvent(
          state,
          appendRecordSnippet(state.text, snippet),
          mergeRecordIcons(state.draftIcons, 'mad'),
          undefined,
          ctx,
        )
      }
      return { state: finishRecordAction(state, snippet, 'mad') }
    }
    case 'SET_ROLE_CHANGE_QUERY':
      return {
        state: {
          ...state,
          pending: { ...pending, roleChangeQuery: action.query },
        },
      }
    case 'RETURN_FROM_CUSTOM_TO_GROUP': {
      if (!state.session?.returnToGroup) return { state }
      const back = state.session.returnToGroup
      const saved = state.session.returnRecordDraft
      return {
        state: {
          ...state,
          session: {
            phaseId: state.session.phaseId,
            mode: 'record',
            entryPlayerId: state.session.entryPlayerId,
            ...preserveEditSessionFields(state.session),
          },
          actorIds: [''],
          actorSlotIndex: 0,
          actionId: '',
          customActionText: '',
          customActionColor: CUSTOM_ACTION_DEFAULT_COLOR,
          targetIds: [''],
          targetSlotIndex: 0,
          text: saved?.text ?? '',
          draftIcons: saved?.draftIcons ?? [],
          pending: {
            ...pending,
            pendingGroupId: back.groupId,
            pendingGroupParentActionId: back.parentActionId ?? null,
            pendingGroupActionId: null,
          },
          recordPicker: back.parentActionId ? 'group-submenu' : 'group-menu',
        },
      }
    }
    case 'RETURN_FROM_CUSTOM_TO_PLAYER': {
      if (!state.session?.returnToPlayerId) return { state }
      const backPlayerId = state.session.returnToPlayerId
      const saved = state.session.returnRecordDraft
      return {
        state: {
          ...state,
          session: {
            phaseId: state.session.phaseId,
            mode: 'record',
            entryPlayerId: state.session.entryPlayerId,
            ...preserveEditSessionFields(state.session),
          },
          actorIds: [''],
          actorSlotIndex: 0,
          actionId: '',
          customActionText: '',
          customActionColor: CUSTOM_ACTION_DEFAULT_COLOR,
          targetIds: [backPlayerId],
          targetSlotIndex: 0,
          text: saved?.text ?? '',
          draftIcons: saved?.draftIcons ?? [],
          pending: {
            ...pending,
            pendingPlayerId: backPlayerId,
          },
          recordPicker: 'player',
        },
      }
    }
    case 'RETURN_FROM_CUSTOM_TO_MULTI_PLAYER': {
      if (!state.session?.returnToMultiPlayerIds?.length) return { state }
      const backIds = state.session.returnToMultiPlayerIds
      const saved = state.session.returnRecordDraft
      return {
        state: {
          ...state,
          session: {
            phaseId: state.session.phaseId,
            mode: 'record',
            entryPlayerId: state.session.entryPlayerId,
            ...preserveEditSessionFields(state.session),
          },
          actorIds: [''],
          actorSlotIndex: 0,
          actionId: '',
          customActionText: '',
          customActionColor: CUSTOM_ACTION_DEFAULT_COLOR,
          targetIds: [''],
          targetSlotIndex: 0,
          text: saved?.text ?? '',
          draftIcons: saved?.draftIcons ?? [],
          pending: {
            ...pending,
            pendingMultiPlayerIds: [...backIds],
          },
          recordPicker: 'player',
        },
      }
    }
    case 'NAVIGATE_BACK':
      return { state: reduceNavigateBack(state, action.target) }
  }
}

export function getComposerSubtitleText(
  state: RecordComposerState,
  ctx: RecordComposerContext,
  activePhase: { kind: Match['phases'][number]['kind']; index: number },
  locale: AppLocale = getCurrentLocale(),
): string {
  const isEn = locale === 'en'
  const base = isEn
    ? formatPhaseEnLabel(activePhase.kind, activePhase.index)
    : `${formatPhaseLabel(activePhase.kind, activePhase.index, 'zh-CN')} · ${formatPhaseEnLabel(activePhase.kind, activePhase.index)}`
  if (state.session?.mode === 'record' && state.session.entryPlayerId) {
    const entryPlayer = ctx.activePhasePlayers.find(
      (p) => p.id === state.session!.entryPlayerId,
    )
    if (entryPlayer) {
      return `${base} · ${playerLogLabel(ctx.match, entryPlayer, locale)}`
    }
  }
  if (state.session?.mode === 'custom' && state.session.lockedActorPlayerId) {
    const locked = ctx.activePhasePlayers.find(
      (p) => p.id === state.session!.lockedActorPlayerId,
    )
    if (locked) {
      return `${base} · ${playerLogLabel(ctx.match, locked, locale)}`
    }
  }
  if (
    state.session?.mode === 'custom' &&
    state.session.lockedActorPlayerIds &&
    state.session.lockedActorPlayerIds.length > 0
  ) {
    return isEn
      ? `${base} · Selected ${state.session.lockedActorPlayerIds.length}`
      : `${base} · 已选 ${state.session.lockedActorPlayerIds.length} 人`
  }
  return base
}

export function getComposerPromptText(
  state: RecordComposerState,
  ctx: RecordComposerContext,
  locale: AppLocale = getCurrentLocale(),
): string {
  const isEn = locale === 'en'
  const { match, activePhasePlayers } = ctx
  const { pending, recordPicker } = state
  const subject = resolveActiveSubject(state, ctx)
  const pendingGroup = pending.pendingGroupId
    ? getGroupEntity(pending.pendingGroupId, locale)
    : undefined
  const pendingGroupParentAction =
    pending.pendingGroupId && pending.pendingGroupParentActionId
      ? getGroupSubActions(pending.pendingGroupId, locale).find(
          (a) => a.id === pending.pendingGroupParentActionId,
        )
      : undefined
  const pendingGroupAction = findActiveGroupSubAction(
    pending.pendingGroupId,
    pending.pendingGroupActionId,
  )
  const pendingGroupTargetPlayer = pending.pendingGroupTargetPlayerId
    ? activePhasePlayers.find((p) => p.id === pending.pendingGroupTargetPlayerId)
    : undefined
  const pendingDeathReviveCategory = pending.pendingDeathReviveCategoryId
    ? getDeathReviveCategories(locale).find(
        (c) => c.id === pending.pendingDeathReviveCategoryId,
      )
    : undefined
  const pendingDeathReviveOption = pending.pendingDeathReviveOptionId
    ? getDeathReviveOptions(locale).find(
        (o) => o.id === pending.pendingDeathReviveOptionId,
      )
    : undefined
  const pendingRoleChangeRole = pending.pendingRoleChangeRoleId
    ? match.script.roles.find((r) => r.id === pending.pendingRoleChangeRoleId)
    : undefined
  const pendingRoleChangeOverrideRole =
    pending.pendingRoleChangeOverrideEnabled &&
    pending.pendingRoleChangeOverrideRoleId
      ? match.script.roles.find(
          (r) => r.id === pending.pendingRoleChangeOverrideRoleId,
        )
      : undefined
  const claimedFollowUpRole = pending.pendingClaimFollowUpRoleId
    ? match.script.roles.find((r) => r.id === pending.pendingClaimFollowUpRoleId)
    : undefined

  if (recordPicker === 'multi-player-select') {
    return isEn
      ? `Group Action — select multiple players (${pending.pendingMultiPlayerIds.length} selected)`
      : `多选玩家共同行动 — 勾选多名玩家（已选 ${pending.pendingMultiPlayerIds.length} 人）`
  }
  if (recordPicker === 'ready') {
    return isEn
      ? 'Review the preview above before committing, or go back, edit text directly, or append another action'
      : '确认上方预览内容无误后直接写入，也可返回上一级修改、编辑原文或继续追加'
  }
  if (recordPicker === 'group-menu' && pendingGroup) {
    return isEn
      ? `${pendingGroup.label} — pick an action or return`
      : `${pendingGroup.label} — 点一项继续，或返回改选其他对象`
  }
  if (
    recordPicker === 'group-submenu' &&
    pendingGroup &&
    pendingGroupParentAction
  ) {
    return isEn
      ? `${pendingGroup.label} · ${pendingGroupParentAction.label} — pick an action`
      : `${pendingGroup.label} · ${pendingGroupParentAction.label} — 点一项继续`
  }
  if (
    recordPicker === 'group-player-target' &&
    pendingGroup &&
    pendingGroupAction
  ) {
    return `${pendingGroup.label} · ${pendingGroupAction.playerPrompt ?? (isEn ? 'Pick player' : '点选相关玩家')}`
  }
  if (
    recordPicker === 'group-role-picker' &&
    pendingGroup &&
    pendingGroupAction
  ) {
    const defaultRolePrompt = isEn ? 'Pick script role' : '点选剧本角色'
    return pendingGroupTargetPlayer
      ? isEn
        ? `${pendingGroup.label} · Selected "${playerLogLabel(match, pendingGroupTargetPlayer)}" — ${pendingGroupAction.rolePrompt ?? defaultRolePrompt}`
        : `${pendingGroup.label} · 已选「${playerLogLabel(match, pendingGroupTargetPlayer)}」— ${pendingGroupAction.rolePrompt ?? defaultRolePrompt}`
      : `${pendingGroup.label} · ${pendingGroupAction.rolePrompt ?? defaultRolePrompt}`
  }
  if (
    recordPicker === 'group-multi-role-picker' &&
    pendingGroup &&
    pendingGroupAction
  ) {
    return `${pendingGroup.label} · ${pendingGroupAction.rolePrompt ?? (isEn ? 'Pick script role' : '点选剧本角色')}`
  }
  if (recordPicker === 'group-award-picker') {
    return isEn
      ? 'Grant Award — pick an award, player, and optional remark'
      : '颁发成就 — 选择成就、获奖玩家与可选评语'
  }
  if (recordPicker === 'group-storyteller-ability') {
    const stRole = pending.pendingStorytellerAbilityRoleId
      ? match.script.roles.find(
          (r) => r.id === pending.pendingStorytellerAbilityRoleId,
        )
      : undefined
    const roleLabel = stRole
      ? localizeRoleName(stRole, locale)
      : isEn
        ? 'role'
        : '角色'
    return isEn
      ? `Storyteller · Using ${roleLabel}’s ability — log directly or pick a quick action`
      : `说书人 · 使用「${roleLabel}」的能力 — 可直接写入，或点选下方快捷操作`
  }
  if (recordPicker === 'global-announce-winner') {
    return isEn
      ? 'Declare Winner — pick winning team or draw'
      : '宣布胜负 — 选择获胜阵营或平局'
  }
  if (recordPicker === 'global-announce-winner-custom') {
    return isEn
      ? 'Declare Winner · enter custom alignment name to log'
      : '宣布胜负 · 填写自定义获胜阵营后可直接写入记录'
  }
  if (recordPicker === 'global-field-stats') {
    return isEn
      ? 'Insert Field Summary — pick summary type'
      : '插入场上信息统计报告 — 选择要生成的统计内容'
  }
  if (recordPicker === 'global-field-stats-today-votes') {
    return isEn
      ? 'Today’s Voters — pre-checked from this phase; adjust as needed'
      : '今日投票 — 已自动勾选本阶段记录过的投票玩家，可手动增减'
  }
  if (subject) {
    const label = subject.displayLabel
    const proxyRoleObj =
      state.proxyReport?.active && state.proxyReport.roleId
        ? match.script.roles.find((r) => r.id === state.proxyReport!.roleId)
        : undefined
    const claimHint = state.proxyReport?.active
      ? isEn
        ? ' · [Proxy]'
        : ' · 【代报】'
      : pending.claimActionMode
        ? isEn
          ? ' · [Claimed]'
          : ' · 【声称】'
        : ''
    const locClaimRole = claimedFollowUpRole
      ? localizeRoleName(claimedFollowUpRole, locale)
      : isEn
        ? 'role'
        : '角色'
    const locProxyRole = proxyRoleObj
      ? localizeRoleName(proxyRoleObj, locale)
      : isEn
        ? 'role'
        : '角色'
    const locChangeRole = pendingRoleChangeRole
      ? localizeRoleName(pendingRoleChangeRole, locale)
      : ''
    const locOverrideRole = pendingRoleChangeOverrideRole
      ? localizeRoleName(pendingRoleChangeOverrideRole, locale)
      : ''

    if (state.proxyReport?.active) {
      if (state.proxyReport.step === 'role-picker' && recordPicker === 'claim-role-picker') {
        return isEn
          ? `${label} · Proxy Report — pick the role to report (optional target player above)`
          : `${label} · 代报信息 — 优先选择要代报的角色（顶部可选指定被代报玩家）`
      }
      if (state.proxyReport.step === 'followup' && recordPicker === 'claim-role-followup') {
        return isEn
          ? `${label} · [Proxy] "${locProxyRole}" — pick a suggested or structured learn action (isolated)`
          : `${label} · 【代报】「${locProxyRole}」— 选择能力推荐或结构化得知（隔离模式，不改真实状态）`
      }
    }

    switch (recordPicker) {
      case 'claim-role-followup':
        return isEn
          ? `${label} · Claimed "${locClaimRole}" — commit directly or add a claimed action`
          : `${label} · 已声称「${locClaimRole}」— 可直接写入，或继续补全该角色的声称动作`
      case 'nominate-execute':
        return isEn
          ? `${label} · Nominate / Execute — pick an action`
          : `${label} · 提名/处决 — 点一项继续`
      case 'nominate-target':
        if (state.nominationSplit?.kind === 'start') {
          return isEn
            ? `Start nomination by ${label} — pick nominee to open session immediately`
            : `${label}发起提名 — 点选被提名目标后立即写入开启记录，随后可插发言再记票`
        }
        return isEn
          ? `Who did ${label} nominate? — Pick nominee`
          : `${label}提名谁？ — 点选被提名玩家`
      case 'nominate-votes':
        if (state.nominationSplit?.kind === 'vote') {
          return isEn
            ? 'Close nomination & count votes — select vote count (and optional voters) to finish'
            : '结束本次提名并记票 — 选择票数（可选记录投票玩家）后写入独立投票记录'
        }
        return isEn
          ? 'Select vote count (and optional voters) to commit'
          : '选择本次提名票数（可选记录投票玩家）后可直接写入记录'
      case 'choose':
        return isEn
          ? `${label}${claimHint} · Choose — pick a target format`
          : `${label}${claimHint} · 选择 — 点选常用的能力选择格式`
      case 'choose-players':
        return isEn
          ? `Which player(s) did ${label}${claimHint} choose? — multi-select + optional note`
          : `${label}${claimHint}选择了哪些玩家？ — 可多选，支持附加简短说明`
      case 'choose-role':
        return isEn
          ? `Which role did ${label}${claimHint} choose? — Pick script role`
          : `${label}${claimHint}选择了哪个角色？ — 点选剧本角色`
      case 'choose-player-role-target':
        return isEn
          ? `${label}${claimHint} · Step 1: Pick target player`
          : `${label}${claimHint} · 第 1 步：点选目标玩家`
      case 'choose-player-role-role':
        return isEn
          ? `${label}${claimHint} · Step 2: Pick role`
          : `${label}${claimHint} · 第 2 步：点选角色`
      case 'choose-custom':
        return isEn
          ? `${label}${claimHint} · Enter custom choice details to log`
          : `${label}${claimHint} · 填写选择内容后可直接写入记录`
      case 'learn':
        return isEn
          ? `${label}${claimHint} · Learn — pick info format`
          : `${label}${claimHint} · 得知 — 点选常用的信息得知格式`
      case 'learn-number':
        return isEn
          ? `What number did ${label}${claimHint} learn? — optional unit/note`
          : `${label}${claimHint}得知了什么数字？ — 可选附加单位说明`
      case 'learn-yes-no':
        return isEn
          ? `Did ${label}${claimHint} learn "Yes" or "No"?`
          : `${label}${claimHint}得知了「是」还是「否」？`
      case 'learn-player-is-role-target':
        return isEn
          ? `${label}${claimHint} · Step 1: Pick the player shown`
          : `${label}${claimHint} · 第 1 步：点选得知的玩家`
      case 'learn-player-is-role-role':
        return isEn
          ? `${label}${claimHint} · Step 2: Pick that player’s role`
          : `${label}${claimHint} · 第 2 步：点选该玩家对应的角色`
      case 'learn-two-players-targets':
        return isEn
          ? `${label}${claimHint} · Step 1: Pick 2 players (${pending.learnPlayerIds.length}/2)`
          : `${label}${claimHint} · 第 1 步：点选两名玩家（已选 ${pending.learnPlayerIds.length}/2）`
      case 'learn-two-players-role':
        return isEn
          ? `${label}${claimHint} · Step 2: Pick the learned role`
          : `${label}${claimHint} · 第 2 步：点选得知的角色`
      case 'learn-players':
        return isEn
          ? `Which player(s) did ${label}${claimHint} learn? — multi-select`
          : `${label}${claimHint}得知了哪些玩家？ — 可多选`
      case 'learn-roles':
        return isEn
          ? `Which role(s) did ${label}${claimHint} learn? — multi-select`
          : `${label}${claimHint}得知了哪些角色？ — 可多选`
      case 'learn-alignment':
        return isEn
          ? `${label}${claimHint} learned an alignment — optional player + alignment`
          : `${label}${claimHint}得知了阵营 — 可先选对应玩家或直接点阵营`
      case 'learn-custom':
        return isEn
          ? `${label}${claimHint} · Enter learned info to log`
          : `${label}${claimHint} · 填写得知内容后可直接写入记录`
      case 'status-anomaly':
        return isEn
          ? `${label}${claimHint} · Status Anomaly (Poisoned / Drunk / Mad) — pick one`
          : `${label}${claimHint} · 状态异常（中毒/醉酒/疯狂等） — 点一项继续`
      case 'status-anomaly-custom':
        return isEn
          ? `${label}${claimHint} · Enter custom status tag to log`
          : `${label}${claimHint} · 填写自定义状态后可直接写入记录`
      case 'death-revive':
        return isEn
          ? `${label}${claimHint} · Death / Immunity / Revival — pick one`
          : `${label}${claimHint} · 死亡/不会死亡/复活 — 点一项继续`
      case 'death-revive-option':
        if (pendingDeathReviveCategory) {
          return isEn
            ? `${label}${claimHint} · ${pendingDeathReviveCategory.label} — pick one`
            : `${label}${claimHint} · ${pendingDeathReviveCategory.label} — 点一项继续`
        }
        break
      case 'death-revive-target':
        if (pendingDeathReviveOption) {
          return `${label}${pendingDeathReviveOption.targetPrompt ?? (isEn ? ' — Pick player' : ' — 点选相关玩家')}`
        }
        break
      case 'role-change':
        return isEn
          ? `${label}${claimHint} · Role / Alignment Change — pick one`
          : `${label}${claimHint} · 角色/阵营变化 — 点一项继续`
      case 'role-change-role':
        return isEn
          ? `${label}${claimHint} · Pick script role`
          : `${label}${claimHint} · 选择剧本角色`
      case 'role-change-alignment':
        if (pendingRoleChangeRole) {
          return pendingRoleChangeOverrideRole
            ? isEn
              ? `${label}${claimHint} · Selected "${locOverrideRole} (thinks ${locChangeRole})" — Pick alignment`
              : `${label}${claimHint} · 已选「${locOverrideRole}（以为自己是${locChangeRole}）」— 选择阵营`
            : isEn
              ? `${label}${claimHint} · Selected "${locChangeRole}" — Pick alignment`
              : `${label}${claimHint} · 已选「${locChangeRole}」— 选择阵营`
        }
        return isEn
          ? `${label}${claimHint} · Pick alignment`
          : `${label}${claimHint} · 选择阵营`
      case 'role-change-alignment-custom':
        return isEn
          ? `${label}${claimHint} · Enter custom alignment to log`
          : `${label}${claimHint} · 填写自定义阵营后可直接写入记录`
      case 'claim-role-picker':
        return isEn
          ? `${label} · Claim which role? — Pick role or custom`
          : `${label} · 声称自己是哪个角色？ — 点选剧本角色或自定义`
      case 'claim-role-custom':
        return isEn
          ? `${label} · Enter custom claim text to log`
          : `${label} · 填写自定义声称内容后可直接写入记录`
      case 'gain-ability-picker':
        if (pending.pendingAbilityMode === 'lose') {
          return isEn
            ? `${label}${claimHint} · Lose Ability — pick held ability, lose own ability, or custom`
            : `${label}${claimHint} · 失去能力 — 点选已有能力、失去自身能力或自定义`
        }
        return isEn
          ? `${label}${claimHint} · Gain Ability — pick role ability or custom`
          : `${label}${claimHint} · 获得能力 — 点选角色能力或自定义`
      case 'gain-ability-custom':
        if (pending.pendingAbilityMode === 'lose') {
          return isEn
            ? `${label}${claimHint} · Enter lost ability name to log`
            : `${label}${claimHint} · 填写失去的能力名称后可直接写入记录`
        }
        return isEn
          ? `${label}${claimHint} · Enter gained ability name to log`
          : `${label}${claimHint} · 填写获得的能力名称后可直接写入记录`
      case 'mad':
        return isEn
          ? `${label}${claimHint} · Status Anomaly › Madness — pick one`
          : `${label}${claimHint} · 状态异常 › 疯狂 — 点一项继续`
      case 'mad-role':
        return isEn
          ? `${label}${claimHint} · Mad about being which role? — Pick role`
          : `${label}${claimHint} · 疯狂自己是哪个角色？ — 点选剧本角色`
      case 'mad-target':
        return isEn
          ? `${label}${claimHint} · Mad that which player is Evil? — Pick player`
          : `${label}${claimHint} · 疯狂哪名玩家是邪恶的？ — 点选玩家`
      case 'mad-custom':
        return isEn
          ? `${label}${claimHint} · Enter madness details to log`
          : `${label}${claimHint} · 填写疯狂内容后可直接写入记录`
      case 'custom-quick-action':
        return isEn
          ? `${label}${claimHint} · ${pending.pendingCustomQuickAction?.label ?? 'Custom Action'} — complete fields`
          : `${label}${claimHint} · ${pending.pendingCustomQuickAction?.label ?? '自定义快捷操作'} — 请填写模板内容`
      case 'player':
        return isEn
          ? `${label} · Choose action — pick one`
          : `${label} · 选择记录动作 — 点一项继续`
    }
  }
  if (
    recordPicker === 'custom-quick-action' &&
    pending.pendingCustomQuickAction?.isScriptGlobal
  ) {
    return isEn
      ? `Script Global · ${pending.pendingCustomQuickAction.label} — complete fields`
      : `剧本全局 · ${pending.pendingCustomQuickAction.label} — 请填写模板内容`
  }
  if (
    recordPicker === 'custom-quick-action' &&
    pending.pendingCustomQuickAction?.groupActorId
  ) {
    const groupLabel = getGroupEntity(
      pending.pendingCustomQuickAction.groupActorId,
      locale,
    ).label
    return isEn
      ? `${groupLabel} · ${pending.pendingCustomQuickAction.label} — complete fields`
      : `${groupLabel} · ${pending.pendingCustomQuickAction.label} — 请填写模板内容`
  }
  if (recordPicker === 'nominate-votes') {
    return isEn
      ? 'Select vote count (and optional voters) to commit'
      : '选择本次提名票数（可选记录投票玩家）后可直接写入记录'
  }
  if (isEn) {
    return state.text.trim()
      ? 'Choose a multi-player, group, Storyteller, or global entry to append'
      : 'Choose multi-player, Storyteller/group, or global record (or tap a seat on the left circle)'
  }
  return state.text.trim()
    ? '选择要追加的多选/群体记录或全局功能'
    : '选择多选玩家、说书人/群体或全局功能（单人记录可直接点选左侧圆桌座位）'
}
