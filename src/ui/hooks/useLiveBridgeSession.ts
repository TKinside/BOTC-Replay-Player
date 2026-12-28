import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import type { StatusPatch } from '@/domain'
import {
  DEFAULT_BRIDGE_DEBOUNCE_MS,
  DEFAULT_GUIDED_DEDUPE_WINDOW_MS,
  createBridgeDebouncer,
  type BridgeDebouncer,
  type BridgeFilteredChatterItem,
  type BridgePendingCard,
  type BridgeSeatOccupancyEntry,
  type BridgeSyncReviewItem,
  type GrimoireBridgeEvent,
  type GuidedHudCommand,
  type GuidedHudSyncState,
  type GuidedStatusCommitRecord,
  type LiveBridgeSyncMode,
} from '@/lib/liveBridge'
import {
  buildLiveBridgeStreamUrl,
  createLiveBridgeRoom,
  deleteLiveBridgeRoom,
  pairLiveBridgeRoom,
  pushLiveBridgeEvents,
  type SimulatorEventPayload,
} from '../lib/liveBridgeApi'
import {
  clearLiveBridgeSession,
  loadLiveBridgeSession,
  saveLiveBridgeSession,
} from '@/lib/liveBridge/sessionStorage'

export const SSE_RECONNECT_BACKOFF_MS = [2000, 4000, 8000, 15000] as const
export const MAX_SSE_RECONNECT_ATTEMPTS = 6

const SESSION_PERSIST_DEBOUNCE_MS = 250
const TERMINAL_PROBE_TIMEOUT_MS = 4000

export type LiveBridgeSessionStatus =
  | 'disconnected'
  | 'creating'
  | 'waiting_pair'
  | 'connected'
  | 'paused'
  | 'closed'
  | 'error'

export type LiveBridgeConnectionChannel = 'relay' | 'direct' | null

export interface DirectSendChatParams {
  seatIndex?: number
  playerId?: string
  playerName?: string
  text: string
}

export interface DirectSendChatResult {
  ok: boolean
  error?: string
  playerId?: string
  formattedMessage?: string
  wraithNotifiedCount?: number
}

const DIRECT_SEND_CHAT_TIMEOUT_MS = 6000

export interface LiveBridgeSessionSnapshot {
  roomId: string | null
  matchId: string | null
  mode: 'auto_create' | 'attached'
  status: LiveBridgeSessionStatus
  connectionChannel: LiveBridgeConnectionChannel
  extensionDetected: boolean
  directGrimoireReady: boolean
  directIsSpectator: boolean
  pairCode: string | null
  pairCodeExpiresAt: string | null
  paired: boolean
  sourceOrigin: string | null
  lastSeq: number
  error: string | null
  drawerOpen: boolean
  autoCommitSimpleQa: boolean
  syncMode: LiveBridgeSyncMode
  syncModeManualOverride: boolean
  seatOccupancyByPlayerId: Record<string, BridgeSeatOccupancyEntry>
  syncReviewItems: readonly BridgeSyncReviewItem[]
  lastBridgeCreatedPhaseId: string | null
  pendingCards: readonly BridgePendingCard[]
  filteredChatter: readonly BridgeFilteredChatterItem[]
  wraithStrippedCount: number
  pendingDebouncedCount: number
  simulatorPaired: boolean
  simulatorIsNight: boolean
  reconnecting: boolean
  reconnectAttempt: number
  maxReconnectAttempts: number
  lastEventAt: string | null
  snapshotWarnings: readonly string[]
}

const DIRECT_CHANNEL = 'botc-folio-direct'

type BridgeEventDispatchHandler = (events: GrimoireBridgeEvent[]) => void

