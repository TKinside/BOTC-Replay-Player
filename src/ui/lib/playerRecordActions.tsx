import type { ReactNode } from 'react'
import {
  normalizeCustomAlignmentLabel,
  stripTextColorMarkup,
} from '@/lib/customTextCompose'

export type PlayerRecordActionId =
  | 'choose'
  | 'learn'
  | 'nominate-execute'
  | 'poison-drunk'
  | 'death-revive'
  | 'role-change'
  | 'claim-role'
  | 'gain-ability'
  | 'mad'
  | 'custom'

export type PlayerRecordAction = {
  id: PlayerRecordActionId
  label: string
  tag: string
}

/** Mini-program player-action rows shown after tapping a seat in 添加记录. */
export const PLAYER_RECORD_ACTIONS: PlayerRecordAction[] = [
  { id: 'choose', label: '选择', tag: '能力' },
  { id: 'learn', label: '得知', tag: '能力' },
  { id: 'nominate-execute', label: '提名/处决', tag: '通用' },
  {
    id: 'poison-drunk',
    label: '状态异常（中毒/醉酒/疯狂等）',
    tag: '通用',
  },
  { id: 'death-revive', label: '死亡/不会死亡/复活', tag: '通用' },
  { id: 'role-change', label: '角色/阵营发生变化', tag: '通用' },
  { id: 'claim-role', label: '声称自己的角色', tag: '通用' },
  { id: 'gain-ability', label: '获得能力', tag: '通用' },
  { id: 'custom', label: '自定义', tag: '通用' },
]

/** Compact monochrome glyphs used in pickers and event log lines. */
export function PlayerActionIcon({
  id,
  className = 'size-4 shrink-0',
}: {
  id: PlayerRecordActionId | string
  className?: string
}): ReactNode {
  const common = {
    className,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  }

  switch (id) {
    case 'choose':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8" />
          <circle cx="12" cy="12" r="3" />
          <path d="M12 2v3" />
          <path d="M12 19v3" />
          <path d="M2 12h3" />
          <path d="M19 12h3" />
        </svg>
      )
    case 'learn':
      return (
        <svg {...common}>
          <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      )
    case 'nominate-execute':
      return (
        <svg {...common}>
          <path d="M14 4 20 10" />
          <path d="m14 10 6-6" />
          <path d="M4 20c4-1 7-4 9-9" />
          <circle cx="9" cy="9" r="2.5" />
        </svg>
      )
    case 'poison-drunk':
      return (
        <svg {...common}>
          <path d="m9 3 9 9-3 3-9-9z" />
          <path d="m14 8 3 3" />
          <path d="M5 19h8" />
        </svg>
      )
    case 'death-revive':
      return (
        <svg {...common}>
          <path d="M8 21V9a4 4 0 0 1 8 0v12" />
          <path d="M8 13h8" />
          <path d="M12 9v12" />
        </svg>
      )
    case 'role-change':
      return (
        <svg {...common}>
          <path d="M21 12a9 9 0 0 0-15.5-6.4" />
          <path d="M3 4v5h5" />
          <path d="M3 12a9 9 0 0 0 15.5 6.4" />
          <path d="M21 20v-5h-5" />
        </svg>
      )
    case 'claim-role':
      return (
        <svg {...common}>
          <path d="M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1Z" />
          <path d="M16 9.5a3.5 3.5 0 0 1 0 5" />
          <path d="M18.5 7a7 7 0 0 1 0 10" />
        </svg>
      )
    case 'gain-ability':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 8v8" />
          <path d="M8 12h8" />
        </svg>
      )
    case 'mad':
      return (
        <svg {...common}>
          <path d="M12 12a1.5 1.5 0 1 0 1.5 1.5" />
          <path d="M12 12a3.5 3.5 0 1 1 3.5-3.5" />
          <path d="M15.5 8.5a6 6 0 1 1-9.5 4.9" />
          <path d="M6 13.4A8.5 8.5 0 1 1 19 6.5" />
        </svg>
      )
    case 'custom':
      return (
        <svg {...common}>
          <path d="M12 20h9" />
          <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      )
    default:
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="8" />
        </svg>
      )
  }
}

const VALID_PLAYER_RECORD_ACTION_IDS: ReadonlySet<string> = new Set([
  ...PLAYER_RECORD_ACTIONS.map((a) => a.id),
  'mad',
])

