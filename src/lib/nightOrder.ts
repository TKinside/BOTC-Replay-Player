import type { Player, RoleDef } from '@/domain'
import { cleanRoleId } from '@/adapters/script/normalize'
import { officialRoleLibrary } from '@/adapters/script/officialRoleLibrary'
import { readRoleAbilityText, resolveSeatRoles } from './cognitiveOverride'
import type { GainedAbility } from './customTextCompose'
import { lookupWikiRole } from './wikiRoleIndex'

export type NightAbilitySource = 'main' | 'gained'

export interface RoleNightOrder {
  firstNight?: number
  otherNight?: number
}

export interface SeatNightOrderSlot {
  slotKey: string
  abilityKey: string
  playerId: string
  roleId: string
  role: RoleDef
  source: NightAbilitySource
  rank: number
  rawOrder: number
  isOncePerGame: boolean
  isOneTimeGainedFirstNight?: boolean
}

export interface SeatNightOrderRank {
  /** 1-based rank on First Night among players on the table (smaller acts earlier). */
  firstNightRank?: number
  /** 1-based rank on Other Nights among players on the table (smaller acts earlier). */
  otherNightRank?: number
  firstNightSlots: SeatNightOrderSlot[]
  otherNightSlots: SeatNightOrderSlot[]
}

export interface TableNightOrderResult {
  byPlayerId: Map<string, SeatNightOrderRank>
  hasAnyFirstNight: boolean
  hasAnyOtherNight: boolean
}

export interface TableNightOrderOptions {
  /**
   * First-night-only gained role IDs per player that qualify for a one-time
   * wake-up insertion during an Other Night phase.
   */
  oneTimeOtherNightGainedByPlayerId?: ReadonlyMap<string, ReadonlySet<string>>
}

export function makeNightAbilityKey(
  source: NightAbilitySource,
  roleId?: string,
): string {
  return source === 'main' ? 'main' : `gained:${roleId ?? ''}`
}

export function makeNightSlotKey(playerId: string, abilityKey: string): string {
  return `${playerId}::${abilityKey}`
}

/**
 * Identify roles whose entire night wake-up is a pure once-per-game or single-night active
 * ability (e.g. 哲学家/侍臣/刺客/教授/女裁缝/巡山人/守夜人/集骨者/工程师/鸩, plus
 * custom `【限】` / `[限]` and specific single-night phrasings), while explicitly
 * keeping recurring-night roles (方古/蛊雕/姑获鸟/僵怖/使节) and pure daytime roles false.
 */
