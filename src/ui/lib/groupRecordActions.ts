import { getCurrentLocale, type AppLocale } from '@/i18n'
import {
  normalizeCustomAlignmentLabel,
  playerMentionToken,
} from '@/lib/customTextCompose'
import { AWARD_TONE_PALETTE } from '@/lib/customAwards'
import type { AwardToneId } from '@/domain'
import {
  ANY_PLAYER_GROUP_QUICK_ACTION_KEY,
  groupQuickActionKey,
  STORYTELLER_QUICK_ACTION_KEY,
} from '@/lib/customRoleQuickActions'
import {
  FACTION_GROUP_IDS,
  GROUP_ENTITY_VALUE_PREFIX,
  PLAYER_GROUP_IDS,
  groupEntitySelectValue,
  isFactionGroupId,
  isPlayerGroupId,
  parseGroupEntitySelectValue,
  type GroupEntityId,
  type GroupEntityTone,
} from '@/lib/groupHighlight'

/** Scope option descriptor shared by group/storyteller quick action modals. */
export interface GroupScopeOption {
  key: string
  label: string
  tone: GroupEntityTone
}

/** 2-pill scope switcher for player-group quick actions (specific group vs all player groups). */
export function buildPlayerGroupScopePair(
  groupId: GroupEntityId,
  locale: AppLocale = getCurrentLocale(),
): GroupScopeOption[] {
  const def = getGroupEntity(groupId, locale)
  return [
    {
      key: groupQuickActionKey(groupId),
      label: locale === 'en' ? `${def.label} only` : `仅${def.label}`,
      tone: def.tone,
    },
    {
      key: ANY_PLAYER_GROUP_QUICK_ACTION_KEY,
      label: locale === 'en' ? 'All player groups' : '全部玩家群体通用',
      tone: 'neutral',
    },
  ]
}

/** 9-pill scope switcher for Script Library / Settings (Storyteller, all player groups, and 7 groups). */
export function buildAllGroupScopeOptions(
  locale: AppLocale = getCurrentLocale(),
): GroupScopeOption[] {
  const byId = new Map(getGroupEntityOptions(locale).map((g) => [g.id, g]))
  const st = byId.get('storyteller')!
  const out: GroupScopeOption[] = [
    { key: STORYTELLER_QUICK_ACTION_KEY, label: st.label, tone: st.tone },
    {
      key: ANY_PLAYER_GROUP_QUICK_ACTION_KEY,
      label: locale === 'en' ? 'All player groups' : '全部玩家群体通用',
      tone: 'neutral',
    },
  ]
  for (const id of PLAYER_GROUP_IDS) {
    const def = byId.get(id)!
    out.push({ key: groupQuickActionKey(id), label: def.label, tone: def.tone })
  }
  return out
}
import type { PlayerRecordActionId } from './playerRecordActions'

export {
  FACTION_GROUP_IDS,
  GROUP_ENTITY_VALUE_PREFIX,
  PLAYER_GROUP_IDS,
  groupEntitySelectValue,
  isFactionGroupId,
  isPlayerGroupId,
  parseGroupEntitySelectValue,
  type GroupEntityId,
  type GroupEntityTone,
}

/**
 * Group & storyteller entities shared by:
 * 1. 「添加记录」→ 说书人 / 群体记录
 * 2. 「添加自定义文本」→ 行动者 / 目标 dropdowns
 */
export type GroupEntityDef = {
  id: GroupEntityId
  label: string
  tone: GroupEntityTone
  /** Optional short subtitle shown on the root grid button. */
  hint?: string
}

export const GROUP_ENTITY_OPTIONS: GroupEntityDef[] = [
  { id: 'all-players', label: '全体玩家', tone: 'all' },
  { id: 'townsfolk', label: '镇民们', tone: 'good' },
  { id: 'minions', label: '爪牙们', tone: 'evil', hint: '小怪宝等行为' },
  { id: 'outsiders', label: '外来者们', tone: 'good' },
  { id: 'demons', label: '恶魔们', tone: 'evil' },
  { id: 'good-players', label: '善良玩家', tone: 'good' },
  { id: 'evil-players', label: '邪恶玩家', tone: 'evil' },
  { id: 'storyteller', label: '说书人', tone: 'storyteller' },
]

export const GROUP_ENTITY_OPTIONS_EN: GroupEntityDef[] = [
  { id: 'all-players', label: 'All players', tone: 'all' },
  { id: 'townsfolk', label: 'Townsfolk', tone: 'good' },
  { id: 'minions', label: 'Minions', tone: 'evil', hint: 'Lil’ Monsta & group acts' },
  { id: 'outsiders', label: 'Outsiders', tone: 'good' },
  { id: 'demons', label: 'Demons', tone: 'evil' },
  { id: 'good-players', label: 'Good players', tone: 'good' },
  { id: 'evil-players', label: 'Evil players', tone: 'evil' },
  { id: 'storyteller', label: 'Storyteller', tone: 'storyteller' },
]

export function getGroupEntityOptions(
  locale: AppLocale = getCurrentLocale(),
): GroupEntityDef[] {
  return locale === 'en' ? GROUP_ENTITY_OPTIONS_EN : GROUP_ENTITY_OPTIONS
}

