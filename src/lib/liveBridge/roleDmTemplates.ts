import type { RoleDef } from '@/domain'
import type { AppLocale } from '@/i18n'
import { resolveSeatRoles } from '@/lib/cognitiveOverride'
import { isTrueOutsider } from '@/lib/fangGu'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import { localizeRoleName } from '@/lib/roleLocalization'

// ---------------------------------------------------------------------------
// Shared Minimalist DM Formatting Helpers (Batch 1+ aligned baseline)
// ---------------------------------------------------------------------------

export function normalizeDmRoleKey(roleId: string | undefined): string {
  return (roleId ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '')
}

export function formatDmSeat(seatIndex: number, locale: AppLocale): string {
  const num = seatIndex + 1
  return locale === 'en' ? `Player #${num}` : `${num}号玩家`
}

export function formatDmSeats(
  players: readonly Pick<EffectivePlayer, 'seatIndex'>[],
  locale: AppLocale,
): string {
  const sep = locale === 'en' ? ', ' : '、'
  return players.map((p) => formatDmSeat(p.seatIndex, locale)).join(sep)
}

export function formatDmAck(locale: AppLocale): string {
  return locale === 'en' ? 'Noted' : '收到'
}

export function formatDmLearn(body: string, locale: AppLocale): string {
  return locale === 'en' ? `You learn: ${body}` : `你得知：${body}`
}

export function formatDmRoleChange(
  roleName: string,
  locale: AppLocale,
  alignment?: 'good' | 'evil',
): string {
  if (alignment === 'good') {
    return locale === 'en'
      ? `You are now Good: ${roleName}`
      : `你现在是善良的：${roleName}`
  }
  if (alignment === 'evil') {
    return locale === 'en'
      ? `You are now Evil: ${roleName}`
      : `你现在是邪恶的：${roleName}`
  }
  return locale === 'en' ? `You are now: ${roleName}` : `你现在是：${roleName}`
}

export function formatDmAlignmentChange(
  alignment: 'good' | 'evil',
  locale: AppLocale,
): string {
  if (alignment === 'good') {
    return locale === 'en' ? 'You are now Good' : '你现在是善良阵营'
  }
  return locale === 'en' ? 'You are now Evil' : '你现在是邪恶阵营'
}

export function formatDmGainAbility(
  roleName: string,
  locale: AppLocale,
): string {
  return locale === 'en'
    ? `You gained the ${roleName} ability`
    : `你获得了${roleName}的能力`
}

export type DmPlayerQualifier = 'other' | 'alive' | 'dead' | 'other-alive'

export function formatDmPlayerCountPrompt(
  count: number,
  locale: AppLocale,
  qualifier?: DmPlayerQualifier,
  optional = false,
): string {
  const safeCount = Math.max(1, Math.floor(count))
  if (locale === 'en') {
    const qualMap: Record<DmPlayerQualifier, string> = {
      other: 'other ',
      alive: 'living ',
      dead: 'dead ',
      'other-alive': 'other living ',
    }
    const qual = qualifier ? qualMap[qualifier] : ''
    const noun = safeCount === 1 ? 'player' : 'players'
    const verb = optional ? 'You may choose' : 'Please choose'
    return `${verb} ${safeCount} ${qual}${noun}`
  }

  const zhCount =
    safeCount === 1
      ? '一名'
      : safeCount === 2
        ? '两名'
        : safeCount === 3
          ? '三名'
          : `${safeCount}名`
  const qualMap: Record<DmPlayerQualifier, string> = {
    other: '其他',
    alive: '存活',
    dead: '死亡',
    'other-alive': '其他存活',
  }
  const qual = qualifier ? qualMap[qualifier] : ''
  const verb = optional ? '可以选择' : '请选择'
  return `${verb}${zhCount}${qual}玩家`
}

export type DmRoleCategory =
  | 'good'
  | 'evil'
  | 'townsfolk'
  | 'outsider'
  | 'minion'
  | 'demon'

const DM_ROLE_CATEGORY_ZH: Record<DmRoleCategory, string> = {
  good: '善良',
  evil: '邪恶',
  townsfolk: '镇民',
  outsider: '外来者',
  minion: '爪牙',
  demon: '恶魔',
}

const DM_ROLE_CATEGORY_EN: Record<DmRoleCategory, string> = {
  good: 'Good ',
  evil: 'Evil ',
  townsfolk: 'Townsfolk ',
  outsider: 'Outsider ',
  minion: 'Minion ',
  demon: 'Demon ',
}

export function formatDmUpToPlayerCountPrompt(
  count: number,
  locale: AppLocale,
  optional = false,
): string {
  const safeCount = Math.max(1, Math.floor(count))
  if (locale === 'en') {
    const noun = safeCount === 1 ? 'player' : 'players'
    const verb = optional ? 'You may choose' : 'Please choose'
    return `${verb} up to ${safeCount} ${noun}`
  }
  const zhCount =
    safeCount === 1
      ? '一名'
      : safeCount === 2
        ? '两名'
        : safeCount === 3
          ? '三名'
          : `${safeCount}名`
  const verb = optional ? '可以选择' : '请选择'
  return `${verb}至多${zhCount}玩家`
}

export function formatDmAnyPlayerCountPrompt(
  locale: AppLocale,
  optional = false,
): string {
  if (locale === 'en') {
    return optional
      ? 'You may choose any number of players'
      : 'Please choose any number of players'
  }
  return optional ? '可以选择任意名玩家' : '请选择任意名玩家'
}

export function formatDmRolePrompt(
  locale: AppLocale,
  optional = false,
  category?: DmRoleCategory,
): string {
  if (locale === 'en') {
    const cat = category ? DM_ROLE_CATEGORY_EN[category] : ''
    const verb = optional ? 'You may choose' : 'Please choose'
    return `${verb} 1 ${cat}character`
  }
  const cat = category ? DM_ROLE_CATEGORY_ZH[category] : ''
  const verb = optional ? '可以选择' : '请选择'
  return `${verb}一个${cat}角色`
}

export function formatDmPlayerAndRolePrompt(
  locale: AppLocale,
  optional = false,
  category?: DmRoleCategory,
): string {
  if (locale === 'en') {
    const cat = category ? DM_ROLE_CATEGORY_EN[category] : ''
    const verb = optional ? 'You may choose' : 'Please choose'
    return `${verb} 1 player and 1 ${cat}character`
  }
  const cat = category ? DM_ROLE_CATEGORY_ZH[category] : ''
  const verb = optional ? '可以选择' : '请选择'
  return `${verb}一名玩家和一个${cat}角色`
}

export interface GenericDmPromptInput {
  abilityText: string
  actionKind: string
  expectPlayerCount: number
  allowMultiTargets?: boolean
  needsRole: boolean
  needsNumber: boolean
  oncePerGame?: boolean
  isStatic?: boolean
  isSetup?: boolean
  locale: AppLocale
}

export function inferGenericDmPrompt(input: GenericDmPromptInput): string {
  const {
    abilityText,
    actionKind,
    expectPlayerCount,
    allowMultiTargets,
    needsRole,
    needsNumber,
    oncePerGame,
    isStatic,
    isSetup,
    locale,
  } = input

  if (isSetup || isStatic) return ''
  if (
    actionKind === 'instant-snippet' ||
    actionKind === 'learn-number' ||
    actionKind === 'learn-yes-no' ||
    actionKind === 'learn-two-players-role' ||
    actionKind === 'learn-player-is-role' ||
    actionKind === 'learn-players' ||
    actionKind === 'learn-roles' ||
    actionKind === 'learn-alignment' ||
    actionKind === 'gain-ability' ||
    actionKind === 'role-change' ||
    actionKind === 'mad'
  ) {
    return ''
  }

  const text = abilityText || ''
  const optional =
    Boolean(oncePerGame) ||
    /可以(?:选择|在夜晚选择|决定)|每局限一次|\b(?:once per game|may choose)\b/i.test(
      text,
    )

  const playerQualifier: DmPlayerQualifier | undefined =
    /其他存活|存活的其他|\bother living\b/i.test(text)
      ? 'other-alive'
      : /死亡(?:的)?玩家|\bdead player\b/i.test(text)
        ? 'dead'
        : /存活(?:的)?玩家|\bliving player\b/i.test(text)
          ? 'alive'
          : /其他玩家|除(?:你|自身)外|\bother player\b/i.test(text)
            ? 'other'
            : undefined

  const roleCategory: DmRoleCategory | undefined =
    /镇民|\btownsfolk\b/i.test(text)
      ? 'townsfolk'
      : /外来者|\boutsider\b/i.test(text)
        ? 'outsider'
        : /爪牙|\bminion\b/i.test(text)
          ? 'minion'
          : /恶魔|\bdemon\b/i.test(text)
            ? 'demon'
            : /善良|\bgood\b/i.test(text)
              ? 'good'
              : /邪恶|\bevil\b/i.test(text)
                ? 'evil'
                : undefined

  const upTo =
    /至多.{0,4}(?:名|个)玩家|\bup to \d+ players?\b/i.test(text)

  if (allowMultiTargets) {
    return formatDmAnyPlayerCountPrompt(locale, optional)
  }

  if (actionKind === 'choose-players') {
    const count = Math.max(1, expectPlayerCount)
    if (upTo && count >= 2) {
      return formatDmUpToPlayerCountPrompt(count, locale, optional)
    }
    return formatDmPlayerCountPrompt(count, locale, playerQualifier, optional)
  }

  if (actionKind === 'choose-player-and-role') {
    return formatDmPlayerAndRolePrompt(locale, optional, roleCategory)
  }

  if (actionKind === 'choose-role') {
    return formatDmRolePrompt(locale, optional, roleCategory)
  }

  if (actionKind === 'custom-quick-action') {
    if (expectPlayerCount > 0 && needsRole) {
      return formatDmPlayerAndRolePrompt(locale, optional, roleCategory)
    }
    if (expectPlayerCount > 0) {
      if (upTo && expectPlayerCount >= 2) {
        return formatDmUpToPlayerCountPrompt(
          expectPlayerCount,
          locale,
          optional,
        )
      }
      return formatDmPlayerCountPrompt(
        expectPlayerCount,
        locale,
        playerQualifier,
        optional,
      )
    }
    if (needsRole) {
      return formatDmRolePrompt(locale, optional, roleCategory)
    }
    if (needsNumber) {
      if (locale === 'en') {
        return optional ? 'You may choose a number' : 'Please choose a number'
      }
      return optional ? '可以选择一个数字' : '请选择一个数字'
    }
  }

  return ''
}

