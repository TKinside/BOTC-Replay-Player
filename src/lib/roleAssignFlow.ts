import type { Player, RoleDef } from '@/domain'
import { getRoleMentionSearchNames } from '@/lib/roleLocalization'

export const ROLE_FACTION_DISPLAY_ORDER = [
  'townsfolk',
  'outsider',
  'minion',
  'demon',
  'traveler',
  'fabled',
  'loric',
  'unknown',
] as const

/** Filter script roles by name (ZH/EN) or id (case-insensitive). */
export function filterRolesByQuery(
  roles: readonly RoleDef[],
  query: string,
): RoleDef[] {
  const q = query.trim().toLowerCase()
  if (!q) return roles.slice()
  return roles.filter((role) => {
    if (role.id.toLowerCase().includes(q)) return true
    return getRoleMentionSearchNames(role).some((name) =>
      name.toLowerCase().includes(q),
    )
  })
}

/** Group roles into display faction sections in canonical Blood on the Clocktower order. */
export function groupRolesByFaction(
  roles: readonly RoleDef[],
): [string, RoleDef[]][] {
  const map = new Map<string, RoleDef[]>()
  for (const role of roles) {
    const list = map.get(role.faction) ?? []
    list.push(role)
    map.set(role.faction, list)
  }
  return ROLE_FACTION_DISPLAY_ORDER.filter((f) => map.has(f)).map(
    (f) => [f, map.get(f)!] as [string, RoleDef[]],
  )
}

/**
 * Flatten grouped roles in exact visual grid order so Tab cycling matches
 * the left-to-right, top-to-bottom order shown on screen.
 */
export function flattenGroupedRoles(
  grouped: readonly [string, RoleDef[]][],
): RoleDef[] {
  const out: RoleDef[] = []
  for (const [, list] of grouped) {
    out.push(...list)
  }
  return out
}

/** Cycle active match index forward (Tab) or backward (Shift+Tab) with wrap-around. */
export function cycleMatchIndex(
  currentIndex: number,
  total: number,
  direction: 'next' | 'prev' = 'next',
): number {
  if (total <= 0) return -1
  const safeCurrent =
    currentIndex >= 0 && currentIndex < total ? currentIndex : 0
  if (direction === 'prev') {
    return (safeCurrent - 1 + total) % total
  }
  return (safeCurrent + 1) % total
}

/**
 * Determine whether assigning a role should auto-close (or advance to the next
 * seat in batch mode).
 * - Standard mode: always auto-closes/advances as soon as a role is assigned.
 * - Cognitive-override mode: auto-closes/advances once BOTH the perceived main
 *   role and the cognitive-override badge role are selected.
 */
export function shouldAutoCloseAfterRoleAssign(input: {
  isCognitiveOverride: boolean
  nextRoleId?: string
  nextOverrideRoleId?: string
}): boolean {
  if (!input.isCognitiveOverride) {
    return Boolean(input.nextRoleId)
  }
  return Boolean(input.nextRoleId && input.nextOverrideRoleId)
}

/** Check whether a player seat already has a main role assigned. */
export function isPlayerRoleAssigned(
  player: Pick<Player, 'roleId'>,
): boolean {
  return Boolean(player.roleId && player.roleId.trim().length > 0)
}

/** Count how many players in the match do not yet have a role assigned. */
export function countUnassignedPlayers(
  players: readonly Pick<Player, 'roleId'>[],
): number {
  return players.filter((p) => !isPlayerRoleAssigned(p)).length
}

/**
 * Find the next unassigned player in seat order for batch role assignment.
 * - Starts from Seat 1 (`seatIndex === 0`) when `afterSeatIndex` is omitted.
 * - Searches seats after `afterSeatIndex` first, then wraps around from Seat 1
 *   so skipped seats are revisited before finishing.
 * - Returns `undefined` when all players have been assigned roles.
 */
export function findNextUnassignedPlayer<
  T extends Pick<Player, 'id' | 'seatIndex' | 'roleId'>,
>(
  players: readonly T[],
  options?: {
    afterSeatIndex?: number
    excludePlayerId?: string
  },
): T | undefined {
  const sorted = players.slice().sort((a, b) => a.seatIndex - b.seatIndex)
  const unassigned = sorted.filter(
    (p) =>
      p.id !== options?.excludePlayerId && !isPlayerRoleAssigned(p),
  )
  if (unassigned.length === 0) return undefined

  if (typeof options?.afterSeatIndex === 'number') {
    const after = unassigned.find(
      (p) => p.seatIndex > options.afterSeatIndex!,
    )
    if (after) return after
  }
  return unassigned[0]
}

export interface RoleSearchFocusCapabilities {
  /** Matches `(hover: hover) and (pointer: fine)`. */
  hasFineHoverPointer: boolean
  /** Matches `(pointer: coarse)`. */
  hasCoarsePointer: boolean
}

/**
 * Decide whether opening PlayerEditor (or selecting a cognitive-override role)
 * should automatically focus the role search input.
 * Only desktop-like fine hover pointers auto-focus; touch/coarse pointers stay
 * unfocused so mobile virtual keyboards do not cover the role list.
 */
export function shouldAutoFocusRoleSearch(
  capabilities: RoleSearchFocusCapabilities,
): boolean {
  return capabilities.hasFineHoverPointer && !capabilities.hasCoarsePointer
}

/**
 * Decide whether the Enter/Tab shortcut hint and first-match ring highlight
 * should be shown in the role list.
 * Visible only while the search input is focused or contains a non-empty query.
 */
export function shouldShowRoleSearchKeyboardGuide(input: {
  isSearchFocused: boolean
  roleQuery: string
}): boolean {
  return input.isSearchFocused || input.roleQuery.trim().length > 0
}
