import type { PhaseKind, ScriptSnapshot, StatusPatch } from '@/domain'
import type { ParsedGrimoireOpeningSeat, GrimoireStateImportErrorCode } from '@/adapters/script'
import type { AbilityTruthHint } from '@/lib/abilityTruthHelper'

export interface BridgeReminderToken {
  role: string
  name: string
}

export interface GrimoireBridgeEventBase {
  seq: number
  sessionNonce: string
  occurredAt: string
}

export interface GrimoireBridgeSnapshotEvent extends GrimoireBridgeEventBase {
  kind: 'snapshot'
  grimoireJson: string
  isNight: boolean
  roomLabel?: string
}

export interface GrimoireBridgePhaseToggleEvent extends GrimoireBridgeEventBase {
  kind: 'phase_toggle'
  isNight: boolean
}

export interface GrimoireBridgeVoteRecordedEvent extends GrimoireBridgeEventBase {
  kind: 'vote_recorded'
  timestamp?: string
  nominator: string
  nominee: string
  type: '处决' | '流放'
  mode: '睁眼' | '闭眼'
  votes: number
  majority: number
  votedPlayers: string[]
}

export interface GrimoireBridgeExecutionMarkedEvent extends GrimoireBridgeEventBase {
  kind: 'execution_marked'
  seatIndex: number
  playerName?: string
}

export interface GrimoireBridgeSeatStateDiffEvent extends GrimoireBridgeEventBase {
  kind: 'seat_state_diff'
  seatIndex: number
  playerName: string
  roleId?: string
  prevRoleId?: string
  isDead?: boolean
  prevIsDead?: boolean
  addedReminders?: BridgeReminderToken[]
  removedReminders?: BridgeReminderToken[]
}

export interface GrimoireBridgeStChatMessageEvent extends GrimoireBridgeEventBase {
  kind: 'st_chat_message'
  playerId: string
  seatIndex?: number
  playerName: string
  direction: 'player_to_st' | 'st_to_player'
  senderName: string
  text: string
  origin?: 'native' | 'guided_console'
  requestId?: string
}

export interface BridgeRosterSeat {
  seatIndex: number
  grimoirePlayerId: string
  playerName: string
  roleId: string
  isDead: boolean
  isSeated: boolean
}

export type BridgeRosterChangeReason =
  | 'seat_swap'
  | 'seat_move'
  | 'seat_added'
  | 'seat_removed'
  | 'seat_cleared'
  | 'occupancy_or_name'
  | 'bluffs_changed'
  | 'bulk_set'

export interface GrimoireBridgeRosterSyncEvent extends GrimoireBridgeEventBase {
  kind: 'roster_sync'
  reason: BridgeRosterChangeReason
  seats: BridgeRosterSeat[]
  swapIndices?: [number, number]
  moveFrom?: number
  moveTo?: number
  relocatedPlayer?: {
    grimoirePlayerId: string
    playerName: string
    fromSeatIndex: number
    toSeatIndex: number
  }
  bluffs?: string[]
}

export type GrimoireBridgeEvent =
  | GrimoireBridgeSnapshotEvent
  | GrimoireBridgePhaseToggleEvent
  | GrimoireBridgeVoteRecordedEvent
  | GrimoireBridgeExecutionMarkedEvent
  | GrimoireBridgeSeatStateDiffEvent
  | GrimoireBridgeStChatMessageEvent
  | GrimoireBridgeRosterSyncEvent

export type LiveBridgeSyncMode = 'setup_calibration' | 'live_recording'

export type BridgeSyncReviewActionId =
  | 'commit_log'
  | 'patch_base_setup'
  | 'set_cognitive_override'
  | 'migrate_role_to_new_seat'
  | 'remove_seat'
  | 'create_new_match'
  | 'reconcile_current'
  | 'dismiss'

export type BridgeSyncReviewKind =
  | 'role_change'
  | 'life_change'
  | 'reminder_change'
  | 'cognitive_override'
  | 'execution_mark'
  | 'seat_relocated'
  | 'seat_removed'
  | 'snapshot_conflict'

export interface BridgeSeatOccupancyEntry {
  grimoirePlayerId: string
  isSeated: boolean
}

export interface BridgeSyncReviewAction {
  id: BridgeSyncReviewActionId
  label: string
  tone?: 'primary' | 'secondary' | 'ghost'
}

export interface BridgeSyncReviewItem {
  id: string
  kind: BridgeSyncReviewKind
  phaseId: string
  title: string
  detail: string
  dedupeKey: string
  actions: BridgeSyncReviewAction[]
  eventInput?: LiveBridgeEventInput
  playerId?: string
  seatIndex?: number
  roleId?: string
  prevRoleId?: string
  cognitiveOverrideRoleId?: string
  fromPlayerId?: string
  toPlayerId?: string
  fromSeatIndex?: number
  toSeatIndex?: number
  snapshotEvent?: GrimoireBridgeSnapshotEvent
  createdAt: string
  updatedAt: string
}

export interface HudSyncReviewItem {
  id: string
  kind: BridgeSyncReviewKind
  title: string
  detail: string
  actions: Array<{
    id: BridgeSyncReviewActionId
    label: string
    tone?: 'primary' | 'secondary' | 'ghost'
  }>
}

export interface HudPassiveChatCard {
  id: string
  playerName: string
  seatNumber?: number
  roleName?: string
  suggestedText: string
}

