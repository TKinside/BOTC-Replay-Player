import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  BridgePendingCard,
  BridgeSeatOccupancyEntry,
  BridgeSyncReviewItem,
} from './types'
import {
  clearLiveBridgeSession,
  getLiveBridgeSessionStorageKey,
  LIVE_BRIDGE_SESSION_STORAGE_PREFIX,
  LIVE_BRIDGE_SESSION_TTL_MS,
  loadLiveBridgeSession,
  MAX_PERSISTED_PENDING_CARDS,
  MAX_PERSISTED_SEAT_OCCUPANCY_ENTRIES,
  MAX_PERSISTED_SYNC_REVIEW_ITEMS,
  saveLiveBridgeSession,
} from './sessionStorage'
import {
  liveBridgeController,
  MAX_SSE_RECONNECT_ATTEMPTS,
  SSE_RECONNECT_BACKOFF_MS,
} from '@/ui/hooks/useLiveBridgeSession'

function createMemoryStorage(): Storage {
  const map = new Map<string, string>()
  return {
    get length() {
      return map.size
    },
    clear() {
      map.clear()
    },
    getItem(key: string) {
      return map.get(key) ?? null
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null
    },
    removeItem(key: string) {
      map.delete(key)
    },
    setItem(key: string, value: string) {
      map.set(key, value)
    },
  }
}

function makePendingCard(id: string): BridgePendingCard {
  return {
    id,
    phaseId: 'phase-n1',
    playerId: 'p1',
    playerName: '阿明',
    roleId: 'empath',
    roleName: '共情者',
    turns: [
      {
        seq: 1,
        direction: 'st_to_player',
        senderName: '说书人',
        text: '1',
        occurredAt: '2026-12-28T08:00:00.000Z',
      },
    ],
    suggestedText: '1号共情者得知邻座有1名邪恶玩家',
    eventInput: {
      typeId: 'empath_info',
      text: '1号共情者得知邻座有1名邪恶玩家',
      payload: { count: 1 },
    },
    isSimpleQa: true,
    autoCommitEligible: false,
    needsByokPolish: false,
    sourceSeqs: [1],
    createdAt: '2026-12-28T08:00:00.000Z',
    updatedAt: '2026-12-28T08:00:00.000Z',
  }
}

function makeSyncReviewItem(id: string): BridgeSyncReviewItem {
  return {
    id,
    kind: 'role_change',
    phaseId: 'phase-n2',
    title: '角色变动',
    detail: '1号 阿明 变为 恶魔',
    dedupeKey: `role:${id}`,
    actions: [{ id: 'commit_log', label: '写入日志', tone: 'primary' }],
    createdAt: '2026-12-28T08:05:00.000Z',
    updatedAt: '2026-12-28T08:05:00.000Z',
  }
}

