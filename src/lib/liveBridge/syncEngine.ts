import {
  movePlayerSeat,
  reconcileMatchOpeningSetup,
  removePlayer,
  setMatchDemonBluffs,
  swapPlayerSeats,
  touchMatch,
  type Match,
  type Player,
  type RoleDef,
} from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import { playerMentionToken, stripTextColorMarkup } from '@/lib/customTextCompose'
import {
  derivePlayerTimeline,
  type EffectivePlayer,
} from '@/lib/playerTimeline'
import { localizeRoleName } from '@/lib/roleLocalization'
import {
  formatReadableHudLogPreview,
  shouldSuppressDuplicateSeatDiff,
  type GuidedStatusCommitRecord,
} from './guidedConsole'
import { translateBridgeSeatDiff } from './translator'
import type {
  BridgePendingCard,
  BridgeRosterSeat,
  BridgeSeatOccupancyEntry,
  BridgeSnapshotTranslation,
  BridgeSyncReviewItem,
  GrimoireBridgeExecutionMarkedEvent,
  GrimoireBridgeRosterSyncEvent,
  GrimoireBridgeSeatStateDiffEvent,
  HudPassiveChatCard,
  HudSyncReviewItem,
  LiveBridgeSyncMode,
} from './types'

const PLAYER_MENTION_EXTRACT_RE = /@#([A-Za-z0-9_-]+)/g
const COGNITIVE_OVERRIDE_REMINDER_NAME_RE =
  /^(?:是|is\s+the\s+)?(酒鬼|疯子|提线木偶|drunk|lunatic|marionette)$/i

type CanonicalCognitiveOverrideId = 'drunk' | 'lunatic' | 'marionette'

function detectCognitiveOverrideReminder(token: {
  role?: string
  name?: string
}): CanonicalCognitiveOverrideId | null {
  const cleanRole = cleanRoleKey(token.role)
  if (
    cleanRole === 'drunk' ||
    cleanRole === 'lunatic' ||
    cleanRole === 'marionette'
  ) {
    return cleanRole
  }
  const trimmedName = (token.name ?? '').trim()
  const nameMatch = COGNITIVE_OVERRIDE_REMINDER_NAME_RE.exec(trimmedName)
  if (!nameMatch?.[1]) return null
  const hit = nameMatch[1].toLowerCase()
  if (hit === '酒鬼' || hit === 'drunk') return 'drunk'
  if (hit === '疯子' || hit === 'lunatic') return 'lunatic'
  if (hit === '提线木偶' || hit === 'marionette') return 'marionette'
  return null
}

function fallbackCognitiveOverrideLabel(
  id: CanonicalCognitiveOverrideId,
  locale: AppLocale,
): string {
  if (locale === 'en') {
    if (id === 'drunk') return 'Drunk'
    if (id === 'lunatic') return 'Lunatic'
    return 'Marionette'
  }
  if (id === 'drunk') return '酒鬼'
  if (id === 'lunatic') return '疯子'
  return '提线木偶'
}

function cleanRoleKey(raw: string | undefined): string {
  return (raw ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '')
}

function matchScriptRoleId(
  rawRoleId: string | undefined,
  roles: readonly RoleDef[],
): string | undefined {
  const trimmed = (rawRoleId ?? '').trim()
  if (!trimmed) return undefined
  const direct = roles.find((r) => r.id === trimmed)
  if (direct) return direct.id
  const clean = cleanRoleKey(trimmed)
  if (!clean) return undefined
  const stripped = clean.replace(/old\d+$/iu, '')
  const byClean = roles.find((r) => {
    const k = cleanRoleKey(r.id)
    return k === clean || (stripped.length > 0 && k === stripped)
  })
  return byClean?.id
}

function defaultSeatName(seatIndex: number, locale: AppLocale): string {
  return locale === 'en' ? `Player ${seatIndex + 1}` : `玩家${seatIndex + 1}`
}

function orderedMatchPlayers(match: Match): Player[] {
  return match.players.slice().sort((a, b) => a.seatIndex - b.seatIndex)
}

function nonSetupEventCount(match: Match): number {
  const setupPhaseIds = new Set(
    match.phases.filter((p) => p.kind === 'setup').map((p) => p.id),
  )
  let count = 0
  for (const ev of match.events) {
    if (!setupPhaseIds.has(ev.phaseId)) {
      count += 1
    }
  }
  return count
}

/**
 * Determine the initial sync mode when opening or attaching a match:
 * - `'setup_calibration'` when there are 0 non-setup events and the match has not reached Day 1+.
 * - `'live_recording'` once non-setup events exist or the game has entered Day 1+ / Night 2+ / End.
 */
export function resolveInitialSyncMode(match: Match): LiveBridgeSyncMode {
  if (nonSetupEventCount(match) > 0) {
    return 'live_recording'
  }
  const reachedDayOrLater = match.phases.some(
    (p) =>
      (p.kind === 'day' && p.index >= 1) ||
      (p.kind === 'night' && p.index >= 2) ||
      p.kind === 'end',
  )
  return reachedDayOrLater ? 'live_recording' : 'setup_calibration'
}

/**
 * Collect all player IDs referenced anywhere in `match.events`
 * (`actorPlayerIds`, `targetPlayerIds`, `@#<id>` mentions, `voteRecords`, `statusApply`).
 */
