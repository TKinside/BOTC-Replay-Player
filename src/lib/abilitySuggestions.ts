import type {
  CustomQuickActionStatusEffect,
  CustomQuickActionStep,
  CustomRoleQuickAction,
  Match,
  Phase,
  RoleDef,
  ScriptCustomRoleActionsMap,
} from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import { readRoleAbilityText } from './cognitiveOverride'
import {
  isCustomQuickActionStatic,
  normalizeQuickActionSteps,
  type ScopedGroupQuickAction,
} from './customRoleQuickActions'
import { resolveCuratedRoleSpec } from './curatedRoleSuggestions'
import { makeCuratedActionSuggestion } from './curatedRoles/shared'
import {
  parseLogText,
  stripTextColorMarkup,
  type PlayerAlignment,
} from './customTextCompose'
import { isFangGuRole } from './fangGu'
import {
  CLAIM_PREFIX_TAG,
  CLAIM_PREFIX_TAG_EN,
  resolveSubjectClauses,
} from './logSubjectParse'
import type { EffectivePlayer } from './playerTimeline'
import { isOfficialRoleUnmodifiedName, localizeRoleName } from './roleLocalization'
import {
  findMatchJinxes,
  inferMechanicsFromAbilityText,
  lookupWikiRole,
  type WikiJinxEntry,
  type WikiRoleEntry,
  type WikiRoleMechanics,
  type WikiRoleTiming,
} from './wikiRoleIndex'
import type { PlayerRecordActionId } from '@/ui/lib/playerRecordActions'

export type AbilityCondition =
  | { kind: 'target-faction'; faction: RoleDef['faction']; label: string }
  | { kind: 'target-alignment'; alignment: 'good' | 'evil'; label: string }
  | {
      kind: 'target-specific-role'
      roleName: string
      roleId?: string
      label: string
    }
  | { kind: 'targets-same-alignment'; label: string }
  | { kind: 'targets-distinct-factions'; label: string }
  | { kind: 'role-in-play'; label: string }
  | { kind: 'role-not-in-play'; label: string }
  | { kind: 'guess-wrong'; label: string }
  | { kind: 'manual'; label: string }

export type ConditionEvalContext = {
  selectedPlayers?: readonly EffectivePlayer[]
  selectedRole?: RoleDef
  allPlayers: readonly EffectivePlayer[]
  roles: readonly RoleDef[]
  locale?: AppLocale
}

export type ConditionEvaluation = {
  status: 'met' | 'unmet' | 'unknown'
  reason: string
  /** Matching in-play player IDs for `role-in-play` / `role-not-in-play`. */
  matchedPlayerIds?: string[]
}

export type CustomEffectTemplate =
  | { kind: 'exorcist-no-wake' }
  | { kind: 'preacher-lose-ability' }
  | { kind: 'swap-roles'; withPoison?: boolean }
  | { kind: 'actor-died-target-drunk' }
  | { kind: 'actor-team-loses' }
  | { kind: 'redirect-targets' }
  | { kind: 'target-not-in-play-townsfolk' }
  | { kind: 'literal'; text: string }

export type ChoosePlayersFollowUp =
  | { kind: 'learn-yes-no'; condition?: AbilityCondition }
  | {
      kind: 'learn-number'
      suggestedSuffix?: string
      condition?: AbilityCondition
    }
  | { kind: 'learn-role-of-chosen'; condition?: AbilityCondition }
  | { kind: 'learn-roles'; note?: string; condition?: AbilityCondition }
  | { kind: 'learn-alignment'; condition?: AbilityCondition }
  | { kind: 'target-poisoned'; condition?: AbilityCondition }
  | { kind: 'target-drunk'; condition?: AbilityCondition }
  | { kind: 'target-died'; condition?: AbilityCondition }
  | { kind: 'target-revived'; condition?: AbilityCondition }
  | { kind: 'actor-died'; condition?: AbilityCondition }
  | { kind: 'fanggu-kill'; condition?: AbilityCondition }
  | {
      kind: 'custom-effect'
      checkboxLabel: string
      effectIcon: PlayerRecordActionId
      extraIcons?: PlayerRecordActionId[]
      effectTemplate: CustomEffectTemplate
      effectLocale?: AppLocale
      condition?: AbilityCondition
    }

/** Build the log text for a serializable `custom-effect` follow-up template. */
export function buildCustomEffectSnippet(
  followUp: Extract<ChoosePlayersFollowUp, { kind: 'custom-effect' }>,
  ctx: {
    actorToken: string
    targetTokens: readonly string[]
    locale?: AppLocale
  },
): string {
  const template = followUp.effectTemplate
  if (!template) return ''
  const resolvedLocale = ctx.locale ?? followUp.effectLocale ?? getCurrentLocale()
  const isEn = resolvedLocale === 'en'
  const sep = isEn ? ', ' : '、'
  const targetStr = ctx.targetTokens.join(sep)
  switch (template.kind) {
    case 'exorcist-no-wake':
      return isEn
        ? `${targetStr} learned they were chosen by ${ctx.actorToken} and will not wake tonight`
        : `${targetStr}得知了被${ctx.actorToken}选中且当晚不会被唤醒`
    case 'preacher-lose-ability':
      return isEn
        ? `${targetStr} learned they were chosen by ${ctx.actorToken} and lost their ability`
        : `${targetStr}得知了被${ctx.actorToken}选中并失去能力`
    case 'swap-roles':
      if (isEn) {
        return template.withPoison
          ? `${ctx.actorToken} and ${targetStr} swapped characters and alignments; ${targetStr} became poisoned`
          : `${ctx.actorToken} and ${targetStr} swapped characters`
      }
      return template.withPoison
        ? `${ctx.actorToken}与${targetStr}交换了角色和阵营，${targetStr}中毒了`
        : `${ctx.actorToken}与${targetStr}交换了角色`
    case 'actor-died-target-drunk':
      return isEn
        ? `${ctx.actorToken} died, ${targetStr} became drunk`
        : `${ctx.actorToken}死亡了，${targetStr}醉酒了`
    case 'actor-team-loses':
      return isEn
        ? `${ctx.actorToken}'s team loses`
        : `${ctx.actorToken}所在阵营落败`
    case 'redirect-targets':
      return isEn
        ? `${ctx.targetTokens.join(' and ')} redirect their ability targets tonight`
        : `${ctx.targetTokens.join('与')}今晚将互相转移能力目标`
    case 'target-not-in-play-townsfolk':
      return isEn
        ? `${targetStr} became a not-in-play Townsfolk`
        : `${targetStr}变为一个不在场的镇民角色`
    case 'literal':
      return template.text
  }
}

export type ChoosePlayerAndRoleFollowUp =
  | 'target-role-change'
  | 'target-mad-about-role'
  | 'actor-died-on-wrong-guess'

export type ChooseRoleInPlayFollowUp =
  | 'holder-drunk'
  | 'holder-poison-and-death'
  | 'holder-death'

export type AbilitySuggestionAction =
  | {
      kind: 'instant-snippet'
      /** Direct snippet built with `actorToken` (e.g. 间谍查看了魔典). */
      buildSnippet: (actorToken: string) => string
    }
  | {
      kind: 'choose-players'
      expectedCount?: number
      defaultNote?: string
      followUp?: ChoosePlayersFollowUp
    }
  | {
      kind: 'choose-role'
      gainAbilityAfter?: boolean
      inPlayFollowUp?: ChooseRoleInPlayFollowUp
      condition?: AbilityCondition
    }
  | {
      kind: 'choose-player-and-role'
      followUp?: ChoosePlayerAndRoleFollowUp
      condition?: AbilityCondition
    }
  | {
      kind: 'learn-number'
      /** Optional suggested unit chip to highlight (e.g. '名邪恶玩家'). */
      suggestedSuffix?: string
    }
  | {
      kind: 'learn-yes-no'
      defaultNote?: string
    }
  | {
      kind: 'learn-two-players-role'
    }
  | {
      kind: 'learn-player-is-role'
      prefillTargetPlayerId?: string
    }
  | {
      kind: 'learn-players'
      expectedCount?: number
      defaultNote?: string
    }
  | {
      kind: 'learn-roles'
      defaultNote?: string
    }
  | {
      kind: 'learn-alignment'
    }
  | {
      kind: 'mad'
    }
  | {
      kind: 'role-change'
    }
  | {
      kind: 'gain-ability'
    }
  | {
      kind: 'custom-quick-action'
      actionId: string
      label: string
      template: string
      isStatic: boolean
      oncePerGame?: boolean
      statusEffect?: CustomQuickActionStatusEffect
      isScriptGlobal?: boolean
      steps?: CustomQuickActionStep[]
    }

export type AbilitySuggestion = {
  id: string
  label: string
  hint: string
  icon: PlayerRecordActionId
  badge?: string
  /** Populated when this recommendation originates from a chronologically gained role ability. */
  sourceRoleName?: string
  /** Context-derived relevance tier (`primary` matches current phase/life/uses; `secondary` is folded). */
  relevance?: 'primary' | 'secondary'
  /** Short human-readable explanation when downgraded to `secondary` (e.g. 首夜专属 / 限次已用). */
  relevanceReason?: string
  /** Optional per-suggestion timing override for split-phase roles (e.g. 痢蛭 / 教父 / 召唤师). */
  timingOverride?: WikiRoleTiming[]
  /** Optional per-suggestion dead-state override (e.g. Spy grimoire vs Spy registration). */
  worksWhileDeadOverride?: boolean
  /** Keep suggestion primary during the `end` (game-over settlement) phase (e.g. Heretic / Politician). */
  allowInEndPhase?: boolean
  /** Canonical role id that generated this suggestion (set by inferPlayerAbilitySuggestionReport). */
  sourceRoleId?: string
  /** True when this suggestion belongs to the currently clicked/guided night slot. */
  isFocusedSlot?: boolean
  /** Exempt recurring night actions (e.g. Fang Gu kill) from match-wide once-per-game demotion. */
  exemptFromOnceDemotion?: boolean
  /** True when defined per-script by the user instead of auto-inferred. */
  isCustom?: boolean
  action: AbilitySuggestionAction
}

export type AbilityImpairmentInfo = {
  isImpaired: boolean
  reasons: string[]
  summary: string
}

export type AbilitySuggestionContext = {
  /** Most recently executed player id (e.g. today's daytime execution for Undertaker / Cannibal). */
  recentExecutedPlayerId?: string
  recentExecutedPlayerName?: string
  /** Current composer phase kind & 1-based index for timing-based ranking/folding. */
  phaseKind?: Phase['kind']
  phaseIndex?: number
  /** Active actor live state & cognitive override context. */
  actorDead?: boolean
  actorAlignment?: PlayerAlignment
  actorConditions?: readonly ('poisoned' | 'drunk' | 'mad')[]
  actorOverrideRoleName?: string
  /** True when the actor's once-per-game ability has already been logged in this match. */
  alreadyUsedOnceAbility?: boolean
  /** Script role pool used to surface matching official/华灯 jinx rules. */
  scriptRoles?: readonly RoleDef[]
  /** Role id of the currently focused night-order slot (promotes matching suggestions). */
  focusRoleId?: string
  /** Optional per-role once-per-game exhaustion flags (overrides global `alreadyUsedOnceAbility`). */
  usedOnceByRoleId?: ReadonlyMap<string, boolean>
  /** True once the global Fang Gu Outsider conversion has occurred in this match. */
  fangGuJumpUsed?: boolean
  /** Per-role user-defined quick actions scoped to the current match script. */
  customQuickActionsByRoleId?: ScriptCustomRoleActionsMap
  /** Action IDs of custom once-per-game quick actions already committed by this player. */
  usedCustomQuickActionIds?: ReadonlySet<string>
  locale?: AppLocale
}

export type AbilitySuggestionReport = {
  suggestions: AbilitySuggestion[]
  primarySuggestions: AbilitySuggestion[]
  secondarySuggestions: AbilitySuggestion[]
  impairment?: AbilityImpairmentInfo
  mechanics?: WikiRoleMechanics
  jinxes?: WikiJinxEntry[]
  wikiEntry?: WikiRoleEntry
  abilityText: string
  source: 'wiki-index' | 'keyword-fallback' | 'none'
  /** Summary text for each chronologically gained script role ability included in `suggestions`. */
  gainedAbilitySummaries?: Array<{
    roleId: string
    roleName: string
    abilityText: string
  }>
}

const FACTION_LABEL_ZH: Record<RoleDef['faction'], string> = {
  townsfolk: '镇民',
  outsider: '外来者',
  minion: '爪牙',
  demon: '恶魔',
  traveler: '旅行者',
  fabled: '传奇角色',
  loric: '故事角色',
  unknown: '未知阵营',
}

const FACTION_LABEL_EN: Record<RoleDef['faction'], string> = {
  townsfolk: 'Townsfolk',
  outsider: 'Outsider',
  minion: 'Minion',
  demon: 'Demon',
  traveler: 'Traveler',
  fabled: 'Fabled',
  loric: 'Loric',
  unknown: 'Unknown',
}

function getSuggestionFactionLabel(
  faction: RoleDef['faction'],
  locale: AppLocale,
): string {
  return locale === 'en' ? FACTION_LABEL_EN[faction] : FACTION_LABEL_ZH[faction]
}

function normalizeRoleKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]/g, '')
}

function resolvePlayerRole(
  player: EffectivePlayer,
  roles: readonly RoleDef[],
): RoleDef | undefined {
  const trueRoleId = player.cognitiveOverrideRoleId ?? player.roleId
  if (!trueRoleId) return undefined
  return roles.find((r) => r.id === trueRoleId)
}

function resolvePlayerFaction(
  player: EffectivePlayer,
  roles: readonly RoleDef[],
): RoleDef['faction'] | undefined {
  const role = resolvePlayerRole(player, roles)
  if (!role) return undefined
  if (role.faction && role.faction !== 'unknown') return role.faction
  const wiki = lookupWikiRole(role)
  return wiki?.faction
}

function resolvePlayerAlignment(
  player: EffectivePlayer,
  roles: readonly RoleDef[],
): 'good' | 'evil' | undefined {
  if (player.alignment === 'good' || player.alignment === 'evil') {
    return player.alignment
  }
  const faction = resolvePlayerFaction(player, roles)
  if (faction === 'townsfolk' || faction === 'outsider') return 'good'
  if (faction === 'minion' || faction === 'demon') return 'evil'
  return undefined
}

function findRoleHolders(
  role: RoleDef,
  allPlayers: readonly EffectivePlayer[],
  roles: readonly RoleDef[],
): EffectivePlayer[] {
  const targetNameKey = normalizeRoleKey(role.name)
  const targetIdKey = normalizeRoleKey(role.id)
  return allPlayers.filter((p) => {
    if (!p.roleId) return false
    if (p.roleId === role.id) return true
    const held = roles.find((r) => r.id === p.roleId)
    if (!held) return false
    return (
      normalizeRoleKey(held.name) === targetNameKey ||
      normalizeRoleKey(held.id) === targetIdKey
    )
  })
}

/**
 * Evaluate a conditional ability's `如果…` predicate against the live round-table
 * player states so Storyteller log recording can auto-check or auto-uncheck
 * conditional follow-up effects accurately (while remaining manually overridable).
 */
