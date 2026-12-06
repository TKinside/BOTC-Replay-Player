import {
  normalizeCustomAlignmentLabel,
  playerMentionToken,
} from '@/lib/customTextCompose'

/**
 * Group & storyteller entities shared by:
 * 1. 「添加记录」→ 说书人 / 群体记录
 * 2. 「添加自定义文本」→ 行动者 / 目标 dropdowns
 */
export type GroupEntityId =
  | 'all-players'
  | 'townsfolk'
  | 'minions'
  | 'outsiders'
  | 'demons'
  | 'good-players'
  | 'evil-players'
  | 'storyteller'

export type GroupEntityTone = 'neutral' | 'good' | 'evil'

export type GroupEntityDef = {
  id: GroupEntityId
  label: string
  tone: GroupEntityTone
  /** Optional short subtitle shown on the root grid button. */
  hint?: string
}

export const GROUP_ENTITY_OPTIONS: GroupEntityDef[] = [
  { id: 'all-players', label: '全体玩家', tone: 'neutral' },
  { id: 'townsfolk', label: '镇民们', tone: 'good' },
  { id: 'minions', label: '爪牙们', tone: 'evil', hint: '小怪宝等行为' },
  { id: 'outsiders', label: '外来者们', tone: 'good' },
  { id: 'demons', label: '恶魔们', tone: 'evil' },
  { id: 'good-players', label: '善良玩家', tone: 'good' },
  { id: 'evil-players', label: '邪恶玩家', tone: 'evil' },
  { id: 'storyteller', label: '说书人', tone: 'neutral' },
]

export const GROUP_ENTITY_VALUE_PREFIX = 'group:'

export function groupEntitySelectValue(id: GroupEntityId): string {
  return `${GROUP_ENTITY_VALUE_PREFIX}${id}`
}

export function parseGroupEntitySelectValue(
  value: string,
): GroupEntityId | null {
  if (!value.startsWith(GROUP_ENTITY_VALUE_PREFIX)) return null
  const raw = value.slice(GROUP_ENTITY_VALUE_PREFIX.length)
  const hit = GROUP_ENTITY_OPTIONS.find((g) => g.id === raw)
  return hit ? hit.id : null
}

export function getGroupEntity(id: GroupEntityId): GroupEntityDef {
  return (
    GROUP_ENTITY_OPTIONS.find((g) => g.id === id) ?? GROUP_ENTITY_OPTIONS[0]!
  )
}

/** The 4 faction-based groups whose log entries list their included players. */
export const FACTION_GROUP_IDS: readonly GroupEntityId[] = [
  'townsfolk',
  'minions',
  'outsiders',
  'demons',
]

export function isFactionGroupId(id: GroupEntityId): boolean {
  return FACTION_GROUP_IDS.includes(id)
}

/** The 7 player-member groups (all group entities except storyteller) that share universal player actions. */
export const PLAYER_GROUP_IDS: readonly GroupEntityId[] = [
  'all-players',
  'townsfolk',
  'minions',
  'outsiders',
  'demons',
  'good-players',
  'evil-players',
]

export function isPlayerGroupId(id: GroupEntityId): boolean {
  return PLAYER_GROUP_IDS.includes(id)
}

/**
 * Format a group actor prefix for log text.
 * For 镇民们 / 爪牙们 / 外来者们 / 恶魔们, appends included player tokens in parentheses
 * when at least one member exists (e.g. `爪牙们（@#p1、@#p2）`).
 */
export function formatGroupActorLabel(
  groupId: GroupEntityId,
  memberTokens?: readonly string[],
): string {
  const base = getGroupEntity(groupId).label
  if (!isFactionGroupId(groupId)) return base
  const clean = (memberTokens ?? []).map((t) => t.trim()).filter(Boolean)
  if (clean.length === 0) return base
  return `${base}（${clean.join('、')}）`
}

/**
 * Convert an actor/target `<select>` value into its log string token:
 * - `group:<id>` -> group display label (e.g. `爪牙们`, `说书人`)
 * - `<playerId>` -> `@#<playerId>` mention token
 * - `''` -> `''`
 */
export function resolveActorOrTargetMention(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ''
  const groupId = parseGroupEntitySelectValue(trimmed)
  if (groupId) return getGroupEntity(groupId).label
  return playerMentionToken(trimmed)
}

