import {
  AWARD_GRANT_EVENT_PAYLOAD_KEY,
  DEMON_BLUFFS_META_KEY,
  PLAYER_AWARDS_META_KEY,
  PLAYER_STATUS_OVERRIDES_META_KEY,
  addPlayer,
  addPlayers,
  advancePhase,
  analyzeScriptSwitch,
  appendEvent,
  assignCognitiveOverrideRole,
  assignRole,
  canMoveEvent,
  formatPhaseEnLabel,
  formatPhaseLabel,
  moveEvent,
  movePlayerSeat,
  parsePlayerNames,
  readMatchDemonBluffs,
  readMatchPlayerAwards,
  reduceMatch,
  reduceRichMatch,
  removeEvent,
  removePhase,
  removePlayer,
  reorderEvent,
  resolveMatchOutcome,
  setMatchDemonBluffs,
  setMatchOutcome,
  setMatchPlayerAwards,
  setScript,
  shufflePlayerSeats,
  swapPlayerSeats,
  syncMatchOutcome,
  toggleMatchPlayerAward,
  touchMatch,
  updateEvent,
  updateMatchPlayerAwardNote,
  updatePlayer,
  updatePlayerStatusOverrides,
  upsertMatchPlayerAward,
  type AwardGrantEventPayload,
  type AwardIconId,
  type AwardToneId,
  type CustomAwardDef,
  type CustomQuickActionStatusEffect,
  type CustomQuickActionStep,
  type CustomQuickActionTiming,
  type CustomRoleQuickAction,
  type FactionId,
  type GameEvent,
  type ManualPlayerStatusOverrides,
  type Match,
  type MatchOutcomeKind,
  type MatchPlayerAwardEntry,
  type MatchView,
  type MoveEventDirection,
  type Phase,
  type PhaseKind,
  type Player,
  type RichMatchView,
  type RoleDef,
  type SavedCustomScript,
  type ScriptCustomRoleActionsMap,
  type ScriptSnapshot,
  type ScriptSwitchAnalysis,
  type ScriptSwitchConflictSeat,
  type StatusPatch,
  type UpdateEventPatch,
} from '@/domain';
import {
  createEmptyMatch,
  type CreateEmptyMatchOptions,
  type MatchInitialPhaseMode,
} from '@/application/createEmptyMatch';
import {
  officialRoleLibrary,
  OfficialRoleLibrary,
  type OfficialEdition,
  type OfficialEditionCategory,
  type OfficialEditionId,
} from '@/adapters/script/officialRoleLibrary';
import {
  getCurrentLocale,
  setAppLocale,
  type AppLocale,
} from '@/i18n';
import {
  buildCustomEffectSnippet,
  inferAbilitySuggestionReport,
  inferAbilitySuggestions,
  inferPlayerAbilitySuggestionReport,
  type AbilityCondition,
  type AbilityImpairmentInfo,
  type AbilitySuggestion,
  type AbilitySuggestionAction,
  type AbilitySuggestionContext,
  type AbilitySuggestionReport,
  type ChoosePlayersFollowUp,
} from '@/lib/abilitySuggestions';
import {
  computeRoleTruthHint,
  detectInterferenceWarnings,
  type AbilityTruthHint,
  type TruthComputeContext,
  type TruthPrefillPayload,
} from '@/lib/abilityTruthHelper';
import {
  AWARD_ICON_IDS,
  AWARD_ICON_PATHS,
  DEFAULT_AWARD_ICON,
  isAwardIconId,
  normalizeAwardIcon,
} from '@/lib/awardIcons';
import {
  isCognitiveOverrideRole,
  readRoleAbilityText,
  resolveSeatRoles,
  type ResolvedSeatRoles,
} from '@/lib/cognitiveOverride';
import {
  AWARD_TONE_IDS,
  AWARD_TONE_PALETTE,
  groupMatchAwards,
  resolveMatchAwardDisplay,
  sanitizeCustomAwardDefs,
  type AwardToneStyle,
  type GroupedMatchAward,
  type GroupedMatchAwardRecipient,
  type ResolvedAwardDisplay,
} from '@/lib/customAwards';
import {
  PLAYER_MENTION_PREFIX,
  composeCustomTextLog,
  expandLogTextPlain,
  parseLogText,
  playerMentionToken,
  stripTextColorMarkup,
  type CustomTextComposeInput,
  type LogTextSegment,
  type ParseLogTextContext,
  type PlayerAlignment,
  type PlayerWithAlignment,
} from '@/lib/customTextCompose';
import {
  computeMatchStats,
  clearMatchStatsCache,
  type MatchStatsFilter,
  type MatchStatsSummary,
  type PlayerStatRow,
  type RoleStatRow,
  type ScriptStatRow,
  type StatsOutcomeInfo,
  type StatsOutcomeKind,
  type StatsTimeRange,
  type TrendPoint,
} from '@/lib/matchStats';
import {
  buildMatchSummary,
  computeHomeCareerSummary,
  type HomeCareerSummary,
  type MatchSummary,
  type MatchSummaryAwardEntry,
  type MatchSummaryRoleRef,
  type MatchSummarySeatRole,
} from '@/lib/matchSummary';
import {
  computeTableNightOrderRanks,
  getOrderedNightActors,
  resolveRoleNightOrder,
  type NightAbilitySource,
  type NightOrderKind,
  type OrderedNightActor,
  type RoleNightOrder,
  type SeatNightOrderRank,
  type SeatNightOrderSlot,
  type TableNightOrderOptions,
  type TableNightOrderResult,
} from '@/lib/nightOrder';
import {
  CUSTOM_STATUS_PREFIX,
  DEAD_STATUS_KEY,
  NO_ABILITY_STATUS_KEY,
  NO_ABILITY_STATUS_LABEL,
  addPlayerCustomStatusOverride,
  customStatusKey,
  deriveLivePlayerStatuses,
  formatPlayerStatusLabels,
  isOnceUsedStatusKey,
  onceUsedStatusKey,
  parseCustomStatusKey,
  readManualPlayerStatusOverrides,
  readOnceAbilityOverride,
  removePlayerStatusOverride,
  resetPlayerStatusOverrides,
  toggleOnceAbilityOverride,
  togglePlayerStatusOverride,
  type BuiltinConditionId,
  type PlayerLiveStatus,
  type PlayerStatusSyncResult,
} from '@/lib/playerStatusSync';
import {
  derivePlayerTimeline,
  extractPlayerStateChanges,
  gainedAbilityKey,
  resolveGainedAbilityTags,
  type ClaimedRole,
  type EffectivePlayer,
  type GainedAbilityDisplayTag,
  type PlayerStateChange,
  type PlayerTimeline,
} from '@/lib/playerTimeline';
import {
  ANY_PLAYER_GROUP_QUICK_ACTION_KEY,
  CUSTOM_QUICK_ACTION_GROUP_PAYLOAD_KEY,
  CUSTOM_QUICK_ACTION_PAYLOAD_KEY,
  GROUP_QUICK_ACTION_KEY_PREFIX,
  META_QUICK_ACTIONS_KEY,
  SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID,
  STORYTELLER_QUICK_ACTION_KEY,
  buildCustomQuickActionStatusPatches,
  extractCustomQuickActionTargetIds,
  extractMetaQuickActions,
  getCustomQuickActionPresets,
  groupQuickActionKey,
  isCustomQuickActionComplete,
  isCustomQuickActionStatic,
  isGroupQuickActionKey,
  parseCustomQuickActionTemplate,
  parseGroupQuickActionKey,
  renderCustomQuickActionPipeline,
  renderCustomQuickActionTemplate,
  sanitizeCustomQuickAction,
  sanitizeScriptCustomRoleActionsMap,
  setRoleQuickActionsInMap,
  type CustomQuickActionPreset,
  type CustomTemplateInteractiveKind,
  type CustomTemplateSlot,
  type CustomTemplateTokenKind,
  type ParsedCustomQuickActionTemplate,
} from '@/lib/customRoleQuickActions';
import {
  FIELD_STATS_REPORT_OPTIONS,
  FIELD_STATS_REPORT_OPTIONS_EN,
  allPlayerRefs,
  buildAliveCountReport,
  buildAlivePlayersListReport,
  buildFieldStatsReport,
  buildLastNightDeathReviveReport,
  buildTodayVotesReport,
  composeFieldStatsReportOption,
  countPhaseDeaths,
  demonRefs,
  deriveAlivePlayerIds,
  evilCampRefs,
  extractPhaseVotedPlayerIds,
  getFieldStatsReportOptions,
  goodCampRefs,
  minionRefs,
  outsiderRefs,
  townsfolkRefs,
  type FieldStatsReportOption,
  type FieldStatsReportOptionId,
  type LifeStateChange,
  type PhaseVoteRecord,
} from '@/ui/lib/fieldStatsReport';
import {
  REPLAY_SPEED_OPTIONS,
  buildReplayTimeline,
  buildReplayVideoSchedule,
  computeReplayStepDurationMs,
  findSegmentStartMsForStep,
  jumpToPhaseStep,
  maskPlayersForBlindReplay,
  measureReplayReadableTextLength,
  resolveFrameAtTimeMs,
  stepReplayIndex,
  type ReplayFrame,
  type ReplayFrameDiff,
  type ReplayPerspective,
  type ReplayPhaseAnchor,
  type ReplaySpeed,
  type ReplayTimeline,
  type ReplayVideoExportConfig,
  type ReplayVideoSchedule,
  type ReplayVideoSegment,
  type ResolvedVideoFrameCursor,
} from '@/lib/replayPlayback';
import {
  localizeRoleDef,
  localizeRoleName,
  localizeScriptName,
  localizeScriptRoles,
} from '@/lib/roleLocalization';
import {
  SAMPLE_MATCH_META_KEY,
  buildSampleMatch,
  findExistingSampleMatch,
  isSampleMatch,
} from '@/lib/sampleMatch';
import {
  ASTROLABE_ARC_HEX,
  buildAstrolabeArcGeometries,
  buildSeatingNarrativeArcs,
  classifyAstrolabeArcTone,
  extractEventAstrolabeFocus,
  formatPhaseDraftingCode,
  type AstrolabeArcGeometry,
  type AstrolabeArcRelation,
  type AstrolabeArcTone,
  type AstrolabeEventFocus,
  type SeatingNarrativeArcs,
} from '@/ui/lib/astrolabeArcs';
import {
  ANNOUNCE_WINNER_OPTIONS,
  GLOBAL_RECORD_ACTIONS,
  GROUP_ENTITY_OPTIONS,
  GROUP_SUB_ACTIONS,
  STORYTELLER_ACTION_CATEGORIES,
  composeAnnounceWinnerSnippet,
  composeGrantAwardLogText,
  composeGroupSubActionSnippet,
  formatGroupActorLabel,
  getAnnounceWinnerOptions,
  getGlobalRecordActions,
  getGroupEntity,
  getGroupEntityOptions,
  getGroupSubActions,
  getStorytellerActionCategories,
  type AnnounceWinnerOption,
  type AnnounceWinnerOptionId,
  type GlobalRecordActionDef,
  type GlobalRecordActionId,
  type GroupEntityDef,
  type GroupEntityId,
  type GroupEntityTone,
  type GroupSubAction,
  type GroupSubActionIconId,
  type GroupSubActionKind,
  type GroupSubActionStatusEffect,
  type StorytellerActionCategoryId,
} from '@/ui/lib/groupRecordActions';
import {
  TownsquareScriptAdapter,
  parseTownsquareScript,
  parseTownsquareScriptText,
  resolveScriptAuthor,
  resolveScriptLogoUrl,
  type ParseTownsquareOptions,
  type TownsquareParseError,
  type TownsquareParseOutcome,
  type TownsquareParseResult,
} from '@/adapters/script/townsquareJson';
import {
  buildContinuationSlicePrompt,
  buildReplayImportPrompt,
  type ContinuationContext,
  type ReplayImportPromptOptions,
} from '@/lib/replayImportPrompt';
import {
  buildMatchFromImportDraft,
  extractJsonPayloadFromAiText,
  mergeContinuationReplayDraft,
  parseImportedReplaysForScript,
  parseRawReplayForScript,
  recomputeDraftIssues,
  repairTruncatedJson,
  type ExtractJsonResult,
  type ImportDraftIssue,
  type ImportedEventDraft,
  type ImportedPhaseDraft,
  type ImportedReplayDraft,
  type ImportedSeatDraft,
  type ParseReplaysResult,
  type RawImportedReplay,
} from '@/lib/replayImportParser';
import {
  computeScriptMismatchSummary,
  findCatalogRoleByName,
  resolveScriptForRawReplay,
  type ResolvedImportScript,
  type ResolvedImportScriptSource,
  type ScriptMismatchSummary,
} from '@/lib/replayImportScriptResolver';
import {
  REPLAY_BUBBLE_LONG_TEXT_THRESHOLD,
  resolveBubbleAnchorPlayerId,
  resolveReplayBubbleLayout,
  type ReplayBubbleLayout,
  type ReplayBubbleLayoutOptions,
  type ReplayBubbleMode,
  type ReplayBubblePointerSide,
} from '@/ui/lib/replayBubbleLayout';
import {
  DEFAULT_VISION_IMPORT_CONFIG,
  VISION_PROVIDER_PRESETS,
  isLikelyOverseasVisionEndpoint,
  resolveChatCompletionsUrl,
  type VisionImportConfig,
  type VisionProviderPreset,
  type VisionProviderPresetId,
} from '@/ui/lib/visionImportConfig';

