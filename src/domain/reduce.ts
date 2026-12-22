import type { GameEvent, Match, MatchView, StatusPatch } from './types'
import { resolveMatchOutcome, syncMatchOutcome } from './matchOutcome'
import {
  PLAYER_AWARDS_META_KEY,
  readEventAwardGrant,
  readMatchPlayerAwards,
  upsertMatchPlayerAward,
} from './matchMutations'

export interface PlayerStatusView {
  playerId: string
  statuses: string[]
}

export interface RichMatchView extends MatchView {
  playerStatuses: PlayerStatusView[]
  scriptName: string
}

/**
 * Derive a MatchView from a Match document.
 * Pure domain function — no DOM / browser APIs.
 */
export function reduceMatch(match: Match): MatchView {
  const lastPhase = match.phases[match.phases.length - 1]
  return {
    matchId: match.id,
    playerCount: match.players.length,
    eventCount: match.events.length,
    currentPhase: lastPhase,
    winner: resolveMatchOutcome(match)?.winner ?? match.outcome?.winner,
  }
}

/** Apply status patches onto a mutable map of playerId → status set. */
export function applyStatusPatches(
  map: Map<string, Set<string>>,
  patches: StatusPatch[] | undefined,
): void {
  if (!patches) return
  for (const patch of patches) {
    let set = map.get(patch.playerId)
    if (!set) {
      set = new Set()
      map.set(patch.playerId, set)
    }
    if (patch.op === 'add') set.add(patch.statusId)
    else if (patch.op === 'remove') set.delete(patch.statusId)
    else if (patch.op === 'replace') {
      set.clear()
      set.add(patch.statusId)
    }
  }
}

/** Reduce events into per-player status tags. */
export function reducePlayerStatuses(events: GameEvent[]): PlayerStatusView[] {
  const map = new Map<string, Set<string>>()
  for (const event of events) {
    applyStatusPatches(map, event.statusApply)
  }
  return [...map.entries()].map(([playerId, statuses]) => ({
    playerId,
    statuses: [...statuses],
  }))
}

export function reduceRichMatch(match: Match): RichMatchView {
  return {
    ...reduceMatch(match),
    playerStatuses: reducePlayerStatuses(match.events),
    scriptName: match.script.name,
  }
}

/** Append-only: return a new Match with one more event, syncing any awardGrant payload to `match.meta.playerAwards`. */
export function appendEvent(
  match: Match,
  event: Match['events'][number],
): Match {
  const base = syncMatchOutcome({
    ...match,
    updatedAt: event.at,
    events: [...match.events, event],
  })
  const grant = readEventAwardGrant(event)
  if (!grant) return base
  const synced = upsertMatchPlayerAward(base, grant)
  return synced === base ? base : { ...synced, updatedAt: event.at }
}

/** Remove one event by id (no-op if missing). Syncs outcome and revokes unreferenced awardGrant metadata. */
export function removeEvent(match: Match, eventId: string): Match {
  const removed = match.events.find((e) => e.id === eventId)
  if (!removed) return match
  const nextEvents = match.events.filter((e) => e.id !== eventId)
  const grant = readEventAwardGrant(removed)
  let nextMeta = match.meta
  if (grant) {
    const stillGranted = nextEvents.some((ev) => {
      const other = readEventAwardGrant(ev)
      return (
        other !== null &&
        other.awardId === grant.awardId &&
        other.playerId === grant.playerId
      )
    })
    if (!stillGranted) {
      const filtered = readMatchPlayerAwards(match).filter(
        (item) =>
          !(item.awardId === grant.awardId && item.playerId === grant.playerId),
      )
      const draftMeta = { ...(match.meta ?? {}) }
      if (filtered.length === 0) delete draftMeta[PLAYER_AWARDS_META_KEY]
      else draftMeta[PLAYER_AWARDS_META_KEY] = filtered
      nextMeta = Object.keys(draftMeta).length > 0 ? draftMeta : undefined
    }
  }
  return touchMatch(
    syncMatchOutcome({
      ...match,
      events: nextEvents,
      meta: nextMeta,
    }),
  )
}