/** True when a `<select>` value represents an individual player seat id (not empty or group). */
export function isPlayerActorOrTargetId(value: string): boolean {
  const trimmed = value.trim()
  return trimmed.length > 0 && parseGroupEntitySelectValue(trimmed) === null
}

export type GroupSubActionKind =
  | 'instant'
  | 'instant-minions'
  | 'pick-player'
  | 'pick-role'
  | 'pick-player-then-role'
  | 'pick-multi-roles'
  | 'sub-menu'
  | 'custom-composer'

export type GroupSubAction = {
  id: string
  label: string
  kind: GroupSubActionKind
  /** Header prompt when picking a player. */
  playerPrompt?: string
  /** Header prompt when picking a role (or multiple roles). */
  rolePrompt?: string
  /** Max roles allowed for `pick-multi-roles` (default 3). */
  maxRoles?: number
  /** Pre-selected actionId when opening `custom-composer`. */
  defaultActionId?: string
  /** Child sub-actions when `kind === 'sub-menu'`. */
  children?: GroupSubAction[]
}

/**
 * Central sub-action catalog for each group entity in「添加记录」.
 * Add or extend options here rather than hard-coding branches in the modal.
 */
export const GROUP_SUB_ACTIONS: Record<GroupEntityId, GroupSubAction[]> = {
  'all-players': [
    {
      id: 'all-player-is-role',
      label: '得知某名玩家是某个角色',
      kind: 'pick-player-then-role',
      playerPrompt: '得知哪名玩家？ — 点选玩家',
      rolePrompt: '得知该玩家是什么角色？ — 点选剧本角色',
    },
    {
      id: 'all-custom',
      label: '自定义',
      kind: 'custom-composer',
    },
  ],
  minions: [
    {
      id: 'minions-babysit',
      label: '一起决定由谁照顾小怪宝',
      kind: 'pick-player',
      playerPrompt: '由谁照顾小怪宝？ — 点选玩家',
    },
    {
      id: 'minions-learn-together',
      label: '一起得知',
      kind: 'sub-menu',
      children: [
        {
          id: 'minions-learn-role-in-play',
          label: '某个角色在场',
          kind: 'pick-role',
          rolePrompt: '一起得知哪个角色在场？ — 点选剧本角色',
        },
        {
          id: 'minions-learn-custom',
          label: '自定义',
          kind: 'custom-composer',
          defaultActionId: 'learn',
        },
      ],
    },
    {
      id: 'minions-custom',
      label: '自定义',
      kind: 'custom-composer',
    },
  ],
  townsfolk: [
    {
      id: 'townsfolk-player-is-role',
      label: '得知某名玩家是某个角色',
      kind: 'pick-player-then-role',
      playerPrompt: '得知哪名玩家？ — 点选玩家',
      rolePrompt: '得知该玩家是什么角色？ — 点选剧本角色',
    },
    {
      id: 'townsfolk-role-in-play',
      label: '得知某个角色在场',
      kind: 'pick-role',
      rolePrompt: '得知哪个角色在场？ — 点选剧本角色',
    },
    {
      id: 'townsfolk-custom',
      label: '自定义',
      kind: 'custom-composer',
    },
  ],
  outsiders: [
    {
      id: 'outsiders-player-is-role',
      label: '得知某名玩家是某个角色',
      kind: 'pick-player-then-role',
      playerPrompt: '得知哪名玩家？ — 点选玩家',
      rolePrompt: '得知该玩家是什么角色？ — 点选剧本角色',
    },
    {
      id: 'outsiders-role-in-play',
      label: '得知某个角色在场',
      kind: 'pick-role',
      rolePrompt: '得知哪个角色在场？ — 点选剧本角色',
    },
    {
      id: 'outsiders-custom',
      label: '自定义',
      kind: 'custom-composer',
    },
  ],
  demons: [
    {
      id: 'demons-three-bluffs',
      label: '得知3个不在场角色',
      kind: 'pick-multi-roles',
      rolePrompt: '选择不在场角色（最多 3 个）',
      maxRoles: 3,
    },
    {
      id: 'demons-which-minions',
      label: '得知哪些玩家是爪牙',
      kind: 'instant-minions',
    },
    {
      id: 'demons-role-in-play',
      label: '得知某个角色在场',
      kind: 'pick-role',
      rolePrompt: '得知哪个角色在场？ — 点选剧本角色',
    },
    {
      id: 'demons-custom',
      label: '自定义',
      kind: 'custom-composer',
    },
  ],
  'good-players': [
    {
      id: 'good-player-is-role',
      label: '得知某名玩家是某个角色',
      kind: 'pick-player-then-role',
      playerPrompt: '得知哪名玩家？ — 点选玩家',
      rolePrompt: '得知该玩家是什么角色？ — 点选剧本角色',
    },
    {
      id: 'good-role-in-play',
      label: '得知某个角色在场',
      kind: 'pick-role',
      rolePrompt: '得知哪个角色在场？ — 点选剧本角色',
    },
    {
      id: 'good-custom',
      label: '自定义',
      kind: 'custom-composer',
    },
  ],
  'evil-players': [
    {
      id: 'evil-recognize',
      label: '互相确认身份',
      kind: 'instant',
    },
    {
      id: 'evil-player-is-role',
      label: '得知某名玩家是某个角色',
      kind: 'pick-player-then-role',
      playerPrompt: '得知哪名玩家？ — 点选玩家',
      rolePrompt: '得知该玩家是什么角色？ — 点选剧本角色',
    },
    {
      id: 'evil-role-in-play',
      label: '得知某个角色在场',
      kind: 'pick-role',
      rolePrompt: '得知哪个角色在场？ — 点选剧本角色',
    },
    {
      id: 'evil-custom',
      label: '自定义',
      kind: 'custom-composer',
    },
  ],
  storyteller: [
    {
      id: 'st-three-out',
      label: '告知玩家：3个不在场角色',
      kind: 'pick-multi-roles',
      rolePrompt: '选择告知的不在场角色（最多 3 个）',
      maxRoles: 3,
    },
    {
      id: 'st-which-minions',
      label: '告知玩家：哪些玩家是爪牙',
      kind: 'instant-minions',
    },
    {
      id: 'st-player-is-role',
      label: '告知玩家：某名玩家是某个角色',
      kind: 'pick-player-then-role',
      playerPrompt: '告知哪名玩家？ — 点选玩家',
      rolePrompt: '告知该玩家是什么角色？ — 点选剧本角色',
    },
    {
      id: 'st-role-in-play',
      label: '告知玩家：某个角色在场',
      kind: 'pick-role',
      rolePrompt: '告知哪个角色在场？ — 点选剧本角色',
    },
    {
      id: 'st-added-role',
      label: '加入角色',
      kind: 'pick-role',
      rolePrompt: '加入了哪个角色？ — 点选剧本角色',
    },
    {
      id: 'st-pretend-role',
      label: '假装某个角色在场',
      kind: 'pick-role',
      rolePrompt: '假装哪个角色在场？ — 点选剧本角色',
    },
    {
      id: 'st-pick-one',
      label: '选择1名玩家',
      kind: 'pick-player',
      playerPrompt: '选择了哪名玩家？ — 点选玩家',
    },
    {
      id: 'st-make-mad',
      label: '使某名玩家疯狂',
      kind: 'pick-player',
      playerPrompt: '使哪名玩家疯狂？ — 点选玩家',
    },
    {
      id: 'st-custom',
      label: '自定义',
      kind: 'custom-composer',
    },
  ],
}

