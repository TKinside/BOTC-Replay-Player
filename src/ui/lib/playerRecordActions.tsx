import type { ReactNode } from 'react'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import {
  normalizeCustomAlignmentLabel,
  stripTextColorMarkup,
} from '@/lib/customTextCompose'
import { CLAIM_PREFIX_TAG, CLAIM_PREFIX_TAG_EN } from '@/lib/logSubjectParse'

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
  { id: 'gain-ability', label: '获得 / 失去能力', tag: '通用' },
  { id: 'custom', label: '自定义', tag: '通用' },
]

export const PLAYER_RECORD_ACTIONS_EN: PlayerRecordAction[] = [
  { id: 'choose', label: 'Choose', tag: 'Ability' },
  { id: 'learn', label: 'Learn', tag: 'Ability' },
  { id: 'nominate-execute', label: 'Nominate / Execute', tag: 'General' },
  { id: 'poison-drunk', label: 'Status (Poisoned / Drunk / Mad)', tag: 'General' },
  { id: 'death-revive', label: 'Death / No Death / Resurrect', tag: 'General' },
  { id: 'role-change', label: 'Role / Alignment Change', tag: 'General' },
  { id: 'claim-role', label: 'Claim Own Role', tag: 'General' },
  { id: 'gain-ability', label: 'Gain / Lose Ability', tag: 'General' },
  { id: 'custom', label: 'Custom', tag: 'General' },
]

export function getPlayerRecordActions(
  locale?: AppLocale,
): PlayerRecordAction[] {
  return (locale ?? getCurrentLocale()) === 'en'
    ? PLAYER_RECORD_ACTIONS_EN
    : PLAYER_RECORD_ACTIONS
}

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

export const NOMINATE_EXECUTE_OPTIONS_EN: NominateExecuteOption[] = [
  {
    id: 'nominate-player-with-votes',
    label: 'Nominate Player (with vote count)',
    needsTargetPlayer: true,
    needsVoteCount: true,
  },
  {
    id: 'nominate-player-no-votes',
    label: 'Nominate Player (no vote count)',
    needsTargetPlayer: true,
  },
  {
    id: 'nominate-storyteller',
    label: 'Nominate Storyteller (Atheist)',
    needsTargetPlayer: false,
    needsVoteCount: true,
  },
  { id: 'voted', label: 'Voted', needsTargetPlayer: false },
  {
    id: 'executed-simple',
    label: 'Executed (simple log)',
    needsTargetPlayer: false,
  },
]

export function getNominateExecuteOptions(
  locale?: AppLocale,
): NominateExecuteOption[] {
  return (locale ?? getCurrentLocale()) === 'en'
    ? NOMINATE_EXECUTE_OPTIONS_EN
    : NOMINATE_EXECUTE_OPTIONS
}

function formatActionPrefix(prefix?: string): string {
  return prefix?.trim() ?? ''
}

function formatCauseWithEr(
  causePlayerName?: string,
  locale: AppLocale = 'zh-CN',
): string {
  const cause = causePlayerName?.trim()
  if (!cause) return ''
  return locale === 'en' ? `due to ${cause}'s ability, ` : `因${cause}的能力而`
}

function formatCauseBase(
  causePlayerName?: string,
  locale: AppLocale = 'zh-CN',
): string {
  const cause = causePlayerName?.trim()
  if (!cause) return ''
  return locale === 'en' ? `due to ${cause}'s ability, ` : `因${cause}的能力`
}

function joinEnActorPrefix(actor: string, prefix: string): string {
  return [actor, prefix].filter(Boolean).join(' ')
}