export function collectReferencedPlayerIds(match: Match): Set<string> {
  const referenced = new Set<string>()
  for (const ev of match.events) {
    for (const id of ev.actorPlayerIds ?? []) {
      if (id) referenced.add(id)
    }
    for (const id of ev.targetPlayerIds ?? []) {
      if (id) referenced.add(id)
    }
    for (const patch of ev.statusApply ?? []) {
      if (patch.playerId) referenced.add(patch.playerId)
    }
    const voteRecords = ev.payload?.voteRecords
    if (Array.isArray(voteRecords)) {
      for (const rec of voteRecords) {
        if (!rec || typeof rec !== 'object') continue
        const r = rec as Record<string, unknown>
        if (typeof r.nomineeId === 'string' && r.nomineeId) {
          referenced.add(r.nomineeId)
        }
        if (Array.isArray(r.voterIds)) {
          for (const vid of r.voterIds) {
            if (typeof vid === 'string' && vid) referenced.add(vid)
          }
        }
      }
    }
    if (ev.text) {
      PLAYER_MENTION_EXTRACT_RE.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = PLAYER_MENTION_EXTRACT_RE.exec(ev.text)) !== null) {
        if (m[1]) referenced.add(m[1])
      }
    }
  }
  return referenced
}

/**
 * Build a `playerId -> { grimoirePlayerId, isSeated }` occupancy map from a translated opening snapshot.
 */
export function buildOccupancyMapFromSnapshot(
  match: Match,
  translated: Extract<BridgeSnapshotTranslation, { ok: true }>,
): Record<string, BridgeSeatOccupancyEntry> {
  const ordered = orderedMatchPlayers(match)
  const map: Record<string, BridgeSeatOccupancyEntry> = {}
  for (let i = 0; i < ordered.length; i += 1) {
    const player = ordered[i]!
    const seat = translated.seats[i]
    if (!seat) continue
    map[player.id] = {
      grimoirePlayerId: seat.grimoirePlayerId ?? '',
      isSeated: seat.isSeated,
    }
  }
  return map
}

function buildOccupancyFromRosterSeats(
  players: readonly Player[],
  seats: readonly BridgeRosterSeat[],
  prevMap: Readonly<Record<string, BridgeSeatOccupancyEntry>>,
): Record<string, BridgeSeatOccupancyEntry> {
  const ordered = players.slice().sort((a, b) => a.seatIndex - b.seatIndex)
  const next: Record<string, BridgeSeatOccupancyEntry> = {}
  for (let i = 0; i < ordered.length; i += 1) {
    const p = ordered[i]!
    const seat = seats[i]
    if (seat) {
      next[p.id] = {
        grimoirePlayerId: seat.grimoirePlayerId,
        isSeated: seat.isSeated,
      }
    } else if (prevMap[p.id]) {
      next[p.id] = { ...prevMap[p.id]! }
    } else {
      next[p.id] = { grimoirePlayerId: '', isSeated: false }
    }
  }
  return next
}

function findRemovedSeatIndices(
  prevPlayers: readonly Player[],
  prevOccupancy: Readonly<Record<string, BridgeSeatOccupancyEntry>>,
  nextSeats: readonly BridgeRosterSeat[],
): number[] {
  const removeCount = prevPlayers.length - nextSeats.length
  if (removeCount <= 0) return []

  // Try matching surviving seats by grimoirePlayerId first
  const remainingGrimIds = new Set(
    nextSeats.map((s) => s.grimoirePlayerId.trim()).filter(Boolean),
  )
  const unmatchedById: number[] = []
  if (remainingGrimIds.size > 0) {
    for (let i = 0; i < prevPlayers.length; i += 1) {
      const occ = prevOccupancy[prevPlayers[i]!.id]
      const gid = occ?.grimoirePlayerId.trim() ?? ''
      if (gid && !remainingGrimIds.has(gid)) {
        unmatchedById.push(i)
      }
    }
  }
  if (unmatchedById.length === removeCount) {
    return unmatchedById
  }

  // Fallback: compare names sequentially from the front; unmatched indices or tail
  const removed: number[] = []
  let nextIdx = 0
  for (let prevIdx = 0; prevIdx < prevPlayers.length; prevIdx += 1) {
    const prevName = prevPlayers[prevIdx]!.name.trim().toLowerCase()
    const nextSeat = nextSeats[nextIdx]
    const nextName = nextSeat?.playerName.trim().toLowerCase() ?? ''
    if (nextSeat && prevName === nextName) {
      nextIdx += 1
    } else if (removed.length < removeCount) {
      removed.push(prevIdx)
    } else {
      nextIdx += 1
    }
  }
  while (removed.length < removeCount) {
    const tailIdx = prevPlayers.length - 1 - removed.length
    if (!removed.includes(tailIdx) && tailIdx >= 0) {
      removed.push(tailIdx)
    } else {
      break
    }
  }
  return removed.sort((a, b) => a - b)
}

export interface RosterSyncPlanResult {
  nextMatch: Match
  matchChanged: boolean
  nextOccupancyMap: Record<string, BridgeSeatOccupancyEntry>
  reviewItems: BridgeSyncReviewItem[]
}

/**
 * Compute a pure, lossless roster sync plan from a `roster_sync` event.
 * Preserves existing `player.id` UUIDs across swaps, moves, renames, occupancy changes,
 * additions, removals, clears, bluff edits, and bulk sets.
 */