export {
  AWARD_GRANT_EVENT_PAYLOAD_KEY,
  DEMON_BLUFFS_META_KEY,
  PLAYER_AWARDS_META_KEY,
  PLAYER_STATUS_OVERRIDES_META_KEY,
  PLAYER_MENTION_PREFIX,
  SAMPLE_MATCH_META_KEY,
  DEAD_STATUS_KEY,
  CUSTOM_STATUS_PREFIX,
  NO_ABILITY_STATUS_LABEL,
  NO_ABILITY_STATUS_KEY,
  META_QUICK_ACTIONS_KEY,
  SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID,
  GROUP_QUICK_ACTION_KEY_PREFIX,
  STORYTELLER_QUICK_ACTION_KEY,
  ANY_PLAYER_GROUP_QUICK_ACTION_KEY,
  CUSTOM_QUICK_ACTION_PAYLOAD_KEY,
  CUSTOM_QUICK_ACTION_GROUP_PAYLOAD_KEY,
  FIELD_STATS_REPORT_OPTIONS,
  FIELD_STATS_REPORT_OPTIONS_EN,
  ASTROLABE_ARC_HEX,
  AWARD_ICON_IDS,
  AWARD_ICON_PATHS,
  DEFAULT_AWARD_ICON,
  AWARD_TONE_IDS,
  AWARD_TONE_PALETTE,
  REPLAY_SPEED_OPTIONS,
  REPLAY_BUBBLE_LONG_TEXT_THRESHOLD,
  ANNOUNCE_WINNER_OPTIONS,
  GLOBAL_RECORD_ACTIONS,
  GROUP_ENTITY_OPTIONS,
  GROUP_SUB_ACTIONS,
  STORYTELLER_ACTION_CATEGORIES,
  OfficialRoleLibrary,
  officialRoleLibrary,
  getCurrentLocale,
  setAppLocale,
  createEmptyMatch,
  reduceMatch,
  reduceRichMatch,
  appendEvent,
  removeEvent,
  updateEvent,
  moveEvent,
  reorderEvent,
  canMoveEvent,
  touchMatch,
  addPlayer,
  addPlayers,
  parsePlayerNames,
  updatePlayer,
  updatePlayerStatusOverrides,
  removePlayer,
  swapPlayerSeats,
  movePlayerSeat,
  shufflePlayerSeats,
  advancePhase,
  removePhase,
  formatPhaseLabel,
  formatPhaseEnLabel,
  assignRole,
  assignCognitiveOverrideRole,
  analyzeScriptSwitch,
  setScript,
  readMatchDemonBluffs,
  setMatchDemonBluffs,
  readMatchPlayerAwards,
  setMatchPlayerAwards,
  upsertMatchPlayerAward,
  updateMatchPlayerAwardNote,
  toggleMatchPlayerAward,
  setMatchOutcome,
  syncMatchOutcome,
  resolveMatchOutcome,
  buildCustomEffectSnippet,
  inferPlayerAbilitySuggestionReport,
  inferAbilitySuggestionReport,
  inferAbilitySuggestions,
  computeRoleTruthHint,
  detectInterferenceWarnings,
  computeTableNightOrderRanks,
  getOrderedNightActors,
  resolveRoleNightOrder,
  computeMatchStats,
  clearMatchStatsCache,
  buildMatchSummary,
  computeHomeCareerSummary,
  localizeRoleName,
  localizeRoleDef,
  localizeScriptName,
  localizeScriptRoles,
  resolveSeatRoles,
  isCognitiveOverrideRole,
  readRoleAbilityText,
  derivePlayerTimeline,
  extractPlayerStateChanges,
  gainedAbilityKey,
  resolveGainedAbilityTags,
  deriveLivePlayerStatuses,
  formatPlayerStatusLabels,
  customStatusKey,
  parseCustomStatusKey,
  onceUsedStatusKey,
  isOnceUsedStatusKey,
  readManualPlayerStatusOverrides,
  addPlayerCustomStatusOverride,
  removePlayerStatusOverride,
  resetPlayerStatusOverrides,
  readOnceAbilityOverride,
  toggleOnceAbilityOverride,
  togglePlayerStatusOverride,
  groupQuickActionKey,
  isGroupQuickActionKey,
  parseGroupQuickActionKey,
  parseCustomQuickActionTemplate,
  isCustomQuickActionComplete,
  isCustomQuickActionStatic,
  renderCustomQuickActionTemplate,
  renderCustomQuickActionPipeline,
  extractMetaQuickActions,
  setRoleQuickActionsInMap,
  sanitizeCustomQuickAction,
  sanitizeScriptCustomRoleActionsMap,
  buildCustomQuickActionStatusPatches,
  extractCustomQuickActionTargetIds,
  getCustomQuickActionPresets,
  getFieldStatsReportOptions,
  buildFieldStatsReport,
  buildLastNightDeathReviveReport,
  buildAliveCountReport,
  buildAlivePlayersListReport,
  buildTodayVotesReport,
  composeFieldStatsReportOption,
  extractPhaseVotedPlayerIds,
  deriveAlivePlayerIds,
  countPhaseDeaths,
  allPlayerRefs,
  townsfolkRefs,
  outsiderRefs,
  minionRefs,
  demonRefs,
  goodCampRefs,
  evilCampRefs,
  buildSampleMatch,
  findExistingSampleMatch,
  isSampleMatch,
  buildReplayTimeline,
  computeReplayStepDurationMs,
  computeReplayStepDurationMs as getReplayStepDurationMs,
  buildReplayVideoSchedule,
  findSegmentStartMsForStep,
  jumpToPhaseStep,
  maskPlayersForBlindReplay,
  measureReplayReadableTextLength,
  resolveFrameAtTimeMs,
  stepReplayIndex,
  resolveReplayBubbleLayout,
  resolveBubbleAnchorPlayerId,
  buildSeatingNarrativeArcs,
  buildAstrolabeArcGeometries,
  classifyAstrolabeArcTone,
  extractEventAstrolabeFocus,
  formatPhaseDraftingCode,
  parseLogText,
  stripTextColorMarkup,
  expandLogTextPlain,
  composeCustomTextLog,
  playerMentionToken,
  composeGroupSubActionSnippet,
  composeGrantAwardLogText,
  composeAnnounceWinnerSnippet,
  formatGroupActorLabel,
  getGroupEntityOptions,
  getGroupEntity,
  getGroupSubActions,
  getStorytellerActionCategories,
  getGlobalRecordActions,
  getAnnounceWinnerOptions,
  isAwardIconId,
  normalizeAwardIcon,
  groupMatchAwards,
  resolveMatchAwardDisplay,
  sanitizeCustomAwardDefs,
  TownsquareScriptAdapter,
  parseTownsquareScript,
  parseTownsquareScriptText,
  resolveScriptAuthor,
  resolveScriptLogoUrl,
  buildReplayImportPrompt,
  buildContinuationSlicePrompt,
  repairTruncatedJson,
  extractJsonPayloadFromAiText,
  parseRawReplayForScript,
  parseImportedReplaysForScript,
  mergeContinuationReplayDraft,
  buildMatchFromImportDraft,
  recomputeDraftIssues,
  findCatalogRoleByName,
  resolveScriptForRawReplay,
  computeScriptMismatchSummary,
  VISION_PROVIDER_PRESETS,
  DEFAULT_VISION_IMPORT_CONFIG,
  resolveChatCompletionsUrl,
  isLikelyOverseasVisionEndpoint,
};

