import type {
  BridgeReminderToken,
  GrimoireBridgeEvent,
  GrimoireBridgePhaseToggleEvent,
  GrimoireBridgeSeatStateDiffEvent,
} from './types'

export const DEFAULT_BRIDGE_DEBOUNCE_MS = 6000

export interface BridgeDebouncerOptions {
  /** Debounce window in ms for seat_state_diff anti-slip cancellation. Defaults to 6000. */
  debounceMs?: number
  /** Optional debounce window in ms for `phase_toggle` anti-slip cancellation. Defaults to 0 (immediate). */
  phaseToggleDebounceMs?: number
  /** Whether a committed `phase_toggle` automatically flushes pending diffs before emitting the toggle. Defaults to true. */
  flushOnPhaseToggle?: boolean
  /** Maximum tracked seq keys for idempotent deduplication. Defaults to 2000. */
  maxSeenSeqs?: number
}

export interface BridgeDebouncerPushResult {
  accepted: boolean
  duplicate: boolean
  /** Events ready to apply immediately in chronological order. */
  immediate: GrimoireBridgeEvent[]
  /** True when a seat_state_diff or phase_toggle completely cancelled an existing pending entry (flip-flop). */
  cancelled: boolean
}

export interface BridgeDebouncer {
  readonly debounceMs: number
  readonly phaseToggleDebounceMs: number
  push(event: GrimoireBridgeEvent, nowMs?: number): BridgeDebouncerPushResult
  flushDue(nowMs?: number): GrimoireBridgeEvent[]
  flushAll(): GrimoireBridgeEvent[]
  getPendingCount(): number
  getPendingEvents(): GrimoireBridgeEvent[]
  getNextDueAtMs(): number | null
  hasSeenSeq(seq: number, sessionNonce?: string): boolean
  reset(): void
}

interface PendingSeatDiffBucket {
  seatIndex: number
  playerName: string
  sessionNonce: string
  firstSeq: number
  lastSeq: number
  occurredAt: string
  dueAtMs: number
  hasRoleChange: boolean
  initialRoleId?: string
  currentRoleId?: string
  hasDeadChange: boolean
  initialIsDead?: boolean
  currentIsDead?: boolean
  addedReminders: Map<string, BridgeReminderToken>
  removedReminders: Map<string, BridgeReminderToken>
}

interface PendingPhaseToggleBucket {
  event: GrimoireBridgePhaseToggleEvent
  prevIsNight: boolean
  dueAtMs: number
}

function reminderKey(token: BridgeReminderToken): string {
  const role = token.role.trim().toLowerCase()
  const name = token.name.trim().toLowerCase()
  return `${role}::${name}`
}

function bucketHasEffectiveChanges(bucket: PendingSeatDiffBucket): boolean {
  return (
    bucket.hasRoleChange ||
    bucket.hasDeadChange ||
    bucket.addedReminders.size > 0 ||
    bucket.removedReminders.size > 0
  )
}

function materializeBucket(
  bucket: PendingSeatDiffBucket,
): GrimoireBridgeSeatStateDiffEvent {
  const added = [...bucket.addedReminders.values()]
  const removed = [...bucket.removedReminders.values()]
  return {
    kind: 'seat_state_diff',
    seq: bucket.lastSeq,
    sessionNonce: bucket.sessionNonce,
    occurredAt: bucket.occurredAt,
    seatIndex: bucket.seatIndex,
    playerName: bucket.playerName,
    ...(bucket.hasRoleChange
      ? {
          roleId: bucket.currentRoleId,
          ...(bucket.initialRoleId !== undefined
            ? { prevRoleId: bucket.initialRoleId }
            : {}),
        }
      : {}),
    ...(bucket.hasDeadChange
      ? {
          isDead: bucket.currentIsDead,
          ...(bucket.initialIsDead !== undefined
            ? { prevIsDead: bucket.initialIsDead }
            : {}),
        }
      : {}),
    ...(added.length > 0 ? { addedReminders: added } : {}),
    ...(removed.length > 0 ? { removedReminders: removed } : {}),
  }
}

