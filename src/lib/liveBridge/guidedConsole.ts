import {
  OUTCOME_SOURCE_META_KEY,
  formatPhaseLabel,
  readMatchDemonBluffs,
  resolveMatchOutcome,
  type Match,
  type Phase,
  type Player,
  type RoleDef,
  type ScriptCustomRoleActionsMap,
  type StatusPatch,
} from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import {
  buildCustomEffectSnippet,
  evaluateAbilityCondition,
  findRecentExecutedPlayerId,
  inferPlayerAbilitySuggestionReport,
  type AbilitySuggestion,
  type ChoosePlayerAndRoleFollowUp,
  type ChoosePlayersFollowUp,
  type ChooseRoleInPlayFollowUp,
} from '@/lib/abilitySuggestions'
import {
  computeRoleTruthHint,
  type AbilityTruthHint,
  type TruthPrefillPayload,
} from '@/lib/abilityTruthHelper'
import { readRoleAbilityText, resolveSeatRoles } from '@/lib/cognitiveOverride'
import { resolveCuratedRoleSpec } from '@/lib/curatedRoleSuggestions'
import {
  collectCustomQuickActionPipelineStatusEffects,
  isCustomQuickActionPipelineComplete,
  normalizeQuickActionSteps,
  parseCustomQuickActionTemplate,
  renderCustomQuickActionPipeline,
  type CustomTemplateSlot,
} from '@/lib/customRoleQuickActions'
import { playerMentionToken, stripTextColorMarkup } from '@/lib/customTextCompose'
import {
  FANG_GU_JUMP_PAYLOAD_KEY,
  buildFangGuJumpSnippet,
  deriveGlobalFangGuJumpState,
  resolveDefaultFangGuMode,
} from '@/lib/fangGu'
import { composeDemonBluffsSetupSnippet } from '@/lib/grimoireSetup'
import {
  computeTableNightOrderRanks,
  resolveRoleNightOrderForScript,
  type TableNightOrderResult,
} from '@/lib/nightOrder'
import {
  deriveLivePlayerStatuses,
  type PlayerStatusSyncResult,
} from '@/lib/playerStatusSync'
import {
  derivePlayerTimeline,
  type EffectivePlayer,
} from '@/lib/playerTimeline'
import { localizeRoleName, localizeScriptName } from '@/lib/roleLocalization'
import {
  inferMechanicsFromAbilityText,
  lookupWikiRole,
} from '@/lib/wikiRoleIndex'
import { QUESTION_OR_RULE_VETO_RE } from './chatFilter'
import {
  formatDmAck,
  formatDmGainAbility,
  formatDmLearn,
  formatDmMadness,
  formatDmRoleChange,
  formatDmSeat,
  formatDmSeats,
  inferGenericDmPrompt,
  resolveCuratedDmOverride,
  type RoleDmMessage,
} from './roleDmTemplates'
import type {
  BridgeMissingInfoCard,
  BridgePendingCard,
  BridgeSeatOccupancyEntry,
  BridgeSyncReviewActionId,
  BridgeSyncReviewItem,
  HudLogEntry,
  HudLogPhaseGroup,
  HudMatchOutcomeValue,
  HudMissingInfoItem,
  HudNight1SetupAction,
  HudPassiveChatCard,
  HudSeatStatusFlag,
  HudSyncReviewItem,
  LiveBridgeEventInput,
  LiveBridgeSyncMode,
} from './types'

// ---------------------------------------------------------------------------
// Pinned Wire Protocol Contract (shared verbatim with browser-bridge HUD)
// ---------------------------------------------------------------------------

export type GuidedActionArchetype =
  | 'bidirectional_qa'
  | 'one_way_info'
  | 'player_choose'
  | 'custom_template'
  | 'free_text'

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
  isSeated?: boolean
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
  unsavedScriptName?: string
  latestEventId?: string
  phaseCount?: number
  scriptName?: string
  night1Setup?: HudNight1SetupAction[]
  bluffRoleNames?: string[]
  allPhases?: Array<{
    id: string
    label: string
    kind: 'setup' | 'night' | 'day' | 'end'
  }>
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
  | { kind: 'commit_missing_info'; cardId: string }
  | { kind: 'save_script_to_library' }
  | { kind: 'set_match_title'; title: string }
  | { kind: 'add_free_log'; text: string; phaseId?: string }
  | { kind: 'edit_log'; eventId: string; text: string }
  | { kind: 'delete_log'; eventId: string }
  | { kind: 'advance_phase' }
  | {
      kind: 'send_night1_setup'
      setupKind: 'bluffs' | 'minion_info' | 'demon_info'
      sendChat: boolean
    }
  | { kind: 'set_outcome'; value: 'good' | 'evil' | 'draw' | 'auto' }

// ---------------------------------------------------------------------------
// Pure TS Guided Console Domain Types
// ---------------------------------------------------------------------------

export const GUIDED_FREE_TEXT_ACTION_ID = '__free_text__'
export const DEFAULT_GUIDED_DEDUPE_WINDOW_MS = 20_000
const MAX_GUIDED_CHAT_LENGTH = 220

export interface GuidedActionSlotMeta {
  archetype: GuidedActionArchetype
  expectPlayerCount: number
  allowMultiTargets?: boolean
  needsRole: boolean
  allowMultiRoles?: boolean
  needsYesNo: boolean
  needsNumber: boolean
  needsAlignment: boolean
  needsText?: boolean
  choiceOptions?: string[]
  branchStepId?: string
  branchLabelToId?: Record<string, string>
  suggestedNumberSuffix?: string
  defaultNote?: string
  followUp?:
    | ChoosePlayersFollowUp
    | ChoosePlayerAndRoleFollowUp
    | ChooseRoleInPlayFollowUp
  templateSlots?: CustomTemplateSlot[]
}

export interface GuidedQueueItem {
  playerId: string
  seatIndex: number
  playerName: string
  player: EffectivePlayer
  roleId: string
  roleName: string
  role: RoleDef
  trueRoleId?: string
  trueRoleName?: string
  cognitiveOverrideRoleId?: string
  nightRank?: number
  settled: boolean
  isDead: boolean
  isImpaired: boolean
  impairmentSummary?: string
  archetype: GuidedActionArchetype
  suggestions: AbilitySuggestion[]
  defaultActionId: string
  slotMetaByActionId: Record<string, GuidedActionSlotMeta>
  truthHint: AbilityTruthHint | null
}

export interface GuidedActionDraft {
  playerId: string
  actionId: string
  promptText: string
  promptSent: boolean
  waitingForReply: boolean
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
  alsoSendReplyEdited?: boolean
  playerReplyText: string
  playerReplyEdited?: boolean
  transcript: GuidedHudActiveDraft['transcript']
  lastFeedback?: string
  lastError?: string
}

export type GuidedParsedReply =
  | { kind: 'decline'; rawText: string; note: string }
  | {
      kind: 'chatter'
      rawText: string
      reason: 'question_or_rule_veto' | 'no_slots_matched'
    }
  | {
      kind: 'slots'
      rawText: string
      overwrite: boolean
      targetPlayerIds?: string[]
      roleId?: string
      yesNo?: 'yes' | 'no'
      numberValue?: string
      alignment?: 'good' | 'evil'
      choiceValue?: string
      freeText?: string
      parsedNote: string
    }

export interface GuidedActionOutput {
  logText: string
  playerReplyText: string
  effectiveAlsoSendReply: boolean
  replyRecipientPlayerIds?: string[]
  replyMessages?: RoleDmMessage[]
  eventInput: LiveBridgeEventInput
  statusApply: StatusPatch[]
  canCommit: boolean
}

export interface GuidedStatusCommitRecord {
  committedAtMs: number
  patches: StatusPatch[]
}

export interface BuildGuidedQueueOptions {
  players?: readonly EffectivePlayer[]
  liveStatusSync?: PlayerStatusSyncResult
  settledPlayerIds?: ReadonlySet<string>
  waitingPlayerIds?: ReadonlySet<string>
  customQuickActionsByRoleId?: ScriptCustomRoleActionsMap
  nightOrder?: TableNightOrderResult
  locale?: AppLocale
}

export interface GuidedReplyParseContext {
  players: readonly EffectivePlayer[]
  roles: readonly RoleDef[]
  slotMeta: GuidedActionSlotMeta
  locale?: AppLocale
}

export interface ComposeGuidedActionParams {
  match: Match
  phase: Phase
  item: GuidedQueueItem
  draft: GuidedActionDraft
  players?: readonly EffectivePlayer[]
  liveStatusSync?: PlayerStatusSyncResult
  locale?: AppLocale
}

// ---------------------------------------------------------------------------
// Pure TS Snippet Formatters (byte-for-byte parity with playerRecordActions)
// ---------------------------------------------------------------------------

function pureAppendRecordSnippet(
  current: string,
  snippet: string,
  locale: AppLocale,
): string {
  const trimmed = current.trim()
  const next = snippet.trim()
  if (!trimmed) return next
  if (!next) return trimmed
  if (
    /[，,。；;：:！!？?、\s]$/.test(trimmed) ||
    /^[，,。；;：:！!？?、）)]/.test(next)
  ) {
    return `${trimmed}${next}`
  }
  return locale === 'en' ? `${trimmed}, ${next}` : `${trimmed}，${next}`
}

function pureFormatRecordFinalText(
  raw: string,
  endWithPeriod: boolean,
  locale: AppLocale,
): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (
    endWithPeriod &&
    !/[。.!！？?…]$/.test(stripTextColorMarkup(trimmed).trim())
  ) {
    return locale === 'en' ? `${trimmed}.` : `${trimmed}。`
  }
  return trimmed
}