export type {
  AppLocale,
  AwardGrantEventPayload,
  AwardIconId,
  AwardToneId,
  AwardToneStyle,
  CustomAwardDef,
  CustomQuickActionTiming,
  CustomQuickActionStatusEffect,
  CustomQuickActionStep,
  CustomRoleQuickAction,
  CustomQuickActionPreset,
  CustomTemplateTokenKind,
  CustomTemplateInteractiveKind,
  CustomTemplateSlot,
  ParsedCustomQuickActionTemplate,
  ScriptCustomRoleActionsMap,
  ManualPlayerStatusOverrides,
  FieldStatsReportOption,
  FieldStatsReportOptionId,
  LifeStateChange,
  PhaseVoteRecord,
  ClaimedRole,
  GainedAbilityDisplayTag,
  PlayerStateChange,
  FactionId,
  GameEvent,
  Match,
  MatchOutcomeKind,
  MatchPlayerAwardEntry,
  MatchView,
  MoveEventDirection,
  Phase,
  PhaseKind,
  Player,
  RichMatchView,
  RoleDef,
  SavedCustomScript,
  ScriptSnapshot,
  ScriptSwitchAnalysis,
  ScriptSwitchConflictSeat,
  StatusPatch,
  UpdateEventPatch,
  CreateEmptyMatchOptions,
  MatchInitialPhaseMode,
  OfficialEdition,
  OfficialEditionCategory,
  OfficialEditionId,
  AbilityCondition,
  AbilityImpairmentInfo,
  AbilitySuggestion,
  AbilitySuggestionAction,
  AbilitySuggestionContext,
  AbilitySuggestionReport,
  ChoosePlayersFollowUp,
  AbilityTruthHint,
  TruthComputeContext,
  TruthPrefillPayload,
  ResolvedSeatRoles,
  MatchStatsFilter,
  MatchStatsSummary,
  PlayerStatRow,
  RoleStatRow,
  ScriptStatRow,
  StatsOutcomeInfo,
  StatsOutcomeKind,
  StatsTimeRange,
  TrendPoint,
  HomeCareerSummary,
  MatchSummary,
  MatchSummaryAwardEntry,
  MatchSummaryRoleRef,
  MatchSummarySeatRole,
  NightAbilitySource,
  NightOrderKind,
  OrderedNightActor,
  RoleNightOrder,
  SeatNightOrderRank,
  SeatNightOrderSlot,
  TableNightOrderOptions,
  TableNightOrderResult,
  BuiltinConditionId,
  PlayerLiveStatus,
  PlayerStatusSyncResult,
  EffectivePlayer,
  PlayerTimeline,
  ReplayFrame,
  ReplayFrameDiff,
  ReplayPerspective,
  ReplayPhaseAnchor,
  ReplaySpeed,
  ReplayTimeline,
  ReplayVideoExportConfig,
  ReplayVideoSchedule,
  ReplayVideoSegment,
  ResolvedVideoFrameCursor,
  ReplayBubbleLayout,
  ReplayBubbleLayoutOptions,
  ReplayBubbleMode,
  ReplayBubblePointerSide,
  AstrolabeArcGeometry,
  AstrolabeArcRelation,
  AstrolabeArcTone,
  AstrolabeEventFocus,
  SeatingNarrativeArcs,
  CustomTextComposeInput,
  LogTextSegment,
  ParseLogTextContext,
  PlayerAlignment,
  PlayerWithAlignment,
  AnnounceWinnerOption,
  AnnounceWinnerOptionId,
  GlobalRecordActionDef,
  GlobalRecordActionId,
  GroupEntityDef,
  GroupEntityId,
  GroupEntityTone,
  GroupSubAction,
  GroupSubActionIconId,
  GroupSubActionKind,
  GroupSubActionStatusEffect,
  StorytellerActionCategoryId,
  GroupedMatchAward,
  GroupedMatchAwardRecipient,
  ResolvedAwardDisplay,
  ParseTownsquareOptions,
  TownsquareParseError,
  TownsquareParseOutcome,
  TownsquareParseResult,
  ContinuationContext,
  ReplayImportPromptOptions,
  RawImportedReplay,
  ImportedReplayDraft,
  ImportedSeatDraft,
  ImportedPhaseDraft,
  ImportedEventDraft,
  ImportDraftIssue,
  ExtractJsonResult,
  ParseReplaysResult,
  ResolvedImportScript,
  ResolvedImportScriptSource,
  ScriptMismatchSummary,
  VisionProviderPresetId,
  VisionProviderPreset,
  VisionImportConfig,
};