function mergeSeatDiffIntoBucket(
  bucket: PendingSeatDiffBucket,
  event: GrimoireBridgeSeatStateDiffEvent,
  dueAtMs: number,
): void {
  bucket.playerName = event.playerName || bucket.playerName
  bucket.sessionNonce = event.sessionNonce
  bucket.lastSeq = Math.max(bucket.lastSeq, event.seq)
  bucket.occurredAt = event.occurredAt
  bucket.dueAtMs = dueAtMs

  if (event.roleId !== undefined && event.roleId !== event.prevRoleId) {
    if (!bucket.hasRoleChange) {
      bucket.hasRoleChange = true
      bucket.initialRoleId = event.prevRoleId
      bucket.currentRoleId = event.roleId
    } else {
      bucket.currentRoleId = event.roleId
      if (
        bucket.initialRoleId !== undefined &&
        bucket.currentRoleId === bucket.initialRoleId
      ) {
        bucket.hasRoleChange = false
        bucket.initialRoleId = undefined
        bucket.currentRoleId = undefined
      }
    }
  }

  if (event.isDead !== undefined && event.isDead !== event.prevIsDead) {
    if (!bucket.hasDeadChange) {
      bucket.hasDeadChange = true
      bucket.initialIsDead =
        event.prevIsDead !== undefined ? event.prevIsDead : !event.isDead
      bucket.currentIsDead = event.isDead
    } else {
      bucket.currentIsDead = event.isDead
      if (
        bucket.initialIsDead !== undefined &&
        bucket.currentIsDead === bucket.initialIsDead
      ) {
        bucket.hasDeadChange = false
        bucket.initialIsDead = undefined
        bucket.currentIsDead = undefined
      }
    }
  }

  if (event.addedReminders) {
    for (const token of event.addedReminders) {
      const key = reminderKey(token)
      if (bucket.removedReminders.has(key)) {
        bucket.removedReminders.delete(key)
      } else {
        bucket.addedReminders.set(key, { role: token.role, name: token.name })
      }
    }
  }

  if (event.removedReminders) {
    for (const token of event.removedReminders) {
      const key = reminderKey(token)
      if (bucket.addedReminders.has(key)) {
        bucket.addedReminders.delete(key)
      } else {
        bucket.removedReminders.set(key, { role: token.role, name: token.name })
      }
    }
  }
}

/**
 * Create an anti-slip debouncer for Grimoire bridge events.
 *
 * - Deduplicates repeated `(sessionNonce, seq)` events idempotently.
 * - Buffers `seat_state_diff` events per seat for `debounceMs` (default 6000ms) and cancels flip-flops
 *   (e.g., adding then removing the same reminder or toggling `isDead`/`roleId` back within window).
 * - Optionally buffers `phase_toggle` for `phaseToggleDebounceMs` (default 0) and cancels
 *   flip-flops back to the previous night/day parity within the window.
 * - Passes `roster_sync` and other non-debounced events through immediately.
 */
