import type {
  BridgePendingCard,
  BridgeSeatOccupancyEntry,
  BridgeSyncReviewItem,
  BridgeSyncReviewKind,
  LiveBridgeSyncMode,
} from './types'

export const LIVE_BRIDGE_SESSION_STORAGE_PREFIX = 'botc:live-bridge-session:v1:'
export const LIVE_BRIDGE_SESSION_TTL_MS = 6 * 60 * 60 * 1000
export const MAX_PERSISTED_PENDING_CARDS = 60
export const MAX_PERSISTED_SYNC_REVIEW_ITEMS = 80
export const MAX_PERSISTED_SEAT_OCCUPANCY_ENTRIES = 64

export type PersistedLiveBridgeChannel = 'relay' | 'direct' | null

export interface PersistedLiveBridgeSession {
  savedAt: string
  connectionChannel: PersistedLiveBridgeChannel
  roomId: string | null
  lastSeq: number
  syncMode: LiveBridgeSyncMode
  autoCommitSimpleQa: boolean
  pendingCards: BridgePendingCard[]
  syncReviewItems: BridgeSyncReviewItem[]
  seatOccupancyByPlayerId: Record<string, BridgeSeatOccupancyEntry>
}

export type PersistedLiveBridgeSessionInput = Omit<
  PersistedLiveBridgeSession,
  'savedAt' | 'pendingCards' | 'syncReviewItems'
> & {
  savedAt?: string
  pendingCards: readonly BridgePendingCard[]
  syncReviewItems: readonly BridgeSyncReviewItem[]
}

export interface LiveBridgeSessionStorageOptions {
  storage?: Storage | null
  nowMs?: number
  ttlMs?: number
}

const VALID_SYNC_MODES: ReadonlySet<string> = new Set<LiveBridgeSyncMode>([
  'setup_calibration',
  'live_recording',
])

const VALID_SYNC_REVIEW_KINDS: ReadonlySet<string> =
  new Set<BridgeSyncReviewKind>([
    'role_change',
    'life_change',
    'reminder_change',
    'cognitive_override',
    'execution_mark',
    'seat_relocated',
    'seat_removed',
    'snapshot_conflict',
  ])