export function isPlayerRecordActionId(
  value: unknown,
): value is PlayerRecordActionId {
  return (
    typeof value === 'string' && VALID_PLAYER_RECORD_ACTION_IDS.has(value)
  )
}

/** Sub-options after tapping「提名/处决」(mini-program post-menu). */
export type NominateExecuteOptionId =
  | 'nominate-player-with-votes'
  | 'nominate-player-no-votes'
  | 'nominate-storyteller'
  | 'voted'
  | 'executed-simple'

export type NominateExecuteOption = {
  id: NominateExecuteOptionId
  label: string
  /** Pick a second player (the nominee). */
  needsTargetPlayer: boolean
  /** After the nominee, collect a vote count. */
  needsVoteCount?: boolean
}

/**
 * Central list for the 提名/处决 post-menu — add rows here, not in the modal.
 * Visible options match the WeChat mini-program reference screenshots.
 */
export const NOMINATE_EXECUTE_OPTIONS: NominateExecuteOption[] = [
  {
    id: 'nominate-player-with-votes',
    label: '提名玩家（记录票数）',
    needsTargetPlayer: true,
    needsVoteCount: true,
  },
  {
    id: 'nominate-player-no-votes',
    label: '提名玩家（不记录票数）',
    needsTargetPlayer: true,
  },
  {
    id: 'nominate-storyteller',
    label: '提名说书人（仅用于无神论者在场）',
    needsTargetPlayer: false,
    needsVoteCount: true,
  },
  { id: 'voted', label: '投票', needsTargetPlayer: false },
  {
    id: 'executed-simple',
    label: '被处决（简单记录）',
    needsTargetPlayer: false,
  },
]

function formatActionPrefix(prefix?: string): string {
  return prefix?.trim() ?? ''
}

function formatCauseWithEr(causePlayerName?: string): string {
  const cause = causePlayerName?.trim()
  return cause ? `因${cause}的能力而` : ''
}

function formatCauseBase(causePlayerName?: string): string {
  const cause = causePlayerName?.trim()
  return cause ? `因${cause}的能力` : ''
}

/** Build the draft snippet for a 提名/处决 sub-option. */
export function composeNominateExecuteSnippet(input: {
  actorName: string
  optionId: NominateExecuteOptionId
  targetName?: string
  votes?: number
  voterNames?: readonly string[]
  causePlayerName?: string
  actionPrefix?: string
}): string {
  const actor = input.actorName.trim()
  const prefix = actor ? formatActionPrefix(input.actionPrefix) : ''
  const cause = input.causePlayerName?.trim()
  const voters = (input.voterNames ?? [])
    .map((v) => v.trim())
    .filter((v) => v.length > 0)
  const voterSuffix =
    voters.length > 0 ? `，投票：${voters.join('、')}` : ''

  switch (input.optionId) {
    case 'nominate-player-with-votes': {
      const target = input.targetName?.trim() || '?'
      const votes =
        typeof input.votes === 'number' && Number.isFinite(input.votes)
          ? Math.max(0, Math.floor(input.votes))
          : 0
      return `${actor}${prefix}提名了${target}（${votes}票${voterSuffix}）`
    }
    case 'nominate-player-no-votes': {
      const target = input.targetName?.trim() || '?'
      return `${actor}${prefix}提名了${target}`
    }
    case 'nominate-storyteller': {
      const votes =
        typeof input.votes === 'number' && Number.isFinite(input.votes)
          ? Math.max(0, Math.floor(input.votes))
          : 0
      return `${actor}${prefix}提名了说书人（${votes}票${voterSuffix}）`
    }
    case 'voted':
      return `${actor}${prefix}投了票`
    case 'executed-simple':
      return cause
        ? `${actor}${prefix}因${cause}的能力而被处决了`
        : `${actor}${prefix}被处决了`
  }
}

/** Sub-options after tapping「状态异常」(mini-program post-menu). */
export type StatusAnomalyOptionId =
  | 'poisoned'
  | 'drunk'
  | 'mad'
  | 'recover-poison'
  | 'recover-drunk'
  | 'recover-mad'
  | 'custom-status'

export type StatusAnomalyGroupId = 'apply' | 'recover' | 'custom'