export function createBridgeDebouncer(
  options?: BridgeDebouncerOptions,
): BridgeDebouncer {
  const debounceMs = Math.max(
    0,
    options?.debounceMs ?? DEFAULT_BRIDGE_DEBOUNCE_MS,
  )
  const phaseToggleDebounceMs = Math.max(0, options?.phaseToggleDebounceMs ?? 0)
  const flushOnPhaseToggle = options?.flushOnPhaseToggle ?? true
  const maxSeenSeqs = Math.max(64, options?.maxSeenSeqs ?? 2000)

  const seenSeqKeys = new Set<string>()
  const seenSeqOrder: string[] = []
  const pendingBySeat = new Map<number, PendingSeatDiffBucket>()
  let pendingPhaseToggle: PendingPhaseToggleBucket | null = null
  let lastKnownIsNight: boolean | null = null

  const makeSeqKey = (seq: number, sessionNonce: string): string =>
    `${sessionNonce}:${seq}`

  const recordSeq = (seq: number, sessionNonce: string): boolean => {
    const key = makeSeqKey(seq, sessionNonce)
    if (seenSeqKeys.has(key)) return false
    seenSeqKeys.add(key)
    seenSeqOrder.push(key)
    if (seenSeqOrder.length > maxSeenSeqs) {
      const evicted = seenSeqOrder.shift()
      if (evicted) seenSeqKeys.delete(evicted)
    }
    return true
  }

  const flushSeatBuckets = (
    predicate: (bucket: PendingSeatDiffBucket) => boolean,
  ): GrimoireBridgeSeatStateDiffEvent[] => {
    const flushed: PendingSeatDiffBucket[] = []
    for (const [seatIndex, bucket] of pendingBySeat.entries()) {
      if (!predicate(bucket)) continue
      pendingBySeat.delete(seatIndex)
      if (bucketHasEffectiveChanges(bucket)) {
        flushed.push(bucket)
      }
    }
    flushed.sort((a, b) => a.firstSeq - b.firstSeq || a.lastSeq - b.lastSeq)
    return flushed.map(materializeBucket)
  }

  const flushPendingPhaseToggle = (): GrimoireBridgeEvent[] => {
    if (!pendingPhaseToggle) return []
    const toggle = pendingPhaseToggle.event
    pendingPhaseToggle = null
    lastKnownIsNight = toggle.isNight
    if (flushOnPhaseToggle) {
      const priorDiffs = flushSeatBuckets((b) => b.firstSeq <= toggle.seq)
      return [...priorDiffs, toggle]
    }
    return [toggle]
  }

  return {
    debounceMs,
    phaseToggleDebounceMs,

    push(
      event: GrimoireBridgeEvent,
      nowMs: number = Date.now(),
    ): BridgeDebouncerPushResult {
      if (!recordSeq(event.seq, event.sessionNonce)) {
        return {
          accepted: false,
          duplicate: true,
          immediate: [],
          cancelled: false,
        }
      }

      if (event.kind === 'snapshot') {
        lastKnownIsNight = event.isNight
        pendingPhaseToggle = null
        return {
          accepted: true,
          duplicate: false,
          immediate: [event],
          cancelled: false,
        }
      }

      if (event.kind === 'phase_toggle') {
        if (phaseToggleDebounceMs > 0) {
          const dueAtMs = nowMs + phaseToggleDebounceMs
          if (pendingPhaseToggle) {
            if (event.isNight === pendingPhaseToggle.prevIsNight) {
              pendingPhaseToggle = null
              return {
                accepted: true,
                duplicate: false,
                immediate: [],
                cancelled: true,
              }
            }
            pendingPhaseToggle = {
              event,
              prevIsNight: pendingPhaseToggle.prevIsNight,
              dueAtMs,
            }
            return {
              accepted: true,
              duplicate: false,
              immediate: [],
              cancelled: false,
            }
          }
          const prevIsNight =
            lastKnownIsNight !== null ? lastKnownIsNight : !event.isNight
          if (lastKnownIsNight !== null && event.isNight === lastKnownIsNight) {
            return {
              accepted: true,
              duplicate: false,
              immediate: [],
              cancelled: true,
            }
          }
          pendingPhaseToggle = {
            event,
            prevIsNight,
            dueAtMs,
          }
          return {
            accepted: true,
            duplicate: false,
            immediate: [],
            cancelled: false,
          }
        }

        lastKnownIsNight = event.isNight
        if (flushOnPhaseToggle) {
          const flushed = flushSeatBuckets(() => true)
          return {
            accepted: true,
            duplicate: false,
            immediate: [...flushed, event],
            cancelled: false,
          }
        }
        return {
          accepted: true,
          duplicate: false,
          immediate: [event],
          cancelled: false,
        }
      }

      if (event.kind !== 'seat_state_diff') {
        // roster_sync, vote_recorded, execution_marked, st_chat_message pass through immediately
        return {
          accepted: true,
          duplicate: false,
          immediate: [event],
          cancelled: false,
        }
      }

      const dueAtMs = nowMs + debounceMs
      const existing = pendingBySeat.get(event.seatIndex)
      if (existing) {
        mergeSeatDiffIntoBucket(existing, event, dueAtMs)
        if (!bucketHasEffectiveChanges(existing)) {
          pendingBySeat.delete(event.seatIndex)
          return {
            accepted: true,
            duplicate: false,
            immediate: [],
            cancelled: true,
          }
        }
        return {
          accepted: true,
          duplicate: false,
          immediate: [],
          cancelled: false,
        }
      }

      const fresh: PendingSeatDiffBucket = {
        seatIndex: event.seatIndex,
        playerName: event.playerName,
        sessionNonce: event.sessionNonce,
        firstSeq: event.seq,
        lastSeq: event.seq,
        occurredAt: event.occurredAt,
        dueAtMs,
        hasRoleChange: false,
        hasDeadChange: false,
        addedReminders: new Map(),
        removedReminders: new Map(),
      }
      mergeSeatDiffIntoBucket(fresh, event, dueAtMs)
      if (!bucketHasEffectiveChanges(fresh)) {
        return {
          accepted: true,
          duplicate: false,
          immediate: [],
          cancelled: true,
        }
      }
      pendingBySeat.set(event.seatIndex, fresh)
      return {
        accepted: true,
        duplicate: false,
        immediate: [],
        cancelled: false,
      }
    },

    flushDue(nowMs: number = Date.now()): GrimoireBridgeEvent[] {
      const out: GrimoireBridgeEvent[] = []
      if (pendingPhaseToggle && pendingPhaseToggle.dueAtMs <= nowMs) {
        out.push(...flushPendingPhaseToggle())
      }
      const dueDiffs = flushSeatBuckets((bucket) => bucket.dueAtMs <= nowMs)
      out.push(...dueDiffs)
      return out
    },

    flushAll(): GrimoireBridgeEvent[] {
      const out: GrimoireBridgeEvent[] = []
      if (pendingPhaseToggle) {
        out.push(...flushPendingPhaseToggle())
      }
      out.push(...flushSeatBuckets(() => true))
      return out
    },

    getPendingCount(): number {
      return pendingBySeat.size + (pendingPhaseToggle ? 1 : 0)
    },

    getPendingEvents(): GrimoireBridgeEvent[] {
      const seatEvents: GrimoireBridgeEvent[] = [...pendingBySeat.values()]
        .filter(bucketHasEffectiveChanges)
        .sort((a, b) => a.firstSeq - b.firstSeq || a.lastSeq - b.lastSeq)
        .map(materializeBucket)
      if (pendingPhaseToggle) {
        seatEvents.push(pendingPhaseToggle.event)
        seatEvents.sort((a, b) => a.seq - b.seq)
      }
      return seatEvents
    },

    getNextDueAtMs(): number | null {
      let earliest: number | null = pendingPhaseToggle
        ? pendingPhaseToggle.dueAtMs
        : null
      for (const bucket of pendingBySeat.values()) {
        if (earliest === null || bucket.dueAtMs < earliest) {
          earliest = bucket.dueAtMs
        }
      }
      return earliest
    },

    hasSeenSeq(seq: number, sessionNonce?: string): boolean {
      if (sessionNonce !== undefined) {
        return seenSeqKeys.has(makeSeqKey(seq, sessionNonce))
      }
      const suffix = `:${seq}`
      for (const key of seenSeqKeys) {
        if (key.endsWith(suffix)) return true
      }
      return false
    },

    reset(): void {
      seenSeqKeys.clear()
      seenSeqOrder.length = 0
      pendingBySeat.clear()
      pendingPhaseToggle = null
      lastKnownIsNight = null
    },
  }
}