export interface HudMissingInfoItem {
  id: string
  playerId: string
  seatIndex: number
  playerName: string
  roleName: string
  truthSummary?: string
  suggestedText: string
}

export interface HudLogEntry {
  id: string
  phaseId: string
  typeId: string
  text: string
}

export interface HudLogPhaseGroup {
  phaseId: string
  label: string
  kind: 'setup' | 'night' | 'day' | 'end'
  entries: HudLogEntry[]
}

export type HudMatchOutcomeValue = 'auto' | 'good' | 'evil' | 'draw' | 'unset'

export type HudSeatStatusFlag = 'poisoned' | 'drunk' | 'mad' | 'dead'

export interface HudNight1SetupAction {
  kind: 'bluffs' | 'minion_info' | 'demon_info'
  label: string
  recipients: Array<{
    playerId: string
    seatIndex: number
    playerName: string
    isSeated: boolean
  }>
  chatText: string
  logPreviewText: string
  alreadyLogged: boolean
  warning?: string
}

export type LiveBridgeConnectionMode =
  | 'idle'
  | 'creating'
  | 'waiting_pair'
  | 'connected'
  | 'paused'
  | 'disconnected'
  | 'error'

export interface LiveBridgeSettings {
  /** Default false: simple Q&A stays in pending cards unless user opts in. */
  autoCommitSimpleQa: boolean
  /** Anti-slip debounce window in ms for seat state diffs (default 6000). */
  debounceMs: number
}

export interface LiveBridgeEventInput {
  typeId: string
  text: string
  actorPlayerIds?: string[]
  targetPlayerIds?: string[]
  payload: Record<string, unknown>
  statusApply?: StatusPatch[]
  sourceSeqs?: number[]
  occurredAt?: string
}

export interface BridgeChatTurn {
  seq: number
  direction: 'player_to_st' | 'st_to_player'
  senderName: string
  text: string
  occurredAt: string
}

export type BridgeChatterReason =
  | 'wraith_mirror'
  | 'empty'
  | 'role_not_active_in_phase'
  | 'dead_no_ability'
  | 'question_or_rule_veto'
  | 'already_settled'

export interface BridgeChatClassification {
  disposition: 'accept' | 'discard' | 'filter'
  layer?: 1 | 2 | 3 | 4
  reason?: BridgeChatterReason
  matchedPlayerId?: string
  perceivedRoleId?: string
  trueRoleId?: string
}

export interface BridgePendingCard {
  id: string
  phaseId: string
  playerId: string
  matchedPlayerId?: string
  seatIndex?: number
  playerName: string
  roleId?: string
  roleName?: string
  cognitiveOverrideRoleId?: string
  turns: BridgeChatTurn[]
  /** Deterministic prefilled standard log text. */
  suggestedText: string
  /** Structured event input ready for timeline commit. */
  eventInput: LiveBridgeEventInput
  /** True when the Q&A matches deterministic simple patterns (0-5, yes/no, seat, role). */
  isSimpleQa: boolean
  /** True only when caller explicitly enables autoCommitSimpleQa AND isSimpleQa is true. */
  autoCommitEligible: boolean
  /** True for complex freeform text (e.g. Savant/Fisherman/Amnesiac or long prose). */
  needsByokPolish: boolean
  /** Optional Grimoire ground-truth hint & interference warnings. */
  truthHint?: AbilityTruthHint | null
  sourceSeqs: number[]
  createdAt: string
  updatedAt: string
}

export interface BridgeFilteredChatterItem {
  id: string
  seq: number
  phaseId: string
  playerId: string
  matchedPlayerId?: string
  seatIndex?: number
  playerName: string
  roleId?: string
  roleName?: string
  direction: 'player_to_st' | 'st_to_player'
  senderName: string
  /** Salvageable raw text so the user can inspect or promote to a normal log. */
  text: string
  reason: Exclude<BridgeChatterReason, 'wraith_mirror' | 'empty'>
  layer: 2 | 3 | 4
  occurredAt: string
}

export interface BridgeMissingInfoCard {
  id: string
  phaseId: string
  playerId: string
  seatIndex: number
  playerName: string
  roleId: string
  roleName: string
  cognitiveOverrideRoleId?: string
  nightRank?: number
  truthHint: AbilityTruthHint | null
  suggestedText: string
}

export interface BridgePhaseToggleResult {
  changed: boolean
  kind: Exclude<PhaseKind, 'setup' | 'end'>
  index: number
  shortLabel: string
  label: string
  existingPhaseId?: string
}

export type BridgeSnapshotTranslation =
  | {
      ok: true
      scriptSnapshot: ScriptSnapshot
      scriptChanged: boolean
      scriptSourceLabel: string
      seats: ParsedGrimoireOpeningSeat[]
      demonBluffRoleIds: string[]
      cognitiveOverrideCount: number
      ignoredMidGameFlagsCount: number
      warnings: string[]
      autoAssembledScript?: boolean
      unresolvedRoleCount?: number
      isNight: boolean
      roomLabel?: string
      initialPhaseKind: 'night' | 'day'
      initialPhaseIndex: number
      initialPhaseShortLabel: 'N1' | 'D1'
      seq: number
      occurredAt: string
    }
  | {
      ok: false
      errorCode: GrimoireStateImportErrorCode
      message: string
    }