/** Build initial phase array for a new match according to the chosen start mode. */
export function buildInitialPhases(
  mode: MatchInitialPhaseMode = 'setup-only',
): Phase[] {
  return createEmptyMatch({ initialPhaseMode: mode }).phases;
}

/** Rename an existing seat while preserving player identity; ignores blank names. */
export function renamePlayer(
  match: Match,
  playerId: string,
  name: string,
): Match {
  const trimmed = name.trim();
  if (!trimmed) return match;
  return updatePlayer(match, playerId, { name: trimmed });
}

/** Reorder a timeline event to a target phase and 0-based index within that phase. */
export function reorderEvents(
  match: Match,
  eventId: string,
  targetPhaseId: string,
  targetIndex: number,
): Match {
  return reorderEvent(match, eventId, targetPhaseId, targetIndex);
}

/** Update label, kind, or index of an existing phase in place. */
export function updatePhase(
  match: Match,
  phaseId: string,
  patch: Partial<Pick<Phase, 'label' | 'kind' | 'index'>>,
): Match {
  let changed = false;
  const nextPhases = match.phases.map((phase) => {
    if (phase.id !== phaseId) return phase;
    const nextLabel =
      patch.label !== undefined ? patch.label.trim() || undefined : phase.label;
    const nextKind = patch.kind ?? phase.kind;
    const nextIndex = patch.index ?? phase.index;
    if (
      nextLabel === phase.label &&
      nextKind === phase.kind &&
      nextIndex === phase.index
    ) {
      return phase;
    }
    changed = true;
    return {
      ...phase,
      kind: nextKind,
      index: nextIndex,
      ...(nextLabel ? { label: nextLabel } : {}),
    };
  });
  return changed ? touchMatch({ ...match, phases: nextPhases }) : match;
}

