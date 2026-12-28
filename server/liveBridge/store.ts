import crypto from 'node:crypto'

export const LIVE_BRIDGE_EVENT_KINDS = [
  'snapshot',
  'phase_toggle',
  'vote_recorded',
  'execution_marked',
  'seat_state_diff',
  'st_chat_message',
  'roster_sync',
] as const

export type LiveBridgeEventKind = (typeof LIVE_BRIDGE_EVENT_KINDS)[number]

const ALLOWED_EVENT_KIND_SET: ReadonlySet<string> = new Set(LIVE_BRIDGE_EVENT_KINDS)

export interface GrimoireBridgeEvent {
  seq: number
  sessionNonce: string
  occurredAt: string
  kind: LiveBridgeEventKind
  [key: string]: unknown
}

export type LiveBridgeSseMessage =
  | {
      event: 'paired'
      data: { roomId: string; sourceOrigin: string; pairedAt: string }
    }
  | {
      event: 'bridge_event'
      id: number
      data: GrimoireBridgeEvent
    }
  | {
      event: 'closed'
      data: { reason: string }
    }

export type LiveBridgeListener = (msg: LiveBridgeSseMessage) => void

export interface LiveBridgeCreateRoomResult {
  ok: true
  roomId: string
  pairCode: string
  pairCodeExpiresAt: string
  matchId: string | null
}

export interface LiveBridgePairRoomResult {
  ok: true
  roomId: string
  publisherToken: string
  hostDisplayName: string
}

export interface LiveBridgePushEventsResult {
  ok: true
  accepted: number
  lastSeq: number
}

export interface LiveBridgeSubscribeResult {
  ok: true
  roomId: string
  paired: boolean
  lastSeq: number
  replayEvents: GrimoireBridgeEvent[]
  unsubscribe: () => void
}

export interface LiveBridgeErrorResult {
  ok: false
  status: number
  error: string
}

export interface LiveBridgeStoreOptions {
  maxRooms?: number
  maxEventsPerRoom?: number
  pairCodeTtlMs?: number
  idleTtlMs?: number
  maxRoomAgeMs?: number
  cleanupIntervalMs?: number
  now?: () => number
}

export interface LiveBridgeStore {
  createRoom: (params: {
    ownerUserId: string
    hostDisplayName: string
    matchId: string | null
  }) => LiveBridgeCreateRoomResult | LiveBridgeErrorResult
  deleteRoom: (
    roomId: string,
    ownerUserId: string,
  ) => { ok: true } | LiveBridgeErrorResult
  pairRoom: (params: {
    pairCode: string
    sourceOrigin: string
    grimoireVersion: string | null
  }) => LiveBridgePairRoomResult | LiveBridgeErrorResult
  pushEvents: (params: {
    roomId: string
    publisherToken: string
    events: readonly GrimoireBridgeEvent[]
  }) => LiveBridgePushEventsResult | LiveBridgeErrorResult
  subscribe: (params: {
    roomId: string
    ownerUserId: string
    afterSeq: number
    listener: LiveBridgeListener
  }) => LiveBridgeSubscribeResult | LiveBridgeErrorResult
  touchRoom: (roomId: string) => boolean
  cleanupExpired: (nowMs?: number) => number
  getActiveRoomCount: () => number
  close: () => void
  shutdown: () => void
}

interface LiveBridgeRoom {
  roomId: string
  ownerUserId: string
  hostDisplayName: string
  matchId: string | null
  pairCode: string | null
  pairCodeExpiresAtMs: number
  paired: boolean
  pairedAt: string | null
  sourceOrigin: string | null
  grimoireVersion: string | null
  publisherTokenHash: Buffer | null
  createdAtMs: number
  lastActivityAtMs: number
  lastSeq: number
  evictedMaxSeq: number
  seenSeqs: Set<number>
  events: GrimoireBridgeEvent[]
  listeners: Set<LiveBridgeListener>
}

export const DEFAULT_MAX_ROOMS = 200
export const DEFAULT_MAX_EVENTS_PER_ROOM = 300
export const DEFAULT_PAIR_CODE_TTL_MS = 10 * 60 * 1000
export const DEFAULT_IDLE_TTL_MS = 3 * 60 * 60 * 1000
export const DEFAULT_MAX_ROOM_AGE_MS = 8 * 60 * 60 * 1000
export const DEFAULT_CLEANUP_INTERVAL_MS = 60 * 1000

