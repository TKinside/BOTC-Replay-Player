import type { Player, RoleDef } from '@/domain'
import { cleanRoleId } from '@/adapters/script/normalize'
import { officialRoleLibrary } from '@/adapters/script/officialRoleLibrary'
import { resolveSeatRoles } from './cognitiveOverride'

export interface RoleNightOrder {
  firstNight?: number
  otherNight?: number
}

export interface SeatNightOrderRank {
  /** 1-based rank on First Night among players on the table (smaller acts earlier). */
  firstNightRank?: number
  /** 1-based rank on Other Nights among players on the table (smaller acts earlier). */
  otherNightRank?: number
}

export interface TableNightOrderResult {
  byPlayerId: Map<string, SeatNightOrderRank>
  hasAnyFirstNight: boolean
  hasAnyOtherNight: boolean
}

/** Parse a positive finite night-order value (`> 0`). Returns undefined for 0/empty/invalid. */
export function parseNightOrderNumber(value: unknown): number | undefined {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : undefined
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return undefined
    const parsed = Number(trimmed)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined
  }
  return undefined
}

function buildMetaOrderIndex(list: unknown): Map<string, number> {
  const map = new Map<string, number>()
  if (!Array.isArray(list)) return map
  let order = 1
  for (const item of list) {
    if (typeof item !== 'string') continue
    const id = cleanRoleId(item)
    if (id && !map.has(id)) {
      map.set(id, order)
    }
    order += 1
  }
  return map
}

/**
 * Resolve a single role's numeric firstNight / otherNight values from:
 * 1. Normalized RoleDef fields (`firstNight`, `otherNight`)
 * 2. Raw Script JSON fields (`raw.firstNight`, `raw.otherNight`) — supports previously saved matches
 * 3. Script `_meta.firstNight` / `_meta.otherNight` role-id order arrays
 * 4. Built-in official role library fallback (for string-only official scripts)
 */
export function resolveRoleNightOrder(
  role: Pick<RoleDef, 'id' | 'firstNight' | 'otherNight' | 'raw'>,
  metaFirstIndex?: ReadonlyMap<string, number>,
  metaOtherIndex?: ReadonlyMap<string, number>,
): RoleNightOrder {
  const rawFirst = role.raw ? parseNightOrderNumber(role.raw.firstNight) : undefined
  const rawOther = role.raw ? parseNightOrderNumber(role.raw.otherNight) : undefined

  const directFirst = parseNightOrderNumber(role.firstNight) ?? rawFirst
  const directOther = parseNightOrderNumber(role.otherNight) ?? rawOther

  const cleanId = cleanRoleId(role.id)
  const fromMetaFirst = cleanId ? metaFirstIndex?.get(cleanId) : undefined
  const fromMetaOther = cleanId ? metaOtherIndex?.get(cleanId) : undefined

  const hasExplicitRawFirst = role.raw !== undefined && 'firstNight' in role.raw
  const hasExplicitRawOther = role.raw !== undefined && 'otherNight' in role.raw
  const official = cleanId ? officialRoleLibrary.getRoleSync(cleanId) : undefined

  const firstNight =
    directFirst ??
    fromMetaFirst ??
    (!hasExplicitRawFirst ? parseNightOrderNumber(official?.firstNight) : undefined)

  const otherNight =
    directOther ??
    fromMetaOther ??
    (!hasExplicitRawOther ? parseNightOrderNumber(official?.otherNight) : undefined)

  return { firstNight, otherNight }
}

/**
 * Compute 1-based First Night and Other Night action rankings for every player
 * currently on the table.
 *
 * - Smaller numeric order acts earlier -> Rank 1, 2, 3...
 * - Ties (identical numeric order) share the same dense rank.
 * - For cognitive-override seats (e.g. 酒鬼以为自己是图书管理员), if the
 *   actual override role has its own night order (e.g. 疯子) it is used;
 *   otherwise the perceived role's night order is used so the storyteller
 *   sees when that player wakes.
 */
export function computeTableNightOrderRanks(
  players: readonly Pick<Player, 'id' | 'roleId' | 'cognitiveOverrideRoleId'>[],
  roles: readonly RoleDef[],
  scriptMeta?: Record<string, unknown>,
): TableNightOrderResult {
  const roleById = new Map(roles.map((r) => [r.id, r]))
  const metaFirstIndex = buildMetaOrderIndex(scriptMeta?.firstNight)
  const metaOtherIndex = buildMetaOrderIndex(scriptMeta?.otherNight)

  const orderCache = new Map<string, RoleNightOrder>()
  const getOrder = (role: RoleDef | undefined): RoleNightOrder => {
    if (!role) return {}
    const cached = orderCache.get(role.id)
    if (cached) return cached
    const resolved = resolveRoleNightOrder(role, metaFirstIndex, metaOtherIndex)
    orderCache.set(role.id, resolved)
    return resolved
  }

  const playerRawOrders = new Map<string, RoleNightOrder>()
  const firstValues = new Set<number>()
  const otherValues = new Set<number>()

  for (const player of players) {
    const { mainRole, overrideRole } = resolveSeatRoles(player, roleById)
    const overrideOrder = getOrder(overrideRole)
    const mainOrder = getOrder(mainRole)
    const firstNight = overrideOrder.firstNight ?? mainOrder.firstNight
    const otherNight = overrideOrder.otherNight ?? mainOrder.otherNight
    playerRawOrders.set(player.id, { firstNight, otherNight })
    if (firstNight !== undefined) firstValues.add(firstNight)
    if (otherNight !== undefined) otherValues.add(otherNight)
  }

  const sortedFirst = [...firstValues].sort((a, b) => a - b)
  const sortedOther = [...otherValues].sort((a, b) => a - b)
  const firstRankByValue = new Map(sortedFirst.map((val, idx) => [val, idx + 1]))
  const otherRankByValue = new Map(sortedOther.map((val, idx) => [val, idx + 1]))

  const byPlayerId = new Map<string, SeatNightOrderRank>()
  for (const player of players) {
    const raw = playerRawOrders.get(player.id)
    byPlayerId.set(player.id, {
      firstNightRank:
        raw?.firstNight !== undefined
          ? firstRankByValue.get(raw.firstNight)
          : undefined,
      otherNightRank:
        raw?.otherNight !== undefined
          ? otherRankByValue.get(raw.otherNight)
          : undefined,
    })
  }

  return {
    byPlayerId,
    hasAnyFirstNight: sortedFirst.length > 0,
    hasAnyOtherNight: sortedOther.length > 0,
  }
}

export type NightOrderKind = 'first' | 'other'

export interface OrderedNightActor<TPlayer extends Pick<Player, 'id' | 'seatIndex'>> {
  player: TPlayer
  rank: number
}

/** Return table players that act during the specified night, sorted by rank asc then seatIndex asc. */
export function getOrderedNightActors<
  TPlayer extends Pick<Player, 'id' | 'seatIndex'>,
>(
  players: readonly TPlayer[],
  result: TableNightOrderResult,
  kind: NightOrderKind,
): OrderedNightActor<TPlayer>[] {
  const list: OrderedNightActor<TPlayer>[] = []
  for (const player of players) {
    const entry = result.byPlayerId.get(player.id)
    const rank =
      kind === 'first' ? entry?.firstNightRank : entry?.otherNightRank
    if (rank !== undefined) {
      list.push({ player, rank })
    }
  }
  list.sort(
    (a, b) => a.rank - b.rank || a.player.seatIndex - b.player.seatIndex,
  )
  return list
}