export function applyRosterSyncPlan(
  match: Match,
  event: GrimoireBridgeRosterSyncEvent,
  occupancyMap: Readonly<Record<string, BridgeSeatOccupancyEntry>>,
  syncMode: LiveBridgeSyncMode,
  locale: AppLocale = getCurrentLocale(),
): RosterSyncPlanResult {
  const isEn = locale === 'en'
  const ordered = orderedMatchPlayers(match)
  const referencedIds = collectReferencedPlayerIds(match)
  const reviewItems: BridgeSyncReviewItem[] = []
  const currentPhaseId = match.phases[match.phases.length - 1]?.id ?? 'setup'
  const nowIso = event.occurredAt || new Date().toISOString()

  let nextMatch = match
  let matchChanged = false

  const syncNamesAndOccupancy = (baseMatch: Match): {
    updatedMatch: Match
    changed: boolean
    nextOcc: Record<string, BridgeSeatOccupancyEntry>
  } => {
    const baseOrdered = orderedMatchPlayers(baseMatch)
    let anyChanged = false
    const updatedPlayers = baseOrdered.map((player, idx) => {
      const seat = event.seats[idx]
      if (!seat) return player
      const incomingName = seat.playerName.trim()
      let nextName = player.name
      if (seat.isSeated) {
        if (incomingName && incomingName !== player.name) {
          nextName = incomingName
        }
      } else {
        const shouldRevertToDefault =
          syncMode === 'setup_calibration' || !referencedIds.has(player.id)
        if (shouldRevertToDefault) {
          nextName = defaultSeatName(idx, locale)
        }
      }
      if (nextName !== player.name) {
        anyChanged = true
        return { ...player, name: nextName }
      }
      return player
    })
    const updatedMatch = anyChanged
      ? touchMatch({ ...baseMatch, players: updatedPlayers })
      : baseMatch
    const nextOcc = buildOccupancyFromRosterSeats(
      updatedPlayers,
      event.seats,
      occupancyMap,
    )
    return { updatedMatch, changed: anyChanged, nextOcc }
  }

  switch (event.reason) {
    case 'seat_swap': {
      const pair = event.swapIndices
      if (
        pair &&
        pair[0] >= 0 &&
        pair[1] >= 0 &&
        pair[0] < ordered.length &&
        pair[1] < ordered.length &&
        pair[0] !== pair[1]
      ) {
        const swapped = swapPlayerSeats(
          match,
          ordered[pair[0]]!.id,
          ordered[pair[1]]!.id,
        )
        if (swapped !== match) {
          nextMatch = swapped
          matchChanged = true
        }
      }
      const synced = syncNamesAndOccupancy(nextMatch)
      return {
        nextMatch: synced.updatedMatch,
        matchChanged: matchChanged || synced.changed,
        nextOccupancyMap: synced.nextOcc,
        reviewItems,
      }
    }

    case 'seat_move': {
      if (
        event.moveFrom !== undefined &&
        event.moveTo !== undefined &&
        event.moveFrom !== event.moveTo
      ) {
        const moved = movePlayerSeat(match, event.moveFrom, event.moveTo)
        if (moved !== match) {
          nextMatch = moved
          matchChanged = true
        }
      }
      const synced = syncNamesAndOccupancy(nextMatch)
      return {
        nextMatch: synced.updatedMatch,
        matchChanged: matchChanged || synced.changed,
        nextOccupancyMap: synced.nextOcc,
        reviewItems,
      }
    }

    case 'bluffs_changed': {
      if (Array.isArray(event.bluffs)) {
        const resolvedBluffs: string[] = []
        for (const raw of event.bluffs) {
          const rid = matchScriptRoleId(raw, match.script.roles)
          if (rid) resolvedBluffs.push(rid)
        }
        const updated = setMatchDemonBluffs(match, resolvedBluffs)
        if (updated !== match) {
          nextMatch = updated
          matchChanged = true
        }
      }
      const nextOcc = buildOccupancyFromRosterSeats(
        nextMatch.players,
        event.seats,
        occupancyMap,
      )
      return {
        nextMatch,
        matchChanged,
        nextOccupancyMap: nextOcc,
        reviewItems,
      }
    }

    case 'seat_added': {
      const inputs = event.seats.map((seat, idx) => {
        const existing = ordered[idx]
        const resolvedRole = matchScriptRoleId(seat.roleId, match.script.roles)
        const name = seat.isSeated
          ? seat.playerName.trim() || existing?.name || defaultSeatName(idx, locale)
          : existing
            ? syncMode === 'setup_calibration' || !referencedIds.has(existing.id)
              ? defaultSeatName(idx, locale)
              : existing.name
            : defaultSeatName(idx, locale)
        return {
          ...(existing ? { existingPlayerId: existing.id } : {}),
          name,
          // Keep existing player's role/override untouched in live_recording; apply incoming role for new seats or setup_calibration
          ...(existing && syncMode === 'live_recording'
            ? {
                ...(existing.roleId ? { roleId: existing.roleId } : {}),
                ...(existing.cognitiveOverrideRoleId
                  ? { cognitiveOverrideRoleId: existing.cognitiveOverrideRoleId }
                  : {}),
              }
            : {
                ...(resolvedRole
                  ? { roleId: resolvedRole }
                  : existing?.roleId
                    ? { roleId: existing.roleId }
                    : {}),
                ...(existing?.cognitiveOverrideRoleId
                  ? { cognitiveOverrideRoleId: existing.cognitiveOverrideRoleId }
                  : {}),
              }),
        }
      })
      nextMatch = reconcileMatchOpeningSetup(match, {
        players: inputs,
        preserveExtraTailPlayers: true,
        preserveEmptySeatNamesForIds:
          syncMode === 'live_recording' ? referencedIds : undefined,
      })
      matchChanged = true
      const nextOcc = buildOccupancyFromRosterSeats(
        nextMatch.players,
        event.seats,
        occupancyMap,
      )
      return {
        nextMatch,
        matchChanged,
        nextOccupancyMap: nextOcc,
        reviewItems,
      }
    }

    case 'seat_removed': {
      const removedIndices = findRemovedSeatIndices(
        ordered,
        occupancyMap,
        event.seats,
      )
      if (syncMode === 'setup_calibration') {
        let cur = match
        // Remove from highest index to lowest to preserve indices
        for (const idx of [...removedIndices].reverse()) {
          const target = ordered[idx]
          if (target) {
            cur = removePlayer(cur, target.id)
          }
        }
        const synced = syncNamesAndOccupancy(cur)
        return {
          nextMatch: synced.updatedMatch,
          matchChanged: cur !== match || synced.changed,
          nextOccupancyMap: synced.nextOcc,
          reviewItems,
        }
      }

      // live_recording: do NOT silently delete seats; emit review cards for each removed seat
      const nextOcc: Record<string, BridgeSeatOccupancyEntry> = { ...occupancyMap }
      for (const idx of removedIndices) {
        const target = ordered[idx]
        if (!target) continue
        nextOcc[target.id] = { grimoirePlayerId: '', isSeated: false }
        reviewItems.push({
          id: `review:seat_removed:${event.seq}:${target.id}`,
          kind: 'seat_removed',
          phaseId: currentPhaseId,
          title: isEn
            ? `Seat #${target.seatIndex + 1} (${target.name}) removed in Grimoire`
            : `魔典移除了 ${target.seatIndex + 1} 号位（${target.name}）`,
          detail: isEn
            ? 'Remove this seat from the match or dismiss to keep historical logs intact.'
            : '确认从本局移除该座位，或忽略以保留历史日志中的座位。',
          dedupeKey: `roster:removed:${target.id}`,
          actions: [
            {
              id: 'remove_seat',
              label: isEn ? 'Remove seat' : '移除座位',
              tone: 'primary',
            },
            {
              id: 'dismiss',
              label: isEn ? 'Dismiss' : '忽略',
              tone: 'ghost',
            },
          ],
          playerId: target.id,
          seatIndex: target.seatIndex,
          createdAt: nowIso,
          updatedAt: nowIso,
        })
      }
      return {
        nextMatch: match,
        matchChanged: false,
        nextOccupancyMap: nextOcc,
        reviewItems,
      }
    }

    case 'seat_cleared': {
      if (syncMode === 'setup_calibration') {
        const inputs = event.seats.map((seat, idx) => {
          const existing = ordered[idx]
          const resolvedRole = matchScriptRoleId(seat.roleId, match.script.roles)
          return {
            ...(existing ? { existingPlayerId: existing.id } : {}),
            name: seat.isSeated
              ? seat.playerName.trim() || defaultSeatName(idx, locale)
              : defaultSeatName(idx, locale),
            ...(resolvedRole ? { roleId: resolvedRole } : {}),
          }
        })
        nextMatch = reconcileMatchOpeningSetup(match, { players: inputs })
        matchChanged = true
        const nextOcc = buildOccupancyFromRosterSeats(
          nextMatch.players,
          event.seats,
          occupancyMap,
        )
        return {
          nextMatch,
          matchChanged,
          nextOccupancyMap: nextOcc,
          reviewItems,
        }
      }
      const synced = syncNamesAndOccupancy(match)
      return {
        nextMatch: synced.updatedMatch,
        matchChanged: synced.changed,
        nextOccupancyMap: synced.nextOcc,
        reviewItems,
      }
    }

    case 'occupancy_or_name': {
      const synced = syncNamesAndOccupancy(match)
      nextMatch = synced.updatedMatch
      matchChanged = synced.changed
      const nextOcc = synced.nextOcc

      if (event.relocatedPlayer) {
        const { fromSeatIndex, toSeatIndex, playerName, grimoirePlayerId } =
          event.relocatedPlayer
        const nextOrdered = orderedMatchPlayers(nextMatch)
        const fromPlayer = nextOrdered[fromSeatIndex]
        const toPlayer = nextOrdered[toSeatIndex]
        if (fromPlayer && toPlayer && fromPlayer.id !== toPlayer.id) {
          if (syncMode === 'setup_calibration') {
            // In setup calibration, sync roles cleanly to match Grimoire seats
            const inputs = event.seats.map((seat, idx) => {
              const existing = nextOrdered[idx]
              const resolvedRole = matchScriptRoleId(
                seat.roleId,
                nextMatch.script.roles,
              )
              return {
                ...(existing ? { existingPlayerId: existing.id } : {}),
                name: seat.isSeated
                  ? seat.playerName.trim() || defaultSeatName(idx, locale)
                  : defaultSeatName(idx, locale),
                ...(resolvedRole ? { roleId: resolvedRole } : {}),
              }
            })
            nextMatch = reconcileMatchOpeningSetup(nextMatch, {
              players: inputs,
            })
            matchChanged = true
          } else {
            const fromRole = fromPlayer.roleId
              ? nextMatch.script.roles.find((r) => r.id === fromPlayer.roleId)
              : undefined
            const fromRoleName = fromRole
              ? localizeRoleName(fromRole, locale)
              : undefined
            const displayName = playerName.trim() || toPlayer.name
            reviewItems.push({
              id: `review:seat_relocated:${event.seq}:${fromPlayer.id}:${toPlayer.id}`,
              kind: 'seat_relocated',
              phaseId: currentPhaseId,
              title: isEn
                ? `${displayName} moved from Seat #${fromSeatIndex + 1} to Seat #${toSeatIndex + 1}`
                : `${displayName} 从 ${fromSeatIndex + 1} 号位换到了 ${toSeatIndex + 1} 号位`,
              detail: fromRoleName
                ? isEn
                  ? `Migrate role "${fromRoleName}" from Seat #${fromSeatIndex + 1} to Seat #${toSeatIndex + 1}?`
                  : `是否将 ${fromSeatIndex + 1} 号位的角色「${fromRoleName}」迁移到 ${toSeatIndex + 1} 号位？`
                : isEn
                  ? `Migrate seat assignment from Seat #${fromSeatIndex + 1} to Seat #${toSeatIndex + 1}?`
                  : `是否将 ${fromSeatIndex + 1} 号位的角色指派迁移到 ${toSeatIndex + 1} 号位？`,
              dedupeKey: `roster:relocated:${grimoirePlayerId || displayName}`,
              actions: [
                {
                  id: 'migrate_role_to_new_seat',
                  label: isEn ? 'Migrate role to new seat' : '迁移角色到新座位',
                  tone: 'primary',
                },
                {
                  id: 'dismiss',
                  label: isEn ? 'Dismiss' : '忽略',
                  tone: 'ghost',
                },
              ],
              fromPlayerId: fromPlayer.id,
              toPlayerId: toPlayer.id,
              fromSeatIndex,
              toSeatIndex,
              ...(fromPlayer.roleId ? { roleId: fromPlayer.roleId } : {}),
              createdAt: nowIso,
              updatedAt: nowIso,
            })
          }
        }
      }

      return {
        nextMatch,
        matchChanged,
        nextOccupancyMap: nextOcc,
        reviewItems,
      }
    }

    case 'bulk_set': {
      if (syncMode === 'setup_calibration') {
        const inputs = event.seats.map((seat, idx) => {
          const existing = ordered[idx]
          const resolvedRole = matchScriptRoleId(seat.roleId, match.script.roles)
          return {
            ...(existing ? { existingPlayerId: existing.id } : {}),
            name: seat.isSeated
              ? seat.playerName.trim() || defaultSeatName(idx, locale)
              : defaultSeatName(idx, locale),
            ...(resolvedRole ? { roleId: resolvedRole } : {}),
            ...(existing?.cognitiveOverrideRoleId &&
            (!resolvedRole || resolvedRole === existing.roleId)
              ? { cognitiveOverrideRoleId: existing.cognitiveOverrideRoleId }
              : {}),
          }
        })
        nextMatch = reconcileMatchOpeningSetup(match, { players: inputs })
        matchChanged = true
        const nextOcc = buildOccupancyFromRosterSeats(
          nextMatch.players,
          event.seats,
          occupancyMap,
        )
        return {
          nextMatch,
          matchChanged,
          nextOccupancyMap: nextOcc,
          reviewItems,
        }
      }

      // live_recording: preserve extra tail players and referenced empty seat names, emit review for removed tails
      const inputs = event.seats.map((seat, idx) => {
        const existing = ordered[idx]
        const name = seat.isSeated
          ? seat.playerName.trim() || existing?.name || defaultSeatName(idx, locale)
          : existing && referencedIds.has(existing.id)
            ? existing.name
            : defaultSeatName(idx, locale)
        return {
          ...(existing ? { existingPlayerId: existing.id } : {}),
          name,
          ...(existing?.roleId ? { roleId: existing.roleId } : {}),
          ...(existing?.cognitiveOverrideRoleId
            ? { cognitiveOverrideRoleId: existing.cognitiveOverrideRoleId }
            : {}),
        }
      })
      nextMatch = reconcileMatchOpeningSetup(match, {
        players: inputs,
        preserveExtraTailPlayers: true,
        preserveEmptySeatNamesForIds: referencedIds,
      })
      matchChanged = true

      if (ordered.length > event.seats.length) {
        for (let i = event.seats.length; i < ordered.length; i += 1) {
          const tail = ordered[i]!
          reviewItems.push({
            id: `review:seat_removed:${event.seq}:${tail.id}`,
            kind: 'seat_removed',
            phaseId: currentPhaseId,
            title: isEn
              ? `Seat #${tail.seatIndex + 1} (${tail.name}) removed in Grimoire`
              : `魔典移除了 ${tail.seatIndex + 1} 号位（${tail.name}）`,
            detail: isEn
              ? 'Remove this seat from the match or dismiss to keep it.'
              : '确认从本局移除该座位，或忽略以保留历史记录。',
            dedupeKey: `roster:removed:${tail.id}`,
            actions: [
              {
                id: 'remove_seat',
                label: isEn ? 'Remove seat' : '移除座位',
                tone: 'primary',
              },
              {
                id: 'dismiss',
                label: isEn ? 'Dismiss' : '忽略',
                tone: 'ghost',
              },
            ],
            playerId: tail.id,
            seatIndex: tail.seatIndex,
            createdAt: nowIso,
            updatedAt: nowIso,
          })
        }
      }

      const nextOcc = buildOccupancyFromRosterSeats(
        nextMatch.players,
        event.seats,
        occupancyMap,
      )
      return {
        nextMatch,
        matchChanged,
        nextOccupancyMap: nextOcc,
        reviewItems,
      }
    }
  }
}