/** Compose the log snippet for a group or storyteller sub-action. */
export function composeGroupSubActionSnippet(input: {
  groupId: GroupEntityId
  actionId: string
  /** Member player tokens for 镇民们 / 爪牙们 / 外来者们 / 恶魔们. */
  actorMemberTokens?: readonly string[]
  playerToken?: string
  roleMention?: string
  roleMentions?: readonly string[]
  minionTokens?: readonly string[]
}): string {
  const actor = formatGroupActorLabel(input.groupId, input.actorMemberTokens)
  const player = input.playerToken?.trim() || '?'
  const role = input.roleMention?.trim() || '?'
  const roles = (input.roleMentions ?? []).filter((r) => r.trim().length > 0)
  const minions = (input.minionTokens ?? []).filter((m) => m.trim().length > 0)

  switch (input.actionId) {
    case 'minions-babysit':
      return `${actor}一起决定了由${player}照顾小怪宝`
    case 'minions-learn-role-in-play':
      return `${actor}一起得知了：${role}在场`

    case 'all-player-is-role':
    case 'townsfolk-player-is-role':
    case 'outsiders-player-is-role':
    case 'good-player-is-role':
    case 'evil-player-is-role':
      return `${actor}得知了：${player}是${role}`

    case 'townsfolk-role-in-play':
    case 'outsiders-role-in-play':
    case 'demons-role-in-play':
    case 'good-role-in-play':
    case 'evil-role-in-play':
      return `${actor}得知了：${role}在场`

    case 'demons-three-bluffs':
      return roles.length > 0
        ? `${actor}得知了3个不在场角色：${roles.join('、')}`
        : `${actor}得知了3个不在场角色`
    case 'demons-which-minions':
      return minions.length > 0
        ? `${actor}得知了爪牙是：${minions.join('、')}`
        : `${actor}得知了哪些玩家是爪牙`

    case 'evil-recognize':
      return `${actor}互相确认了身份`

    case 'st-three-out':
      return roles.length > 0
        ? `${actor}告知了玩家3个不在场角色：${roles.join('、')}`
        : `${actor}告知了玩家3个不在场角色`
    case 'st-which-minions':
      return minions.length > 0
        ? `${actor}告知了玩家：爪牙是${minions.join('、')}`
        : `${actor}告知了玩家：哪些玩家是爪牙`
    case 'st-player-is-role':
      return `${actor}告知了玩家：${player}是${role}`
    case 'st-role-in-play':
      return `${actor}告知了玩家：${role}在场`
    case 'st-added-role':
      return `${actor}加入了${role}`
    case 'st-pretend-role':
      return `${actor}假装${role}在场`
    case 'st-pick-one':
      return `${actor}选择了${player}`
    case 'st-make-mad':
      return `${actor}使${player}疯狂了`

    default:
      return actor
  }
}