export interface GroupRecordSection {
  id: GroupEntityId;
  label: string;
  tone: GroupEntityTone;
  hint?: string;
  actions: readonly GroupSubAction[];
}

/** Structured player-group quick record sections (excluding Storyteller). */
export const GROUP_RECORD_SECTIONS: readonly GroupRecordSection[] =
  GROUP_ENTITY_OPTIONS.filter((entity) => entity.id !== 'storyteller').map(
    (entity) => ({
      id: entity.id,
      label: entity.label,
      tone: entity.tone,
      ...(entity.hint ? { hint: entity.hint } : {}),
      actions: GROUP_SUB_ACTIONS[entity.id] ?? [],
    }),
  );

export interface StorytellerRecordSection {
  id: StorytellerActionCategoryId;
  label: string;
  description: string;
  actions: readonly GroupSubAction[];
}

/** Categorized Storyteller quick record sections. */
export const STORYTELLER_RECORD_SECTIONS: readonly StorytellerRecordSection[] =
  STORYTELLER_ACTION_CATEGORIES.map((category) => ({
    id: category.id,
    label: category.label,
    description: category.description,
    actions: (GROUP_SUB_ACTIONS.storyteller ?? []).filter(
      (action) => action.category === category.id,
    ),
  }));

const DEFAULT_AWARD_TIMESTAMP = '2026-01-01T00:00:00.000Z';