export function getGroupEntity(
  id: GroupEntityId,
  locale: AppLocale = getCurrentLocale(),
): GroupEntityDef {
  const list = getGroupEntityOptions(locale)
  return list.find((g) => g.id === id) ?? list[0]!
}

/**
 * Format a group actor prefix for log text.
 * For 镇民们 / 爪牙们 / 外来者们 / 恶魔们, appends included player tokens in parentheses
 * when at least one member exists (e.g. `爪牙们（@#p1、@#p2）`).
 */
export function formatGroupActorLabel(
  groupId: GroupEntityId,
  memberTokens?: readonly string[],
  locale: AppLocale = getCurrentLocale(),
): string {
  const base = getGroupEntity(groupId, locale).label
  if (!isFactionGroupId(groupId)) return base
  const clean = (memberTokens ?? []).map((t) => t.trim()).filter(Boolean)
  if (clean.length === 0) return base
  return locale === 'en'
    ? `${base} (${clean.join(', ')})`
    : `${base}（${clean.join('、')}）`
}

/**
 * Convert an actor/target `<select>` value into its log string token:
 * - `group:<id>` -> group display label (e.g. `爪牙们` / `Minions`)
 * - `<playerId>` -> `@#<playerId>` mention token
 * - `''` -> `''`
 */
export function resolveActorOrTargetMention(
  value: string,
  locale: AppLocale = getCurrentLocale(),
): string {
  const trimmed = value.trim()
  if (!trimmed) return ''
  const groupId = parseGroupEntitySelectValue(trimmed)
  if (groupId) return getGroupEntity(groupId, locale).label
  return playerMentionToken(trimmed)
}

/** True when a `<select>` value represents an individual player seat id (not empty or group). */
export function isPlayerActorOrTargetId(value: string): boolean {
  const trimmed = value.trim()
  return trimmed.length > 0 && parseGroupEntitySelectValue(trimmed) === null
}

export type StorytellerActionCategoryId =
  | 'inform'
  | 'ruling'
  | 'setup-roles'
  | 'custom'

export const STORYTELLER_ACTION_CATEGORIES: readonly {
  id: StorytellerActionCategoryId
  label: string
  description: string
}[] = [
  {
    id: 'inform',
    label: '信息告知',
    description: '首夜魔典信息与角色揭示',
  },
  {
    id: 'ruling',
    label: '裁决与状态干预',
    description: '自动同步圆桌生死与异常标记',
  },
  {
    id: 'setup-roles',
    label: '局势与角色调整',
    description: '传奇、旅行者与在场角色变更',
  },
  {
    id: 'custom',
    label: '自由记录',
    description: '自定义说书人事件',
  },
]

export const STORYTELLER_ACTION_CATEGORIES_EN: readonly {
  id: StorytellerActionCategoryId
  label: string
  description: string
}[] = [
  {
    id: 'inform',
    label: 'Inform & Reveal',
    description: 'First-night Grimoire info & role reveals',
  },
  {
    id: 'ruling',
    label: 'Rulings & Status Sync',
    description: 'Auto-sync life state & anomaly pills on circle',
  },
  {
    id: 'setup-roles',
    label: 'Setup & Role Changes',
    description: 'Fabled, Travelers & in-play role adjustments',
  },
  {
    id: 'custom',
    label: 'Freeform Entry',
    description: 'Custom Storyteller log event',
  },
]

export function getStorytellerActionCategories(
  locale: AppLocale = getCurrentLocale(),
) {
  return locale === 'en'
    ? STORYTELLER_ACTION_CATEGORIES_EN
    : STORYTELLER_ACTION_CATEGORIES
}

export type GroupSubActionIconId =
  | 'bluffs'
  | 'minions'
  | 'reveal-player'
  | 'reveal-role'
  | 'execute'
  | 'death'
  | 'revive'
  | 'mad'
  | 'poison'
  | 'drunk'
  | 'cleanse'
  | 'choose'
  | 'add-role'
  | 'remove-role'
  | 'pretend'
  | 'exile'
  | 'babysit'
  | 'recognize'
  | 'learn'
  | 'award'
  | 'use-ability'
  | 'custom'

export type GroupSubActionStatusEffect =
  | 'dead'
  | 'alive'
  | 'poisoned'
  | 'drunk'
  | 'mad'
  | 'clear-anomalies'

export type GroupSubActionKind =
  | 'instant'
  | 'instant-minions'
  | 'pick-player'
  | 'pick-role'
  | 'pick-player-then-role'
  | 'pick-multi-roles'
  | 'grant-award'
  | 'sub-menu'
  | 'custom-composer'