export type MoveEventDirection = 'up' | 'down'

/**
 * Reorder one event within its phase, or move it into the adjacent phase when
 * it is already first/last in the current phase. No-op at absolute top/bottom
 * of the whole log, or when the event id is unknown.
 */
export function moveEvent(
  match: Match,
  eventId: string,
  direction: MoveEventDirection,
): Match {
  const buckets = match.phases.map((phase) => ({
    phaseId: phase.id,
    events: match.events.filter((e) => e.phaseId === phase.id),
  }))

  let phaseIdx = -1
  let eventIdx = -1
  for (let i = 0; i < buckets.length; i += 1) {
    const j = buckets[i]!.events.findIndex((e) => e.id === eventId)
    if (j >= 0) {
      phaseIdx = i
      eventIdx = j
      break
    }
  }
  if (phaseIdx < 0 || eventIdx < 0) return match

  const bucket = buckets[phaseIdx]!
  const event = bucket.events[eventIdx]!

  if (direction === 'up') {
    if (eventIdx > 0) {
      const arr = bucket.events
      ;[arr[eventIdx - 1], arr[eventIdx]] = [arr[eventIdx]!, arr[eventIdx - 1]!]
    } else if (phaseIdx > 0) {
      bucket.events.splice(eventIdx, 1)
      const prev = buckets[phaseIdx - 1]!
      prev.events.push({ ...event, phaseId: prev.phaseId })
    } else {
      return match
    }
  } else if (eventIdx < bucket.events.length - 1) {
    const arr = bucket.events
    ;[arr[eventIdx], arr[eventIdx + 1]] = [arr[eventIdx + 1]!, arr[eventIdx]!]
  } else if (phaseIdx < buckets.length - 1) {
    bucket.events.splice(eventIdx, 1)
    const next = buckets[phaseIdx + 1]!
    next.events.unshift({ ...event, phaseId: next.phaseId })
  } else {
    return match
  }

  const known = new Set<string>()
  const events: GameEvent[] = []
  for (const b of buckets) {
    for (const e of b.events) {
      events.push(e)
      known.add(e.id)
    }
  }
  for (const e of match.events) {
    if (!known.has(e.id)) events.push(e)
  }

  return touchMatch(syncMatchOutcome({ ...match, events }))
}

/** Whether the event can move up/down in the phase-ordered log. */
export function canMoveEvent(
  match: Match,
  eventId: string,
  direction: MoveEventDirection,
): boolean {
  let phaseIdx = -1
  let eventIdx = -1
  let phaseLen = 0
  for (let i = 0; i < match.phases.length; i += 1) {
    const phaseId = match.phases[i]!.id
    const inPhase = match.events.filter((e) => e.phaseId === phaseId)
    const j = inPhase.findIndex((e) => e.id === eventId)
    if (j >= 0) {
      phaseIdx = i
      eventIdx = j
      phaseLen = inPhase.length
      break
    }
  }
  if (phaseIdx < 0) return false
  if (direction === 'up') {
    return eventIdx > 0 || phaseIdx > 0
  }
  return eventIdx < phaseLen - 1 || phaseIdx < match.phases.length - 1
}

/**
 * Drag-and-drop reorder: move an event to an explicit phase and 0-based index
 * within that phase. Supports both same-phase and cross-phase drops.
 */
