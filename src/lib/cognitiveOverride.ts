import type { Player, RoleDef } from '@/domain'

/**
 * All Blood on the Clocktower cognitive-override roles (酒鬼 / 疯子 / 提线木偶 / etc.)
 * share this phrase in their Chinese ability text.
 */
export const COGNITIVE_OVERRIDE_ABILITY_KEYWORD = '你以为'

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

/** Detect whether a role is a cognitive-override character by matching「你以为」in its ability text. */
export function isCognitiveOverrideRole(
  role: Pick<RoleDef, 'ability' | 'raw'>,
): boolean {
  return readRoleAbilityText(role).includes(COGNITIVE_OVERRIDE_ABILITY_KEYWORD)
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
): ResolvedSeatRoles {
  const lookup = (id?: string): RoleDef | undefined => {
    if (!id) return undefined
    if (roles instanceof Map) return roles.get(id)
    return (roles as readonly RoleDef[]).find((r) => r.id === id)
  }

  const mainRole = lookup(player.roleId)
  const overrideRole = lookup(player.cognitiveOverrideRoleId)
  const trueRole = overrideRole ?? mainRole

  let seatRoleLabel = '未指派'
  let mentionRoleLabel: string | undefined

  if (mainRole && overrideRole) {
    if (mainRole.id === overrideRole.id) {
      seatRoleLabel = mainRole.name
      mentionRoleLabel = mainRole.name
    } else {
      seatRoleLabel = `${mainRole.name}（${overrideRole.name}）`
      mentionRoleLabel = `${mainRole.name}/${overrideRole.name}`
    }
  } else if (mainRole) {
    seatRoleLabel = mainRole.name
    mentionRoleLabel = mainRole.name
  } else if (overrideRole) {
    seatRoleLabel = `${overrideRole.name}（待选认知）`
    mentionRoleLabel = overrideRole.name
  }

  return {
    mainRole,
    overrideRole,
    trueRole,
    seatRoleLabel,
    mentionRoleLabel,
  }
}