export function formatDmPlayerAndGoodRolePrompt(
  locale: AppLocale,
  optional = false,
): string {
  if (locale === 'en') {
    return optional
      ? 'You may choose 1 player and 1 Good character'
      : 'Please choose 1 player and 1 Good character'
  }
  return optional
    ? '可以选择一名玩家和一个善良角色'
    : '请选择一名玩家和一个善良角色'
}

export function formatDmMadness(roleName: string, locale: AppLocale): string {
  return locale === 'en'
    ? `Tomorrow day and night, you must be mad that you are: ${roleName}`
    : `你明天白天和夜晚需要疯狂自己是：${roleName}`
}

export function formatDmRoleInPlay(
  roleName: string,
  locale: AppLocale,
): string {
  return locale === 'en'
    ? `You learn ${roleName} is in play`
    : `得知${roleName}在场`
}

export function formatDmThreeBluffs(
  roleNames: readonly string[],
  locale: AppLocale,
): string {
  const sep = locale === 'en' ? ', ' : '、'
  return locale === 'en'
    ? `You learn 3 bluffs: ${roleNames.join(sep)}`
    : `你得知三个伪装：${roleNames.join(sep)}`
}

// ---------------------------------------------------------------------------
// Per-Role / Per-Action Curated DM Override Contract
// ---------------------------------------------------------------------------

export interface RoleDmMessage {
  playerId: string
  text: string
}

export interface RoleDmPromptContext {
  locale: AppLocale
  expectPlayerCount: number
  actor?: EffectivePlayer
  allPlayers?: readonly EffectivePlayer[]
  roles?: readonly RoleDef[]
}

export interface RoleDmReplyContext {
  locale: AppLocale
  actorPlayerId: string
  actor: EffectivePlayer
  allPlayers: readonly EffectivePlayer[]
  roles: readonly RoleDef[]
  selectedTargets: readonly EffectivePlayer[]
  selectedRoleId: string
  selectedRoleName: string
  selectedRoleIds: readonly string[]
  selectedRoleNames: readonly string[]
  yesNo: 'yes' | 'no' | ''
  numberValue: string
  alignment: 'good' | 'evil' | ''
  freeText?: string
  branchId: string
  fangGuJumpUsed?: boolean
}

export interface RoleDmReplySpec {
  text: string
  recipientPlayerIds?: string[]
  messages?: RoleDmMessage[]
  suggestAlsoSendReply?: boolean
}

export interface RoleDmActionOverride {
  prompt?: (ctx: RoleDmPromptContext) => string
  promptRecipientPlayerIds?: (ctx: RoleDmPromptContext) => string[] | undefined
  defaultAlsoSendReply?: boolean
  reply?: (ctx: RoleDmReplyContext) => RoleDmReplySpec | null
}

// ---------------------------------------------------------------------------
// Curated Night DM Templates (Batch 1 TB + Batch 2 BMR)
// ---------------------------------------------------------------------------

const CURATED_DM_OVERRIDES: Readonly<
  Record<string, Readonly<Record<string, RoleDmActionOverride>>>