export type GroupSubAction = {
  id: string
  label: string
  kind: GroupSubActionKind
  /** Category inside the Storyteller menu. */
  category?: StorytellerActionCategoryId
  /** Short muted hint shown on 2-column action cards. */
  hint?: string
  /** Monochrome icon key rendered by RecordGroupSteps. */
  icon?: GroupSubActionIconId
  /** Log icon written into payload.logIcons for timeline display. */
  logIcon?: PlayerRecordActionId
  /** True when the action supports choosing an optional inform recipient. */
  supportsRecipient?: boolean
  /** Optional round-table status sync applied when committing a player target. */
  statusEffect?: GroupSubActionStatusEffect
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
      hint: '点选玩家与剧本角色',
      icon: 'reveal-player',
      logIcon: 'learn',
      kind: 'pick-player-then-role',
      playerPrompt: '得知哪名玩家？ — 点选玩家',
      rolePrompt: '得知该玩家是什么角色？ — 点选剧本角色',
    },
    {
      id: 'all-custom',
      label: '自定义',
      hint: '自由填写群体文本',
      icon: 'custom',
      logIcon: 'custom',
      kind: 'custom-composer',
    },
  ],
  minions: [
    {
      id: 'minions-babysit',
      label: '一起决定由谁照顾小怪宝',
      hint: '指定小怪宝持有者',
      icon: 'babysit',
      logIcon: 'choose',
      kind: 'pick-player',
      playerPrompt: '由谁照顾小怪宝？ — 点选玩家',
    },
    {
      id: 'minions-learn-together',
      label: '一起得知',
      hint: '在场角色或自定义',
      icon: 'learn',
      logIcon: 'learn',
      kind: 'sub-menu',
      children: [
        {
          id: 'minions-learn-role-in-play',
          label: '某个角色在场',
          hint: '点选剧本角色',
          icon: 'reveal-role',
          logIcon: 'learn',
          kind: 'pick-role',
          rolePrompt: '一起得知哪个角色在场？ — 点选剧本角色',
        },
        {
          id: 'minions-learn-custom',
          label: '自定义',
          hint: '使用自定义「得知」句式',
          icon: 'custom',
          logIcon: 'learn',
          kind: 'custom-composer',
          defaultActionId: 'learn',
        },
      ],
    },
    {
      id: 'minions-custom',
      label: '自定义',
      hint: '自由填写爪牙动作',
      icon: 'custom',
      logIcon: 'custom',
      kind: 'custom-composer',
    },
  ],
  townsfolk: [
    {
      id: 'townsfolk-player-is-role',
      label: '得知某名玩家是某个角色',
      hint: '点选玩家与剧本角色',
      icon: 'reveal-player',
      logIcon: 'learn',
      kind: 'pick-player-then-role',
      playerPrompt: '得知哪名玩家？ — 点选玩家',
      rolePrompt: '得知该玩家是什么角色？ — 点选剧本角色',
    },
    {
      id: 'townsfolk-role-in-play',
      label: '得知某个角色在场',
      hint: '点选剧本角色',
      icon: 'reveal-role',
      logIcon: 'learn',
      kind: 'pick-role',
      rolePrompt: '得知哪个角色在场？ — 点选剧本角色',
    },
    {
      id: 'townsfolk-custom',
      label: '自定义',
      hint: '自由填写镇民行动',
      icon: 'custom',
      logIcon: 'custom',
      kind: 'custom-composer',
    },
  ],
  outsiders: [
    {
      id: 'outsiders-player-is-role',
      label: '得知某名玩家是某个角色',
      hint: '点选玩家与剧本角色',
      icon: 'reveal-player',
      logIcon: 'learn',
      kind: 'pick-player-then-role',
      playerPrompt: '得知哪名玩家？ — 点选玩家',
      rolePrompt: '得知该玩家是什么角色？ — 点选剧本角色',
    },
    {
      id: 'outsiders-role-in-play',
      label: '得知某个角色在场',
      hint: '点选剧本角色',
      icon: 'reveal-role',
      logIcon: 'learn',
      kind: 'pick-role',
      rolePrompt: '得知哪个角色在场？ — 点选剧本角色',
    },
    {
      id: 'outsiders-custom',
      label: '自定义',
      hint: '自由填写外来者行动',
      icon: 'custom',
      logIcon: 'custom',
      kind: 'custom-composer',
    },
  ],
  demons: [
    {
      id: 'demons-three-bluffs',
      label: '得知3个不在场角色',
      hint: '恶魔魔典伪装 · 最多3角',
      icon: 'bluffs',
      logIcon: 'learn',
      kind: 'pick-multi-roles',
      rolePrompt: '选择不在场角色（最多 3 个）',
      maxRoles: 3,
    },
    {
      id: 'demons-which-minions',
      label: '得知哪些玩家是爪牙',
      hint: '自动列举在场爪牙',
      icon: 'minions',
      logIcon: 'learn',
      kind: 'instant-minions',
    },
    {
      id: 'demons-role-in-play',
      label: '得知某个角色在场',
      hint: '点选剧本角色',
      icon: 'reveal-role',
      logIcon: 'learn',
      kind: 'pick-role',
      rolePrompt: '得知哪个角色在场？ — 点选剧本角色',
    },
    {
      id: 'demons-custom',
      label: '自定义',
      hint: '自由填写恶魔行动',
      icon: 'custom',
      logIcon: 'custom',
      kind: 'custom-composer',
    },
  ],
  'good-players': [
    {
      id: 'good-player-is-role',
      label: '得知某名玩家是某个角色',
      hint: '点选玩家与剧本角色',
      icon: 'reveal-player',
      logIcon: 'learn',
      kind: 'pick-player-then-role',
      playerPrompt: '得知哪名玩家？ — 点选玩家',
      rolePrompt: '得知该玩家是什么角色？ — 点选剧本角色',
    },
    {
      id: 'good-role-in-play',
      label: '得知某个角色在场',
      hint: '点选剧本角色',
      icon: 'reveal-role',
      logIcon: 'learn',
      kind: 'pick-role',
      rolePrompt: '得知哪个角色在场？ — 点选剧本角色',
    },
    {
      id: 'good-custom',
      label: '自定义',
      hint: '自由填写善良群体行动',
      icon: 'custom',
      logIcon: 'custom',
      kind: 'custom-composer',
    },
  ],
  'evil-players': [
    {
      id: 'evil-recognize',
      label: '互相确认身份',
      hint: '首夜恶魔与爪牙相认',
      icon: 'recognize',
      logIcon: 'learn',
      kind: 'instant',
    },
    {
      id: 'evil-player-is-role',
      label: '得知某名玩家是某个角色',
      hint: '点选玩家与剧本角色',
      icon: 'reveal-player',
      logIcon: 'learn',
      kind: 'pick-player-then-role',
      playerPrompt: '得知哪名玩家？ — 点选玩家',
      rolePrompt: '得知该玩家是什么角色？ — 点选剧本角色',
    },
    {
      id: 'evil-role-in-play',
      label: '得知某个角色在场',
      hint: '点选剧本角色',
      icon: 'reveal-role',
      logIcon: 'learn',
      kind: 'pick-role',
      rolePrompt: '得知哪个角色在场？ — 点选剧本角色',
    },
    {
      id: 'evil-custom',
      label: '自定义',
      hint: '自由填写邪恶群体行动',
      icon: 'custom',
      logIcon: 'custom',
      kind: 'custom-composer',
    },
  ],
  storyteller: [
    // Category 1: inform
    {
      id: 'st-three-out',
      category: 'inform',
      label: '告知3个不在场角色',
      hint: '魔典伪装 · 最多3角',
      icon: 'bluffs',
      logIcon: 'learn',
      supportsRecipient: true,
      kind: 'pick-multi-roles',
      rolePrompt: '选择告知的不在场角色（最多 3 个）',
      maxRoles: 3,
    },
    {
      id: 'st-which-minions',
      category: 'inform',
      label: '告知爪牙名单',
      hint: '自动列举在场爪牙',
      icon: 'minions',
      logIcon: 'learn',
      supportsRecipient: true,
      kind: 'instant-minions',
    },
    {
      id: 'st-player-is-role',
      category: 'inform',
      label: '告知某玩家是某角色',
      hint: '选玩家再选角色',
      icon: 'reveal-player',
      logIcon: 'learn',
      supportsRecipient: true,
      kind: 'pick-player-then-role',
      playerPrompt: '告知哪名玩家？ — 点选玩家',
      rolePrompt: '告知该玩家是什么角色？ — 点选剧本角色',
    },
    {
      id: 'st-role-in-play',
      category: 'inform',
      label: '告知某角色在场',
      hint: '点选剧本角色',
      icon: 'reveal-role',
      logIcon: 'learn',
      supportsRecipient: true,
      kind: 'pick-role',
      rolePrompt: '告知哪个角色在场？ — 点选剧本角色',
    },
    // Category 2: ruling
    {
      id: 'st-execute-player',
      category: 'ruling',
      label: '直接处决玩家',
      hint: '如违反疯狂/特殊裁决',
      icon: 'execute',
      logIcon: 'death-revive',
      statusEffect: 'dead',
      kind: 'pick-player',
      playerPrompt: '处决哪名玩家？ — 点选玩家',
    },
    {
      id: 'st-kill-player',
      category: 'ruling',
      label: '使玩家死亡',
      hint: '能力或规则致死',
      icon: 'death',
      logIcon: 'death-revive',
      statusEffect: 'dead',
      kind: 'pick-player',
      playerPrompt: '使哪名玩家死亡？ — 点选玩家',
    },
    {
      id: 'st-revive-player',
      category: 'ruling',
      label: '使玩家复活',
      hint: '移除死亡帷幕',
      icon: 'revive',
      logIcon: 'death-revive',
      statusEffect: 'alive',
      kind: 'pick-player',
      playerPrompt: '使哪名玩家复活？ — 点选玩家',
    },
    {
      id: 'st-make-mad',
      category: 'ruling',
      label: '使玩家疯狂',
      hint: '同步圆桌疯狂标记',
      icon: 'mad',
      logIcon: 'mad',
      statusEffect: 'mad',
      kind: 'pick-player',
      playerPrompt: '使哪名玩家疯狂？ — 点选玩家',
    },
    {
      id: 'st-make-poisoned',
      category: 'ruling',
      label: '使玩家中毒',
      hint: '同步圆桌中毒标记',
      icon: 'poison',
      logIcon: 'poison-drunk',
      statusEffect: 'poisoned',
      kind: 'pick-player',
      playerPrompt: '使哪名玩家中毒？ — 点选玩家',
    },
    {
      id: 'st-make-drunk',
      category: 'ruling',
      label: '使玩家醉酒',
      hint: '同步圆桌醉酒标记',
      icon: 'drunk',
      logIcon: 'poison-drunk',
      statusEffect: 'drunk',
      kind: 'pick-player',
      playerPrompt: '使哪名玩家醉酒？ — 点选玩家',
    },
    {
      id: 'st-clear-status',
      category: 'ruling',
      label: '解除异常状态',
      hint: '清除中毒/醉酒/疯狂',
      icon: 'cleanse',
      logIcon: 'poison-drunk',
      statusEffect: 'clear-anomalies',
      kind: 'pick-player',
      playerPrompt: '解除哪名玩家的异常状态？ — 点选玩家',
    },
    {
      id: 'st-pick-one',
      category: 'ruling',
      label: '选择1名玩家',
      hint: '裁决指定目标',
      icon: 'choose',
      logIcon: 'choose',
      kind: 'pick-player',
      playerPrompt: '选择了哪名玩家？ — 点选玩家',
    },
    {
      id: 'st-grant-award',
      category: 'ruling',
      label: '颁发成就',
      hint: '写入日志并同步到本局成就',
      icon: 'award',
      kind: 'grant-award',
    },
    // Category 3: setup-roles
    {
      id: 'st-change-player-role',
      category: 'setup-roles',
      label: '变更玩家角色/阵营',
      hint: '支持认知覆盖与阵营调整',
      icon: 'add-role',
      logIcon: 'role-change',
      kind: 'pick-player',
      playerPrompt: '变更哪名玩家的角色/阵营？ — 点选玩家',
    },
    {
      id: 'st-added-role',
      category: 'setup-roles',
      label: '加入角色 / 传奇',
      hint: '加入旅行者或传奇角色',
      icon: 'add-role',
      logIcon: 'role-change',
      kind: 'pick-role',
      rolePrompt: '加入了哪个角色？ — 点选剧本角色',
    },
    {
      id: 'st-removed-role',
      category: 'setup-roles',
      label: '移除角色 / 传奇',
      hint: '移出在场或传奇角色',
      icon: 'remove-role',
      logIcon: 'role-change',
      kind: 'pick-role',
      rolePrompt: '移除了哪个角色？ — 点选剧本角色',
    },
    {
      id: 'st-pretend-role',
      category: 'setup-roles',
      label: '假装某角色在场',
      hint: '如无神论者/失忆者',
      icon: 'pretend',
      logIcon: 'claim-role',
      kind: 'pick-role',
      rolePrompt: '假装哪个角色在场？ — 点选剧本角色',
    },
    {
      id: 'st-exile-player',
      category: 'setup-roles',
      label: '流放旅行者',
      hint: '流放离场并加帷幕',
      icon: 'exile',
      logIcon: 'death-revive',
      statusEffect: 'dead',
      kind: 'pick-player',
      playerPrompt: '流放哪名玩家？ — 点选玩家',
    },
    {
      id: 'st-use-role-ability',
      category: 'setup-roles',
      label: '使用某角色的能力',
      hint: '点选剧本角色并发动能力',
      icon: 'use-ability',
      logIcon: 'custom',
      kind: 'pick-role',
      rolePrompt: '使用哪个角色的能力？ — 点选剧本角色',
    },
    // Category 4: custom
    {
      id: 'st-custom',
      category: 'custom',
      label: '自定义说书人记录',
      hint: '自由填写动作、目标与 @/& 提及',
      icon: 'custom',
      logIcon: 'custom',
      kind: 'custom-composer',
    },
  ],
}