/** Build the draft snippet for a 提名/处决 sub-option. */
export function composeNominateExecuteSnippet(
  input: {
    actorName: string
    optionId: NominateExecuteOptionId
    targetName?: string
    votes?: number
    voterNames?: readonly string[]
    causePlayerName?: string
    actionPrefix?: string
  },
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  const isEn = lng === 'en'
  const actor = input.actorName.trim()
  const prefix = actor ? formatActionPrefix(input.actionPrefix) : ''
  const cause = input.causePlayerName?.trim()
  const voters = (input.voterNames ?? [])
    .map((v) => v.trim())
    .filter((v) => v.length > 0)

  if (isEn) {
    const lead = joinEnActorPrefix(actor, prefix)
    const head = lead ? `${lead} ` : ''
    const voterSuffix = voters.length > 0 ? `, voters: ${voters.join(', ')}` : ''
    switch (input.optionId) {
      case 'nominate-player-with-votes': {
        const target = input.targetName?.trim() || '?'
        const votes =
          typeof input.votes === 'number' && Number.isFinite(input.votes)
            ? Math.trunc(input.votes)
            : 0
        return `${head}nominated ${target} (${votes} ${votes === 1 ? 'vote' : 'votes'}${voterSuffix})`
      }
      case 'nominate-player-no-votes': {
        const target = input.targetName?.trim() || '?'
        return `${head}nominated ${target}`
      }
      case 'nominate-storyteller': {
        const votes =
          typeof input.votes === 'number' && Number.isFinite(input.votes)
            ? Math.trunc(input.votes)
            : 0
        return `${head}nominated the Storyteller (${votes} ${votes === 1 ? 'vote' : 'votes'}${voterSuffix})`
      }
      case 'voted':
        return `${head}voted`
      case 'executed-simple':
        return cause
          ? `${head}due to ${cause}'s ability, was executed`
          : `${head}was executed`
    }
  }

  const voterSuffix =
    voters.length > 0 ? `，投票：${voters.join('、')}` : ''

  switch (input.optionId) {
    case 'nominate-player-with-votes': {
      const target = input.targetName?.trim() || '?'
      const votes =
        typeof input.votes === 'number' && Number.isFinite(input.votes)
          ? Math.trunc(input.votes)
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
          ? Math.trunc(input.votes)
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
  | 'release-custom-status'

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

export const STATUS_ANOMALY_OPTIONS_EN: StatusAnomalyOption[] = [
  { id: 'poisoned', label: 'Poisoned', group: 'apply' },
  { id: 'drunk', label: 'Drunk', group: 'apply' },
  {
    id: 'mad',
    label: 'Mad',
    group: 'apply',
    hint: 'Simple madness / Mad as role / Player is Evil / Custom',
    opensMadnessMenu: true,
  },
  { id: 'recover-poison', label: 'Healthy (no longer poisoned)', group: 'recover' },
  { id: 'recover-drunk', label: 'Sobered up (no longer drunk)', group: 'recover' },
  { id: 'recover-mad', label: 'Recovered (no longer mad)', group: 'recover' },
  {
    id: 'custom-status',
    label: 'Custom Status',
    group: 'custom',
    hint: 'Other status tag (e.g. charmed, protected)',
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

export const STATUS_ANOMALY_GROUPS_EN: StatusAnomalyGroup[] = [
  {
    id: 'apply',
    label: 'Apply Status',
    options: STATUS_ANOMALY_OPTIONS_EN.filter((o) => o.group === 'apply'),
  },
  {
    id: 'recover',
    label: 'Recover Status',
    options: STATUS_ANOMALY_OPTIONS_EN.filter((o) => o.group === 'recover'),
  },
  {
    id: 'custom',
    label: 'Other Status',
    options: STATUS_ANOMALY_OPTIONS_EN.filter((o) => o.group === 'custom'),
  },
]

export function getStatusAnomalyOptions(
  locale?: AppLocale,
): StatusAnomalyOption[] {
  return (locale ?? getCurrentLocale()) === 'en'
    ? STATUS_ANOMALY_OPTIONS_EN
    : STATUS_ANOMALY_OPTIONS
}

export function getStatusAnomalyGroups(
  locale?: AppLocale,
): StatusAnomalyGroup[] {
  return (locale ?? getCurrentLocale()) === 'en'
    ? STATUS_ANOMALY_GROUPS_EN
    : STATUS_ANOMALY_GROUPS
}

/** Trim whitespace and strip matching outer quote/bracket pairs around a custom status label. */
export function normalizeCustomStatusLabel(raw: string): string {
  let current = raw.trim()
  const pairs: readonly [string, string][] = [
    ['【', '】'],
    ['「', '」'],
    ['[', ']'],
    ['"', '"'],
    ['“', '”'],
    ["'", "'"],
  ]
  let changed = true
  while (changed && current.length >= 2) {
    changed = false
    for (const [open, close] of pairs) {
      if (current.startsWith(open) && current.endsWith(close)) {
        current = current
          .slice(open.length, current.length - close.length)
          .trim()
        changed = true
        break
      }
    }
  }
  return current
}

/** Build the draft snippet for a 状态异常 sub-option. */
export function composeStatusAnomalySnippet(
  input: {
    actorName: string
    optionId: StatusAnomalyOptionId
    customText?: string
    causePlayerName?: string
    actionPrefix?: string
  },
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  const actor = input.actorName.trim()
  const prefix = actor ? formatActionPrefix(input.actionPrefix) : ''
  if (lng === 'en') {
    const lead = joinEnActorPrefix(actor, prefix)
    const head = lead ? `${lead} ` : ''
    const causeEn = formatCauseWithEr(input.causePlayerName, 'en')
    switch (input.optionId) {
      case 'poisoned':
        return `${head}${causeEn}became poisoned`
      case 'drunk':
        return `${head}${causeEn}became drunk`
      case 'mad':
        return `${head}${causeEn}became mad`
      case 'recover-poison':
        return `${head}${causeEn}is no longer poisoned`
      case 'recover-drunk':
        return `${head}${causeEn}sobered up`
      case 'recover-mad':
        return `${head}${causeEn}is no longer mad`
      case 'custom-status': {
        const clean = normalizeCustomStatusLabel(input.customText ?? '')
        return clean
          ? `${head}${causeEn}gained status: [${clean}]`
          : `${head}${causeEn}gained status`.trim()
      }
      case 'release-custom-status': {
        const clean = normalizeCustomStatusLabel(input.customText ?? '')
        return clean
          ? `${head}${causeEn}cleared status: [${clean}]`
          : `${head}${causeEn}cleared status`.trim()
      }
    }
  }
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
      const clean = normalizeCustomStatusLabel(input.customText ?? '')
      return clean
        ? `${actor}${prefix}${causeEr}获得状态：【${clean}】`
        : `${actor}${prefix}${causeEr}获得状态`
    }
    case 'release-custom-status': {
      const clean = normalizeCustomStatusLabel(input.customText ?? '')
      return clean
        ? `${actor}${prefix}${causeEr}解除状态：【${clean}】`
        : `${actor}${prefix}${causeEr}解除状态`
    }
  }
}

/** Second-level categories after tapping「死亡/不会死亡/复活」(mini-program post-menu). */
export type DeathReviveCategoryId = 'death' | 'no-death' | 'revive'

/** Third-level options under each「死亡/不会死亡/复活」category. */
export type DeathReviveOptionId =
  | 'died'
  | 'died-by-execution'
  | 'died-for-player'
  | 'no-death'
  | 'executed-no-death-simple'
  | 'revived'

export type DeathReviveOption = {
  id: DeathReviveOptionId
  categoryId: DeathReviveCategoryId
  label: string
  /** Pick a second player (who was substituted). */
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
 * Cause attribution (`因某玩家的能力`) is handled uniformly by CausePlayerBanner above the list.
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
    id: 'died-for-player',
    categoryId: 'death',
    label: '代替某个玩家死亡',
    needsTargetPlayer: true,
    targetPrompt: '代替谁死亡？ — 点选相关玩家',
  },
  {
    id: 'no-death',
    categoryId: 'no-death',
    label: '不会死亡',
    needsTargetPlayer: false,
  },
  {
    id: 'executed-no-death-simple',
    categoryId: 'no-death',
    label: '被处决，但不会死亡',
    needsTargetPlayer: false,
  },
  {
    id: 'revived',
    categoryId: 'revive',
    label: '复活',
    needsTargetPlayer: false,
  },
]

export const DEATH_REVIVE_OPTIONS_EN: DeathReviveOption[] = [
  { id: 'died', categoryId: 'death', label: 'Died', needsTargetPlayer: false },
  {
    id: 'died-by-execution',
    categoryId: 'death',
    label: 'Died by Execution',
    needsTargetPlayer: false,
  },
  {
    id: 'died-for-player',
    categoryId: 'death',
    label: 'Died Instead of Another Player',
    needsTargetPlayer: true,
    targetPrompt: 'Died in place of whom? — Select a player',
  },
  {
    id: 'no-death',
    categoryId: 'no-death',
    label: 'Did Not Die',
    needsTargetPlayer: false,
  },
  {
    id: 'executed-no-death-simple',
    categoryId: 'no-death',
    label: 'Executed, but Did Not Die',
    needsTargetPlayer: false,
  },
  {
    id: 'revived',
    categoryId: 'revive',
    label: 'Resurrected',
    needsTargetPlayer: false,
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

export const DEATH_REVIVE_CATEGORIES_EN: DeathReviveCategory[] = [
  {
    id: 'death',
    label: 'Death',
    options: DEATH_REVIVE_OPTIONS_EN.filter((o) => o.categoryId === 'death'),
  },
  {
    id: 'no-death',
    label: 'No Death / Executed Safely',
    options: DEATH_REVIVE_OPTIONS_EN.filter((o) => o.categoryId === 'no-death'),
  },
  {
    id: 'revive',
    label: 'Resurrect',
    options: DEATH_REVIVE_OPTIONS_EN.filter((o) => o.categoryId === 'revive'),
  },
]

export function getDeathReviveOptions(
  locale?: AppLocale,
): DeathReviveOption[] {
  return (locale ?? getCurrentLocale()) === 'en'
    ? DEATH_REVIVE_OPTIONS_EN
    : DEATH_REVIVE_OPTIONS
}

export function getDeathReviveCategories(
  locale?: AppLocale,
): DeathReviveCategory[] {
  return (locale ?? getCurrentLocale()) === 'en'
    ? DEATH_REVIVE_CATEGORIES_EN
    : DEATH_REVIVE_CATEGORIES
}

/** Build the draft snippet for a 死亡/不会死亡/复活 sub-option. */
export function composeDeathReviveSnippet(
  input: {
    actorName: string
    optionId: DeathReviveOptionId
    targetName?: string
    causePlayerName?: string
    actionPrefix?: string
  },
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  const actor = input.actorName.trim()
  const prefix = actor ? formatActionPrefix(input.actionPrefix) : ''
  const cause = input.causePlayerName?.trim()
  if (lng === 'en') {
    const lead = joinEnActorPrefix(actor, prefix)
    const head = lead ? `${lead} ` : ''
    const causeEn = formatCauseWithEr(cause, 'en')
    switch (input.optionId) {
      case 'died':
        return `${head}${causeEn}died`
      case 'died-by-execution':
        return `${head}${causeEn}died by execution`
      case 'died-for-player': {
        const target = input.targetName?.trim() || '?'
        return `${head}${causeEn}died instead of ${target}`
      }
      case 'no-death':
        return `${head}${causeEn}did not die`
      case 'executed-no-death-simple':
        return cause
          ? `${head}was executed, but due to ${cause}'s ability did not die`
          : `${head}was executed, but did not die`
      case 'revived':
        return `${head}${causeEn}was resurrected`
    }
  }
  const causeEr = formatCauseWithEr(cause)
  switch (input.optionId) {
    case 'died':
      return `${actor}${prefix}${causeEr}死亡了`
    case 'died-by-execution':
      return cause
        ? `${actor}${prefix}因${cause}的能力而死于处决了`
        : `${actor}${prefix}死于处决`
    case 'died-for-player': {
      const target = input.targetName?.trim() || '?'
      return `${actor}${prefix}${causeEr}代替${target}死亡了`
    }
    case 'no-death':
      return `${actor}${prefix}${causeEr}不会死亡`
    case 'executed-no-death-simple':
      return cause
        ? `${actor}${prefix}被处决，但因${cause}的能力不会死亡`
        : `${actor}${prefix}被处决，但不会死亡`
    case 'revived':
      return `${actor}${prefix}${causeEr}复活了`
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

export const ROLE_CHANGE_OPTIONS_EN: RoleChangeOption[] = [
  { id: 'role-only', label: 'Role Changed', needsRole: true, needsAlignment: false },
  {
    id: 'alignment-only',
    label: 'Alignment Changed',
    needsRole: false,
    needsAlignment: true,
  },
  {
    id: 'role-and-alignment',
    label: 'Role & Alignment Changed',
    needsRole: true,
    needsAlignment: true,
  },
]

export function getRoleChangeOptions(locale?: AppLocale): RoleChangeOption[] {
  return (locale ?? getCurrentLocale()) === 'en'
    ? ROLE_CHANGE_OPTIONS_EN
    : ROLE_CHANGE_OPTIONS
}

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

export const ALIGNMENT_CHANGE_OPTIONS_EN: AlignmentChangeOption[] = [
  { id: 'good', label: 'Good' },
  { id: 'evil', label: 'Evil' },
  { id: 'custom', label: 'Custom Alignment', needsCustomText: true },
]

export function getAlignmentChangeOptions(
  locale?: AppLocale,
): AlignmentChangeOption[] {
  return (locale ?? getCurrentLocale()) === 'en'
    ? ALIGNMENT_CHANGE_OPTIONS_EN
    : ALIGNMENT_CHANGE_OPTIONS
}

function resolveAlignmentLabel(
  alignmentId?: AlignmentChangeOptionId,
  customAlignment?: string,
  locale: AppLocale = 'zh-CN',
): string {
  switch (alignmentId) {
    case 'good':
      return locale === 'en' ? 'Good' : '善良阵营'
    case 'evil':
      return locale === 'en' ? 'Evil' : '邪恶阵营'
    case 'custom':
      return normalizeCustomAlignmentLabel(customAlignment ?? '', locale) || '?'
    default:
      return '?'
  }
}

/** Build the draft snippet for a 角色/阵营发生变化 sub-option. */
export function composeRoleChangeSnippet(
  input: {
    actorName: string
    optionId: RoleChangeOptionId
    roleName?: string
    /** Optional cognitive-override actual role (e.g. `@酒鬼`); roleName is the perceived role. */
    overrideRoleName?: string
    alignmentId?: AlignmentChangeOptionId
    customAlignment?: string
    causePlayerName?: string
    actionPrefix?: string
    storytellerPrefix?: boolean
  },
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  const actor = input.actorName.trim()
  const prefix = actor ? formatActionPrefix(input.actionPrefix) : ''
  const formatRolePart = () => {
    const role = input.roleName?.trim() || '?'
    const override = input.overrideRoleName?.trim()
    if (override && override !== role) {
      return lng === 'en'
        ? `${override} (thinks they are ${role})`
        : `${override}（以为自己是${role}）`
    }
    return role
  }

  if (lng === 'en') {
    const lead = input.storytellerPrefix
      ? `Storyteller made ${actor}`
      : joinEnActorPrefix(actor, prefix)
    const head = lead ? `${lead} ` : ''
    const verb = input.storytellerPrefix ? 'become' : 'became'
    const causeEn = input.storytellerPrefix
      ? ''
      : formatCauseBase(input.causePlayerName, 'en')
    switch (input.optionId) {
      case 'role-only':
        return `${head}${causeEn}${verb} ${formatRolePart()}`
      case 'alignment-only': {
        const alignment = resolveAlignmentLabel(
          input.alignmentId,
          input.customAlignment,
          'en',
        )
        return `${head}${causeEn}${verb} ${alignment}`
      }
      case 'role-and-alignment': {
        const alignment = resolveAlignmentLabel(
          input.alignmentId,
          input.customAlignment,
          'en',
        )
        return `${head}${causeEn}${verb} ${alignment} ${formatRolePart()}`
      }
    }
  }

  const stLead = input.storytellerPrefix ? '说书人使' : ''
  const causeBase = input.storytellerPrefix
    ? ''
    : formatCauseBase(input.causePlayerName)
  switch (input.optionId) {
    case 'role-only': {
      return `${stLead}${actor}${prefix}${causeBase}现在是${formatRolePart()}`
    }
    case 'alignment-only': {
      const alignment = resolveAlignmentLabel(
        input.alignmentId,
        input.customAlignment,
      )
      return `${stLead}${actor}${prefix}${causeBase}现在是${alignment}`
    }
    case 'role-and-alignment': {
      const alignment = resolveAlignmentLabel(
        input.alignmentId,
        input.customAlignment,
      )
      return `${stLead}${actor}${prefix}${causeBase}现在是${alignment}的${formatRolePart()}`
    }
  }
}

/** Build the draft snippet for「声称自己的角色」. */
export function composeClaimRoleSnippet(
  input: {
    actorName: string
    roleName?: string
    customClaim?: string
    actionPrefix?: string
  },
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  const actor = input.actorName.trim()
  const prefix = actor ? formatActionPrefix(input.actionPrefix) : ''
  const role = input.roleName?.trim()
  const cleanCustom = (input.customClaim?.trim() ?? '')
    .replace(/^(?:【声称】|\[Claimed\])\s*/i, '')
    .trim()
  const prefixHasClaimTag =
    prefix.includes(CLAIM_PREFIX_TAG) || prefix.includes(CLAIM_PREFIX_TAG_EN)
  if (lng === 'en') {
    const lead = joinEnActorPrefix(actor, prefix)
    const head = lead ? `${lead} ` : ''
    if (role) return `${head}claimed to be ${role}`
    if (cleanCustom) {
      return prefixHasClaimTag
        ? `${head}${cleanCustom}`
        : `${head}${CLAIM_PREFIX_TAG_EN} ${cleanCustom}`
    }
    return `${head}claimed their role`
  }
  if (role) return `${actor}${prefix}声称自己是${role}`
  if (cleanCustom) {
    return prefixHasClaimTag
      ? `${actor}${prefix}${cleanCustom}`
      : `${actor}${prefix}${CLAIM_PREFIX_TAG}${cleanCustom}`
  }
  return `${actor}${prefix}声称了自己的角色`
}

/** Build the draft snippet for「获得了能力」. */
export function composeGainAbilitySnippet(
  input: {
    actorName: string
    roleName?: string
    customAbility?: string
    causePlayerName?: string
    actionPrefix?: string
  },
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  const actor = input.actorName.trim()
  const prefix = actor ? formatActionPrefix(input.actionPrefix) : ''
  const role = input.roleName?.trim()
  const custom = input.customAbility?.trim()
  if (lng === 'en') {
    const lead = joinEnActorPrefix(actor, prefix)
    const head = lead ? `${lead} ` : ''
    const causeEn = formatCauseBase(input.causePlayerName, 'en')
    if (role) return `${head}${causeEn}gained the ${role} ability`
    if (custom) {
      return /\bability$/i.test(custom)
        ? `${head}${causeEn}gained ${custom}`
        : `${head}${causeEn}gained the ${custom} ability`
    }
    return `${head}${causeEn}gained an ability`
  }
  const causeBase = formatCauseBase(input.causePlayerName)
  if (role) return `${actor}${prefix}${causeBase}获得了${role}的能力`
  if (custom) {
    return custom.endsWith('能力')
      ? `${actor}${prefix}${causeBase}获得了${custom}`
      : `${actor}${prefix}${causeBase}获得了${custom}的能力`
  }
  return `${actor}${prefix}${causeBase}获得了能力`
}

export type LoseAbilitySnippetKind =
  | 'role'
  | 'custom'
  | 'all-gained'
  | 'own'
  | 'restore-own'

/** Build the draft snippet for「失去了能力 / 恢复了自身能力」. */
export function composeLoseAbilitySnippet(
  input: {
    actorName: string
    kind: LoseAbilitySnippetKind
    roleName?: string
    customAbility?: string
    causePlayerName?: string
    actionPrefix?: string
  },
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  const actor = input.actorName.trim()
  const prefix = actor ? formatActionPrefix(input.actionPrefix) : ''
  const role = input.roleName?.trim()
  const custom = input.customAbility?.trim()
  if (lng === 'en') {
    const lead = joinEnActorPrefix(actor, prefix)
    const head = lead ? `${lead} ` : ''
    const causeEn = formatCauseBase(input.causePlayerName, 'en')
    switch (input.kind) {
      case 'role':
        return `${head}${causeEn}lost the ${role || '?'} ability`
      case 'custom':
        if (!custom) return `${head}${causeEn}lost a custom ability`
        return /\bability$/i.test(custom)
          ? `${head}${causeEn}lost ${custom}`
          : `${head}${causeEn}lost the ${custom} ability`
      case 'all-gained':
        return `${head}${causeEn}lost all gained abilities`
      case 'own':
        return `${head}${causeEn}lost their own ability`
      case 'restore-own':
        return `${head}${causeEn}regained their own ability`
    }
  }
  const causeBase = formatCauseBase(input.causePlayerName)
  switch (input.kind) {
    case 'role':
      return `${actor}${prefix}${causeBase}失去了${role || '?'}的能力`
    case 'custom':
      if (!custom) return `${actor}${prefix}${causeBase}失去了自定义能力`
      return custom.endsWith('能力')
        ? `${actor}${prefix}${causeBase}失去了${custom}`
        : `${actor}${prefix}${causeBase}失去了${custom}的能力`
    case 'all-gained':
      return `${actor}${prefix}${causeBase}失去了所有额外能力`
    case 'own':
      return `${actor}${prefix}${causeBase}失去了自身能力`
    case 'restore-own':
      return `${actor}${prefix}${causeBase}恢复了自身能力`
  }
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

export const MADNESS_OPTIONS_EN: MadnessOption[] = [
  { id: 'mad-simple', label: 'Mad' },
  { id: 'mad-about-role', label: 'Mad that they are a role', needsRole: true },
  {
    id: 'mad-player-evil',
    label: 'Mad that a player is Evil',
    needsTargetPlayer: true,
  },
  { id: 'recover-mad', label: 'Recovered (no longer mad)' },
  { id: 'mad-custom', label: 'Custom Madness', needsCustomText: true },
]

export function getMadnessOptions(locale?: AppLocale): MadnessOption[] {
  return (locale ?? getCurrentLocale()) === 'en'
    ? MADNESS_OPTIONS_EN
    : MADNESS_OPTIONS
}

function stripLeadingColon(text: string): string {
  return text.replace(/^[：:]\s*/, '')
}

/** Build the draft snippet for a 疯狂 sub-option. */
export function composeMadnessSnippet(
  input: {
    actorName: string
    optionId: MadnessOptionId
    roleName?: string
    targetName?: string
    customText?: string
    causePlayerName?: string
    actionPrefix?: string
  },
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  const actor = input.actorName.trim()
  const prefix = actor ? formatActionPrefix(input.actionPrefix) : ''
  if (lng === 'en') {
    const lead = joinEnActorPrefix(actor, prefix)
    const head = lead ? `${lead} ` : ''
    const causeEn = formatCauseWithEr(input.causePlayerName, 'en')
    switch (input.optionId) {
      case 'mad-simple':
        return `${head}${causeEn}became mad`
      case 'mad-about-role': {
        const role = input.roleName?.trim() || '?'
        return `${head}${causeEn}became mad: claims to be ${role}`
      }
      case 'mad-player-evil': {
        const target = input.targetName?.trim() || '?'
        return `${head}${causeEn}became mad: ${target} is Evil`
      }
      case 'recover-mad':
        return `${head}${causeEn}is no longer mad`
      case 'mad-custom': {
        const custom = stripLeadingColon(input.customText?.trim() || '')
        return custom
          ? `${head}${causeEn}became mad: ${custom}`
          : `${head}${causeEn}became mad`
      }
    }
  }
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
    hint: '自由输入选择对象，支持 @角色 / #玩家',
  },
]

export const CHOOSE_OPTIONS_EN: ChooseOption[] = [
  {
    id: 'choose-players',
    label: 'Choose Players (multi-select)',
    hint: 'e.g. Poisoner, Monk, Fortune Teller, Imp, Chambermaid',
  },
  {
    id: 'choose-role',
    label: 'Choose a Role',
    hint: 'e.g. Philosopher, Courtier, Engineer, Exorcist',
  },
  {
    id: 'choose-player-and-role',
    label: 'Choose Player & Role',
    hint: 'e.g. Pit-Hag, Cerenovus, Gambler',
  },
  {
    id: 'choose-no-one',
    label: 'Chose No One',
    hint: 'Declined ability or chose no target',
  },
  {
    id: 'choose-custom',
    label: 'Custom Choice',
    hint: 'Free text with @Role and #Player mentions',
  },
]

export function getChooseOptions(locale?: AppLocale): ChooseOption[] {
  return (locale ?? getCurrentLocale()) === 'en'
    ? CHOOSE_OPTIONS_EN
    : CHOOSE_OPTIONS
}

/** Build the draft snippet for a「选择」sub-option. */
export function composeChooseSnippet(
  input: {
    actorName: string
    optionId: ChooseOptionId
    targetNames?: readonly string[]
    roleName?: string
    note?: string
    customText?: string
    actionPrefix?: string
  },
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  const actor = input.actorName.trim()
  const prefix = actor ? formatActionPrefix(input.actionPrefix) : ''
  const targets = (input.targetNames ?? [])
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
  const note = input.note?.trim() ?? ''

  if (lng === 'en') {
    const lead = joinEnActorPrefix(actor, prefix)
    const head = lead ? `${lead} ` : ''
    switch (input.optionId) {
      case 'choose-players': {
        const targetStr = targets.length > 0 ? targets.join(', ') : '?'
        if (!note) return `${head}chose ${targetStr}`
        return /^[.,;:!?(\["']/.test(note)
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
    hint: '自由输入信息内容，支持 @角色 / #玩家',
  },
]

export const LEARN_OPTIONS_EN: LearnOption[] = [
  {
    id: 'learn-number',
    label: 'Learned a Number (0 / 1 / 2…)',
    hint: 'e.g. Empath, Chef, Clockmaker, Mathematician, Chambermaid',
  },
  {
    id: 'learn-yes-no',
    label: 'Learned "Yes" or "No"',
    hint: 'e.g. Fortune Teller, Flowergirl, Town Crier, Artist',
  },
  {
    id: 'learn-player-is-role',
    label: 'Learned a Player Is a Role',
    hint: 'e.g. Undertaker, Ravenkeeper, Grandmother',
  },
  {
    id: 'learn-two-players-role',
    label: 'Learned 1 of 2 Players Is a Role',
    hint: 'e.g. Washerwoman, Librarian, Investigator',
  },
  {
    id: 'learn-players',
    label: 'Learned Players (multi-select)',
    hint: 'e.g. Noble, Bounty Hunter, Balloonist',
  },
  {
    id: 'learn-roles',
    label: 'Learned Roles (multi-select)',
    hint: 'e.g. Dreamer, King, Amnesiac',
  },
  {
    id: 'learn-alignment',
    label: 'Learned Alignment (Good / Evil)',
    hint: 'Learned alignment of a player or target',
  },
  {
    id: 'learn-custom',
    label: 'Custom Learned Info',
    hint: 'Free text with @Role and #Player mentions',
  },
]

export function getLearnOptions(locale?: AppLocale): LearnOption[] {
  return (locale ?? getCurrentLocale()) === 'en'
    ? LEARN_OPTIONS_EN
    : LEARN_OPTIONS
}

export const LEARN_NUMBER_SUFFIX_PRESETS: readonly string[] = [
  '',
  '名邪恶玩家',
  '名死亡邪恶玩家',
  '对相邻邪恶玩家',
  '步（恶魔与爪牙距离）',
  '名玩家能力运作异常',
  '名玩家因自身能力被唤醒',
  '个猜测正确的角色',
]

export const LEARN_NUMBER_SUFFIX_PRESETS_EN: readonly string[] = [
  '',
  'evil players',
  'dead evil players',
  'pairs of evil neighbors',
  'steps (Demon to Minion)',
  'malfunctioning players',
  'players woken by their ability',
  'correct guesses',
]

export const LEARN_YES_NO_NOTE_PRESETS: readonly string[] = [
  '其中有恶魔',
  '今天有恶魔投票',
  '今天有爪牙提名',
  '阵营相同',
  '阵营不同',
  '今天有非镇民死亡',
  '受邪恶能力影响',
  '公开声明正确',
]

export const LEARN_YES_NO_NOTE_PRESETS_EN: readonly string[] = [
  'a Demon among them',
  'a Demon voted today',
  'a Minion nominated today',
  'same alignment',
  'different alignment',
  'non-Townsfolk died today',
  'affected by evil ability',
  'public statement true',
]

export const LEARN_PLAYERS_NOTE_PRESETS: readonly string[] = [
  '善良玩家',
  '邪恶玩家',
  '非恶魔玩家',
  '其中有1名邪恶',
  '其中有1人醉酒',
  '推荐交流玩家',
  '角色类型不同',
  '同阵营玩家',
  '是恶魔',
  '其中之一是恶魔',
]

export const LEARN_PLAYERS_NOTE_PRESETS_EN: readonly string[] = [
  'Good players',
  'Evil players',
  'not the Demon',
  '1 of them is Evil',
  '1 of them is the Drunk',
  'recommended to talk to',
  'different character types',
  'same alignment',
  'is the Demon',
  '1 of them is the Demon',
]

export const LEARN_ROLES_NOTE_PRESETS: readonly string[] = [
  '在场',
  '不在场',
  '为恶魔伪装',
  '在场存活',
  '之一是该玩家角色',
  '其中有2个在场',
]

export const LEARN_ROLES_NOTE_PRESETS_EN: readonly string[] = [
  'in play',
  'not in play',
  'Demon bluffs',
  'in play & alive',
  'one is this player',
  '2 of them in play',
]

export const CHOOSE_NOTE_PRESETS: readonly string[] = [
  '施加保护',
  '保护其免于被处决',
  '作为主人',
  '施加诅咒',
  '守护',
  '投票算作三票',
  '投票算作负数',
  '查验相关词语',
  '使其得知身份',
  '疯狂指认对方邪恶',
  '恢复能力至黄昏',
  '交换座位',
]

export const CHOOSE_NOTE_PRESETS_EN: readonly string[] = [
  'protected',
  'safe from execution',
  'as Master',
  'cursed',
  'guarded',
  'vote counts as 3',
  'vote counts negatively',
  'checked word',
  'shown identity',
  'mad that target is Evil',
  'ability restored until dusk',
  'swapped seats',
]

export function getLearnNumberSuffixPresets(
  locale?: AppLocale,
): readonly string[] {
  return (locale ?? getCurrentLocale()) === 'en'
    ? LEARN_NUMBER_SUFFIX_PRESETS_EN
    : LEARN_NUMBER_SUFFIX_PRESETS
}

export function getLearnYesNoNotePresets(
  locale?: AppLocale,
): readonly string[] {
  return (locale ?? getCurrentLocale()) === 'en'
    ? LEARN_YES_NO_NOTE_PRESETS_EN
    : LEARN_YES_NO_NOTE_PRESETS
}

export function getLearnPlayersNotePresets(
  locale?: AppLocale,
): readonly string[] {
  return (locale ?? getCurrentLocale()) === 'en'
    ? LEARN_PLAYERS_NOTE_PRESETS_EN
    : LEARN_PLAYERS_NOTE_PRESETS
}

export function getLearnRolesNotePresets(
  locale?: AppLocale,
): readonly string[] {
  return (locale ?? getCurrentLocale()) === 'en'
    ? LEARN_ROLES_NOTE_PRESETS_EN
    : LEARN_ROLES_NOTE_PRESETS
}

export function getChooseNotePresets(
  locale?: AppLocale,
): readonly string[] {
  return (locale ?? getCurrentLocale()) === 'en'
    ? CHOOSE_NOTE_PRESETS_EN
    : CHOOSE_NOTE_PRESETS
}

/** Build the draft snippet for a「得知」sub-option. */
export function composeLearnSnippet(
  input: {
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
  },
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  const actor = input.actorName.trim()
  const prefix = actor ? formatActionPrefix(input.actionPrefix) : ''
  const targets = (input.targetNames ?? [])
    .map((t) => t.trim())
    .filter((t) => t.length > 0)
  const roles = (input.roleNames ?? [])
    .map((r) => r.trim())
    .filter((r) => r.length > 0)
  const note = input.note?.trim() ?? ''

  if (lng === 'en') {
    const lead = joinEnActorPrefix(actor, prefix)
    const head = lead ? `${lead} ` : ''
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
        const custom = stripLeadingColon(input.customText?.trim() || '')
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
 * comma between two independent clauses when neither side already
 * has boundary punctuation.
 */
export function appendRecordSnippet(
  current: string,
  snippet: string,
  locale?: AppLocale,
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
  const lng = locale ?? getCurrentLocale()
  return lng === 'en' ? `${trimmed}, ${next}` : `${trimmed}，${next}`
}

/** Finalize a record draft with optional period terminator. */
export function formatRecordFinalText(
  raw: string,
  endWithPeriod: boolean,
  locale?: AppLocale,
): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  if (
    endWithPeriod &&
    !/[。.!！？?…]$/.test(stripTextColorMarkup(trimmed).trim())
  ) {
    return (locale ?? getCurrentLocale()) === 'en'
      ? `${trimmed}.`
      : `${trimmed}。`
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