> = {
  // === Batch 1: Trouble Brewing ===
  monk: {
    'choose-protect': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale, 'other'),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, locale }) =>
        selectedTargets.length > 0 ? { text: formatDmAck(locale) } : null,
    },
  },
  butler: {
    'choose-master': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale, 'other'),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, locale }) =>
        selectedTargets.length > 0 ? { text: formatDmAck(locale) } : null,
    },
  },
  librarian: {
    'instant-no-outsiders': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ locale }) => ({
        text: formatDmLearn(
          locale === 'en' ? 'no Outsiders in play' : '场上没有外来者',
          locale,
        ),
      }),
    },
  },
  investigator: {
    'instant-no-minions': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ locale }) => ({
        text: formatDmLearn(
          locale === 'en' ? 'no Minions in play' : '场上没有爪牙',
          locale,
        ),
      }),
    },
  },
  undertaker: {
    'learn-executed-role': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ selectedRoleName, locale }) =>
        selectedRoleName
          ? { text: formatDmLearn(selectedRoleName, locale) }
          : null,
    },
  },
  ravenkeeper: {
    'choose-then-learn-role': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: true,
      reply: ({ selectedTargets, selectedRoleName, locale }) => {
        const target = selectedTargets[0]
        if (!target || !selectedRoleName) return null
        const seat = formatDmSeat(target.seatIndex, locale)
        return {
          text: formatDmLearn(
            locale === 'en'
              ? `${seat} is ${selectedRoleName}`
              : `${seat}是${selectedRoleName}`,
            locale,
          ),
        }
      },
    },
  },
  spy: {
    'instant-view-grimoire': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  scarletwoman: {
    'curated-sw-become-demon': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ selectedRoleName, locale }) =>
        selectedRoleName
          ? { text: formatDmRoleChange(selectedRoleName, locale) }
          : null,
    },
  },
  imp: {
    'curated-imp-starpass': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: true,
      reply: ({ selectedTargets, locale }) => {
        const target = selectedTargets[0]
        if (!target) return null
        return {
          text: formatDmRoleChange(locale === 'en' ? 'Imp' : '小恶魔', locale),
          recipientPlayerIds: [target.id],
        }
      },
    },
  },

  // === Batch 2: Bad Moon Rising ===
  chambermaid: {
    'choose-then-number': {
      prompt: ({ locale }) =>
        formatDmPlayerCountPrompt(2, locale, 'other-alive'),
      defaultAlsoSendReply: true,
    },
  },
  courtier: {
    'choose-role': {
      prompt: ({ locale }) => formatDmRolePrompt(locale, true),
      defaultAlsoSendReply: false,
    },
  },
  exorcist: {
    'choose-conditional-exorcist': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
      reply: ({ actor, selectedTargets, roles, locale }) => {
        const target = selectedTargets[0]
        if (!target) return null
        const targetTrueRole = resolveSeatRoles(target, roles).trueRole
        if (targetTrueRole?.faction === 'demon') {
          const actorSeat = formatDmSeat(actor.seatIndex, locale)
          return {
            text: formatDmLearn(
              locale === 'en'
                ? `${actorSeat} is Exorcist`
                : `${actorSeat}是驱魔人`,
              locale,
            ),
            recipientPlayerIds: [target.id],
            suggestAlsoSendReply: true,
          }
        }
        return {
          text: formatDmAck(locale),
          suggestAlsoSendReply: false,
        }
      },
    },
  },
  gambler: {
    'choose-player-role-gamble': {
      prompt: ({ locale }) => formatDmPlayerAndRolePrompt(locale),
      defaultAlsoSendReply: false,
    },
  },
  grandmother: {
    'learn-player-is-role': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
    'curated-gm-grandchild-died': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  innkeeper: {
    'curated-innkeeper-protect-drunk': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(2, locale),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, locale }) =>
        selectedTargets.length > 0 ? { text: formatDmAck(locale) } : null,
    },
  },
  professor: {
    'choose-then-revive': {
      prompt: ({ locale }) =>
        formatDmPlayerCountPrompt(1, locale, 'dead', true),
      defaultAlsoSendReply: false,
    },
  },
  sailor: {
    'curated-sailor-drink': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale, 'alive'),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, locale }) =>
        selectedTargets.length > 0 ? { text: formatDmAck(locale) } : null,
    },
    'curated-sailor-no-death': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  goon: {
    'curated-goon-first-target': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: ({ branchId, locale }) => {
        if (branchId === 'to-evil') {
          return {
            text: formatDmAlignmentChange('evil', locale),
            suggestAlsoSendReply: true,
          }
        }
        if (branchId === 'to-good') {
          return {
            text: formatDmAlignmentChange('good', locale),
            suggestAlsoSendReply: true,
          }
        }
        return {
          text: '',
          suggestAlsoSendReply: false,
        }
      },
    },
  },
  lunatic: {
    'curated-lunatic-night-pick': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
      reply: ({ actor, allPlayers, roles, selectedTargets, locale }) => {
        if (selectedTargets.length === 0) return null
        const demonIds = allPlayers
          .filter(
            (p) =>
              p.id !== actor.id &&
              resolveSeatRoles(p, roles).trueRole?.faction === 'demon',
          )
          .map((p) => p.id)
        if (demonIds.length > 0) {
          const seats = formatDmSeats(selectedTargets, locale)
          return {
            text:
              locale === 'en'
                ? `Tonight the Lunatic chose: ${seats}`
                : `疯子今晚选择了：${seats}`,
            recipientPlayerIds: demonIds,
            suggestAlsoSendReply: true,
          }
        }
        return {
          text: formatDmAck(locale),
          suggestAlsoSendReply: false,
        }
      },
    },
    'curated-lunatic-inform-demon': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ actor, selectedTargets, locale }) => {
        const target = selectedTargets[0]
        if (!target) return null
        const actorSeat = formatDmSeat(actor.seatIndex, locale)
        return {
          text: formatDmLearn(
            locale === 'en'
              ? `${actorSeat} is Lunatic`
              : `${actorSeat}是疯子`,
            locale,
          ),
          recipientPlayerIds: [target.id],
          suggestAlsoSendReply: true,
        }
      },
    },
    'curated-lunatic-override': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  assassin: {
    'choose-then-death': {
      prompt: ({ locale }) =>
        formatDmPlayerCountPrompt(1, locale, undefined, true),
      defaultAlsoSendReply: false,
    },
  },
  devilsadvocate: {
    'choose-protect': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale, 'alive'),
      defaultAlsoSendReply: false,
    },
    'curated-da-survive-execution': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  godfather: {
    'learn-roles': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
    'instant-no-outsiders': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ locale }) => ({
        text: formatDmLearn(
          locale === 'en' ? 'no Outsiders in play' : '场上没有外来者',
          locale,
        ),
      }),
    },
    'choose-then-death': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
    'curated-godfather-setup': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  po: {
    'choose-then-death': {
      prompt: ({ locale }) =>
        formatDmPlayerCountPrompt(1, locale, undefined, true),
      defaultAlsoSendReply: false,
    },
    'curated-po-charge': {
      prompt: ({ locale }) =>
        formatDmPlayerCountPrompt(1, locale, undefined, true),
      defaultAlsoSendReply: false,
      reply: ({ locale }) => ({ text: formatDmAck(locale) }),
    },
    'curated-po-triple-kill': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(3, locale),
      defaultAlsoSendReply: false,
    },
  },
  pukka: {
    'curated-pukka-poison-and-kill': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, locale }) =>
        selectedTargets.length > 0 ? { text: formatDmAck(locale) } : null,
    },
    'choose-then-poison': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
  },
  shabaloth: {
    'choose-then-death': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(2, locale),
      defaultAlsoSendReply: false,
    },
    'curated-shabaloth-regurgitate': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  zombuul: {
    'choose-then-death': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
    'curated-zombuul-first-death': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },

  // === Batch 3: Sects & Violets ===
  clockmaker: {
    'learn-number': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
  },
  dreamer: {
    'choose-then-learn-roles': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale, 'other'),
      defaultAlsoSendReply: true,
      reply: ({ selectedRoleNames, locale }) => {
        if (selectedRoleNames.length === 0) return null
        const sep = locale === 'en' ? ' or ' : '或'
        return {
          text: formatDmLearn(selectedRoleNames.join(sep), locale),
          suggestAlsoSendReply: true,
        }
      },
    },
  },
  snakecharmer: {
    'choose-conditional-swap': {
      prompt: ({ locale }) =>
        formatDmPlayerCountPrompt(1, locale, 'other-alive'),
      defaultAlsoSendReply: false,
      reply: ({ actor, selectedTargets, roles, locale }) => {
        const target = selectedTargets[0]
        if (!target) return null
        const targetTrueRole = resolveSeatRoles(target, roles).trueRole
        if (targetTrueRole?.faction === 'demon') {
          const demonRoleName = localizeRoleName(targetTrueRole, locale)
          const scRoleName = locale === 'en' ? 'Snake Charmer' : '舞蛇人'
          const messages: RoleDmMessage[] = [
            {
              playerId: actor.id,
              text: formatDmRoleChange(demonRoleName, locale, 'evil'),
            },
            {
              playerId: target.id,
              text: formatDmRoleChange(scRoleName, locale, 'good'),
            },
          ]
          return {
            text: messages.map((m) => m.text).join('\n'),
            messages,
            suggestAlsoSendReply: true,
          }
        }
        return {
          text: formatDmAck(locale),
          suggestAlsoSendReply: false,
        }
      },
    },
  },
  mathematician: {
    'learn-number': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
  },
  flowergirl: {
    'learn-yes-no': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
  },
  towncrier: {
    'learn-yes-no': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
  },
  oracle: {
    'learn-number': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
  },
  seamstress: {
    'choose-then-yes-no': {
      prompt: ({ locale }) =>
        formatDmPlayerCountPrompt(2, locale, 'other', true),
      defaultAlsoSendReply: true,
    },
  },
  philosopher: {
    'choose-role-gain-ability': {
      prompt: ({ locale }) => formatDmRolePrompt(locale, true),
      defaultAlsoSendReply: false,
    },
  },
  juggler: {
    'learn-number': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
    'curated-juggler-guesses': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  sage: {
    'learn-players': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
  },
  barber: {
    'curated-barber-swap': {
      prompt: ({ locale }) =>
        formatDmPlayerCountPrompt(2, locale, undefined, true),
      promptRecipientPlayerIds: ({ allPlayers, roles }) => {
        if (!allPlayers || !roles) return undefined
        const demonIds = allPlayers
          .filter((p) => resolveSeatRoles(p, roles).trueRole?.faction === 'demon')
          .map((p) => p.id)
        return demonIds.length > 0 ? demonIds : undefined
      },
      defaultAlsoSendReply: false,
      reply: ({
        branchId,
        selectedTargets,
        selectedRoleNames,
        roles,
        locale,
      }) => {
        if (branchId === 'swap' && selectedTargets.length >= 2) {
          const t1 = selectedTargets[0]!
          const t2 = selectedTargets[1]!
          const t1True = resolveSeatRoles(t1, roles).trueRole
          const t2True = resolveSeatRoles(t2, roles).trueRole
          const r1Name =
            selectedRoleNames[0] ||
            (t2True ? localizeRoleName(t2True, locale) : '')
          const r2Name =
            selectedRoleNames[1] ||
            (t1True ? localizeRoleName(t1True, locale) : '')
          if (r1Name && r2Name) {
            const messages: RoleDmMessage[] = [
              {
                playerId: t1.id,
                text: formatDmRoleChange(r1Name, locale),
              },
              {
                playerId: t2.id,
                text: formatDmRoleChange(r2Name, locale),
              },
            ]
            return {
              text: messages.map((m) => m.text).join('\n'),
              messages,
              suggestAlsoSendReply: true,
            }
          }
        }
        return {
          text: '',
          suggestAlsoSendReply: false,
        }
      },
    },
  },
  eviltwin: {
    'curated-eviltwin-mutual-learn': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ actor, selectedTargets, selectedRoleName, locale }) => {
        const target = selectedTargets[0]
        if (!target || !selectedRoleName) return null
        const targetSeat = formatDmSeat(target.seatIndex, locale)
        const actorSeat = formatDmSeat(actor.seatIndex, locale)
        const messages: RoleDmMessage[] = [
          {
            playerId: actor.id,
            text: formatDmLearn(
              locale === 'en'
                ? `${targetSeat} is ${selectedRoleName}`
                : `${targetSeat}是${selectedRoleName}`,
              locale,
            ),
          },
          {
            playerId: target.id,
            text: formatDmLearn(
              locale === 'en'
                ? `${actorSeat} is Evil Twin`
                : `${actorSeat}是镜像双子`,
              locale,
            ),
          },
        ]
        return {
          text: messages.map((m) => m.text).join('\n'),
          messages,
          suggestAlsoSendReply: true,
        }
      },
    },
    'curated-eviltwin-good-executed': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  witch: {
    'choose-curse': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
    'curated-witch-curse-kill': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  cerenovus: {
    'choose-player-role-mad': {
      prompt: ({ locale }) => formatDmPlayerAndGoodRolePrompt(locale),
      defaultAlsoSendReply: true,
      reply: ({ selectedTargets, selectedRoleName, locale }) => {
        const target = selectedTargets[0]
        if (!target || !selectedRoleName) return null
        return {
          text: formatDmMadness(selectedRoleName, locale),
          recipientPlayerIds: [target.id],
          suggestAlsoSendReply: true,
        }
      },
    },
    'curated-cerenovus-mad-execute': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  pithag: {
    'choose-player-role-change': {
      prompt: ({ locale }) => formatDmPlayerAndRolePrompt(locale),
      defaultAlsoSendReply: false,
      reply: ({
        selectedTargets,
        selectedRoleId,
        selectedRoleName,
        allPlayers,
        roles,
        locale,
      }) => {
        const target = selectedTargets[0]
        if (!target || !selectedRoleId || !selectedRoleName) return null
        const inPlay = allPlayers.some(
          (p) => resolveSeatRoles(p, roles).trueRole?.id === selectedRoleId,
        )
        if (!inPlay) {
          return {
            text: formatDmRoleChange(selectedRoleName, locale),
            recipientPlayerIds: [target.id],
            suggestAlsoSendReply: true,
          }
        }
        return {
          text: formatDmAck(locale),
          suggestAlsoSendReply: false,
        }
      },
    },
    'curated-pithag-arbitrary-deaths': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  fanggu: {
    'choose-fanggu-kill': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, roles, fangGuJumpUsed, locale }) => {
        const target = selectedTargets[0]
        if (!target) return null
        if (isTrueOutsider(target, roles) && !fangGuJumpUsed) {
          return {
            text: formatDmRoleChange(
              locale === 'en' ? 'Fang Gu' : '方古',
              locale,
              'evil',
            ),
            recipientPlayerIds: [target.id],
            suggestAlsoSendReply: true,
          }
        }
        return {
          text: formatDmAck(locale),
          suggestAlsoSendReply: false,
        }
      },
    },
    'curated-fanggu-setup': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  nodashii: {
    'choose-then-death': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
    'curated-nodashii-poison-neighbors': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  vortox: {
    'choose-then-death': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
    'curated-vortox-false-info': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-vortox-no-execution': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  vigormortis: {
    'choose-then-death': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
    'curated-vigor-kill-minion': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, locale }) =>
        selectedTargets.length > 0 ? { text: formatDmAck(locale) } : null,
    },
    'curated-vigor-setup': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },

  // === Batch 4: Experimental Townsfolk ===
  acrobat: {
    'choose-conditional-actor-death': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
  },
  alchemist: {
    'gain-ability': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ selectedRoleName, locale }) =>
        selectedRoleName
          ? {
              text: formatDmGainAbility(selectedRoleName, locale),
              suggestAlsoSendReply: true,
            }
          : null,
    },
  },
  balloonist: {
    'learn-players': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
    'curated-balloonist-setup': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  banshee: {
    'curated-banshee-awaken': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  bountyhunter: {
    'learn-players': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
    'curated-bh-evil-townsfolk': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ selectedTargets, locale }) => {
        const target = selectedTargets[0]
        if (!target) return null
        return {
          text: formatDmAlignmentChange('evil', locale),
          recipientPlayerIds: [target.id],
          suggestAlsoSendReply: true,
        }
      },
    },
  },
  choirboy: {
    'learn-players': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
  },
  cultleader: {
    'curated-cultleader-shift': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: ({ branchId, locale }) => {
        if (branchId === 'to-good') {
          return {
            text: formatDmAlignmentChange('good', locale),
            suggestAlsoSendReply: true,
          }
        }
        if (branchId === 'to-evil') {
          return {
            text: formatDmAlignmentChange('evil', locale),
            suggestAlsoSendReply: true,
          }
        }
        return {
          text: '',
          suggestAlsoSendReply: false,
        }
      },
    },
    'curated-cultleader-cult': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  engineer: {
    'curated-engineer-transform': {
      prompt: ({ locale }) =>
        locale === 'en'
          ? 'You may choose to change the Demon or all Minions'
          : '可以选择变更恶魔或所有爪牙的角色',
      defaultAlsoSendReply: false,
      reply: ({ branchId, selectedTargets, selectedRoleNames, locale }) => {
        const pairCount =
          branchId === 'change-3-minions'
            ? 3
            : branchId === 'change-2-minions'
              ? 2
              : branchId === 'change-demon' || branchId === 'change-1-minion'
                ? 1
                : 0
        if (pairCount === 0) {
          return { text: '', suggestAlsoSendReply: false }
        }
        const messages: RoleDmMessage[] = []
        for (let i = 0; i < pairCount; i += 1) {
          const target = selectedTargets[i]
          const roleName = selectedRoleNames[i]
          if (target && roleName) {
            messages.push({
              playerId: target.id,
              text: formatDmRoleChange(roleName, locale),
            })
          }
        }
        if (messages.length === 0) {
          return { text: '', suggestAlsoSendReply: false }
        }
        return {
          text: messages.map((m) => m.text).join('\n'),
          messages,
          suggestAlsoSendReply: true,
        }
      },
    },
  },
  farmer: {
    'curated-farmer-pass': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ selectedTargets, locale }) => {
        const target = selectedTargets[0]
        if (!target) return null
        return {
          text: formatDmRoleChange(locale === 'en' ? 'Farmer' : '农夫', locale),
          recipientPlayerIds: [target.id],
          suggestAlsoSendReply: true,
        }
      },
    },
  },
  general: {
    'instant-advantage-good': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ locale }) => ({
        text: formatDmLearn(locale === 'en' ? 'Good' : '善良', locale),
      }),
    },
    'instant-advantage-evil': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ locale }) => ({
        text: formatDmLearn(locale === 'en' ? 'Evil' : '邪恶', locale),
      }),
    },
    'instant-advantage-even': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ locale }) => ({
        text: formatDmLearn(locale === 'en' ? 'Neither' : '均势', locale),
      }),
    },
  },
  highpriestess: {
    'learn-players': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
  },
  huntsman: {
    'choose-conditional-transform': {
      prompt: ({ locale }) =>
        formatDmPlayerCountPrompt(1, locale, undefined, true),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, locale }) =>
        selectedTargets.length > 0
          ? { text: formatDmAck(locale), suggestAlsoSendReply: false }
          : null,
    },
    'curated-huntsman-transform-role': {
      prompt: ({ locale }) =>
        formatDmPlayerCountPrompt(1, locale, undefined, true),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, selectedRoleName, locale }) => {
        const target = selectedTargets[0]
        if (!target || !selectedRoleName) return null
        return {
          text: formatDmRoleChange(selectedRoleName, locale),
          recipientPlayerIds: [target.id],
          suggestAlsoSendReply: true,
        }
      },
    },
  },
  king: {
    'learn-roles': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
    'curated-king-inform-demon': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ actor, selectedTargets, locale }) => {
        const target = selectedTargets[0]
        if (!target) return null
        const actorSeat = formatDmSeat(actor.seatIndex, locale)
        return {
          text: formatDmLearn(
            locale === 'en' ? `${actorSeat} is King` : `${actorSeat}是国王`,
            locale,
          ),
          recipientPlayerIds: [target.id],
          suggestAlsoSendReply: true,
        }
      },
    },
  },
  knight: {
    'learn-players': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
  },
  lycanthrope: {
    'choose-then-death': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale, 'alive'),
      defaultAlsoSendReply: false,
    },
    'curated-lycanthrope-faux-paw': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  magician: {
    'curated-magician-info': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  nightwatchman: {
    'curated-nightwatchman-reveal': {
      prompt: ({ locale }) =>
        formatDmPlayerCountPrompt(1, locale, undefined, true),
      defaultAlsoSendReply: false,
      reply: ({ actor, selectedTargets, branchId, locale }) => {
        const target = selectedTargets[0]
        if (!target) return null
        if (branchId === 'revealed') {
          const actorSeat = formatDmSeat(actor.seatIndex, locale)
          return {
            text: formatDmLearn(
              locale === 'en'
                ? `${actorSeat} is Nightwatchman`
                : `${actorSeat}是守夜人`,
              locale,
            ),
            recipientPlayerIds: [target.id],
            suggestAlsoSendReply: true,
          }
        }
        if (branchId === 'failed') {
          return {
            text: formatDmAck(locale),
            suggestAlsoSendReply: false,
          }
        }
        return null
      },
    },
  },
  noble: {
    'learn-players': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
  },
  pixie: {
    'learn-roles': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
    'curated-pixie-role-model': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  poppygrower: {
    'curated-pg-block': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-pg-death-reveal': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  preacher: {
    'choose-conditional-preacher': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, roles, locale }) => {
        const target = selectedTargets[0]
        if (!target) return null
        const targetTrueRole = resolveSeatRoles(target, roles).trueRole
        if (targetTrueRole?.faction === 'minion') {
          return {
            text:
              locale === 'en'
                ? 'You were chosen by the Preacher; you lose your ability'
                : '你被传教士选中，你失去能力',
            recipientPlayerIds: [target.id],
            suggestAlsoSendReply: true,
          }
        }
        return {
          text: formatDmAck(locale),
          suggestAlsoSendReply: false,
        }
      },
    },
  },
  shugenja: {
    'instant-direction-cw': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ locale }) => ({
        text: formatDmLearn(locale === 'en' ? 'Clockwise' : '顺时针', locale),
      }),
    },
    'instant-direction-ccw': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ locale }) => ({
        text: formatDmLearn(
          locale === 'en' ? 'Counter-clockwise' : '逆时针',
          locale,
        ),
      }),
    },
  },
  steward: {
    'learn-players': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
  },
  villageidiot: {
    'choose-then-learn-alignment': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: true,
    },
    'curated-vi-setup-drunk': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },

  // === Batch 5: Experimental Outsiders & Minions ===
  damsel: {
    'curated-damsel-n1': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ allPlayers, roles, locale }) => {
        const minionIds = allPlayers
          .filter((p) => {
            const tr = resolveSeatRoles(p, roles).trueRole
            return (
              tr?.faction === 'minion' &&
              normalizeDmRoleKey(tr.id) !== 'marionette'
            )
          })
          .map((p) => p.id)
        if (minionIds.length === 0) return null
        return {
          text: formatDmRoleInPlay(
            locale === 'en' ? 'Damsel' : '落难少女',
            locale,
          ),
          recipientPlayerIds: minionIds,
          suggestAlsoSendReply: true,
        }
      },
    },
    'curated-damsel-guess': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  hatter: {
    'curated-hatter-tea-party': {
      prompt: ({ locale }) =>
        locale === 'en'
          ? 'You may choose a new character of the same type'
          : '可以选择更换一个新的同类角色',
      promptRecipientPlayerIds: ({ allPlayers, roles }) => {
        if (!allPlayers || !roles) return undefined
        const evilIds = allPlayers
          .filter((p) => {
            const tr = resolveSeatRoles(p, roles).trueRole
            return (
              tr?.faction === 'demon' ||
              (tr?.faction === 'minion' &&
                normalizeDmRoleKey(tr.id) !== 'marionette')
            )
          })
          .map((p) => p.id)
        return evilIds.length > 0 ? evilIds : undefined
      },
      defaultAlsoSendReply: false,
      reply: ({ branchId, selectedTargets, selectedRoleNames, locale }) => {
        const match = /^change-([1-4])$/.exec(branchId)
        if (!match) {
          return { text: '', suggestAlsoSendReply: false }
        }
        const pairCount = Number(match[1])
        const messages: RoleDmMessage[] = []
        for (let i = 0; i < pairCount; i += 1) {
          const target = selectedTargets[i]
          const roleName = selectedRoleNames[i]
          if (target && roleName) {
            messages.push({
              playerId: target.id,
              text: formatDmRoleChange(roleName, locale),
            })
          }
        }
        if (messages.length === 0) {
          return { text: '', suggestAlsoSendReply: false }
        }
        return {
          text: messages.map((m) => m.text).join('\n'),
          messages,
          suggestAlsoSendReply: true,
        }
      },
    },
  },
  hermit: {
    'curated-hermit-setup': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  ogre: {
    'curated-ogre-choose': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale, 'other'),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, locale }) =>
        selectedTargets.length > 0
          ? { text: formatDmAck(locale), suggestAlsoSendReply: false }
          : null,
    },
  },
  plaguedoctor: {
    'curated-plaguedoctor-death': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: ({ branchId, selectedTargets, selectedRoleName, locale }) => {
        if (branchId === 'jinx-player-gains') {
          const target = selectedTargets[0]
          if (target && selectedRoleName) {
            return {
              text: formatDmGainAbility(selectedRoleName, locale),
              recipientPlayerIds: [target.id],
              suggestAlsoSendReply: true,
            }
          }
          return null
        }
        return { text: '', suggestAlsoSendReply: false }
      },
    },
  },
  puzzlemaster: {
    'curated-puzzlemaster-setup': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  snitch: {
    'curated-snitch-bluffs': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: ({ branchId, selectedTargets, selectedRoleNames, locale }) => {
        if (branchId === 'per-minion') {
          const target = selectedTargets[0]
          if (target && selectedRoleNames.length > 0) {
            return {
              text: formatDmThreeBluffs(selectedRoleNames, locale),
              recipientPlayerIds: [target.id],
              suggestAlsoSendReply: true,
            }
          }
          return null
        }
        return { text: '', suggestAlsoSendReply: false }
      },
    },
  },
  boffin: {
    'curated-boffin-ability': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ actor, selectedTargets, selectedRoleName, locale }) => {
        const target = selectedTargets[0]
        if (!target || !selectedRoleName) return null
        const recipients = Array.from(new Set([actor.id, target.id]))
        return {
          text:
            locale === 'en'
              ? `The Demon gained the ${selectedRoleName} ability`
              : `恶魔获得了${selectedRoleName}的能力`,
          recipientPlayerIds: recipients,
          suggestAlsoSendReply: true,
        }
      },
    },
  },
  fearmonger: {
    'curated-fearmonger-choose': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, locale }) =>
        selectedTargets.length > 0
          ? { text: formatDmAck(locale), suggestAlsoSendReply: false }
          : null,
    },
    'curated-fearmonger-execute': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  harpy: {
    'curated-harpy-choose': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(2, locale),
      defaultAlsoSendReply: true,
      reply: ({ selectedTargets, locale }) => {
        const t1 = selectedTargets[0]
        const t2 = selectedTargets[1]
        if (!t1 || !t2) return null
        const t2Seat = formatDmSeat(t2.seatIndex, locale)
        return {
          text:
            locale === 'en'
              ? `Tomorrow day and night, you must be mad: ${t2Seat} is Evil`
              : `你明天白天和夜晚需要疯狂：${t2Seat}是邪恶阵营`,
          recipientPlayerIds: [t1.id],
          suggestAlsoSendReply: true,
        }
      },
    },
    'curated-harpy-punish': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  marionette: {
    'curated-marionette-inform-demon': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ actor, selectedTargets, locale }) => {
        const target = selectedTargets[0]
        if (!target) return null
        const actorSeat = formatDmSeat(actor.seatIndex, locale)
        return {
          text: formatDmLearn(
            locale === 'en'
              ? `${actorSeat} is Marionette`
              : `${actorSeat}是提线木偶`,
            locale,
          ),
          recipientPlayerIds: [target.id],
          suggestAlsoSendReply: true,
        }
      },
    },
    'curated-marionette-perceived': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  mezepheles: {
    'curated-mezepheles-word': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ freeText, locale }) => {
        const word = freeText?.trim() ?? ''
        return word
          ? { text: formatDmLearn(word, locale), suggestAlsoSendReply: true }
          : null
      },
    },
    'curated-mezepheles-mark': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-mezepheles-turn': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ selectedTargets, locale }) => {
        const target = selectedTargets[0]
        if (!target) return null
        return {
          text: formatDmAlignmentChange('evil', locale),
          recipientPlayerIds: [target.id],
          suggestAlsoSendReply: true,
        }
      },
    },
  },
  organgrinder: {
    'curated-organgrinder-drunk': {
      prompt: ({ locale }) =>
        locale === 'en'
          ? 'Choose whether to be drunk tonight'
          : '今晚是否选择醉酒',
      defaultAlsoSendReply: false,
      reply: ({ locale }) => ({
        text: formatDmAck(locale),
        suggestAlsoSendReply: false,
      }),
    },
    'curated-organgrinder-sober': {
      prompt: ({ locale }) =>
        locale === 'en'
          ? 'Choose whether to be drunk tonight'
          : '今晚是否选择醉酒',
      defaultAlsoSendReply: false,
      reply: ({ locale }) => ({
        text: formatDmAck(locale),
        suggestAlsoSendReply: false,
      }),
    },
    'curated-organgrinder-tally': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  summoner: {
    'learn-roles': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ selectedRoleNames, locale }) =>
        selectedRoleNames.length > 0
          ? {
              text: formatDmThreeBluffs(selectedRoleNames, locale),
              suggestAlsoSendReply: true,
            }
          : null,
    },
    'curated-summoner-create-demon': {
      prompt: ({ locale }) =>
        locale === 'en'
          ? 'Please choose 1 player and 1 Demon character'
          : '请选择一名玩家和一个恶魔角色',
      defaultAlsoSendReply: true,
      reply: ({ selectedTargets, selectedRoleName, locale }) => {
        const target = selectedTargets[0]
        if (!target || !selectedRoleName) return null
        return {
          text: formatDmRoleChange(selectedRoleName, locale, 'evil'),
          recipientPlayerIds: [target.id],
          suggestAlsoSendReply: true,
        }
      },
    },
    'curated-summoner-setup': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  vizier: {
    'curated-vizier-announce': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  widow: {
    'curated-widow-grimoire-poison': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, locale }) =>
        selectedTargets.length > 0
          ? { text: formatDmAck(locale), suggestAlsoSendReply: false }
          : null,
    },
    'curated-widow-inform-good': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ selectedTargets, locale }) => {
        const target = selectedTargets[0]
        if (!target) return null
        return {
          text: formatDmRoleInPlay(locale === 'en' ? 'Widow' : '寡妇', locale),
          recipientPlayerIds: [target.id],
          suggestAlsoSendReply: true,
        }
      },
    },
  },
  wraith: {
    'curated-wraith-wake': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  xaan: {
    'curated-xaan-poison-all': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-xaan-dusk-clear': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-xaan-setup': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },

  // === Batch 6: Experimental Demons, Travelers & Qutler ===
  alhadikhia: {
    'curated-alhadikhia-choose': {
      prompt: ({ locale }) =>
        formatDmPlayerCountPrompt(3, locale, undefined, true),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, locale }) => {
        if (selectedTargets.length === 0) return null
        return {
          text:
            locale === 'en' ? 'Please choose to live or die' : '请选择生或死',
          recipientPlayerIds: selectedTargets.slice(0, 3).map((t) => t.id),
          suggestAlsoSendReply: true,
        }
      },
    },
    'choose-players': {
      prompt: ({ locale }) =>
        formatDmPlayerCountPrompt(3, locale, undefined, true),
      defaultAlsoSendReply: false,
    },
  },
  kazali: {
    'curated-kazali-minions': {
      prompt: ({ locale }) =>
        locale === 'en'
          ? 'Please choose the players and Minion characters'
          : '请选择要变为邪恶爪牙的玩家与角色',
      defaultAlsoSendReply: false,
      reply: ({ branchId, selectedTargets, selectedRoleNames, locale }) => {
        const match = /^minions-([1-3])$/.exec(branchId)
        if (!match) {
          return { text: '', suggestAlsoSendReply: false }
        }
        const pairCount = Number(match[1])
        const messages: RoleDmMessage[] = []
        for (let i = 0; i < pairCount; i += 1) {
          const target = selectedTargets[i]
          const roleName = selectedRoleNames[i]
          if (target && roleName) {
            messages.push({
              playerId: target.id,
              text: formatDmRoleChange(roleName, locale, 'evil'),
            })
          }
        }
        if (messages.length === 0) {
          return { text: '', suggestAlsoSendReply: false }
        }
        return {
          text: messages.map((m) => m.text).join('\n'),
          messages,
          suggestAlsoSendReply: true,
        }
      },
    },
    'choose-then-death': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
    'curated-kazali-setup': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  legion: {
    'curated-legion-kill': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-legion-invalid-vote': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-legion-n1': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  leviathan: {
    'curated-leviathan-announce': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-leviathan-good-executed': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-leviathan-day5-win': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  lilmonsta: {
    'curated-lilmonsta-babysit': {
      prompt: ({ locale }) =>
        locale === 'en'
          ? "Please choose who babysits Lil' Monsta tonight"
          : '请选择今晚照看小怪宝的玩家',
      promptRecipientPlayerIds: ({ allPlayers, roles }) => {
        if (!allPlayers || !roles) return undefined
        const minionIds = allPlayers
          .filter((p) => {
            const tr = resolveSeatRoles(p, roles).trueRole
            return (
              tr?.faction === 'minion' &&
              normalizeDmRoleKey(tr.id) !== 'marionette'
            )
          })
          .map((p) => p.id)
        return minionIds.length > 0 ? minionIds : undefined
      },
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, locale }) =>
        selectedTargets.length > 0
          ? { text: formatDmAck(locale), suggestAlsoSendReply: false }
          : null,
    },
    'curated-lilmonsta-skip-info': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-lilmonsta-kill': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-lilmonsta-setup': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  lleech: {
    'choose-then-poison': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale, 'alive'),
      defaultAlsoSendReply: false,
    },
    'choose-then-death': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
    'curated-lleech-host-rule': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  lordoftyphon: {
    'curated-typhon-minions': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: ({ branchId, selectedTargets, selectedRoleNames, locale }) => {
        const match = /^neighbors-([1-4])$/.exec(branchId)
        if (!match) {
          return { text: '', suggestAlsoSendReply: false }
        }
        const pairCount = Number(match[1])
        const messages: RoleDmMessage[] = []
        for (let i = 0; i < pairCount; i += 1) {
          const target = selectedTargets[i]
          const roleName = selectedRoleNames[i]
          if (target && roleName) {
            messages.push({
              playerId: target.id,
              text: formatDmRoleChange(roleName, locale, 'evil'),
            })
          }
        }
        if (messages.length === 0) {
          return { text: '', suggestAlsoSendReply: false }
        }
        return {
          text: messages.map((m) => m.text).join('\n'),
          messages,
          suggestAlsoSendReply: true,
        }
      },
    },
    'choose-then-death': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
    'curated-typhon-setup': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  ojo: {
    'choose-role': {
      prompt: ({ locale }) => formatDmRolePrompt(locale),
      defaultAlsoSendReply: false,
    },
    'curated-ojo-miss-kill': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  riot: {
    'curated-riot-turn-minions': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: ({ branchId, allPlayers, roles, selectedTargets, locale }) => {
        const recipientPlayerIds =
          branchId === 'all-minions'
            ? allPlayers
                .filter(
                  (p) => resolveSeatRoles(p, roles).trueRole?.faction === 'minion',
                )
                .map((p) => p.id)
            : branchId === 'pick-minions'
              ? selectedTargets.map((t) => t.id)
              : []
        if (recipientPlayerIds.length === 0) {
          return { text: '', suggestAlsoSendReply: false }
        }
        return {
          text: formatDmRoleChange(locale === 'en' ? 'Riot' : '暴乱', locale),
          recipientPlayerIds,
          suggestAlsoSendReply: true,
        }
      },
    },
    'curated-riot-nominate-kill': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  yaggababble: {
    'curated-yaggababble-phrase': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ freeText, locale }) => {
        const phrase = freeText?.trim() ?? ''
        return phrase
          ? { text: formatDmLearn(phrase, locale), suggestAlsoSendReply: true }
          : null
      },
    },
    'curated-yaggababble-said': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-yaggababble-kill': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  apprentice: {
    'gain-ability': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ selectedRoleName, locale }) =>
        selectedRoleName
          ? {
              text: formatDmGainAbility(selectedRoleName, locale),
              suggestAlsoSendReply: true,
            }
          : null,
    },
  },
  barista: {
    'curated-barista-effect': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: ({ branchId, selectedTargets, locale }) => {
        const target = selectedTargets[0]
        if (!target) return null
        if (branchId === 'sober-healthy') {
          return {
            text:
              locale === 'en'
                ? 'Tonight you are sober and healthy'
                : '你今晚清醒且健康',
            recipientPlayerIds: [target.id],
            suggestAlsoSendReply: true,
          }
        }
        if (branchId === 'act-twice') {
          return {
            text:
              locale === 'en'
                ? 'Tonight your ability works twice'
                : '你今晚行动两次',
            recipientPlayerIds: [target.id],
            suggestAlsoSendReply: true,
          }
        }
        return { text: '', suggestAlsoSendReply: false }
      },
    },
  },
  bonecollector: {
    'curated-bonecollector-regain': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale, 'dead'),
      defaultAlsoSendReply: true,
      reply: ({ selectedTargets, locale }) => {
        const target = selectedTargets[0]
        if (!target) return null
        return {
          text:
            locale === 'en'
              ? 'You regained your own ability until dusk'
              : '你恢复了自身能力（至下个黄昏）',
          recipientPlayerIds: [target.id],
          suggestAlsoSendReply: true,
        }
      },
    },
  },
  bureaucrat: {
    'choose-players': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
  },
  cacklejack: {
    'curated-cacklejack-night': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ selectedTargets, selectedRoleName, locale }) => {
        const target = selectedTargets[0]
        if (!target || !selectedRoleName) return null
        return {
          text: formatDmRoleChange(selectedRoleName, locale),
          recipientPlayerIds: [target.id],
          suggestAlsoSendReply: true,
        }
      },
    },
    'curated-cacklejack-day': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  harlot: {
    'choose-then-learn-role': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale, 'alive'),
      defaultAlsoSendReply: true,
      reply: ({ selectedTargets, selectedRoleName, locale }) => {
        const target = selectedTargets[0]
        if (!target || !selectedRoleName) return null
        const seat = formatDmSeat(target.seatIndex, locale)
        return {
          text: formatDmLearn(
            locale === 'en'
              ? `${seat} is ${selectedRoleName}`
              : `${seat}是${selectedRoleName}`,
            locale,
          ),
          suggestAlsoSendReply: true,
        }
      },
    },
    'curated-harlot-both-die': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  thief: {
    'choose-players': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
  },
  qutler: {
    'choose-master': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale, 'other'),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, locale }) =>
        selectedTargets.length > 0
          ? { text: formatDmAck(locale), suggestAlsoSendReply: false }
          : null,
    },
  },

  // === Batch 7: Huadeng Chushang (including Revised Variants) ===
  banxian: {
    'curated-banxian-redirect': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  bianlianshi: {
    'gain-ability': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-bianlianshi-mad': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-bianlianshi-dusk-lose': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  dagengren: {
    'curated-dagengren-guess': {
      prompt: ({ locale }) =>
        locale === 'en'
          ? "Please guess the distance to tonight's first death"
          : '请猜测今晚首个死亡玩家与你的距离',
      defaultAlsoSendReply: false,
      reply: ({ numberValue, locale }) =>
        numberValue
          ? { text: formatDmAck(locale), suggestAlsoSendReply: false }
          : null,
    },
    'curated-dagengren-hit': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  dianxiaoer: {
    'learn-players': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
    'curated-dianxiaoer-setup': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  geling: {
    'curated-geling-audience': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-geling-night-death': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  heshang: {
    'curated-heshang-trigger': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ locale }) => ({
        text: formatDmLearn(
          locale === 'en' ? 'your ability was triggered' : '你的能力被触发',
          locale,
        ),
        suggestAlsoSendReply: true,
      }),
    },
  },
  jinyiwei: {
    'choose-guard': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
    'curated-jinyiwei-substitute': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  langzhong: {
    'curated-langzhong-word': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale, 'other'),
      defaultAlsoSendReply: true,
      reply: ({ freeText, locale }) => {
        const word = freeText?.trim() ?? ''
        return word
          ? { text: formatDmLearn(word, locale), suggestAlsoSendReply: true }
          : null
      },
    },
  },
  qintianjian: {
    'instant-side-left': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ locale }) => ({
        text: formatDmLearn(locale === 'en' ? 'Left side' : '左侧', locale),
      }),
    },
    'instant-side-right': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ locale }) => ({
        text: formatDmLearn(locale === 'en' ? 'Right side' : '右侧', locale),
      }),
    },
    'instant-side-tie': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ locale }) => ({
        text: formatDmLearn(
          locale === 'en' ? 'Both sides equal' : '两侧相同',
          locale,
        ),
      }),
    },
    'curated-qintianjian-adjacent-evil': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ branchId, locale }) => {
        if (branchId === 'false-left') {
          return {
            text: formatDmLearn(locale === 'en' ? 'Left side' : '左侧', locale),
            suggestAlsoSendReply: true,
          }
        }
        if (branchId === 'false-right') {
          return {
            text: formatDmLearn(locale === 'en' ? 'Right side' : '右侧', locale),
            suggestAlsoSendReply: true,
          }
        }
        if (branchId === 'false-tie') {
          return {
            text: formatDmLearn(
              locale === 'en' ? 'Both sides equal' : '两侧相同',
              locale,
            ),
            suggestAlsoSendReply: true,
          }
        }
        return { text: '', suggestAlsoSendReply: false }
      },
    },
  },
  wudaozhe: {
    'curated-wudaozhe-transform': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ selectedRoleName, locale }) =>
        selectedRoleName
          ? {
              text: formatDmRoleChange(selectedRoleName, locale),
              suggestAlsoSendReply: true,
            }
          : null,
    },
    'curated-wudaozhe-setup': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  xionghaizi: {
    'curated-xionghaizi-prank': {
      prompt: ({ locale }) =>
        locale === 'en'
          ? 'Please choose 1 Townsfolk character'
          : '请选择一个镇民角色',
      defaultAlsoSendReply: false,
      reply: ({ selectedRoleId, locale }) =>
        selectedRoleId
          ? { text: formatDmAck(locale), suggestAlsoSendReply: false }
          : null,
    },
  },
  xizi: {
    'curated-xizi-n1': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-xizi-setup': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-xizi-swap': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  xizigai: {
    'curated-xizigai-n1': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-xizigai-setup-drunk': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-xizigai-block-align': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-xizigai-swap': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  yinyangshi: {
    'learn-roles': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
  },
  nichen: {
    'curated-nichen-choose': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale, 'other'),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, locale }) =>
        selectedTargets.length > 0
          ? { text: formatDmAck(locale), suggestAlsoSendReply: false }
          : null,
    },
    'curated-nichen-turn-evil': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: ({ branchId, selectedTargets, locale }) => {
        if (branchId === 'target-first') {
          return {
            text: formatDmAlignmentChange('evil', locale),
            suggestAlsoSendReply: true,
          }
        }
        if (branchId === 'actor-first' && selectedTargets[0]) {
          return {
            text: formatDmAlignmentChange('evil', locale),
            recipientPlayerIds: [selectedTargets[0].id],
            suggestAlsoSendReply: true,
          }
        }
        return { text: '', suggestAlsoSendReply: false }
      },
    },
  },
  shaxing: {
    'curated-shaxing-death': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  shijie: {
    'curated-shijie-redirect': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  shusheng: {
    'curated-shusheng-n1': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ allPlayers, roles, locale }) => {
        const demonIds = allPlayers
          .filter(
            (p) => resolveSeatRoles(p, roles).trueRole?.faction === 'demon',
          )
          .map((p) => p.id)
        if (demonIds.length === 0) return null
        return {
          text: formatDmRoleInPlay(
            locale === 'en' ? 'Shusheng' : '书生',
            locale,
          ),
          recipientPlayerIds: demonIds,
          suggestAlsoSendReply: true,
        }
      },
    },
    'curated-shusheng-guess': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-shusheng-extra-kill': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  ganshiren: {
    'curated-ganshiren-corpse': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-ganshiren-setup': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  humeiniang: {
    'curated-humeiniang-charm': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: true,
      reply: ({ selectedTargets, locale }) => {
        const target = selectedTargets[0]
        if (!target) return null
        return {
          text: formatDmRoleInPlay(
            locale === 'en' ? 'Humeiniang' : '狐媚娘',
            locale,
          ),
          recipientPlayerIds: [target.id],
          suggestAlsoSendReply: true,
        }
      },
    },
    'curated-humeiniang-turn-evil': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ selectedTargets, locale }) => {
        const target = selectedTargets[0]
        if (!target) return null
        return {
          text: formatDmAlignmentChange('evil', locale),
          recipientPlayerIds: [target.id],
          suggestAlsoSendReply: true,
        }
      },
    },
  },
  jinweijun: {
    'curated-jinweijun-execute': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  jinweijungai: {
    'curated-jinweijungai-n1': {
      prompt: ({ locale }) =>
        locale === 'en' ? 'Please choose alive or dead' : '请选择存活或死亡',
      defaultAlsoSendReply: false,
      reply: ({ branchId, locale }) =>
        branchId
          ? { text: formatDmAck(locale), suggestAlsoSendReply: false }
          : null,
    },
    'curated-jinweijungai-execute': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  yangguren: {
    'curated-yangguren-mark': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-yangguren-kill': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  hundun: {
    'choose-then-death': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
    'curated-hundun-poison': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-hundun-dusk-clear': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  qiongqi: {
    'choose-then-death': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
    'curated-qiongqi-special-night': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, locale }) =>
        selectedTargets.length > 0
          ? { text: formatDmAck(locale), suggestAlsoSendReply: false }
          : null,
    },
    'curated-qiongqi-outsider-died': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-qiongqi-setup': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  taotie: {
    'choose-then-death': {
      prompt: ({ locale }) =>
        locale === 'en'
          ? 'Please choose any number of players'
          : '请选择任意名玩家',
      defaultAlsoSendReply: false,
    },
    'curated-taotie-setup': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  taowu: {
    'choose-then-death': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
    'curated-taowu-survive': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-taowu-n1': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  jiaohuazi: {
    'curated-jiaohuazi-beg': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-jiaohuazi-dawn-lose': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },

  // === Batch 8: Shanyu Yulai ===
  bingbi: {
    'curated-bingbi-learn': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ selectedTargets, locale }) => {
        const target = selectedTargets[0]
        if (!target) return null
        return {
          text: formatDmLearn(formatDmSeat(target.seatIndex, locale), locale),
          suggestAlsoSendReply: true,
        }
      },
    },
  },
  chongfei: {
    'curated-chongfei-break-rule': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ freeText, locale }) => {
        const content = freeText?.trim() ?? ''
        return content
          ? {
              text:
                locale === 'en'
                  ? `The Storyteller broke a rule for you: ${content}`
                  : `说书人为你打破规则：${content}`,
              suggestAlsoSendReply: true,
            }
          : null
      },
    },
  },
  daoshi: {
    'choose-conditional-self-die-target-drunk': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, locale }) =>
        selectedTargets.length > 0
          ? { text: formatDmAck(locale), suggestAlsoSendReply: false }
          : null,
    },
  },
  fangshi: {
    'curated-fangshi-number': {
      prompt: ({ locale }) =>
        locale === 'en' ? 'Please choose a number' : '请选择一个数字',
      defaultAlsoSendReply: false,
      reply: ({ numberValue, locale }) =>
        numberValue
          ? { text: formatDmAck(locale), suggestAlsoSendReply: false }
          : null,
    },
    'learn-roles': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
  },
  limao: {
    'choose-players-deferred': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
    'curated-limao-swap': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ actor, selectedTargets, selectedRoleName, locale }) => {
        const target = selectedTargets[0]
        if (!target || !selectedRoleName) return null
        const messages: RoleDmMessage[] = [
          {
            playerId: actor.id,
            text: formatDmRoleChange(selectedRoleName, locale),
          },
          {
            playerId: target.id,
            text: formatDmRoleChange(
              locale === 'en' ? 'Limao' : '狸猫',
              locale,
            ),
          },
        ]
        return {
          text: messages.map((m) => m.text).join('\n'),
          messages,
          suggestAlsoSendReply: true,
        }
      },
    },
  },
  qianke: {
    'choose-conditional-redirect': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(2, locale),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, locale }) =>
        selectedTargets.length > 0
          ? { text: formatDmAck(locale), suggestAlsoSendReply: false }
          : null,
    },
    'curated-qianke-redirect': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  tixingguan: {
    'learn-player-is-role': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ selectedRoleName, locale }) =>
        selectedRoleName
          ? {
              text: formatDmLearn(selectedRoleName, locale),
              suggestAlsoSendReply: true,
            }
          : null,
    },
    'curated-tixingguan-nominate': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  xuncha: {
    'curated-xuncha-patrol': {
      prompt: ({ locale }) =>
        locale === 'en'
          ? 'Please choose 2 Good characters'
          : '请选择两个善良角色',
      defaultAlsoSendReply: false,
      reply: ({ selectedRoleNames, locale }) =>
        selectedRoleNames.length > 0
          ? { text: formatDmAck(locale), suggestAlsoSendReply: false }
          : null,
    },
  },
  yinluren: {
    'choose-then-yes-no': {
      prompt: ({ locale }) => formatDmUpToPlayerCountPrompt(3, locale),
      defaultAlsoSendReply: true,
    },
  },
  yishi: {
    'curated-yishi-result': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ branchId, locale }) => {
        if (branchId === 'yes-keep' || branchId === 'yes-lose') {
          return {
            text: formatDmLearn(locale === 'en' ? 'Yes' : '是', locale),
            suggestAlsoSendReply: true,
          }
        }
        if (branchId === 'no-keep' || branchId === 'no-lose') {
          return {
            text: formatDmLearn(locale === 'en' ? 'No' : '否', locale),
            suggestAlsoSendReply: true,
          }
        }
        return { text: '', suggestAlsoSendReply: false }
      },
    },
    'curated-yishi-declare': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  zhen: {
    'choose-role': {
      prompt: ({ locale }) => formatDmRolePrompt(locale, true, 'townsfolk'),
      defaultAlsoSendReply: false,
    },
    'curated-zhen-self': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  zhifu: {
    'learn-yes-no': {
      prompt: () => '',
      defaultAlsoSendReply: true,
    },
  },
  jiubao: {
    'curated-jiubao-drunk': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-jiubao-update': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  rulianshi: {
    'curated-rulianshi-become-demon': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ selectedRoleName, locale }) =>
        selectedRoleName
          ? {
              text: formatDmRoleChange(selectedRoleName, locale, 'evil'),
              suggestAlsoSendReply: true,
            }
          : null,
    },
    'curated-rulianshi-lose-ability': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  gudiao: {
    'curated-gudiao-poison': {
      prompt: () => '',
      defaultAlsoSendReply: true,
      reply: ({ selectedRoleName, locale }) =>
        selectedRoleName
          ? {
              text: formatDmLearn(selectedRoleName, locale),
              suggestAlsoSendReply: true,
            }
          : null,
    },
    'curated-gudiao-reverse': {
      prompt: ({ locale }) =>
        locale === 'en'
          ? 'Choose whether to reverse direction to counter-clockwise'
          : '是否改变飞行方向为逆时针',
      defaultAlsoSendReply: false,
      reply: ({ locale }) => ({
        text: formatDmAck(locale),
        suggestAlsoSendReply: false,
      }),
    },
    'curated-gudiao-register': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  huapi: {
    'curated-huapi-corpse': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale, 'alive'),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, locale }) =>
        selectedTargets.length > 0
          ? { text: formatDmAck(locale), suggestAlsoSendReply: false }
          : null,
    },
    'curated-huapi-rebirth': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  mengpo: {
    'curated-mengpo-choice': {
      prompt: ({ locale }) =>
        formatDmPlayerCountPrompt(1, locale, 'alive', true),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, locale }) => {
        const target = selectedTargets[0]
        if (!target) return null
        return {
          text:
            locale === 'en'
              ? 'Please choose: 1. Lose your ability / 2. Die and keep your ability until dusk'
              : '请选择：1. 失去能力 / 2. 死亡但保留能力至黄昏',
          recipientPlayerIds: [target.id],
          suggestAlsoSendReply: true,
        }
      },
    },
  },
  niangjiushi: {
    'curated-niangjiushi-brew': {
      prompt: ({ locale }) =>
        locale === 'en'
          ? 'Please choose 1 Townsfolk character and supply a piece of info'
          : '请选择一个镇民角色并提供一条信息',
      defaultAlsoSendReply: false,
      reply: ({ selectedRoleId, freeText, locale }) =>
        selectedRoleId || freeText?.trim()
          ? { text: formatDmAck(locale), suggestAlsoSendReply: false }
          : null,
    },
  },
  baojunnew: {
    'choose-then-death': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
    'curated-baojun-tyranny': {
      prompt: ({ locale }) => formatDmUpToPlayerCountPrompt(2, locale),
      defaultAlsoSendReply: false,
      reply: ({ branchId, selectedTargets, locale }) =>
        branchId === 'double-kill' && selectedTargets.length > 0
          ? { text: formatDmAck(locale), suggestAlsoSendReply: false }
          : { text: '', suggestAlsoSendReply: false },
    },
  },
  dianyuzhang: {
    'choose-players-deferred': {
      prompt: ({ locale }) => formatDmUpToPlayerCountPrompt(3, locale),
      defaultAlsoSendReply: false,
    },
    'curated-dianyuzhang-resolve': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
    'curated-dianyuzhang-day-mark': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  guhuoniao: {
    'choose-then-death': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
    'curated-guhuoniao-gain': {
      prompt: () => '',
      defaultAlsoSendReply: false,
      reply: () => ({ text: '' }),
    },
  },
  jianning: {
    'choose-then-death': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
    },
    'curated-jianning-minion-kill': {
      prompt: ({ locale }) => formatDmPlayerCountPrompt(1, locale),
      defaultAlsoSendReply: false,
      reply: ({ selectedTargets, locale }) =>
        selectedTargets.length > 0
          ? { text: formatDmAck(locale), suggestAlsoSendReply: false }
          : null,
    },
  },
}

export function resolveCuratedDmOverride(
  roleId: string | undefined,
  actionId: string,
): RoleDmActionOverride | undefined {
  const key = normalizeDmRoleKey(roleId)
  if (!key) return undefined
  const table = CURATED_DM_OVERRIDES[key]
  if (!table) return undefined
  return table[actionId] ?? table['*']
}