const GROUP_SUB_ACTION_EN_COPY: Record<
  string,
  {
    label: string
    hint?: string
    playerPrompt?: string
    rolePrompt?: string
  }
> = {
  'all-player-is-role': {
    label: 'Learned a player’s role',
    hint: 'Pick player and script role',
    playerPrompt: 'Which player? — Pick player',
    rolePrompt: 'Which role is that player? — Pick script role',
  },
  'all-custom': {
    label: 'Custom',
    hint: 'Freeform group log entry',
  },
  'minions-babysit': {
    label: 'Agreed who babysits Lil’ Monsta',
    hint: 'Designate Lil’ Monsta holder',
    playerPrompt: 'Who babysits Lil’ Monsta? — Pick player',
  },
  'minions-learn-together': {
    label: 'Learned together',
    hint: 'In-play role or custom',
  },
  'minions-learn-role-in-play': {
    label: 'A role is in play',
    hint: 'Pick script role',
    rolePrompt: 'Learned which role is in play? — Pick script role',
  },
  'minions-learn-custom': {
    label: 'Custom',
    hint: 'Custom "learned" phrasing',
  },
  'minions-custom': {
    label: 'Custom',
    hint: 'Freeform Minions action',
  },
  'townsfolk-player-is-role': {
    label: 'Learned a player’s role',
    hint: 'Pick player and script role',
    playerPrompt: 'Which player? — Pick player',
    rolePrompt: 'Which role is that player? — Pick script role',
  },
  'townsfolk-role-in-play': {
    label: 'Learned a role is in play',
    hint: 'Pick script role',
    rolePrompt: 'Learned which role is in play? — Pick script role',
  },
  'townsfolk-custom': {
    label: 'Custom',
    hint: 'Freeform Townsfolk action',
  },
  'outsiders-player-is-role': {
    label: 'Learned a player’s role',
    hint: 'Pick player and script role',
    playerPrompt: 'Which player? — Pick player',
    rolePrompt: 'Which role is that player? — Pick script role',
  },
  'outsiders-role-in-play': {
    label: 'Learned a role is in play',
    hint: 'Pick script role',
    rolePrompt: 'Learned which role is in play? — Pick script role',
  },
  'outsiders-custom': {
    label: 'Custom',
    hint: 'Freeform Outsiders action',
  },
  'demons-three-bluffs': {
    label: 'Learned 3 Demon bluffs',
    hint: 'Out-of-play bluffs · max 3 roles',
    rolePrompt: 'Select not-in-play roles (up to 3)',
  },
  'demons-which-minions': {
    label: 'Learned who the Minions are',
    hint: 'Auto-list active Minions',
  },
  'demons-role-in-play': {
    label: 'Learned a role is in play',
    hint: 'Pick script role',
    rolePrompt: 'Learned which role is in play? — Pick script role',
  },
  'demons-custom': {
    label: 'Custom',
    hint: 'Freeform Demons action',
  },
  'good-player-is-role': {
    label: 'Learned a player’s role',
    hint: 'Pick player and script role',
    playerPrompt: 'Which player? — Pick player',
    rolePrompt: 'Which role is that player? — Pick script role',
  },
  'good-role-in-play': {
    label: 'Learned a role is in play',
    hint: 'Pick script role',
    rolePrompt: 'Learned which role is in play? — Pick script role',
  },
  'good-custom': {
    label: 'Custom',
    hint: 'Freeform Good group action',
  },
  'evil-recognize': {
    label: 'Met and recognized each other',
    hint: 'First-night Demon & Minion recognition',
  },
  'evil-player-is-role': {
    label: 'Learned a player’s role',
    hint: 'Pick player and script role',
    playerPrompt: 'Which player? — Pick player',
    rolePrompt: 'Which role is that player? — Pick script role',
  },
  'evil-role-in-play': {
    label: 'Learned a role is in play',
    hint: 'Pick script role',
    rolePrompt: 'Learned which role is in play? — Pick script role',
  },
  'evil-custom': {
    label: 'Custom',
    hint: 'Freeform Evil group action',
  },
  'st-three-out': {
    label: 'Show 3 not-in-play roles',
    hint: 'Grimoire bluffs · max 3 roles',
    rolePrompt: 'Select not-in-play roles shown (up to 3)',
  },
  'st-which-minions': {
    label: 'Show Minion list',
    hint: 'Auto-list active Minions',
  },
  'st-player-is-role': {
    label: 'Inform a player’s role',
    hint: 'Pick player then role',
    playerPrompt: 'Which player is shown? — Pick player',
    rolePrompt: 'Which role is that player? — Pick script role',
  },
  'st-role-in-play': {
    label: 'Inform a role is in play',
    hint: 'Pick script role',
    rolePrompt: 'Inform which role is in play? — Pick script role',
  },
  'st-execute-player': {
    label: 'Execute player directly',
    hint: 'e.g. Madness break or ruling',
    playerPrompt: 'Execute which player? — Pick player',
  },
  'st-kill-player': {
    label: 'Kill player',
    hint: 'Ability or rule death',
    playerPrompt: 'Kill which player? — Pick player',
  },
  'st-revive-player': {
    label: 'Resurrect player',
    hint: 'Remove death shroud',
    playerPrompt: 'Resurrect which player? — Pick player',
  },
  'st-make-mad': {
    label: 'Make player mad',
    hint: 'Sync Mad badge on circle',
    playerPrompt: 'Make which player mad? — Pick player',
  },
  'st-make-poisoned': {
    label: 'Poison player',
    hint: 'Sync Poisoned badge on circle',
    playerPrompt: 'Poison which player? — Pick player',
  },
  'st-make-drunk': {
    label: 'Make player drunk',
    hint: 'Sync Drunk badge on circle',
    playerPrompt: 'Make which player drunk? — Pick player',
  },
  'st-clear-status': {
    label: 'Clear anomalies',
    hint: 'Remove Poisoned / Drunk / Mad',
    playerPrompt: 'Clear anomalies for which player? — Pick player',
  },
  'st-pick-one': {
    label: 'Choose 1 player',
    hint: 'Ruling target',
    playerPrompt: 'Chose which player? — Pick player',
  },
  'st-change-player-role': {
    label: 'Change player role / alignment',
    hint: 'Supports cognitive override & alignment',
    playerPrompt: 'Change which player’s role / alignment? — Pick player',
  },
  'st-added-role': {
    label: 'Add role / Fabled',
    hint: 'Add Traveler or Fabled character',
    rolePrompt: 'Added which character? — Pick script role',
  },
  'st-removed-role': {
    label: 'Remove role / Fabled',
    hint: 'Remove in-play or Fabled character',
    rolePrompt: 'Removed which character? — Pick script role',
  },
  'st-pretend-role': {
    label: 'Pretend a role is in play',
    hint: 'e.g. Atheist / Amnesiac',
    rolePrompt: 'Pretend which role is in play? — Pick script role',
  },
  'st-exile-player': {
    label: 'Exile Traveler',
    hint: 'Exile from play & place shroud',
    playerPrompt: 'Exile which player? — Pick player',
  },
  'st-use-role-ability': {
    label: 'Use a role’s ability',
    hint: 'Pick a role and trigger its actions',
    rolePrompt: 'Which role’s ability? — Pick script role',
  },
  'st-grant-award': {
    label: 'Grant award',
    hint: 'Write log & sync to match awards',
  },
  'st-custom': {
    label: 'Custom Storyteller log',
    hint: 'Freeform verb, targets & @/& mentions',
  },
}