/** Built-in starter custom award definitions for mobile Storyteller folios. */
export const DEFAULT_CUSTOM_AWARDS: readonly CustomAwardDef[] = [
  {
    id: 'award-mvp',
    name: '全场最佳',
    tone: 'brass',
    icon: 'crown',
    description: '主导关键推理或完成决定性操作。',
    createdAt: DEFAULT_AWARD_TIMESTAMP,
    updatedAt: DEFAULT_AWARD_TIMESTAMP,
  },
  {
    id: 'award-sharp-eye',
    name: '慧眼识魔',
    tone: 'crystal',
    icon: 'eye',
    description: '精准识破伪装与恶魔脉络。',
    createdAt: DEFAULT_AWARD_TIMESTAMP,
    updatedAt: DEFAULT_AWARD_TIMESTAMP,
  },
  {
    id: 'award-best-actor',
    name: '最佳演技',
    tone: 'crimson',
    icon: 'mask',
    description: '话术与悍跳极具迷惑性。',
    createdAt: DEFAULT_AWARD_TIMESTAMP,
    updatedAt: DEFAULT_AWARD_TIMESTAMP,
  },
  {
    id: 'award-guardian',
    name: '铜墙铁壁',
    tone: 'sage',
    icon: 'shield',
    description: '关键轮次保护或稳住阵线。',
    createdAt: DEFAULT_AWARD_TIMESTAMP,
    updatedAt: DEFAULT_AWARD_TIMESTAMP,
  },
  {
    id: 'award-scapegoat',
    name: '最佳背锅',
    tone: 'plum',
    icon: 'clown',
    description: '以身入局替全队抗下重锤。',
    createdAt: DEFAULT_AWARD_TIMESTAMP,
    updatedAt: DEFAULT_AWARD_TIMESTAMP,
  },
] as const;

export interface CreateSampleMatchOptions {
  locale?: AppLocale;
  editionId?: OfficialEditionId;
  id?: string;
  now?: string;
}

/** Create a complete onboarding Trouble Brewing sample match using the official catalog. */
export function createSampleMatch(options: CreateSampleMatchOptions = {}): Match {
  const locale = options.locale ?? 'zh-CN';
  const script = officialRoleLibrary.buildEditionSnapshot(
    options.editionId ?? 'tb',
    locale,
  );
  return buildSampleMatch({
    script,
    locale,
    id: options.id,
    now: options.now,
  });
}

export interface NightOrderPlan<TPlayer extends Pick<Player, 'id' | 'seatIndex'> = EffectivePlayer> {
  firstNight: OrderedNightActor<TPlayer>[];
  otherNight: OrderedNightActor<TPlayer>[];
  tableRanks: TableNightOrderResult;
}