export function isPureOncePerGameNightRole(
  role:
    | Pick<RoleDef, 'id' | 'name' | 'ability' | 'firstNight' | 'otherNight' | 'raw'>
    | undefined,
): boolean {
  if (!role) return false
  const wikiAbility = lookupWikiRole(role, 'zh-CN')?.ability?.trim()
  const ability = wikiAbility || readRoleAbilityText(role).trim()
  if (!ability) return false
  if (
    /(?:每个夜晚|每晚|奇数夜晚|偶数夜晚|每[两二三]个?夜晚|\beach\s+night\b|\bevery\s+night\b|\b(?:odd|even)\s+nights?\b)/i.test(
      ability,
    )
  ) {
    return false
  }
  const hasOtherNight =
    parseNightOrderNumber(role.otherNight) !== undefined ||
    parseNightOrderNumber(role.raw?.otherNight) !== undefined
  const hasNightWord = /(?:夜晚|\bat\s+night\b)/i.test(ability)

  if (
    /(?:每局游戏限一次|每局限一次|仅限一次|只限一次|限一次|【限】|\[限\]|\bonce\s+per\s+game\b)/i.test(
      ability,
    ) &&
    (hasNightWord || hasOtherNight)
  ) {
    return true
  }

  if (
    /(?:第[二三四五六七八九十\d]+个?夜晚|某个?(?:特定)?的?夜晚|\bon\s+(?:the\s+)?(?:second|third|fourth|fifth|\d+(?:st|nd|rd|th))\s+night\b|\bon\s+a\s+(?:specific|particular)\s+night\b)/i.test(
      ability,
    )
  ) {
    return true
  }

  return (
    hasOtherNight &&
    /(?:在你的首个夜晚|首个夜晚|第一个夜晚|\byour\s+first\s+night\b|\bfirst\s+night\b)/i.test(
      ability,
    )
  )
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

export function resolveRoleNightOrderForScript(
  role: Pick<RoleDef, 'id' | 'firstNight' | 'otherNight' | 'raw'>,
  scriptMeta?: Record<string, unknown>,
): RoleNightOrder {
  const metaFirstIndex = buildMetaOrderIndex(scriptMeta?.firstNight)
  const metaOtherIndex = buildMetaOrderIndex(scriptMeta?.otherNight)
  return resolveRoleNightOrder(role, metaFirstIndex, metaOtherIndex)
}

type PendingNightSlotCandidate = {
  slotKey: string
  abilityKey: string
  playerId: string
  roleId: string
  role: RoleDef
  source: NightAbilitySource
  rawOrder: number
  isOncePerGame: boolean
  isOneTimeGainedFirstNight?: boolean
}

/**
 * Compute 1-based First Night and Other Night action rankings for every player
 * and every active role ability slot (main role + gained abilities) on the table.
 *
 * - Smaller numeric order acts earlier -> Rank 1, 2, 3...
 * - Ties (identical numeric order) share the same dense rank.
 * - For cognitive-override seats (e.g. 酒鬼以为自己是图书管理员 / 疯子以为自己是小恶魔),
 *   the `main` slot always follows the perceived role (`roleId` / `mainRole`) so the
 *   storyteller wakes the player on their perceived role's timing without leaking
 *   the underlying override role's night order.
 */
export function computeTableNightOrderRanks(
  players: readonly (Pick<Player, 'id' | 'roleId' | 'cognitiveOverrideRoleId'> & {
    gainedAbilities?: readonly GainedAbility[]
  })[],
  roles: readonly RoleDef[],
  scriptMeta?: Record<string, unknown>,
  options?: TableNightOrderOptions,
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

  const firstCandidatesByPlayer = new Map<string, PendingNightSlotCandidate[]>()
  const otherCandidatesByPlayer = new Map<string, PendingNightSlotCandidate[]>()
  const firstValues = new Set<number>()
  const otherValues = new Set<number>()

  for (const player of players) {
    const { mainRole } = resolveSeatRoles(player, roleById)
    const mainOrder = getOrder(mainRole)
    const firstList: PendingNightSlotCandidate[] = []
    const otherList: PendingNightSlotCandidate[] = []

    if (mainRole) {
      const mainAbilityKey = makeNightAbilityKey('main')
      const mainSlotKey = makeNightSlotKey(player.id, mainAbilityKey)
      const mainOnce = isPureOncePerGameNightRole(mainRole)
      if (mainOrder.firstNight !== undefined) {
        firstValues.add(mainOrder.firstNight)
        firstList.push({
          slotKey: mainSlotKey,
          abilityKey: mainAbilityKey,
          playerId: player.id,
          roleId: mainRole.id,
          role: mainRole,
          source: 'main',
          rawOrder: mainOrder.firstNight,
          isOncePerGame: mainOnce,
        })
      }
      if (mainOrder.otherNight !== undefined) {
        otherValues.add(mainOrder.otherNight)
        otherList.push({
          slotKey: mainSlotKey,
          abilityKey: mainAbilityKey,
          playerId: player.id,
          roleId: mainRole.id,
          role: mainRole,
          source: 'main',
          rawOrder: mainOrder.otherNight,
          isOncePerGame: mainOnce,
        })
      }
    }

    const seenGainedRoleIds = new Set<string>()
    const oneTimeSet = options?.oneTimeOtherNightGainedByPlayerId?.get(player.id)
    for (const gained of player.gainedAbilities ?? []) {
      if (gained.kind !== 'role') continue
      if (seenGainedRoleIds.has(gained.roleId)) continue
      seenGainedRoleIds.add(gained.roleId)
      const gainedRole =
        roleById.get(gained.roleId) ??
        officialRoleLibrary.getRoleSync(cleanRoleId(gained.roleId))
      if (!gainedRole || gainedRole.id === mainRole?.id) continue

      const gainedOrder = getOrder(gainedRole)
      const gainedAbilityKey = makeNightAbilityKey('gained', gainedRole.id)
      const gainedSlotKey = makeNightSlotKey(player.id, gainedAbilityKey)
      const gainedOnce = isPureOncePerGameNightRole(gainedRole)

      if (gainedOrder.firstNight !== undefined) {
        firstValues.add(gainedOrder.firstNight)
        firstList.push({
          slotKey: gainedSlotKey,
          abilityKey: gainedAbilityKey,
          playerId: player.id,
          roleId: gainedRole.id,
          role: gainedRole,
          source: 'gained',
          rawOrder: gainedOrder.firstNight,
          isOncePerGame: gainedOnce,
        })
      }

      if (gainedOrder.otherNight !== undefined) {
        otherValues.add(gainedOrder.otherNight)
        otherList.push({
          slotKey: gainedSlotKey,
          abilityKey: gainedAbilityKey,
          playerId: player.id,
          roleId: gainedRole.id,
          role: gainedRole,
          source: 'gained',
          rawOrder: gainedOrder.otherNight,
          isOncePerGame: gainedOnce,
        })
      } else if (
        gainedOrder.firstNight !== undefined &&
        oneTimeSet?.has(gainedRole.id)
      ) {
        const oneTimeOrder =
          mainOrder.otherNight !== undefined
            ? mainOrder.otherNight + 0.01
            : gainedOrder.firstNight
        otherValues.add(oneTimeOrder)
        otherList.push({
          slotKey: gainedSlotKey,
          abilityKey: gainedAbilityKey,
          playerId: player.id,
          roleId: gainedRole.id,
          role: gainedRole,
          source: 'gained',
          rawOrder: oneTimeOrder,
          isOncePerGame: gainedOnce,
          isOneTimeGainedFirstNight: true,
        })
      }
    }

    firstCandidatesByPlayer.set(player.id, firstList)
    otherCandidatesByPlayer.set(player.id, otherList)
  }

  const sortedFirst = [...firstValues].sort((a, b) => a - b)
  const sortedOther = [...otherValues].sort((a, b) => a - b)
  const firstRankByValue = new Map(sortedFirst.map((val, idx) => [val, idx + 1]))
  const otherRankByValue = new Map(sortedOther.map((val, idx) => [val, idx + 1]))

  const buildRankedSlots = (
    candidates: readonly PendingNightSlotCandidate[] | undefined,
    rankByValue: ReadonlyMap<number, number>,
  ): SeatNightOrderSlot[] => {
    if (!candidates || candidates.length === 0) return []
    const mapped = candidates.map((item) => ({
      slotKey: item.slotKey,
      abilityKey: item.abilityKey,
      playerId: item.playerId,
      roleId: item.roleId,
      role: item.role,
      source: item.source,
      rank: rankByValue.get(item.rawOrder) ?? 1,
      rawOrder: item.rawOrder,
      isOncePerGame: item.isOncePerGame,
      ...(item.isOneTimeGainedFirstNight
        ? { isOneTimeGainedFirstNight: true }
        : {}),
    }))
    mapped.sort(
      (a, b) =>
        (a.source === 'main' ? 0 : 1) - (b.source === 'main' ? 0 : 1) ||
        a.rank - b.rank,
    )
    return mapped
  }

  const byPlayerId = new Map<string, SeatNightOrderRank>()
  for (const player of players) {
    const firstNightSlots = buildRankedSlots(
      firstCandidatesByPlayer.get(player.id),
      firstRankByValue,
    )
    const otherNightSlots = buildRankedSlots(
      otherCandidatesByPlayer.get(player.id),
      otherRankByValue,
    )
    byPlayerId.set(player.id, {
      firstNightRank: firstNightSlots.find((s) => s.source === 'main')?.rank,
      otherNightRank: otherNightSlots.find((s) => s.source === 'main')?.rank,
      firstNightSlots,
      otherNightSlots,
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
  slotKey: string
  abilityKey: string
  source: NightAbilitySource
  role: RoleDef
  roleId: string
  isOncePerGame: boolean
  isOneTimeGainedFirstNight?: boolean
}

/** Return table player ability slots that act during the specified night, sorted by rank asc then seatIndex asc. */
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
    const slots =
      kind === 'first' ? entry?.firstNightSlots : entry?.otherNightSlots
    if (!slots || slots.length === 0) continue
    for (const slot of slots) {
      list.push({
        player,
        rank: slot.rank,
        slotKey: slot.slotKey,
        abilityKey: slot.abilityKey,
        source: slot.source,
        role: slot.role,
        roleId: slot.roleId,
        isOncePerGame: slot.isOncePerGame,
        ...(slot.isOneTimeGainedFirstNight
          ? { isOneTimeGainedFirstNight: true }
          : {}),
      })
    }
  }
  list.sort(
    (a, b) =>
      a.rank - b.rank ||
      a.player.seatIndex - b.player.seatIndex ||
      (a.source === 'main' ? 0 : 1) - (b.source === 'main' ? 0 : 1),
  )
  return list
}