describe('liveBridge sessionStorage helpers', () => {
  it('builds scoped keys and round-trips all session fields', () => {
    const storage = createMemoryStorage()
    const nowMs = Date.parse('2026-12-28T08:00:00.000Z')
    const key = getLiveBridgeSessionStorageKey('match-123')
    expect(key).toBe(`${LIVE_BRIDGE_SESSION_STORAGE_PREFIX}match-123`)

    const occupancy: Record<string, BridgeSeatOccupancyEntry> = {
      p1: { grimoirePlayerId: 'gp-1', isSeated: true },
      p2: { grimoirePlayerId: 'gp-2', isSeated: false },
    }
    const card = makePendingCard('card-1')
    const review = makeSyncReviewItem('rev-1')

    const saved = saveLiveBridgeSession(
      'match-123',
      {
        connectionChannel: 'relay',
        roomId: 'lbr_abc123',
        lastSeq: 42,
        syncMode: 'live_recording',
        autoCommitSimpleQa: true,
        pendingCards: [card],
        syncReviewItems: [review],
        seatOccupancyByPlayerId: occupancy,
      },
      { storage, nowMs },
    )
    expect(saved).toBe(true)

    const loaded = loadLiveBridgeSession('match-123', {
      storage,
      nowMs: nowMs + 60_000,
    })
    expect(loaded).toEqual({
      savedAt: '2026-12-28T08:00:00.000Z',
      connectionChannel: 'relay',
      roomId: 'lbr_abc123',
      lastSeq: 42,
      syncMode: 'live_recording',
      autoCommitSimpleQa: true,
      pendingCards: [card],
      syncReviewItems: [review],
      seatOccupancyByPlayerId: occupancy,
    })

    clearLiveBridgeSession('match-123', { storage })
    expect(loadLiveBridgeSession('match-123', { storage, nowMs })).toBeNull()
  })

  it('expires stored sessions at 6 hours TTL and cleans up expired keys', () => {
    expect(LIVE_BRIDGE_SESSION_TTL_MS).toBe(6 * 60 * 60 * 1000)
    const storage = createMemoryStorage()
    const baseMs = Date.parse('2026-12-28T08:00:00.000Z')

    saveLiveBridgeSession(
      'match-ttl',
      {
        connectionChannel: 'direct',
        roomId: null,
        lastSeq: 9,
        syncMode: 'setup_calibration',
        autoCommitSimpleQa: false,
        pendingCards: [],
        syncReviewItems: [],
        seatOccupancyByPlayerId: {},
      },
      { storage, nowMs: baseMs },
    )

    // 1ms before 6h -> still valid
    expect(
      loadLiveBridgeSession('match-ttl', {
        storage,
        nowMs: baseMs + LIVE_BRIDGE_SESSION_TTL_MS - 1,
      }),
    ).not.toBeNull()

    // At 6h -> expired and removed
    expect(
      loadLiveBridgeSession('match-ttl', {
        storage,
        nowMs: baseMs + LIVE_BRIDGE_SESSION_TTL_MS,
      }),
    ).toBeNull()
    expect(
      storage.getItem(getLiveBridgeSessionStorageKey('match-ttl')),
    ).toBeNull()
  })

  it('enforces entry caps on pendingCards, syncReviewItems, and seatOccupancyByPlayerId', () => {
    const storage = createMemoryStorage()
    const nowMs = Date.parse('2026-12-28T08:00:00.000Z')
    const manyCards = Array.from(
      { length: MAX_PERSISTED_PENDING_CARDS + 15 },
      (_, idx) => makePendingCard(`c-${idx}`),
    )
    const manyReviews = Array.from(
      { length: MAX_PERSISTED_SYNC_REVIEW_ITEMS + 20 },
      (_, idx) => makeSyncReviewItem(`r-${idx}`),
    )
    const manySeats: Record<string, BridgeSeatOccupancyEntry> = {}
    for (let i = 0; i < MAX_PERSISTED_SEAT_OCCUPANCY_ENTRIES + 10; i++) {
      manySeats[`p-${i}`] = { grimoirePlayerId: `gp-${i}`, isSeated: i % 2 === 0 }
    }

    expect(
      saveLiveBridgeSession(
        'match-caps',
        {
          connectionChannel: 'relay',
          roomId: 'lbr_cap',
          lastSeq: 100,
          syncMode: 'live_recording',
          autoCommitSimpleQa: false,
          pendingCards: manyCards,
          syncReviewItems: manyReviews,
          seatOccupancyByPlayerId: manySeats,
        },
        { storage, nowMs },
      ),
    ).toBe(true)

    const loaded = loadLiveBridgeSession('match-caps', { storage, nowMs })
    expect(loaded).not.toBeNull()
    expect(loaded!.pendingCards).toHaveLength(MAX_PERSISTED_PENDING_CARDS)
    expect(loaded!.syncReviewItems).toHaveLength(MAX_PERSISTED_SYNC_REVIEW_ITEMS)
    expect(Object.keys(loaded!.seatOccupancyByPlayerId)).toHaveLength(
      MAX_PERSISTED_SEAT_OCCUPANCY_ENTRIES,
    )
  })

  it('defensively handles corrupted JSON, malformed entries, unavailable storage, and quota errors', () => {
    const storage = createMemoryStorage()
    const nowMs = Date.parse('2026-12-28T08:00:00.000Z')
    const key = getLiveBridgeSessionStorageKey('match-bad')

    storage.setItem(key, '{not-json')
    expect(loadLiveBridgeSession('match-bad', { storage, nowMs })).toBeNull()

    storage.setItem(key, JSON.stringify({ savedAt: 'not-a-date' }))
    expect(loadLiveBridgeSession('match-bad', { storage, nowMs })).toBeNull()

    // Valid root with partially malformed fields -> sanitized cleanly
    storage.setItem(
      key,
      JSON.stringify({
        savedAt: '2026-12-28T08:00:00.000Z',
        connectionChannel: 'invalid_channel',
        roomId: '   ',
        lastSeq: -5,
        syncMode: 'bogus_mode',
        autoCommitSimpleQa: 'yes',
        pendingCards: [{ broken: true }, makePendingCard('ok-card')],
        syncReviewItems: [{ id: 'bad', kind: 'unknown' }, makeSyncReviewItem('ok-rev')],
        seatOccupancyByPlayerId: {
          badSeat: { grimoirePlayerId: 123, isSeated: 'nope' },
          goodSeat: { grimoirePlayerId: 'gp-ok', isSeated: true },
        },
      }),
    )
    const sanitized = loadLiveBridgeSession('match-bad', { storage, nowMs })
    expect(sanitized).toEqual({
      savedAt: '2026-12-28T08:00:00.000Z',
      connectionChannel: null,
      roomId: null,
      lastSeq: 0,
      syncMode: 'setup_calibration',
      autoCommitSimpleQa: true,
      pendingCards: [makePendingCard('ok-card')],
      syncReviewItems: [makeSyncReviewItem('ok-rev')],
      seatOccupancyByPlayerId: {
        goodSeat: { grimoirePlayerId: 'gp-ok', isSeated: true },
      },
    })

    // Null storage -> safe no-op
    expect(
      saveLiveBridgeSession(
        'match-null',
        {
          connectionChannel: 'relay',
          roomId: 'lbr_1',
          lastSeq: 1,
          syncMode: 'live_recording',
          autoCommitSimpleQa: false,
          pendingCards: [],
          syncReviewItems: [],
          seatOccupancyByPlayerId: {},
        },
        { storage: null },
      ),
    ).toBe(false)
    expect(loadLiveBridgeSession('match-null', { storage: null })).toBeNull()
    expect(() => clearLiveBridgeSession('match-null', { storage: null })).not.toThrow()

    // Always-throwing QuotaExceededError storage -> never throws
    const alwaysThrowingStorage: Storage = {
      length: 0,
      clear() {
        throw new Error('QuotaExceededError')
      },
      getItem() {
        throw new Error('SecurityError')
      },
      key() {
        return null
      },
      removeItem() {
        throw new Error('SecurityError')
      },
      setItem() {
        throw new Error('QuotaExceededError')
      },
    }
    expect(
      saveLiveBridgeSession(
        'match-quota',
        {
          connectionChannel: 'relay',
          roomId: 'lbr_q',
          lastSeq: 5,
          syncMode: 'live_recording',
          autoCommitSimpleQa: false,
          pendingCards: [makePendingCard('c1')],
          syncReviewItems: [],
          seatOccupancyByPlayerId: {},
        },
        { storage: alwaysThrowingStorage, nowMs },
      ),
    ).toBe(false)
    expect(
      loadLiveBridgeSession('match-quota', { storage: alwaysThrowingStorage, nowMs }),
    ).toBeNull()
    expect(() =>
      clearLiveBridgeSession('match-quota', { storage: alwaysThrowingStorage }),
    ).not.toThrow()

    // Quota retry succeeds when compact fallback fits
    const smallCapStorage = createMemoryStorage()
    const cappedStorage: Storage = {
      ...smallCapStorage,
      setItem(k: string, v: string) {
        if (v.length > 400) {
          throw new Error('QuotaExceededError')
        }
        smallCapStorage.setItem(k, v)
      },
      getItem: (k: string) => smallCapStorage.getItem(k),
      removeItem: (k: string) => smallCapStorage.removeItem(k),
      clear: () => smallCapStorage.clear(),
      key: (i: number) => smallCapStorage.key(i),
      get length() {
        return smallCapStorage.length
      },
    }
    expect(
      saveLiveBridgeSession(
        'match-compact',
        {
          connectionChannel: 'relay',
          roomId: 'lbr_compact',
          lastSeq: 17,
          syncMode: 'live_recording',
          autoCommitSimpleQa: false,
          pendingCards: [makePendingCard('big-1'), makePendingCard('big-2')],
          syncReviewItems: [],
          seatOccupancyByPlayerId: {},
        },
        { storage: cappedStorage, nowMs },
      ),
    ).toBe(true)
    const compactLoaded = loadLiveBridgeSession('match-compact', {
      storage: cappedStorage,
      nowMs,
    })
    expect(compactLoaded?.roomId).toBe('lbr_compact')
    expect(compactLoaded?.lastSeq).toBe(17)
    expect(compactLoaded?.pendingCards).toEqual([])
  })
})