export interface SyncReviewFromSeatDiffResult {
  items: BridgeSyncReviewItem[]
  clearDedupKeys: string[]
}

/**
 * Convert a `seat_state_diff` or `execution_marked` event into actionable
 * `BridgeSyncReviewItem` cards (suppressing duplicates already committed by
 * the Guided Console within 20s).
 */
export function buildSyncReviewItemsFromSeatDiff(
  event: GrimoireBridgeSeatStateDiffEvent | GrimoireBridgeExecutionMarkedEvent,
  match: Match,
  phaseId: string,
  recentGuidedCommits: readonly GuidedStatusCommitRecord[],
  nowMs: number,
  locale: AppLocale = getCurrentLocale(),
  existingReviewItems?: readonly BridgeSyncReviewItem[],
): SyncReviewFromSeatDiffResult {
  const isEn = locale === 'en'
  const execDedupKey = `${phaseId}:execution_mark`
  const isDayPhase =
    match.phases.find((p) => p.id === phaseId)?.kind === 'day'

  if (event.kind === 'execution_marked' && event.seatIndex < 0) {
    return {
      items: [],
      clearDedupKeys: [execDedupKey],
    }
  }

  const players = derivePlayerTimeline(match).latestPlayers
  const translatedInputs = translateBridgeSeatDiff(event, { match, locale })
  const items: BridgeSyncReviewItem[] = []
  const nowIso = event.occurredAt || new Date().toISOString()

  const matchedPlayer =
    players.find((p) => p.seatIndex === event.seatIndex) ??
    (event.playerName
      ? players.find(
          (p) =>
            p.name.trim().toLowerCase() ===
            event.playerName!.trim().toLowerCase(),
        )
      : undefined)

  const seatLabel = matchedPlayer
    ? isEn
      ? `#${matchedPlayer.seatIndex + 1} ${matchedPlayer.name}`
      : `${matchedPlayer.seatIndex + 1}号 ${matchedPlayer.name}`
    : event.playerName?.trim() ||
      (isEn ? `Seat #${event.seatIndex + 1}` : `${event.seatIndex + 1}号位`)

  for (let idx = 0; idx < translatedInputs.length; idx += 1) {
    const input = translatedInputs[idx]!
    if (shouldSuppressDuplicateSeatDiff(input, recentGuidedCommits, nowMs)) {
      continue
    }

    const readable = formatReadableHudLogPreview(
      input.text,
      players,
      match.script.roles,
      locale,
    )

    if (event.kind === 'execution_marked') {
      items.push({
        id: `review:exec:${phaseId}:${event.seq}`,
        kind: 'execution_mark',
        phaseId,
        title: isEn
          ? `Execution marked: ${seatLabel}`
          : `标记处决：${seatLabel}`,
        detail: readable,
        dedupeKey: execDedupKey,
        actions: [
          {
            id: 'commit_log',
            label: isEn ? 'Write log' : '写入日志',
            tone: 'primary',
          },
          {
            id: 'dismiss',
            label: isEn ? 'Dismiss' : '忽略',
            tone: 'ghost',
          },
        ],
        eventInput: input,
        ...(matchedPlayer ? { playerId: matchedPlayer.id } : {}),
        seatIndex: event.seatIndex,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
      continue
    }

    const lbMeta = input.payload?.liveBridge as
      | Record<string, unknown>
      | undefined
    const field = typeof lbMeta?.field === 'string' ? lbMeta.field : ''
    const targetKey = matchedPlayer?.id ?? String(event.seatIndex)

    if (field === 'roleId') {
      items.push({
        id: `review:role:${phaseId}:${event.seq}:${idx}`,
        kind: 'role_change',
        phaseId,
        title: isEn
          ? `Role changed: ${seatLabel}`
          : `角色变动：${seatLabel}`,
        detail: readable,
        dedupeKey: `${phaseId}:role:${targetKey}`,
        actions: [
          {
            id: 'commit_log',
            label: isEn ? 'Write change log' : '记为变更日志',
            tone: 'primary',
          },
          {
            id: 'patch_base_setup',
            label: isEn ? 'Patch opening role' : '修正开局底表',
            tone: 'secondary',
          },
          {
            id: 'dismiss',
            label: isEn ? 'Dismiss' : '忽略',
            tone: 'ghost',
          },
        ],
        eventInput: input,
        ...(matchedPlayer ? { playerId: matchedPlayer.id } : {}),
        seatIndex: event.seatIndex,
        ...(event.roleId !== undefined ? { roleId: event.roleId } : {}),
        ...(event.prevRoleId !== undefined
          ? { prevRoleId: event.prevRoleId }
          : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
      })
    } else if (field === 'isDead') {
      const hasMatchingDayExecMark =
        event.isDead === true &&
        isDayPhase &&
        Boolean(
          existingReviewItems?.some(
            (existing) =>
              existing.kind === 'execution_mark' &&
              existing.phaseId === phaseId &&
              (existing.seatIndex === event.seatIndex ||
                (matchedPlayer !== undefined &&
                  existing.playerId === matchedPlayer.id)),
          ),
        )

      if (hasMatchingDayExecMark) {
        const seatNum = (matchedPlayer?.seatIndex ?? event.seatIndex) + 1
        const displayName =
          matchedPlayer?.name ??
          (event.playerName?.trim() ||
            (isEn ? `Seat ${seatNum}` : `${seatNum}号玩家`))
        const targetToken = matchedPlayer
          ? playerMentionToken(matchedPlayer.id)
          : displayName
        items.push({
          id: `review:exec-death:${phaseId}:${event.seq}:${idx}`,
          kind: 'execution_mark',
          phaseId,
          title: isEn
            ? `Execution & death: Seat ${seatNum} ${displayName}`
            : `处决死亡确认：${seatNum}号 ${displayName}`,
          detail: isEn
            ? `${displayName} was marked for execution and died; confirming records one standard execution entry.`
            : `${displayName}已被标记处决并死亡，确认后将合并写入一条标准处决记录。`,
          dedupeKey: execDedupKey,
          actions: [
            {
              id: 'commit_log',
              label: isEn ? 'Confirm execution death' : '确认处决死亡',
              tone: 'primary',
            },
            {
              id: 'dismiss',
              label: isEn ? 'Dismiss' : '忽略',
              tone: 'ghost',
            },
          ],
          eventInput: {
            typeId: 'execution',
            text: isEn
              ? `${targetToken} was executed.`
              : `${targetToken}被处决了。`,
            ...(matchedPlayer ? { targetPlayerIds: [matchedPlayer.id] } : {}),
            ...(matchedPlayer
              ? {
                  statusApply: [
                    { playerId: matchedPlayer.id, statusId: 'dead', op: 'add' },
                  ],
                }
              : {}),
            payload: {
              liveBridge: {
                kind: 'execution_marked',
                mergedWithDeath: true,
                seq: event.seq,
                seatIndex: event.seatIndex,
              },
            },
            sourceSeqs: [event.seq],
            occurredAt: event.occurredAt,
          },
          ...(matchedPlayer ? { playerId: matchedPlayer.id } : {}),
          seatIndex: event.seatIndex,
          createdAt: nowIso,
          updatedAt: nowIso,
        })
        continue
      }

      items.push({
        id: `review:life:${phaseId}:${event.seq}:${idx}`,
        kind: 'life_change',
        phaseId,
        title: isEn
          ? event.isDead
            ? `Marked dead: ${seatLabel}`
            : `Marked alive: ${seatLabel}`
          : event.isDead
            ? `标记死亡：${seatLabel}`
            : `标记复活：${seatLabel}`,
        detail: readable,
        dedupeKey: `${phaseId}:life:${targetKey}`,
        actions: [
          {
            id: 'commit_log',
            label: isEn ? 'Write log' : '写入日志',
            tone: 'primary',
          },
          {
            id: 'dismiss',
            label: isEn ? 'Dismiss' : '忽略',
            tone: 'ghost',
          },
        ],
        eventInput: input,
        ...(matchedPlayer ? { playerId: matchedPlayer.id } : {}),
        seatIndex: event.seatIndex,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
    } else {
      const rem = lbMeta?.reminder as
        | { role?: string; name?: string }
        | undefined
      const cogCanonical =
        field === 'addedReminders' && rem
          ? detectCognitiveOverrideReminder(rem)
          : null

      if (cogCanonical) {
        const scriptRole = match.script.roles.find(
          (r) => cleanRoleKey(r.id) === cogCanonical,
        )
        const cognitiveOverrideRoleId = scriptRole?.id ?? cogCanonical
        const roleLabel = scriptRole
          ? localizeRoleName(scriptRole, locale)
          : fallbackCognitiveOverrideLabel(cogCanonical, locale)
        const seatNum = (matchedPlayer?.seatIndex ?? event.seatIndex) + 1
        const displayName =
          matchedPlayer?.name ??
          (event.playerName?.trim() ||
            (isEn ? `Seat ${seatNum}` : `${seatNum}号玩家`))

        items.push({
          id: `review:cog:${phaseId}:${event.seq}:${idx}`,
          kind: 'cognitive_override',
          phaseId,
          title: isEn
            ? `Cognitive override: Seat ${seatNum} ${displayName} → ${roleLabel}`
            : `认知覆盖识别：${seatNum}号 ${displayName} → ${roleLabel}`,
          detail: isEn
            ? `Grimoire reminder indicates this player's true role is "${roleLabel}".`
            : `魔典标记提示该玩家实际角色为「${roleLabel}」`,
          dedupeKey: `${phaseId}:cog:${targetKey}`,
          actions: [
            {
              id: 'set_cognitive_override',
              label: isEn ? 'Set cognitive override' : '设为认知覆盖',
              tone: 'primary',
            },
            {
              id: 'commit_log',
              label: isEn ? 'Log reminder only' : '仅记提示标记',
              tone: 'secondary',
            },
            {
              id: 'dismiss',
              label: isEn ? 'Dismiss' : '忽略',
              tone: 'ghost',
            },
          ],
          eventInput: input,
          ...(matchedPlayer ? { playerId: matchedPlayer.id } : {}),
          seatIndex: event.seatIndex,
          cognitiveOverrideRoleId,
          createdAt: nowIso,
          updatedAt: nowIso,
        })
        continue
      }

      const remKey = `${(rem?.role ?? '').trim().toLowerCase()}::${(rem?.name ?? '').trim().toLowerCase()}`
      items.push({
        id: `review:rem:${phaseId}:${event.seq}:${idx}`,
        kind: 'reminder_change',
        phaseId,
        title: isEn
          ? `Reminder updated: ${seatLabel}`
          : `状态标记变动：${seatLabel}`,
        detail: readable,
        dedupeKey: `${phaseId}:rem:${targetKey}:${remKey}`,
        actions: [
          {
            id: 'commit_log',
            label: isEn ? 'Write log' : '写入日志',
            tone: 'primary',
          },
          {
            id: 'dismiss',
            label: isEn ? 'Dismiss' : '忽略',
            tone: 'ghost',
          },
        ],
        eventInput: input,
        ...(matchedPlayer ? { playerId: matchedPlayer.id } : {}),
        seatIndex: event.seatIndex,
        createdAt: nowIso,
        updatedAt: nowIso,
      })
    }
  }

  return { items, clearDedupKeys: [] }
}

export interface SnapshotConflictResult {
  hasConflict: boolean
  reason?: 'script_changed' | 'roster_roles_diverged'
  changedRoleCount: number
  scriptChanged: boolean
}

/**
 * Detect whether an incoming Grimoire `snapshot` looks like a different match
 * compared to the currently open match:
 * - Conflict if `>= 1` non-setup event AND (`scriptChanged` OR `>= 50%` of assigned roles changed with `>= 3` diffs).
 */
export function detectSnapshotConflict(
  match: Match,
  translated: Extract<BridgeSnapshotTranslation, { ok: true }>,
): SnapshotConflictResult {
  const scriptChanged =
    translated.scriptSnapshot.id !== match.script.id ||
    translated.scriptSnapshot.name !== match.script.name

  const ordered = orderedMatchPlayers(match)
  const seatCount = Math.max(ordered.length, translated.seats.length)
  let assignedCount = 0
  let changedRoleCount = 0

  for (let i = 0; i < seatCount; i += 1) {
    const curRole = cleanRoleKey(ordered[i]?.roleId)
    const nextRole = cleanRoleKey(translated.seats[i]?.player.roleId)
    if (!curRole && !nextRole) continue
    assignedCount += 1
    if (curRole !== nextRole) {
      changedRoleCount += 1
    }
  }

  if (nonSetupEventCount(match) < 1) {
    return {
      hasConflict: false,
      changedRoleCount,
      scriptChanged,
    }
  }

  if (scriptChanged) {
    return {
      hasConflict: true,
      reason: 'script_changed',
      changedRoleCount,
      scriptChanged: true,
    }
  }

  if (
    changedRoleCount >= 3 &&
    assignedCount > 0 &&
    changedRoleCount / assignedCount >= 0.5
  ) {
    return {
      hasConflict: true,
      reason: 'roster_roles_diverged',
      changedRoleCount,
      scriptChanged: false,
    }
  }

  return {
    hasConflict: false,
    changedRoleCount,
    scriptChanged: false,
  }
}

/**
 * Project internal `BridgeSyncReviewItem[]` into compact HUD wire items.
 */
export function buildHudSyncReviewItems(
  items: readonly BridgeSyncReviewItem[],
): HudSyncReviewItem[] {
  return items.map((item) => ({
    id: item.id,
    kind: item.kind,
    title: item.title,
    detail: item.detail,
    actions: item.actions.map((a) => ({
      id: a.id,
      label: a.label,
      ...(a.tone ? { tone: a.tone } : {}),
    })),
  }))
}

/**
 * Project `BridgePendingCard[]` into compact HUD passive chat cards,
 * replacing raw `@#<playerId>` mention tokens with readable labels.
 */
export function buildHudPassiveChatCards(
  cards: readonly BridgePendingCard[],
  localeOrContext?:
    | AppLocale
    | {
        players?: readonly EffectivePlayer[]
        roles?: readonly RoleDef[]
        locale?: AppLocale
      },
): HudPassiveChatCard[] {
  const ctx =
    typeof localeOrContext === 'object' && localeOrContext !== null
      ? localeOrContext
      : { locale: localeOrContext }
  const locale = ctx.locale ?? getCurrentLocale()
  const hasFullLookup = Boolean(ctx.players && ctx.roles)

  return cards.map((card) => {
    let readableText = hasFullLookup
      ? formatReadableHudLogPreview(
          card.suggestedText,
          ctx.players!,
          ctx.roles!,
          locale,
        )
      : stripTextColorMarkup(card.suggestedText)
    if (!hasFullLookup && readableText.includes('@#')) {
      const selfLabel = card.roleName
        ? `${card.playerName}(${card.roleName})`
        : card.playerName
      if (card.matchedPlayerId) {
        readableText = readableText.replaceAll(
          `@#${card.matchedPlayerId}`,
          selfLabel,
        )
      }
      if (card.playerId) {
        readableText = readableText.replaceAll(`@#${card.playerId}`, selfLabel)
      }
    }
    return {
      id: card.id,
      playerName: card.playerName,
      ...(card.seatIndex !== undefined ? { seatNumber: card.seatIndex + 1 } : {}),
      ...(card.roleName ? { roleName: card.roleName } : {}),
      suggestedText: readableText,
    }
  })
}