function localizeGroupSubAction(
  action: GroupSubAction,
  locale: AppLocale,
): GroupSubAction {
  if (locale !== 'en') return action
  const copy = GROUP_SUB_ACTION_EN_COPY[action.id]
  return {
    ...action,
    ...(copy ?? {}),
    ...(action.children
      ? { children: action.children.map((c) => localizeGroupSubAction(c, locale)) }
      : {}),
  }
}

export function getGroupSubActions(
  groupId: GroupEntityId,
  locale: AppLocale = getCurrentLocale(),
): GroupSubAction[] {
  const list = GROUP_SUB_ACTIONS[groupId] ?? []
  return locale === 'en'
    ? list.map((a) => localizeGroupSubAction(a, locale))
    : list
}

/** Format a Storyteller award-grant log entry with mineral-colored award title. */
export function composeGrantAwardLogText(
  input: {
    awardName: string
    awardTone: AwardToneId
    playerToken: string
    note?: string
  },
  locale: AppLocale = getCurrentLocale(),
): string {
  const hex = AWARD_TONE_PALETTE[input.awardTone].ink
  const cleanName = input.awardName.trim()
  const cleanNote = input.note?.replace(/\r?\n/g, ' ').trim() ?? ''
  if (locale === 'en') {
    const colored = `[${hex}|${cleanName}]`
    return `Storyteller awarded ${colored} to ${input.playerToken}${cleanNote ? `: ${cleanNote}` : ''}`
  }
  const colored = `[${hex}|【${cleanName}】]`
  return `说书人向 ${input.playerToken} 颁发了成就${colored}${cleanNote ? `：${cleanNote}` : ''}`
}

