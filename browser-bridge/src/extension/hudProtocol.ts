export type GuidedActionArchetype =
  | 'bidirectional_qa'
  | 'one_way_info'
  | 'player_choose'
  | 'custom_template'
  | 'free_text'

export type LiveBridgeSyncMode = 'setup_calibration' | 'live_recording'

export type HudSeatStatusFlag = 'poisoned' | 'drunk' | 'mad' | 'dead'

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

export interface GuidedHudQueueEntry {
  playerId: string
  seatIndex: number
  playerName: string
  roleId: string
  roleName: string
  trueRoleName?: string
  nightRank?: number
  settled: boolean
  isDead: boolean
  isImpaired: boolean
  archetype: GuidedActionArchetype
  waitingForReply: boolean
  isSeated?: boolean
  statuses?: HudSeatStatusFlag[]
}

export interface GuidedHudActiveDraft {
  playerId: string
  seatIndex: number
  playerName: string
  roleName: string
  trueRoleName?: string
  archetype: GuidedActionArchetype
  actionId: string
  actionLabel: string
  actions: Array<{ id: string; label: string }>
  promptText: string
  promptSent: boolean
  promptRecipientLabel?: string
  promptRecipientSeated?: boolean
  waitingForReply: boolean
  expectPlayerCount: number
  allowMultiTargets?: boolean
  needsRole: boolean
  allowMultiRoles?: boolean
  needsYesNo: boolean
  needsNumber: boolean
  needsAlignment: boolean
  needsText?: boolean
  choiceOptions?: string[]
  selectedTargetIds: string[]
  selectedRoleId: string
  selectedRoleIds?: string[]
  yesNo: 'yes' | 'no' | ''
  numberValue: string
  numberSuffix: string
  alignment: 'good' | 'evil' | ''
  choiceValue: string
  freeText: string
  declined: boolean
  alsoSendReply: boolean
  playerReplyText: string
  replyRecipientLabel?: string
  replyRecipientSeated?: boolean
  logPreviewText: string
  canCommit: boolean
  truthSummary?: string
  truthInterference?: string[]
  truthPrefillLabel?: string
  transcript: Array<{
    seq: number
    direction: 'player_to_st' | 'st_to_player'
    senderName: string
    text: string
    parsedNote?: string
  }>
  lastFeedback?: string
  lastError?: string
  isSeated?: boolean
}

export interface GuidedHudSyncState {
  version: 1
  matchId: string
  matchTitle: string
  phaseId: string
  phaseLabel: string
  phaseKind: 'setup' | 'night' | 'day' | 'end'
  connected: boolean
  directConnected: boolean
  syncMode: LiveBridgeSyncMode
  queue: GuidedHudQueueEntry[]
  seats: Array<{
    id: string
    seatIndex: number
    name: string
    roleName?: string
    isDead: boolean
    isSeated?: boolean
    statuses?: HudSeatStatusFlag[]
  }>
  roles: Array<{ id: string; name: string; faction: string }>
  active: GuidedHudActiveDraft | null
  passivePendingCount: number
  syncReviewItems?: HudSyncReviewItem[]
  passiveChatCards?: HudPassiveChatCard[]
  missingNightInfoItems?: HudMissingInfoItem[]
  night1Setup?: HudNight1SetupAction[]
  bluffRoleNames?: string[]
  allPhases?: Array<{ id: string; label: string; kind: 'setup' | 'night' | 'day' | 'end' }>
  unsavedScriptName?: string
  latestEventId?: string
  phaseCount?: number
  scriptName?: string
  logPhases?: HudLogPhaseGroup[]
  totalLogCount?: number
  outcomeValue?: HudMatchOutcomeValue
  outcomeLabel?: string
  updatedAt: string
}

export type GuidedHudCommand =
  | { kind: 'select_actor'; playerId: string }
  | { kind: 'select_any_seat'; playerId: string }
  | { kind: 'select_action'; actionId: string }
  | { kind: 'set_prompt_text'; text: string }
  | { kind: 'send_prompt' }
  | { kind: 'toggle_target'; playerId: string }
  | { kind: 'set_role'; roleId: string }
  | { kind: 'toggle_role'; roleId: string }
  | { kind: 'set_yes_no'; value: 'yes' | 'no' }
  | { kind: 'set_number'; value: string; suffix?: string }
  | { kind: 'set_alignment'; value: 'good' | 'evil' }
  | { kind: 'set_choice'; value: string }
  | { kind: 'set_free_text'; text: string }
  | { kind: 'toggle_declined'; declined: boolean }
  | { kind: 'set_reply_text'; text: string }
  | { kind: 'toggle_also_send_reply'; enabled: boolean }
  | { kind: 'apply_truth_prefill' }
  | { kind: 'commit'; sendChat: boolean }
  | { kind: 'reset_actor' }
  | { kind: 'next_unsettled' }
  | { kind: 'set_sync_mode'; mode: LiveBridgeSyncMode }
  | { kind: 'resolve_sync_review'; itemId: string; action: BridgeSyncReviewActionId }
  | { kind: 'commit_passive_chat'; cardId: string }
  | { kind: 'dismiss_passive_chat'; cardId: string }
  | { kind: 'add_free_log'; text: string; phaseId?: string }
  | { kind: 'edit_log'; eventId: string; text: string }
  | { kind: 'delete_log'; eventId: string }
  | { kind: 'set_outcome'; value: 'good' | 'evil' | 'draw' | 'auto' }
  | { kind: 'commit_missing_info'; cardId: string }
  | { kind: 'save_script_to_library' }
  | { kind: 'set_match_title'; title: string }
  | { kind: 'advance_phase' }
  | {
      kind: 'send_night1_setup'
      setupKind: 'bluffs' | 'minion_info' | 'demon_info'
      sendChat: boolean
    }

export type HudLayoutMode = 'left_console' | 'right_logs'
export type FolioEditorTargetTab = 'log' | 'export' | 'replay'

export interface HudConnectionMeta {
  grimoireDetected?: boolean
  grimoireReady: boolean
  isSpectator: boolean
  directConnected: boolean
  folioTabCount?: number
  lastError?: string
  activeTabKind?: 'grimoire' | 'folio' | 'other'
  leftDockCollapsed?: boolean
  rightSidePanelWidth?: number
  grimoireTabZoom?: number
}