export function evaluateAbilityCondition(
  condition: AbilityCondition,
  ctx: ConditionEvalContext,
): ConditionEvaluation {
  const locale = ctx.locale ?? getCurrentLocale()
  const isEn = locale === 'en'
  const sep = isEn ? ', ' : '、'
  const selected = ctx.selectedPlayers ?? []

  switch (condition.kind) {
    case 'target-faction': {
      const factionName = getSuggestionFactionLabel(condition.faction, locale)
      if (selected.length === 0) {
        return {
          status: 'unknown',
          reason: isEn
            ? `Will auto-check if selected player is ${factionName}`
            : `选择玩家后将自动判定是否为${factionName}`,
        }
      }
      const factions = selected.map((p) => resolvePlayerFaction(p, ctx.roles))
      if (factions.some((f) => !f)) {
        return {
          status: 'unknown',
          reason: isEn
            ? 'Selected player has no assigned role yet'
            : '所选玩家尚未分配角色，请按实际情况勾选',
        }
      }
      if (factions.some((f) => f === condition.faction)) {
        return {
          status: 'met',
          reason: isEn
            ? `Selected player is ${factionName}; follow-up checked`
            : `所选玩家是${factionName}，已自动勾选后续效果`,
        }
      }
      return {
        status: 'unmet',
        reason: isEn
          ? `Selected player is not ${factionName} (check manually if impaired)`
          : `所选玩家不是${factionName}，默认不触发（受干扰可手动勾选）`,
      }
    }

    case 'target-alignment': {
      const alignName = isEn
        ? condition.alignment === 'good'
          ? 'Good'
          : 'Evil'
        : condition.alignment === 'good'
          ? '善良阵营'
          : '邪恶阵营'
      if (selected.length === 0) {
        return {
          status: 'unknown',
          reason: isEn
            ? `Will auto-check if selected player is ${alignName}`
            : `选择玩家后将自动判定是否为${alignName}`,
        }
      }
      const alignments = selected.map((p) =>
        resolvePlayerAlignment(p, ctx.roles),
      )
      if (alignments.some((a) => !a)) {
        return {
          status: 'unknown',
          reason: isEn
            ? 'Selected player alignment unknown'
            : '所选玩家阵营未知，请按实际情况勾选',
        }
      }
      if (alignments.every((a) => a === condition.alignment)) {
        return {
          status: 'met',
          reason: isEn
            ? `Selected player is ${alignName}; follow-up checked`
            : `所选玩家为${alignName}，已自动勾选后续效果`,
        }
      }
      return {
        status: 'unmet',
        reason: isEn
          ? `Selected player is not ${alignName} (check manually if impaired)`
          : `所选玩家不是${alignName}，默认不触发（受干扰可手动勾选）`,
      }
    }

    case 'target-specific-role': {
      const targetDispName = condition.roleId
        ? localizeRoleName(
            { id: condition.roleId, name: condition.roleName, source: 'official' },
            locale,
          )
        : condition.roleName
      if (selected.length === 0) {
        return {
          status: 'unknown',
          reason: isEn
            ? `Will auto-check if target is ${targetDispName}`
            : `选择玩家后将自动判定是否为「${targetDispName}」`,
        }
      }
      const targetNameKey = normalizeRoleKey(condition.roleName)
      const targetIdKey = condition.roleId
        ? normalizeRoleKey(condition.roleId)
        : ''
      let hasUnassigned = false
      for (const p of selected) {
        const role = resolvePlayerRole(p, ctx.roles)
        if (!role) {
          hasUnassigned = true
          continue
        }
        const wiki = lookupWikiRole(role, 'zh-CN')
        const nameMatches =
          normalizeRoleKey(role.name) === targetNameKey ||
          (wiki ? normalizeRoleKey(wiki.name) === targetNameKey : false)
        const idMatches =
          Boolean(targetIdKey) &&
          (normalizeRoleKey(role.id) === targetIdKey ||
            (wiki ? normalizeRoleKey(wiki.id) === targetIdKey : false))
        if (nameMatches || idMatches) {
          return {
            status: 'met',
            reason: isEn
              ? `Target is ${targetDispName}; follow-up checked`
              : `所选玩家是「${targetDispName}」，已自动勾选后续效果`,
          }
        }
      }
      if (hasUnassigned) {
        return {
          status: 'unknown',
          reason: isEn
            ? 'Selected player has no assigned role yet'
            : '所选玩家尚未分配角色，请按实际情况勾选',
        }
      }
      return {
        status: 'unmet',
        reason: isEn
          ? `Target is not ${targetDispName} (not triggered by default)`
          : `所选玩家不是「${targetDispName}」，默认不触发（可手动勾选）`,
      }
    }

    case 'targets-same-alignment': {
      if (selected.length < 2) {
        return {
          status: 'unknown',
          reason: isEn
            ? 'Pick at least 2 players to compare alignment'
            : '选择至少 2 名玩家后将自动判定阵营是否相同',
        }
      }
      const alignments = selected.map((p) =>
        resolvePlayerAlignment(p, ctx.roles),
      )
      if (alignments.some((a) => !a)) {
        return {
          status: 'unknown',
          reason: isEn
            ? 'Some selected alignments are unknown'
            : '部分所选玩家阵营未知，请按实际情况勾选',
        }
      }
      const allSame = alignments.every((a) => a === alignments[0])
      return allSame
        ? {
            status: 'met',
            reason: isEn
              ? 'Selected players share the same alignment; follow-up checked'
              : '所选玩家阵营相同，已自动勾选后续效果',
          }
        : {
            status: 'unmet',
            reason: isEn
              ? 'Selected players differ in alignment (check manually if impaired)'
              : '所选玩家阵营不同，默认不触发（受干扰可手动勾选）',
          }
    }

    case 'targets-distinct-factions': {
      if (selected.length === 0) {
        return {
          status: 'unknown',
          reason: isEn
            ? 'Pick players to verify distinct character types'
            : '选择玩家后将自动判定角色类型是否均不相同',
        }
      }
      const factions = selected.map((p) => resolvePlayerFaction(p, ctx.roles))
      if (factions.some((f) => !f)) {
        return {
          status: 'unknown',
          reason: isEn
            ? 'Some selected players have no assigned role'
            : '部分所选玩家尚未分配角色，请按实际情况勾选',
        }
      }
      const allDistinct = new Set(factions).size === factions.length
      return allDistinct
        ? {
            status: 'met',
            reason: isEn
              ? 'All selected players have distinct types; follow-up checked'
              : '所选玩家角色类型均不相同，已自动勾选后续效果',
          }
        : {
            status: 'unmet',
            reason: isEn
              ? 'Duplicate character types selected (not triggered by default)'
              : '所选玩家存在相同角色类型，默认不触发（可手动勾选）',
          }
    }

    case 'role-in-play': {
      if (!ctx.selectedRole) {
        return {
          status: 'unknown',
          reason: isEn
            ? 'Pick a role to check whether it is in play'
            : '点选角色后将自动判定该角色是否在场',
        }
      }
      const holders = findRoleHolders(
        ctx.selectedRole,
        ctx.allPlayers,
        ctx.roles,
      )
      if (holders.length > 0) {
        const names = holders.map((h) => h.name).join(sep)
        return {
          status: 'met',
          reason: isEn
            ? `Role is currently in play (${names})`
            : `该角色当前在场（${names}）`,
          matchedPlayerIds: holders.map((h) => h.id),
        }
      }
      return {
        status: 'unmet',
        reason: isEn
          ? 'Role is not in play; in-play effect will not trigger'
          : '该角色当前不在场，不会触发在场效果',
        matchedPlayerIds: [],
      }
    }

    case 'role-not-in-play': {
      if (!ctx.selectedRole) {
        return {
          status: 'unknown',
          reason: isEn
            ? 'Pick a role to check if it is not in play'
            : '点选角色后将自动判定该角色是否不在场',
        }
      }
      const holders = findRoleHolders(
        ctx.selectedRole,
        ctx.allPlayers,
        ctx.roles,
      )
      if (holders.length === 0) {
        return {
          status: 'met',
          reason: isEn
            ? 'Role is not in play; role change checked'
            : '该角色当前不在场，将自动追加角色变化',
          matchedPlayerIds: [],
        }
      }
      const names = holders.map((h) => h.name).join(sep)
      return {
        status: 'unmet',
        reason: isEn
          ? `Role already in play (${names}); no role change by default`
          : `该角色已在场（${names}），默认不触发角色变化`,
        matchedPlayerIds: holders.map((h) => h.id),
      }
    }

    case 'guess-wrong': {
      const target = selected[0]
      if (!target || !ctx.selectedRole) {
        return {
          status: 'unknown',
          reason: isEn
            ? 'Pick a guessed role to verify against the target'
            : '点选猜测角色后将自动核对目标当前角色',
        }
      }
      const actualRole = resolvePlayerRole(target, ctx.roles)
      if (!actualRole) {
        return {
          status: 'unknown',
          reason: isEn
            ? 'Target player has no assigned role yet'
            : '目标玩家尚未分配角色，无法自动判定猜测对错',
        }
      }
      const actualName = localizeRoleName(actualRole, locale)
      const isRight =
        actualRole.id === ctx.selectedRole.id ||
        normalizeRoleKey(actualRole.name) ===
          normalizeRoleKey(ctx.selectedRole.name)
      return isRight
        ? {
            status: 'unmet',
            reason: isEn
              ? `Correct guess (target is ${actualName}); no death triggered`
              : `猜测正确（目标确为${actualName}），不会触发死亡`,
          }
        : {
            status: 'met',
            reason: isEn
              ? `Wrong guess (target is ${actualName}); death checked`
              : `猜测错误（目标实际为${actualName}），将自动追加死亡`,
          }
    }

    case 'manual':
      return {
        status: 'unknown',
        reason: isEn
          ? `Applies only when "${condition.label}"; check if applicable`
          : `仅当「${condition.label}」时触发，请按实际情况勾选`,
      }
  }
}

export const ABILITY_USE_PREDICATE_RE =
  /^(?:(?:一起)?(?:选择了|得知了|使用了|发动了|获得了|拜访了说书人|公开猜测|猜了|交换了)|(?:chose\b|learned\b|used\b|gained\b|visited\s+the\s+storyteller\b|guessed\b|swapped\b))/i