/** Build ordered First Night and Other Night actor plans for a match's active seats. */
export function buildNightOrderPlan(
  match: Match,
  playersOverride?: readonly EffectivePlayer[],
  options?: TableNightOrderOptions,
): NightOrderPlan<EffectivePlayer> {
  const players = playersOverride ?? derivePlayerTimeline(match).latestPlayers;
  const tableRanks = computeTableNightOrderRanks(
    players,
    match.script.roles,
    match.script.meta,
    options,
  );
  return {
    firstNight: getOrderedNightActors(players, tableRanks, 'first'),
    otherNight: getOrderedNightActors(players, tableRanks, 'other'),
    tableRanks,
  };
}

/** Finalize a record draft with optional period terminator (matches Web `formatRecordFinalText`). */
export function formatRecordFinalText(
  raw: string,
  endWithPeriod: boolean,
  locale: AppLocale = 'zh-CN',
): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (
    endWithPeriod &&
    !/[。.!！？?…]$/.test(stripTextColorMarkup(trimmed).trim())
  ) {
    return locale === 'en' ? `${trimmed}.` : `${trimmed}。`;
  }
  return trimmed;
}

/** Append a snippet onto an existing record draft with smart comma insertion. */
export function appendRecordSnippet(
  current: string,
  snippet: string,
  locale: AppLocale = 'zh-CN',
): string {
  const trimmed = current.trim();
  const next = snippet.trim();
  if (!trimmed) return next;
  if (!next) return trimmed;
  if (
    /[，,。；;：:！!？?、\s]$/.test(trimmed) ||
    /^[，,。；;：:！!？?、）)]/.test(next)
  ) {
    return `${trimmed}${next}`;
  }
  return locale === 'en' ? `${trimmed}, ${next}` : `${trimmed}，${next}`;
}

export type MultiPlayerSharedActionKind =
  | 'choose'
  | 'learn'
  | 'status'
  | 'death'
  | 'custom';

/** Compose a multi-player shared-action log snippet (`多选玩家共同记录`). */
export function composeMultiPlayerSharedActionText(input: {
  actorTokens: readonly string[];
  actionKind: MultiPlayerSharedActionKind;
  targetTokens?: readonly string[];
  detail?: string;
  statusKind?: 'poisoned' | 'drunk' | 'mad' | 'protected' | 'custom';
  deathKind?: 'died' | 'executed' | 'no-death' | 'revived';
}): string {
  const actors = input.actorTokens.map((t) => t.trim()).filter(Boolean);
  if (actors.length === 0) return '';
  const actorStr = actors.join('、');
  const targets = (input.targetTokens ?? []).map((t) => t.trim()).filter(Boolean);
  const targetStr = targets.join('、');
  const detail = input.detail?.trim() ?? '';

  switch (input.actionKind) {
    case 'choose': {
      if (targetStr && detail) return `${actorStr}共同选择了${targetStr}（${detail}）`;
      if (targetStr) return `${actorStr}共同选择了${targetStr}`;
      return detail ? `${actorStr}共同选择了${detail}` : `${actorStr}共同进行了选择`;
    }
    case 'learn': {
      if (targetStr && detail) return `${actorStr}共同得知了：${targetStr}（${detail}）`;
      if (targetStr) return `${actorStr}共同得知了：${targetStr}`;
      return detail ? `${actorStr}共同得知了：${detail}` : `${actorStr}共同得知了信息`;
    }
    case 'status': {
      switch (input.statusKind) {
        case 'poisoned':
          return `${actorStr}中毒了`;
        case 'drunk':
          return `${actorStr}醉酒了`;
        case 'mad':
          return detail ? `${actorStr}疯狂了：${detail}` : `${actorStr}疯狂了`;
        case 'protected':
          return `${actorStr}获得状态：【受保护】`;
        case 'custom':
        default:
          return detail
            ? `${actorStr}获得状态：【${detail}】`
            : `${actorStr}状态异常`;
      }
    }
    case 'death': {
      switch (input.deathKind) {
        case 'executed':
          return `${actorStr}死于处决`;
        case 'no-death':
          return `${actorStr}不会死亡`;
        case 'revived':
          return `${actorStr}复活了`;
        case 'died':
        default:
          return `${actorStr}死亡了`;
      }
    }
    case 'custom':
    default:
      return detail ? `${actorStr}${detail}` : actorStr;
  }
}

/** Compose a role / alignment change log snippet (parsable by `derivePlayerTimeline`, including cognitive override). */
export function composeRoleChangeLogText(input: {
  actorToken: string;
  mode: 'role-only' | 'alignment-only' | 'role-and-alignment';
  roleMention?: string;
  /** Optional cognitive-override actual role (e.g. `@drunk` or `@酒鬼`), while `roleMention` is the perceived role. */
  overrideRoleMention?: string;
  alignment?: 'good' | 'evil' | 'custom';
  customAlignment?: string;
  storytellerPrefix?: boolean;
}): string {
  const actor = input.actorToken.trim();
  const lead = input.storytellerPrefix ? `说书人使${actor}` : actor;
  const rolePart = (() => {
    const role = input.roleMention?.trim() || '?';
    const override = input.overrideRoleMention?.trim();
    if (override && override !== role) {
      return `${override}（以为自己是${role}）`;
    }
    return role;
  })();

  const alignLabel = (() => {
    if (input.alignment === 'good') return '善良阵营';
    if (input.alignment === 'evil') return '邪恶阵营';
    const custom = input.customAlignment?.trim() ?? '';
    if (!custom) return '?';
    return custom.endsWith('阵营') ? custom : `${custom}阵营`;
  })();

  switch (input.mode) {
    case 'role-only':
      return `${lead}现在是${rolePart}`;
    case 'alignment-only':
      return `${lead}现在是${alignLabel}`;
    case 'role-and-alignment':
      return `${lead}现在是${alignLabel}的${rolePart}`;
  }
}