/**
 * Extensible global record actions shown in「添加记录」→ 全局功能.
 * Future global tools (e.g. 传奇角色触发 / 特殊规则) can be added here.
 */
export type GlobalRecordActionId =
  | 'announce-winner'
  | 'field-stats-report'
  | 'global-announcement'

export type GlobalRecordActionDef = {
  id: GlobalRecordActionId
  label: string
  hint: string
}

export const GLOBAL_RECORD_ACTIONS: GlobalRecordActionDef[] = [
  {
    id: 'announce-winner',
    label: '宣布胜负',
    hint: '善良 / 邪恶 / 自定义阵营 / 平局',
  },
  {
    id: 'field-stats-report',
    label: '插入场上信息统计报告',
    hint: '昨夜死活 / 存活人数 / 存活列表 / 今日投票 / 阵营汇总',
  },
  {
    id: 'global-announcement',
    label: '全局公告 / 特殊事件',
    hint: '自由记录阶段性全局变化',
  },
]

export type AnnounceWinnerOptionId =
  | 'good-wins'
  | 'evil-wins'
  | 'custom-wins'
  | 'draw'

export type AnnounceWinnerOption = {
  id: AnnounceWinnerOptionId
  label: string
  tone: GroupEntityTone
  needsCustomText?: boolean
}

export const ANNOUNCE_WINNER_OPTIONS: AnnounceWinnerOption[] = [
  { id: 'good-wins', label: '善良阵营获胜', tone: 'good' },
  { id: 'evil-wins', label: '邪恶阵营获胜', tone: 'evil' },
  {
    id: 'custom-wins',
    label: '自定义阵营获胜',
    tone: 'neutral',
    needsCustomText: true,
  },
  { id: 'draw', label: '平局 / 游戏终止', tone: 'neutral' },
]

export function composeAnnounceWinnerSnippet(input: {
  optionId: AnnounceWinnerOptionId
  customAlignment?: string
}): string {
  switch (input.optionId) {
    case 'good-wins':
      return '游戏结束，善良阵营获胜'
    case 'evil-wins':
      return '游戏结束，邪恶阵营获胜'
    case 'custom-wins': {
      const label = normalizeCustomAlignmentLabel(input.customAlignment ?? '')
      return label ? `游戏结束，${label}获胜` : '游戏结束'
    }
    case 'draw':
      return '游戏结束，本局平局'
  }
}