const MAX_EVENTS_PER_BATCH = 200

function sha256Buffer(raw: string): Buffer {
  return crypto.createHash('sha256').update(raw, 'utf8').digest()
}

function generateRoomId(): string {
  return `lbr_${crypto.randomBytes(8).toString('hex')}`
}

function generatePublisherToken(): string {
  return crypto.randomBytes(32).toString('hex')
}

function generateSixDigitCode(existing: ReadonlyMap<string, string>): string | null {
  for (let i = 0; i < 32; i++) {
    const code = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0')
    if (!existing.has(code)) {
      return code
    }
  }
  return null
}

/** Validate an incoming array of `GrimoireBridgeEvent` payloads before accepting them into a room. */
export function validateBridgeEventsBatch(
  rawEvents: unknown,
): { ok: true; events: GrimoireBridgeEvent[] } | LiveBridgeErrorResult {
  if (!Array.isArray(rawEvents)) {
    return { ok: false, status: 400, error: 'events 须为数组' }
  }
  if (rawEvents.length > MAX_EVENTS_PER_BATCH) {
    return {
      ok: false,
      status: 400,
      error: `单次最多提交 ${MAX_EVENTS_PER_BATCH} 条事件`,
    }
  }

  const validated: GrimoireBridgeEvent[] = []
  for (let i = 0; i < rawEvents.length; i++) {
    const item = rawEvents[i]
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      return { ok: false, status: 400, error: `第 ${i + 1} 条事件格式无效` }
    }
    const record = item as Record<string, unknown>
    const seq = record.seq
    if (typeof seq !== 'number' || !Number.isInteger(seq) || seq < 1) {
      return { ok: false, status: 400, error: `第 ${i + 1} 条事件缺少有效正整数 seq` }
    }
    const sessionNonce = record.sessionNonce
    if (
      typeof sessionNonce !== 'string' ||
      sessionNonce.trim().length === 0 ||
      sessionNonce.length > 128
    ) {
      return { ok: false, status: 400, error: `第 ${i + 1} 条事件缺少有效 sessionNonce` }
    }
    const occurredAt = record.occurredAt
    if (
      typeof occurredAt !== 'string' ||
      occurredAt.trim().length === 0 ||
      occurredAt.length > 64
    ) {
      return { ok: false, status: 400, error: `第 ${i + 1} 条事件缺少有效 occurredAt` }
    }
    const kind = record.kind
    if (typeof kind !== 'string' || !ALLOWED_EVENT_KIND_SET.has(kind)) {
      return { ok: false, status: 400, error: `第 ${i + 1} 条事件 kind 不受支持` }
    }
    validated.push(record as GrimoireBridgeEvent)
  }

  return { ok: true, events: validated }
}

/**
 * Pure in-memory bounded room pool for Grimoire live-bridge HTTP + SSE relay.
 * Never persists bridge events to SQLite.
 */