export type StatusAnomalyOption = {
  id: StatusAnomalyOptionId
  label: string
  group: StatusAnomalyGroupId
  /** Optional short hint shown beneath the label. */
  hint?: string
  /** Open the nested 疯狂 sub-menu when selected. */
  opensMadnessMenu?: boolean
  /** Collect free-text status after picking this row. */
  needsCustomText?: boolean
}

export type StatusAnomalyGroup = {
  id: StatusAnomalyGroupId
  label: string
  options: StatusAnomalyOption[]
}

/**
 * Central list for the 状态异常（中毒/醉酒/疯狂等） post-menu — add rows here, not in the modal.
 * 疯狂 opens the structured MADNESS_OPTIONS sub-menu; recover-mad remains directly accessible for 1-tap recovery.
 */
export const STATUS_ANOMALY_OPTIONS: StatusAnomalyOption[] = [
  { id: 'poisoned', label: '中毒', group: 'apply' },
  { id: 'drunk', label: '醉酒', group: 'apply' },
  {
    id: 'mad',
    label: '疯狂',
    group: 'apply',
    hint: '简单疯狂 / 疯狂自己是某角色 / 某玩家邪恶 / 自定义',
    opensMadnessMenu: true,
  },
  { id: 'recover-poison', label: '恢复健康（不再中毒）', group: 'recover' },
  { id: 'recover-drunk', label: '恢复清醒（不再醉酒）', group: 'recover' },
  { id: 'recover-mad', label: '恢复正常（不再疯狂）', group: 'recover' },
  {
    id: 'custom-status',
    label: '自定义状态',
    group: 'custom',
    hint: '输入其他异常状态（如被迷住了、受到保护等）',
    needsCustomText: true,
  },
]

export const STATUS_ANOMALY_GROUPS: StatusAnomalyGroup[] = [
  {
    id: 'apply',
    label: '进入异常状态',
    options: STATUS_ANOMALY_OPTIONS.filter((o) => o.group === 'apply'),
  },
  {
    id: 'recover',
    label: '恢复正常状态',
    options: STATUS_ANOMALY_OPTIONS.filter((o) => o.group === 'recover'),
  },
  {
    id: 'custom',
    label: '其他状态',
    options: STATUS_ANOMALY_OPTIONS.filter((o) => o.group === 'custom'),
  },
]

/** Build the draft snippet for a 状态异常 sub-option. */
export function composeStatusAnomalySnippet(input: {
  actorName: string
  optionId: StatusAnomalyOptionId
  customText?: string
  causePlayerName?: string
  actionPrefix?: string
}): string {
  const actor = input.actorName.trim()
  const prefix = actor ? formatActionPrefix(input.actionPrefix) : ''
  const causeEr = formatCauseWithEr(input.causePlayerName)
  switch (input.optionId) {
    case 'poisoned':
      return `${actor}${prefix}${causeEr}中毒了`
    case 'drunk':
      return `${actor}${prefix}${causeEr}醉酒了`
    case 'mad':
      return `${actor}${prefix}${causeEr}疯狂了`
    case 'recover-poison':
      return `${actor}${prefix}${causeEr}恢复健康了（不再中毒）`
    case 'recover-drunk':
      return `${actor}${prefix}${causeEr}恢复清醒了（不再醉酒）`
    case 'recover-mad':
      return `${actor}${prefix}${causeEr}恢复正常了（不再疯狂）`
    case 'custom-status': {
      const custom = input.customText?.trim() || ''
      return `${actor}${prefix}${causeEr}${custom}`
    }
  }
}

/** Second-level categories after tapping「死亡/不会死亡/复活」(mini-program post-menu). */
export type DeathReviveCategoryId = 'death' | 'no-death' | 'revive'

/** Third-level options under each「死亡/不会死亡/复活」category. */
export type DeathReviveOptionId =
  | 'died'
  | 'died-by-execution'
  | 'died-by-execution-by-player-ability'
  | 'died-by-player-ability'
  | 'died-for-player'
  | 'no-death-by-player'
  | 'executed-no-death-simple'
  | 'executed-no-death-by-player'
  | 'revived'
  | 'revived-by-player-ability'

export type DeathReviveOption = {
  id: DeathReviveOptionId
  categoryId: DeathReviveCategoryId
  label: string
  /** Pick a second player (whose ability caused the effect or who was substituted). */
  needsTargetPlayer: boolean
  /** Prompt shown in the target-player picker header when needsTargetPlayer is true. */
  targetPrompt?: string
}