export function reorderEvent(
  match: Match,
  eventId: string,
  targetPhaseId: string,
  targetIndex: number,
): Match {
  if (!match.phases.some((p) => p.id === targetPhaseId)) return match

  const buckets = match.phases.map((phase) => ({
    phaseId: phase.id,
    events: match.events.filter((e) => e.phaseId === phase.id),
  }))

  let fromPhaseIdx = -1
  let fromEventIdx = -1
  for (let i = 0; i < buckets.length; i += 1) {
    const j = buckets[i]!.events.findIndex((e) => e.id === eventId)
    if (j >= 0) {
      fromPhaseIdx = i
      fromEventIdx = j
      break
    }
  }
  if (fromPhaseIdx < 0 || fromEventIdx < 0) return match

  const toPhaseIdx = buckets.findIndex((b) => b.phaseId === targetPhaseId)
  if (toPhaseIdx < 0) return match

  const sourceBucket = buckets[fromPhaseIdx]!
  const targetBucket = buckets[toPhaseIdx]!
  const clampedRaw = Math.max(0, Math.floor(targetIndex))

  // Compute the effective insertion index after removal when moving within the same phase.
  if (fromPhaseIdx === toPhaseIdx) {
    const adjusted = clampedRaw > fromEventIdx ? clampedRaw - 1 : clampedRaw
    const clampedTarget = Math.min(adjusted, sourceBucket.events.length - 1)
    if (clampedTarget === fromEventIdx) return match
    const [moved] = sourceBucket.events.splice(fromEventIdx, 1)
    sourceBucket.events.splice(clampedTarget, 0, moved!)
  } else {
    const [moved] = sourceBucket.events.splice(fromEventIdx, 1)
    const clampedTarget = Math.min(clampedRaw, targetBucket.events.length)
    targetBucket.events.splice(clampedTarget, 0, {
      ...moved!,
      phaseId: targetPhaseId,
    })
  }

  const known = new Set<string>()
  const events: GameEvent[] = []
  for (const b of buckets) {
    for (const e of b.events) {
      events.push(e)
      known.add(e.id)
    }
  }
  for (const e of match.events) {
    if (!known.has(e.id)) events.push(e)
  }

  return touchMatch(syncMatchOutcome({ ...match, events }))
}

export interface UpdateEventPatch {
  text?: string
  phaseId?: string
  images?: GameEvent['images']
  actorPlayerIds?: GameEvent['actorPlayerIds']
  targetPlayerIds?: GameEvent['targetPlayerIds']
  payload?: GameEvent['payload']
  statusApply?: GameEvent['statusApply']
}

/** Update an existing event's text, images, phase, actors, targets, payload, or status patches without changing its identity. */
export function updateEvent(
  match: Match,
  eventId: string,
  patch: UpdateEventPatch,
): Match {
  const existing = match.events.find((e) => e.id === eventId)
  if (!existing) return match
  if (
    patch.phaseId !== undefined &&
    !match.phases.some((p) => p.id === patch.phaseId)
  ) {
    return match
  }

  const nextText =
    patch.text !== undefined ? patch.text.trim() : existing.text
  const nextImages =
    patch.images !== undefined
      ? patch.images.length > 0
        ? patch.images
        : undefined
      : existing.images
  const nextPhaseId = patch.phaseId ?? existing.phaseId
  const nextActorPlayerIds =
    'actorPlayerIds' in patch
      ? patch.actorPlayerIds && patch.actorPlayerIds.length > 0
        ? patch.actorPlayerIds
        : undefined
      : existing.actorPlayerIds
  const nextTargetPlayerIds =
    'targetPlayerIds' in patch
      ? patch.targetPlayerIds && patch.targetPlayerIds.length > 0
        ? patch.targetPlayerIds
        : undefined
      : existing.targetPlayerIds
  const nextPayload =
    'payload' in patch ? (patch.payload ?? {}) : existing.payload
  const nextStatusApply =
    'statusApply' in patch
      ? patch.statusApply && patch.statusApply.length > 0
        ? patch.statusApply
        : undefined
      : existing.statusApply

  return touchMatch(
    syncMatchOutcome({
      ...match,
      events: match.events.map((e) =>
        e.id === eventId
          ? {
              ...e,
              text: nextText,
              phaseId: nextPhaseId,
              images: nextImages,
              actorPlayerIds: nextActorPlayerIds,
              targetPlayerIds: nextTargetPlayerIds,
              payload: nextPayload,
              statusApply: nextStatusApply,
            }
          : e,
      ),
    }),
  )
}

export function touchMatch(match: Match, at = new Date().toISOString()): Match {
  return { ...match, updatedAt: at }
}