export type AbilityChangeMode =
  | 'gain-role'
  | 'gain-custom'
  | 'lose-role'
  | 'lose-custom'
  | 'lose-all'
  | 'lose-own'
  | 'restore-own';

/** Compose a gain/lose ability log snippet (parsable by `derivePlayerTimeline` & `deriveLivePlayerStatuses`). */
export function composeAbilityChangeLogText(input: {
  actorToken: string;
  mode: AbilityChangeMode;
  roleMention?: string;
  customAbility?: string;
}): string {
  const actor = input.actorToken.trim();
  const role = input.roleMention?.trim() || '?';
  const custom = input.customAbility?.trim() ?? '';
  switch (input.mode) {
    case 'gain-role':
      return `${actor}获得了${role}的能力`;
    case 'gain-custom':
      if (!custom) return `${actor}获得了能力`;
      return custom.endsWith('能力')
        ? `${actor}获得了${custom}`
        : `${actor}获得了${custom}的能力`;
    case 'lose-role':
      return `${actor}失去了${role}的能力`;
    case 'lose-custom':
      if (!custom) return `${actor}失去了自定义能力`;
      return custom.endsWith('能力')
        ? `${actor}失去了${custom}`
        : `${actor}失去了${custom}的能力`;
    case 'lose-all':
      return `${actor}失去了所有额外能力`;
    case 'lose-own':
      return `${actor}失去了自身能力`;
    case 'restore-own':
      return `${actor}恢复了自身能力`;
  }
}

/** Read script-global (`__script__`) custom quick actions stored on `match.script.meta`. */
export function readMatchScriptGlobalQuickActions(
  match: Match,
): CustomRoleQuickAction[] {
  const map = extractMetaQuickActions(match.script.meta);
  if (!map) return [];
  return [...(map[SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID] ?? [])];
}

/** Upsert a script-global (`__script__`) custom quick action on `match.script.meta`. */
export function upsertMatchScriptGlobalQuickAction(
  match: Match,
  action: CustomRoleQuickAction,
): Match {
  const cleaned = sanitizeCustomQuickAction(action);
  if (!cleaned) return match;
  const existingMap = extractMetaQuickActions(match.script.meta);
  const currentList = existingMap?.[SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID] ?? [];
  const existsIdx = currentList.findIndex((item) => item.id === cleaned.id);
  const nextList =
    existsIdx >= 0
      ? currentList.map((item, i) => (i === existsIdx ? cleaned : item))
      : [...currentList, cleaned];
  const nextMap = setRoleQuickActionsInMap(
    existingMap,
    SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID,
    nextList,
  );
  const nextScriptMeta = { ...(match.script.meta ?? {}) };
  if (nextMap) {
    nextScriptMeta[META_QUICK_ACTIONS_KEY] = nextMap;
  } else {
    delete nextScriptMeta[META_QUICK_ACTIONS_KEY];
  }
  return touchMatch({
    ...match,
    script: {
      ...match.script,
      meta: nextScriptMeta,
    },
  });
}

/** Remove a script-global (`__script__`) custom quick action from `match.script.meta`. */
export function removeMatchScriptGlobalQuickAction(
  match: Match,
  actionId: string,
): Match {
  const existingMap = extractMetaQuickActions(match.script.meta);
  const currentList = existingMap?.[SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID] ?? [];
  const nextList = currentList.filter((item) => item.id !== actionId);
  if (nextList.length === currentList.length) return match;
  const nextMap = setRoleQuickActionsInMap(
    existingMap,
    SCRIPT_GLOBAL_QUICK_ACTION_ROLE_ID,
    nextList,
  );
  const nextScriptMeta = { ...(match.script.meta ?? {}) };
  if (nextMap) {
    nextScriptMeta[META_QUICK_ACTIONS_KEY] = nextMap;
  } else {
    delete nextScriptMeta[META_QUICK_ACTIONS_KEY];
  }
  return touchMatch({
    ...match,
    script: {
      ...match.script,
      meta: nextScriptMeta,
    },
  });
}

/** Sync a player's role / cognitive override role onto the match seat (adding missing official roles to script). */
export function applyPlayerRoleChangeToMatch(
  match: Match,
  playerId: string,
  opts: {
    roleId?: string;
    cognitiveOverrideRoleId?: string | null;
    ensureRoles?: readonly RoleDef[];
  },
): Match {
  let next = match;
  if (opts.ensureRoles && opts.ensureRoles.length > 0) {
    const missing = opts.ensureRoles.filter(
      (role) => !next.script.roles.some((r) => r.id === role.id),
    );
    if (missing.length > 0) {
      next = {
        ...next,
        script: {
          ...next.script,
          roles: [...next.script.roles, ...missing],
        },
      };
    }
  }
  if (opts.roleId !== undefined) {
    next = assignRole(next, playerId, opts.roleId);
  }
  if (opts.cognitiveOverrideRoleId !== undefined) {
    next = assignCognitiveOverrideRole(
      next,
      playerId,
      opts.cognitiveOverrideRoleId ?? undefined,
    );
  }
  return next;
}