class MockEventSource {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 2
  static instances: MockEventSource[] = []

  readonly url: string
  readyState = MockEventSource.CONNECTING
  onerror: ((ev: Event) => void) | null = null
  closed = false
  private listeners = new Map<string, Array<(ev: MessageEvent<string>) => void>>()

  constructor(url: string) {
    this.url = url
    MockEventSource.instances.push(this)
  }

  addEventListener(type: string, fn: (ev: MessageEvent<string>) => void): void {
    const list = this.listeners.get(type) ?? []
    list.push(fn)
    this.listeners.set(type, list)
  }

  emit(type: string, data: unknown): void {
    const list = this.listeners.get(type) ?? []
    const evt = { data: JSON.stringify(data) } as MessageEvent<string>
    for (const fn of list) {
      fn(evt)
    }
  }

  triggerError(readyState: number): void {
    this.readyState = readyState
    this.onerror?.({} as Event)
  }

  close(): void {
    this.closed = true
    this.readyState = MockEventSource.CLOSED
  }
}

describe('LiveBridgeController auto-reconnect, health state, and session hydration', () => {
  const originalWindow = globalThis.window
  const originalEventSource = globalThis.EventSource
  const originalFetch = globalThis.fetch

  let mockStorage: Storage
  let postedMessages: unknown[]

  beforeEach(() => {
    vi.useFakeTimers()
    MockEventSource.instances = []
    mockStorage = createMemoryStorage()
    postedMessages = []

    const listeners = new Map<string, Set<EventListener>>()
    const mockWindow = {
      sessionStorage: mockStorage,
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
      addEventListener: (type: string, fn: EventListener) => {
        const set = listeners.get(type) ?? new Set<EventListener>()
        set.add(fn)
        listeners.set(type, set)
      },
      removeEventListener: (type: string, fn: EventListener) => {
        listeners.get(type)?.delete(fn)
      },
      postMessage: (msg: unknown) => {
        postedMessages.push(msg)
      },
      location: { origin: 'http://127.0.0.1:5173' },
    }
    Object.defineProperty(globalThis, 'window', {
      value: mockWindow,
      configurable: true,
      writable: true,
    })
    Object.defineProperty(globalThis, 'EventSource', {
      value: MockEventSource,
      configurable: true,
      writable: true,
    })
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    ) as unknown as typeof fetch
  })

  afterEach(async () => {
    await liveBridgeController.disconnect()
    vi.useRealTimers()
    if (originalWindow === undefined) {
      delete (globalThis as Record<string, unknown>).window
    } else {
      Object.defineProperty(globalThis, 'window', {
        value: originalWindow,
        configurable: true,
        writable: true,
      })
    }
    if (originalEventSource === undefined) {
      delete (globalThis as Record<string, unknown>).EventSource
    } else {
      Object.defineProperty(globalThis, 'EventSource', {
        value: originalEventSource,
        configurable: true,
        writable: true,
      })
    }
    globalThis.fetch = originalFetch
  })

  it('retries transient SSE errors with bounded 2s->4s->8s->15s backoff up to 6 attempts and resets on recovery', async () => {
    expect(SSE_RECONNECT_BACKOFF_MS).toEqual([2000, 4000, 8000, 15000])
    expect(MAX_SSE_RECONNECT_ATTEMPTS).toBe(6)

    liveBridgeController.attachExistingRoom('lbr_retry', 'match-r1', 3)
    expect(MockEventSource.instances).toHaveLength(1)
    MockEventSource.instances[0]!.emit('connected', {
      roomId: 'lbr_retry',
      paired: true,
      lastSeq: 3,
    })
    expect(liveBridgeController.getSnapshot().status).toBe('connected')
    expect(liveBridgeController.getSnapshot().lastEventAt).not.toBeNull()
    expect(liveBridgeController.getSnapshot().reconnecting).toBe(false)

    // Simulate 6 consecutive transient errors (CONNECTING drops)
    const expectedDelays = [2000, 4000, 8000, 15000, 15000, 15000]
    for (let attempt = 1; attempt <= MAX_SSE_RECONNECT_ATTEMPTS; attempt++) {
      const current = MockEventSource.instances[MockEventSource.instances.length - 1]!
      current.triggerError(MockEventSource.CONNECTING)

      const snap = liveBridgeController.getSnapshot()
      expect(snap.reconnecting).toBe(true)
      expect(snap.reconnectAttempt).toBe(attempt)
      expect(snap.maxReconnectAttempts).toBe(6)

      // Not yet reopened 1ms before backoff elapses
      await vi.advanceTimersByTimeAsync(expectedDelays[attempt - 1]! - 1)
      expect(MockEventSource.instances).toHaveLength(attempt)

      // Reopens exactly at backoff boundary
      await vi.advanceTimersByTimeAsync(1)
      expect(MockEventSource.instances).toHaveLength(attempt + 1)
    }

    // 7th error exceeds maxReconnectAttempts -> stops retrying and transitions to error
    const lastEs = MockEventSource.instances[MockEventSource.instances.length - 1]!
    lastEs.triggerError(MockEventSource.CONNECTING)
    const exhausted = liveBridgeController.getSnapshot()
    expect(exhausted.reconnecting).toBe(false)
    expect(exhausted.reconnectAttempt).toBe(6)
    expect(exhausted.status).toBe('error')

    await vi.advanceTimersByTimeAsync(30_000)
    expect(MockEventSource.instances).toHaveLength(7)

    // Manual reconnect resets counters and recovers cleanly
    liveBridgeController.reconnect()
    expect(MockEventSource.instances).toHaveLength(8)
    MockEventSource.instances[7]!.emit('connected', {
      roomId: 'lbr_retry',
      paired: true,
      lastSeq: 5,
    })
    expect(liveBridgeController.getSnapshot().reconnecting).toBe(false)
    expect(liveBridgeController.getSnapshot().reconnectAttempt).toBe(0)
    expect(liveBridgeController.getSnapshot().status).toBe('connected')
    expect(liveBridgeController.getSnapshot().lastSeq).toBe(5)
  })

  it('does not auto-reconnect on explicit closed event, 404 room-gone error, or manual disconnect', async () => {
    // 1. Explicit closed SSE frame
    liveBridgeController.attachExistingRoom('lbr_closed', 'match-c1', 0)
    MockEventSource.instances[0]!.emit('closed', { reason: 'deleted_by_owner' })
    expect(liveBridgeController.getSnapshot().status).toBe('closed')
    expect(liveBridgeController.getSnapshot().reconnecting).toBe(false)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(MockEventSource.instances).toHaveLength(1)

    // 2. Terminal 404 room-gone error on EventSource.CLOSED
    globalThis.fetch = vi.fn(async () =>
      new Response(JSON.stringify({ error: '联动房间不存在或已关闭' }), {
        status: 404,
        headers: { 'content-type': 'application/json' },
      }),
    ) as unknown as typeof fetch

    liveBridgeController.attachExistingRoom('lbr_gone', 'match-c2', 0)
    expect(MockEventSource.instances).toHaveLength(2)
    MockEventSource.instances[1]!.triggerError(MockEventSource.CLOSED)
    await vi.advanceTimersByTimeAsync(100)
    expect(liveBridgeController.getSnapshot().status).toBe('error')
    expect(liveBridgeController.getSnapshot().error).toBe('联动房间不存在或已关闭')
    expect(liveBridgeController.getSnapshot().reconnecting).toBe(false)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(MockEventSource.instances).toHaveLength(2)

    // 3. Manual disconnect cancels an active reconnect timer
    liveBridgeController.attachExistingRoom('lbr_disc', 'match-c3', 0)
    MockEventSource.instances[2]!.triggerError(MockEventSource.CONNECTING)
    expect(liveBridgeController.getSnapshot().reconnecting).toBe(true)
    await liveBridgeController.disconnect()
    expect(liveBridgeController.getSnapshot().reconnecting).toBe(false)
    expect(liveBridgeController.getSnapshot().status).toBe('disconnected')
    await vi.advanceTimersByTimeAsync(20_000)
    expect(MockEventSource.instances).toHaveLength(3)
  })

  it('debounces session persistence, supports snapshotWarnings, hydrates after refresh, and clears storage on disconnect', async () => {
    liveBridgeController.attachExistingRoom('lbr_persist', 'match-p1', 4)
    liveBridgeController.setSyncMode('live_recording', true)
    liveBridgeController.upsertPendingCards([makePendingCard('card-p1')])
    liveBridgeController.upsertSyncReviewItems([makeSyncReviewItem('rev-p1')])
    liveBridgeController.setSnapshotWarnings(['  角色已自动补全  ', ''])
    expect(liveBridgeController.getSnapshot().snapshotWarnings).toEqual([
      '角色已自动补全',
    ])

    // Before debounce elapses -> not written yet
    expect(loadLiveBridgeSession('match-p1', { storage: mockStorage })).toBeNull()

    // After 250ms debounce -> persisted to sessionStorage
    await vi.advanceTimersByTimeAsync(300)
    const persisted = loadLiveBridgeSession('match-p1', { storage: mockStorage })
    expect(persisted).not.toBeNull()
    expect(persisted!.roomId).toBe('lbr_persist')
    expect(persisted!.connectionChannel).toBe('relay')
    expect(persisted!.lastSeq).toBe(4)
    expect(persisted!.syncMode).toBe('live_recording')
    expect(persisted!.pendingCards).toHaveLength(1)
    expect(persisted!.syncReviewItems).toHaveLength(1)

    // Simulate page refresh: disconnect clears storage, so re-seed storage directly to test fresh hydrate
    await liveBridgeController.disconnect()
    expect(loadLiveBridgeSession('match-p1', { storage: mockStorage })).toBeNull()

    saveLiveBridgeSession(
      'match-p1',
      {
        connectionChannel: 'relay',
        roomId: 'lbr_persist',
        lastSeq: 12,
        syncMode: 'live_recording',
        autoCommitSimpleQa: true,
        pendingCards: [makePendingCard('card-p1')],
        syncReviewItems: [makeSyncReviewItem('rev-p1')],
        seatOccupancyByPlayerId: {
          p1: { grimoirePlayerId: 'gp-1', isSeated: true },
        },
      },
      { storage: mockStorage },
    )

    const hydrated = liveBridgeController.hydrateMatchSession('match-p1')
    expect(hydrated).toBe(true)
    const snap = liveBridgeController.getSnapshot()
    expect(snap.matchId).toBe('match-p1')
    expect(snap.roomId).toBe('lbr_persist')
    expect(snap.lastSeq).toBe(12)
    expect(snap.syncMode).toBe('live_recording')
    expect(snap.autoCommitSimpleQa).toBe(true)
    expect(snap.pendingCards).toHaveLength(1)
    expect(snap.syncReviewItems).toHaveLength(1)
    expect(MockEventSource.instances[MockEventSource.instances.length - 1]!.url).toContain(
      'afterSeq=12',
    )

    // Calling hydrateMatchSession again while active is a safe no-op
    expect(liveBridgeController.hydrateMatchSession('match-p1')).toBe(false)

    // Explicit disconnect clears persisted session
    await liveBridgeController.disconnect()
    expect(loadLiveBridgeSession('match-p1', { storage: mockStorage })).toBeNull()
  })
})