function resolveStorage(customStorage?: Storage | null): Storage | null {
  if (customStorage !== undefined) {
    return customStorage
  }
  if (typeof window === 'undefined') {
    return null
  }
  try {
    return window.sessionStorage ?? null
  } catch {
    return null
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function sanitizeChannel(value: unknown): PersistedLiveBridgeChannel {
  if (value === 'relay' || value === 'direct') return value
  return null
}

function sanitizeRoomId(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

function sanitizeLastSeq(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0
  }
  return Math.floor(value)
}

function sanitizeSyncMode(value: unknown): LiveBridgeSyncMode {
  if (typeof value === 'string' && VALID_SYNC_MODES.has(value)) {
    return value as LiveBridgeSyncMode
  }
  return 'setup_calibration'
}

function isValidPendingCard(item: unknown): item is BridgePendingCard {
  if (!isPlainRecord(item)) return false
  if (
    typeof item.id !== 'string' ||
    typeof item.phaseId !== 'string' ||
    typeof item.playerId !== 'string' ||
    typeof item.playerName !== 'string' ||
    typeof item.suggestedText !== 'string' ||
    typeof item.createdAt !== 'string' ||
    typeof item.updatedAt !== 'string'
  ) {
    return false
  }
  if (!Array.isArray(item.turns) || !Array.isArray(item.sourceSeqs)) {
    return false
  }
  if (!isPlainRecord(item.eventInput)) return false
  if (
    typeof item.eventInput.typeId !== 'string' ||
    typeof item.eventInput.text !== 'string' ||
    !isPlainRecord(item.eventInput.payload)
  ) {
    return false
  }
  return true
}

function isValidSyncReviewItem(item: unknown): item is BridgeSyncReviewItem {
  if (!isPlainRecord(item)) return false
  if (
    typeof item.id !== 'string' ||
    typeof item.kind !== 'string' ||
    !VALID_SYNC_REVIEW_KINDS.has(item.kind) ||
    typeof item.phaseId !== 'string' ||
    typeof item.title !== 'string' ||
    typeof item.detail !== 'string' ||
    typeof item.dedupeKey !== 'string' ||
    typeof item.createdAt !== 'string' ||
    typeof item.updatedAt !== 'string'
  ) {
    return false
  }
  if (!Array.isArray(item.actions)) return false
  return true
}

function sanitizePendingCards(raw: unknown): BridgePendingCard[] {
  if (!Array.isArray(raw)) return []
  const result: BridgePendingCard[] = []
  for (const item of raw) {
    if (result.length >= MAX_PERSISTED_PENDING_CARDS) break
    if (isValidPendingCard(item)) {
      result.push(item)
    }
  }
  return result
}

function sanitizeSyncReviewItems(raw: unknown): BridgeSyncReviewItem[] {
  if (!Array.isArray(raw)) return []
  const result: BridgeSyncReviewItem[] = []
  for (const item of raw) {
    if (result.length >= MAX_PERSISTED_SYNC_REVIEW_ITEMS) break
    if (isValidSyncReviewItem(item)) {
      result.push(item)
    }
  }
  return result
}

function sanitizeSeatOccupancy(
  raw: unknown,
): Record<string, BridgeSeatOccupancyEntry> {
  if (!isPlainRecord(raw)) return {}
  const result: Record<string, BridgeSeatOccupancyEntry> = {}
  let count = 0
  for (const [playerId, entry] of Object.entries(raw)) {
    if (count >= MAX_PERSISTED_SEAT_OCCUPANCY_ENTRIES) break
    if (!playerId.trim() || !isPlainRecord(entry)) continue
    if (
      typeof entry.grimoirePlayerId !== 'string' ||
      typeof entry.isSeated !== 'boolean'
    ) {
      continue
    }
    result[playerId] = {
      grimoirePlayerId: entry.grimoirePlayerId,
      isSeated: entry.isSeated,
    }
    count += 1
  }
  return result
}

/** Build the sessionStorage key scoped to a single match ID. */
export function getLiveBridgeSessionStorageKey(matchId: string): string {
  return `${LIVE_BRIDGE_SESSION_STORAGE_PREFIX}${matchId.trim()}`
}

/**
 * Defensively persist live-bridge session state for refresh recovery.
 * Never throws when sessionStorage is unavailable, blocked, or over quota.
 */
export function saveLiveBridgeSession(
  matchId: string,
  input: PersistedLiveBridgeSessionInput,
  options?: Pick<LiveBridgeSessionStorageOptions, 'storage' | 'nowMs'>,
): boolean {
  const cleanMatchId = matchId.trim()
  if (!cleanMatchId) return false
  const storage = resolveStorage(options?.storage)
  if (!storage) return false

  const nowMs = options?.nowMs ?? Date.now()
  const savedAt =
    typeof input.savedAt === 'string' && Number.isFinite(Date.parse(input.savedAt))
      ? input.savedAt
      : new Date(nowMs).toISOString()

  const payload: PersistedLiveBridgeSession = {
    savedAt,
    connectionChannel: sanitizeChannel(input.connectionChannel),
    roomId: sanitizeRoomId(input.roomId),
    lastSeq: sanitizeLastSeq(input.lastSeq),
    syncMode: sanitizeSyncMode(input.syncMode),
    autoCommitSimpleQa: Boolean(input.autoCommitSimpleQa),
    pendingCards: sanitizePendingCards(input.pendingCards),
    syncReviewItems: sanitizeSyncReviewItems(input.syncReviewItems),
    seatOccupancyByPlayerId: sanitizeSeatOccupancy(input.seatOccupancyByPlayerId),
  }

  const key = getLiveBridgeSessionStorageKey(cleanMatchId)
  try {
    storage.setItem(key, JSON.stringify(payload))
    return true
  } catch {
    // Retry once without heavy embedded snapshot payloads or cards if quota is tight
    if (
      payload.pendingCards.length > 0 ||
      payload.syncReviewItems.length > 0
    ) {
      const compactPayload: PersistedLiveBridgeSession = {
        ...payload,
        pendingCards: [],
        syncReviewItems: [],
      }
      try {
        storage.setItem(key, JSON.stringify(compactPayload))
        return true
      } catch {
        return false
      }
    }
    return false
  }
}

/**
 * Defensively load and validate a persisted live-bridge session for a match.
 * Returns null if missing, malformed, expired past TTL, or when storage throws.
 */
export function loadLiveBridgeSession(
  matchId: string,
  options?: LiveBridgeSessionStorageOptions,
): PersistedLiveBridgeSession | null {
  const cleanMatchId = matchId.trim()
  if (!cleanMatchId) return null
  const storage = resolveStorage(options?.storage)
  if (!storage) return null

  const key = getLiveBridgeSessionStorageKey(cleanMatchId)
  let raw: string | null = null
  try {
    raw = storage.getItem(key)
  } catch {
    return null
  }
  if (!raw) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isPlainRecord(parsed)) return null

  if (typeof parsed.savedAt !== 'string') return null
  const savedAtMs = Date.parse(parsed.savedAt)
  if (!Number.isFinite(savedAtMs)) return null

  const nowMs = options?.nowMs ?? Date.now()
  const ttlMs = options?.ttlMs ?? LIVE_BRIDGE_SESSION_TTL_MS
  if (nowMs - savedAtMs >= ttlMs) {
    try {
      storage.removeItem(key)
    } catch {
      // Ignore cleanup failure
    }
    return null
  }

  return {
    savedAt: parsed.savedAt,
    connectionChannel: sanitizeChannel(parsed.connectionChannel),
    roomId: sanitizeRoomId(parsed.roomId),
    lastSeq: sanitizeLastSeq(parsed.lastSeq),
    syncMode: sanitizeSyncMode(parsed.syncMode),
    autoCommitSimpleQa: Boolean(parsed.autoCommitSimpleQa),
    pendingCards: sanitizePendingCards(parsed.pendingCards),
    syncReviewItems: sanitizeSyncReviewItems(parsed.syncReviewItems),
    seatOccupancyByPlayerId: sanitizeSeatOccupancy(
      parsed.seatOccupancyByPlayerId,
    ),
  }
}

/** Safely clear any persisted live-bridge session for a match. Never throws. */
export function clearLiveBridgeSession(
  matchId: string,
  options?: Pick<LiveBridgeSessionStorageOptions, 'storage'>,
): void {
  const cleanMatchId = matchId.trim()
  if (!cleanMatchId) return
  const storage = resolveStorage(options?.storage)
  if (!storage) return

  try {
    storage.removeItem(getLiveBridgeSessionStorageKey(cleanMatchId))
  } catch {
    // Ignore storage removal errors
  }
}
