import type { Player, RoleDef } from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import { localizeRoleDef, localizeRoleName } from './roleLocalization'

/**
 * All Blood on the Clocktower cognitive-override roles (酒鬼 / 疯子 / 提线木偶 / etc.)
 * share this phrase in their Chinese or English ability text.
 */
export const COGNITIVE_OVERRIDE_ABILITY_KEYWORD = '你以为'
export const COGNITIVE_OVERRIDE_EN_RE = /\byou think you are\b/i
const OFFICIAL_COGNITIVE_OVERRIDE_IDS = new Set([
  'drunk',
  'lunatic',
  'marionette',
])

/** Read the role ability string from either the normalized field or raw Script JSON. */
export function readRoleAbilityText(
  role: Pick<RoleDef, 'ability' | 'raw'>,
): string {
  if (typeof role.ability === 'string' && role.ability.length > 0) {
    return role.ability
  }
  const rawAbility = role.raw?.ability
  return typeof rawAbility === 'string' ? rawAbility : ''
}

/** Detect whether a role is a cognitive-override character by matching Chinese/English ability text or known IDs. */
export function isCognitiveOverrideRole(
  role: Pick<RoleDef, 'ability' | 'raw'> & { id?: string },
): boolean {
  const ability = readRoleAbilityText(role)
  if (
    ability.includes(COGNITIVE_OVERRIDE_ABILITY_KEYWORD) ||
    COGNITIVE_OVERRIDE_EN_RE.test(ability)
  ) {
    return true
  }
  if (role.id) {
    const clean = role.id.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
    if (OFFICIAL_COGNITIVE_OVERRIDE_IDS.has(clean)) return true
  }
  return false
}

/** Return all cognitive-override roles in the script JSON, preserving script order. */
export function listCognitiveOverrideRoles(
  roles: readonly RoleDef[],
): RoleDef[] {
  return roles.filter((role) => isCognitiveOverrideRole(role))
}

export interface ResolvedSeatRoles {
  /** Role displayed on the main parchment disc (perceived role when cognitive-override is active). */
  mainRole?: RoleDef
  /** Cognitive-override actual role displayed in the bottom-right medallion badge. */
  overrideRole?: RoleDef
  /** True role for alignment/faction calculation (`overrideRole ?? mainRole`). */
  trueRole?: RoleDef
  /** Compact role label for round table & status cards. */
  seatRoleLabel: string
  /** Role name summary inside player mentions (`图书管理员/酒鬼`). */
  mentionRoleLabel?: string
}

/** Resolve main disc role, corner-badge override role, true faction role, and labels for a seat. */
export function resolveSeatRoles(
  player: Pick<Player, 'roleId' | 'cognitiveOverrideRoleId'>,
  roles: readonly RoleDef[] | ReadonlyMap<string, RoleDef>,
  locale?: AppLocale,
): ResolvedSeatRoles {
  const lng = locale ?? getCurrentLocale()
  const lookup = (id?: string): RoleDef | undefined => {
    if (!id) return undefined
    const raw =
      roles instanceof Map
        ? roles.get(id)
        : (roles as readonly RoleDef[]).find((r) => r.id === id)
    return raw ? localizeRoleDef(raw, lng) : undefined
  }

  const mainRole = lookup(player.roleId)
  const overrideRole = lookup(player.cognitiveOverrideRoleId)
  const trueRole = overrideRole ?? mainRole

  let seatRoleLabel = lng === 'en' ? 'Unassigned' : '未指派'
  let mentionRoleLabel: string | undefined

  if (mainRole && overrideRole) {
    const mainName = localizeRoleName(mainRole, lng)
    const overrideName = localizeRoleName(overrideRole, lng)
    if (mainRole.id === overrideRole.id) {
      seatRoleLabel = mainName
      mentionRoleLabel = mainName
    } else {
      seatRoleLabel =
        lng === 'en'
          ? `${mainName} (${overrideName})`
          : `${mainName}（${overrideName}）`
      mentionRoleLabel = `${mainName}/${overrideName}`
    }
  } else if (mainRole) {
    const mainName = localizeRoleName(mainRole, lng)
    seatRoleLabel = mainName
    mentionRoleLabel = mainName
  } else if (overrideRole) {
    const overrideName = localizeRoleName(overrideRole, lng)
    seatRoleLabel =
      lng === 'en'
        ? `${overrideName} (Perceived TBD)`
        : `${overrideName}（待选认知）`
    mentionRoleLabel = overrideName
  }

  return {
    mainRole,
    overrideRole,
    trueRole,
    seatRoleLabel,
    mentionRoleLabel,
  }
}