export type DeathReviveCategory = {
  id: DeathReviveCategoryId
  label: string
  options: DeathReviveOption[]
}

/**
 * Central list for the 死亡/不会死亡/复活 post-menu — add rows here, not in the modal.
 * Category and sub-option labels match the WeChat mini-program reference screenshots.
 */
export const DEATH_REVIVE_OPTIONS: DeathReviveOption[] = [
  {
    id: 'died',
    categoryId: 'death',
    label: '死亡',
    needsTargetPlayer: false,
  },
  {
    id: 'died-by-execution',
    categoryId: 'death',
    label: '死于处决',
    needsTargetPlayer: false,
  },
  {
    id: 'died-by-player-ability',
    categoryId: 'death',
    label: '因某个玩家的能力而死亡',
    needsTargetPlayer: true,
    targetPrompt: '因谁的能力而死亡？ — 点选相关玩家',
  },
  {
    id: 'died-by-execution-by-player-ability',
    categoryId: 'death',
    label: '因某个玩家的能力而死于处决',
    needsTargetPlayer: true,
    targetPrompt: '因谁的能力而死于处决？ — 点选相关玩家',
  },
  {
    id: 'died-for-player',
    categoryId: 'death',
    label: '代替某个玩家死亡',
    needsTargetPlayer: true,
    targetPrompt: '代替谁死亡？ — 点选相关玩家',
  },
  {
    id: 'no-death-by-player',
    categoryId: 'no-death',
    label: '因某个玩家而不会死亡',
    needsTargetPlayer: true,
    targetPrompt: '因谁而不会死亡？ — 点选相关玩家',
  },
  {
    id: 'executed-no-death-simple',
    categoryId: 'no-death',
    label: '被处决，但不会死亡（简单记录）',
    needsTargetPlayer: false,
  },
  {
    id: 'executed-no-death-by-player',
    categoryId: 'no-death',
    label: '被处决，但不会死亡（因玩家的能力）',
    needsTargetPlayer: true,
    targetPrompt: '被处决，但因谁的能力不会死亡？ — 点选相关玩家',
  },
  {
    id: 'revived',
    categoryId: 'revive',
    label: '复活',
    needsTargetPlayer: false,
  },
  {
    id: 'revived-by-player-ability',
    categoryId: 'revive',
    label: '因某个玩家的能力而复活',
    needsTargetPlayer: true,
    targetPrompt: '因谁的能力而复活？ — 点选相关玩家',
  },
]

export const DEATH_REVIVE_CATEGORIES: DeathReviveCategory[] = [
  {
    id: 'death',
    label: '死亡',
    options: DEATH_REVIVE_OPTIONS.filter((o) => o.categoryId === 'death'),
  },
  {
    id: 'no-death',
    label: '不会死亡/被处决但不死亡',
    options: DEATH_REVIVE_OPTIONS.filter((o) => o.categoryId === 'no-death'),
  },
  {
    id: 'revive',
    label: '复活',
    options: DEATH_REVIVE_OPTIONS.filter((o) => o.categoryId === 'revive'),
  },
]

/** Build the draft snippet for a 死亡/不会死亡/复活 sub-option. */
export function composeDeathReviveSnippet(input: {
  actorName: string
  optionId: DeathReviveOptionId
  targetName?: string
  causePlayerName?: string
  actionPrefix?: string
}): string {
  const actor = input.actorName.trim()
  const prefix = actor ? formatActionPrefix(input.actionPrefix) : ''
  const cause = input.causePlayerName?.trim()
  const causeEr = formatCauseWithEr(cause)
  switch (input.optionId) {
    case 'died':
      return `${actor}${prefix}${causeEr}死亡了`
    case 'died-by-execution':
      return cause
        ? `${actor}${prefix}因${cause}的能力而死于处决了`
        : `${actor}${prefix}死于处决`
    case 'died-by-execution-by-player-ability': {
      const target = input.targetName?.trim() || '?'
      return `${actor}${prefix}因${target}的能力而死于处决了`
    }
    case 'died-by-player-ability': {
      const target = input.targetName?.trim() || '?'
      return `${actor}${prefix}因${target}的能力而死亡了`
    }
    case 'died-for-player': {
      const target = input.targetName?.trim() || '?'
      return `${actor}${prefix}代替${target}死亡了`
    }
    case 'no-death-by-player': {
      const target = input.targetName?.trim() || '?'
      return `${actor}${prefix}因${target}而不会死亡`
    }
    case 'executed-no-death-simple':
      return cause
        ? `${actor}${prefix}被处决，但因${cause}的能力不会死亡`
        : `${actor}${prefix}被处决，但不会死亡`
    case 'executed-no-death-by-player': {
      const target = input.targetName?.trim() || '?'
      return `${actor}${prefix}被处决，但因${target}的能力不会死亡`
    }
    case 'revived':
      return `${actor}${prefix}${causeEr}复活了`
    case 'revived-by-player-ability': {
      const target = input.targetName?.trim() || '?'
      return `${actor}${prefix}因${target}的能力而复活了`
    }
  }
}