function pureComposeChooseSnippet(
  input: {
    actorName: string
    optionId:
      | 'choose-players'
      | 'choose-role'
      | 'choose-player-and-role'
      | 'choose-no-one'
      | 'choose-custom'
    targetNames?: readonly string[]
    roleName?: string
    note?: string
    customText?: string
  },
  locale: AppLocale,
): string {
  const actor = input.actorName.trim()
  const targets = (input.targetNames ?? [])
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
  const note = input.note?.trim() ?? ''

  if (locale === 'en') {
    const head = actor ? `${actor} ` : ''
    switch (input.optionId) {
      case 'choose-players': {
        const targetStr = targets.length > 0 ? targets.join(', ') : '?'
        if (!note) return `${head}chose ${targetStr}`
        return /^[.,;:!?(["']/.test(note)
          ? `${head}chose ${targetStr} ${note}`
          : `${head}chose ${targetStr}, ${note}`
      }
      case 'choose-role': {
        const role = input.roleName?.trim() || '?'
        return `${head}chose ${role}`
      }
      case 'choose-player-and-role': {
        const target = targets[0] || '?'
        const role = input.roleName?.trim() || '?'
        return `${head}chose ${target} and ${role}`
      }
      case 'choose-no-one':
        return `${head}chose no one`
      case 'choose-custom': {
        const custom = input.customText?.trim() || ''
        return custom ? `${head}chose ${custom}` : `${head}made a choice`
      }
    }
  }

  switch (input.optionId) {
    case 'choose-players': {
      const targetStr = targets.length > 0 ? targets.join('、') : '?'
      if (!note) return `${actor}选择了${targetStr}`
      return /^[，,。；;：:（(]/.test(note)
        ? `${actor}选择了${targetStr}${note}`
        : `${actor}选择了${targetStr}，${note}`
    }
    case 'choose-role': {
      const role = input.roleName?.trim() || '?'
      return `${actor}选择了${role}`
    }
    case 'choose-player-and-role': {
      const target = targets[0] || '?'
      const role = input.roleName?.trim() || '?'
      return `${actor}选择了${target}和${role}`
    }
    case 'choose-no-one':
      return `${actor}没有选择任何玩家`
    case 'choose-custom': {
      const custom = input.customText?.trim() || ''
      return custom ? `${actor}选择了${custom}` : `${actor}进行了选择`
    }
  }
}

function pureComposeLearnSnippet(
  input: {
    actorName: string
    optionId:
      | 'learn-number'
      | 'learn-yes-no'
      | 'learn-player-is-role'
      | 'learn-two-players-role'
      | 'learn-players'
      | 'learn-roles'
      | 'learn-alignment'
      | 'learn-custom'
    numberValue?: number | string
    numberSuffix?: string
    yesNo?: 'yes' | 'no'
    targetNames?: readonly string[]
    roleNames?: readonly string[]
    alignment?: 'good' | 'evil'
    note?: string
    customText?: string
  },
  locale: AppLocale,
): string {
  const actor = input.actorName.trim()
  const targets = (input.targetNames ?? [])
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
  const roles = (input.roleNames ?? [])
    .map((r) => r.trim())
    .filter((r) => r.length > 0)
  const note = input.note?.trim() ?? ''

  if (locale === 'en') {
    const head = actor ? `${actor} ` : ''
    switch (input.optionId) {
      case 'learn-number': {
        const raw =
          typeof input.numberValue === 'number'
            ? String(Math.max(0, Math.floor(input.numberValue)))
            : (input.numberValue?.trim() ?? '0')
        const numStr = raw.length > 0 ? raw : '0'
        const suffix = input.numberSuffix?.trim() ?? ''
        if (!suffix) return `${head}learned a number: ${numStr}`
        return `${head}learned: ${numStr} ${suffix}`
      }
      case 'learn-yes-no': {
        const word = input.yesNo === 'no' ? 'No' : 'Yes'
        return note
          ? `${head}learned: "${word}" (${note})`
          : `${head}learned: "${word}"`
      }
      case 'learn-player-is-role': {
        const target = targets[0] || '?'
        const role = roles[0] || '?'
        return `${head}learned: ${target} is ${role}`
      }
      case 'learn-two-players-role': {
        const p1 = targets[0] || '?'
        const p2 = targets[1] || '?'
        const role = roles[0] || '?'
        return `${head}learned: one of ${p1} or ${p2} is ${role}`
      }
      case 'learn-players': {
        const targetStr = targets.length > 0 ? targets.join(', ') : '?'
        return note
          ? `${head}learned: ${targetStr} (${note})`
          : `${head}learned: ${targetStr}`
      }
      case 'learn-roles': {
        const roleStr = roles.length > 0 ? roles.join(', ') : '?'
        return note
          ? `${head}learned: ${roleStr} (${note})`
          : `${head}learned: ${roleStr}`
      }
      case 'learn-alignment': {
        const alignLabel = input.alignment === 'evil' ? 'Evil' : 'Good'
        const target = targets[0]
        return target
          ? `${head}learned: ${target} is ${alignLabel}`
          : `${head}learned: ${alignLabel}`
      }
      case 'learn-custom': {
        const custom = (input.customText?.trim() || '').replace(/^[：:]\s*/, '')
        return custom
          ? `${head}learned: ${custom}`
          : `${head}learned information`
      }
    }
  }

  switch (input.optionId) {
    case 'learn-number': {
      const raw =
        typeof input.numberValue === 'number'
          ? String(Math.max(0, Math.floor(input.numberValue)))
          : (input.numberValue?.trim() ?? '0')
      const numStr = raw.length > 0 ? raw : '0'
      const suffix = input.numberSuffix?.trim() ?? ''
      if (!suffix) return `${actor}得知了一个数字：${numStr}`
      return `${actor}得知了：${numStr}${suffix}`
    }
    case 'learn-yes-no': {
      const word = input.yesNo === 'no' ? '否' : '是'
      return note
        ? `${actor}得知了：「${word}」（${note}）`
        : `${actor}得知了：「${word}」`
    }
    case 'learn-player-is-role': {
      const target = targets[0] || '?'
      const role = roles[0] || '?'
      return `${actor}得知了：${target}是${role}`
    }
    case 'learn-two-players-role': {
      const p1 = targets[0] || '?'
      const p2 = targets[1] || '?'
      const role = roles[0] || '?'
      return `${actor}得知了：${p1}和${p2}之一是${role}`
    }
    case 'learn-players': {
      const targetStr = targets.length > 0 ? targets.join('、') : '?'
      return note
        ? `${actor}得知了：${targetStr}（${note}）`
        : `${actor}得知了：${targetStr}`
    }
    case 'learn-roles': {
      const roleStr = roles.length > 0 ? roles.join('、') : '?'
      return note
        ? `${actor}得知了：${roleStr}（${note}）`
        : `${actor}得知了：${roleStr}`
    }
    case 'learn-alignment': {
      const alignLabel = input.alignment === 'evil' ? '邪恶阵营' : '善良阵营'
      const target = targets[0]
      return target
        ? `${actor}得知了：${target}是${alignLabel}`
        : `${actor}得知了：${alignLabel}`
    }
    case 'learn-custom': {
      const custom = (input.customText?.trim() || '').replace(/^[：:]\s*/, '')
      return custom ? `${actor}得知了：${custom}` : `${actor}得知了信息`
    }
  }
}

function pureComposeStatusSnippet(
  actorName: string,
  kind: 'poisoned' | 'drunk' | 'mad',
  locale: AppLocale,
): string {
  if (locale === 'en') {
    const verb =
      kind === 'poisoned'
        ? 'became poisoned'
        : kind === 'drunk'
          ? 'became drunk'
          : 'became mad'
    return `${actorName} ${verb}`
  }
  const verb =
    kind === 'poisoned' ? '中毒了' : kind === 'drunk' ? '醉酒了' : '疯狂了'
  return `${actorName}${verb}`
}

function pureComposeDeathReviveSnippet(
  actorName: string,
  kind: 'died' | 'revived',
  locale: AppLocale,
): string {
  if (locale === 'en') {
    return kind === 'died'
      ? `${actorName} died`
      : `${actorName} was resurrected`
  }
  return kind === 'died' ? `${actorName}死亡了` : `${actorName}复活了`
}

function pureComposeRoleChangeSnippet(
  actorName: string,
  roleName: string,
  locale: AppLocale,
): string {
  return locale === 'en'
    ? `${actorName} became ${roleName}`
    : `${actorName}现在是${roleName}`
}

function pureComposeMadAboutRoleSnippet(
  actorName: string,
  roleName: string,
  locale: AppLocale,
): string {
  return locale === 'en'
    ? `${actorName} became mad: claims to be ${roleName}`
    : `${actorName}疯狂了：自己是${roleName}`
}

function pureComposeGainAbilitySnippet(
  actorName: string,
  roleName: string,
  locale: AppLocale,
): string {
  return locale === 'en'
    ? `${actorName} gained the ${roleName} ability`
    : `${actorName}获得了${roleName}的能力`
}

function formatRoleMentionToken(role: RoleDef, locale: AppLocale): string {
  return `@${localizeRoleName(role, locale)}`
}

function clampChatText(text: string): string {
  const clean = text.replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim()
  if (clean.length <= MAX_GUIDED_CHAT_LENGTH) return clean
  return `${clean.slice(0, MAX_GUIDED_CHAT_LENGTH - 1)}…`
}

function formatHumanSeat(player: EffectivePlayer, locale: AppLocale): string {
  return locale === 'en'
    ? `#${player.seatIndex + 1} ${player.name}`
    : `${player.seatIndex + 1}号${player.name}`
}

// ---------------------------------------------------------------------------
// Archetype & Slot Metadata Classification
// ---------------------------------------------------------------------------

function makeFreeTextSuggestion(locale: AppLocale): AbilitySuggestion {
  const isEn = locale === 'en'
  return {
    id: GUIDED_FREE_TEXT_ACTION_ID,
    label: isEn ? 'Free text / Custom info' : '自由记录 / 自定义回复',
    hint: isEn
      ? 'Write custom log text and optional player reply'
      : '自由输入复盘日志与玩家回复内容',
    icon: 'custom',
    action: {
      kind: 'learn-yes-no',
    },
  }
}

export function classifySuggestionSlotMeta(
  suggestion: AbilitySuggestion,
  locale: AppLocale = getCurrentLocale(),
): GuidedActionSlotMeta {
  if (suggestion.id === GUIDED_FREE_TEXT_ACTION_ID) {
    return {
      archetype: 'free_text',
      expectPlayerCount: 0,
      needsRole: false,
      needsYesNo: false,
      needsNumber: false,
      needsAlignment: false,
    }
  }

  const action = suggestion.action
  switch (action.kind) {
    case 'choose-players': {
      const followUp = action.followUp
      const count = action.expectedCount ?? 1
      if (
        followUp &&
        (followUp.kind === 'learn-yes-no' ||
          followUp.kind === 'learn-number' ||
          followUp.kind === 'learn-role-of-chosen' ||
          followUp.kind === 'learn-roles' ||
          followUp.kind === 'learn-alignment')
      ) {
        return {
          archetype: 'bidirectional_qa',
          expectPlayerCount: count,
          ...(action.expectedCount === undefined
            ? { allowMultiTargets: true }
            : {}),
          needsRole:
            followUp.kind === 'learn-role-of-chosen' ||
            followUp.kind === 'learn-roles',
          ...(followUp.kind === 'learn-roles' ? { allowMultiRoles: true } : {}),
          needsYesNo: followUp.kind === 'learn-yes-no',
          needsNumber: followUp.kind === 'learn-number',
          needsAlignment: followUp.kind === 'learn-alignment',
          ...(followUp.kind === 'learn-number' && followUp.suggestedSuffix
            ? { suggestedNumberSuffix: followUp.suggestedSuffix }
            : {}),
          ...(action.defaultNote ? { defaultNote: action.defaultNote } : {}),
          followUp,
        }
      }
      return {
        archetype: 'player_choose',
        expectPlayerCount: count,
        ...(action.expectedCount === undefined
          ? { allowMultiTargets: true }
          : {}),
        needsRole: false,
        needsYesNo: false,
        needsNumber: false,
        needsAlignment: false,
        ...(action.defaultNote ? { defaultNote: action.defaultNote } : {}),
        ...(followUp ? { followUp } : {}),
      }
    }

    case 'choose-player-and-role':
      return {
        archetype: 'player_choose',
        expectPlayerCount: 1,
        needsRole: true,
        needsYesNo: false,
        needsNumber: false,
        needsAlignment: false,
        ...(action.followUp ? { followUp: action.followUp } : {}),
      }

    case 'choose-role':
      return {
        archetype: 'player_choose',
        expectPlayerCount: 0,
        needsRole: true,
        needsYesNo: false,
        needsNumber: false,
        needsAlignment: false,
        ...(action.inPlayFollowUp ? { followUp: action.inPlayFollowUp } : {}),
      }

    case 'learn-number':
      return {
        archetype: 'one_way_info',
        expectPlayerCount: 0,
        needsRole: false,
        needsYesNo: false,
        needsNumber: true,
        needsAlignment: false,
        ...(action.suggestedSuffix
          ? { suggestedNumberSuffix: action.suggestedSuffix }
          : {}),
      }

    case 'learn-yes-no':
      return {
        archetype: 'one_way_info',
        expectPlayerCount: 0,
        needsRole: false,
        needsYesNo: true,
        needsNumber: false,
        needsAlignment: false,
        ...(action.defaultNote ? { defaultNote: action.defaultNote } : {}),
      }

    case 'learn-two-players-role':
      return {
        archetype: 'one_way_info',
        expectPlayerCount: 2,
        needsRole: true,
        needsYesNo: false,
        needsNumber: false,
        needsAlignment: false,
      }

    case 'learn-player-is-role':
      return {
        archetype: 'one_way_info',
        expectPlayerCount: 1,
        needsRole: true,
        needsYesNo: false,
        needsNumber: false,
        needsAlignment: false,
      }

    case 'learn-players':
      return {
        archetype: 'one_way_info',
        expectPlayerCount: action.expectedCount ?? 1,
        needsRole: false,
        needsYesNo: false,
        needsNumber: false,
        needsAlignment: false,
        ...(action.defaultNote ? { defaultNote: action.defaultNote } : {}),
      }

    case 'learn-roles':
      return {
        archetype: 'one_way_info',
        expectPlayerCount: 0,
        needsRole: true,
        allowMultiRoles: true,
        needsYesNo: false,
        needsNumber: false,
        needsAlignment: false,
        ...(action.defaultNote ? { defaultNote: action.defaultNote } : {}),
      }

    case 'learn-alignment':
      return {
        archetype: 'one_way_info',
        expectPlayerCount: 0,
        needsRole: false,
        needsYesNo: false,
        needsNumber: false,
        needsAlignment: true,
      }

    case 'instant-snippet':
      return {
        archetype: 'one_way_info',
        expectPlayerCount: 0,
        needsRole: false,
        needsYesNo: false,
        needsNumber: false,
        needsAlignment: false,
      }

    case 'custom-quick-action': {
      const steps = normalizeQuickActionSteps({
        template: action.template,
        ...(action.steps ? { steps: action.steps } : {}),
      })
      const uniqueSlotsByKey = new Map<string, CustomTemplateSlot>()
      const baseTargetKeys = new Set<string>()
      const baseRoleKeys = new Set<string>()
      let hasMultiPlayersSlot = false
      let maxExtraBranchTargets = 0
      let maxExtraBranchRoles = 0
      let needsRole = false
      let needsNumber = false
      let needsText = false
      let choiceOptions: string[] | undefined
      let branchStepId: string | undefined
      let branchLabelToId: Record<string, string> | undefined

      const scanTemplate = (
        tpl: string,
      ): { targetKeys: Set<string>; roleKeys: Set<string> } => {
        const targetKeys = new Set<string>()
        const roleKeys = new Set<string>()
        if (!tpl) return { targetKeys, roleKeys }
        const parsedTpl = parseCustomQuickActionTemplate(tpl, locale)
        for (const slot of parsedTpl.slots) {
          if (!uniqueSlotsByKey.has(slot.key)) {
            uniqueSlotsByKey.set(slot.key, slot)
          }
          if (slot.kind === 'target') {
            targetKeys.add(slot.key)
          } else if (slot.kind === 'players') {
            hasMultiPlayersSlot = true
            targetKeys.add(slot.key)
          } else if (slot.kind === 'role') {
            needsRole = true
            roleKeys.add(slot.key)
          } else if (slot.kind === 'number') needsNumber = true
          else if (slot.kind === 'text') needsText = true
          else if (
            (slot.kind === 'choice' || slot.kind === 'choices') &&
            !choiceOptions &&
            slot.options &&
            slot.options.length > 0
          ) {
            choiceOptions = [...slot.options]
          }
        }
        return { targetKeys, roleKeys }
      }

      if (steps.length === 0) {
        const found = scanTemplate(action.template)
        for (const k of found.targetKeys) baseTargetKeys.add(k)
        for (const k of found.roleKeys) baseRoleKeys.add(k)
      } else {
        for (const step of steps) {
          if (step.kind === 'template') {
            const found = scanTemplate(step.template)
            for (const k of found.targetKeys) baseTargetKeys.add(k)
            for (const k of found.roleKeys) baseRoleKeys.add(k)
          } else if (step.kind === 'branch' && step.branches.length > 0) {
            if (!choiceOptions) {
              branchStepId = step.id
              branchLabelToId = {}
              choiceOptions = []
              for (const b of step.branches) {
                choiceOptions.push(b.label)
                branchLabelToId[b.label] = b.id
              }
            }
            for (const b of step.branches) {
              if (b.template) {
                const found = scanTemplate(b.template)
                let extraTargets = 0
                for (const k of found.targetKeys) {
                  if (!baseTargetKeys.has(k)) extraTargets += 1
                }
                let extraRoles = 0
                for (const k of found.roleKeys) {
                  if (!baseRoleKeys.has(k)) extraRoles += 1
                }
                maxExtraBranchTargets = Math.max(
                  maxExtraBranchTargets,
                  extraTargets,
                )
                maxExtraBranchRoles = Math.max(maxExtraBranchRoles, extraRoles)
              }
            }
          }
        }
      }

      const targetCount = baseTargetKeys.size + maxExtraBranchTargets
      const roleSlotCount = baseRoleKeys.size + maxExtraBranchRoles

      return {
        archetype: 'custom_template',
        expectPlayerCount: targetCount,
        ...(hasMultiPlayersSlot ? { allowMultiTargets: true } : {}),
        needsRole,
        ...(roleSlotCount >= 2 ? { allowMultiRoles: true } : {}),
        needsYesNo: false,
        needsNumber,
        needsAlignment: false,
        ...(needsText ? { needsText: true } : {}),
        ...(choiceOptions ? { choiceOptions } : {}),
        ...(branchStepId ? { branchStepId } : {}),
        ...(branchLabelToId ? { branchLabelToId } : {}),
        templateSlots: [...uniqueSlotsByKey.values()],
      }
    }

    case 'mad':
    case 'role-change':
    case 'gain-ability':
      return {
        archetype: 'player_choose',
        expectPlayerCount: 0,
        needsRole: true,
        needsYesNo: false,
        needsNumber: false,
        needsAlignment: false,
      }
  }
}

// ---------------------------------------------------------------------------
// Queue Construction
// ---------------------------------------------------------------------------

function collectSettledInPhase(
  match: Match,
  phase: Phase,
  players: readonly EffectivePlayer[],
  explicitSettled?: ReadonlySet<string>,
): Set<string> {
  const settled = new Set<string>(explicitSettled ?? [])
  const passiveTypes = new Set(['nomination', 'execution', 'death', 'revive'])
  for (const ev of match.events) {
    if (ev.phaseId !== phase.id) continue
    if (passiveTypes.has(ev.typeId)) continue
    for (const actorId of ev.actorPlayerIds ?? []) {
      settled.add(actorId)
    }
    if (ev.text) {
      for (const p of players) {
        if (ev.text.startsWith(playerMentionToken(p.id))) {
          settled.add(p.id)
        }
      }
    }
  }
  return settled
}

function resolveRolePhaseActivity(params: {
  role: RoleDef
  phase: Phase
  isDead: boolean
  match: Match
  playerId: string
  nightOrder: TableNightOrderResult
}): { active: boolean; nightRank?: number } {
  const { role, phase, isDead, match, playerId, nightOrder } = params
  const wiki = lookupWikiRole(role, 'zh-CN')
  const abilityText = readRoleAbilityText(role) || wiki?.ability || ''
  const curated = resolveCuratedRoleSpec(role, wiki?.id, abilityText)
  const mechanics =
    curated?.mechanics ??
    wiki?.mechanics ??
    inferMechanicsFromAbilityText(abilityText)

  const worksWhileDead =
    mechanics.worksWhileDead || Boolean(wiki?.categories?.includes('死后能力保留'))
  const hasOnDeath =
    mechanics.timing.includes('on-death') ||
    mechanics.timing.includes('on-execution') ||
    Boolean(wiki?.categories?.includes('死亡触发能力'))

  if (phase.kind === 'end') return { active: false }

  if (phase.kind === 'day') {
    if (isDead && !worksWhileDead) return { active: false }
    const isDayRole =
      mechanics.timing.includes('day') ||
      Boolean(wiki?.categories?.includes('拜访说书人'))
    return { active: isDayRole }
  }

  if (phase.kind === 'setup') {
    return { active: mechanics.timing.includes('setup') }
  }

  // Night phase
  if (isDead && !worksWhileDead && !hasOnDeath) {
    return { active: false }
  }

  const isFirstNight = phase.index <= 1
  const rankEntry = nightOrder.byPlayerId.get(playerId)
  const slots = isFirstNight
    ? rankEntry?.firstNightSlots
    : rankEntry?.otherNightSlots
  const matchingSlot = slots?.find((s) => s.roleId === role.id)
  if (matchingSlot) {
    return { active: true, nightRank: matchingSlot.rank }
  }

  const order = resolveRoleNightOrderForScript(role, match.script.meta)
  const hasOrder = isFirstNight
    ? order.firstNight !== undefined
    : order.otherNight !== undefined
  if (hasOrder) {
    return {
      active: true,
      nightRank: isFirstNight
        ? rankEntry?.firstNightRank
        : rankEntry?.otherNightRank,
    }
  }

  const hasTiming = isFirstNight
    ? mechanics.timing.includes('first-night') ||
      mechanics.timing.includes('every-night')
    : mechanics.timing.includes('other-nights') ||
      mechanics.timing.includes('every-night')
  if (hasTiming) {
    return {
      active: true,
      nightRank: isFirstNight
        ? rankEntry?.firstNightRank
        : rankEntry?.otherNightRank,
    }
  }

  if (isDead && hasOnDeath) {
    return { active: true }
  }

  return { active: false }
}

/**
 * Build a Guided Console item for ANY seated player (including ad hoc day/night selection).
 */
export function buildGuidedItemForPlayer(
  match: Match,
  phase: Phase,
  player: EffectivePlayer,
  options: BuildGuidedQueueOptions = {},
): GuidedQueueItem {
  const locale = options.locale ?? getCurrentLocale()
  const isEn = locale === 'en'
  const players = options.players ?? derivePlayerTimeline(match).latestPlayers
  const liveStatusSync =
    options.liveStatusSync ?? deriveLivePlayerStatuses(match)
  const nightOrder =
    options.nightOrder ??
    computeTableNightOrderRanks(players, match.script.roles, match.script.meta)
  const settledSet = collectSettledInPhase(
    match,
    phase,
    players,
    options.settledPlayerIds,
  )

  const resolvedRoles = resolveSeatRoles(player, match.script.roles, locale)
  const perceivedRole: RoleDef =
    resolvedRoles.mainRole ??
    resolvedRoles.trueRole ?? {
      id: '__unassigned__',
      name: isEn ? 'Unassigned' : '未分配角色',
      faction: 'unknown',
      source: 'user',
    }
  const roleName =
    perceivedRole.id === '__unassigned__'
      ? perceivedRole.name
      : localizeRoleName(perceivedRole, locale)
  const trueRole =
    resolvedRoles.overrideRole &&
    resolvedRoles.overrideRole.id !== perceivedRole.id
      ? resolvedRoles.overrideRole
      : undefined
  const trueRoleName = trueRole
    ? localizeRoleName(trueRole, locale)
    : undefined

  const gainedRoles: RoleDef[] = []
  for (const g of player.gainedAbilities ?? []) {
    if (g.kind !== 'role') continue
    const found = match.script.roles.find((r) => r.id === g.roleId)
    if (found && found.id !== perceivedRole.id) {
      gainedRoles.push(found)
    }
  }

  const liveStatus = liveStatusSync.byPlayerId.get(player.id)
  const isDead = Boolean(liveStatus?.dead)
  const recentExecutedPlayerId = findRecentExecutedPlayerId(
    match,
    phase.id,
    players,
  )
  const recentExecutedPlayerName = recentExecutedPlayerId
    ? players.find((p) => p.id === recentExecutedPlayerId)?.name
    : undefined

  const report =
    perceivedRole.id === '__unassigned__'
      ? {
          primarySuggestions: [] as AbilitySuggestion[],
          secondarySuggestions: [] as AbilitySuggestion[],
          suggestions: [] as AbilitySuggestion[],
          impairment: undefined,
        }
      : inferPlayerAbilitySuggestionReport(perceivedRole, gainedRoles, {
          ...(recentExecutedPlayerId ? { recentExecutedPlayerId } : {}),
          ...(recentExecutedPlayerName ? { recentExecutedPlayerName } : {}),
          phaseKind: phase.kind,
          phaseIndex: phase.index,
          actorDead: isDead,
          actorAlignment: player.alignment,
          actorConditions: liveStatus?.conditions,
          ...(trueRoleName ? { actorOverrideRoleName: trueRoleName } : {}),
          scriptRoles: match.script.roles,
          ...(options.customQuickActionsByRoleId
            ? { customQuickActionsByRoleId: options.customQuickActionsByRoleId }
            : {}),
          locale,
        })

  const freeTextSuggestion = makeFreeTextSuggestion(locale)
  const suggestions: AbilitySuggestion[] = [
    ...report.primarySuggestions,
    ...report.secondarySuggestions,
    freeTextSuggestion,
  ]

  const slotMetaByActionId: Record<string, GuidedActionSlotMeta> = {}
  for (const s of suggestions) {
    slotMetaByActionId[s.id] = classifySuggestionSlotMeta(s, locale)
  }

  const defaultActionId =
    report.primarySuggestions[0]?.id ??
    report.secondarySuggestions[0]?.id ??
    GUIDED_FREE_TEXT_ACTION_ID
  const defaultMeta = slotMetaByActionId[defaultActionId]!

  const isImpaired = Boolean(
    player.cognitiveOverrideRoleId ||
      liveStatus?.conditions.includes('poisoned') ||
      liveStatus?.conditions.includes('drunk') ||
      report.impairment?.isImpaired,
  )

  const rankEntry = nightOrder.byPlayerId.get(player.id)
  const isFirstNight = phase.kind === 'night' && phase.index <= 1
  const nightRank =
    phase.kind === 'night'
      ? isFirstNight
        ? rankEntry?.firstNightSlots[0]?.rank ?? rankEntry?.firstNightRank
        : rankEntry?.otherNightSlots[0]?.rank ?? rankEntry?.otherNightRank
      : undefined

  const truthHint =
    perceivedRole.id === '__unassigned__'
      ? null
      : computeRoleTruthHint(
          {
            match,
            phase,
            actorPlayer: player,
            actorRole: perceivedRole,
            allPlayers: players,
            liveStatusSync,
            locale,
          },
          locale,
        )

  return {
    playerId: player.id,
    seatIndex: player.seatIndex,
    playerName: player.name,
    player,
    roleId: perceivedRole.id,
    roleName,
    role: perceivedRole,
    ...(trueRole ? { trueRoleId: trueRole.id, trueRoleName } : {}),
    ...(player.cognitiveOverrideRoleId
      ? { cognitiveOverrideRoleId: player.cognitiveOverrideRoleId }
      : {}),
    ...(nightRank !== undefined ? { nightRank } : {}),
    settled: settledSet.has(player.id),
    isDead,
    isImpaired,
    ...(report.impairment?.summary
      ? { impairmentSummary: report.impairment.summary }
      : {}),
    archetype: defaultMeta.archetype,
    suggestions,
    defaultActionId,
    slotMetaByActionId,
    truthHint,
  }
}

/**
 * Build a full `GuidedQueueItem` for ANY player in `match.players` (even outside the
 * current phase's night queue) using their role's suggestions + fallback free-text action.
 */
export function buildGuidedItemForAnyPlayer(
  match: Match,
  phase: Phase,
  player: Player | EffectivePlayer,
  options: BuildGuidedQueueOptions = {},
): GuidedQueueItem {
  const players = options.players ?? derivePlayerTimeline(match).latestPlayers
  const effective =
    players.find((p) => p.id === player.id) ?? (player as EffectivePlayer)
  return buildGuidedItemForPlayer(match, phase, effective, {
    ...options,
    players,
  })
}

/**
 * Find the next unsettled actor starting after `currentPlayerId` (wrapping around).
 * Prefers seated (`isSeated !== false`) unsettled items first; falls back to unsettled
 * empty seats ONLY when no seated unsettled item remains.
 */
export function findNextPriorityUnsettledPlayerId(
  queue: readonly Pick<GuidedQueueItem, 'playerId' | 'settled'>[],
  currentPlayerId: string | null | undefined,
  occupancyByPlayerId?: Readonly<Record<string, BridgeSeatOccupancyEntry>>,
): string | null {
  if (queue.length === 0) return null
  const currentIdx = currentPlayerId
    ? queue.findIndex((q) => q.playerId === currentPlayerId)
    : -1

  const orderedCandidates: Array<Pick<GuidedQueueItem, 'playerId' | 'settled'>> = []
  if (currentIdx >= 0) {
    for (let offset = 1; offset < queue.length; offset += 1) {
      orderedCandidates.push(queue[(currentIdx + offset) % queue.length]!)
    }
  } else {
    for (const q of queue) {
      orderedCandidates.push(q)
    }
  }

  const unsettled = orderedCandidates.filter((q) => !q.settled)
  if (unsettled.length === 0) return null

  const seatedFirst = unsettled.find(
    (q) => occupancyByPlayerId?.[q.playerId]?.isSeated !== false,
  )
  return seatedFirst ? seatedFirst.playerId : unsettled[0]!.playerId
}

function cleanRoleKeySimple(raw: string | undefined): string {
  return (raw ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '')
}

function resolveNight1Participants(match: Match, locale: AppLocale) {
  const players = derivePlayerTimeline(match).latestPlayers
  const roles = match.script.roles
  const roleById = new Map(roles.map((r) => [r.id, r]))
  const ordered = players.slice().sort((a, b) => a.seatIndex - b.seatIndex)

  let nonTravelerCount = 0
  let hasLilMonsta = false
  let hasPoppyGrower = false
  let hasMagician = false
  const minions: EffectivePlayer[] = []
  const demons: EffectivePlayer[] = []

  for (const p of ordered) {
    const trueRole = resolveSeatRoles(p, roleById, locale).trueRole
    const trueKey = cleanRoleKeySimple(trueRole?.id)
    const faction =
      trueRole?.faction && trueRole.faction !== 'unknown'
        ? trueRole.faction
        : trueRole
          ? lookupWikiRole(trueRole, 'zh-CN')?.faction
          : undefined

    if (faction !== 'traveler') nonTravelerCount += 1
    if (trueKey === 'lilmonsta') hasLilMonsta = true
    if (trueKey === 'poppygrower') hasPoppyGrower = true
    if (trueKey === 'magician') hasMagician = true

    if (faction === 'minion' && trueKey !== 'marionette') {
      minions.push(p)
    } else if (faction === 'demon') {
      demons.push(p)
    }
  }

  const bluffRoleIds = readMatchDemonBluffs(match).filter((id) =>
    roleById.has(id),
  )
  const bluffRoleNames = bluffRoleIds.map((id) =>
    localizeRoleName(roleById.get(id)!, locale),
  )

  return {
    players: ordered,
    roles,
    roleById,
    nonTravelerCount,
    hasLilMonsta,
    hasPoppyGrower,
    hasMagician,
    minions,
    demons,
    bluffRoleIds,
    bluffRoleNames,
  }
}

/**
 * Compose canonical `LiveBridgeEventInput` for a Night 1 setup action
 * (`'bluffs'`, `'minion_info'`, or `'demon_info'`) using `@#<playerId>` & `@@<roleId>` tokens.
 */
export function composeNight1SetupLogInput(
  match: Match,
  setupKind: 'bluffs' | 'minion_info' | 'demon_info',
  locale: AppLocale = getCurrentLocale(),
): LiveBridgeEventInput | null {
  const isEn = locale === 'en'
  const sep = isEn ? ', ' : '、'
  const info = resolveNight1Participants(match, locale)

  if (setupKind === 'bluffs') {
    const text = composeDemonBluffsSetupSnippet(
      info.bluffRoleIds,
      info.roles,
      locale,
    )
    if (!text) return null
    return {
      typeId: 'custom',
      text,
      ...(info.demons.length > 0
        ? { targetPlayerIds: info.demons.map((d) => d.id) }
        : {}),
      payload: {
        liveBridge: {
          kind: 'night1_setup',
          setupKind: 'bluffs',
        },
      },
    }
  }

  if (setupKind === 'minion_info') {
    if (info.minions.length === 0) return null
    const minionTokens = info.minions.map((m) => playerMentionToken(m.id))
    const demonTokens = info.demons.map((d) => playerMentionToken(d.id))
    const demonPart =
      demonTokens.length > 0
        ? demonTokens.join(sep)
        : isEn
          ? 'the Demon'
          : '恶魔'
    const text = isEn
      ? `${minionTokens.join(sep)} learned the Demon is ${demonPart}${
          info.minions.length > 1
            ? ` (Minions: ${minionTokens.join(sep)})`
            : ''
        }.`
      : `${minionTokens.join(sep)}得知了恶魔是${demonPart}${
          info.minions.length > 1
            ? `（同伙爪牙：${minionTokens.join(sep)}）`
            : ''
        }。`
    return {
      typeId: 'ability',
      text,
      actorPlayerIds: info.minions.map((m) => m.id),
      ...(info.demons.length > 0
        ? { targetPlayerIds: info.demons.map((d) => d.id) }
        : {}),
      payload: {
        logIcons: ['learn'],
        liveBridge: {
          kind: 'night1_setup',
          setupKind: 'minion_info',
        },
      },
    }
  }

  // demon_info
  if (info.demons.length === 0) return null
  const demonTokens = info.demons.map((d) => playerMentionToken(d.id))
  const minionTokens = info.minions.map((m) => playerMentionToken(m.id))
  const bluffTokens = info.bluffRoleIds.map((id) => `@@${id}`)
  const minionPart =
    minionTokens.length > 0
      ? minionTokens.join(sep)
      : isEn
        ? 'no Minions'
        : '无'
  const text = isEn
    ? `${demonTokens.join(sep)} learned Minions: ${minionPart}${
        bluffTokens.length > 0
          ? `; Demon bluffs: ${bluffTokens.join(sep)}`
          : ''
      }.`
    : `${demonTokens.join(sep)}得知了爪牙是${minionPart}${
        bluffTokens.length > 0 ? `，恶魔伪装：${bluffTokens.join(sep)}` : ''
      }。`
  return {
    typeId: 'ability',
    text,
    actorPlayerIds: info.demons.map((d) => d.id),
    ...(info.minions.length > 0
      ? { targetPlayerIds: info.minions.map((m) => m.id) }
      : {}),
    payload: {
      logIcons: ['learn'],
      liveBridge: {
        kind: 'night1_setup',
        setupKind: 'demon_info',
      },
    },
  }
}

/**
 * Build Night 1 setup quick actions (`bluffs`, `minion_info`, `demon_info`)
 * with recipients, chat text, readable log preview, `alreadyLogged` flags, and
 * Lil' Monsta / Poppy Grower / Magician warnings.
 */
export function buildNight1SetupActions(
  match: Match,
  phase: Phase,
  occupancyByPlayerId?: Readonly<Record<string, BridgeSeatOccupancyEntry>>,
  locale: AppLocale = getCurrentLocale(),
): HudNight1SetupAction[] {
  if (phase.kind !== 'night' || phase.index !== 1) return []

  const isEn = locale === 'en'
  const info = resolveNight1Participants(match, locale)
  const actions: HudNight1SetupAction[] = []

  const toRecipients = (list: readonly EffectivePlayer[]) =>
    list.map((p) => ({
      playerId: p.id,
      seatIndex: p.seatIndex,
      playerName: p.name,
      isSeated: occupancyByPlayerId?.[p.id]?.isSeated ?? true,
    }))

  const warnings: string[] = []
  if (info.hasPoppyGrower) {
    warnings.push(
      isEn
        ? 'Poppy Grower in play: Minions & Demon do not learn each other'
        : '场上有罂粟种植者：爪牙与恶魔首夜互不相认',
    )
  }
  if (info.hasMagician) {
    warnings.push(
      isEn
        ? 'Magician in play: include the Magician in Demon/Minion info'
        : '场上有魔术师：请将魔术师混入爪牙/恶魔名单',
    )
  }
  const warningText = warnings.length > 0 ? warnings.join(isEn ? '; ' : '；') : undefined

  // 1. Demon bluffs
  if (info.bluffRoleIds.length > 0) {
    const logInput = composeNight1SetupLogInput(match, 'bluffs', locale)
    const logPreviewText = logInput
      ? formatReadableHudLogPreview(
          logInput.text,
          info.players,
          info.roles,
          locale,
        )
      : ''
    const alreadyLogged = match.events.some((ev) => {
      const lb = ev.payload?.liveBridge as Record<string, unknown> | undefined
      return (
        lb?.setupKind === 'bluffs' ||
        /恶魔伪装|Demon bluffs/i.test(ev.text ?? '')
      )
    })
    actions.push({
      kind: 'bluffs',
      label: isEn ? 'Demon Bluffs' : '恶魔伪装',
      recipients: [],
      chatText: '',
      logPreviewText,
      alreadyLogged,
    })
  }

  // 2 & 3. Minion info & Demon info (non-traveler >= 7, skipped when Lil' Monsta is in play)
  if (info.nonTravelerCount >= 7 && !info.hasLilMonsta) {
    const demonSeatsText = formatDmSeats(info.demons, locale)
    const minionSeatsText = formatDmSeats(info.minions, locale)

    if (info.minions.length > 0) {
      const logInput = composeNight1SetupLogInput(match, 'minion_info', locale)
      const logPreviewText = logInput
        ? formatReadableHudLogPreview(
            logInput.text,
            info.players,
            info.roles,
            locale,
          )
        : ''
      const alreadyLogged = match.events.some((ev) => {
        const lb = ev.payload?.liveBridge as Record<string, unknown> | undefined
        return (
          lb?.setupKind === 'minion_info' ||
          /爪牙信息|得知了恶魔是|Minion Info|learned the Demon is/i.test(
            ev.text ?? '',
          )
        )
      })
      const demonListText =
        demonSeatsText || (isEn ? 'Unassigned' : '未指派')
      actions.push({
        kind: 'minion_info',
        label: isEn ? 'Minion Info' : '爪牙信息',
        recipients: toRecipients(info.minions),
        chatText: clampChatText(
          isEn
            ? `The Demon is ${demonListText}${
                info.minions.length > 1
                  ? `; Minions: ${minionSeatsText}`
                  : ''
              }`
            : `恶魔是${demonListText}${
                info.minions.length > 1
                  ? `，爪牙有${minionSeatsText}`
                  : ''
              }`,
        ),
        logPreviewText,
        alreadyLogged,
        ...(warningText ? { warning: warningText } : {}),
      })
    }

    if (info.demons.length > 0) {
      const logInput = composeNight1SetupLogInput(match, 'demon_info', locale)
      const logPreviewText = logInput
        ? formatReadableHudLogPreview(
            logInput.text,
            info.players,
            info.roles,
            locale,
          )
        : ''
      const alreadyLogged = match.events.some((ev) => {
        const lb = ev.payload?.liveBridge as Record<string, unknown> | undefined
        return (
          lb?.setupKind === 'demon_info' ||
          /恶魔信息|得知了爪牙是|Demon Info|learned Minions:/i.test(
            ev.text ?? '',
          )
        )
      })
      actions.push({
        kind: 'demon_info',
        label: isEn ? 'Demon Info' : '恶魔信息',
        recipients: toRecipients(info.demons),
        chatText: clampChatText(
          minionSeatsText
            ? isEn
              ? `Your Minions: ${minionSeatsText}`
              : `你的爪牙是${minionSeatsText}`
            : isEn
              ? 'You have no Minions'
              : '本局没有爪牙',
        ),
        logPreviewText,
        alreadyLogged,
        ...(warningText ? { warning: warningText } : {}),
      })
    }
  }

  return actions
}

/**
 * Build the ordered Guided Console queue for a Night / Day / Setup phase.
 *
 * - Night phases are ordered by `firstNightRank` / `otherNightRank`, respecting
 *   cognitive override (perceived role wakes), gained abilities, and `worksWhileDead`.
 * - Day phases include daytime / Storyteller-visit roles ordered by `seatIndex`.
 */
export function buildGuidedPhaseQueue(
  match: Match,
  phase: Phase,
  options: BuildGuidedQueueOptions = {},
): GuidedQueueItem[] {
  const locale = options.locale ?? getCurrentLocale()
  const players = options.players ?? derivePlayerTimeline(match).latestPlayers
  const liveStatusSync =
    options.liveStatusSync ?? deriveLivePlayerStatuses(match)
  const nightOrder =
    options.nightOrder ??
    computeTableNightOrderRanks(players, match.script.roles, match.script.meta)

  const sharedOpts: BuildGuidedQueueOptions = {
    ...options,
    players,
    liveStatusSync,
    nightOrder,
    locale,
  }

  const items: GuidedQueueItem[] = []
  for (const player of players) {
    const resolved = resolveSeatRoles(player, match.script.roles, locale)
    const candidateRoles: RoleDef[] = []
    if (resolved.mainRole) candidateRoles.push(resolved.mainRole)
    else if (resolved.trueRole) candidateRoles.push(resolved.trueRole)
    for (const g of player.gainedAbilities ?? []) {
      if (g.kind !== 'role') continue
      const found = match.script.roles.find((r) => r.id === g.roleId)
      if (found && !candidateRoles.some((r) => r.id === found.id)) {
        candidateRoles.push(found)
      }
    }
    if (candidateRoles.length === 0) continue

    const isDead = Boolean(liveStatusSync.byPlayerId.get(player.id)?.dead)
    let active = false
    let bestRank: number | undefined
    for (const role of candidateRoles) {
      const check = resolveRolePhaseActivity({
        role,
        phase,
        isDead,
        match,
        playerId: player.id,
        nightOrder,
      })
      if (check.active) {
        active = true
        if (
          check.nightRank !== undefined &&
          (bestRank === undefined || check.nightRank < bestRank)
        ) {
          bestRank = check.nightRank
        }
      }
    }
    if (!active) continue

    const item = buildGuidedItemForPlayer(match, phase, player, sharedOpts)
    items.push(
      bestRank !== undefined ? { ...item, nightRank: bestRank } : item,
    )
  }

  if (phase.kind === 'night') {
    items.sort(
      (a, b) =>
        (a.nightRank ?? 9999) - (b.nightRank ?? 9999) ||
        a.seatIndex - b.seatIndex,
    )
  } else {
    items.sort((a, b) => a.seatIndex - b.seatIndex)
  }

  return items
}

// ---------------------------------------------------------------------------
// Prompt Generation (<= 220 chars, never leaks cognitive override trueRole)
// ---------------------------------------------------------------------------

export function resolveGuidedPromptRecipientIds(
  item: Pick<GuidedQueueItem, 'roleId' | 'player'>,
  suggestion: AbilitySuggestion,
  players: readonly EffectivePlayer[],
  roles: readonly RoleDef[],
  locale: AppLocale = getCurrentLocale(),
): string[] | undefined {
  const override = resolveCuratedDmOverride(item.roleId, suggestion.id)
  if (!override?.promptRecipientPlayerIds) return undefined
  const ids = override.promptRecipientPlayerIds({
    locale,
    expectPlayerCount: 0,
    actor: item.player,
    allPlayers: players,
    roles,
  })
  return ids && ids.length > 0 ? ids : undefined
}

export function buildGuidedPromptMessage(
  item: Pick<GuidedQueueItem, 'roleName' | 'slotMetaByActionId'> & {
    roleId?: string
    role?: RoleDef
    player?: EffectivePlayer
  },
  suggestion: AbilitySuggestion,
  locale: AppLocale = getCurrentLocale(),
): string {
  const isEn = locale === 'en'
  const meta =
    item.slotMetaByActionId[suggestion.id] ??
    classifySuggestionSlotMeta(suggestion, locale)
  const action = suggestion.action

  const override = resolveCuratedDmOverride(item.roleId, suggestion.id)
  if (override?.prompt) {
    return clampChatText(
      override.prompt({
        locale,
        expectPlayerCount: meta.expectPlayerCount,
        ...(item.player ? { actor: item.player } : {}),
      }),
    )
  }

  if (suggestion.id === GUIDED_FREE_TEXT_ACTION_ID) {
    return clampChatText(
      isEn ? 'Please reply with your choice' : '请回复你的选择',
    )
  }

  const inferred = inferGenericDmPrompt({
    abilityText: item.role ? readRoleAbilityText(item.role) : '',
    actionKind: action.kind,
    expectPlayerCount: meta.expectPlayerCount,
    ...(meta.allowMultiTargets ? { allowMultiTargets: true } : {}),
    needsRole: meta.needsRole,
    needsNumber: meta.needsNumber,
    ...(action.kind === 'custom-quick-action' &&
    action.oncePerGame !== undefined
      ? { oncePerGame: action.oncePerGame }
      : {}),
    ...(action.kind === 'custom-quick-action' && action.isStatic !== undefined
      ? { isStatic: action.isStatic }
      : {}),
    isSetup:
      suggestion.timingOverride?.length === 1 &&
      suggestion.timingOverride[0] === 'setup',
    locale,
  })
  return inferred ? clampChatText(inferred) : ''
}

// ---------------------------------------------------------------------------
// Guided Reply Parser (Decline, Arabic + Chinese Numerals, Roles, Overwrite)
// ---------------------------------------------------------------------------

const DECLINE_RE =
  /(?:^|[\s，,。！!、])(?:不选|跳过|不用|不发动|放弃|都不选|不查|不刀|不毒|不换|不猜|pass|skip|none|no\s*one)(?:$|[\s，,。！!、了啦吧啊])/iu

const OVERWRITE_CUE_RE =
  /换|改|算了|不对|重新|改成|换成|重选|instead|change|actually|sorry|wait/iu

const CHINESE_DIGIT_VALUE: Record<string, number> = {
  一: 1,
  二: 2,
  两: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
  七: 7,
  八: 8,
  九: 9,
  十: 10,
}

const NON_SEAT_MEASURE_AFTER_ZH = new Set([
  '个',
  '名',
  '位',
  '次',
  '下',
  '天',
  '夜',
  '步',
  '对',
  '人',
  '条',
  '分',
  '起',
  '点',
  '句',
  '遍',
  '轮',
  '会',
  '会儿',
  '眼',
  '阵',
])

function parseChineseNumeral1To20(token: string): number | null {
  if (token === '二十') return 20
  if (token.length === 1) {
    return CHINESE_DIGIT_VALUE[token] ?? null
  }
  if (token.length === 2 && token[0] === '十') {
    const ones = CHINESE_DIGIT_VALUE[token[1]!]
    return ones && ones >= 1 && ones <= 9 ? 10 + ones : null
  }
  return null
}

function extractSeatPlayersFromGuidedReply(
  text: string,
  players: readonly EffectivePlayer[],
): EffectivePlayer[] {
  const hits: Array<{ pos: number; player: EffectivePlayer }> = []
  const seenPlayerIds = new Set<string>()
  const record = (pos: number, player: EffectivePlayer | undefined) => {
    if (!player || seenPlayerIds.has(player.id)) return
    seenPlayerIds.add(player.id)
    hits.push({ pos, player })
  }

  // 1. Arabic seat numbers (1..20) with optional # prefix or 号 suffix
  const arabicRe = /(?<![0-9])#?(\d{1,2})\s*号?(?![0-9])/g
  for (const m of text.matchAll(arabicRe)) {
    const num = Number(m[1])
    if (!Number.isInteger(num) || num < 1 || num > players.length) continue
    const seatPlayer = players.find((p) => p.seatIndex === num - 1)
    record(m.index ?? 0, seatPlayer)
  }

  // 2. Chinese seat numerals (一..二十), strictly guarding non-seat measure words
  const zhNumRe = /(二十|十[一二三四五六七八九]|[一二两三四五六七八九十])(\s*号)?/g
  for (const m of text.matchAll(zhNumRe)) {
    const rawNum = m[1]!
    const hasHao = Boolean(m[2])
    const startIdx = m.index ?? 0
    const endIdx = startIdx + m[0].length
    const nextChar = text[endIdx] ?? ''
    if (!hasHao) {
      if (NON_SEAT_MEASURE_AFTER_ZH.has(nextChar)) continue
      const prevChar = startIdx > 0 ? text[startIdx - 1]! : ''
      const validPrev =
        startIdx === 0 ||
        /[\s，,、和与及选查点毒杀刀保换改是给]/u.test(prevChar)
      if (!validPrev) continue
      // Avoid bare "一" / "两" without 号 unless immediately paired with separator/end
      if (
        (rawNum === '一' || rawNum === '两') &&
        nextChar &&
        !/[\s，,、和与及。！!]/u.test(nextChar)
      ) {
        continue
      }
    }
    const parsed = parseChineseNumeral1To20(rawNum)
    if (!parsed || parsed < 1 || parsed > players.length) continue
    const seatPlayer = players.find((p) => p.seatIndex === parsed - 1)
    record(startIdx, seatPlayer)
  }

  // 3. Explicit player names (longest-first)
  const lower = text.toLowerCase()
  const sortedNames = [...players].sort((a, b) => b.name.length - a.name.length)
  for (const p of sortedNames) {
    const cleanName = p.name.trim()
    if (cleanName.length < 2) continue
    const idx = lower.indexOf(cleanName.toLowerCase())
    if (idx >= 0) {
      record(idx, p)
    }
  }

  hits.sort((a, b) => a.pos - b.pos)
  return hits.map((h) => h.player)
}

function extractRoleFromGuidedReply(
  text: string,
  roles: readonly RoleDef[],
  locale: AppLocale,
): RoleDef | undefined {
  const trimmed = text.trim()
  if (!trimmed) return undefined
  const lower = trimmed.toLowerCase()

  const candidates: Array<{ token: string; role: RoleDef }> = []
  for (const r of roles) {
    const names = new Set<string>([
      r.name.trim(),
      localizeRoleName(r, 'zh-CN').trim(),
      localizeRoleName(r, 'en').trim(),
      localizeRoleName(r, locale).trim(),
    ])
    const wiki = lookupWikiRole(r, 'zh-CN')
    if (wiki) {
      names.add(wiki.name.trim())
      for (const alias of wiki.aliases ?? []) {
        if (alias.trim()) names.add(alias.trim())
      }
    }
    for (const token of names) {
      if (token.length >= 2) {
        candidates.push({ token, role: r })
      }
    }
  }

  // Longest token first so e.g. "小恶魔" beats "恶魔"
  candidates.sort((a, b) => b.token.length - a.token.length)
  for (const cand of candidates) {
    if (lower.includes(cand.token.toLowerCase())) {
      return cand.role
    }
  }
  return undefined
}

function extractYesNoFromGuidedReply(text: string): 'yes' | 'no' | undefined {
  const trimmed = text.trim().replace(/[。！!.]/g, '').trim()
  if (/^(?:是|有|对|yes|true)$/i.test(trimmed)) return 'yes'
  if (/^(?:否|无|没有|不是|错|no|false)$/i.test(trimmed)) return 'no'
  return undefined
}

function extractAlignmentFromGuidedReply(
  text: string,
): 'good' | 'evil' | undefined {
  if (/善良|好人|\bgood\b/i.test(text)) return 'good'
  if (/邪恶|坏人|\bevil\b/i.test(text)) return 'evil'
  return undefined
}

function extractNumberFromGuidedReply(text: string): string | undefined {
  const m = text.match(/(?<![0-9])(\d{1,2})(?![0-9])/)
  if (m?.[1] !== undefined) return m[1]
  const zh = text.match(/(二十|十[一二三四五六七八九]|[零一二两三四五六七八九十])/)
  if (zh?.[1]) {
    if (zh[1] === '零') return '0'
    const n = parseChineseNumeral1To20(zh[1])
    if (n !== null) return String(n)
  }
  return undefined
}

/**
 * Parse a player's chat reply against the active Guided Console slot schema.
 *
 * - Detects explicit decline (`不选`/`跳过`/`pass`...) -> `{ kind: 'decline' }`.
 * - Extracts 1-based seats (Arabic `1..20`, Chinese `一..二十`, player names),
 *   script/wiki roles, numbers, yes/no, alignment, or preset choices.
 * - Detects mind-change overwrite (`算了换 3 6`) cleanly.
 * - Never corrupts slots when the message is chatter or a rule question.
 */
export function parseGuidedPlayerReply(
  text: string,
  context: GuidedReplyParseContext,
): GuidedParsedReply {
  const locale = context.locale ?? getCurrentLocale()
  const isEn = locale === 'en'
  const trimmed = text.trim()
  if (!trimmed) {
    return { kind: 'chatter', rawText: text, reason: 'no_slots_matched' }
  }

  if (DECLINE_RE.test(trimmed)) {
    return {
      kind: 'decline',
      rawText: text,
      note: isEn ? 'Player declined' : '玩家放弃发动 / 不选',
    }
  }

  const { slotMeta, players, roles } = context

  if (slotMeta.archetype === 'free_text') {
    if (QUESTION_OR_RULE_VETO_RE.test(trimmed)) {
      return {
        kind: 'chatter',
        rawText: text,
        reason: 'question_or_rule_veto',
      }
    }
    return {
      kind: 'slots',
      rawText: text,
      overwrite: true,
      freeText: trimmed,
      parsedNote: isEn ? 'Captured text' : '已录入文本',
    }
  }

  const overwriteCue = OVERWRITE_CUE_RE.test(trimmed)
  let targetPlayerIds: string[] | undefined
  let roleId: string | undefined
  let yesNo: 'yes' | 'no' | undefined
  let numberValue: string | undefined
  let alignment: 'good' | 'evil' | undefined
  let choiceValue: string | undefined
  const notes: string[] = []

  if (slotMeta.expectPlayerCount > 0) {
    const matchedPlayers = extractSeatPlayersFromGuidedReply(trimmed, players)
    if (matchedPlayers.length > 0) {
      const capped = matchedPlayers.slice(
        0,
        Math.max(slotMeta.expectPlayerCount, matchedPlayers.length),
      )
      targetPlayerIds = capped.map((p) => p.id)
      notes.push(
        capped
          .map((p) =>
            isEn ? `#${p.seatIndex + 1} ${p.name}` : `${p.seatIndex + 1}号${p.name}`,
          )
          .join(isEn ? ', ' : '、'),
      )
    }
  }

  if (slotMeta.needsRole) {
    const role = extractRoleFromGuidedReply(trimmed, roles, locale)
    if (role) {
      roleId = role.id
      notes.push(`@${localizeRoleName(role, locale)}`)
    }
  }

  if (slotMeta.needsNumber && slotMeta.expectPlayerCount === 0) {
    const num = extractNumberFromGuidedReply(trimmed)
    if (num !== undefined) {
      numberValue = num
      notes.push(num)
    }
  }

  if (slotMeta.needsYesNo && slotMeta.expectPlayerCount === 0) {
    const yn = extractYesNoFromGuidedReply(trimmed)
    if (yn) {
      yesNo = yn
      notes.push(
        isEn ? (yn === 'yes' ? 'Yes' : 'No') : yn === 'yes' ? '是' : '否',
      )
    }
  }

  if (slotMeta.needsAlignment && slotMeta.expectPlayerCount === 0) {
    const al = extractAlignmentFromGuidedReply(trimmed)
    if (al) {
      alignment = al
      notes.push(
        isEn
          ? al === 'good'
            ? 'Good'
            : 'Evil'
          : al === 'good'
            ? '善良'
            : '邪恶',
      )
    }
  }

  if (slotMeta.choiceOptions && slotMeta.choiceOptions.length > 0) {
    const lower = trimmed.toLowerCase()
    const hit = slotMeta.choiceOptions.find((opt) =>
      lower.includes(opt.trim().toLowerCase()),
    )
    if (hit) {
      choiceValue = hit
      notes.push(hit)
    }
  }

  const extractedAny = Boolean(
    (targetPlayerIds && targetPlayerIds.length > 0) ||
      roleId ||
      yesNo ||
      numberValue !== undefined ||
      alignment ||
      choiceValue,
  )

  if (!extractedAny) {
    return {
      kind: 'chatter',
      rawText: text,
      reason: QUESTION_OR_RULE_VETO_RE.test(trimmed)
        ? 'question_or_rule_veto'
        : 'no_slots_matched',
    }
  }

  // If the message is clearly a rule question (e.g. "请问3号算不算邪恶？"), treat as chatter even if it mentioned a seat!
  if (QUESTION_OR_RULE_VETO_RE.test(trimmed)) {
    return {
      kind: 'chatter',
      rawText: text,
      reason: 'question_or_rule_veto',
    }
  }

  const overwrite =
    overwriteCue ||
    (targetPlayerIds !== undefined &&
      slotMeta.expectPlayerCount > 0 &&
      targetPlayerIds.length >= slotMeta.expectPlayerCount)

  return {
    kind: 'slots',
    rawText: text,
    overwrite,
    ...(targetPlayerIds ? { targetPlayerIds } : {}),
    ...(roleId ? { roleId } : {}),
    ...(yesNo ? { yesNo } : {}),
    ...(numberValue !== undefined ? { numberValue } : {}),
    ...(alignment ? { alignment } : {}),
    ...(choiceValue ? { choiceValue } : {}),
    parsedNote: isEn
      ? `Parsed: ${notes.join(' · ')}`
      : `已识别：${notes.join(' · ')}`,
  }
}

// ---------------------------------------------------------------------------
// Guided Action Output Composition (Exact Log Parity + Natural Player Reply)
// ---------------------------------------------------------------------------

function buildCustomTemplateValuesFromDraft(
  meta: GuidedActionSlotMeta,
  draft: GuidedActionDraft,
  context?: {
    roleId?: string
    suggestionId?: string
    branchId?: string
    selectedTargets?: readonly EffectivePlayer[]
    roles?: readonly RoleDef[]
  },
): Record<string, string | string[]> {
  const values: Record<string, string | string[]> = {}
  const slots = meta.templateSlots ?? []
  const effectiveRoleIds =
    draft.selectedRoleIds && draft.selectedRoleIds.length > 0
      ? draft.selectedRoleIds
      : draft.selectedRoleId
        ? [draft.selectedRoleId]
        : []
  let targetIdx = 0
  let roleIdx = 0
  for (const slot of slots) {
    if (slot.kind === 'target') {
      const pid = draft.selectedTargetIds[targetIdx]
      if (pid) values[slot.key] = pid
      targetIdx += 1
    } else if (slot.kind === 'players') {
      if (draft.selectedTargetIds.length > 0) {
        values[slot.key] = [...draft.selectedTargetIds]
      }
    } else if (slot.kind === 'role') {
      const rid = effectiveRoleIds[roleIdx]
      if (rid) values[slot.key] = rid
      roleIdx += 1
    } else if (slot.kind === 'number') {
      if (draft.numberValue.trim()) values[slot.key] = draft.numberValue.trim()
    } else if (slot.kind === 'choice') {
      if (draft.choiceValue.trim()) values[slot.key] = draft.choiceValue.trim()
    } else if (slot.kind === 'choices') {
      if (draft.choiceValue.trim()) values[slot.key] = [draft.choiceValue.trim()]
    } else if (slot.kind === 'text') {
      if (draft.freeText.trim()) values[slot.key] = draft.freeText.trim()
    }
  }

  // Barber swap: auto-fill swapped true roles when 2 targets are picked and roles were not overridden
  if (
    context?.roleId === 'barber' &&
    context.suggestionId === 'curated-barber-swap' &&
    context.branchId === 'swap' &&
    context.selectedTargets &&
    context.selectedTargets.length >= 2 &&
    context.roles
  ) {
    const t1 = context.selectedTargets[0]!
    const t2 = context.selectedTargets[1]!
    if (!values['role:1']) {
      const t2True = resolveSeatRoles(t2, context.roles).trueRole
      if (t2True) values['role:1'] = t2True.id
    }
    if (!values['role:2']) {
      const t1True = resolveSeatRoles(t1, context.roles).trueRole
      if (t1True) values['role:2'] = t1True.id
    }
  }

  return values
}

/**
 * Compose standard BOTC Replay Player log text (byte-for-byte identical to
 * `playerRecordActions.tsx` formatters), natural `playerReplyText` (<= 220 chars),
 * `LiveBridgeEventInput`, and `statusApply` patches for the active Guided draft.
 */
export function composeGuidedActionOutput(
  params: ComposeGuidedActionParams,
): GuidedActionOutput {
  const { match, phase, item, draft } = params
  const locale = params.locale ?? getCurrentLocale()
  const isEn = locale === 'en'
  const players = params.players ?? derivePlayerTimeline(match).latestPlayers
  const actorToken = playerMentionToken(item.playerId)
  const suggestion =
    item.suggestions.find((s) => s.id === draft.actionId) ??
    item.suggestions[0] ??
    makeFreeTextSuggestion(locale)
  const meta =
    item.slotMetaByActionId[suggestion.id] ??
    classifySuggestionSlotMeta(suggestion, locale)

  const selectedTargets = draft.selectedTargetIds
    .map((id) => players.find((p) => p.id === id))
    .filter((p): p is EffectivePlayer => Boolean(p))
  const targetTokens = selectedTargets.map((p) => playerMentionToken(p.id))
  const effectiveRoleIds =
    draft.selectedRoleIds && draft.selectedRoleIds.length > 0
      ? draft.selectedRoleIds
      : draft.selectedRoleId
        ? [draft.selectedRoleId]
        : []
  const selectedRoles = effectiveRoleIds
    .map((id) => match.script.roles.find((r) => r.id === id))
    .filter((r): r is RoleDef => Boolean(r))
  const roleTokens = selectedRoles.map((r) => formatRoleMentionToken(r, locale))
  const roleHumans = selectedRoles.map((r) => localizeRoleName(r, locale))
  const selectedRole = selectedRoles[0]
  const roleToken = roleTokens[0] ?? ''
  const roleHuman = roleHumans[0] ?? ''
  const sep = isEn ? ', ' : '、'
  const resolvedBranchId =
    meta.branchStepId && meta.branchLabelToId && draft.choiceValue
      ? (meta.branchLabelToId[draft.choiceValue] ?? '')
      : ''

  const statusApply: StatusPatch[] = []
  const logIcons: string[] = []
  const addIcon = (icon: string) => {
    if (!logIcons.includes(icon)) logIcons.push(icon)
  }

  let rawLog = ''
  let playerReplyText = ''
  let replyRecipientPlayerIds: string[] | undefined
  let replyMessages: RoleDmMessage[] | undefined
  let suggestAlsoSendReply: boolean | undefined
  let isFangGuJump = false
  let canCommit = false
  const targetIdsForEvent = selectedTargets.map((p) => p.id)

  // 1. Explicit decline
  if (draft.declined) {
    rawLog = pureComposeChooseSnippet(
      { actorName: actorToken, optionId: 'choose-no-one' },
      locale,
    )
    addIcon('choose')
    playerReplyText = formatDmAck(locale)
    canCommit = true
  } else if (suggestion.id === GUIDED_FREE_TEXT_ACTION_ID) {
    const clean = draft.freeText.trim()
    if (clean) {
      rawLog = pureComposeLearnSnippet(
        { actorName: actorToken, optionId: 'learn-custom', customText: clean },
        locale,
      )
      addIcon('custom')
      playerReplyText = clean
      canCommit = true
    }
  } else {
    const action = suggestion.action
    switch (action.kind) {
      case 'instant-snippet': {
        rawLog = action.buildSnippet(actorToken)
        addIcon(suggestion.icon)
        if (suggestion.icon === 'learn') {
          const cleaned = stripTextColorMarkup(rawLog)
            .replace(actorToken, '')
            .replace(/^\s*(?:得知了|得知|learned)\s*[：:]?\s*/i, '')
            .trim()
          playerReplyText = cleaned ? formatDmLearn(cleaned, locale) : ''
        } else {
          playerReplyText = ''
        }
        canCommit = true
        break
      }

      case 'choose-players': {
        const expected = Math.max(1, action.expectedCount ?? 1)
        const hasTargets = selectedTargets.length >= expected
        addIcon('choose')
        const choosePart = pureComposeChooseSnippet(
          {
            actorName: actorToken,
            optionId: 'choose-players',
            targetNames: targetTokens,
            ...(action.defaultNote ? { note: action.defaultNote } : {}),
          },
          locale,
        )
        rawLog = choosePart

        const fu = action.followUp
        if (!fu) {
          canCommit = hasTargets
          playerReplyText = hasTargets ? formatDmAck(locale) : ''
        } else if (fu.kind === 'learn-yes-no') {
          addIcon('learn')
          if (draft.yesNo) {
            const learnPart = pureComposeLearnSnippet(
              {
                actorName: '',
                optionId: 'learn-yes-no',
                yesNo: draft.yesNo,
              },
              locale,
            )
            rawLog = pureAppendRecordSnippet(choosePart, learnPart, locale)
            const ynWord = isEn
              ? draft.yesNo === 'yes'
                ? 'Yes'
                : 'No'
              : draft.yesNo === 'yes'
                ? '是'
                : '否'
            playerReplyText = formatDmLearn(ynWord, locale)
            canCommit = hasTargets
          }
        } else if (fu.kind === 'learn-number') {
          addIcon('learn')
          const numVal = draft.numberValue.trim()
          if (numVal) {
            const suffix = draft.numberSuffix.trim()
            const learnPart = pureComposeLearnSnippet(
              {
                actorName: '',
                optionId: 'learn-number',
                numberValue: numVal,
                ...(suffix ? { numberSuffix: suffix } : {}),
              },
              locale,
            )
            rawLog = pureAppendRecordSnippet(choosePart, learnPart, locale)
            playerReplyText = formatDmLearn(numVal, locale)
            canCommit = hasTargets
          }
        } else if (fu.kind === 'learn-role-of-chosen') {
          addIcon('learn')
          if (selectedRole && selectedTargets[0] && targetTokens[0]) {
            const learnPart = pureComposeLearnSnippet(
              {
                actorName: '',
                optionId: 'learn-player-is-role',
                targetNames: [targetTokens[0]],
                roleNames: [roleToken],
              },
              locale,
            )
            rawLog = pureAppendRecordSnippet(choosePart, learnPart, locale)
            const seat = formatDmSeat(selectedTargets[0].seatIndex, locale)
            playerReplyText = formatDmLearn(
              isEn ? `${seat} is ${roleHuman}` : `${seat}是${roleHuman}`,
              locale,
            )
            canCommit = hasTargets
          }
        } else if (fu.kind === 'learn-roles') {
          addIcon('learn')
          if (selectedRoles.length > 0) {
            const learnPart = pureComposeLearnSnippet(
              {
                actorName: '',
                optionId: 'learn-roles',
                roleNames: roleTokens,
                ...(fu.note ? { note: fu.note } : {}),
              },
              locale,
            )
            rawLog = pureAppendRecordSnippet(choosePart, learnPart, locale)
            playerReplyText = formatDmLearn(roleHumans.join(sep), locale)
            canCommit = hasTargets
          }
        } else if (fu.kind === 'learn-alignment') {
          addIcon('learn')
          if (draft.alignment) {
            const learnPart = pureComposeLearnSnippet(
              {
                actorName: '',
                optionId: 'learn-alignment',
                alignment: draft.alignment,
                targetNames: targetTokens.slice(0, 1),
              },
              locale,
            )
            rawLog = pureAppendRecordSnippet(choosePart, learnPart, locale)
            const alignWord = isEn
              ? draft.alignment === 'good'
                ? 'Good'
                : 'Evil'
              : draft.alignment === 'good'
                ? '善良'
                : '邪恶'
            playerReplyText = formatDmLearn(alignWord, locale)
            canCommit = hasTargets
          }
        } else if (fu.kind === 'target-poisoned') {
          addIcon('poison-drunk')
          if (hasTargets) {
            const eff = pureComposeStatusSnippet(
              targetTokens.join(isEn ? ', ' : '、'),
              'poisoned',
              locale,
            )
            rawLog = pureAppendRecordSnippet(choosePart, eff, locale)
            for (const t of selectedTargets) {
              statusApply.push({
                playerId: t.id,
                statusId: 'poisoned',
                op: 'add',
              })
            }
            playerReplyText = formatDmAck(locale)
            canCommit = true
          }
        } else if (fu.kind === 'target-drunk') {
          addIcon('poison-drunk')
          if (hasTargets) {
            const eff = pureComposeStatusSnippet(
              targetTokens.join(isEn ? ', ' : '、'),
              'drunk',
              locale,
            )
            rawLog = pureAppendRecordSnippet(choosePart, eff, locale)
            for (const t of selectedTargets) {
              statusApply.push({
                playerId: t.id,
                statusId: 'drunk',
                op: 'add',
              })
            }
            playerReplyText = formatDmAck(locale)
            canCommit = true
          }
        } else if (fu.kind === 'target-died') {
          addIcon('death-revive')
          if (hasTargets) {
            const eff = pureComposeDeathReviveSnippet(
              targetTokens.join(isEn ? ', ' : '、'),
              'died',
              locale,
            )
            rawLog = pureAppendRecordSnippet(choosePart, eff, locale)
            for (const t of selectedTargets) {
              statusApply.push({
                playerId: t.id,
                statusId: 'dead',
                op: 'add',
              })
            }
            playerReplyText = formatDmAck(locale)
            canCommit = true
          }
        } else if (fu.kind === 'fanggu-kill') {
          if (hasTargets) {
            const fgState = deriveGlobalFangGuJumpState(match, {
              upToPhaseId: phase.id,
            })
            const fgMode = resolveDefaultFangGuMode({
              targetIds: selectedTargets.map((t) => t.id),
              players,
              roles: match.script.roles,
              fangGuJumpUsed: fgState.used,
            })
            if (fgMode === 'jump' && selectedTargets[0] && targetTokens[0]) {
              isFangGuJump = true
              addIcon('role-change')
              addIcon('death-revive')
              rawLog = buildFangGuJumpSnippet({
                actorToken,
                targetToken: targetTokens[0],
                scriptRoles: match.script.roles,
                locale,
              })
              statusApply.push({
                playerId: item.playerId,
                statusId: 'dead',
                op: 'add',
              })
            } else {
              addIcon('death-revive')
              const eff = pureComposeDeathReviveSnippet(
                targetTokens.join(isEn ? ', ' : '、'),
                'died',
                locale,
              )
              rawLog = pureAppendRecordSnippet(choosePart, eff, locale)
              for (const t of selectedTargets) {
                statusApply.push({
                  playerId: t.id,
                  statusId: 'dead',
                  op: 'add',
                })
              }
            }
            playerReplyText = formatDmAck(locale)
            canCommit = true
          }
        } else if (fu.kind === 'target-revived') {
          addIcon('death-revive')
          if (hasTargets) {
            const eff = pureComposeDeathReviveSnippet(
              targetTokens.join(isEn ? ', ' : '、'),
              'revived',
              locale,
            )
            rawLog = pureAppendRecordSnippet(choosePart, eff, locale)
            for (const t of selectedTargets) {
              statusApply.push({
                playerId: t.id,
                statusId: 'alive',
                op: 'add',
              })
            }
            playerReplyText = formatDmAck(locale)
            canCommit = true
          }
        } else if (fu.kind === 'actor-died') {
          addIcon('death-revive')
          if (hasTargets) {
            const eff = pureComposeDeathReviveSnippet(
              actorToken,
              'died',
              locale,
            )
            rawLog = pureAppendRecordSnippet(choosePart, eff, locale)
            statusApply.push({
              playerId: item.playerId,
              statusId: 'dead',
              op: 'add',
            })
            playerReplyText = formatDmAck(locale)
            canCommit = true
          }
        } else if (fu.kind === 'custom-effect') {
          addIcon(fu.effectIcon)
          if (hasTargets) {
            const shouldApply =
              !fu.condition ||
              evaluateAbilityCondition(fu.condition, {
                selectedPlayers: selectedTargets,
                selectedRole,
                allPlayers: players,
                roles: match.script.roles,
                locale,
              }).status === 'met'
            if (shouldApply) {
              const eff = buildCustomEffectSnippet(fu, {
                actorToken,
                targetTokens,
                locale,
              })
              if (eff) {
                rawLog = pureAppendRecordSnippet(choosePart, eff, locale)
              }
            }
            playerReplyText = formatDmAck(locale)
            canCommit = true
          }
        }
        break
      }

      case 'choose-player-and-role': {
        addIcon('choose')
        const hasBoth = selectedTargets.length >= 1 && Boolean(selectedRole)
        const targetToken = targetTokens[0] ?? '?'
        const choosePart = pureComposeChooseSnippet(
          {
            actorName: actorToken,
            optionId: 'choose-player-and-role',
            targetNames: [targetToken],
            roleName: roleToken || '?',
          },
          locale,
        )
        rawLog = choosePart
        if (hasBoth && selectedTargets[0] && selectedRole) {
          const targetPlayer = selectedTargets[0]
          if (action.followUp === 'target-role-change') {
            const condEval = action.condition
              ? evaluateAbilityCondition(action.condition, {
                  selectedPlayers: [targetPlayer],
                  selectedRole,
                  allPlayers: players,
                  roles: match.script.roles,
                  locale,
                })
              : null
            if (!condEval || condEval.status === 'met') {
              addIcon('role-change')
              const eff = pureComposeRoleChangeSnippet(
                targetToken,
                roleToken,
                locale,
              )
              rawLog = pureAppendRecordSnippet(choosePart, eff, locale)
            }
          } else if (action.followUp === 'target-mad-about-role') {
            addIcon('mad')
            const eff = pureComposeMadAboutRoleSnippet(
              targetToken,
              roleToken,
              locale,
            )
            rawLog = pureAppendRecordSnippet(choosePart, eff, locale)
            statusApply.push({
              playerId: targetPlayer.id,
              statusId: 'mad',
              op: 'add',
            })
          } else if (action.followUp === 'actor-died-on-wrong-guess') {
            const condEval = action.condition
              ? evaluateAbilityCondition(action.condition, {
                  selectedPlayers: [targetPlayer],
                  selectedRole,
                  allPlayers: players,
                  roles: match.script.roles,
                  locale,
                })
              : null
            const targetTrueRole = resolveSeatRoles(
              targetPlayer,
              match.script.roles,
            ).trueRole
            const guessedWrong =
              condEval?.status === 'met' ||
              (condEval === null &&
                Boolean(targetTrueRole && targetTrueRole.id !== selectedRole.id))
            if (guessedWrong) {
              addIcon('death-revive')
              const eff = pureComposeDeathReviveSnippet(
                actorToken,
                'died',
                locale,
              )
              rawLog = pureAppendRecordSnippet(choosePart, eff, locale)
              statusApply.push({
                playerId: item.playerId,
                statusId: 'dead',
                op: 'add',
              })
            }
          }
          playerReplyText = formatDmAck(locale)
          canCommit = true
        }
        break
      }

      case 'choose-role': {
        addIcon('choose')
        if (selectedRole) {
          const choosePart = pureComposeChooseSnippet(
            {
              actorName: actorToken,
              optionId: 'choose-role',
              roleName: roleToken,
            },
            locale,
          )
          rawLog = choosePart
          if (action.gainAbilityAfter) {
            addIcon('gain-ability')
            const gainPart = pureComposeGainAbilitySnippet(
              actorToken,
              roleToken,
              locale,
            )
            rawLog = pureAppendRecordSnippet(rawLog, gainPart, locale)
          }
          if (action.inPlayFollowUp) {
            const condEval = action.condition
              ? evaluateAbilityCondition(action.condition, {
                  selectedRole,
                  allPlayers: players,
                  roles: match.script.roles,
                  locale,
                })
              : null
            const holderIds = condEval?.matchedPlayerIds ?? []
            if (condEval?.status === 'met' && holderIds.length > 0) {
              const holderTokens = holderIds.map(playerMentionToken)
              const holderStr = holderTokens.join(isEn ? ', ' : '、')
              if (action.inPlayFollowUp === 'holder-drunk') {
                addIcon('poison-drunk')
                rawLog = pureAppendRecordSnippet(
                  rawLog,
                  pureComposeStatusSnippet(holderStr, 'drunk', locale),
                  locale,
                )
                for (const hid of holderIds) {
                  statusApply.push({
                    playerId: hid,
                    statusId: 'drunk',
                    op: 'add',
                  })
                }
              } else if (action.inPlayFollowUp === 'holder-death') {
                addIcon('death-revive')
                rawLog = pureAppendRecordSnippet(
                  rawLog,
                  pureComposeDeathReviveSnippet(holderStr, 'died', locale),
                  locale,
                )
                for (const hid of holderIds) {
                  statusApply.push({
                    playerId: hid,
                    statusId: 'dead',
                    op: 'add',
                  })
                }
              } else if (action.inPlayFollowUp === 'holder-poison-and-death') {
                addIcon('poison-drunk')
                addIcon('death-revive')
                rawLog = pureAppendRecordSnippet(
                  rawLog,
                  pureComposeStatusSnippet(holderStr, 'poisoned', locale),
                  locale,
                )
                rawLog = pureAppendRecordSnippet(
                  rawLog,
                  pureComposeDeathReviveSnippet(holderStr, 'died', locale),
                  locale,
                )
                for (const hid of holderIds) {
                  statusApply.push(
                    { playerId: hid, statusId: 'poisoned', op: 'add' },
                    { playerId: hid, statusId: 'dead', op: 'add' },
                  )
                }
              }
            }
          }
          playerReplyText = formatDmAck(locale)
          canCommit = true
        }
        break
      }

      case 'learn-number': {
        addIcon('learn')
        const val = draft.numberValue.trim()
        const suffix = draft.numberSuffix.trim()
        if (val) {
          rawLog = pureComposeLearnSnippet(
            {
              actorName: actorToken,
              optionId: 'learn-number',
              numberValue: val,
              ...(suffix ? { numberSuffix: suffix } : {}),
            },
            locale,
          )
          playerReplyText = formatDmLearn(val, locale)
          canCommit = true
        }
        break
      }

      case 'learn-yes-no': {
        addIcon('learn')
        if (draft.yesNo) {
          rawLog = pureComposeLearnSnippet(
            {
              actorName: actorToken,
              optionId: 'learn-yes-no',
              yesNo: draft.yesNo,
              ...(action.defaultNote ? { note: action.defaultNote } : {}),
            },
            locale,
          )
          const ynWord = isEn
            ? draft.yesNo === 'yes'
              ? 'Yes'
              : 'No'
            : draft.yesNo === 'yes'
              ? '是'
              : '否'
          playerReplyText = formatDmLearn(ynWord, locale)
          canCommit = true
        }
        break
      }

      case 'learn-two-players-role': {
        addIcon('learn')
        if (selectedTargets.length >= 2 && selectedRole) {
          const p1 = selectedTargets[0]!
          const p2 = selectedTargets[1]!
          rawLog = pureComposeLearnSnippet(
            {
              actorName: actorToken,
              optionId: 'learn-two-players-role',
              targetNames: [
                playerMentionToken(p1.id),
                playerMentionToken(p2.id),
              ],
              roleNames: [roleToken],
            },
            locale,
          )
          const s1 = formatDmSeat(p1.seatIndex, locale)
          const s2 = formatDmSeat(p2.seatIndex, locale)
          playerReplyText = formatDmLearn(
            isEn
              ? `one of ${s1} or ${s2} is ${roleHuman}`
              : `${s1}和${s2}之一是${roleHuman}`,
            locale,
          )
          canCommit = true
        }
        break
      }

      case 'learn-player-is-role': {
        addIcon('learn')
        if (selectedTargets.length >= 1 && selectedRole) {
          const p1 = selectedTargets[0]!
          rawLog = pureComposeLearnSnippet(
            {
              actorName: actorToken,
              optionId: 'learn-player-is-role',
              targetNames: [playerMentionToken(p1.id)],
              roleNames: [roleToken],
            },
            locale,
          )
          const s1 = formatDmSeat(p1.seatIndex, locale)
          playerReplyText = formatDmLearn(
            isEn ? `${s1} is ${roleHuman}` : `${s1}是${roleHuman}`,
            locale,
          )
          canCommit = true
        }
        break
      }

      case 'learn-players': {
        addIcon('learn')
        const expected = Math.max(1, action.expectedCount ?? 1)
        if (selectedTargets.length >= expected) {
          rawLog = pureComposeLearnSnippet(
            {
              actorName: actorToken,
              optionId: 'learn-players',
              targetNames: targetTokens,
              ...(action.defaultNote ? { note: action.defaultNote } : {}),
            },
            locale,
          )
          playerReplyText = formatDmLearn(
            formatDmSeats(selectedTargets, locale),
            locale,
          )
          canCommit = true
        }
        break
      }

      case 'learn-roles': {
        addIcon('learn')
        if (selectedRoles.length > 0) {
          rawLog = pureComposeLearnSnippet(
            {
              actorName: actorToken,
              optionId: 'learn-roles',
              roleNames: roleTokens,
              ...(action.defaultNote ? { note: action.defaultNote } : {}),
            },
            locale,
          )
          playerReplyText = formatDmLearn(roleHumans.join(sep), locale)
          canCommit = true
        }
        break
      }

      case 'learn-alignment': {
        addIcon('learn')
        if (draft.alignment) {
          rawLog = pureComposeLearnSnippet(
            {
              actorName: actorToken,
              optionId: 'learn-alignment',
              alignment: draft.alignment,
              targetNames: targetTokens.slice(0, 1),
            },
            locale,
          )
          const alignWord = isEn
            ? draft.alignment === 'good'
              ? 'Good'
              : 'Evil'
            : draft.alignment === 'good'
              ? '善良'
              : '邪恶'
          playerReplyText = formatDmLearn(alignWord, locale)
          canCommit = true
        }
        break
      }

      case 'custom-quick-action': {
        addIcon(suggestion.icon)
        const pipelineInput = {
          template: action.template,
          ...(action.statusEffect ? { statusEffect: action.statusEffect } : {}),
          ...(action.steps ? { steps: action.steps } : {}),
        }
        const values = buildCustomTemplateValuesFromDraft(meta, draft, {
          roleId: item.roleId,
          suggestionId: suggestion.id,
          branchId: resolvedBranchId,
          selectedTargets,
          roles: match.script.roles,
        })
        const branchPicks: Record<string, string[]> = {}
        if (meta.branchStepId && resolvedBranchId) {
          branchPicks[meta.branchStepId] = [resolvedBranchId]
        }
        const complete = isCustomQuickActionPipelineComplete(
          pipelineInput,
          values,
          branchPicks,
          locale,
        )
        rawLog = renderCustomQuickActionPipeline(pipelineInput, {
          actorToken,
          values,
          branchPicks,
          roles: match.script.roles,
          locale,
          previewMode: !complete,
        })
        if (complete) {
          const patches = collectCustomQuickActionPipelineStatusEffects(
            pipelineInput,
            branchPicks,
            {
              values,
              actorPlayerIds: [item.playerId],
              locale,
              players,
              roles: match.script.roles,
            },
          )
          statusApply.push(...patches)
          canCommit = true
        }
        if (
          (suggestion.icon === 'choose' ||
            suggestion.icon === 'death-revive' ||
            suggestion.icon === 'poison-drunk') &&
          (meta.expectPlayerCount > 0 || meta.needsRole || meta.needsNumber)
        ) {
          playerReplyText = formatDmAck(locale)
        } else if (suggestion.icon === 'learn' && draft.freeText.trim()) {
          playerReplyText = formatDmLearn(draft.freeText.trim(), locale)
        } else if (action.isStatic && suggestion.icon !== 'learn') {
          playerReplyText = ''
        } else {
          const readable = formatReadableHudLogPreview(
            rawLog,
            players,
            match.script.roles,
            locale,
          ).trim()
          playerReplyText = readable || ''
        }
        break
      }

      case 'mad': {
        addIcon('mad')
        if (selectedRole) {
          rawLog = pureComposeMadAboutRoleSnippet(actorToken, roleToken, locale)
          statusApply.push({
            playerId: item.playerId,
            statusId: 'mad',
            op: 'add',
          })
          playerReplyText = formatDmMadness(roleHuman, locale)
          canCommit = true
        }
        break
      }

      case 'role-change': {
        addIcon('role-change')
        if (selectedRole) {
          rawLog = pureComposeRoleChangeSnippet(actorToken, roleToken, locale)
          playerReplyText = formatDmRoleChange(roleHuman, locale)
          canCommit = true
        }
        break
      }

      case 'gain-ability': {
        addIcon('gain-ability')
        if (selectedRole) {
          rawLog = pureComposeGainAbilitySnippet(actorToken, roleToken, locale)
          playerReplyText = formatDmGainAbility(roleHuman, locale)
          canCommit = true
        }
        break
      }
    }
  }

  if (!draft.declined) {
    const dmOverride = resolveCuratedDmOverride(item.roleId, suggestion.id)
    if (dmOverride?.reply) {
      const fangGuJumpUsed =
        suggestion.action.kind === 'choose-players' &&
        suggestion.action.followUp?.kind === 'fanggu-kill'
          ? deriveGlobalFangGuJumpState(match, { upToPhaseId: phase.id }).used
          : undefined
      const spec = dmOverride.reply({
        locale,
        actorPlayerId: item.playerId,
        actor: item.player,
        allPlayers: players,
        roles: match.script.roles,
        selectedTargets,
        selectedRoleId: effectiveRoleIds[0] ?? '',
        selectedRoleName: roleHuman,
        selectedRoleIds: effectiveRoleIds,
        selectedRoleNames: roleHumans,
        yesNo: draft.yesNo,
        numberValue: draft.numberValue.trim(),
        alignment: draft.alignment,
        freeText: draft.freeText.trim(),
        branchId: resolvedBranchId,
        ...(fangGuJumpUsed !== undefined ? { fangGuJumpUsed } : {}),
      })
      if (spec) {
        const nonEmptyMsgs = spec.messages
          ?.map((m) => ({ playerId: m.playerId, text: clampChatText(m.text) }))
          .filter((m) => m.text.length > 0)
        if (nonEmptyMsgs && nonEmptyMsgs.length > 0 && !draft.playerReplyEdited) {
          replyMessages = nonEmptyMsgs
          replyRecipientPlayerIds = nonEmptyMsgs.map((m) => m.playerId)
          playerReplyText =
            nonEmptyMsgs.length === 1
              ? nonEmptyMsgs[0]!.text
              : nonEmptyMsgs
                  .map((m) => {
                    const found = players.find((p) => p.id === m.playerId)
                    const label = found
                      ? formatHumanSeat(found, locale)
                      : m.playerId
                    return `[${label}] ${m.text}`
                  })
                  .join('\n')
        } else {
          playerReplyText = spec.text
          if (spec.recipientPlayerIds && spec.recipientPlayerIds.length > 0) {
            replyRecipientPlayerIds = spec.recipientPlayerIds
          }
        }
        if (spec.suggestAlsoSendReply !== undefined) {
          suggestAlsoSendReply = spec.suggestAlsoSendReply
        }
      }
    }
  }

  const effectiveAlsoSendReply = draft.alsoSendReplyEdited
    ? draft.alsoSendReply
    : (suggestAlsoSendReply ?? draft.alsoSendReply)

  const logText = rawLog ? pureFormatRecordFinalText(rawLog, true, locale) : ''
  const useMultiPreview = Boolean(
    replyMessages && replyMessages.length > 0 && !draft.playerReplyEdited,
  )
  const finalReplyText = useMultiPreview
    ? playerReplyText
    : clampChatText(
        draft.playerReplyEdited && draft.playerReplyText.trim()
          ? draft.playerReplyText
          : playerReplyText,
      )

  const eventInput: LiveBridgeEventInput = {
    typeId: 'ability',
    text: logText,
    actorPlayerIds: [item.playerId],
    ...(targetIdsForEvent.length > 0
      ? { targetPlayerIds: targetIdsForEvent }
      : {}),
    payload: {
      ...(logIcons.length > 0 ? { logIcons } : {}),
      ...(isFangGuJump ? { [FANG_GU_JUMP_PAYLOAD_KEY]: true } : {}),
      liveBridge: {
        kind: 'guided_console',
        phaseId: phase.id,
        actionId: suggestion.id,
        archetype: meta.archetype,
        ...(draft.declined ? { declined: true } : {}),
      },
    },
    ...(statusApply.length > 0 ? { statusApply } : {}),
  }

  return {
    logText,
    playerReplyText: finalReplyText,
    effectiveAlsoSendReply,
    ...(replyRecipientPlayerIds && replyRecipientPlayerIds.length > 0
      ? { replyRecipientPlayerIds }
      : {}),
    ...(replyMessages && replyMessages.length > 0 && !draft.playerReplyEdited
      ? { replyMessages }
      : {}),
    eventInput,
    statusApply,
    canCommit,
  }
}

// ---------------------------------------------------------------------------
// Duplicate Seat Diff Suppression (20s window)
// ---------------------------------------------------------------------------

/**
 * Returns `true` when every `statusApply` patch on a translated passive
 * `seat_state_diff` matches a recent Guided Console commit within `windowMs`.
 */
export function shouldSuppressDuplicateSeatDiff(
  diffInput: Pick<LiveBridgeEventInput, 'statusApply'>,
  recentCommits: readonly GuidedStatusCommitRecord[],
  nowMs: number,
  windowMs: number = DEFAULT_GUIDED_DEDUPE_WINDOW_MS,
): boolean {
  const patches = diffInput.statusApply
  if (!patches || patches.length === 0) return false

  const activeRecent = recentCommits.filter(
    (rec) => nowMs - rec.committedAtMs >= 0 && nowMs - rec.committedAtMs <= windowMs,
  )
  if (activeRecent.length === 0) return false

  return patches.every((patch) =>
    activeRecent.some((rec) =>
      rec.patches.some(
        (committed) =>
          committed.playerId === patch.playerId &&
          committed.statusId === patch.statusId &&
          committed.op === patch.op,
      ),
    ),
  )
}

// ---------------------------------------------------------------------------
// Draft Initialization, Truth Prefill, and HUD Sync State Builder
// ---------------------------------------------------------------------------

export function createInitialGuidedDraft(
  item: GuidedQueueItem,
  locale: AppLocale = getCurrentLocale(),
  actionId?: string,
): GuidedActionDraft {
  const resolvedActionId =
    actionId && item.slotMetaByActionId[actionId]
      ? actionId
      : item.defaultActionId
  const suggestion =
    item.suggestions.find((s) => s.id === resolvedActionId) ??
    item.suggestions[0] ??
    makeFreeTextSuggestion(locale)
  const meta =
    item.slotMetaByActionId[suggestion.id] ??
    classifySuggestionSlotMeta(suggestion, locale)
  const prefillTarget =
    suggestion.action.kind === 'learn-player-is-role' &&
    suggestion.action.prefillTargetPlayerId
      ? [suggestion.action.prefillTargetPlayerId]
      : []

  return {
    playerId: item.playerId,
    actionId: suggestion.id,
    promptText: buildGuidedPromptMessage(item, suggestion, locale),
    promptSent: false,
    waitingForReply: false,
    selectedTargetIds: prefillTarget,
    selectedRoleId: '',
    yesNo: '',
    numberValue: '',
    numberSuffix: meta.suggestedNumberSuffix ?? '',
    alignment: '',
    choiceValue: '',
    freeText: '',
    declined: false,
    alsoSendReply: (() => {
      const dmOverride = resolveCuratedDmOverride(item.roleId, suggestion.id)
      if (dmOverride?.defaultAlsoSendReply !== undefined) {
        return dmOverride.defaultAlsoSendReply
      }
      return (
        meta.archetype === 'bidirectional_qa' ||
        (meta.archetype === 'one_way_info' &&
          suggestion.action.kind !== 'instant-snippet')
      )
    })(),
    playerReplyText: '',
    playerReplyEdited: false,
    transcript: [],
  }
}

export function formatTruthPrefillLabel(
  prefill: TruthPrefillPayload | undefined,
  roles: readonly RoleDef[],
  players: readonly EffectivePlayer[],
  locale: AppLocale = getCurrentLocale(),
): string | undefined {
  if (!prefill) return undefined
  const isEn = locale === 'en'
  switch (prefill.kind) {
    case 'number':
      return isEn
        ? `Use ${prefill.value}${prefill.suffix ? ` ${prefill.suffix}` : ''}`
        : `填入 ${prefill.value}${prefill.suffix ?? ''}`
    case 'yes-no':
      return isEn
        ? `Use "${prefill.yesNo === 'yes' ? 'Yes' : 'No'}"`
        : `填入「${prefill.yesNo === 'yes' ? '是' : '否'}」`
    case 'player-and-role': {
      const p = players.find((x) => x.id === prefill.playerId)
      const r = roles.find((x) => x.id === prefill.roleId)
      const pLabel = p ? formatHumanSeat(p, locale) : prefill.playerId
      const rLabel = r ? localizeRoleName(r, locale) : prefill.roleId
      return isEn
        ? `Use ${pLabel} = ${rLabel}`
        : `填入 ${pLabel} = ${rLabel}`
    }
    case 'alignment':
      return isEn
        ? `Use ${prefill.alignment === 'good' ? 'Good' : 'Evil'}`
        : `填入${prefill.alignment === 'good' ? '善良' : '邪恶'}`
    case 'roles': {
      const first = prefill.roleIds[0]
      if (!first) return undefined
      const r = roles.find((x) => x.id === first)
      const rLabel = r ? localizeRoleName(r, locale) : first
      return isEn ? `Use ${rLabel}` : `填入 ${rLabel}`
    }
    case 'players': {
      const labels = prefill.playerIds
        .map((id) => players.find((x) => x.id === id))
        .filter((p): p is EffectivePlayer => Boolean(p))
        .map((p) => formatHumanSeat(p, locale))
      if (labels.length === 0) return undefined
      return isEn
        ? `Use ${labels.join(', ')}`
        : `填入 ${labels.join('、')}`
    }
  }
}

export function applyTruthPrefillToDraft(
  draft: GuidedActionDraft,
  truthHint: AbilityTruthHint | null | undefined,
): GuidedActionDraft {
  const prefill = truthHint?.prefill
  if (!prefill) return draft
  switch (prefill.kind) {
    case 'number':
      return {
        ...draft,
        declined: false,
        numberValue: prefill.value,
        ...(prefill.suffix !== undefined ? { numberSuffix: prefill.suffix } : {}),
        playerReplyEdited: false,
      }
    case 'yes-no':
      return {
        ...draft,
        declined: false,
        yesNo: prefill.yesNo,
        playerReplyEdited: false,
      }
    case 'player-and-role':
      return {
        ...draft,
        declined: false,
        selectedTargetIds: [prefill.playerId],
        selectedRoleId: prefill.roleId,
        playerReplyEdited: false,
      }
    case 'alignment':
      return {
        ...draft,
        declined: false,
        alignment: prefill.alignment,
        ...(prefill.targetPlayerId
          ? { selectedTargetIds: [prefill.targetPlayerId] }
          : {}),
        playerReplyEdited: false,
      }
    case 'roles':
      return {
        ...draft,
        declined: false,
        selectedRoleId: prefill.roleIds[0] ?? draft.selectedRoleId,
        selectedRoleIds: [...prefill.roleIds],
        playerReplyEdited: false,
      }
    case 'players':
      return {
        ...draft,
        declined: false,
        selectedTargetIds: [...prefill.playerIds],
        playerReplyEdited: false,
      }
  }
}

export interface BuildGuidedHudSyncStateParams {
  match: Match
  phase: Phase
  queue: readonly GuidedQueueItem[]
  activeItem: GuidedQueueItem | null
  activeDraft: GuidedActionDraft | null
  connected: boolean
  directConnected: boolean
  passivePendingCount?: number
  syncMode?: LiveBridgeSyncMode
  seatOccupancyByPlayerId?: Readonly<Record<string, BridgeSeatOccupancyEntry>>
  syncReviewItems?: readonly BridgeSyncReviewItem[]
  passiveChatCards?: readonly BridgePendingCard[]
  missingNightInfoCards?: readonly BridgeMissingInfoCard[]
  unsavedScriptName?: string | null
  waitingPlayerIds?: ReadonlySet<string>
  players?: readonly EffectivePlayer[]
  liveStatusSync?: PlayerStatusSyncResult
  locale?: AppLocale
  updatedAt?: string
}

const HUD_PLAYER_MENTION_RE = /@#([A-Za-z0-9_-]+)/g
const HUD_ROLE_ID_MENTION_RE = /@@([A-Za-z0-9_-]+)/g
const HUD_QUICK_SEAT_MENTION_RE = /@(\d{1,2})号/g

/**
 * Convert readable quick-inserted HUD seat mentions like `@1号阿明` or `@1号`
 * into canonical `playerMentionToken(player.id)` (`@#<playerId>`), leaving
 * unmatched tokens and existing `@#player-...` mentions completely untouched.
 */
export function resolveHudQuickMentions(
  rawText: string,
  players: readonly Player[],
): string {
  if (!rawText || !rawText.includes('@') || players.length === 0) {
    return rawText
  }
  const bySeatIndex = new Map<number, Player>()
  for (const p of players) {
    bySeatIndex.set(p.seatIndex, p)
  }

  let out = ''
  let lastIndex = 0
  HUD_QUICK_SEAT_MENTION_RE.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = HUD_QUICK_SEAT_MENTION_RE.exec(rawText)) !== null) {
    const start = match.index
    const seatNum = Number(match[1])
    if (!Number.isInteger(seatNum) || seatNum < 1) {
      continue
    }
    const player = bySeatIndex.get(seatNum - 1)
    if (!player) {
      continue
    }
    let end = start + match[0].length
    const playerName = player.name.trim()
    if (playerName) {
      const rest = rawText.slice(end)
      if (rest.toLowerCase().startsWith(playerName.toLowerCase())) {
        end += playerName.length
      }
    }
    out += rawText.slice(lastIndex, start) + playerMentionToken(player.id)
    lastIndex = end
    HUD_QUICK_SEAT_MENTION_RE.lastIndex = end
  }
  if (lastIndex === 0) return rawText
  out += rawText.slice(lastIndex)
  return out
}

/**
 * Format raw Folio log text (containing `@#<playerId>` mention tokens and optional
 * `[#RRGGBB|...]` color wrappers) into human-readable preview text for the
 * Floating HUD and Side Panel, without altering committed timeline log text.
 */
export function formatReadableHudLogPreview(
  rawText: string,
  players: readonly EffectivePlayer[],
  roles: readonly RoleDef[],
  locale: AppLocale = getCurrentLocale(),
): string {
  if (!rawText) return ''
  let text = stripTextColorMarkup(rawText)
  if (text.includes('@#')) {
    const playerById = new Map(players.map((p) => [p.id, p]))
    text = text.replace(HUD_PLAYER_MENTION_RE, (full, playerId: string) => {
      const player = playerById.get(playerId)
      if (!player) return full
      const resolved = resolveSeatRoles(player, roles, locale)
      const perceived = resolved.mainRole ?? resolved.trueRole
      const roleLabel = perceived ? localizeRoleName(perceived, locale) : ''
      return roleLabel ? `${player.name}(${roleLabel})` : player.name
    })
  }
  if (text.includes('@@')) {
    const roleById = new Map(roles.map((r) => [r.id, r]))
    text = text.replace(HUD_ROLE_ID_MENTION_RE, (full, roleId: string) => {
      const role = roleById.get(roleId)
      return role ? localizeRoleName(role, locale) : full
    })
  }
  return text
}

/**
 * Construct a compact, wire-ready `GuidedHudSyncState` (`version: 1`)
 * for syncing to Floating HUD (`botcgrimoire.top`) and Chrome/Edge Side Panel.
 */
export function buildGuidedHudSyncState(
  params: BuildGuidedHudSyncStateParams,
): GuidedHudSyncState {
  const {
    match,
    phase,
    queue,
    activeItem,
    activeDraft,
    connected,
    directConnected,
  } = params
  const locale = params.locale ?? getCurrentLocale()
  const isEn = locale === 'en'
  const timeline = derivePlayerTimeline(match)
  const players = params.players ?? timeline.latestPlayers
  const liveStatusSync =
    params.liveStatusSync ?? deriveLivePlayerStatuses(match)
  const waitingSet = params.waitingPlayerIds ?? new Set<string>()
  const occupancyByPlayerId = params.seatOccupancyByPlayerId
  const syncMode: LiveBridgeSyncMode = params.syncMode ?? 'live_recording'

  const extractSeatStatuses = (playerId: string): HudSeatStatusFlag[] => {
    const st = liveStatusSync.byPlayerId.get(playerId)
    if (!st) return []
    const flags: HudSeatStatusFlag[] = []
    if (st.conditions.includes('poisoned')) flags.push('poisoned')
    if (st.conditions.includes('drunk')) flags.push('drunk')
    if (st.conditions.includes('mad')) flags.push('mad')
    if (st.dead) flags.push('dead')
    return flags
  }

  const queueEntries: GuidedHudQueueEntry[] = queue.map((item) => {
    const occ = occupancyByPlayerId?.[item.playerId]
    const statuses = extractSeatStatuses(item.playerId)
    return {
      playerId: item.playerId,
      seatIndex: item.seatIndex,
      playerName: item.playerName,
      roleId: item.roleId,
      roleName: item.roleName,
      ...(item.trueRoleName ? { trueRoleName: item.trueRoleName } : {}),
      ...(item.nightRank !== undefined ? { nightRank: item.nightRank } : {}),
      settled: item.settled,
      isDead: item.isDead,
      isImpaired: item.isImpaired,
      archetype: item.archetype,
      waitingForReply:
        waitingSet.has(item.playerId) ||
        Boolean(
          activeDraft?.playerId === item.playerId && activeDraft.waitingForReply,
        ),
      ...(occ !== undefined ? { isSeated: occ.isSeated } : {}),
      ...(statuses.length > 0 ? { statuses } : {}),
    }
  })

  const seats = [...players]
    .sort((a, b) => a.seatIndex - b.seatIndex)
    .map((p) => {
      const resolved = resolveSeatRoles(p, match.script.roles, locale)
      const rName = resolved.mainRole
        ? localizeRoleName(resolved.mainRole, locale)
        : undefined
      const occ = occupancyByPlayerId?.[p.id]
      const statuses = extractSeatStatuses(p.id)
      return {
        id: p.id,
        seatIndex: p.seatIndex,
        name: p.name,
        ...(rName ? { roleName: rName } : {}),
        isDead: Boolean(liveStatusSync.byPlayerId.get(p.id)?.dead),
        ...(occ !== undefined ? { isSeated: occ.isSeated } : {}),
        ...(statuses.length > 0 ? { statuses } : {}),
      }
    })

  const roles = match.script.roles.map((r) => ({
    id: r.id,
    name: localizeRoleName(r, locale),
    faction: r.faction,
  }))

  let active: GuidedHudActiveDraft | null = null
  if (activeItem && activeDraft) {
    const suggestion =
      activeItem.suggestions.find((s) => s.id === activeDraft.actionId) ??
      activeItem.suggestions[0] ??
      makeFreeTextSuggestion(locale)
    const meta =
      activeItem.slotMetaByActionId[suggestion.id] ??
      classifySuggestionSlotMeta(suggestion, locale)
    const output = composeGuidedActionOutput({
      match,
      phase,
      item: activeItem,
      draft: activeDraft,
      players,
      liveStatusSync,
      locale,
    })

    const dynamicTruth =
      activeItem.roleId === '__unassigned__'
        ? null
        : computeRoleTruthHint(
            {
              match,
              phase,
              actorPlayer: activeItem.player,
              actorRole: activeItem.role,
              allPlayers: players,
              liveStatusSync,
              ...(activeDraft.selectedTargetIds.length > 0
                ? { selectedTargetIds: activeDraft.selectedTargetIds }
                : {}),
              locale,
            },
            locale,
          )

    const truthPrefillLabel = formatTruthPrefillLabel(
      dynamicTruth?.prefill,
      match.script.roles,
      players,
      locale,
    )

    const activeOcc = occupancyByPlayerId?.[activeItem.playerId]
    const promptRecIds = resolveGuidedPromptRecipientIds(
      activeItem,
      suggestion,
      players,
      match.script.roles,
      locale,
    )
    const isCrossSeatPromptRecipient = Boolean(
      promptRecIds &&
        promptRecIds.length > 0 &&
        !(
          promptRecIds.length === 1 &&
          promptRecIds[0] === activeItem.playerId
        ),
    )
    const promptRecipientLabel = isCrossSeatPromptRecipient
      ? promptRecIds!
          .map((id) => players.find((p) => p.id === id))
          .filter((p): p is EffectivePlayer => Boolean(p))
          .map((p) => formatHumanSeat(p, locale))
          .join(isEn ? ', ' : '、') || undefined
      : undefined
    const promptRecipientSeated = isCrossSeatPromptRecipient
      ? promptRecIds!.some(
          (id) => occupancyByPlayerId?.[id]?.isSeated !== false,
        )
      : undefined

    const recipientIds = output.replyRecipientPlayerIds
    const isCrossSeatRecipient = Boolean(
      recipientIds &&
        recipientIds.length > 0 &&
        !(recipientIds.length === 1 && recipientIds[0] === activeItem.playerId),
    )
    const replyRecipientLabel = isCrossSeatRecipient
      ? recipientIds!
          .map((id) => players.find((p) => p.id === id))
          .filter((p): p is EffectivePlayer => Boolean(p))
          .map((p) => formatHumanSeat(p, locale))
          .join(isEn ? ', ' : '、') || undefined
      : undefined
    const replyRecipientSeated = isCrossSeatRecipient
      ? recipientIds!.some(
          (id) => occupancyByPlayerId?.[id]?.isSeated !== false,
        )
      : undefined
    active = {
      playerId: activeItem.playerId,
      seatIndex: activeItem.seatIndex,
      playerName: activeItem.playerName,
      roleName: activeItem.roleName,
      ...(activeItem.trueRoleName
        ? { trueRoleName: activeItem.trueRoleName }
        : {}),
      ...(activeOcc !== undefined ? { isSeated: activeOcc.isSeated } : {}),
      archetype: meta.archetype,
      actionId: suggestion.id,
      actionLabel: suggestion.label,
      actions: activeItem.suggestions.map((s) => ({ id: s.id, label: s.label })),
      promptText: activeDraft.promptText,
      promptSent: activeDraft.promptSent,
      ...(promptRecipientLabel ? { promptRecipientLabel } : {}),
      ...(promptRecipientSeated !== undefined ? { promptRecipientSeated } : {}),
      waitingForReply: activeDraft.waitingForReply,
      expectPlayerCount: meta.expectPlayerCount,
      ...(meta.allowMultiTargets ? { allowMultiTargets: true } : {}),
      needsRole: meta.needsRole,
      ...(meta.allowMultiRoles ? { allowMultiRoles: true } : {}),
      needsYesNo: meta.needsYesNo,
      needsNumber: meta.needsNumber,
      needsAlignment: meta.needsAlignment,
      ...(meta.needsText ? { needsText: true } : {}),
      ...(meta.choiceOptions ? { choiceOptions: [...meta.choiceOptions] } : {}),
      selectedTargetIds: [...activeDraft.selectedTargetIds],
      selectedRoleId: activeDraft.selectedRoleId,
      ...(activeDraft.selectedRoleIds
        ? { selectedRoleIds: [...activeDraft.selectedRoleIds] }
        : activeDraft.selectedRoleId
          ? { selectedRoleIds: [activeDraft.selectedRoleId] }
          : { selectedRoleIds: [] }),
      yesNo: activeDraft.yesNo,
      numberValue: activeDraft.numberValue,
      numberSuffix: activeDraft.numberSuffix,
      alignment: activeDraft.alignment,
      choiceValue: activeDraft.choiceValue,
      freeText: activeDraft.freeText,
      declined: activeDraft.declined,
      alsoSendReply: output.effectiveAlsoSendReply,
      playerReplyText: output.playerReplyText,
      ...(replyRecipientLabel ? { replyRecipientLabel } : {}),
      ...(replyRecipientSeated !== undefined ? { replyRecipientSeated } : {}),
      logPreviewText: formatReadableHudLogPreview(
        output.logText,
        players,
        match.script.roles,
        locale,
      ),
      canCommit: output.canCommit,
      ...(dynamicTruth?.summary ? { truthSummary: dynamicTruth.summary } : {}),
      ...(dynamicTruth && dynamicTruth.interferenceWarnings.length > 0
        ? { truthInterference: [...dynamicTruth.interferenceWarnings] }
        : {}),
      ...(truthPrefillLabel ? { truthPrefillLabel } : {}),
      transcript: activeDraft.transcript.map((t) => ({ ...t })),
      ...(activeDraft.lastFeedback
        ? { lastFeedback: activeDraft.lastFeedback }
        : {}),
      ...(activeDraft.lastError ? { lastError: activeDraft.lastError } : {}),
    }
  }

  const hudSyncReviewItems: HudSyncReviewItem[] | undefined =
    params.syncReviewItems !== undefined
      ? params.syncReviewItems.map((item) => ({
          id: item.id,
          kind: item.kind,
          title: item.title,
          detail: item.detail,
          actions: item.actions.map((a) => ({
            id: a.id,
            label: a.label,
            ...(a.tone ? { tone: a.tone } : {}),
          })),
        }))
      : undefined

  const hudPassiveChatCards: HudPassiveChatCard[] | undefined =
    params.passiveChatCards !== undefined
      ? params.passiveChatCards.map((card) => ({
          id: card.id,
          playerName: card.playerName,
          ...(card.seatIndex !== undefined
            ? { seatNumber: card.seatIndex + 1 }
            : {}),
          ...(card.roleName ? { roleName: card.roleName } : {}),
          suggestedText: formatReadableHudLogPreview(
            card.suggestedText,
            players,
            match.script.roles,
            locale,
          ),
        }))
      : undefined

  const passivePendingCount =
    hudSyncReviewItems !== undefined || hudPassiveChatCards !== undefined
      ? (hudSyncReviewItems?.length ?? 0) + (hudPassiveChatCards?.length ?? 0)
      : (params.passivePendingCount ?? 0)

  const missingNightInfoItems: HudMissingInfoItem[] | undefined =
    params.missingNightInfoCards !== undefined
      ? params.missingNightInfoCards.map((card) => ({
          id: card.id,
          playerId: card.playerId,
          seatIndex: card.seatIndex,
          playerName: card.playerName,
          roleName: card.roleName,
          ...(card.truthHint?.summary
            ? { truthSummary: card.truthHint.summary }
            : {}),
          suggestedText: formatReadableHudLogPreview(
            card.suggestedText,
            players,
            match.script.roles,
            locale,
          ),
        }))
      : undefined

  const unsavedScriptName = params.unsavedScriptName?.trim() || undefined
  const latestEventId = match.events[match.events.length - 1]?.id
  const phaseCount = match.phases.length
  const scriptName = localizeScriptName(match.script, locale)
  const night1Setup = buildNight1SetupActions(
    match,
    phase,
    occupancyByPlayerId,
    locale,
  )
  const roleByIdForBluffs = new Map(match.script.roles.map((r) => [r.id, r]))
  const bluffRoleNames = readMatchDemonBluffs(match)
    .map((id) => roleByIdForBluffs.get(id))
    .filter((r): r is RoleDef => Boolean(r))
    .map((r) => localizeRoleName(r, locale))
  const allPhases = match.phases.map((p) => ({
    id: p.id,
    label: p.label?.trim() || formatPhaseLabel(p.kind, p.index, locale),
    kind: p.kind,
  }))

  const eventsByPhaseId = new Map<string, Match['events']>()
  for (const ev of match.events) {
    const list = eventsByPhaseId.get(ev.phaseId)
    if (list) list.push(ev)
    else eventsByPhaseId.set(ev.phaseId, [ev])
  }

  const logPhases: HudLogPhaseGroup[] = []
  for (const p of match.phases) {
    const phaseEvents = eventsByPhaseId.get(p.id) ?? []
    if (
      p.kind === 'setup' &&
      phaseEvents.length === 0 &&
      match.phases.length > 1
    ) {
      continue
    }
    const entries: HudLogEntry[] = phaseEvents.map((ev) => ({
      id: ev.id,
      phaseId: ev.phaseId,
      typeId: ev.typeId,
      text: formatReadableHudLogPreview(
        ev.text ?? '',
        timeline.playersBeforeEvent.get(ev.id) ?? players,
        match.script.roles,
        locale,
      ),
    }))
    logPhases.push({
      phaseId: p.id,
      label: p.label?.trim() || formatPhaseLabel(p.kind, p.index, locale),
      kind: p.kind,
      entries,
    })
  }
  const totalLogCount = match.events.length

  const resolvedOutcome = resolveMatchOutcome(match)
  const isManualOutcome = match.meta?.[OUTCOME_SOURCE_META_KEY] === 'manual'
  let outcomeValue: HudMatchOutcomeValue
  let outcomeLabel: string
  if (resolvedOutcome) {
    if (resolvedOutcome.kind === 'good') {
      outcomeValue = 'good'
      outcomeLabel = isEn ? 'Good wins' : '善良胜'
    } else if (resolvedOutcome.kind === 'evil') {
      outcomeValue = 'evil'
      outcomeLabel = isEn ? 'Evil wins' : '邪恶胜'
    } else if (resolvedOutcome.kind === 'draw') {
      outcomeValue = 'draw'
      outcomeLabel = isEn ? 'Draw' : '平局'
    } else if (resolvedOutcome.kind === 'custom') {
      outcomeValue = isManualOutcome ? 'unset' : 'auto'
      outcomeLabel =
        resolvedOutcome.customLabel?.trim() || (isEn ? 'Ended' : '已结束')
    } else {
      outcomeValue = isManualOutcome ? 'unset' : 'auto'
      outcomeLabel =
        resolvedOutcome.note?.trim() || (isEn ? 'Ended' : '已结束')
    }
  } else {
    outcomeValue = isManualOutcome ? 'unset' : 'auto'
    outcomeLabel = isEn ? 'In progress' : '进行中'
  }

  return {
    version: 1,
    matchId: match.id,
    matchTitle: match.title ?? match.script.name,
    phaseId: phase.id,
    phaseLabel: phase.label ?? formatPhaseLabel(phase.kind, phase.index, locale),
    phaseKind: phase.kind,
    connected,
    directConnected,
    syncMode,
    queue: queueEntries,
    seats,
    roles,
    active,
    passivePendingCount,
    ...(hudSyncReviewItems !== undefined
      ? { syncReviewItems: hudSyncReviewItems }
      : {}),
    ...(hudPassiveChatCards !== undefined
      ? { passiveChatCards: hudPassiveChatCards }
      : {}),
    ...(missingNightInfoItems !== undefined
      ? { missingNightInfoItems }
      : {}),
    ...(unsavedScriptName ? { unsavedScriptName } : {}),
    ...(latestEventId ? { latestEventId } : {}),
    phaseCount,
    scriptName,
    ...(night1Setup.length > 0 ? { night1Setup } : {}),
    ...(bluffRoleNames.length > 0 ? { bluffRoleNames } : {}),
    allPhases,
    logPhases,
    totalLogCount,
    outcomeValue,
    outcomeLabel,
    updatedAt: params.updatedAt ?? new Date().toISOString(),
  }
}