function createSessionNonce(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `sim-${crypto.randomUUID().slice(0, 8)}`
  }
  return `sim-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

const INITIAL_SNAPSHOT: LiveBridgeSessionSnapshot = {
  roomId: null,
  matchId: null,
  mode: 'attached',
  status: 'disconnected',
  connectionChannel: null,
  extensionDetected: false,
  directGrimoireReady: false,
  directIsSpectator: false,
  pairCode: null,
  pairCodeExpiresAt: null,
  paired: false,
  sourceOrigin: null,
  lastSeq: 0,
  error: null,
  drawerOpen: false,
  autoCommitSimpleQa: false,
  syncMode: 'setup_calibration',
  syncModeManualOverride: false,
  seatOccupancyByPlayerId: {},
  syncReviewItems: [],
  lastBridgeCreatedPhaseId: null,
  pendingCards: [],
  filteredChatter: [],
  wraithStrippedCount: 0,
  pendingDebouncedCount: 0,
  simulatorPaired: false,
  simulatorIsNight: true,
  reconnecting: false,
  reconnectAttempt: 0,
  maxReconnectAttempts: MAX_SSE_RECONNECT_ATTEMPTS,
  lastEventAt: null,
  snapshotWarnings: [],
}

/**
 * Module-level singleton controller so navigating from Home (`auto_create`) to
 * Editor (`attached`) preserves the live EventSource, roomId, debouncer, and simulator token.
 */
class LiveBridgeController {
  private state: LiveBridgeSessionSnapshot = { ...INITIAL_SNAPSHOT }
  private readonly listeners = new Set<() => void>()
  private eventSource: EventSource | null = null
  private debouncer: BridgeDebouncer = createBridgeDebouncer({
    debounceMs: DEFAULT_BRIDGE_DEBOUNCE_MS,
    phaseToggleDebounceMs: 3000,
  })
  private debounceTimerId: number | null = null
  private reconnectTimerId: number | null = null
  private persistTimerId: number | null = null
  private probeAbortController: AbortController | null = null
  private streamGeneration = 0
  private terminalStreamClosed = false
  private lastHydratedMatchId: string | null = null
  private activeHookMounts = 0
  private unloadListenerAttached = false
  private activeHandler: BridgeEventDispatchHandler | null = null
  private queuedEvents: GrimoireBridgeEvent[] = []
  private pausedEvents: GrimoireBridgeEvent[] = []
  private settledByPhase = new Map<string, Set<string>>()

  // Simulator publisher credentials kept across Home -> Editor navigation
  private simulatorToken: string | null = null
  private simulatorRoomId: string | null = null
  private simulatorSessionNonce: string = createSessionNonce()
  private simulatorSeq = 0
  private directListenerAttached = false
  private chatReqSeq = 0
  private pendingChatRequests = new Map<
    string,
    { resolve: (result: DirectSendChatResult) => void; timerId: number }
  >()
  private hudCommandHandlers = new Set<(command: GuidedHudCommand) => void>()
  private editorTabHandlers = new Set<
    (tab: 'log' | 'export' | 'replay') => void
  >()
  private guidedStatusCommits: GuidedStatusCommitRecord[] = []

  private preserveExtensionState(): Pick<
    LiveBridgeSessionSnapshot,
    'extensionDetected' | 'directGrimoireReady' | 'directIsSpectator'
  > {
    return {
      extensionDetected: this.state.extensionDetected,
      directGrimoireReady: this.state.directGrimoireReady,
      directIsSpectator: this.state.directIsSpectator,
    }
  }

  private handleDirectWindowMessage = (evt: MessageEvent): void => {
    if (typeof window === 'undefined' || evt.source !== window) return
    const data = evt.data as Record<string, unknown> | null
    if (!data || typeof data !== 'object' || data.channel !== DIRECT_CHANNEL) {
      return
    }
    const msgType = data.type
    if (msgType === 'extension_hello') {
      const ready = Boolean(data.grimoireReady)
      this.setState({
        extensionDetected: true,
        directGrimoireReady: ready,
        directIsSpectator: ready && Boolean(data.isSpectator),
      })
      return
    }
    if (msgType === 'grimoire_status') {
      const ready = Boolean(data.grimoireReady)
      this.setState({
        extensionDetected: true,
        directGrimoireReady: ready,
        directIsSpectator: ready && Boolean(data.isSpectator),
      })
      return
    }
    if (msgType === 'direct_error') {
      const message =
        typeof data.error === 'string' && data.error.trim()
          ? data.error.trim()
          : 'Direct connection failed'
      this.setState({
        error: message,
        ...(this.state.connectionChannel === 'direct' && !this.state.paired
          ? { status: 'error' as const }
          : {}),
      })
      return
    }
    if (msgType === 'direct_connected') {
      const origin =
        typeof data.sourceOrigin === 'string' && data.sourceOrigin.trim()
          ? data.sourceOrigin.trim()
          : 'https://botcgrimoire.top'
      this.setState({
        extensionDetected: true,
        connectionChannel: 'direct',
        paired: true,
        sourceOrigin: origin,
        status: this.state.status === 'paused' ? 'paused' : 'connected',
        drawerOpen:
          this.state.mode === 'attached' ? true : this.state.drawerOpen,
        error: null,
        reconnecting: false,
        reconnectAttempt: 0,
        lastEventAt: new Date().toISOString(),
      })
      return
    }
    if (msgType === 'direct_disconnected') {
      if (this.state.connectionChannel === 'direct') {
        this.setState({
          connectionChannel: null,
          paired: false,
          status: 'disconnected',
        })
      }
      return
    }
    if (msgType === 'direct_send_chat_result') {
      const requestId =
        typeof data.requestId === 'string' ? data.requestId : ''
      const pending = requestId
        ? this.pendingChatRequests.get(requestId)
        : undefined
      if (pending) {
        if (typeof window !== 'undefined') {
          window.clearTimeout(pending.timerId)
        }
        this.pendingChatRequests.delete(requestId)
        pending.resolve({
          ok: Boolean(data.ok),
          ...(typeof data.error === 'string' && data.error.trim()
            ? { error: data.error.trim() }
            : {}),
          ...(typeof data.playerId === 'string'
            ? { playerId: data.playerId }
            : {}),
          ...(typeof data.formattedMessage === 'string'
            ? { formattedMessage: data.formattedMessage }
            : {}),
          ...(typeof data.wraithNotifiedCount === 'number'
            ? { wraithNotifiedCount: data.wraithNotifiedCount }
            : {}),
        })
      }
      return
    }
    if (msgType === 'hud_command') {
      const command = data.command as GuidedHudCommand | undefined
      if (command && typeof command === 'object' && typeof command.kind === 'string') {
        for (const handler of this.hudCommandHandlers) {
          handler(command)
        }
      }
      return
    }
    if (msgType === 'flush_debouncer_due') {
      this.flushDueNow()
      return
    }
    if (msgType === 'switch_editor_tab') {
      const targetTab = data.tab
      if (
        targetTab === 'log' ||
        targetTab === 'export' ||
        targetTab === 'replay'
      ) {
        for (const handler of this.editorTabHandlers) {
          handler(targetTab)
        }
      }
      return
    }
    if (msgType === 'direct_event') {
      const event = data.event as GrimoireBridgeEvent | undefined
      if (
        event &&
        typeof event === 'object' &&
        typeof event.kind === 'string' &&
        typeof event.seq === 'number'
      ) {
        if (this.state.connectionChannel !== 'direct') {
          this.setState({
            connectionChannel: 'direct',
            paired: true,
            status: this.state.status === 'paused' ? 'paused' : 'connected',
          })
        }
        this.ingestIncomingBridgeEvent(event)
      }
    }
  }

  ensureDirectListener(): void {
    if (typeof window === 'undefined' || this.directListenerAttached) return
    this.directListenerAttached = true
    window.addEventListener('message', this.handleDirectWindowMessage)
  }

  pingExtension(): void {
    if (typeof window === 'undefined') return
    this.ensureDirectListener()
    window.postMessage({ channel: DIRECT_CHANNEL, type: 'folio_ping' }, '*')
  }

  connectDirect(options?: {
    mode?: 'auto_create' | 'attached'
    matchId?: string | null
  }): void {
    if (typeof window === 'undefined') return
    this.ensureDirectListener()
    this.terminalStreamClosed = true
    this.streamGeneration += 1
    this.clearReconnectTimer()
    this.clearDebounceTimer()
    this.closeEventSourceOnly()
    this.debouncer.reset()
    this.queuedEvents = []
    this.pausedEvents = []
    this.settledByPhase.clear()
    this.lastHydratedMatchId = null

    const nextMode = options?.mode ?? this.state.mode
    const nextMatchId =
      options && 'matchId' in options
        ? (options.matchId ?? null)
        : this.state.matchId

    this.setState({
      ...INITIAL_SNAPSHOT,
      ...this.preserveExtensionState(),
      mode: nextMode,
      matchId: nextMatchId,
      connectionChannel: 'direct',
      status: 'waiting_pair',
      error: null,
      autoCommitSimpleQa: this.state.autoCommitSimpleQa,
      drawerOpen: nextMode === 'attached',
    })
    window.postMessage(
      { channel: DIRECT_CHANNEL, type: 'folio_direct_connect' },
      '*',
    )
  }

  setError(error: string | null): void {
    this.setState({ error })
  }

  setMode(mode: 'auto_create' | 'attached'): void {
    this.setState({
      mode,
      ...(mode === 'auto_create' ? { matchId: null } : {}),
    })
  }

  requestDirectSnapshot(options?: {
    mode?: 'auto_create' | 'attached'
  }): void {
    if (typeof window === 'undefined') return
    this.ensureDirectListener()
    const patch: Partial<LiveBridgeSessionSnapshot> = {}
    if (this.state.error) patch.error = null
    if (options?.mode) {
      patch.mode = options.mode
      if (options.mode === 'auto_create') {
        patch.matchId = null
      }
    }
    if (Object.keys(patch).length > 0) {
      this.setState(patch)
    }
    window.postMessage(
      { channel: DIRECT_CHANNEL, type: 'folio_request_snapshot' },
      '*',
    )
  }

  private clearPendingChatRequests(reason: string): void {
    for (const [reqId, pending] of this.pendingChatRequests.entries()) {
      if (typeof window !== 'undefined') {
        window.clearTimeout(pending.timerId)
      }
      this.pendingChatRequests.delete(reqId)
      pending.resolve({ ok: false, error: reason })
    }
  }

  sendDirectChat(params: DirectSendChatParams): Promise<DirectSendChatResult> {
    if (typeof window === 'undefined') {
      return Promise.resolve({ ok: false, error: '浏览器环境不可用' })
    }
    const cleanText = params.text.trim()
    if (!cleanText) {
      return Promise.resolve({ ok: false, error: '发送内容不能为空' })
    }
    this.ensureDirectListener()
    this.chatReqSeq += 1
    const requestId = `gc-${Date.now().toString(36)}-${this.chatReqSeq}`

    return new Promise<DirectSendChatResult>((resolve) => {
      const timerId = window.setTimeout(() => {
        if (!this.pendingChatRequests.has(requestId)) return
        this.pendingChatRequests.delete(requestId)
        resolve({
          ok: false,
          error: '发送超时（6 秒未收到魔典响应，请确认魔典扩展已启用且处于说书人视角）',
        })
      }, DIRECT_SEND_CHAT_TIMEOUT_MS)

      this.pendingChatRequests.set(requestId, { resolve, timerId })
      window.postMessage(
        {
          channel: DIRECT_CHANNEL,
          type: 'folio_send_chat',
          requestId,
          ...(params.seatIndex !== undefined
            ? { seatIndex: params.seatIndex }
            : {}),
          ...(params.playerId ? { playerId: params.playerId } : {}),
          ...(params.playerName ? { playerName: params.playerName } : {}),
          text: cleanText,
        },
        '*',
      )
    })
  }

  publishHudState(state: GuidedHudSyncState | null): void {
    if (typeof window === 'undefined') return
    this.ensureDirectListener()
    window.postMessage(
      {
        channel: DIRECT_CHANNEL,
        type: 'folio_hud_state',
        state,
      },
      '*',
    )
  }

  registerHudCommandHandler(
    handler: (command: GuidedHudCommand) => void,
  ): () => void {
    this.ensureDirectListener()
    this.hudCommandHandlers.add(handler)
    return () => {
      this.hudCommandHandlers.delete(handler)
    }
  }

  registerEditorTabHandler(
    handler: (tab: 'log' | 'export' | 'replay') => void,
  ): () => void {
    this.ensureDirectListener()
    this.editorTabHandlers.add(handler)
    return () => {
      this.editorTabHandlers.delete(handler)
    }
  }

  recordGuidedStatusCommit(
    patches: readonly StatusPatch[],
    nowMs: number = Date.now(),
  ): void {
    if (patches.length === 0) return
    this.guidedStatusCommits = this.guidedStatusCommits.filter(
      (rec) => nowMs - rec.committedAtMs <= DEFAULT_GUIDED_DEDUPE_WINDOW_MS,
    )
    this.guidedStatusCommits.push({
      committedAtMs: nowMs,
      patches: patches.map((p) => ({ ...p })),
    })
  }

  getRecentGuidedStatusCommits(
    nowMs: number = Date.now(),
  ): GuidedStatusCommitRecord[] {
    this.guidedStatusCommits = this.guidedStatusCommits.filter(
      (rec) => nowMs - rec.committedAtMs <= DEFAULT_GUIDED_DEDUPE_WINDOW_MS,
    )
    return this.guidedStatusCommits
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  getSnapshot = (): LiveBridgeSessionSnapshot => this.state

  private hasPersistableSessionState(s: LiveBridgeSessionSnapshot): boolean {
    if (!s.matchId) return false
    return (
      s.connectionChannel !== null ||
      s.roomId !== null ||
      s.pendingCards.length > 0 ||
      s.syncReviewItems.length > 0 ||
      s.lastSeq > 0 ||
      Object.keys(s.seatOccupancyByPlayerId).length > 0 ||
      s.syncMode !== 'setup_calibration' ||
      s.autoCommitSimpleQa
    )
  }

  private clearPersistTimer(): void {
    if (this.persistTimerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.persistTimerId)
      this.persistTimerId = null
    }
  }

  private flushPendingPersistNow(): void {
    this.clearPersistTimer()
    const s = this.state
    if (!s.matchId || !this.hasPersistableSessionState(s)) return
    saveLiveBridgeSession(s.matchId, {
      connectionChannel: s.connectionChannel,
      roomId: s.roomId,
      lastSeq: s.lastSeq,
      syncMode: s.syncMode,
      autoCommitSimpleQa: s.autoCommitSimpleQa,
      pendingCards: s.pendingCards,
      syncReviewItems: s.syncReviewItems,
      seatOccupancyByPlayerId: s.seatOccupancyByPlayerId,
    })
  }

  private schedulePersistSession(): void {
    if (!this.hasPersistableSessionState(this.state)) return
    this.clearPersistTimer()
    if (typeof window === 'undefined') {
      this.flushPendingPersistNow()
      return
    }
    this.persistTimerId = window.setTimeout(() => {
      this.persistTimerId = null
      this.flushPendingPersistNow()
    }, SESSION_PERSIST_DEBOUNCE_MS)
  }

  private handlePageHide = (): void => {
    if (this.persistTimerId !== null) {
      this.flushPendingPersistNow()
    }
    this.clearReconnectTimer()
  }

  private ensureUnloadListener(): void {
    if (typeof window === 'undefined' || this.unloadListenerAttached) return
    this.unloadListenerAttached = true
    window.addEventListener('pagehide', this.handlePageHide)
  }

  mountHook(): () => void {
    this.activeHookMounts += 1
    this.ensureUnloadListener()
    return () => {
      this.activeHookMounts = Math.max(0, this.activeHookMounts - 1)
      queueMicrotask(() => {
        if (this.activeHookMounts === 0) {
          if (this.persistTimerId !== null) {
            this.flushPendingPersistNow()
          }
          this.clearReconnectTimer()
          if (this.state.reconnecting) {
            this.setState({ reconnecting: false }, { skipPersist: true })
          }
        }
      })
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.reconnectTimerId)
      this.reconnectTimerId = null
    }
    if (this.probeAbortController) {
      this.probeAbortController.abort()
      this.probeAbortController = null
    }
  }

  private setState(
    patch: Partial<LiveBridgeSessionSnapshot>,
    options?: { skipPersist?: boolean },
  ): void {
    const prev = this.state
    const next: LiveBridgeSessionSnapshot = { ...prev, ...patch }
    this.state = next
    if (!options?.skipPersist && next.matchId) {
      const persistedChanged =
        next.matchId !== prev.matchId ||
        next.connectionChannel !== prev.connectionChannel ||
        next.roomId !== prev.roomId ||
        next.lastSeq !== prev.lastSeq ||
        next.syncMode !== prev.syncMode ||
        next.autoCommitSimpleQa !== prev.autoCommitSimpleQa ||
        next.pendingCards !== prev.pendingCards ||
        next.syncReviewItems !== prev.syncReviewItems ||
        next.seatOccupancyByPlayerId !== prev.seatOccupancyByPlayerId
      if (persistedChanged) {
        this.schedulePersistSession()
      }
    }
    for (const listener of this.listeners) {
      listener()
    }
  }

  private clearDebounceTimer(): void {
    if (this.debounceTimerId !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.debounceTimerId)
      this.debounceTimerId = null
    }
  }

  private scheduleDebounceFlush(): void {
    this.clearDebounceTimer()
    const nextDue = this.debouncer.getNextDueAtMs()
    if (nextDue === null || typeof window === 'undefined') return
    const delayMs = Math.max(15, nextDue - Date.now())
    this.debounceTimerId = window.setTimeout(() => {
      this.debounceTimerId = null
      const flushed = this.debouncer.flushDue(Date.now())
      this.setState({ pendingDebouncedCount: this.debouncer.getPendingCount() })
      if (flushed.length > 0) {
        this.dispatchEvents(flushed)
      }
      this.scheduleDebounceFlush()
    }, delayMs)
  }

  private closeEventSourceOnly(): void {
    if (this.eventSource) {
      this.eventSource.close()
      this.eventSource = null
    }
  }

  private dispatchEvents(events: GrimoireBridgeEvent[]): void {
    if (events.length === 0) return
    if (this.activeHandler) {
      this.activeHandler(events)
    } else {
      this.queuedEvents.push(...events)
    }
  }

  private ingestIncomingBridgeEvent(event: GrimoireBridgeEvent): void {
    const nowIso = new Date().toISOString()
    if (event.seq > this.state.lastSeq) {
      this.setState({ lastSeq: event.seq, lastEventAt: nowIso })
    } else {
      this.setState({ lastEventAt: nowIso }, { skipPersist: true })
    }
    if (this.state.status === 'paused') {
      this.pausedEvents.push(event)
      return
    }
    const result = this.debouncer.push(event, Date.now())
    this.setState({ pendingDebouncedCount: this.debouncer.getPendingCount() })
    this.scheduleDebounceFlush()
    if (result.immediate.length > 0) {
      this.dispatchEvents(result.immediate)
    }
  }

  private async probeStreamTerminalError(
    roomId: string,
    afterSeq: number,
    generation: number,
  ): Promise<{ terminal: true; message: string } | { terminal: false }> {
    if (typeof fetch !== 'function') {
      return { terminal: false }
    }
    if (this.probeAbortController) {
      this.probeAbortController.abort()
    }
    const controller = new AbortController()
    this.probeAbortController = controller
    const timeoutId =
      typeof window !== 'undefined'
        ? window.setTimeout(() => controller.abort(), TERMINAL_PROBE_TIMEOUT_MS)
        : null

    try {
      const url = buildLiveBridgeStreamUrl(roomId, afterSeq)
      const res = await fetch(url, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        signal: controller.signal,
      })
      if (generation !== this.streamGeneration) {
        controller.abort()
        return { terminal: false }
      }
      if (res.status === 401 || res.status === 403 || res.status === 404) {
        let message =
          res.status === 401
            ? '请先登录云端账号'
            : res.status === 403
              ? '无权访问该联动房间'
              : '联动房间不存在或已关闭'
        try {
          const data = (await res.json()) as { error?: unknown } | null
          if (data && typeof data.error === 'string' && data.error.trim()) {
            message = data.error.trim()
          }
        } catch {
          // Use fallback message
        }
        return { terminal: true, message }
      }
      // Close any probed 200 SSE stream or non-terminal 5xx response immediately
      controller.abort()
      return { terminal: false }
    } catch {
      return { terminal: false }
    } finally {
      if (timeoutId !== null && typeof window !== 'undefined') {
        window.clearTimeout(timeoutId)
      }
      if (this.probeAbortController === controller) {
        this.probeAbortController = null
      }
    }
  }

  private scheduleSseReconnect(
    roomId: string,
    generation: number,
    nextAttempt: number,
  ): void {
    if (
      generation !== this.streamGeneration ||
      this.terminalStreamClosed ||
      this.state.connectionChannel !== 'relay' ||
      this.state.roomId !== roomId
    ) {
      return
    }
    if (nextAttempt > MAX_SSE_RECONNECT_ATTEMPTS) {
      this.clearReconnectTimer()
      this.setState({
        reconnecting: false,
        reconnectAttempt: MAX_SSE_RECONNECT_ATTEMPTS,
        status: 'error',
        error: 'SSE stream closed',
      })
      return
    }
    const delayMs =
      SSE_RECONNECT_BACKOFF_MS[
        Math.min(nextAttempt - 1, SSE_RECONNECT_BACKOFF_MS.length - 1)
      ]!
    this.clearReconnectTimer()
    this.setState({
      reconnecting: true,
      reconnectAttempt: nextAttempt,
      error: null,
    })
    if (typeof window === 'undefined') return
    this.reconnectTimerId = window.setTimeout(() => {
      this.reconnectTimerId = null
      if (
        generation !== this.streamGeneration ||
        this.terminalStreamClosed ||
        this.state.connectionChannel !== 'relay' ||
        this.state.roomId !== roomId
      ) {
        return
      }
      this.openStream(roomId, this.state.lastSeq, {
        preserveReconnectAttempt: true,
        generation,
      })
    }, delayMs)
  }

  private openStream(
    roomId: string,
    afterSeq?: number,
    options?: { preserveReconnectAttempt?: boolean; generation?: number },
  ): void {
    this.closeEventSourceOnly()
    if (!options?.preserveReconnectAttempt) {
      this.clearReconnectTimer()
      this.terminalStreamClosed = false
      this.streamGeneration += 1
    }
    const generation = options?.generation ?? this.streamGeneration
    if (typeof EventSource === 'undefined') return

    const url = buildLiveBridgeStreamUrl(roomId, afterSeq)
    const es = new EventSource(url, { withCredentials: true })
    this.eventSource = es

    es.addEventListener('connected', (evt) => {
      if (this.eventSource !== es || generation !== this.streamGeneration) return
      try {
        const data = JSON.parse((evt as MessageEvent<string>).data) as {
          roomId?: string
          paired?: boolean
          lastSeq?: number
        }
        const paired = Boolean(data.paired || this.state.paired)
        const nextSeq =
          typeof data.lastSeq === 'number'
            ? Math.max(this.state.lastSeq, data.lastSeq)
            : this.state.lastSeq
        this.setState({
          paired,
          lastSeq: nextSeq,
          status:
            this.state.status === 'paused'
              ? 'paused'
              : paired
                ? 'connected'
                : 'waiting_pair',
          error: null,
          reconnecting: false,
          reconnectAttempt: 0,
          lastEventAt: new Date().toISOString(),
        })
      } catch {
        // Ignore malformed connected frame
      }
    })

    es.addEventListener('paired', (evt) => {
      if (this.eventSource !== es || generation !== this.streamGeneration) return
      const nowIso = new Date().toISOString()
      try {
        const data = JSON.parse((evt as MessageEvent<string>).data) as {
          sourceOrigin?: string
        }
        this.setState({
          paired: true,
          sourceOrigin: data.sourceOrigin ?? this.state.sourceOrigin,
          status: this.state.status === 'paused' ? 'paused' : 'connected',
          error: null,
          reconnecting: false,
          reconnectAttempt: 0,
          lastEventAt: nowIso,
        })
      } catch {
        this.setState({
          paired: true,
          status: this.state.status === 'paused' ? 'paused' : 'connected',
          error: null,
          reconnecting: false,
          reconnectAttempt: 0,
          lastEventAt: nowIso,
        })
      }
    })

    es.addEventListener('bridge_event', (evt) => {
      if (this.eventSource !== es || generation !== this.streamGeneration) return
      try {
        const parsed = JSON.parse(
          (evt as MessageEvent<string>).data,
        ) as GrimoireBridgeEvent
        if (parsed && typeof parsed.kind === 'string' && typeof parsed.seq === 'number') {
          this.ingestIncomingBridgeEvent(parsed)
        }
      } catch {
        // Ignore malformed bridge_event frame
      }
    })

    es.addEventListener('closed', (evt) => {
      if (this.eventSource !== es || generation !== this.streamGeneration) return
      let reason = ''
      try {
        const data = JSON.parse((evt as MessageEvent<string>).data) as {
          reason?: string
        }
        reason = data.reason ?? ''
      } catch {
        // Ignore
      }
      this.terminalStreamClosed = true
      this.streamGeneration += 1
      this.clearReconnectTimer()
      this.closeEventSourceOnly()
      this.setState({
        status: 'closed',
        error: reason || null,
        reconnecting: false,
        reconnectAttempt: 0,
      })
    })

    es.onerror = () => {
      if (this.eventSource !== es || generation !== this.streamGeneration) return
      if (
        this.terminalStreamClosed ||
        this.state.connectionChannel !== 'relay' ||
        this.state.roomId !== roomId
      ) {
        this.closeEventSourceOnly()
        return
      }
      const wasClosed = es.readyState === EventSource.CLOSED
      this.closeEventSourceOnly()
      const nextAttempt = this.state.reconnectAttempt + 1

      if (wasClosed) {
        void this.probeStreamTerminalError(
          roomId,
          this.state.lastSeq,
          generation,
        ).then((probe) => {
          if (
            generation !== this.streamGeneration ||
            this.terminalStreamClosed ||
            this.state.connectionChannel !== 'relay' ||
            this.state.roomId !== roomId
          ) {
            return
          }
          if (probe.terminal) {
            this.terminalStreamClosed = true
            this.clearReconnectTimer()
            this.setState({
              status: 'error',
              error: probe.message,
              reconnecting: false,
              reconnectAttempt: 0,
            })
            return
          }
          this.scheduleSseReconnect(roomId, generation, nextAttempt)
        })
        return
      }

      this.scheduleSseReconnect(roomId, generation, nextAttempt)
    }
  }

  registerHandler(handler: BridgeEventDispatchHandler): () => void {
    this.activeHandler = handler
    if (this.queuedEvents.length > 0) {
      const drained = this.queuedEvents
      this.queuedEvents = []
      handler(drained)
    }
    return () => {
      if (this.activeHandler === handler) {
        this.activeHandler = null
      }
    }
  }

  async createRoom(options: {
    mode: 'auto_create' | 'attached'
    matchId?: string | null
  }): Promise<void> {
    this.terminalStreamClosed = false
    this.streamGeneration += 1
    this.clearReconnectTimer()
    this.clearDebounceTimer()
    this.closeEventSourceOnly()
    this.debouncer.reset()
    this.queuedEvents = []
    this.pausedEvents = []
    this.settledByPhase.clear()
    this.guidedStatusCommits = []
    this.clearPendingChatRequests('连接已断开')
    this.publishHudState(null)
    this.simulatorToken = null
    this.simulatorRoomId = null
    this.simulatorSessionNonce = createSessionNonce()
    this.simulatorSeq = 0
    this.lastHydratedMatchId = null

    this.setState({
      ...INITIAL_SNAPSHOT,
      ...this.preserveExtensionState(),
      mode: options.mode,
      matchId: options.matchId ?? null,
      connectionChannel: 'relay',
      status: 'creating',
      autoCommitSimpleQa: this.state.autoCommitSimpleQa,
      drawerOpen: options.mode === 'attached',
    })

    try {
      const created = await createLiveBridgeRoom(options.matchId ?? null)
      this.setState({
        roomId: created.roomId,
        matchId: created.matchId ?? options.matchId ?? null,
        pairCode: created.pairCode,
        pairCodeExpiresAt: created.pairCodeExpiresAt,
        status: 'waiting_pair',
        paired: false,
        error: null,
      })
      this.openStream(created.roomId, 0)
    } catch (err) {
      this.setState({
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      })
    }
  }

  attachExistingRoom(roomId: string, matchId: string, afterSeq = 0): void {
    if (this.state.roomId === roomId && this.eventSource) {
      this.setState({
        matchId,
        mode: 'attached',
        drawerOpen: true,
      })
      return
    }
    this.terminalStreamClosed = false
    this.streamGeneration += 1
    this.clearReconnectTimer()
    this.clearDebounceTimer()
    this.closeEventSourceOnly()
    this.debouncer.reset()
    this.queuedEvents = []
    this.pausedEvents = []

    this.setState({
      ...INITIAL_SNAPSHOT,
      ...this.preserveExtensionState(),
      roomId,
      matchId,
      mode: 'attached',
      connectionChannel: 'relay',
      status: 'waiting_pair',
      lastSeq: afterSeq,
      drawerOpen: true,
      autoCommitSimpleQa: this.state.autoCommitSimpleQa,
    })
    this.openStream(roomId, afterSeq)
  }

  bindToMatch(matchId: string, lastAppliedSeq: number, isNight?: boolean): void {
    this.setState({
      matchId,
      mode: 'attached',
      drawerOpen: true,
      lastSeq: Math.max(this.state.lastSeq, lastAppliedSeq),
      ...(typeof isNight === 'boolean' ? { simulatorIsNight: isNight } : {}),
    })
  }

  reconnect(): void {
    if (!this.state.roomId) return
    this.terminalStreamClosed = false
    this.clearReconnectTimer()
    this.setState({
      status: this.state.paired ? 'connected' : 'waiting_pair',
      error: null,
      reconnecting: false,
      reconnectAttempt: 0,
    })
    this.openStream(this.state.roomId, this.state.lastSeq)
  }

  hydrateMatchSession(matchId: string): boolean {
    const cleanMatchId = matchId.trim()
    if (!cleanMatchId) return false
    if (
      this.state.matchId === cleanMatchId &&
      (this.eventSource !== null ||
        (this.state.connectionChannel === 'direct' &&
          this.state.status !== 'disconnected'))
    ) {
      return false
    }
    if (this.lastHydratedMatchId === cleanMatchId) {
      return false
    }

    const persisted = loadLiveBridgeSession(cleanMatchId)
    if (!persisted) return false

    this.lastHydratedMatchId = cleanMatchId
    const nextSeq = Math.max(this.state.lastSeq, persisted.lastSeq)
    const hasPendingWork =
      persisted.pendingCards.length > 0 || persisted.syncReviewItems.length > 0

    if (persisted.connectionChannel === 'relay' && persisted.roomId) {
      this.setState(
        {
          ...INITIAL_SNAPSHOT,
          ...this.preserveExtensionState(),
          matchId: cleanMatchId,
          mode: 'attached',
          connectionChannel: 'relay',
          roomId: persisted.roomId,
          lastSeq: nextSeq,
          status: 'waiting_pair',
          drawerOpen: true,
          autoCommitSimpleQa: persisted.autoCommitSimpleQa,
          syncMode: persisted.syncMode,
          pendingCards: persisted.pendingCards,
          syncReviewItems: persisted.syncReviewItems,
          seatOccupancyByPlayerId: persisted.seatOccupancyByPlayerId,
        },
        { skipPersist: true },
      )
      this.openStream(persisted.roomId, nextSeq)
      return true
    }

    if (persisted.connectionChannel === 'direct') {
      this.setState(
        {
          ...INITIAL_SNAPSHOT,
          ...this.preserveExtensionState(),
          matchId: cleanMatchId,
          mode: 'attached',
          connectionChannel: 'direct',
          roomId: null,
          lastSeq: nextSeq,
          status: 'waiting_pair',
          drawerOpen: true,
          autoCommitSimpleQa: persisted.autoCommitSimpleQa,
          syncMode: persisted.syncMode,
          pendingCards: persisted.pendingCards,
          syncReviewItems: persisted.syncReviewItems,
          seatOccupancyByPlayerId: persisted.seatOccupancyByPlayerId,
        },
        { skipPersist: true },
      )
      this.pingExtension()
      return true
    }

    this.setState(
      {
        ...INITIAL_SNAPSHOT,
        ...this.preserveExtensionState(),
        matchId: cleanMatchId,
        mode: 'attached',
        connectionChannel: null,
        roomId: null,
        lastSeq: nextSeq,
        status: 'disconnected',
        drawerOpen: hasPendingWork,
        autoCommitSimpleQa: persisted.autoCommitSimpleQa,
        syncMode: persisted.syncMode,
        pendingCards: persisted.pendingCards,
        syncReviewItems: persisted.syncReviewItems,
        seatOccupancyByPlayerId: persisted.seatOccupancyByPlayerId,
      },
      { skipPersist: true },
    )
    return true
  }

  setSnapshotWarnings(warnings: readonly string[]): void {
    const cleaned = warnings
      .map((w) => (typeof w === 'string' ? w.trim() : ''))
      .filter((w) => w.length > 0)
    if (
      cleaned.length === this.state.snapshotWarnings.length &&
      cleaned.every((w, idx) => w === this.state.snapshotWarnings[idx])
    ) {
      return
    }
    this.setState({ snapshotWarnings: cleaned }, { skipPersist: true })
  }

  pause(): void {
    if (!this.state.roomId && this.state.connectionChannel !== 'direct') return
    this.setState({ status: 'paused' })
  }

  resume(): void {
    if (!this.state.roomId && this.state.connectionChannel !== 'direct') return
    this.setState({
      status: this.state.paired ? 'connected' : 'waiting_pair',
    })
    if (this.pausedEvents.length > 0) {
      const toReplay = this.pausedEvents
      this.pausedEvents = []
      for (const ev of toReplay) {
        this.ingestIncomingBridgeEvent(ev)
      }
    }
  }

  async disconnect(): Promise<void> {
    const targetRoomId = this.state.roomId
    const targetMatchId = this.state.matchId
    const wasDirect = this.state.connectionChannel === 'direct'
    this.terminalStreamClosed = true
    this.streamGeneration += 1
    this.clearReconnectTimer()
    this.clearPersistTimer()
    this.clearDebounceTimer()
    this.closeEventSourceOnly()
    this.debouncer.reset()
    this.queuedEvents = []
    this.pausedEvents = []
    this.settledByPhase.clear()
    this.guidedStatusCommits = []
    this.clearPendingChatRequests('连接已断开')
    this.publishHudState(null)
    this.simulatorToken = null
    this.simulatorRoomId = null
    this.simulatorSeq = 0
    this.lastHydratedMatchId = null

    if (targetMatchId) {
      clearLiveBridgeSession(targetMatchId)
    }

    const keepAutoCommit = this.state.autoCommitSimpleQa
    this.setState(
      {
        ...INITIAL_SNAPSHOT,
        ...this.preserveExtensionState(),
        autoCommitSimpleQa: keepAutoCommit,
      },
      { skipPersist: true },
    )

    if (wasDirect && typeof window !== 'undefined') {
      window.postMessage(
        { channel: DIRECT_CHANNEL, type: 'folio_direct_disconnect' },
        '*',
      )
    }

    if (targetRoomId) {
      try {
        await deleteLiveBridgeRoom(targetRoomId)
      } catch {
        // Room may already be closed or expired
      }
    }
  }

  setDrawerOpen(open: boolean): void {
    this.setState({ drawerOpen: open })
  }

  toggleDrawer(): void {
    this.setState({ drawerOpen: !this.state.drawerOpen })
  }

  setAutoCommitSimpleQa(enabled: boolean): void {
    this.setState({ autoCommitSimpleQa: enabled })
  }

  setSyncMode(mode: LiveBridgeSyncMode, manual = false): void {
    if (
      this.state.syncMode === mode &&
      this.state.syncModeManualOverride === manual
    ) {
      return
    }
    this.setState({
      syncMode: mode,
      syncModeManualOverride: manual,
    })
  }

  setSeatOccupancy(map: Record<string, BridgeSeatOccupancyEntry>): void {
    this.setState({ seatOccupancyByPlayerId: { ...map } })
  }

  upsertSyncReviewItems(items: readonly BridgeSyncReviewItem[]): void {
    if (items.length === 0) return
    const next = [...this.state.syncReviewItems]
    for (const incoming of items) {
      const key = incoming.dedupeKey.trim()
      const existingIdx = key
        ? next.findIndex((x) => x.dedupeKey === key)
        : next.findIndex((x) => x.id === incoming.id)
      if (existingIdx >= 0) {
        next[existingIdx] = incoming
      } else {
        next.unshift(incoming)
      }
    }
    this.setState({ syncReviewItems: next.slice(0, 80) })
  }

  removeSyncReviewItem(id: string): void {
    const next = this.state.syncReviewItems.filter((item) => item.id !== id)
    if (next.length !== this.state.syncReviewItems.length) {
      this.setState({ syncReviewItems: next })
    }
  }

  clearSyncReviewItemsByDedupKeys(keys: readonly string[]): void {
    if (keys.length === 0) return
    const keySet = new Set(keys)
    const next = this.state.syncReviewItems.filter(
      (item) => !keySet.has(item.dedupeKey),
    )
    if (next.length !== this.state.syncReviewItems.length) {
      this.setState({ syncReviewItems: next })
    }
  }

  clearAllSyncReviewItems(): void {
    if (this.state.syncReviewItems.length > 0) {
      this.setState({ syncReviewItems: [] })
    }
  }

  setLastBridgeCreatedPhaseId(id: string | null): void {
    if (this.state.lastBridgeCreatedPhaseId !== id) {
      this.setState({ lastBridgeCreatedPhaseId: id })
    }
  }

  flushDueNow(): void {
    const flushed = this.debouncer.flushDue(Date.now())
    this.setState({ pendingDebouncedCount: this.debouncer.getPendingCount() })
    if (flushed.length > 0) {
      this.dispatchEvents(flushed)
    }
    this.scheduleDebounceFlush()
  }

  flushDebouncerNow(): void {
    this.clearDebounceTimer()
    const flushed = this.debouncer.flushAll()
    this.setState({ pendingDebouncedCount: this.debouncer.getPendingCount() })
    if (flushed.length > 0) {
      this.dispatchEvents(flushed)
    }
  }

  getSettledPlayerIds(phaseId: string): Set<string> {
    return this.settledByPhase.get(phaseId) ?? new Set<string>()
  }

  markPlayerSettled(phaseId: string, playerId: string): void {
    let set = this.settledByPhase.get(phaseId)
    if (!set) {
      set = new Set<string>()
      this.settledByPhase.set(phaseId, set)
    }
    set.add(playerId)
  }

  upsertPendingCards(cards: readonly BridgePendingCard[]): void {
    if (cards.length === 0) return
    const byId = new Map(this.state.pendingCards.map((c) => [c.id, c]))
    for (const card of cards) {
      byId.set(card.id, card)
    }
    this.setState({ pendingCards: [...byId.values()] })
  }

  removePendingCard(cardId: string): void {
    const next = this.state.pendingCards.filter((c) => c.id !== cardId)
    if (next.length !== this.state.pendingCards.length) {
      this.setState({ pendingCards: next })
    }
  }

  appendFilteredChatter(items: readonly BridgeFilteredChatterItem[]): void {
    if (items.length === 0) return
    const existingIds = new Set(this.state.filteredChatter.map((i) => i.id))
    const fresh = items.filter((i) => !existingIds.has(i.id))
    if (fresh.length === 0) return
    this.setState({
      filteredChatter: [...fresh, ...this.state.filteredChatter].slice(0, 120),
    })
  }

  removeFilteredChatterItem(itemId: string): void {
    const next = this.state.filteredChatter.filter((i) => i.id !== itemId)
    if (next.length !== this.state.filteredChatter.length) {
      this.setState({ filteredChatter: next })
    }
  }

  incrementWraithStripped(delta: number): void {
    if (delta <= 0) return
    this.setState({
      wraithStrippedCount: this.state.wraithStrippedCount + delta,
    })
  }

  setSimulatorIsNight(isNight: boolean): void {
    this.setState({ simulatorIsNight: isNight })
  }

  async pairSimulator(): Promise<boolean> {
    const { roomId, pairCode } = this.state
    if (!roomId || !pairCode) return false
    if (this.simulatorToken && this.simulatorRoomId === roomId) {
      return true
    }
    const res = await pairLiveBridgeRoom({
      pairCode,
      sourceOrigin:
        typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1',
      grimoireVersion: 'stage1-simulator',
    })
    this.simulatorToken = res.publisherToken
    this.simulatorRoomId = res.roomId
    this.simulatorSessionNonce = createSessionNonce()
    this.simulatorSeq = 0
    this.setState({
      paired: true,
      simulatorPaired: true,
      status: this.state.status === 'paused' ? 'paused' : 'connected',
      error: null,
    })
    return true
  }

  async pushSimulatedEvents(
    payloads: readonly SimulatorEventPayload[],
  ): Promise<boolean> {
    const { roomId } = this.state
    if (!roomId) return false
    if (!this.simulatorToken || this.simulatorRoomId !== roomId) {
      const ok = await this.pairSimulator()
      if (!ok || !this.simulatorToken) return false
    }

    const now = new Date().toISOString()
    const events: GrimoireBridgeEvent[] = payloads.map((payload) => {
      this.simulatorSeq += 1
      return {
        ...payload,
        seq: this.simulatorSeq,
        sessionNonce: this.simulatorSessionNonce,
        occurredAt: now,
      } as GrimoireBridgeEvent
    })

    for (const ev of events) {
      if (ev.kind === 'phase_toggle' || ev.kind === 'snapshot') {
        this.setState({ simulatorIsNight: ev.isNight })
      }
    }

    await pushLiveBridgeEvents(roomId, this.simulatorToken, events)
    return true
  }
}

export const liveBridgeController = new LiveBridgeController()

export function useLiveBridgeSession(options?: {
  onEvents?: BridgeEventDispatchHandler
}) {
  const snapshot = useSyncExternalStore(
    liveBridgeController.subscribe,
    liveBridgeController.getSnapshot,
    liveBridgeController.getSnapshot,
  )

  useEffect(() => {
    liveBridgeController.pingExtension()
    return liveBridgeController.mountHook()
  }, [])

  const hasHandler = Boolean(options?.onEvents)
  const onEventsRef = useRef(options?.onEvents)
  useEffect(() => {
    onEventsRef.current = options?.onEvents
  }, [options?.onEvents])

  useEffect(() => {
    if (!hasHandler) return
    return liveBridgeController.registerHandler((events) => {
      onEventsRef.current?.(events)
    })
  }, [hasHandler])

  const createRoom = useCallback(
    (mode: 'auto_create' | 'attached', matchId?: string | null) =>
      liveBridgeController.createRoom({ mode, matchId }),
    [],
  )

  const attachExistingRoom = useCallback(
    (roomId: string, matchId: string, afterSeq?: number) =>
      liveBridgeController.attachExistingRoom(roomId, matchId, afterSeq),
    [],
  )

  const bindToMatch = useCallback(
    (matchId: string, lastAppliedSeq: number, isNight?: boolean) =>
      liveBridgeController.bindToMatch(matchId, lastAppliedSeq, isNight),
    [],
  )

  const disconnect = useCallback(() => liveBridgeController.disconnect(), [])
  const reconnect = useCallback(() => liveBridgeController.reconnect(), [])
  const connectDirect = useCallback(
    (directOpts?: { mode?: 'auto_create' | 'attached'; matchId?: string | null }) =>
      liveBridgeController.connectDirect(directOpts),
    [],
  )
  const requestDirectSnapshot = useCallback(
    (directOpts?: { mode?: 'auto_create' | 'attached' }) =>
      liveBridgeController.requestDirectSnapshot(directOpts),
    [],
  )
  const sendDirectChat = useCallback(
    (params: DirectSendChatParams) => liveBridgeController.sendDirectChat(params),
    [],
  )
  const publishHudState = useCallback(
    (state: GuidedHudSyncState | null) =>
      liveBridgeController.publishHudState(state),
    [],
  )
  const registerHudCommandHandler = useCallback(
    (handler: (command: GuidedHudCommand) => void) =>
      liveBridgeController.registerHudCommandHandler(handler),
    [],
  )
  const registerEditorTabHandler = useCallback(
    (handler: (tab: 'log' | 'export' | 'replay') => void) =>
      liveBridgeController.registerEditorTabHandler(handler),
    [],
  )
  const pause = useCallback(() => liveBridgeController.pause(), [])
  const resume = useCallback(() => liveBridgeController.resume(), [])
  const setDrawerOpen = useCallback(
    (open: boolean) => liveBridgeController.setDrawerOpen(open),
    [],
  )
  const toggleDrawer = useCallback(() => liveBridgeController.toggleDrawer(), [])
  const setAutoCommitSimpleQa = useCallback(
    (enabled: boolean) => liveBridgeController.setAutoCommitSimpleQa(enabled),
    [],
  )
  const setSyncMode = useCallback(
    (mode: LiveBridgeSyncMode, manual = false) =>
      liveBridgeController.setSyncMode(mode, manual),
    [],
  )
  const setSeatOccupancy = useCallback(
    (map: Record<string, BridgeSeatOccupancyEntry>) =>
      liveBridgeController.setSeatOccupancy(map),
    [],
  )
  const upsertSyncReviewItems = useCallback(
    (items: readonly BridgeSyncReviewItem[]) =>
      liveBridgeController.upsertSyncReviewItems(items),
    [],
  )
  const removeSyncReviewItem = useCallback(
    (id: string) => liveBridgeController.removeSyncReviewItem(id),
    [],
  )
  const clearSyncReviewItemsByDedupKeys = useCallback(
    (keys: readonly string[]) =>
      liveBridgeController.clearSyncReviewItemsByDedupKeys(keys),
    [],
  )
  const setLastBridgeCreatedPhaseId = useCallback(
    (id: string | null) => liveBridgeController.setLastBridgeCreatedPhaseId(id),
    [],
  )
  const flushDebouncerNow = useCallback(
    () => liveBridgeController.flushDebouncerNow(),
    [],
  )
  const pairSimulator = useCallback(
    () => liveBridgeController.pairSimulator(),
    [],
  )
  const pushSimulatedEvents = useCallback(
    (events: readonly SimulatorEventPayload[]) =>
      liveBridgeController.pushSimulatedEvents(events),
    [],
  )
  const removePendingCard = useCallback(
    (cardId: string) => liveBridgeController.removePendingCard(cardId),
    [],
  )
  const removeFilteredChatterItem = useCallback(
    (itemId: string) => liveBridgeController.removeFilteredChatterItem(itemId),
    [],
  )
  const setSnapshotWarnings = useCallback(
    (warnings: readonly string[]) =>
      liveBridgeController.setSnapshotWarnings(warnings),
    [],
  )
  const hydrateMatchSession = useCallback(
    (matchId: string) => liveBridgeController.hydrateMatchSession(matchId),
    [],
  )

  return {
    ...snapshot,
    createRoom,
    attachExistingRoom,
    bindToMatch,
    connectDirect,
    requestDirectSnapshot,
    sendDirectChat,
    publishHudState,
    registerHudCommandHandler,
    registerEditorTabHandler,
    disconnect,
    reconnect,
    pause,
    resume,
    setDrawerOpen,
    toggleDrawer,
    setAutoCommitSimpleQa,
    setSyncMode,
    setSeatOccupancy,
    upsertSyncReviewItems,
    removeSyncReviewItem,
    clearSyncReviewItemsByDedupKeys,
    setLastBridgeCreatedPhaseId,
    flushDebouncerNow,
    pairSimulator,
    pushSimulatedEvents,
    removePendingCard,
    removeFilteredChatterItem,
    setSnapshotWarnings,
    hydrateMatchSession,
  }
}