/** Sub-options after tapping「角色/阵营发生变化」(mini-program post-menu). */
export type RoleChangeOptionId =
  | 'role-only'
  | 'alignment-only'
  | 'role-and-alignment'

export type RoleChangeOption = {
  id: RoleChangeOptionId
  label: string
  /** Pick a role from the current script JSON role list. */
  needsRole: boolean
  /** Pick an alignment (善良阵营 / 邪恶阵营 / 自定义阵营). */
  needsAlignment: boolean
}

/**
 * Central list for the 角色/阵营发生变化 post-menu — add rows here, not in the modal.
 * Labels match the WeChat mini-program reference screenshot.
 */
export const ROLE_CHANGE_OPTIONS: RoleChangeOption[] = [
  {
    id: 'role-only',
    label: '角色变化',
    needsRole: true,
    needsAlignment: false,
  },
  {
    id: 'alignment-only',
    label: '阵营变化',
    needsRole: false,
    needsAlignment: true,
  },
  {
    id: 'role-and-alignment',
    label: '角色和阵营都变化',
    needsRole: true,
    needsAlignment: true,
  },
]

/** Alignment choices for「(阵营变化)」and「(角色和阵营都变化)」. */
export type AlignmentChangeOptionId = 'good' | 'evil' | 'custom'

export type AlignmentChangeOption = {
  id: AlignmentChangeOptionId
  label: string
  /** Collect free-text alignment after picking this row. */
  needsCustomText?: boolean
}

export const ALIGNMENT_CHANGE_OPTIONS: AlignmentChangeOption[] = [
  { id: 'good', label: '善良阵营' },
  { id: 'evil', label: '邪恶阵营' },
  { id: 'custom', label: '自定义阵营', needsCustomText: true },
]

function resolveAlignmentLabel(
  alignmentId?: AlignmentChangeOptionId,
  customAlignment?: string,
): string {
  switch (alignmentId) {
    case 'good':
      return '善良阵营'
    case 'evil':
      return '邪恶阵营'
    case 'custom':
      return normalizeCustomAlignmentLabel(customAlignment ?? '') || '?'
    default:
      return '?'
  }
}

/** Build the draft snippet for a 角色/阵营发生变化 sub-option. */
export function composeRoleChangeSnippet(input: {
  actorName: string
  optionId: RoleChangeOptionId
  roleName?: string
  /** Optional cognitive-override actual role (e.g. `@酒鬼`); roleName is the perceived role. */
  overrideRoleName?: string
  alignmentId?: AlignmentChangeOptionId
  customAlignment?: string
  causePlayerName?: string
  actionPrefix?: string
}): string {
  const actor = input.actorName.trim()
  const prefix = actor ? formatActionPrefix(input.actionPrefix) : ''
  const causeBase = formatCauseBase(input.causePlayerName)
  const formatRolePart = () => {
    const role = input.roleName?.trim() || '?'
    const override = input.overrideRoleName?.trim()
    if (override && override !== role) {
      return `${override}（以为自己是${role}）`
    }
    return role
  }

  switch (input.optionId) {
    case 'role-only': {
      return `${actor}${prefix}${causeBase}现在是${formatRolePart()}`
    }
    case 'alignment-only': {
      const alignment = resolveAlignmentLabel(
        input.alignmentId,
        input.customAlignment,
      )
      return `${actor}${prefix}${causeBase}现在是${alignment}`
    }
    case 'role-and-alignment': {
      const alignment = resolveAlignmentLabel(
        input.alignmentId,
        input.customAlignment,
      )
      return `${actor}${prefix}${causeBase}现在是${alignment}的${formatRolePart()}`
    }
  }
}