/** Compose the log snippet for a group or storyteller sub-action. */
export function composeGroupSubActionSnippet(
  input: {
    groupId: GroupEntityId
    actionId: string
    /** Member player tokens for 镇民们 / 爪牙们 / 外来者们 / 恶魔们. */
    actorMemberTokens?: readonly string[]
    /** Optional recipient mention/group label for Storyteller inform actions (defaults to 玩家 / player). */
    recipientToken?: string
    playerToken?: string
    roleMention?: string
    roleMentions?: readonly string[]
    minionTokens?: readonly string[]
  },
  locale: AppLocale = getCurrentLocale(),
): string {
  const isEn = locale === 'en'
  const actor = formatGroupActorLabel(
    input.groupId,
    input.actorMemberTokens,
    locale,
  )
  const recipient = input.recipientToken?.trim() || (isEn ? 'the player' : '玩家')
  const player = input.playerToken?.trim() || '?'
  const role = input.roleMention?.trim() || '?'
  const roles = (input.roleMentions ?? []).filter((r) => r.trim().length > 0)
  const minions = (input.minionTokens ?? []).filter((m) => m.trim().length > 0)
  const sep = isEn ? ', ' : '、'

  switch (input.actionId) {
    case 'minions-babysit':
      return isEn
        ? `${actor} together chose ${player} to babysit Lil’ Monsta`
        : `${actor}一起决定了由${player}照顾小怪宝`
    case 'minions-learn-role-in-play':
      return isEn
        ? `${actor} together learned: ${role} is in play`
        : `${actor}一起得知了：${role}在场`

    case 'all-player-is-role':
    case 'townsfolk-player-is-role':
    case 'outsiders-player-is-role':
    case 'good-player-is-role':
    case 'evil-player-is-role':
      return isEn
        ? `${actor} learned: ${player} is ${role}`
        : `${actor}得知了：${player}是${role}`

    case 'townsfolk-role-in-play':
    case 'outsiders-role-in-play':
    case 'demons-role-in-play':
    case 'good-role-in-play':
    case 'evil-role-in-play':
      return isEn
        ? `${actor} learned: ${role} is in play`
        : `${actor}得知了：${role}在场`

    case 'demons-three-bluffs':
      if (isEn) {
        return roles.length > 0
          ? `${actor} learned 3 Demon bluffs: ${roles.join(sep)}`
          : `${actor} learned 3 Demon bluffs`
      }
      return roles.length > 0
        ? `${actor}得知了3个不在场角色：${roles.join(sep)}`
        : `${actor}得知了3个不在场角色`
    case 'demons-which-minions':
      if (isEn) {
        return minions.length > 0
          ? `${actor} learned the Minions are: ${minions.join(sep)}`
          : `${actor} learned which players are Minions`
      }
      return minions.length > 0
        ? `${actor}得知了爪牙是：${minions.join(sep)}`
        : `${actor}得知了哪些玩家是爪牙`

    case 'evil-recognize':
      return isEn
        ? `${actor} met and recognized each other`
        : `${actor}互相确认了身份`

    case 'st-three-out':
      if (isEn) {
        return roles.length > 0
          ? `${actor} showed ${recipient} 3 not-in-play roles: ${roles.join(sep)}`
          : `${actor} showed ${recipient} 3 not-in-play roles`
      }
      return roles.length > 0
        ? `${actor}告知了${recipient}3个不在场角色：${roles.join(sep)}`
        : `${actor}告知了${recipient}3个不在场角色`
    case 'st-which-minions':
      if (isEn) {
        return minions.length > 0
          ? `${actor} told ${recipient}: Minions are ${minions.join(sep)}`
          : `${actor} told ${recipient} who the Minions are`
      }
      return minions.length > 0
        ? `${actor}告知了${recipient}：爪牙是${minions.join(sep)}`
        : `${actor}告知了${recipient}：哪些玩家是爪牙`
    case 'st-player-is-role':
      return isEn
        ? `${actor} told ${recipient}: ${player} is ${role}`
        : `${actor}告知了${recipient}：${player}是${role}`
    case 'st-role-in-play':
      return isEn
        ? `${actor} told ${recipient}: ${role} is in play`
        : `${actor}告知了${recipient}：${role}在场`
    case 'st-execute-player':
      return isEn ? `${actor} executed ${player}` : `${actor}处决了${player}`
    case 'st-kill-player':
      return isEn
        ? `${actor} caused ${player} to die`
        : `${actor}使${player}死亡了`
    case 'st-revive-player':
      return isEn
        ? `${actor} caused ${player} to be resurrected`
        : `${actor}使${player}复活了`
    case 'st-make-poisoned':
      return isEn
        ? `${actor} caused ${player} to become poisoned`
        : `${actor}使${player}中毒了`
    case 'st-make-drunk':
      return isEn
        ? `${actor} caused ${player} to become drunk`
        : `${actor}使${player}醉酒了`
    case 'st-clear-status':
      return isEn
        ? `${actor} cleared anomalies for ${player}`
        : `${actor}解除了${player}的异常状态`
    case 'st-added-role':
      return isEn ? `${actor} added ${role}` : `${actor}加入了${role}`
    case 'st-removed-role':
      return isEn ? `${actor} removed ${role}` : `${actor}移除了${role}`
    case 'st-pretend-role':
      return isEn
        ? `${actor} pretended ${role} is in play`
        : `${actor}假装${role}在场`
    case 'st-exile-player':
      return isEn ? `${actor} exiled ${player}` : `${actor}流放了${player}`
    case 'st-use-role-ability':
      return isEn
        ? `${actor} used ${role}’s ability`
        : `${actor}使用了${role}的能力`
    case 'st-pick-one':
      return isEn ? `${actor} chose ${player}` : `${actor}选择了${player}`
    case 'st-make-mad':
      return isEn
        ? `${actor} caused ${player} to become mad`
        : `${actor}使${player}疯狂了`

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

export const GLOBAL_RECORD_ACTIONS_EN: GlobalRecordActionDef[] = [
  {
    id: 'announce-winner',
    label: 'Declare Winner',
    hint: 'Good / Evil / Custom alignment / Draw',
  },
  {
    id: 'field-stats-report',
    label: 'Insert Field Summary',
    hint: 'Last night / Alive count / Alive roster / Votes / Factions',
  },
  {
    id: 'global-announcement',
    label: 'Global Note / Special Event',
    hint: 'Freeform phase-wide announcement',
  },
]

export function getGlobalRecordActions(
  locale: AppLocale = getCurrentLocale(),
): GlobalRecordActionDef[] {
  return locale === 'en' ? GLOBAL_RECORD_ACTIONS_EN : GLOBAL_RECORD_ACTIONS
}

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

export const ANNOUNCE_WINNER_OPTIONS_EN: AnnounceWinnerOption[] = [
  { id: 'good-wins', label: 'Good Wins', tone: 'good' },
  { id: 'evil-wins', label: 'Evil Wins', tone: 'evil' },
  {
    id: 'custom-wins',
    label: 'Custom Faction Wins',
    tone: 'neutral',
    needsCustomText: true,
  },
  { id: 'draw', label: 'Draw / Game Ended', tone: 'neutral' },
]

export function getAnnounceWinnerOptions(
  locale: AppLocale = getCurrentLocale(),
): AnnounceWinnerOption[] {
  return locale === 'en' ? ANNOUNCE_WINNER_OPTIONS_EN : ANNOUNCE_WINNER_OPTIONS
}

export function composeAnnounceWinnerSnippet(
  input: {
    optionId: AnnounceWinnerOptionId
    customAlignment?: string
  },
  locale: AppLocale = getCurrentLocale(),
): string {
  const isEn = locale === 'en'
  switch (input.optionId) {
    case 'good-wins':
      return isEn ? 'Game over, Good wins' : '游戏结束，善良阵营获胜'
    case 'evil-wins':
      return isEn ? 'Game over, Evil wins' : '游戏结束，邪恶阵营获胜'
    case 'custom-wins': {
      const label = normalizeCustomAlignmentLabel(
        input.customAlignment ?? '',
        locale,
      )
      if (isEn) {
        return label ? `Game over, ${label} wins` : 'Game over'
      }
      return label ? `游戏结束，${label}获胜` : '游戏结束'
    }
    case 'draw':
      return isEn ? 'Game over, match ended in a draw' : '游戏结束，本局平局'
  }
}