export const NEGATED_ABILITY_USE_RE =
  /(?:^(?:(?:今晚|当晚|今夜|当夜|本夜|本日|今天)?(?:未发动|未使用|未选择|未出手|没有使用|没有发动|没有选择|不出手|放弃|跳过)|(?:决定不|选择不))|\b(?:did\s+not|didn't|chose\s+not|decided\s+not|skipped|declined|passed|no\s+action)\b)/i

/**
 * Scan events up through `upToPhaseId` (excluding `excludeEventId`, 【声称】 claims,
 * and negated non-use sentences) to check whether `playerId` has already logged using
 * an active/once-per-game ability.
 */
export function hasPlayerUsedOnceAbility(
  match: Match,
  upToPhaseId: string,
  playerId: string,
  excludeEventId?: string,
  playersForLookup?: readonly EffectivePlayer[],
): boolean {
  const stopIdx = match.phases.findIndex((p) => p.id === upToPhaseId)
  const allowedPhaseIds = new Set(
    (stopIdx >= 0 ? match.phases.slice(0, stopIdx + 1) : match.phases).map(
      (p) => p.id,
    ),
  )
  const lookupPlayers = playersForLookup ?? match.players

  for (const ev of match.events) {
    if (excludeEventId && ev.id === excludeEventId) continue
    if (!allowedPhaseIds.has(ev.phaseId)) continue
    const plain = ev.text ? stripTextColorMarkup(ev.text) : ''
    if (
      !plain ||
      plain.includes(CLAIM_PREFIX_TAG) ||
      plain.includes(CLAIM_PREFIX_TAG_EN)
    ) {
      continue
    }
    const trimmedPlain = plain.trim()
    if (trimmedPlain.startsWith('昨晚') || trimmedPlain.startsWith('Last night')) {
      continue
    }

    const segments = parseLogText(plain, {
      roles: match.script.roles,
      players: lookupPlayers,
    })
    const clauses = resolveSubjectClauses(
      segments,
      match.script.roles,
      lookupPlayers,
    )
    for (const clause of clauses) {
      if (clause.isClaimedAction) continue
      if (!clause.playerIds.includes(playerId)) continue
      const pred = clause.predicateText.replace(/^\s+/, '')
      if (NEGATED_ABILITY_USE_RE.test(pred)) continue
      if (ABILITY_USE_PREDICATE_RE.test(pred)) {
        return true
      }
    }
  }
  return false
}

function buildAbilityImpairment(
  ctx: AbilitySuggestionContext,
  locale: AppLocale = 'zh-CN',
): AbilityImpairmentInfo | undefined {
  const isEn = locale === 'en'
  const reasons: string[] = []
  const condSet = new Set(ctx.actorConditions ?? [])
  if (condSet.has('poisoned')) {
    reasons.push(isEn ? 'Currently poisoned' : '当前处于中毒状态')
  }
  if (condSet.has('drunk')) {
    reasons.push(isEn ? 'Currently drunk' : '当前处于醉酒状态')
  }
  if (ctx.actorOverrideRoleName) {
    reasons.push(
      isEn
        ? `True role is "${ctx.actorOverrideRoleName}" (cognitive override)`
        : `实际为「${ctx.actorOverrideRoleName}」（认知覆盖）`,
    )
  }
  if (reasons.length === 0) return undefined
  return {
    isImpaired: true,
    reasons,
    summary: isEn
      ? `${reasons.join('; ')}: ability has no true effect; Storyteller may give arbitrary info and real side-effects are unchecked by default.`
      : `${reasons.join('、')}：能力实际未正常生效，说书人可给出假信息；已默认取消真实副作用自动勾选。`,
  }
}

function classifySuggestionRelevance(
  suggestion: AbilitySuggestion,
  mechanics: Pick<WikiRoleMechanics, 'timing' | 'oncePerGame' | 'worksWhileDead'>,
  ctx: AbilitySuggestionContext,
  locale: AppLocale = 'zh-CN',
): AbilitySuggestion {
  const isEn = locale === 'en'
  const hasContext =
    ctx.phaseKind !== undefined ||
    ctx.actorDead !== undefined ||
    ctx.alreadyUsedOnceAbility !== undefined
  if (!hasContext) {
    return { ...suggestion, relevance: 'primary' }
  }

  if (
    suggestion.action.kind === 'custom-quick-action' &&
    suggestion.action.oncePerGame &&
    ctx.usedCustomQuickActionIds?.has(suggestion.action.actionId)
  ) {
    return {
      ...suggestion,
      relevance: 'secondary',
      relevanceReason: isEn ? 'Once-per-game used' : '限次已用',
    }
  }

  if (
    mechanics.oncePerGame &&
    ctx.alreadyUsedOnceAbility &&
    !suggestion.exemptFromOnceDemotion
  ) {
    return {
      ...suggestion,
      relevance: 'secondary',
      relevanceReason: isEn ? 'Once-per-game used' : '限次已用',
    }
  }

  const timing = suggestion.timingOverride ?? mechanics.timing
  const worksWhileDead =
    suggestion.worksWhileDeadOverride ?? mechanics.worksWhileDead
  const hasOnDeath = timing.includes('on-death') || timing.includes('on-execution')
  const hasDay = timing.includes('day')
  const hasFirstNight = timing.includes('first-night')
  const hasOtherNights = timing.includes('other-nights')
  const hasEveryNight = timing.includes('every-night')
  const hasSetup = timing.includes('setup')
  const isPurePassive = timing.length === 1 && timing[0] === 'passive'
  const isOnlyOnDeath =
    hasOnDeath && !hasFirstNight && !hasOtherNights && !hasEveryNight && !hasDay

  if (ctx.actorDead === true) {
    if (hasOnDeath) {
      return {
        ...suggestion,
        relevance: 'primary',
        badge: isEn ? 'On Death' : '死后触发',
      }
    }
    if (!worksWhileDead) {
      return {
        ...suggestion,
        relevance: 'secondary',
        relevanceReason: isEn ? 'Player is dead' : '玩家已死亡',
      }
    }
  }

  if (ctx.actorDead === false && isOnlyOnDeath) {
    return {
      ...suggestion,
      relevance: 'secondary',
      relevanceReason: isEn ? 'Triggers on death' : '死亡后触发',
    }
  }

  if (!ctx.phaseKind) {
    return { ...suggestion, relevance: 'primary' }
  }

  if (ctx.phaseKind === 'setup') {
    return hasSetup
      ? { ...suggestion, relevance: 'primary' }
      : {
          ...suggestion,
          relevance: 'secondary',
          relevanceReason: isEn ? 'Setup phase' : '开局阶段',
        }
  }

  if (ctx.phaseKind === 'end') {
    if (suggestion.allowInEndPhase) {
      return { ...suggestion, relevance: 'primary' }
    }
    return {
      ...suggestion,
      relevance: 'secondary',
      relevanceReason: isEn ? 'Game ended' : '对局已结束',
    }
  }

  if (isPurePassive) {
    return { ...suggestion, relevance: 'primary' }
  }

  if (suggestion.id === 'instant-visit-storyteller') {
    return ctx.phaseKind === 'day'
      ? { ...suggestion, relevance: 'primary' }
      : {
          ...suggestion,
          relevance: 'secondary',
          relevanceReason: isEn ? 'Day action' : '白天动作',
        }
  }

  const isSetupOnly =
    hasSetup &&
    !hasFirstNight &&
    !hasOtherNights &&
    !hasEveryNight &&
    !hasDay &&
    !hasOnDeath

  if (ctx.phaseKind === 'day') {
    if (hasDay || timing.includes('passive')) {
      return { ...suggestion, relevance: 'primary' }
    }
    if (isSetupOnly) {
      return {
        ...suggestion,
        relevance: 'secondary',
        relevanceReason: isEn ? 'Setup phase' : '开局阶段',
      }
    }
    return {
      ...suggestion,
      relevance: 'secondary',
      relevanceReason: isEn ? 'Night action' : '夜晚动作',
    }
  }

  // Night phase
  if (isSetupOnly) {
    return {
      ...suggestion,
      relevance: 'secondary',
      relevanceReason: isEn ? 'Setup phase' : '开局阶段',
    }
  }
  const isFirstNight = (ctx.phaseIndex ?? 1) <= 1
  if (isFirstNight) {
    if (hasFirstNight || hasEveryNight || timing.includes('passive')) {
      return { ...suggestion, relevance: 'primary' }
    }
    if (hasOtherNights) {
      return {
        ...suggestion,
        relevance: 'secondary',
        relevanceReason: isEn ? 'Other nights only' : '次夜起生效',
      }
    }
    if (hasDay) {
      return {
        ...suggestion,
        relevance: 'secondary',
        relevanceReason: isEn ? 'Day action' : '白天动作',
      }
    }
  } else {
    if (hasOtherNights || hasEveryNight || timing.includes('passive')) {
      return { ...suggestion, relevance: 'primary' }
    }
    if (hasFirstNight) {
      return {
        ...suggestion,
        relevance: 'secondary',
        relevanceReason: isEn ? 'First night only' : '首夜专属',
      }
    }
    if (hasDay) {
      return {
        ...suggestion,
        relevance: 'secondary',
        relevanceReason: isEn ? 'Day action' : '白天动作',
      }
    }
  }

  return { ...suggestion, relevance: 'primary' }
}

/**
 * Find the most recently executed player up through `phaseId` (prioritizing the
 * current phase and the immediately preceding day phase when in a night phase).
 */
export function findRecentExecutedPlayerId(
  match: Match,
  phaseId: string,
  playersForLookup?: readonly EffectivePlayer[],
): string | undefined {
  const curIdx = match.phases.findIndex((p) => p.id === phaseId)
  if (curIdx < 0) return undefined

  const curPhase = match.phases[curIdx]
  const candidatePhaseIds: string[] = [curPhase.id]
  if (curPhase.kind === 'night') {
    for (let i = curIdx - 1; i >= 0; i--) {
      if (match.phases[i]?.kind === 'day') {
        candidatePhaseIds.push(match.phases[i]!.id)
        break
      }
    }
  }

  const players = playersForLookup ?? match.players
  for (const pid of candidatePhaseIds) {
    const events = match.events.filter((e) => e.phaseId === pid)
    for (let i = events.length - 1; i >= 0; i--) {
      const ev = events[i]!
      if (!ev.text) continue
      const segments = parseLogText(stripTextColorMarkup(ev.text), {
        roles: match.script.roles,
        players,
      })
      for (let s = 0; s < segments.length; s++) {
        const seg = segments[s]
        const next = segments[s + 1]
        if (seg?.kind !== 'player' || next?.kind !== 'text') continue
        const trimmed = next.value.replace(/^\s+/, '')
        if (
          trimmed.startsWith('死于处决') ||
          (trimmed.startsWith('被处决') &&
            !/^被处决\s*[，,]?\s*但/.test(trimmed))
        ) {
          return seg.player.id
        }
      }
    }
  }
  return undefined
}

function parseChineseCount(text: string): number | undefined {
  if (/(?:三名|3名|三位|3位|三人|3人)/.test(text)) return 3
  if (/(?:两名|2名|两位|2位|两人|2人)/.test(text)) return 2
  if (/(?:一名|1名|一位|1位|一人|1人)/.test(text)) return 1
  return undefined
}

export interface RoleQuickNotes {
  numberSuffix?: string
  yesNoNote?: string
  learnPlayersNote?: string
  learnRolesNote?: string
  chooseNote?: string
}

export function inferNumberSuffix(
  ability: string,
  locale?: AppLocale,
): string | undefined {
  const isEn = (locale ?? getCurrentLocale()) === 'en'
  if (
    /多少对|几对|(?:邻座|相邻)[^。；;]{0,8}邪恶[^。；;]{0,8}对/u.test(ability) ||
    /pairs?\s+of\s+evil\s+players\b/i.test(ability)
  ) {
    return isEn ? 'pairs of evil neighbors' : '对相邻邪恶玩家'
  }
  if (
    /死亡[^。；;]{0,8}邪恶|邪恶[^。；;]{0,8}死亡/u.test(ability) ||
    /dead\s+players\s+are\s+evil|evil\s+players\s+are\s+dead/i.test(ability)
  ) {
    return isEn ? 'dead evil players' : '名死亡邪恶玩家'
  }
  if (
    /恶魔[^。；;]{0,8}爪牙[^。；;]{0,8}距离|最近的距离/u.test(ability) ||
    /steps?\b[^.]*\bdemon\b[^.]*\bminion\b/i.test(ability)
  ) {
    return isEn ? 'steps (Demon to Minion)' : '步（恶魔与爪牙距离）'
  }
  if (
    /异常|错误运作|未正常生效/u.test(ability) ||
    /malfunction/i.test(ability)
  ) {
    return isEn ? 'malfunctioning players' : '名玩家能力运作异常'
  }
  if (
    /因(?:其)?自身能力[^。；;]{0,8}唤醒|被唤醒/u.test(ability) ||
    /woke\s+tonight\s+due\s+to\s+their\s+ability/i.test(ability)
  ) {
    return isEn ? 'players woken by their ability' : '名玩家因自身能力被唤醒'
  }
  if (
    /猜测正确[^。；;]{0,8}(?:角色)?数量/u.test(ability) ||
    /guesses?\s+were\s+right|correct\s+guess/i.test(ability)
  ) {
    return isEn ? 'correct guesses' : '个猜测正确的角色'
  }
  if (/邪恶/u.test(ability) || /\bevil\b/i.test(ability)) {
    return isEn ? 'evil players' : '名邪恶玩家'
  }
  return undefined
}

/**
 * Derive curated role-specific default note/suffix suggestions from ability text
 * across `learn-number`, `learn-yes-no`, `learn-players`, `learn-roles`, and `choose-players`.
 */
export function inferRoleQuickNotes(
  ability: string,
  locale?: AppLocale,
): RoleQuickNotes {
  if (!ability) return {}
  const lng = locale ?? getCurrentLocale()
  const isEn = lng === 'en'
  const notes: RoleQuickNotes = {}

  const numberSuffix = inferNumberSuffix(ability, lng)
  if (numberSuffix) notes.numberSuffix = numberSuffix

  if (/恶魔投过票/.test(ability) || /\bdemon\s+voted\b/i.test(ability)) {
    notes.yesNoNote = isEn ? 'a Demon voted today' : '今天有恶魔投票'
  } else if (/是否有恶魔/.test(ability) || /\beither\s+is\s+(?:the|a)\s+demon\b/i.test(ability)) {
    notes.yesNoNote = isEn ? 'a Demon among them' : '其中有恶魔'
  } else if (/爪牙发起过提名/.test(ability) || /\bminion\s+nominated\b/i.test(ability)) {
    notes.yesNoNote = isEn ? 'a Minion nominated today' : '今天有爪牙提名'
  } else if (/同一阵营/.test(ability) || /\bsame\s+alignment\b/i.test(ability)) {
    notes.yesNoNote = isEn ? 'same alignment' : '阵营相同'
  } else if (/非镇民[^。；;]*死亡/.test(ability)) {
    notes.yesNoNote = isEn ? 'non-Townsfolk died today' : '今天有非镇民死亡'
  } else if (/邪恶玩家的能力选择或影响/.test(ability)) {
    notes.yesNoNote = isEn ? 'affected by evil ability' : '受邪恶能力影响'
  } else if (/声明是否正确/.test(ability) || /\bstatement\s+is\s+true\b/i.test(ability)) {
    notes.yesNoNote = isEn ? 'public statement true' : '公开声明正确'
  }

  if (/非恶魔玩家/.test(ability)) {
    notes.learnPlayersNote = isEn ? 'not the Demon' : '非恶魔玩家'
  } else if (/有且只有一名玩家是邪恶/.test(ability)) {
    notes.learnPlayersNote = isEn ? '1 of them is Evil' : '其中有1名邪恶'
  } else if (/两名善良玩家[^；;]{0,20}醉酒/.test(ability)) {
    notes.learnPlayersNote = isEn ? '1 of them is the Drunk' : '其中有1人醉酒'
  } else if (/最应该与其交流/.test(ability)) {
    notes.learnPlayersNote = isEn ? 'recommended to talk to' : '推荐交流玩家'
  } else if (/角色类型不同/.test(ability)) {
    notes.learnPlayersNote = isEn ? 'different character types' : '角色类型不同'
  } else if (/与你阵营相同/.test(ability)) {
    notes.learnPlayersNote = isEn ? 'same alignment' : '同阵营玩家'
  } else if (/其中一名是[^。；;]{0,12}恶魔/.test(ability)) {
    notes.learnPlayersNote = isEn ? '1 of them is the Demon' : '其中之一是恶魔'
  } else if (/得知(?:哪名玩家|谁)是恶魔/.test(ability)) {
    notes.learnPlayersNote = isEn ? 'is the Demon' : '是恶魔'
  } else if (/得知[^。；;]{0,6}(?:一名|两名|2名)?善良玩家/.test(ability)) {
    notes.learnPlayersNote = isEn ? 'Good players' : '善良玩家'
  } else if (/得知[^。；;]{0,6}(?:另一?名)?邪恶玩家/.test(ability)) {
    notes.learnPlayersNote = isEn ? 'Evil players' : '邪恶玩家'
  }

  if (/伪装/.test(ability) || /\bbluffs?\b/i.test(ability)) {
    notes.learnRolesNote = isEn ? 'Demon bluffs' : '为恶魔伪装'
  } else if (/存活的角色/.test(ability)) {
    notes.learnRolesNote = isEn ? 'in play & alive' : '在场存活'
  } else if (/有且只有两个角色在场/.test(ability)) {
    notes.learnRolesNote = isEn ? '2 of them in play' : '其中有2个在场'
  } else if (/一个善良角色和一个邪恶角色/.test(ability)) {
    notes.learnRolesNote = isEn ? 'one is this player' : '之一是该玩家角色'
  } else if (/在场|外来者/.test(ability) || /\bin\s+play\b/i.test(ability)) {
    notes.learnRolesNote = isEn ? 'in play' : '在场'
  }

  if (/免于被处决|被处决[^。；;]*不会死亡/.test(ability)) {
    notes.chooseNote = isEn ? 'safe from execution' : '保护其免于被处决'
  } else if (/负面能力[^。；;]*无效|不会死亡/.test(ability) || /\bsafe\s+from\s+(?:the\s+)?demon\b/i.test(ability)) {
    notes.chooseNote = isEn ? 'protected' : '施加保护'
  } else if (/才能投票|主人/.test(ability) || /\bmaster\b/i.test(ability)) {
    notes.chooseNote = isEn ? 'as Master' : '作为主人'
  } else if (/发起提名[^。；;]*死亡/.test(ability)) {
    notes.chooseNote = isEn ? 'cursed' : '施加诅咒'
  } else if (/代替他死亡/.test(ability)) {
    notes.chooseNote = isEn ? 'guarded' : '守护'
  } else if (/算作三票/.test(ability)) {
    notes.chooseNote = isEn ? 'vote counts as 3' : '投票算作三票'
  } else if (/算作负数/.test(ability)) {
    notes.chooseNote = isEn ? 'vote counts negatively' : '投票算作负数'
  } else if (/能力相关的词语/.test(ability)) {
    notes.chooseNote = isEn ? 'checked word' : '查验相关词语'
  } else if (/得知你是|知道[^。；;]*在场/.test(ability)) {
    notes.chooseNote = isEn ? 'shown identity' : '使其得知身份'
  } else if (/疯狂[^。；;]*证明第二名玩家/.test(ability)) {
    notes.chooseNote = isEn ? 'mad that target is Evil' : '疯狂指认对方邪恶'
  } else if (/重新获得能力/.test(ability)) {
    notes.chooseNote = isEn ? 'ability restored until dusk' : '恢复能力至黄昏'
  } else if (/交换座位/.test(ability)) {
    notes.chooseNote = isEn ? 'swapped seats' : '交换座位'
  }

  return notes
}

/**
 * Strip concessive clauses like 「即使因为任何原因让他不会死亡」 so that
 * kill-through-protection abilities (e.g. Assassin / 刺客) are never misread
 * as protection abilities.
 */
function stripConcessiveClause(text: string): string {
  return text.replace(/[，,]?\s*(?:即使|即便|哪怕|无论)[^。；;]*/g, '')
}

function isTargetKillOutcome(rawOutcome: string): boolean {
  const core = stripConcessiveClause(rawOutcome)
    // Remove death-status condition checks (e.g. Lleech: "只有当他处于死亡状态时你才会立即死亡")
    .replace(/处于死亡状态|死亡状态/g, '')
    // Remove self-death consequences ("你才会立即死亡" / "你死亡" / "你会死亡")
    .replace(/你[^，,。]{0,6}(?:立即)?死亡/g, '')
    // Remove "恶魔不会造成死亡" / "不会死亡"
    .replace(/不会(?:造成)?死亡/g, '')

  // Check affirmative target-death clause (excluding negated forms like 不会死亡 / 免于死亡 / 不死亡)
  return /(?:他|她|其|该玩家|他们|目标)(?:当晚|立即|会|将会|就会)?死亡|^[：:]\s*(?:立即)?死亡/.test(
    core,
  )
}

function isSelfDeathOutcome(rawOutcome: string): boolean {
  const core = stripConcessiveClause(rawOutcome).replace(
    /处于死亡状态|死亡状态/g,
    '',
  )
  return /你(?:立即|会|就会|将会|会在当晚)?死亡/.test(core)
}

function isTargetProtectOutcome(
  rawOutcome: string,
  wikiCats: ReadonlySet<string> | null,
): boolean {
  const core = stripConcessiveClause(rawOutcome)
  // If wiki index exists and tags the role strictly as extra death / demon
  // without 保护 or 免死, never suggest protection.
  if (wikiCats && !wikiCats.has('保护') && !wikiCats.has('免死')) {
    return false
  }
  return /负面能力[^，,。]{0,6}无效|保护|(?:他|她|他们|当晚)[^，,。]{0,10}(?:不会死亡|免于死亡|不会死|不能被处决)/.test(
    core,
  )
}

type ConditionalSplit = {
  condClause: string
  outcomeClause: string
}

/**
 * Split a post-choice clause containing `如果…，…` or `若…，…` into its
 * predicate (`condClause`) and consequence (`outcomeClause`).
 */
function splitConditionalClause(text: string): ConditionalSplit | null {
  const cleaned = stripConcessiveClause(text).trim()
  const match = cleaned.match(/(?:如果|若)([^，,。；;：:]+)[，,：:]\s*(.+)/)
  if (!match) return null
  const condClause = match[1]!.trim()
  const outcomeClause = match[2]!.trim()
  if (!condClause || !outcomeClause) return null
  return { condClause, outcomeClause }
}

/**
 * True when the condition refers to a future event rather than a property
 * immediately known upon selecting the target (e.g. Witch "如果他明天白天发起提名",
 * Devil's Advocate "如果明天白天他被处决", Moonchild daytime choice killing "在当晚").
 */
function isDeferredConditionalTrigger(
  condClause: string,
  outcomeClause: string,
  sentence: string,
): boolean {
  if (
    /(?:明天|次日|今晚(?:死亡|被)|下个黄昏|下个黎明|死于处决|被处决|发起提名|提名他|死亡时|在你死后|被[^，,]{0,6}杀死|先死于|下次)/.test(
      condClause,
    ) ||
    /代替他死亡/.test(outcomeClause)
  ) {
    return true
  }
  // Daytime public choice whose lethal consequence is deferred until night (e.g. Moonchild / Geling)
  if (/公开选择|在白天时/.test(sentence) && /在当晚[^，,。]{0,6}死亡/.test(outcomeClause)) {
    return true
  }
  return false
}

function parseAbilityCondition(
  condClause: string,
  locale: AppLocale = 'zh-CN',
): AbilityCondition {
  const isEn = locale === 'en'
  if (/(?:选中了|他是|她是|是|为)(?:一名|一位)?恶魔/.test(condClause)) {
    return {
      kind: 'target-faction',
      faction: 'demon',
      label: isEn ? 'target is the Demon' : '所选玩家是恶魔',
    }
  }
  if (/(?:选中了|他是|她是|是|为)(?:一名|一位)?爪牙/.test(condClause)) {
    return {
      kind: 'target-faction',
      faction: 'minion',
      label: isEn ? 'target is a Minion' : '所选玩家是爪牙',
    }
  }
  if (/(?:选中了|他是|她是|是|为)(?:一名|一位)?镇民/.test(condClause)) {
    return {
      kind: 'target-faction',
      faction: 'townsfolk',
      label: isEn ? 'target is Townsfolk' : '所选玩家是镇民',
    }
  }
  if (/(?:选中了|他是|她是|是|为)(?:一名|一位)?外来者/.test(condClause)) {
    return {
      kind: 'target-faction',
      faction: 'outsider',
      label: isEn ? 'target is an Outsider' : '所选玩家是外来者',
    }
  }
  if (/阵营相同/.test(condClause)) {
    return {
      kind: 'targets-same-alignment',
      label: isEn ? 'same alignment' : '所选玩家阵营相同',
    }
  }
  if (/角色类型均不相同|角色类型各不相同|类型均不同/.test(condClause)) {
    return {
      kind: 'targets-distinct-factions',
      label: isEn ? 'distinct character types' : '所选玩家角色类型均不同',
    }
  }
  if (/(?:他是|她是|是|为)善良|善良的|善良玩家|善良角色/.test(condClause)) {
    return {
      kind: 'target-alignment',
      alignment: 'good',
      label: isEn ? 'target is Good' : '所选玩家是善良阵营',
    }
  }
  if (/(?:他是|她是|是|为)邪恶|邪恶的|邪恶玩家|邪恶角色/.test(condClause)) {
    return {
      kind: 'target-alignment',
      alignment: 'evil',
      label: isEn ? 'target is Evil' : '所选玩家是邪恶阵营',
    }
  }
  const specificRole = condClause.match(
    /(?:选中了|他是|她是)([\u4e00-\u9fa5]{2,6})/,
  )
  if (specificRole) {
    const roleName = specificRole[1]!
    const wikiRole = lookupWikiRole({ id: '', name: roleName }, 'zh-CN')
    if (wikiRole) {
      const dispName = localizeRoleName(
        { id: wikiRole.id, name: wikiRole.name, source: 'official' },
        locale,
      )
      return {
        kind: 'target-specific-role',
        roleName: wikiRole.name,
        roleId: wikiRole.id,
        label: isEn ? `target is ${dispName}` : `所选玩家是${dispName}`,
      }
    }
  }
  if (/不在场/.test(condClause)) {
    return {
      kind: 'role-not-in-play',
      label: isEn ? 'not in play' : '所选角色不在场',
    }
  }
  if (/在场/.test(condClause)) {
    return {
      kind: 'role-in-play',
      label: isEn ? 'in play' : '所选角色在场',
    }
  }
  if (/猜错/.test(condClause)) {
    return {
      kind: 'guess-wrong',
      label: isEn ? 'guess is wrong' : '猜测错误',
    }
  }
  const cleanLabel = condClause.replace(/^[，,\s]+|[，,\s]+$/g, '')
  if (isEn) {
    if (/醉酒或中毒|中毒或醉酒/.test(condClause)) {
      return { kind: 'manual', label: 'target is drunk or poisoned tonight' }
    }
    if (/同意/.test(condClause)) {
      return { kind: 'manual', label: 'target agrees' }
    }
  }
  return { kind: 'manual', label: cleanLabel }
}

/**
 * Infer 0–3 high-signal quick record suggestions using a hybrid strategy:
 *  1. Official Clocktower Wiki index (`wikiRoleIndex.json`, 205 official + 华灯 + 山雨 roles
 *     with 31 structured ability category tags & info sub-types)
 *  2. Condition-aware sentence parsing (`如果…` / `若…`) distinguishing immediate
 *     live-evaluable predicates from deferred triggers and preventing condition-clause
 *     keywords from leaking into outcomes.
 */
function lookupCustomQuickActionsForRole(
  role: Pick<RoleDef, 'id' | 'name'>,
  map: ScriptCustomRoleActionsMap | undefined,
): CustomRoleQuickAction[] {
  if (!map) return []
  const byExact = map[role.id]
  if (byExact && byExact.length > 0) return byExact
  const normId = role.id.trim().toLowerCase()
  const byLower = map[normId]
  return byLower && byLower.length > 0 ? byLower : []
}

function classifyCustomQuickActionSuggestion(
  item: CustomRoleQuickAction,
  ctx: AbilitySuggestionContext,
  locale: AppLocale,
  isScriptGlobal = false,
): AbilitySuggestion {
  const isEn = locale === 'en'
  const steps = normalizeQuickActionSteps(item)
  const isStatic = isCustomQuickActionStatic(item, locale)
  const hasBranch = steps.some((s) => s.kind === 'branch')
  const used = Boolean(
    item.oncePerGame && ctx.usedCustomQuickActionIds?.has(item.id),
  )

  let relevance: 'primary' | 'secondary' = 'primary'
  let relevanceReason: string | undefined

  if (used) {
    relevance = 'secondary'
    relevanceReason = isEn ? 'Once-per-game used' : '限次已用'
  } else if (ctx.phaseKind && item.timing && item.timing !== 'any') {
    const isNight = ctx.phaseKind === 'night'
    const isFirstNight = isNight && ctx.phaseIndex === 1
    const isOtherNight = isNight && (ctx.phaseIndex ?? 2) > 1
    const isDay = ctx.phaseKind === 'day'
    if (item.timing === 'first-night' && !isFirstNight) {
      relevance = 'secondary'
      relevanceReason = isEn ? 'First night' : '首夜专属'
    } else if (item.timing === 'other-nights' && !isOtherNight) {
      relevance = 'secondary'
      relevanceReason = isEn ? 'Other nights' : '次夜起触发'
    } else if (item.timing === 'day' && !isDay) {
      relevance = 'secondary'
      relevanceReason = isEn ? 'Daytime' : '白天触发'
    }
  }

  const badgeParts: string[] = [isEn ? 'Custom' : '自定义']
  if (isStatic) {
    badgeParts.push(isEn ? '1-Click' : '直写')
  } else if (steps.length > 1) {
    badgeParts.push(isEn ? `${steps.length} Steps` : `${steps.length}步`)
  } else if (hasBranch) {
    badgeParts.push(isEn ? 'Branch' : '分支')
  }

  return {
    id: `custom-qa:${item.id}`,
    label: item.label,
    hint: item.template,
    icon: 'custom',
    badge: badgeParts.join(' · '),
    isCustom: true,
    relevance,
    ...(relevanceReason ? { relevanceReason } : {}),
    action: {
      kind: 'custom-quick-action',
      actionId: item.id,
      label: item.label,
      template: item.template,
      isStatic,
      ...(item.oncePerGame ? { oncePerGame: true } : {}),
      ...(item.statusEffect
        ? { statusEffect: { ...item.statusEffect } }
        : {}),
      ...(isScriptGlobal ? { isScriptGlobal: true } : {}),
      ...(item.steps && item.steps.length > 0
        ? { steps: item.steps }
        : {}),
    },
  }
}

/**
 * Partition script-global (`__script__`) custom quick actions into primary and secondary
 * recommendation lists using the same phase/once-per-game relevance rules.
 */
export function buildScriptGlobalQuickActionSuggestions(
  actions: readonly CustomRoleQuickAction[],
  ctx: AbilitySuggestionContext = {},
  locale: AppLocale = ctx.locale ?? getCurrentLocale(),
): {
  primarySuggestions: AbilitySuggestion[]
  secondarySuggestions: AbilitySuggestion[]
} {
  if (!actions || actions.length === 0) {
    return { primarySuggestions: [], secondarySuggestions: [] }
  }
  const items = actions.map((item) =>
    classifyCustomQuickActionSuggestion(item, ctx, locale, true),
  )
  return {
    primarySuggestions: items.filter((s) => s.relevance !== 'secondary'),
    secondarySuggestions: items.filter((s) => s.relevance === 'secondary'),
  }
}

/**
 * Partition group / Storyteller custom quick actions into primary and secondary lists,
 * keeping specific group actions ahead of shared `any-player-group` actions.
 */
export function buildGroupQuickActionSuggestions(
  actionsWithScope: readonly ScopedGroupQuickAction[],
  ctx: AbilitySuggestionContext = {},
  locale: AppLocale = ctx.locale ?? getCurrentLocale(),
): {
  primarySuggestions: AbilitySuggestion[]
  secondarySuggestions: AbilitySuggestion[]
} {
  if (!actionsWithScope || actionsWithScope.length === 0) {
    return { primarySuggestions: [], secondarySuggestions: [] }
  }
  const sharedLabel = locale === 'en' ? 'All groups' : '全群体通用'
  const items = actionsWithScope.map((entry) => {
    const base = classifyCustomQuickActionSuggestion(
      entry.action,
      ctx,
      locale,
      false,
    )
    if (entry.scope === 'any-player-group') {
      const badge = base.badge ? `${sharedLabel} · ${base.badge}` : sharedLabel
      return { ...base, badge }
    }
    return base
  })
  return {
    primarySuggestions: items.filter((s) => s.relevance !== 'secondary'),
    secondarySuggestions: items.filter((s) => s.relevance === 'secondary'),
  }
}

function finalizeAbilitySuggestionReport(params: {
  suggestions: AbilitySuggestion[]
  customList: readonly CustomRoleQuickAction[]
  mechanics: WikiRoleMechanics
  ctx: AbilitySuggestionContext
  locale: AppLocale
  impairment?: AbilityImpairmentInfo
  jinxes?: WikiJinxEntry[]
  wikiEntry?: WikiRoleEntry
  abilityText: string
}): AbilitySuggestionReport {
  const isEn = params.locale === 'en'
  const classified = params.suggestions.map((s) =>
    classifySuggestionRelevance(s, params.mechanics, params.ctx, params.locale),
  )

  if (params.customList.length > 0) {
    const customItems = params.customList.map((item) =>
      classifyCustomQuickActionSuggestion(item, params.ctx, params.locale),
    )
    const primarySuggestions = customItems.filter(
      (s) => s.relevance !== 'secondary',
    )
    const customSecondary = customItems.filter(
      (s) => s.relevance === 'secondary',
    )
    const demotedAuto = classified.map((s) => ({
      ...s,
      relevance: 'secondary' as const,
      relevanceReason: s.relevanceReason ?? (isEn ? 'Auto' : '自动推荐'),
    }))
    const secondarySuggestions = [...customSecondary, ...demotedAuto]
    const orderedSuggestions = [...primarySuggestions, ...secondarySuggestions]
    return {
      suggestions: orderedSuggestions,
      primarySuggestions,
      secondarySuggestions,
      ...(params.impairment ? { impairment: params.impairment } : {}),
      mechanics: params.mechanics,
      ...(params.jinxes && params.jinxes.length > 0 ? { jinxes: params.jinxes } : {}),
      wikiEntry: params.wikiEntry,
      abilityText: params.abilityText,
      source: params.wikiEntry
        ? 'wiki-index'
        : params.abilityText
          ? 'keyword-fallback'
          : 'none',
    }
  }

  const primarySuggestions = classified.filter((s) => s.relevance !== 'secondary')
  const secondarySuggestions = classified.filter(
    (s) => s.relevance === 'secondary',
  )
  const orderedSuggestions = [...primarySuggestions, ...secondarySuggestions]

  return {
    suggestions: orderedSuggestions,
    primarySuggestions,
    secondarySuggestions,
    ...(params.impairment ? { impairment: params.impairment } : {}),
    mechanics: params.mechanics,
    ...(params.jinxes && params.jinxes.length > 0 ? { jinxes: params.jinxes } : {}),
    wikiEntry: params.wikiEntry,
    abilityText: params.abilityText,
    source: params.wikiEntry
      ? 'wiki-index'
      : params.abilityText
        ? 'keyword-fallback'
        : 'none',
  }
}

export function inferAbilitySuggestionReport(
  role: Pick<RoleDef, 'id' | 'name' | 'ability' | 'raw'> | undefined,
  ctx: AbilitySuggestionContext = {},
): AbilitySuggestionReport {
  const locale = ctx.locale ?? getCurrentLocale()
  const isEn = locale === 'en'
  if (!role) {
    return {
      suggestions: [],
      primarySuggestions: [],
      secondarySuggestions: [],
      abilityText: '',
      source: 'none',
    }
  }

  const zhWikiEntry = lookupWikiRole(role, 'zh-CN')
  const wikiEntry = lookupWikiRole(role, locale)
  const scriptAbility = readRoleAbilityText(role).trim()
  // Always run Chinese rule inference against canonical Chinese wiki ability when available;
  // fallback to scriptAbility for pure custom homebrew roles.
  const ability = zhWikiEntry?.ability?.trim() || scriptAbility || ''
  const displayAbilityText = isEn
    ? (isOfficialRoleUnmodifiedName({
        id: role.id,
        name: role.name,
      })
        ? wikiEntry?.ability?.trim() || scriptAbility
        : scriptAbility || wikiEntry?.ability?.trim()) || ''
    : scriptAbility || zhWikiEntry?.ability?.trim() || ''

  const impairment = buildAbilityImpairment(ctx, locale)
  const jinxes = ctx.scriptRoles
    ? findMatchJinxes(ctx.scriptRoles, role, locale)
    : undefined

  const customList = lookupCustomQuickActionsForRole(
    role,
    ctx.customQuickActionsByRoleId,
  )

  const curated = resolveCuratedRoleSpec(role, zhWikiEntry?.id, scriptAbility)
  if (!ability && !zhWikiEntry && !curated && customList.length === 0) {
    return {
      suggestions: [],
      primarySuggestions: [],
      secondarySuggestions: [],
      ...(impairment ? { impairment } : {}),
      ...(jinxes && jinxes.length > 0 ? { jinxes } : {}),
      abilityText: '',
      source: 'none',
    }
  }

  if (!ability && !zhWikiEntry && !curated && customList.length > 0) {
    const customItems = customList.map((item) =>
      classifyCustomQuickActionSuggestion(item, ctx, locale),
    )
    const primarySuggestions = customItems.filter((s) => s.relevance !== 'secondary')
    const secondarySuggestions = customItems.filter(
      (s) => s.relevance === 'secondary',
    )
    return {
      suggestions: [...primarySuggestions, ...secondarySuggestions],
      primarySuggestions,
      secondarySuggestions,
      ...(impairment ? { impairment } : {}),
      ...(jinxes && jinxes.length > 0 ? { jinxes } : {}),
      abilityText: '',
      source: 'none',
    }
  }

  const fallbackAbilityText = curated?.fallbackAbility
    ? isEn
      ? curated.fallbackAbility.en
      : curated.fallbackAbility.zh
    : ''
  const baseMechanics: WikiRoleMechanics =
    zhWikiEntry?.mechanics ??
    inferMechanicsFromAbilityText(ability || curated?.fallbackAbility?.zh || '')
  if (curated) {
    const mergedMechanics: WikiRoleMechanics = {
      ...baseMechanics,
      ...curated.mechanics,
    }
    return finalizeAbilitySuggestionReport({
      suggestions: curated.buildSuggestions(ctx, locale),
      customList,
      mechanics: mergedMechanics,
      ctx,
      locale,
      impairment,
      jinxes,
      wikiEntry,
      abilityText: displayAbilityText || ability || fallbackAbilityText,
    })
  }
  const mechanics: WikiRoleMechanics = baseMechanics

  const wikiCats = zhWikiEntry ? new Set(zhWikiEntry.categories) : null
  const infoSubtypes = zhWikiEntry?.infoSubtypes
    ? new Set(zhWikiEntry.infoSubtypes)
    : null
  const infoNote = zhWikiEntry?.infoNote ?? ''

  const suggestions: AbilitySuggestion[] = []
  const seen = new Set<string>()
  const push = (item: AbilitySuggestion) => {
    if (seen.has(item.id) || suggestions.length >= 3) return
    seen.add(item.id)
    suggestions.push(item)
  }

  const playerCountLabel = (count?: number) =>
    isEn
      ? count
        ? `${count} ${count === 1 ? 'player' : 'players'}`
        : 'players'
      : count
        ? ` ${count} 名玩家`
        : '玩家'

  // Pure English homebrew role fallback when no Chinese wiki entry & no Chinese chars in ability text
  if (!zhWikiEntry && ability && !/[\u4e00-\u9fa5]/.test(ability)) {
    const suffix = inferNumberSuffix(ability, locale)
    // Strip passive "when/if another player chooses you" clauses so defensive roles never emit choose-players
    const activeAbilityEn = ability.replace(
      /\b(?:when|if|whenever)\s+(?:another|any|a)\s+player\s+chooses?\s+you\b[^.;!?]*/gi,
      '',
    )
    if (/\bdie\s+instead\s+of\b/i.test(ability)) {
      const noteStr = isEn ? 'guarded' : '守护'
      push({
        id: 'choose-guard',
        label: isEn ? 'Choose 1 player (Guard)' : '选择 1 名玩家（守护）',
        hint: isEn ? 'Logs guarding target for substitute death' : '记录要守护的目标玩家',
        icon: 'choose',
        badge: isEn ? 'Pre-filled' : '预填说明',
        action: { kind: 'choose-players', expectedCount: 1, defaultNote: noteStr },
      })
      push(
        makeCuratedActionSuggestion({
          id: 'fallback-substitute-death',
          label: isEn ? 'Die instead of protected player' : '代替被保护玩家死亡',
          hint: isEn
            ? 'Marks only this player dead; protected player stays alive'
            : '仅标记自身死亡，不误标被保护玩家',
          badge: isEn ? 'Substitute' : '替死结算',
          icon: 'death-revive',
          statusEffect: { target: 'actor', kind: 'dead' },
          template: isEn
            ? '{actor} died instead of {target:Protected player}'
            : '{actor}代替{target:被保护玩家}死亡了',
        }),
      )
    } else if (/\bchoose\s+(?:a|an)\s+(?:character|role|Townsfolk|Outsider|Minion|Demon)\b/i.test(activeAbilityEn)) {
      const gainsAbility = /\bgain(?:s|ed)?\b[^.;!?]{0,20}\bability\b/i.test(ability)
      push({
        id: gainsAbility ? 'choose-role-gain-ability' : 'choose-role',
        label: gainsAbility
          ? isEn
            ? 'Choose role (& gain ability)'
            : '选择角色（同步记获得能力）'
          : isEn
            ? 'Choose role'
            : '选择角色',
        hint: gainsAbility
          ? isEn
            ? 'Logs choosing a role and gaining its ability'
            : '点选角色并自动记录获得该角色能力'
          : isEn
            ? 'Pick a script role directly'
            : '直接点选剧本角色',
        icon: gainsAbility ? 'gain-ability' : 'choose',
        badge: gainsAbility
          ? isEn
            ? '2-Step Chain'
            : '二步串联'
          : isEn
            ? 'Direct'
            : '直达',
        action: { kind: 'choose-role', gainAbilityAfter: gainsAbility },
      })
    } else if (/\bchoose\b/i.test(activeAbilityEn)) {
      const followUp = /\bpoison/i.test(activeAbilityEn)
        ? ({ kind: 'target-poisoned' } as const)
        : /\bdrunk/i.test(activeAbilityEn)
          ? ({ kind: 'target-drunk' } as const)
          : /\bdie|dies|kill/i.test(activeAbilityEn)
            ? ({ kind: 'target-died' } as const)
            : /\bhow many\b/i.test(activeAbilityEn)
              ? ({ kind: 'learn-number', suggestedSuffix: suffix } as const)
              : /\byes or no\b|\bif\b/i.test(activeAbilityEn)
                ? ({ kind: 'learn-yes-no' } as const)
                : undefined
      push({
        id: 'choose-players',
        label: isEn ? 'Choose players' : '选择玩家',
        hint: isEn
          ? 'Pick target players directly'
          : '直接进入目标玩家点选',
        icon: 'choose',
        badge: isEn ? 'Direct' : '直达',
        action: {
          kind: 'choose-players',
          ...(followUp ? { followUp } : {}),
        },
      })
    }
    if (
      /\bvisit\s+the\s+Storyteller\b/i.test(ability) &&
      !/\b(?:Demon|Minion|other\s+players?)\s+(?:may|can)?\s*visit\s+the\s+Storyteller\b/i.test(
        ability,
      )
    ) {
      push(
        makeCuratedActionSuggestion({
          id: 'fallback-visit-storyteller',
          label: isEn ? 'Visit Storyteller & record info' : '拜访说书人并记录得知内容',
          hint: isEn
            ? 'Structured daytime visit log with learned info'
            : '结构化记录拜访说书人得知的信息或结果',
          badge: isEn ? 'Day · Visit' : '白天 · 拜访',
          icon: 'learn',
          timingOverride: ['day'],
          worksWhileDeadOverride: false,
          template: isEn
            ? '{actor} visited the Storyteller and learned: {text:Info or result}'
            : '{actor}拜访了说书人，得知：{text:得知的信息或结果}',
        }),
      )
    }
    if (
      /\b(?:executed\s+immediately|may\s+be\s+executed)\b/i.test(ability) &&
      !/\bif\s+you\s+are\s+executed\b/i.test(ability)
    ) {
      push(
        makeCuratedActionSuggestion({
          id: 'fallback-forced-execution',
          label: isEn ? 'Immediate execution (with survival branch)' : '触发立即处决（含免死分支）',
          hint: isEn
            ? 'Supports both executed-and-died and survived-execution'
            : '支持「死于处决」与「被处决但免于死亡」双分支',
          badge: isEn ? 'Execution' : '强制处决',
          icon: 'death-revive',
          template: isEn
            ? '{actor} triggered an immediate execution on {target:Executed player}'
            : '{actor}触发能力，立即处决{target:被处决玩家}',
          steps: [
            {
              kind: 'template',
              id: 'fallback-exec-target',
              title: isEn ? 'Executed player' : '被处决玩家',
              template: isEn
                ? '{actor} triggered an immediate execution on {target:Executed player}'
                : '{actor}触发能力，立即处决{target:被处决玩家}',
            },
            {
              kind: 'branch',
              id: 'fallback-exec-outcome',
              title: isEn ? 'Execution outcome' : '处决结果',
              prompt: isEn ? 'Did the executed player die?' : '选择被处决玩家是否死亡',
              branches: [
                {
                  id: 'exec-die',
                  label: isEn ? 'Executed and died' : '死于处决（同步记死亡）',
                  template: isEn ? '{target} was executed and died' : '{target}死于处决',
                  statusEffect: { target: 'target', kind: 'dead' },
                },
                {
                  id: 'exec-survive',
                  label: isEn ? 'Executed, but did not die' : '被处决，但免于死亡',
                  template: isEn
                    ? '{target} was executed, but did not die'
                    : '{target}被处决，但免于死亡',
                },
              ],
            },
          ],
        }),
      )
    }
    if (/\byour\s+team\s+loses\b/i.test(ability)) {
      const isEvil = ctx.actorAlignment === 'evil'
      const goodLoses = {
        id: 'good-loses',
        label: isEn ? 'Good team loses' : '善良阵营落败',
        template: isEn ? 'Due to {actor}, Good team loses' : '因{actor}能力，善良阵营落败',
      }
      const evilLoses = {
        id: 'evil-loses',
        label: isEn ? 'Evil team loses' : '邪恶阵营落败',
        template: isEn ? 'Due to {actor}, Evil team loses' : '因{actor}能力，邪恶阵营落败',
      }
      push(
        makeCuratedActionSuggestion({
          id: 'fallback-team-loses',
          label: isEn ? 'Team loses (by current alignment)' : '所在阵营落败（按当前阵营）',
          hint: isEn
            ? 'Records only the losing team without assuming the opposing team wins'
            : '严格只记录落败方，不擅自附带对方阵营获胜',
          badge: isEn ? 'Alignment' : '阵营结局',
          icon: 'choose',
          template: (isEvil ? evilLoses : goodLoses).template,
          steps: [
            {
              kind: 'branch',
              id: 'fallback-lose-team',
              title: isEn ? 'Losing team' : '落败阵营',
              prompt: isEn ? 'Select the losing team' : '选择当前落败阵营',
              branches: isEvil ? [evilLoses, goodLoses] : [goodLoses, evilLoses],
            },
          ],
        }),
      )
    }
    if (/\b(?:win\s+and\s+lose\s+conditions\s+are\s+reversed|invert\w*\s+win)\b/i.test(ability)) {
      push(
        makeCuratedActionSuggestion({
          id: 'fallback-invert-outcome',
          label: isEn ? 'Invert win/loss outcome' : '终局对调胜负结果',
          hint: isEn
            ? 'Works even if dead and stays primary during the End phase'
            : '死后仍生效且终局阶段保持主推',
          badge: isEn ? 'Endgame' : '终局判定',
          icon: 'role-change',
          timingOverride: ['passive'],
          worksWhileDeadOverride: true,
          allowInEndPhase: true,
          template: isEn
            ? 'Evil would have won, but {actor} inverted the outcome; Good team wins'
            : '原应邪恶阵营获胜，因{actor}能力对调胜负，最终善良阵营获胜',
          steps: [
            {
              kind: 'branch',
              id: 'fallback-invert-branch',
              title: isEn ? 'Inverted outcome' : '对调结果',
              prompt: isEn ? 'Choose which team originally won' : '选择原本获胜的阵营',
              branches: [
                {
                  id: 'evil-to-good',
                  label: isEn ? 'Evil would win → Good wins' : '原邪恶胜 → 善良阵营获胜',
                  template: isEn
                    ? 'Evil would have won, but {actor} inverted the outcome; Good team wins'
                    : '原应邪恶阵营获胜，因{actor}能力对调胜负，最终善良阵营获胜',
                },
                {
                  id: 'good-to-evil',
                  label: isEn ? 'Good would win → Evil wins' : '原善良胜 → 邪恶阵营获胜',
                  template: isEn
                    ? 'Good would have won, but {actor} inverted the outcome; Evil team wins'
                    : '原应善良阵营获胜，因{actor}能力对调胜负，最终邪恶阵营获胜',
                },
              ],
            },
          ],
        }),
      )
    }
    if (/\byou\s+think\s+you\s+are\s+(?:a|an)\b/i.test(ability)) {
      push(
        makeCuratedActionSuggestion({
          id: 'fallback-cognitive-override',
          label: isEn ? 'Setup: cognitive override' : '开局认知覆盖（以为自己是某角色）',
          hint: isEn
            ? 'Sets perceived role while keeping true identity'
            : '设置表里角色并联动圆桌认知覆盖',
          badge: isEn ? 'Setup' : '开局认知',
          icon: 'role-change',
          timingOverride: ['setup'],
          template: isEn
            ? '{actor} thinks they are {role:Perceived character}'
            : `{actor}现在是@${role.name || '该角色'}（以为自己是{role:以为的角色}）`,
        }),
      )
    }
    if (/\bloses?\s+(?:their|his|her)\s+ability\b/i.test(ability)) {
      push(
        makeCuratedActionSuggestion({
          id: 'fallback-target-lose-ability',
          label: isEn ? 'Target loses own ability' : '使目标失去自身能力',
          hint: isEn
            ? 'Marks the target player as having lost their own ability'
            : '自动联动目标玩家标记「失能」',
          badge: isEn ? 'Ability Loss' : '目标失能',
          icon: 'role-change',
          template: isEn
            ? 'Due to {actor}, {target:Player} lost their own ability'
            : '因{actor}能力，{target:失去能力的玩家}失去了自身能力',
        }),
      )
    }
    if (suggestions.length === 0 && /\bhow many\b|\bnumber\b/i.test(ability)) {
      push({
        id: 'learn-number',
        label: isEn ? 'Learned a number' : '得知数字',
        hint: isEn ? 'Enter the number learned' : '直接输入得知数字',
        icon: 'learn',
        badge: isEn ? 'Direct' : '直达',
        action: { kind: 'learn-number', suggestedSuffix: suffix },
      })
    } else if (suggestions.length === 0 && /\bmad\b/i.test(ability)) {
      push({
        id: 'mad',
        label: isEn ? 'Record Madness' : '记录疯狂',
        hint: isEn ? 'Log madness state' : '快速记录疯狂状态',
        icon: 'mad',
        badge: isEn ? 'Direct' : '直达',
        action: { kind: 'mad' },
      })
    }
    const classifiedEn = suggestions.map((s) =>
      classifySuggestionRelevance(s, mechanics, ctx, locale),
    )
    return {
      suggestions: classifiedEn,
      primarySuggestions: classifiedEn.filter((s) => s.relevance !== 'secondary'),
      secondarySuggestions: classifiedEn.filter((s) => s.relevance === 'secondary'),
      ...(impairment ? { impairment } : {}),
      mechanics,
      ...(jinxes && jinxes.length > 0 ? { jinxes } : {}),
      wikiEntry,
      abilityText: displayAbilityText,
      source: 'keyword-fallback',
    }
  }

  // 1. 查看魔典 (Spy / Widow — authoritative wiki subtype + keyword fallback)
  if (infoSubtypes?.has('看魔典') || /查看魔典|看魔典/.test(ability)) {
    push({
      id: 'instant-view-grimoire',
      label: isEn ? 'Viewed the Grimoire' : '查看了魔典',
      hint: isEn
        ? 'Log "viewed the Grimoire" directly'
        : '直接记为「查看了魔典」',
      icon: 'learn',
      badge: isEn ? 'Quick Log' : '一键写入',
      action: {
        kind: 'instant-snippet',
        buildSnippet: (actorToken) =>
          isEn
            ? `${actorToken} viewed the Grimoire`
            : `${actorToken}查看了魔典`,
      },
    })
  }

  // 2. Choose player(s) + role simultaneously (Pit-Hag, Cerenovus, Gambler, Summoner, etc.)
  const choosePlayerAndRoleRe =
    /选择[^。；;：:]{0,16}玩家[^。；;：:]{0,8}(?:和|与|及|、|并选择|再选择|并猜测|并指定)[^。；;：:]{0,10}(?:角色|镇民|外来者|爪牙|恶魔)|选择[^。；;：:]{0,12}玩家[：:][^。；;]{0,14}(?:变成|变为|成为)[^。；;]{0,10}选择的[^。；;]{0,8}(?:角色|恶魔|爪牙)/
  const choosePlayerRoleSentence = ability
    .split(/[。；;]+/)
    .find((s) => choosePlayerAndRoleRe.test(s))
  const hasChoosePlayerAndRole = Boolean(choosePlayerRoleSentence)

  if (hasChoosePlayerAndRole && choosePlayerRoleSentence) {
    const rule2Timing: WikiRoleTiming[] | undefined =
      /^(?:在你的|在)?首个夜晚/.test(choosePlayerRoleSentence.trim())
        ? ['first-night']
        : /(?:^|[，,])\s*(?:每个夜晚\*|在夜晚时\*|在第三个夜晚)/.test(
              choosePlayerRoleSentence,
            )
          ? ['other-nights']
          : undefined
    const rule2TimingPatch = rule2Timing ? { timingOverride: rule2Timing } : {}
    const condSplit = splitConditionalClause(ability)
    if (wikiCats?.has('疯狂') || /疯狂/.test(ability)) {
      push({
        id: 'choose-player-role-mad',
        label: isEn
          ? 'Choose player & role (auto-log Madness)'
          : '选择玩家和角色（同步记疯狂）',
        hint: isEn
          ? 'Automatically appends that the target is mad about that role'
          : '选完目标与角色后，自动追加该玩家疯狂自己是该角色',
        icon: 'mad',
        badge: isEn ? '2-Step Chain' : '二步串联',
        ...rule2TimingPatch,
        action: {
          kind: 'choose-player-and-role',
          followUp: 'target-mad-about-role',
        },
      })
    } else if (wikiCats?.has('角色变化') || /变成|变为|成为/.test(ability)) {
      const notInPlayCond =
        condSplit && /不在场/.test(condSplit.condClause)
          ? parseAbilityCondition(condSplit.condClause, locale)
          : undefined
      push({
        id: 'choose-player-role-change',
        label: notInPlayCond
          ? isEn
            ? 'Choose player & role (change if not in play)'
            : '选择玩家和角色（不在场时变更角色）'
          : isEn
            ? 'Choose player & role (auto-change role)'
            : '选择玩家和角色（同步变更角色）',
        hint: notInPlayCond
          ? isEn
            ? 'Auto-applies role change when the chosen role is not in play'
            : '仅当所选角色「不在场」时，自动追加角色变化并更新实时圆桌'
          : isEn
            ? 'Auto-applies role change and updates live table'
            : '选完目标与角色后，自动追加角色变化并更新实时圆桌',
        icon: 'role-change',
        badge: notInPlayCond
          ? isEn
            ? 'Conditional'
            : '条件生效'
          : isEn
            ? '2-Step Chain'
            : '二步串联',
        ...rule2TimingPatch,
        action: {
          kind: 'choose-player-and-role',
          followUp: 'target-role-change',
          ...(notInPlayCond ? { condition: notInPlayCond } : {}),
        },
      })
    } else if (
      condSplit &&
      /猜错/.test(condSplit.condClause) &&
      isSelfDeathOutcome(condSplit.outcomeClause)
    ) {
      const guessCond = parseAbilityCondition(condSplit.condClause, locale)
      push({
        id: 'choose-player-role-gamble',
        label: isEn
          ? 'Choose player & guess role (die if wrong)'
          : '选择玩家和猜测角色（猜错同步记死亡）',
        hint: isEn
          ? 'Auto-checks target role and appends actor death if wrong'
          : '系统自动比对目标当前角色，猜错时自动追加自身死亡',
        icon: 'death-revive',
        badge: isEn ? 'Conditional' : '条件生效',
        ...rule2TimingPatch,
        action: {
          kind: 'choose-player-and-role',
          followUp: 'actor-died-on-wrong-guess',
          condition: guessCond,
        },
      })
    } else {
      push({
        id: 'choose-player-and-role',
        label: isEn ? 'Choose player & role' : '选择玩家和角色',
        hint: isEn
          ? 'Pick a target player and a role in sequence'
          : '依次点选目标玩家与对应角色',
        icon: 'choose',
        badge: isEn ? 'Direct' : '直达',
        ...rule2TimingPatch,
        action: { kind: 'choose-player-and-role' },
      })
    }
  }

  const isFangGu = isFangGuRole(role)
  if (isFangGu) {
    push({
      id: 'choose-fanggu-kill',
      label: isEn
        ? 'Choose 1 player (Kill / Outsider Jump)'
        : '选择 1 名玩家（击杀 / 转化外来者）',
      hint: ctx.fangGuJumpUsed
        ? isEn
          ? 'Global Fang Gu jump already used — defaults to normal kill (overrideable)'
          : '本局全局方古转化已使用：后续选择外来者按正常击杀处理（可手动切换）'
        : isEn
          ? 'Auto-converts the 1st Outsider into an evil Fang Gu (original dies instead); normal kill for others'
          : '选外来者自动切换为转化邪恶方古且原方古死亡（全局限一次），其余玩家正常击杀',
      icon: 'death-revive',
      badge: isEn ? 'Smart 3-Mode' : '智能联动',
      timingOverride: ['other-nights'],
      exemptFromOnceDemotion: true,
      action: {
        kind: 'choose-players',
        expectedCount: 1,
        followUp: { kind: 'fanggu-kill' },
      },
    })
  }

  // 3. Sentence-scoped choose-player(s) flows with `如果…` condition awareness
  const isLunaticOverride =
    zhWikiEntry?.id === 'lunatic' || /你以为你是一个恶魔/.test(ability)
  if (!hasChoosePlayerAndRole && !isLunaticOverride && !isFangGu) {
    const sentences = ability
      .split(/[。；;]+/)
      .map((s) => s.trim())
      .filter(Boolean)

    for (let sIdx = 0; sIdx < sentences.length; sIdx++) {
      const sentence = sentences[sIdx]!
      if (
        /(?:恶魔|爪牙)[^，,。]{0,8}(?:可以?|要)选择/.test(sentence) &&
        zhWikiEntry?.faction !== 'demon'
      ) {
        continue
      }
      const chooseMatch = sentence.match(/选择([^：:,，]*?(?:玩家|观众))/)
      if (!chooseMatch) continue
      const chooseClause = chooseMatch[0]
      const chooseIdx = sentence.indexOf(chooseClause)
      const chooseHead = sentence.slice(0, chooseIdx + chooseClause.length)
      if (
        /(?:选择(?:了)?你(?!的观众)|被你选择|选择过|首次选择或更换|选择了哪些)/.test(
          chooseHead,
        )
      ) {
        continue
      }
      const choosePrefix = sentence.slice(0, chooseIdx)
      if (
        /(?:其他玩家|其他角色|邪恶玩家|有邪恶玩家|一名玩家在使用|使用(?:其)?自身能力|能力(?:首次)?)/.test(
          choosePrefix,
        )
      ) {
        continue
      }
      const sentenceTiming: WikiRoleTiming[] | undefined =
        /^(?:在你的|在)?首个夜晚/.test(sentence)
          ? ['first-night']
          : /(?:^|[，,])\s*(?:每个夜晚\*|在夜晚时\*|在第三个夜晚)/.test(
                sentence,
              ) || /当晚被唤醒/.test(sentence)
            ? ['other-nights']
            : /(?:^|[，,])\s*(?:每个白天|在白天时|首个白天)/.test(sentence)
              ? ['day']
              : undefined
      const timingPatch = sentenceTiming ? { timingOverride: sentenceTiming } : {}
      let afterChoose = sentence
        .slice(chooseIdx + chooseClause.length)
        .trim()
      const nextSentence = sentences[sIdx + 1] ?? ''
      // Handle roles whose `如果…` consequence sits in the immediately following sentence (e.g. Moonchild / 月之子)
      if (
        !afterChoose &&
        /^(?:如果|若)/.test(nextSentence) &&
        !/选择/.test(nextSentence)
      ) {
        afterChoose = nextSentence
      }

      const count = parseChineseCount(chooseClause)
      const chooseLabelPrefix = isEn
        ? `Choose ${playerCountLabel(count)}`
        : count
          ? `选择 ${count} 名玩家`
          : '选择玩家'
      const condSplit = splitConditionalClause(afterChoose)

      // 3a. Conditional `如果…` choice flows
      if (condSplit) {
        const { condClause, outcomeClause } = condSplit

        // Deferred triggers (e.g. Witch / Devil's Advocate / Jinyiwei / Fearmonger / Moonchild)
        if (isDeferredConditionalTrigger(condClause, outcomeClause, sentence)) {
          if (/代替他死亡/.test(outcomeClause)) {
            const noteStr = isEn ? 'guarded' : '守护'
            push({
              id: 'choose-guard',
              label: isEn ? `${chooseLabelPrefix} (Guard)` : `${chooseLabelPrefix}（守护）`,
              hint: isEn
                ? `Deferred trigger: auto-fills note "${noteStr}"`
                : `条件延后：${condClause}时触发守护，自动预填「守护」`,
              icon: 'choose',
              badge: isEn ? 'Pre-filled' : '预填说明',
              ...timingPatch,
              action: {
                kind: 'choose-players',
                expectedCount: count ?? 1,
                defaultNote: noteStr,
              },
            })
            push(
              makeCuratedActionSuggestion({
                id: 'fallback-substitute-death',
                label: isEn ? 'Die instead of protected player' : '代替被保护玩家死亡',
                hint: isEn
                  ? 'Marks only this player dead; protected player stays alive'
                  : '仅标记自身死亡，不误标被保护玩家',
                badge: isEn ? 'Substitute' : '替死结算',
                icon: 'death-revive',
                statusEffect: { target: 'actor', kind: 'dead' },
                template: isEn
                  ? '{actor} died instead of {target:Protected player}'
                  : '{actor}代替{target:被保护玩家}死亡了',
              }),
            )
          } else if (isTargetProtectOutcome(outcomeClause, wikiCats)) {
            const defaultNote = /处决/.test(condClause + outcomeClause)
              ? isEn
                ? 'safe from execution'
                : '保护其免于被处决'
              : isEn
                ? 'protected'
                : '施加保护'
            push({
              id: 'choose-protect',
              label: `${chooseLabelPrefix}${isEn ? ` (${defaultNote})` : `（${defaultNote}）`}`,
              hint: isEn
                ? `Deferred trigger: auto-fills "${defaultNote}"`
                : `条件延后：${condClause}时生效，自动预填「${defaultNote}」`,
              icon: 'choose',
              badge: isEn ? 'Pre-filled' : '预填说明',
              ...timingPatch,
              action: {
                kind: 'choose-players',
                expectedCount: count,
                defaultNote,
              },
            })
          } else if (
            /发起提名/.test(condClause) &&
            isTargetKillOutcome(outcomeClause)
          ) {
            const curseNote = isEn ? 'cursed' : '施加诅咒'
            push({
              id: 'choose-curse',
              label: isEn ? `${chooseLabelPrefix} (Curse)` : `${chooseLabelPrefix}（施加诅咒）`,
              hint: isEn
                ? 'Deferred: target dies only if they nominate tomorrow; log curse tonight'
                : '条件延后：明天白天目标发起提名时才会死亡，当晚仅记施加诅咒',
              icon: 'choose',
              badge: isEn ? 'Deferred' : '条件延后',
              ...timingPatch,
              action: {
                kind: 'choose-players',
                expectedCount: count ?? 1,
                defaultNote: curseNote,
              },
            })
          } else {
            const isAudience = /观众/.test(chooseClause)
            push({
              id: 'choose-players-deferred',
              label: isAudience
                ? isEn
                  ? 'Choose audience players'
                  : '选择观众玩家'
                : chooseLabelPrefix,
              hint: isEn
                ? 'Deferred trigger: log follow-up effects later when condition occurs'
                : `条件延后：${condClause}时再记录后续效果`,
              icon: 'choose',
              badge: isEn ? 'Deferred' : '条件延后',
              ...timingPatch,
              action: {
                kind: 'choose-players',
                expectedCount: count,
                ...(isAudience
                  ? { defaultNote: isEn ? 'audience' : '作为观众' }
                  : {}),
              },
            })
          }
          continue
        }

        // Immediate conditional abilities
        const condition = parseAbilityCondition(condClause, locale)
        const condShort = isEn
          ? condition.label
          : condition.label.replace(/^所选玩家/, '')
        const extendedOutcome =
          nextSentence && !/选择|如果|若/.test(nextSentence)
            ? `${outcomeClause}。${nextSentence}`
            : outcomeClause

        if (/不会[^，,。]{0,12}被唤醒/.test(extendedOutcome)) {
          push({
            id: 'choose-conditional-exorcist',
            label: isEn
              ? `${chooseLabelPrefix} (if ${condShort})`
              : `${chooseLabelPrefix}（${condShort}时触发）`,
            hint: isEn
              ? `Auto-checked when ${condition.label}: target learns who chose them and will not wake tonight`
              : `按圆桌自动判定：${condition.label}时自动追加「得知被选中且当晚不会被唤醒」`,
            icon: 'choose',
            badge: isEn ? 'Conditional' : '条件生效',
            ...timingPatch,
            action: {
              kind: 'choose-players',
              expectedCount: count ?? 1,
              followUp: {
                kind: 'custom-effect',
                condition,
                checkboxLabel: isEn
                  ? 'Effect: Target learns who chose them and will not wake'
                  : '触发效果：目标得知被选中，且当晚不会被唤醒',
                effectIcon: 'learn',
                effectTemplate: { kind: 'exorcist-no-wake' },
                effectLocale: locale,
              },
            },
          })
        } else if (/失去能力/.test(extendedOutcome)) {
          push({
            id: 'choose-conditional-preacher',
            label: isEn
              ? `${chooseLabelPrefix} (if ${condShort})`
              : `${chooseLabelPrefix}（${condShort}时触发）`,
            hint: isEn
              ? `Auto-checked when ${condition.label}: target learns they were chosen and loses ability`
              : `按圆桌自动判定：${condition.label}时自动追加「得知被选中并失去能力」`,
            icon: 'choose',
            badge: isEn ? 'Conditional' : '条件生效',
            ...timingPatch,
            action: {
              kind: 'choose-players',
              expectedCount: count ?? 1,
              followUp: {
                kind: 'custom-effect',
                condition,
                checkboxLabel: isEn
                  ? 'Effect: Target learns they were chosen and loses ability'
                  : '触发效果：目标得知被选中并失去能力',
                effectIcon: 'learn',
                effectTemplate: { kind: 'preacher-lose-ability' },
                effectLocale: locale,
              },
            },
          })
        } else if (/交换角色/.test(outcomeClause)) {
          const withPoison = /中毒/.test(outcomeClause)
          push({
            id: 'choose-conditional-swap',
            label: isEn
              ? `${chooseLabelPrefix} (swap if ${condShort})`
              : `${chooseLabelPrefix}（${condShort}时交换）`,
            hint: isEn
              ? withPoison
                ? `Auto-checked when ${condition.label}: swap roles & alignments and target becomes poisoned`
                : `Auto-checked when ${condition.label}: swap roles`
              : withPoison
                ? `按圆桌自动判定：${condition.label}时自动追加「交换角色和阵营，目标中毒」`
                : `按圆桌自动判定：${condition.label}时自动追加「双方交换角色」`,
            icon: 'role-change',
            badge: isEn ? 'Conditional' : '条件生效',
            ...timingPatch,
            action: {
              kind: 'choose-players',
              expectedCount: count ?? 1,
              followUp: {
                kind: 'custom-effect',
                condition,
                checkboxLabel: isEn
                  ? withPoison
                    ? 'Effect: Swap characters & alignments; target becomes poisoned'
                    : 'Effect: Both players swap characters'
                  : withPoison
                    ? '触发效果：双方交换角色和阵营，且目标中毒'
                    : '触发效果：双方交换角色',
                effectIcon: 'role-change',
                extraIcons: withPoison ? ['poison-drunk'] : undefined,
                effectTemplate: { kind: 'swap-roles', withPoison },
                effectLocale: locale,
              },
            },
          })
        } else if (
          isSelfDeathOutcome(outcomeClause) &&
          /醉酒/.test(outcomeClause)
        ) {
          push({
            id: 'choose-conditional-self-die-target-drunk',
            label: isEn
              ? `${chooseLabelPrefix} (if ${condShort})`
              : `${chooseLabelPrefix}（${condShort}时触发）`,
            hint: isEn
              ? `Auto-checked when ${condition.label}: actor dies and target becomes drunk`
              : `按圆桌自动判定：${condition.label}时自动追加「自身死亡且目标醉酒」`,
            icon: 'death-revive',
            badge: isEn ? 'Conditional' : '条件生效',
            ...timingPatch,
            action: {
              kind: 'choose-players',
              expectedCount: count ?? 1,
              followUp: {
                kind: 'custom-effect',
                condition,
                checkboxLabel: isEn
                  ? 'Effect: Actor dies and target becomes drunk'
                  : '触发效果：自身死亡，且所选玩家醉酒',
                effectIcon: 'death-revive',
                extraIcons: ['poison-drunk'],
                effectTemplate: { kind: 'actor-died-target-drunk' },
                effectLocale: locale,
              },
            },
          })
        } else if (isSelfDeathOutcome(outcomeClause)) {
          push({
            id: 'choose-conditional-actor-death',
            label: isEn
              ? `${chooseLabelPrefix} (actor dies if met)`
              : `${chooseLabelPrefix}（条件满足时自身死亡）`,
            hint: isEn
              ? `Appends actor death when "${condition.label}"`
              : `仅当「${condition.label}」时勾选追加自身死亡`,
            icon: 'death-revive',
            badge: isEn ? 'Conditional' : '条件生效',
            ...timingPatch,
            action: {
              kind: 'choose-players',
              expectedCount: count ?? 1,
              followUp: {
                kind: 'actor-died',
                condition,
              },
            },
          })
        } else if (/阵营落败/.test(outcomeClause)) {
          push({
            id: 'choose-conditional-lose',
            label: isEn
              ? `${chooseLabelPrefix} (lose if ${condShort})`
              : `${chooseLabelPrefix}（${condShort}时落败）`,
            hint: isEn
              ? `Auto-checked when ${condition.label}: actor's team loses`
              : `按圆桌自动判定：${condition.label}时自动勾选己方阵营落败`,
            icon: 'choose',
            badge: isEn ? 'Conditional' : '条件生效',
            ...timingPatch,
            action: {
              kind: 'choose-players',
              expectedCount: count ?? 1,
              followUp: {
                kind: 'custom-effect',
                condition,
                checkboxLabel: isEn
                  ? "Effect: Actor's team loses"
                  : '触发效果：己方阵营落败',
                effectIcon: 'custom',
                effectTemplate: { kind: 'actor-team-loses' },
                effectLocale: locale,
              },
            },
          })
        } else if (
          /起死回生|复活/.test(outcomeClause) &&
          (!wikiCats || wikiCats.has('复活'))
        ) {
          push({
            id: 'choose-then-revive',
            label: isEn
              ? `${chooseLabelPrefix} (resurrect if ${condShort})`
              : `${chooseLabelPrefix}（${condShort}时复活）`,
            hint: isEn
              ? `Auto-checked when ${condition.label}: target was resurrected`
              : `按圆桌自动判定：${condition.label}时自动勾选「所选玩家复活了」`,
            icon: 'death-revive',
            badge: isEn ? 'Conditional' : '条件生效',
            ...timingPatch,
            action: {
              kind: 'choose-players',
              expectedCount: count ?? 1,
              followUp: { kind: 'target-revived', condition },
            },
          })
        } else if (isTargetKillOutcome(outcomeClause)) {
          push({
            id: 'choose-then-death',
            label: isEn
              ? `${chooseLabelPrefix} (die if ${condShort})`
              : `${chooseLabelPrefix}（${condShort}时死亡）`,
            hint: isEn
              ? `Auto-checked when ${condition.label}: target died`
              : `按圆桌自动判定：${condition.label}时自动勾选「所选玩家死亡了」`,
            icon: 'death-revive',
            badge: isEn ? 'Conditional' : '条件生效',
            ...timingPatch,
            action: {
              kind: 'choose-players',
              expectedCount: count,
              followUp: { kind: 'target-died', condition },
            },
          })
        } else if (
          /中毒/.test(outcomeClause) &&
          (!wikiCats || wikiCats.has('中毒'))
        ) {
          push({
            id: 'choose-then-poison',
            label: isEn
              ? `${chooseLabelPrefix} (poisoned if ${condShort})`
              : `${chooseLabelPrefix}（${condShort}时中毒）`,
            hint: isEn
              ? `Auto-checked when ${condition.label}: target became poisoned`
              : `按圆桌自动判定：${condition.label}时自动勾选「所选玩家中毒了」`,
            icon: 'poison-drunk',
            badge: isEn ? 'Conditional' : '条件生效',
            ...timingPatch,
            action: {
              kind: 'choose-players',
              expectedCount: count,
              followUp: { kind: 'target-poisoned', condition },
            },
          })
        } else if (
          /醉酒/.test(outcomeClause) &&
          !isTargetProtectOutcome(outcomeClause, wikiCats) &&
          (!wikiCats || wikiCats.has('醉酒'))
        ) {
          push({
            id: 'choose-then-drunk',
            label: isEn
              ? `${chooseLabelPrefix} (drunk if ${condShort})`
              : `${chooseLabelPrefix}（${condShort}时醉酒）`,
            hint: isEn
              ? `Auto-checked when ${condition.label}: target became drunk`
              : `按圆桌自动判定：${condition.label}时自动勾选「所选玩家醉酒了」`,
            icon: 'poison-drunk',
            badge: isEn ? 'Conditional' : '条件生效',
            ...timingPatch,
            action: {
              kind: 'choose-players',
              expectedCount: count,
              followUp: { kind: 'target-drunk', condition },
            },
          })
        } else if (
          /得知.{0,10}(?:其|他|她|该玩家)?(?:的)?角色/.test(outcomeClause)
        ) {
          push({
            id: 'choose-then-learn-role',
            label: isEn
              ? `${chooseLabelPrefix} (learn role if ${condShort})`
              : `${chooseLabelPrefix}（${condShort}时得知角色）`,
            hint: isEn
              ? `Click Next to log role when ${condition.label}`
              : `满足「${condition.label}」时点「下一步」记角色，未满足可直接「仅写入选择」`,
            icon: 'choose',
            badge: isEn ? 'Conditional' : '条件生效',
            ...timingPatch,
            action: {
              kind: 'choose-players',
              expectedCount: count ?? 1,
              followUp: { kind: 'learn-role-of-chosen', condition },
            },
          })
        } else if (/改为选中另一名玩家/.test(outcomeClause)) {
          push({
            id: 'choose-conditional-redirect',
            label: isEn
              ? `${chooseLabelPrefix} (active if ${condShort})`
              : `${chooseLabelPrefix}（${condShort}时生效）`,
            hint: isEn
              ? `Auto-checked when ${condition.label}: redirect targets tonight`
              : `按圆桌自动判定：${condition.label}时自动勾选「今晚互相转移能力目标」`,
            icon: 'choose',
            badge: isEn ? 'Conditional' : '条件生效',
            ...timingPatch,
            action: {
              kind: 'choose-players',
              expectedCount: count ?? 2,
              followUp: {
                kind: 'custom-effect',
                condition,
                checkboxLabel: isEn
                  ? 'Effect: Targets redirect ability choices tonight'
                  : '触发效果：今晚互相转移能力目标',
                effectIcon: 'choose',
                effectTemplate: { kind: 'redirect-targets' },
                effectLocale: locale,
              },
            },
          })
        } else if (/变成.{0,14}角色/.test(outcomeClause)) {
          push({
            id: 'choose-conditional-transform',
            label: isEn
              ? `${chooseLabelPrefix} (role change if ${condShort})`
              : `${chooseLabelPrefix}（${condShort}时变更角色）`,
            hint: isEn
              ? `Prompts role change when ${condition.label}`
              : `按圆桌自动判定：${condition.label}时自动提示触发角色变化`,
            icon: 'role-change',
            badge: isEn ? 'Conditional' : '条件生效',
            ...timingPatch,
            action: {
              kind: 'choose-players',
              expectedCount: count ?? 1,
              followUp: {
                kind: 'custom-effect',
                condition,
                checkboxLabel: isEn
                  ? 'Effect: Target becomes a not-in-play Townsfolk'
                  : '触发效果：目标变为不在场的镇民角色（可继续补记具体角色）',
                effectIcon: 'role-change',
                effectTemplate: { kind: 'target-not-in-play-townsfolk' },
                effectLocale: locale,
              },
            },
          })
        } else {
          const shortOutcome = outcomeClause.replace(/[。！!]+$/, '').slice(0, 22)
          push({
            id: 'choose-conditional-generic',
            label: isEn
              ? `${chooseLabelPrefix} (Conditional)`
              : `${chooseLabelPrefix}（条件触发）`,
            hint: isEn
              ? `Condition "${condition.label}"`
              : `按条件「${condition.label}」判定是否触发：${shortOutcome}`,
            icon: 'choose',
            badge: isEn ? 'Conditional' : '条件生效',
            ...timingPatch,
            action: {
              kind: 'choose-players',
              expectedCount: count,
              followUp: {
                kind: 'custom-effect',
                condition,
                checkboxLabel: isEn
                  ? `Effect: ${shortOutcome}`
                  : `触发效果：${shortOutcome}`,
                effectIcon: 'choose',
                effectTemplate: { kind: 'literal', text: shortOutcome },
                effectLocale: locale,
              },
            },
          })
        }
        continue
      }

      // 3b. Unconditional choose-player(s) flows
      if (
        /(?:是否|有没有)/.test(afterChoose) ||
        (wikiCats?.has('获取信息') && /是或否/.test(infoNote))
      ) {
        push({
          id: 'choose-then-yes-no',
          label: isEn
            ? `${chooseLabelPrefix} → Learn Yes/No`
            : `${chooseLabelPrefix} → 得知「是/否」`,
          hint: isEn
            ? 'Chains into "Learned Yes or No" after picking targets'
            : '选完目标后自动进入「得知是/否」，合并为一条完整记录',
          icon: 'choose',
          badge: isEn ? '2-Step Chain' : '二步串联',
          ...timingPatch,
          action: {
            kind: 'choose-players',
            expectedCount: count,
            followUp: { kind: 'learn-yes-no' },
          },
        })
      } else if (
        /(?:多少|几名|几人|几个|几对|数字)/.test(afterChoose) ||
        (wikiCats?.has('获取信息') && /数字/.test(infoNote))
      ) {
        push({
          id: 'choose-then-number',
          label: isEn
            ? `${chooseLabelPrefix} → Learn Number`
            : `${chooseLabelPrefix} → 得知数字`,
          hint: isEn
            ? 'Chains into "Learned a Number" after picking targets'
            : '选完目标后自动进入「得知数字」，合并为一条完整记录',
          icon: 'choose',
          badge: isEn ? '2-Step Chain' : '二步串联',
          ...timingPatch,
          action: {
            kind: 'choose-players',
            expectedCount: count,
            followUp: {
              kind: 'learn-number',
              suggestedSuffix: inferNumberSuffix(ability, locale),
            },
          },
        })
      } else if (
        /(?:得知.{0,12}(?:两个|2个|两名|2名).*角色|得知.{0,8}一个.{0,6}角色.{0,4}(?:和|与|、).{0,6}一个.{0,6}角色)/.test(
          afterChoose,
        )
      ) {
        push({
          id: 'choose-then-learn-roles',
          label: isEn
            ? `${chooseLabelPrefix} → Learn Roles`
            : `${chooseLabelPrefix} → 得知角色`,
          hint: isEn
            ? 'Chains into multi-role selection after picking targets'
            : '选完目标后自动进入「得知角色（可多选）」',
          icon: 'choose',
          badge: isEn ? '2-Step Chain' : '二步串联',
          ...timingPatch,
          action: {
            kind: 'choose-players',
            expectedCount: count ?? 1,
            followUp: { kind: 'learn-roles' },
          },
        })
      } else if (/得知.{0,10}(?:其|他|她|该玩家)?(?:的)?角色/.test(afterChoose)) {
        push({
          id: 'choose-then-learn-role',
          label: isEn
            ? `${chooseLabelPrefix} → Learn Role`
            : `${chooseLabelPrefix} → 得知其角色`,
          hint: isEn
            ? 'Pick targets, then pick the learned role'
            : '点选目标玩家后直接选角色，自动生成完整查验记录',
          icon: 'choose',
          badge: isEn ? '2-Step Chain' : '二步串联',
          ...timingPatch,
          action: {
            kind: 'choose-players',
            expectedCount: count ?? 1,
            followUp: { kind: 'learn-role-of-chosen' },
          },
        })
      } else if (/得知.{0,8}(?:其|他|她|该玩家)?(?:的)?阵营/.test(afterChoose)) {
        push({
          id: 'choose-then-learn-alignment',
          label: isEn
            ? `${chooseLabelPrefix} → Learn Alignment`
            : `${chooseLabelPrefix} → 得知其阵营`,
          hint: isEn
            ? 'Pick targets, then select Good or Evil'
            : '点选目标玩家后直接选善良/邪恶，自动生成完整查验记录',
          icon: 'choose',
          badge: isEn ? '2-Step Chain' : '二步串联',
          ...timingPatch,
          action: {
            kind: 'choose-players',
            expectedCount: count ?? 1,
            followUp: { kind: 'learn-alignment' },
          },
        })
      } else if (
        /起死回生|复活/.test(afterChoose) &&
        (!wikiCats || wikiCats.has('复活'))
      ) {
        push({
          id: 'choose-then-revive',
          label: isEn
            ? `${chooseLabelPrefix} (auto-resurrect)`
            : `${chooseLabelPrefix}（同步记复活）`,
          hint: isEn
            ? 'Appends resurrection for selected players when checked'
            : '勾选同步追加「所选玩家复活了」（未复活时取消勾选即可）',
          icon: 'death-revive',
          badge: isEn ? '2-Step Chain' : '二步串联',
          ...timingPatch,
          action: {
            kind: 'choose-players',
            expectedCount: count ?? 1,
            followUp: { kind: 'target-revived' },
          },
        })
      } else if (isTargetKillOutcome(afterChoose)) {
        push({
          id: 'choose-then-death',
          label: isEn
            ? `${chooseLabelPrefix} (auto-kill)`
            : `${chooseLabelPrefix}（同步记死亡）`,
          hint: isEn
            ? 'Optionally appends death for selected targets'
            : '可选同步追加「所选玩家死亡了」（未击杀时取消勾选即可）',
          icon: 'death-revive',
          badge: isEn ? '2-Step Chain' : '二步串联',
          ...timingPatch,
          action: {
            kind: 'choose-players',
            expectedCount: count,
            followUp: { kind: 'target-died' },
          },
        })
      } else if (
        /中毒/.test(afterChoose) &&
        (!wikiCats || wikiCats.has('中毒'))
      ) {
        push({
          id: 'choose-then-poison',
          label: isEn
            ? `${chooseLabelPrefix} (auto-poison)`
            : `${chooseLabelPrefix}（同步记中毒）`,
          hint: isEn
            ? 'Appends poisoned status for selected targets'
            : '勾选同步追加「所选玩家中毒了」，一键完成记录',
          icon: 'poison-drunk',
          badge: isEn ? '2-Step Chain' : '二步串联',
          ...timingPatch,
          action: {
            kind: 'choose-players',
            expectedCount: count,
            followUp: { kind: 'target-poisoned' },
          },
        })
      } else if (
        /醉酒/.test(afterChoose) &&
        !isTargetProtectOutcome(afterChoose, wikiCats) &&
        (!wikiCats || wikiCats.has('醉酒'))
      ) {
        push({
          id: 'choose-then-drunk',
          label: isEn
            ? `${chooseLabelPrefix} (auto-drunk)`
            : `${chooseLabelPrefix}（同步记醉酒）`,
          hint: isEn
            ? 'Appends drunk status for selected targets'
            : '勾选同步追加「所选玩家醉酒了」，一键完成记录',
          icon: 'poison-drunk',
          badge: isEn ? '2-Step Chain' : '二步串联',
          ...timingPatch,
          action: {
            kind: 'choose-players',
            expectedCount: count,
            followUp: { kind: 'target-drunk' },
          },
        })
      } else if (isTargetProtectOutcome(afterChoose, wikiCats)) {
        const defaultNote = /处决/.test(afterChoose)
          ? isEn
            ? 'safe from execution'
            : '保护其免于被处决'
          : isEn
            ? 'protected'
            : '施加保护'
        push({
          id: 'choose-protect',
          label: `${chooseLabelPrefix}${isEn ? ` (${defaultNote})` : `（${defaultNote}）`}`,
          hint: isEn
            ? `Auto-fills note "${defaultNote}"`
            : `自动预填说明「${defaultNote}」`,
          icon: 'choose',
          badge: isEn ? 'Pre-filled' : '预填说明',
          ...timingPatch,
          action: {
            kind: 'choose-players',
            expectedCount: count,
            defaultNote,
          },
        })
      } else if (/才能投票|主人/.test(afterChoose)) {
        const masterNote = isEn ? 'as Master' : '作为主人'
        push({
          id: 'choose-master',
          label: isEn ? 'Choose 1 player (Master)' : '选择 1 名玩家（作为主人）',
          hint: isEn
            ? `Auto-fills note "${masterNote}"`
            : '自动预填说明「作为主人」',
          icon: 'choose',
          badge: isEn ? 'Pre-filled' : '预填说明',
          ...timingPatch,
          action: {
            kind: 'choose-players',
            expectedCount: 1,
            defaultNote: masterNote,
          },
        })
      } else if (/代替他死亡/.test(afterChoose)) {
        const guardNote = isEn ? 'guarded' : '守护'
        push({
          id: 'choose-guard',
          label: isEn ? `${chooseLabelPrefix} (Guard)` : `${chooseLabelPrefix}（守护）`,
          hint: isEn
            ? `Auto-fills note "${guardNote}"`
            : '自动预填说明「守护」',
          icon: 'choose',
          badge: isEn ? 'Pre-filled' : '预填说明',
          ...timingPatch,
          action: {
            kind: 'choose-players',
            expectedCount: count ?? 1,
            defaultNote: guardNote,
          },
        })
      } else {
        const inferredChooseNote = inferRoleQuickNotes(sentence, locale).chooseNote
        const prefillNote =
          inferredChooseNote &&
          inferredChooseNote !== '查验相关词语' &&
          inferredChooseNote !== 'checked word'
            ? inferredChooseNote
            : undefined
        push({
          id: 'choose-players',
          label: prefillNote
            ? isEn
              ? `${chooseLabelPrefix} (${prefillNote})`
              : `${chooseLabelPrefix}（${prefillNote}）`
            : chooseLabelPrefix,
          hint: prefillNote
            ? isEn
              ? `Auto-fills note "${prefillNote}"`
              : `自动预填说明「${prefillNote}」`
            : isEn
              ? 'Pick target players directly'
              : '直接进入目标玩家点选',
          icon: 'choose',
          badge: prefillNote
            ? isEn
              ? 'Pre-filled'
              : '预填说明'
            : isEn
              ? 'Direct'
              : '直达',
          ...timingPatch,
          action: {
            kind: 'choose-players',
            expectedCount: count,
            ...(prefillNote ? { defaultNote: prefillNote } : {}),
          },
        })
      }
    }
  }

  // 3c. Self-drunk toggle (Organ Grinder) & Drunk guess (Puzzlemaster)
  if (/选择自己是否醉酒/.test(ability)) {
    push({
      id: 'instant-self-drunk',
      label: isEn ? 'Choose to be Drunk tonight' : '选择今晚醉酒',
      hint: isEn
        ? 'Logs choosing to be drunk tonight (+ Drunk status)'
        : '直接记为「选择今晚醉酒，自己醉酒了」',
      icon: 'poison-drunk',
      badge: isEn ? '1-Click' : '一键写入',
      action: {
        kind: 'instant-snippet',
        buildSnippet: (actorToken) =>
          isEn
            ? `${actorToken} chose to be drunk tonight; ${actorToken} became drunk`
            : `${actorToken}选择今晚醉酒，${actorToken}醉酒了`,
      },
    })
    push({
      id: 'instant-self-sober',
      label: isEn ? 'Choose to stay Sober tonight' : '选择今晚保持清醒',
      hint: isEn
        ? 'Logs choosing to stay sober tonight'
        : '直接记为「选择今晚保持清醒」',
      icon: 'choose',
      badge: isEn ? '1-Click' : '一键写入',
      action: {
        kind: 'instant-snippet',
        buildSnippet: (actorToken) =>
          isEn
            ? `${actorToken} chose to stay sober tonight`
            : `${actorToken}选择今晚保持清醒`,
      },
    })
  }
  if (/猜测谁是[^。；;]{0,8}醉酒[^。；;]{0,6}玩家/.test(ability)) {
    push({
      id: 'choose-guess-drunk',
      label: isEn
        ? 'Choose 1 player (guess Drunk)'
        : '选择 1 名玩家（猜测醉酒玩家）',
      hint: isEn
        ? 'Auto-fills note "guessed Drunk"'
        : '直接点选猜测的玩家并预填「猜测为醉酒玩家」',
      icon: 'choose',
      badge: isEn ? 'Pre-filled' : '预填说明',
      action: {
        kind: 'choose-players',
        expectedCount: 1,
        defaultNote: isEn ? 'guessed Drunk' : '猜测为醉酒玩家',
      },
    })
  }

  // 4. First-night 2-players-1-role info (Washerwoman, Librarian, Investigator)
  if (
    /得知[^。；;]{0,8}(?:两名|2名)玩家[^。；;]{0,16}(?:和|与|及)[^。；;]{0,10}角色/.test(
      ability,
    )
  ) {
    const label = isEn
      ? /外来者/.test(ability)
        ? 'Learn 2 players, 1 is an Outsider'
        : /镇民/.test(ability)
          ? 'Learn 2 players, 1 is a Townsfolk'
          : /爪牙/.test(ability)
            ? 'Learn 2 players, 1 is a Minion'
            : /恶魔/.test(ability)
              ? 'Learn 2 players, 1 is the Demon'
              : 'Learn 2 players, 1 is a specific role'
      : /外来者/.test(ability)
        ? '得知两名玩家之一是某外来者'
        : /镇民/.test(ability)
          ? '得知两名玩家之一是某镇民'
          : /爪牙/.test(ability)
            ? '得知两名玩家之一是某爪牙'
            : /恶魔/.test(ability)
              ? '得知两名玩家之一是恶魔'
              : '得知两名玩家之一是某个角色'
    push({
      id: 'learn-two-players-role',
      label,
      hint: isEn
        ? 'Pick 2 players then pick the role; logs "learned: A and B — 1 is @Role"'
        : '连续点选 2 名玩家后直接选角色，自动生成「得知了：A和B之一是@角色」',
      icon: 'learn',
      badge: isEn ? 'Direct' : '直达',
      action: { kind: 'learn-two-players-role' },
    })
    if (/没有外来者/.test(ability)) {
      push({
        id: 'instant-no-outsiders',
        label: isEn ? 'Learn: No Outsiders in play' : '得知：场上没有外来者',
        hint: isEn
          ? 'Logs "learned: no Outsiders in play"'
          : '直接记为「得知了：场上没有外来者」',
        icon: 'learn',
        badge: isEn ? '1-Click' : '一键写入',
        action: {
          kind: 'instant-snippet',
          buildSnippet: (actorToken) =>
            isEn
              ? `${actorToken} learned: no Outsiders in play`
              : `${actorToken}得知了：场上没有外来者`,
        },
      })
    }
    if (/没有爪牙/.test(ability)) {
      push({
        id: 'instant-no-minions',
        label: isEn ? 'Learn: No Minions in play' : '得知：场上没有爪牙',
        hint: isEn
          ? 'Logs "learned: no Minions in play"'
          : '直接记为「得知了：场上没有爪牙」',
        icon: 'learn',
        badge: isEn ? '1-Click' : '一键写入',
        action: {
          kind: 'instant-snippet',
          buildSnippet: (actorToken) =>
            isEn
              ? `${actorToken} learned: no Minions in play`
              : `${actorToken}得知了：场上没有爪牙`,
        },
      })
    }
  }

  // 5. Undertaker / executed player's role info
  if (
    /(?:被处决|死于处决)[^。；;]{0,14}(?:玩家)?(?:的)?角色|得知[^。；;]{0,16}(?:被处决|死于处决)/.test(
      ability,
    )
  ) {
    const hasRecent = Boolean(ctx.recentExecutedPlayerId)
    push({
      id: 'learn-executed-role',
      label: isEn
        ? hasRecent
          ? 'Learn executed player’s role'
          : 'Learn a player’s role'
        : hasRecent
          ? '得知今日被处决玩家的角色'
          : '得知某名玩家是某个角色',
      hint: isEn
        ? hasRecent
          ? `Pre-linked "${ctx.recentExecutedPlayerName ?? 'executed player'}"; pick their role`
          : 'Pick the executed player and their role'
        : hasRecent
          ? `已自动关联「${ctx.recentExecutedPlayerName ?? '被处决玩家'}」，直接点选角色即可`
          : '点选被处决的玩家与对应角色',
      icon: 'learn',
      badge: isEn
        ? hasRecent
          ? 'Auto-linked'
          : 'Direct'
        : hasRecent
          ? '自动关联'
          : '直达',
      action: {
        kind: 'learn-player-is-role',
        prefillTargetPlayerId: ctx.recentExecutedPlayerId,
      },
    })
  }

  // 6. Numeric info roles (Chef, Empath, Clockmaker, Mathematician, Oracle, Juggler, etc.)
  const isDirectionRole = /顺时针|逆时针|哪一侧/.test(ability)
  const isChooseNumberPrompt = /选择一个数字/.test(ability)
  if (
    !seen.has('choose-then-number') &&
    !isDirectionRole &&
    !isChooseNumberPrompt &&
    (/得知[^。；;]{0,24}(?:多少|几名|几对|几个|几人|数字|距离|步)/.test(ability) ||
      (wikiCats?.has('获取信息') && /数字/.test(infoNote)))
  ) {
    const suggestedSuffix = inferNumberSuffix(ability, locale)
    push({
      id: 'learn-number',
      label: isEn ? 'Learn number (0 / 1 / 2…)' : '得知数字（0 / 1 / 2…）',
      hint: isEn
        ? suggestedSuffix
          ? `Pick a number; defaults to "learned a number: X" (or tap "${suggestedSuffix}")`
          : 'Pick a number; logs "learned a number: X"'
        : suggestedSuffix
          ? `直接选数字，默认记为「得知了一个数字：X」（也可点选「${suggestedSuffix}」）`
          : '直接选数字，记为「得知了一个数字：X」',
      icon: 'learn',
      badge: isEn ? 'Direct' : '直达',
      action: {
        kind: 'learn-number',
        suggestedSuffix,
      },
    })
  }

  // 6b. Direction / Faction-advantage instant snippets (Shugenja, Qintianjian, General)
  if (/顺时针[^。；;]{0,6}逆时针/.test(ability)) {
    push({
      id: 'instant-direction-cw',
      label: isEn ? 'Learn: Clockwise' : '得知：顺时针方向',
      hint: isEn
        ? 'Logs "learned: Clockwise"'
        : '直接记为「得知了：顺时针方向」',
      icon: 'learn',
      badge: isEn ? '1-Click' : '一键写入',
      action: {
        kind: 'instant-snippet',
        buildSnippet: (actorToken) =>
          isEn ? `${actorToken} learned: Clockwise` : `${actorToken}得知了：顺时针方向`,
      },
    })
    push({
      id: 'instant-direction-ccw',
      label: isEn ? 'Learn: Counter-clockwise' : '得知：逆时针方向',
      hint: isEn
        ? 'Logs "learned: Counter-clockwise"'
        : '直接记为「得知了：逆时针方向」',
      icon: 'learn',
      badge: isEn ? '1-Click' : '一键写入',
      action: {
        kind: 'instant-snippet',
        buildSnippet: (actorToken) =>
          isEn
            ? `${actorToken} learned: Counter-clockwise`
            : `${actorToken}得知了：逆时针方向`,
      },
    })
  } else if (/哪一侧/.test(ability)) {
    const sidePairs = isEn
      ? ([
          ['left', 'Left side'],
          ['right', 'Right side'],
          ['tie', 'Both sides equal'],
        ] as const)
      : ([
          ['left', '左侧'],
          ['right', '右侧'],
          ['tie', '两侧相同'],
        ] as const)
    for (const [key, label] of sidePairs) {
      push({
        id: `instant-side-${key}`,
        label: isEn ? `Learn: ${label}` : `得知：${label}`,
        hint: isEn ? `Logs "learned: ${label}"` : `直接记为「得知了：${label}」`,
        icon: 'learn',
        badge: isEn ? '1-Click' : '一键写入',
        action: {
          kind: 'instant-snippet',
          buildSnippet: (actorToken) =>
            isEn
              ? `${actorToken} learned: ${label}`
              : `${actorToken}得知了：${label}`,
        },
      })
    }
  } else if (/哪个阵营[^。；;]{0,8}优势/.test(ability)) {
    const advantagePairs = isEn
      ? ([
          ['good', 'Good is winning'],
          ['evil', 'Evil is winning'],
          ['even', 'Even'],
        ] as const)
      : ([
          ['good', '善良阵营占优'],
          ['evil', '邪恶阵营占优'],
          ['even', '双方均势'],
        ] as const)
    for (const [key, label] of advantagePairs) {
      push({
        id: `instant-advantage-${key}`,
        label: isEn ? `Learn: ${label}` : `得知：${label}`,
        hint: isEn ? `Logs "learned: ${label}"` : `直接记为「得知了：${label}」`,
        icon: 'learn',
        badge: isEn ? '1-Click' : '一键写入',
        action: {
          kind: 'instant-snippet',
          buildSnippet: (actorToken) =>
            isEn
              ? `${actorToken} learned: ${label}`
              : `${actorToken}得知了：${label}`,
        },
      })
    }
  }

  // 7. Yes/No info roles (Flowergirl, Town Crier, Artist, Seamstress, etc.)
  if (
    !seen.has('choose-then-yes-no') &&
    (/(?:得知[^。；;]{0,20}(?:是否|有没有)|是非问题|回答「是」或「否」|回复「是」或「否」)/.test(
      ability,
    ) ||
      (wikiCats?.has('获取信息') && /是或否/.test(infoNote)))
  ) {
    push({
      id: 'learn-yes-no',
      label: isEn ? 'Learn "Yes" or "No"' : '得知「是」或「否」',
      hint: isEn
        ? 'Tap "Yes" or "No" to log immediately'
        : '直接点选「是」或「否」写入记录',
      icon: 'learn',
      badge: isEn ? 'Direct' : '直达',
      action: { kind: 'learn-yes-no' },
    })
  }

  // 8. Learn a specific player's role (Grandmother, Evil Twin, Tixingguan, Harlot, Ravenkeeper)
  if (
    !seen.has('learn-two-players-role') &&
    !seen.has('learn-executed-role') &&
    !seen.has('choose-then-learn-role') &&
    (/得知[^。；;]{0,12}(?:一名|1名)[^。；;]{0,8}玩家[^。；;]{0,8}(?:和|与|及|及其)[^。；;]{0,6}角色/.test(
      ability,
    ) ||
      /互相知道对方(?:是)?什么角色/.test(ability) ||
      (/得知[^。；;]{0,20}(?:玩家(?:的)?角色(?!类型)|他的角色|她的角色)/.test(
        ability,
      ) &&
        !/下一名[^。；;]{0,8}玩家的角色/.test(ability)))
  ) {
    push({
      id: 'learn-player-is-role',
      label: isEn ? 'Learn a player’s role' : '得知某名玩家是某个角色',
      hint: isEn
        ? 'Pick the player then the role; logs "learned: Player is @Role"'
        : '依次点选玩家与角色，生成「得知了：玩家是@角色」',
      icon: 'learn',
      badge: isEn ? 'Direct' : '直达',
      action: { kind: 'learn-player-is-role' },
    })
  }

  // 9. Learn multiple players (Noble, Bounty Hunter, Balloonist, Sage, Choirboy, Knight, Steward, High Priestess, Dianxiaoer, etc.)
  const learnPlayersMatch = ability.match(
    /得知[^。；;]{0,10}(?:(?:一名|1名|两名|2名|三名|3名|哪些|所有)[^。；;]{0,18}玩家|(?:哪名玩家|谁)是恶魔)/,
  )
  if (
    !seen.has('learn-two-players-role') &&
    !seen.has('learn-player-is-role') &&
    !seen.has('learn-executed-role') &&
    !seen.has('learn-number') &&
    !seen.has('learn-yes-no') &&
    learnPlayersMatch &&
    !/玩家中[^。；;]{0,8}(?:数量|几)|玩家的角色(?!类型)/.test(ability)
  ) {
    const matched = learnPlayersMatch[0]
    const count = /(?:哪名玩家|谁)是恶魔/.test(matched)
      ? 1
      : parseChineseCount(matched)
    const semanticLabel = isEn
      ? /其中一名是[^。；;]{0,12}恶魔/.test(ability)
        ? 'Learn 2 players (1 is the Demon)'
        : /(?:哪名玩家|谁)是恶魔/.test(matched)
          ? 'Learn who the Demon is'
          : /角色类型不同/.test(ability)
            ? 'Learn 1 player (diff. character type)'
            : /得知[^。；;]{0,6}一名善良玩家/.test(ability) &&
                /得知[^。；;]{0,6}一名邪恶玩家/.test(ability)
              ? 'Learn 1 player (Good if day / Evil if night)'
              : /非恶魔/.test(matched)
                ? `Learn ${count ?? 2} non-Demon players`
                : /有且只有一名玩家是邪恶/.test(ability)
                  ? `Learn ${count ?? 3} players (1 is Evil)`
                  : /两名善良玩家[^；;]{0,20}醉酒/.test(ability)
                    ? `Learn ${count ?? 2} Good players (1 is Drunk)`
                    : /善良玩家/.test(matched)
                      ? `Learn ${count ?? 1} Good ${count === 1 || !count ? 'player' : 'players'}`
                      : /邪恶玩家/.test(matched)
                        ? `Learn ${count ?? 1} Evil ${count === 1 || !count ? 'player' : 'players'}`
                        : /交流的玩家/.test(ability)
                          ? 'Learn 1 player to talk to'
                          : count
                            ? `Learn ${count} ${count === 1 ? 'player' : 'players'}`
                            : 'Learn players'
      : /其中一名是[^。；;]{0,12}恶魔/.test(ability)
        ? '得知 2 名玩家（其中之一是恶魔）'
        : /(?:哪名玩家|谁)是恶魔/.test(matched)
          ? '得知 1 名恶魔玩家'
          : /角色类型不同/.test(ability)
            ? '得知 1 名玩家（角色类型不同）'
            : /得知[^。；;]{0,6}一名善良玩家/.test(ability) &&
                /得知[^。；;]{0,6}一名邪恶玩家/.test(ability)
              ? '得知 1 名玩家（日死善良 / 夜死邪恶）'
              : /非恶魔/.test(matched)
                ? `得知 ${count ?? 2} 名非恶魔玩家`
                : /有且只有一名玩家是邪恶/.test(ability)
                  ? `得知 ${count ?? 3} 名玩家（含 1 名邪恶）`
                  : /两名善良玩家[^；;]{0,20}醉酒/.test(ability)
                    ? `得知 ${count ?? 2} 名善良玩家（含 1 醉酒）`
                    : /善良玩家/.test(matched)
                      ? `得知 ${count ?? 1} 名善良玩家`
                      : /邪恶玩家/.test(matched)
                        ? `得知 ${count ?? 1} 名邪恶玩家`
                        : /交流的玩家/.test(ability)
                          ? '得知 1 名推荐交流玩家'
                          : count
                            ? `得知 ${count} 名玩家`
                            : '得知玩家（可多选）'
    push({
      id: 'learn-players',
      label: semanticLabel,
      hint: isEn ? 'Pick the target player(s)' : '直接进入目标玩家点选',
      icon: 'learn',
      badge: isEn ? 'Direct' : '直达',
      action: {
        kind: 'learn-players',
        expectedCount: count,
      },
    })
  }

  // 9b. Learn specific/in-play/bluff roles (Pixie, Godfather, King, Yinyangshi, Summoner, Fangshi, Gudiao)
  const learnRolesMatch = ability.match(
    /得知[^。；;]{0,16}(?:(?:哪些|一个|1个|两个|2个|三个|3个|对应数量的)?[^。；;]{0,10}(?:(?:在场|不在场|存活|善良|邪恶|外来者|镇民|爪牙)[^。；;]{0,8}角色|伪装)|顺时针[^。；;]{0,16}镇民玩家的角色)/,
  )
  const roleMatched = learnRolesMatch?.[0]
  const roleSentence = roleMatched
    ? ability.split(/[。；;]+/).find((s) => s.includes(roleMatched))
    : undefined
  const roleLearnedByOthersOnly = Boolean(
    roleSentence &&
      /(?:爪牙|恶魔|其他玩家|所有玩家)[^。；;]{0,12}得知/.test(roleSentence) &&
      !/你[^。；;]{0,4}得知/.test(roleSentence),
  )
  if (
    !seen.has('learn-two-players-role') &&
    !seen.has('learn-player-is-role') &&
    !seen.has('learn-executed-role') &&
    !seen.has('choose-then-learn-roles') &&
    !seen.has('choose-then-learn-role') &&
    learnRolesMatch &&
    roleMatched &&
    !roleLearnedByOthersOnly
  ) {
    const matched = roleMatched
    const roleTiming: WikiRoleTiming[] | undefined = roleSentence
      ? /^(?:在你的|在)?首个夜晚/.test(roleSentence.trim())
        ? ['first-night']
        : /在该数字对应的那一个夜晚/.test(roleSentence)
          ? ['every-night']
          : undefined
      : undefined
    const defaultNote = /镇民玩家的角色/.test(matched)
      ? undefined
      : isEn
        ? /伪装/.test(matched)
          ? 'Demon bluffs'
          : /有且只有两个角色在场/.test(ability)
            ? '2 of them in play'
            : /存活/.test(matched)
              ? 'in play & alive'
              : /在场|外来者/.test(ability)
                ? 'in play'
                : undefined
        : /伪装/.test(matched)
          ? '为恶魔伪装'
          : /有且只有两个角色在场/.test(ability)
            ? '其中有2个在场'
            : /存活/.test(matched)
              ? '在场存活'
              : /在场|外来者/.test(ability)
                ? '在场'
                : undefined
    const label = isEn
      ? /镇民玩家的角色/.test(matched)
        ? 'Learn next clockwise Townsfolk role'
        : /伪装/.test(matched)
          ? 'Learn 3 Demon bluffs'
          : /阴阳师|两个善良角色/.test(ability)
            ? 'Learn 2 Good & 2 Evil roles'
            : /外来者/.test(matched)
              ? 'Learn in-play Outsider roles'
              : /镇民/.test(matched)
                ? 'Learn in-play Townsfolk roles'
                : /存活/.test(matched)
                  ? 'Learn an alive in-play role'
                  : 'Learn in-play roles'
      : /镇民玩家的角色/.test(matched)
        ? '得知顺时针下一名镇民角色'
        : /伪装/.test(matched)
          ? '得知三个恶魔伪装角色'
          : /阴阳师|两个善良角色/.test(ability)
            ? '得知两个善良与两个邪恶角色'
            : /外来者/.test(matched)
              ? '得知在场外来者角色'
              : /镇民/.test(matched)
                ? '得知在场镇民角色'
                : /存活/.test(matched)
                  ? '得知一个在场存活角色'
                  : '得知在场角色'
    push({
      id: 'learn-roles',
      label,
      hint: isEn ? 'Pick one or more script roles' : '直接进入剧本角色多选',
      icon: 'learn',
      badge: isEn ? 'Direct' : '直达',
      ...(roleTiming ? { timingOverride: roleTiming } : {}),
      action: {
        kind: 'learn-roles',
        ...(defaultNote ? { defaultNote } : {}),
      },
    })
  }

  // 10. Learn alignment (Beggar, etc. — Village Idiot uses 2-step choose-then-learn-alignment)
  if (
    infoSubtypes?.has('阵营') &&
    !seen.has('learn-number') &&
    !seen.has('learn-yes-no') &&
    !seen.has('learn-players') &&
    !seen.has('choose-then-yes-no') &&
    !seen.has('choose-then-learn-alignment')
  ) {
    push({
      id: 'learn-alignment',
      label: isEn ? 'Learn alignment (Good / Evil)' : '得知阵营（善良 / 邪恶）',
      hint: isEn
        ? 'Pick the learned alignment (with optional player)'
        : '直接点选得知的阵营（可选对应玩家）',
      icon: 'learn',
      badge: isEn ? 'Direct' : '直达',
      action: { kind: 'learn-alignment' },
    })
  }

  // 11. Choose a role / gain ability (Philosopher, Courtier, Zhen, Engineer, Ojo, Alchemist)
  const abilityNoSetup = ability.replace(/\[[^\]]*\]/g, '')
  const chooseRoleSentence = ability
    .split(/[。；;]+/)
    .find(
      (s) =>
        /选择(?:一个|1个|两个|2个|某个|一名)?[^。；;，,：:]{0,8}(?:善良|邪恶|镇民|外来者|爪牙|恶魔|非恶魔|不在场)?角色/.test(
          s,
        ) &&
        !/选择变成/.test(s) &&
        !/(?:爪牙|恶魔|其他玩家)[^。；;]{0,12}(?:可以?|要)选择/.test(s),
    )
  const chooseRoleMatch = chooseRoleSentence?.match(
    /选择(?:一个|1个|两个|2个|某个|一名)?[^。；;，,：:]{0,8}(?:善良|邪恶|镇民|外来者|爪牙|恶魔|非恶魔|不在场)?角色/,
  )
  if (
    !hasChoosePlayerAndRole &&
    !seen.has('choose-then-learn-role') &&
    chooseRoleMatch &&
    !/玩家|了你|交换/.test(chooseRoleMatch[0])
  ) {
    const gainsAbility =
      Boolean(wikiCats?.has('获得能力')) || /获得[^。；;]{0,8}能力/.test(ability)
    const inPlayMatch = ability.match(
      /(?:如果|若)[^，,。]*?(?<!不)在场[，,：:]\s*([^。；;]+)/,
    )
    let inPlayFollowUp: ChooseRoleInPlayFollowUp | undefined
    let roleCondition: AbilityCondition | undefined
    if (inPlayMatch) {
      const outcome = inPlayMatch[1]!
      if (/中毒/.test(outcome) && /死亡/.test(outcome)) {
        inPlayFollowUp = 'holder-poison-and-death'
        roleCondition = {
          kind: 'role-in-play',
          label: isEn ? 'Chosen role is in play' : '所选角色在场',
        }
      } else if (/醉酒/.test(outcome)) {
        inPlayFollowUp = 'holder-drunk'
        roleCondition = {
          kind: 'role-in-play',
          label: isEn ? 'Chosen role is in play' : '所选角色在场',
        }
      }
    } else if (/选择(?:一个|1个)?[^。；;，,：:]{0,6}角色[：:]\s*他死亡/.test(ability)) {
      inPlayFollowUp = 'holder-death'
      roleCondition = {
        kind: 'role-in-play',
        label: isEn ? 'Chosen role is in play' : '所选角色在场',
      }
    }

    const label = isEn
      ? gainsAbility
        ? inPlayFollowUp === 'holder-drunk'
          ? 'Choose role (gain ability, drunk if in play)'
          : 'Choose role (& gain ability)'
        : inPlayFollowUp === 'holder-poison-and-death'
          ? 'Choose role (poison & die if in play)'
          : inPlayFollowUp === 'holder-death'
            ? 'Choose role (die if in play)'
            : inPlayFollowUp === 'holder-drunk'
              ? 'Choose role (drunk if in play)'
              : 'Choose role'
      : gainsAbility
        ? inPlayFollowUp === 'holder-drunk'
          ? '选择角色（获得能力，在场则醉酒）'
          : '选择角色（同步记获得能力）'
        : inPlayFollowUp === 'holder-poison-and-death'
          ? '选择角色（在场时中毒并死亡）'
          : inPlayFollowUp === 'holder-death'
            ? '选择角色（在场时同步记死亡）'
            : inPlayFollowUp === 'holder-drunk'
              ? '选择角色（在场时同步记醉酒）'
              : '选择角色'
    const hint = isEn
      ? gainsAbility
        ? inPlayFollowUp === 'holder-drunk'
          ? 'Logs gaining the role’s ability; if in play, auto-appends Drunk to the holder'
          : 'Logs "chose @Role and gained its ability"'
        : inPlayFollowUp === 'holder-poison-and-death'
          ? 'Auto-checks if chosen role is in play; if so, poisons & kills its holder'
          : inPlayFollowUp === 'holder-death'
            ? 'Auto-checks if chosen role is in play; if so, kills its holder'
            : inPlayFollowUp === 'holder-drunk'
              ? 'Auto-checks if chosen role is in play; if so, makes its holder drunk'
              : 'Pick a script role directly'
      : gainsAbility
        ? inPlayFollowUp === 'holder-drunk'
          ? '点选角色后自动记获得能力；若该角色当前在场，将自动追加对应玩家醉酒'
          : '点选角色后自动记为「选择了某角色，获得了该角色的能力」'
        : inPlayFollowUp === 'holder-poison-and-death'
          ? '自动判定该角色是否在场，在场时追加对应玩家中毒并死亡'
          : inPlayFollowUp === 'holder-death'
            ? '自动判定该角色是否在场，在场时追加对应玩家死亡'
            : inPlayFollowUp === 'holder-drunk'
              ? '自动判定该角色是否在场，在场时追加对应玩家醉酒'
              : '直接点选剧本角色'

    push({
      id: gainsAbility ? 'choose-role-gain-ability' : 'choose-role',
      label,
      hint,
      icon: gainsAbility
        ? 'gain-ability'
        : inPlayFollowUp === 'holder-poison-and-death' ||
            inPlayFollowUp === 'holder-death'
          ? 'death-revive'
          : inPlayFollowUp === 'holder-drunk'
            ? 'poison-drunk'
            : 'choose',
      badge: roleCondition
        ? isEn
          ? 'Conditional'
          : '条件生效'
        : gainsAbility
          ? isEn
            ? '2-Step Chain'
            : '二步串联'
          : isEn
            ? 'Direct'
            : '直达',
      action: {
        kind: 'choose-role',
        gainAbilityAfter: gainsAbility,
        ...(inPlayFollowUp ? { inPlayFollowUp } : {}),
        ...(roleCondition ? { condition: roleCondition } : {}),
      },
    })
  } else if (
    /(?:你(?:会|可能会|可以)?(?:在当晚)?获得(?:一个|该|这个|那个|他的|她的)?[^。；;]{0,10}能力|你拥有(?:一个|所有|上个)[^。；;]{0,14}能力)/.test(
      abilityNoSetup,
    ) &&
    !seen.has('choose-role-gain-ability')
  ) {
    push({
      id: 'gain-ability',
      label: isEn ? 'Gain ability' : '获得能力',
      hint: isEn ? 'Pick the role whose ability was gained' : '点选获得的对应角色能力',
      icon: 'gain-ability',
      badge: isEn ? 'Direct' : '直达',
      action: { kind: 'gain-ability' },
    })
  }

  // 12. Role / alignment change (Scarlet Woman, Snake Charmer, Goon, Cult Leader, Politician, etc.)
  if (
    !isFangGu &&
    !seen.has('choose-player-role-change') &&
    !seen.has('choose-conditional-swap') &&
    !seen.has('choose-conditional-transform') &&
    /(?:你(?:会|将|可能)?(?:立即)?(?:变成|变为|成为)|你(?:和|与)[^。；;]{0,6}交换角色|你(?:会|将)?转变为[^。；;]{0,18}阵营|你转变阵营)/.test(
      abilityNoSetup,
    )
  ) {
    push({
      id: 'role-change',
      label: isEn ? 'Role / alignment changed' : '角色/阵营发生变化',
      hint: isEn
        ? 'Log a role or alignment change for this player'
        : '快速变更当前玩家的角色或阵营',
      icon: 'role-change',
      badge: isEn ? 'Direct' : '直达',
      action: { kind: 'role-change' },
    })
  }

  // 13. Madness (Mutant, Pixie, Harpy, etc.)
  if (
    !seen.has('choose-player-role-mad') &&
    (wikiCats?.has('疯狂') || /疯狂/.test(ability))
  ) {
    push({
      id: 'mad',
      label: isEn ? 'Log madness' : '记录疯狂',
      hint: isEn
        ? 'Log madness status or what the player is mad about'
        : '快速记录疯狂状态或疯狂内容',
      icon: 'mad',
      badge: isEn ? 'Direct' : '直达',
      action: { kind: 'mad' },
    })
  }

  // 14. Structured Visit Storyteller (replaces empty 1-click visit shortcut)
  if (
    (wikiCats?.has('拜访说书人') || /拜访说书人/.test(ability)) &&
    !seen.has('learn-yes-no') &&
    !seen.has('choose-then-death') &&
    !/(?:恶魔|爪牙|其他玩家)[^。；;]{0,8}拜访说书人/.test(ability)
  ) {
    push(
      makeCuratedActionSuggestion({
        id: 'fallback-visit-storyteller',
        label: isEn ? 'Visit Storyteller & record info' : '拜访说书人并记录得知内容',
        hint: isEn
          ? 'Structured daytime visit log with learned info'
          : '直接填写拜访说书人得知的信息或结果',
        badge: isEn ? 'Day · Visit' : '白天 · 拜访',
        icon: 'learn',
        timingOverride: ['day'],
        worksWhileDeadOverride: false,
        template: isEn
          ? '{actor} visited the Storyteller and learned: {text:Info or result}'
          : '{actor}拜访了说书人，得知：{text:得知的信息或结果}',
      }),
    )
  }

  // 15. Distilled homebrew patterns: forced execution (with survival branch), strict team-loses, endgame swap, cognitive override, target lose ability
  if (
    /(?:立即|立刻)?被处决|处决该玩家|立即处决/.test(ability) &&
    !/^(?:如果|若|当)?你(?:被处决|死于处决)/.test(ability.trim()) &&
    !seen.has('fallback-forced-execution')
  ) {
    push(
      makeCuratedActionSuggestion({
        id: 'fallback-forced-execution',
        label: isEn ? 'Immediate execution (with survival branch)' : '触发立即处决（含免死分支）',
        hint: isEn
          ? 'Supports both executed-and-died and survived-execution'
          : '支持「死于处决」与「被处决但免于死亡」双分支',
        badge: isEn ? 'Execution' : '强制处决',
        icon: 'death-revive',
        template: isEn
          ? '{actor} triggered an immediate execution on {target:Executed player}'
          : '{actor}触发能力，立即处决{target:被处决玩家}',
        steps: [
          {
            kind: 'template',
            id: 'fallback-exec-target',
            title: isEn ? 'Executed player' : '被处决玩家',
            template: isEn
              ? '{actor} triggered an immediate execution on {target:Executed player}'
              : '{actor}触发能力，立即处决{target:被处决玩家}',
          },
          {
            kind: 'branch',
            id: 'fallback-exec-outcome',
            title: isEn ? 'Execution outcome' : '处决结果',
            prompt: isEn ? 'Did the executed player die?' : '选择被处决玩家是否死亡',
            branches: [
              {
                id: 'exec-die',
                label: isEn ? 'Executed and died' : '死于处决（同步记死亡）',
                template: isEn ? '{target} was executed and died' : '{target}死于处决',
                statusEffect: { target: 'target', kind: 'dead' },
              },
              {
                id: 'exec-survive',
                label: isEn ? 'Executed, but did not die' : '被处决，但免于死亡',
                template: isEn
                  ? '{target} was executed, but did not die'
                  : '{target}被处决，但免于死亡',
              },
            ],
          },
        ],
      }),
    )
  }

  if (
    /你的阵营落败|所在阵营落败/.test(ability) &&
    !seen.has('choose-conditional-lose')
  ) {
    const isEvil = ctx.actorAlignment === 'evil'
    const goodLoses = {
      id: 'good-loses',
      label: isEn ? 'Good team loses' : '善良阵营落败',
      template: isEn ? 'Due to {actor}, Good team loses' : '因{actor}能力，善良阵营落败',
    }
    const evilLoses = {
      id: 'evil-loses',
      label: isEn ? 'Evil team loses' : '邪恶阵营落败',
      template: isEn ? 'Due to {actor}, Evil team loses' : '因{actor}能力，邪恶阵营落败',
    }
    push(
      makeCuratedActionSuggestion({
        id: 'fallback-team-loses',
        label: isEn ? 'Team loses (by current alignment)' : '所在阵营落败（按当前阵营）',
        hint: isEn
          ? 'Records only the losing team without assuming the opposing team wins'
          : '严格只记录落败方，不擅自附带对方阵营获胜',
        badge: isEn ? 'Alignment' : '阵营结局',
        icon: 'choose',
        template: (isEvil ? evilLoses : goodLoses).template,
        steps: [
          {
            kind: 'branch',
            id: 'fallback-lose-team',
            title: isEn ? 'Losing team' : '落败阵营',
            prompt: isEn ? 'Select the losing team' : '选择当前落败阵营',
            branches: isEvil ? [evilLoses, goodLoses] : [goodLoses, evilLoses],
          },
        ],
      }),
    )
  }

  if (/胜负结果[^。；;]{0,8}对调|对调胜负/.test(ability)) {
    push(
      makeCuratedActionSuggestion({
        id: 'fallback-invert-outcome',
        label: isEn ? 'Invert win/loss outcome' : '终局对调胜负结果',
        hint: isEn
          ? 'Works even if dead and stays primary during the End phase'
          : '死后仍生效且终局阶段保持主推',
        badge: isEn ? 'Endgame' : '终局判定',
        icon: 'role-change',
        timingOverride: ['passive'],
        worksWhileDeadOverride: true,
        allowInEndPhase: true,
        template: isEn
          ? 'Evil would have won, but {actor} inverted the outcome; Good team wins'
          : '原应邪恶阵营获胜，因{actor}能力对调胜负，最终善良阵营获胜',
        steps: [
          {
            kind: 'branch',
            id: 'fallback-invert-branch',
            title: isEn ? 'Inverted outcome' : '对调结果',
            prompt: isEn ? 'Choose which team originally won' : '选择原本获胜的阵营',
            branches: [
              {
                id: 'evil-to-good',
                label: isEn ? 'Evil would win → Good wins' : '原邪恶胜 → 善良阵营获胜',
                template: isEn
                  ? 'Evil would have won, but {actor} inverted the outcome; Good team wins'
                  : '原应邪恶阵营获胜，因{actor}能力对调胜负，最终善良阵营获胜',
              },
              {
                id: 'good-to-evil',
                label: isEn ? 'Good would win → Evil wins' : '原善良胜 → 邪恶阵营获胜',
                template: isEn
                  ? 'Good would have won, but {actor} inverted the outcome; Evil team wins'
                  : '原应善良阵营获胜，因{actor}能力对调胜负，最终邪恶阵营获胜',
              },
            ],
          },
        ],
      }),
    )
  }

  if (/你以为你是一个?[^。；;]{0,12}(?:角色|镇民|外来者|爪牙|恶魔)/.test(ability)) {
    const safeRoleName = isEn ? 'this role' : role.name || '该角色'
    push(
      makeCuratedActionSuggestion({
        id: 'fallback-cognitive-override',
        label: isEn ? 'Setup: cognitive override' : '开局认知覆盖（以为自己是某角色）',
        hint: isEn
          ? 'Sets perceived role while keeping true identity'
          : '设置表里角色并联动圆桌认知覆盖',
        badge: isEn ? 'Setup' : '开局认知',
        icon: 'role-change',
        timingOverride: ['setup'],
        template: isEn
          ? '{actor} thinks they are {role:Perceived character}'
          : `{actor}现在是@${safeRoleName}（以为自己是{role:以为的角色}）`,
      }),
    )
  }

  if (
    /(?:使|令|让)[^。；;]{0,14}失去(?:自身)?能力|能力描述修改为[“"「]?你没有能力/.test(
      ability,
    ) &&
    !seen.has('choose-conditional-preacher')
  ) {
    push(
      makeCuratedActionSuggestion({
        id: 'fallback-target-lose-ability',
        label: isEn ? 'Target loses own ability' : '使目标失去自身能力',
        hint: isEn
          ? 'Marks the target player as having lost their own ability'
          : '自动联动目标玩家标记「失能」',
        badge: isEn ? 'Ability Loss' : '目标失能',
        icon: 'role-change',
        template: isEn
          ? 'Due to {actor}, {target:Player} lost their own ability'
          : '因{actor}能力，{target:失去能力的玩家}失去了自身能力',
      }),
    )
  }

  return finalizeAbilitySuggestionReport({
    suggestions,
    customList,
    mechanics,
    ctx,
    locale,
    impairment,
    jinxes,
    wikiEntry,
    abilityText: displayAbilityText || ability,
  })
}

/**
 * Infer combined ability quick recommendations for a player's primary role AND
 * any chronologically gained script role abilities (e.g. Philosopher / Cannibal / Boffin).
 */
export function inferPlayerAbilitySuggestionReport(
  primaryRole: Pick<RoleDef, 'id' | 'name' | 'ability' | 'raw'> | undefined,
  gainedRoles: readonly Pick<RoleDef, 'id' | 'name' | 'ability' | 'raw'>[],
  ctx: AbilitySuggestionContext = {},
): AbilitySuggestionReport {
  const locale: AppLocale = ctx.locale ?? getCurrentLocale()
  const primaryUsedOverride =
    primaryRole && ctx.usedOnceByRoleId?.has(primaryRole.id)
      ? ctx.usedOnceByRoleId.get(primaryRole.id)
      : ctx.alreadyUsedOnceAbility
  const base = inferAbilitySuggestionReport(primaryRole, {
    ...ctx,
    alreadyUsedOnceAbility: primaryUsedOverride,
  })
  const focusRoleId = ctx.focusRoleId
  const tagPrimary = (s: AbilitySuggestion): AbilitySuggestion => ({
    ...s,
    sourceRoleId: primaryRole?.id,
    ...(focusRoleId && primaryRole?.id === focusRoleId
      ? { isFocusedSlot: true }
      : {}),
  })
  if (gainedRoles.length === 0) {
    const primarySuggestions = base.primarySuggestions.map(tagPrimary)
    const secondarySuggestions = base.secondarySuggestions.map(tagPrimary)
    return {
      ...base,
      primarySuggestions,
      secondarySuggestions,
      suggestions: [...primarySuggestions, ...secondarySuggestions],
    }
  }

  const seenRoleIds = new Set<string>()
  if (primaryRole?.id) seenRoleIds.add(primaryRole.id)

  const primaryList: AbilitySuggestion[] = base.primarySuggestions.map(tagPrimary)
  const secondaryList: AbilitySuggestion[] = base.secondarySuggestions.map(tagPrimary)
  const jinxList: WikiJinxEntry[] = [...(base.jinxes ?? [])]
  const seenJinx = new Set(
    jinxList.map((j) => `${j.roleAName}:${j.roleBName}:${j.rule}`),
  )
  const gainedAbilitySummaries: Array<{
    roleId: string
    roleName: string
    abilityText: string
  }> = []
  let source = base.source
  let wikiEntry = base.wikiEntry

  for (const gainedRole of gainedRoles) {
    if (!gainedRole || seenRoleIds.has(gainedRole.id)) continue
    seenRoleIds.add(gainedRole.id)

    const localizedGainedName = localizeRoleName(
      { id: gainedRole.id, name: gainedRole.name },
      locale,
    )
    const gainedUsedOnce = ctx.usedOnceByRoleId?.has(gainedRole.id)
      ? ctx.usedOnceByRoleId.get(gainedRole.id)
      : undefined
    const subReport = inferAbilitySuggestionReport(gainedRole, {
      ...ctx,
      alreadyUsedOnceAbility: gainedUsedOnce,
    })
    if (subReport.suggestions.length > 0 || subReport.abilityText) {
      gainedAbilitySummaries.push({
        roleId: gainedRole.id,
        roleName: localizedGainedName,
        abilityText: subReport.abilityText,
      })
    }
    if (!wikiEntry && subReport.wikiEntry) {
      wikiEntry = subReport.wikiEntry
    }
    if (source === 'none' && subReport.source !== 'none') {
      source = subReport.source
    }
    for (const j of subReport.jinxes ?? []) {
      const key = `${j.roleAName}:${j.roleBName}:${j.rule}`
      if (!seenJinx.has(key)) {
        seenJinx.add(key)
        jinxList.push(j)
      }
    }

    const isFocused = Boolean(focusRoleId && gainedRole.id === focusRoleId)
    for (const s of subReport.primarySuggestions) {
      primaryList.push({
        ...s,
        id: `gained:${gainedRole.id}:${s.id}`,
        sourceRoleId: gainedRole.id,
        sourceRoleName: localizedGainedName,
        ...(isFocused ? { isFocusedSlot: true } : {}),
      })
    }
    for (const s of subReport.secondarySuggestions) {
      secondaryList.push({
        ...s,
        id: `gained:${gainedRole.id}:${s.id}`,
        sourceRoleId: gainedRole.id,
        sourceRoleName: localizedGainedName,
        ...(isFocused ? { isFocusedSlot: true } : {}),
      })
    }
  }

  if (focusRoleId) {
    primaryList.sort(
      (a, b) => (b.isFocusedSlot ? 1 : 0) - (a.isFocusedSlot ? 1 : 0),
    )
    secondaryList.sort(
      (a, b) => (b.isFocusedSlot ? 1 : 0) - (a.isFocusedSlot ? 1 : 0),
    )
    gainedAbilitySummaries.sort(
      (a, b) =>
        (b.roleId === focusRoleId ? 1 : 0) - (a.roleId === focusRoleId ? 1 : 0),
    )
  }

  return {
    ...base,
    wikiEntry,
    source,
    primarySuggestions: primaryList,
    secondarySuggestions: secondaryList,
    suggestions: [...primaryList, ...secondaryList],
    ...(jinxList.length > 0 ? { jinxes: jinxList } : {}),
    ...(gainedAbilitySummaries.length > 0 ? { gainedAbilitySummaries } : {}),
  }
}

/**
 * Convenience wrapper returning only the suggestion array.
 */
export function inferAbilitySuggestions(
  role: Pick<RoleDef, 'id' | 'name' | 'ability' | 'raw'> | undefined,
  ctx: AbilitySuggestionContext = {},
): AbilitySuggestion[] {
  return inferAbilitySuggestionReport(role, ctx).suggestions
}