/** Build the draft snippet for「声称自己的角色」. */
export function composeClaimRoleSnippet(input: {
  actorName: string
  roleName?: string
  customClaim?: string
  actionPrefix?: string
}): string {
  const actor = input.actorName.trim()
  const prefix = actor ? formatActionPrefix(input.actionPrefix) : ''
  const role = input.roleName?.trim()
  if (role) return `${actor}${prefix}声称自己是${role}`
  const custom = (input.customClaim?.trim() ?? '').replace(/^自己是/, '')
  if (custom) return `${actor}${prefix}声称自己是${custom}`
  return `${actor}${prefix}声称了自己的角色`
}

/** Build the draft snippet for「获得了能力」. */
export function composeGainAbilitySnippet(input: {
  actorName: string
  roleName?: string
  customAbility?: string
  causePlayerName?: string
  actionPrefix?: string
}): string {
  const actor = input.actorName.trim()
  const prefix = actor ? formatActionPrefix(input.actionPrefix) : ''
  const causeBase = formatCauseBase(input.causePlayerName)
  const role = input.roleName?.trim()
  if (role) return `${actor}${prefix}${causeBase}获得了${role}的能力`
  const custom = input.customAbility?.trim()
  if (custom) {
    return custom.endsWith('能力')
      ? `${actor}${prefix}${causeBase}获得了${custom}`
      : `${actor}${prefix}${causeBase}获得了${custom}的能力`
  }
  return `${actor}${prefix}${causeBase}获得了能力`
}

/** Sub-options after tapping「疯狂」in player record actions. */
export type MadnessOptionId =
  | 'mad-simple'
  | 'mad-about-role'
  | 'mad-player-evil'
  | 'recover-mad'
  | 'mad-custom'

export type MadnessOption = {
  id: MadnessOptionId
  label: string
  needsRole?: boolean
  needsTargetPlayer?: boolean
  needsCustomText?: boolean
}

/** Central list for the 疯狂 post-menu — add rows here, not in the modal. */
export const MADNESS_OPTIONS: MadnessOption[] = [
  { id: 'mad-simple', label: '疯狂' },
  { id: 'mad-about-role', label: '疯狂自己是某个角色', needsRole: true },
  {
    id: 'mad-player-evil',
    label: '疯狂某名玩家是邪恶的',
    needsTargetPlayer: true,
  },
  { id: 'recover-mad', label: '恢复正常（不再疯狂）' },
  { id: 'mad-custom', label: '自定义疯狂内容', needsCustomText: true },
]

function stripLeadingColon(text: string): string {
  return text.replace(/^[：:]\s*/, '')
}

/** Build the draft snippet for a 疯狂 sub-option. */
export function composeMadnessSnippet(input: {
  actorName: string
  optionId: MadnessOptionId
  roleName?: string
  targetName?: string
  customText?: string
  causePlayerName?: string
  actionPrefix?: string
}): string {
  const actor = input.actorName.trim()
  const prefix = actor ? formatActionPrefix(input.actionPrefix) : ''
  const causeEr = formatCauseWithEr(input.causePlayerName)
  switch (input.optionId) {
    case 'mad-simple':
      return `${actor}${prefix}${causeEr}疯狂了`
    case 'mad-about-role': {
      const role = input.roleName?.trim() || '?'
      return `${actor}${prefix}${causeEr}疯狂了：自己是${role}`
    }
    case 'mad-player-evil': {
      const target = input.targetName?.trim() || '?'
      return `${actor}${prefix}${causeEr}疯狂了：${target}是邪恶的`
    }
    case 'recover-mad':
      return `${actor}${prefix}${causeEr}恢复正常了（不再疯狂）`
    case 'mad-custom': {
      const custom = stripLeadingColon(input.customText?.trim() || '')
      return custom
        ? `${actor}${prefix}${causeEr}疯狂了：${custom}`
        : `${actor}${prefix}${causeEr}疯狂了`
    }
  }
}

/** Sub-options after tapping「选择」in player record actions. */
export type ChooseOptionId =
  | 'choose-players'
  | 'choose-role'
  | 'choose-player-and-role'
  | 'choose-no-one'
  | 'choose-custom'