export function createLiveBridgeStore(
  options?: LiveBridgeStoreOptions,
): LiveBridgeStore {
  const maxRooms = options?.maxRooms ?? DEFAULT_MAX_ROOMS
  const maxEventsPerRoom = options?.maxEventsPerRoom ?? DEFAULT_MAX_EVENTS_PER_ROOM
  const pairCodeTtlMs = options?.pairCodeTtlMs ?? DEFAULT_PAIR_CODE_TTL_MS
  const idleTtlMs = options?.idleTtlMs ?? DEFAULT_IDLE_TTL_MS
  const maxRoomAgeMs = options?.maxRoomAgeMs ?? DEFAULT_MAX_ROOM_AGE_MS
  const cleanupIntervalMs = options?.cleanupIntervalMs ?? DEFAULT_CLEANUP_INTERVAL_MS
  const getNow = options?.now ?? (() => Date.now())

  const roomsById = new Map<string, LiveBridgeRoom>()
  const roomIdByOwner = new Map<string, string>()
  const roomIdByPairCode = new Map<string, string>()

  function notifyListeners(
    room: LiveBridgeRoom,
    message: LiveBridgeSseMessage,
  ): void {
    for (const listener of Array.from(room.listeners)) {
      try {
        listener(message)
      } catch {
        room.listeners.delete(listener)
      }
    }
  }

  function destroyRoom(room: LiveBridgeRoom, reason: string): void {
    roomsById.delete(room.roomId)
    if (roomIdByOwner.get(room.ownerUserId) === room.roomId) {
      roomIdByOwner.delete(room.ownerUserId)
    }
    if (room.pairCode && roomIdByPairCode.get(room.pairCode) === room.roomId) {
      roomIdByPairCode.delete(room.pairCode)
    }
    room.pairCode = null
    room.publisherTokenHash = null
    notifyListeners(room, { event: 'closed', data: { reason } })
    room.listeners.clear()
  }

  function cleanupExpired(nowMs = getNow()): number {
    let closedCount = 0
    for (const room of Array.from(roomsById.values())) {
      if (room.pairCode && nowMs >= room.pairCodeExpiresAtMs) {
        if (roomIdByPairCode.get(room.pairCode) === room.roomId) {
          roomIdByPairCode.delete(room.pairCode)
        }
        room.pairCode = null
      }
      if (nowMs - room.createdAtMs >= maxRoomAgeMs) {
        destroyRoom(room, 'max_age_exceeded')
        closedCount += 1
        continue
      }
      if (nowMs - room.lastActivityAtMs >= idleTtlMs) {
        destroyRoom(room, 'idle_timeout')
        closedCount += 1
      }
    }
    return closedCount
  }

  const cleanupTimer =
    cleanupIntervalMs > 0
      ? setInterval(() => {
          cleanupExpired()
        }, cleanupIntervalMs)
      : null
  cleanupTimer?.unref()

  let isClosed = false

  function shutdown(): void {
    if (isClosed) return
    isClosed = true
    if (cleanupTimer) {
      clearInterval(cleanupTimer)
    }
    for (const room of Array.from(roomsById.values())) {
      destroyRoom(room, 'server_shutdown')
    }
    roomsById.clear()
    roomIdByOwner.clear()
    roomIdByPairCode.clear()
  }

  return {
    createRoom({ ownerUserId, hostDisplayName, matchId }) {
      const nowMs = getNow()
      cleanupExpired(nowMs)

      const existingRoomId = roomIdByOwner.get(ownerUserId)
      if (existingRoomId) {
        const existingRoom = roomsById.get(existingRoomId)
        if (existingRoom) {
          destroyRoom(existingRoom, 'replaced_by_new_room')
        } else {
          roomIdByOwner.delete(ownerUserId)
        }
      }

      if (roomsById.size >= maxRooms) {
        return {
          ok: false,
          status: 503,
          error: '当前实时联动房间数已达上限，请稍后再试',
        }
      }

      const pairCode = generateSixDigitCode(roomIdByPairCode)
      if (!pairCode) {
        return {
          ok: false,
          status: 503,
          error: '生成配对码失败，请稍后重试',
        }
      }

      const roomId = generateRoomId()
      const pairCodeExpiresAtMs = nowMs + pairCodeTtlMs
      const room: LiveBridgeRoom = {
        roomId,
        ownerUserId,
        hostDisplayName: hostDisplayName || '说书人',
        matchId,
        pairCode,
        pairCodeExpiresAtMs,
        paired: false,
        pairedAt: null,
        sourceOrigin: null,
        grimoireVersion: null,
        publisherTokenHash: null,
        createdAtMs: nowMs,
        lastActivityAtMs: nowMs,
        lastSeq: 0,
        evictedMaxSeq: 0,
        seenSeqs: new Set<number>(),
        events: [],
        listeners: new Set<LiveBridgeListener>(),
      }

      roomsById.set(roomId, room)
      roomIdByOwner.set(ownerUserId, roomId)
      roomIdByPairCode.set(pairCode, roomId)

      return {
        ok: true,
        roomId,
        pairCode,
        pairCodeExpiresAt: new Date(pairCodeExpiresAtMs).toISOString(),
        matchId,
      }
    },

    deleteRoom(roomId, ownerUserId) {
      const room = roomsById.get(roomId)
      if (!room) {
        return { ok: false, status: 404, error: '联动房间不存在或已关闭' }
      }
      if (room.ownerUserId !== ownerUserId) {
        return { ok: false, status: 403, error: '无权关闭该联动房间' }
      }
      destroyRoom(room, 'deleted_by_owner')
      return { ok: true }
    },

    pairRoom({ pairCode, sourceOrigin, grimoireVersion }) {
      const nowMs = getNow()
      cleanupExpired(nowMs)

      const roomId = roomIdByPairCode.get(pairCode)
      if (!roomId) {
        return { ok: false, status: 401, error: '配对码无效或已过期' }
      }
      const room = roomsById.get(roomId)
      if (!room || room.paired || room.pairCode !== pairCode) {
        roomIdByPairCode.delete(pairCode)
        return { ok: false, status: 401, error: '配对码无效或已过期' }
      }
      if (nowMs >= room.pairCodeExpiresAtMs) {
        roomIdByPairCode.delete(pairCode)
        room.pairCode = null
        return { ok: false, status: 401, error: '配对码已过期，请重新创建房间' }
      }

      // Single-use invalidation immediately upon match
      roomIdByPairCode.delete(pairCode)
      room.pairCode = null

      const publisherToken = generatePublisherToken()
      const pairedAt = new Date(nowMs).toISOString()
      room.publisherTokenHash = sha256Buffer(publisherToken)
      room.paired = true
      room.pairedAt = pairedAt
      room.sourceOrigin = sourceOrigin
      room.grimoireVersion = grimoireVersion
      room.lastActivityAtMs = nowMs

      notifyListeners(room, {
        event: 'paired',
        data: {
          roomId: room.roomId,
          sourceOrigin,
          pairedAt,
        },
      })

      return {
        ok: true,
        roomId: room.roomId,
        publisherToken,
        hostDisplayName: room.hostDisplayName,
      }
    },

    pushEvents({ roomId, publisherToken, events }) {
      const nowMs = getNow()
      cleanupExpired(nowMs)

      const room = roomsById.get(roomId)
      if (!room) {
        return { ok: false, status: 404, error: '联动房间不存在或已关闭' }
      }
      if (!room.paired || !room.publisherTokenHash) {
        return { ok: false, status: 401, error: '房间尚未配对或发布令牌无效' }
      }

      const providedHash = sha256Buffer(publisherToken)
      if (
        providedHash.byteLength !== room.publisherTokenHash.byteLength ||
        !crypto.timingSafeEqual(providedHash, room.publisherTokenHash)
      ) {
        return { ok: false, status: 401, error: '发布令牌无效' }
      }

      room.lastActivityAtMs = nowMs
      let accepted = 0

      for (const ev of events) {
        if (room.seenSeqs.has(ev.seq) || ev.seq <= room.evictedMaxSeq) {
          continue
        }
        room.events.push(ev)
        room.seenSeqs.add(ev.seq)
        if (ev.seq > room.lastSeq) {
          room.lastSeq = ev.seq
        }
        if (room.events.length > maxEventsPerRoom) {
          const overflow = room.events.length - maxEventsPerRoom
          const evicted = room.events.splice(0, overflow)
          for (const old of evicted) {
            room.seenSeqs.delete(old.seq)
            if (old.seq > room.evictedMaxSeq) {
              room.evictedMaxSeq = old.seq
            }
          }
        }
        accepted += 1
        notifyListeners(room, {
          event: 'bridge_event',
          id: ev.seq,
          data: ev,
        })
      }

      return {
        ok: true,
        accepted,
        lastSeq: room.lastSeq,
      }
    },

    subscribe({ roomId, ownerUserId, afterSeq, listener }) {
      const nowMs = getNow()
      cleanupExpired(nowMs)

      const room = roomsById.get(roomId)
      if (!room) {
        return { ok: false, status: 404, error: '联动房间不存在或已关闭' }
      }
      if (room.ownerUserId !== ownerUserId) {
        return { ok: false, status: 403, error: '无权订阅该联动房间' }
      }

      room.lastActivityAtMs = nowMs
      const replayEvents = room.events
        .filter((ev) => ev.seq > afterSeq)
        .sort((a, b) => a.seq - b.seq)

      room.listeners.add(listener)

      return {
        ok: true,
        roomId: room.roomId,
        paired: room.paired,
        lastSeq: room.lastSeq,
        replayEvents,
        unsubscribe: () => {
          room.listeners.delete(listener)
        },
      }
    },

    touchRoom(roomId) {
      const room = roomsById.get(roomId)
      if (!room) return false
      const nowMs = getNow()
      if (nowMs - room.createdAtMs >= maxRoomAgeMs) {
        destroyRoom(room, 'max_age_exceeded')
        return false
      }
      if (nowMs - room.lastActivityAtMs >= idleTtlMs) {
        destroyRoom(room, 'idle_timeout')
        return false
      }
      room.lastActivityAtMs = nowMs
      return true
    },

    cleanupExpired,

    getActiveRoomCount() {
      return roomsById.size
    },

    close: shutdown,
    shutdown,
  }
}