export type ChooseOption = {
  id: ChooseOptionId
  label: string
  hint: string
}

/** Central list for the「选择」ability action menu. */
export const CHOOSE_OPTIONS: ChooseOption[] = [
  {
    id: 'choose-players',
    label: '选择玩家（可多选）',
    hint: '如投毒者、僧侣、占卜师、小恶魔、侍女等点选目标',
  },
  {
    id: 'choose-role',
    label: '选择角色',
    hint: '如哲学家、侍臣、工程师、驱魔人等指定角色',
  },
  {
    id: 'choose-player-and-role',
    label: '选择玩家和角色',
    hint: '如麻脸巫婆、洗脑师、赌徒等同时指定玩家与角色',
  },
  {
    id: 'choose-no-one',
    label: '没有选择任何玩家',
    hint: '未发动能力或放弃选择目标',
  },
  {
    id: 'choose-custom',
    label: '自定义选择内容',
    hint: '自由输入选择对象，支持 @角色 / &玩家',
  },
]

/** Build the draft snippet for a「选择」sub-option. */
export function composeChooseSnippet(input: {
  actorName: string
  optionId: ChooseOptionId
  targetNames?: readonly string[]
  roleName?: string
  note?: string
  customText?: string
  actionPrefix?: string
}): string {
  const actor = input.actorName.trim()
  const prefix = actor ? formatActionPrefix(input.actionPrefix) : ''
  const targets = (input.targetNames ?? [])
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
  const note = input.note?.trim() ?? ''

  switch (input.optionId) {
    case 'choose-players': {
      const targetStr = targets.length > 0 ? targets.join('、') : '?'
      if (!note) return `${actor}${prefix}选择了${targetStr}`
      return /^[，,。；;：:（(]/.test(note)
        ? `${actor}${prefix}选择了${targetStr}${note}`
        : `${actor}${prefix}选择了${targetStr}，${note}`
    }
    case 'choose-role': {
      const role = input.roleName?.trim() || '?'
      return `${actor}${prefix}选择了${role}`
    }
    case 'choose-player-and-role': {
      const target = targets[0] || '?'
      const role = input.roleName?.trim() || '?'
      return `${actor}${prefix}选择了${target}和${role}`
    }
    case 'choose-no-one':
      return `${actor}${prefix}没有选择任何玩家`
    case 'choose-custom': {
      const custom = input.customText?.trim() || ''
      return custom
        ? `${actor}${prefix}选择了${custom}`
        : `${actor}${prefix}进行了选择`
    }
  }
}

/** Sub-options after tapping「得知」in player record actions. */
export type LearnOptionId =
  | 'learn-number'
  | 'learn-yes-no'
  | 'learn-player-is-role'
  | 'learn-two-players-role'
  | 'learn-players'
  | 'learn-roles'
  | 'learn-alignment'
  | 'learn-custom'

export type LearnOption = {
  id: LearnOptionId
  label: string
  hint: string
}

/** Central list for the「得知」ability action menu. */
export const LEARN_OPTIONS: LearnOption[] = [
  {
    id: 'learn-number',
    label: '得知数字（0 / 1 / 2…）',
    hint: '如共情者、厨师、钟表匠、数学家、侍女等数字信息',
  },
  {
    id: 'learn-yes-no',
    label: '得知「是」或「否」',
    hint: '如占卜师、卖花女孩、城镇公告员、艺术家等是非信息',
  },
  {
    id: 'learn-player-is-role',
    label: '得知某名玩家是某个角色',
    hint: '如送葬者、守鸦人、祖母等得知单名玩家角色',
  },
  {
    id: 'learn-two-players-role',
    label: '得知两名玩家之一是某个角色',
    hint: '如洗衣妇、图书管理员、调查员等首夜二选一信息',
  },
  {
    id: 'learn-players',
    label: '得知玩家（可多选）',
    hint: '如贵族、赏金猎人、气球驾驶员等得知玩家名单',
  },
  {
    id: 'learn-roles',
    label: '得知角色（可多选）',
    hint: '如筑梦师、国王、失忆者等得知一个或多个角色',
  },
  {
    id: 'learn-alignment',
    label: '得知阵营（善良 / 邪恶）',
    hint: '查验或得知某名玩家或对象的阵营',
  },
  {
    id: 'learn-custom',
    label: '自定义得知内容',
    hint: '自由输入信息内容，支持 @角色 / &玩家',
  },
]

export const LEARN_NUMBER_SUFFIX_PRESETS: readonly string[] = [
  '',
  '名邪恶玩家',
  '对相邻邪恶玩家',
  '名玩家能力运作异常',
  '名玩家因自身能力被唤醒',
]

/** Build the draft snippet for a「得知」sub-option. */
export function composeLearnSnippet(input: {
  actorName: string
  optionId: LearnOptionId
  numberValue?: number | string
  numberSuffix?: string
  yesNo?: 'yes' | 'no'
  targetNames?: readonly string[]
  roleNames?: readonly string[]
  alignment?: 'good' | 'evil'
  note?: string
  customText?: string
  actionPrefix?: string
}): string {
  const actor = input.actorName.trim()
  const prefix = actor ? formatActionPrefix(input.actionPrefix) : ''
  const targets = (input.targetNames ?? [])
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
  const roles = (input.roleNames ?? [])
    .map((r) => r.trim())
    .filter((r) => r.length > 0)
  const note = input.note?.trim() ?? ''

  switch (input.optionId) {
    case 'learn-number': {
      const raw =
        typeof input.numberValue === 'number'
          ? String(Math.max(0, Math.floor(input.numberValue)))
          : (input.numberValue?.trim() ?? '0')
      const numStr = raw.length > 0 ? raw : '0'
      const suffix = input.numberSuffix?.trim() ?? ''
      if (!suffix) return `${actor}${prefix}得知了一个数字：${numStr}`
      return `${actor}${prefix}得知了：${numStr}${suffix}`
    }
    case 'learn-yes-no': {
      const word = input.yesNo === 'no' ? '否' : '是'
      return note
        ? `${actor}${prefix}得知了：「${word}」（${note}）`
        : `${actor}${prefix}得知了：「${word}」`
    }
    case 'learn-player-is-role': {
      const target = targets[0] || '?'
      const role = roles[0] || '?'
      return `${actor}${prefix}得知了：${target}是${role}`
    }
    case 'learn-two-players-role': {
      const p1 = targets[0] || '?'
      const p2 = targets[1] || '?'
      const role = roles[0] || '?'
      return `${actor}${prefix}得知了：${p1}和${p2}之一是${role}`
    }
    case 'learn-players': {
      const targetStr = targets.length > 0 ? targets.join('、') : '?'
      return note
        ? `${actor}${prefix}得知了：${targetStr}（${note}）`
        : `${actor}${prefix}得知了：${targetStr}`
    }
    case 'learn-roles': {
      const roleStr = roles.length > 0 ? roles.join('、') : '?'
      return note
        ? `${actor}${prefix}得知了：${roleStr}（${note}）`
        : `${actor}${prefix}得知了：${roleStr}`
    }
    case 'learn-alignment': {
      const alignLabel = input.alignment === 'evil' ? '邪恶阵营' : '善良阵营'
      const target = targets[0]
      return target
        ? `${actor}${prefix}得知了：${target}是${alignLabel}`
        : `${actor}${prefix}得知了：${alignLabel}`
    }
    case 'learn-custom': {
      const custom = stripLeadingColon(input.customText?.trim() || '')
      return custom
        ? `${actor}${prefix}得知了：${custom}`
        : `${actor}${prefix}得知了信息`
    }
  }
}

/**
 * Append a snippet onto an existing record draft, automatically inserting a
 * Chinese comma「，」between two independent clauses when neither side already
 * has boundary punctuation.
 */
export function appendRecordSnippet(current: string, snippet: string): string {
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
  return `${trimmed}，${next}`
}

/** Finalize a record draft with optional Chinese period terminator. */
export function formatRecordFinalText(
  raw: string,
  endWithPeriod: boolean,
): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (
    endWithPeriod &&
    !/[。.!！？?…]$/.test(stripTextColorMarkup(trimmed).trim())
  ) {
    return `${trimmed}。`
  }
  return trimmed
}

/** Deduplicate log icon ids while preserving insertion order. */
export function mergeRecordIcons(
  existing: readonly PlayerRecordActionId[],
  next?: PlayerRecordActionId,
): PlayerRecordActionId[] {
  if (!next || existing.includes(next)) return [...existing]
  return [...existing, next]
}
