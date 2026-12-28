import {
  createTownsquareObserver,
  findTownsquareStore,
  sendTownsquareStorytellerChat,
  type GrimoireBridgeEvent,
  type TownsquareObserver,
  type TownsquareStatusSnapshot,
  type TownsquareStore,
} from '../probeCore'
import { EXTENSION_VERSION } from './version'

const BRIDGE_CHANNEL = 'botc-grimoire-main-bridge'
const LEGACY_INSTALLED_FLAG = '__BOTC_LIVE_BRIDGE_MAIN_PROBE_V1__'
const PROBE_CTRL_KEY = '__BOTC_LIVE_BRIDGE_MAIN_PROBE_CTRL__'
const PROBE_VERSION = EXTENSION_VERSION

interface MainProbeController {
  version: string
  mode: 'full' | 'legacy_addon'
  cleanup: () => void
}

interface ProbeWindow extends Window {
  [LEGACY_INSTALLED_FLAG]?: boolean
  [PROBE_CTRL_KEY]?: MainProbeController
}

const win = window as ProbeWindow

function postToContent(payload: Record<string, unknown>): void {
  window.postMessage(
    {
      channel: BRIDGE_CHANNEL,
      source: 'main',
      ...payload,
    },
    window.location.origin,
  )
}

function getNotReadyStatus(): TownsquareStatusSnapshot {
  return {
    grimoireReady: false,
    isSpectator: false,
    playerCount: 0,
    isNight: false,
    sessionId: '',
  }
}

function readStoreStatusFallback(store: TownsquareStore): TownsquareStatusSnapshot {
  const st = store.state
  return {
    grimoireReady: true,
    isSpectator: st.session?.isSpectator !== false,
    playerCount: Array.isArray(st.players?.players) ? st.players!.players!.length : 0,
    isNight: Boolean(st.grimoire?.isNight),
    sessionId: typeof st.session?.sessionId === 'string' ? st.session.sessionId : '',
  }
}

function mountMainProbe(): void {
  const prevCtrl = win[PROBE_CTRL_KEY]
  if (prevCtrl?.version === PROBE_VERSION) {
    return
  }

  const hasUnmountableLegacy =
    (!prevCtrl && Boolean(win[LEGACY_INSTALLED_FLAG])) ||
    prevCtrl?.mode === 'legacy_addon'

  if (prevCtrl) {
    try {
      prevCtrl.cleanup()
    } catch {
      // Ignore cleanup errors from older probe instances
    }
  }

  if (hasUnmountableLegacy) {
    const onLegacyMessage = (evt: MessageEvent) => {
      if (evt.source !== window) return
      const data = evt.data as Record<string, unknown> | null
      if (!data || data.channel !== BRIDGE_CHANNEL || data.source !== 'content') {
        return
      }
      if (data.type !== 'send_chat') return

      const requestId = typeof data.requestId === 'string' ? data.requestId : ''
      const store = findTownsquareStore(document)
      if (!store) {
        postToContent({
          type: 'send_chat_result',
          requestId,
          ok: false,
          error: '魔典页面尚未加载完成，无法发送私聊',
        })
        return
      }
      try {
        const result = sendTownsquareStorytellerChat(store, {
          requestId,
          playerId: typeof data.playerId === 'string' ? data.playerId : undefined,
          seatIndex: typeof data.seatIndex === 'number' ? data.seatIndex : undefined,
          playerName: typeof data.playerName === 'string' ? data.playerName : undefined,
          text: typeof data.text === 'string' ? data.text : '',
        })
        postToContent({
          type: 'send_chat_result',
          requestId,
          ...result,
        })
      } catch (err) {
        postToContent({
          type: 'send_chat_result',
          requestId,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }

    window.addEventListener('message', onLegacyMessage)
    win[PROBE_CTRL_KEY] = {
      version: PROBE_VERSION,
      mode: 'legacy_addon',
      cleanup: () => {
        window.removeEventListener('message', onLegacyMessage)
      },
    }
    return
  }

  win[LEGACY_INSTALLED_FLAG] = true

  let observer: TownsquareObserver | null = null
  let pollTimer: number | null = null

  const postStatus = () => {
    const status = observer ? observer.getStatus() : getNotReadyStatus()
    postToContent({
      type: 'status',
      status,
    })
  }

  const attachStore = (): boolean => {
    if (observer) return true
    const store = findTownsquareStore(document)
    if (!store) return false

    observer = createTownsquareObserver({
      store,
      onEvent(event: GrimoireBridgeEvent) {
        const status = observer ? observer.getStatus() : readStoreStatusFallback(store)
        postToContent({
          type: 'bridge_event',
          event,
          status,
        })
      },
      onStatusChange(status: TownsquareStatusSnapshot) {
        postToContent({
          type: 'status',
          status,
        })
      },
    })

    postStatus()
    return true
  }

  const onMessage = (evt: MessageEvent) => {
    if (evt.source !== window) return
    const data = evt.data as Record<string, unknown> | null
    if (!data || data.channel !== BRIDGE_CHANNEL || data.source !== 'content') {
      return
    }

    if (data.type === 'request_status') {
      attachStore()
      postStatus()
      return
    }

    if (data.type === 'request_snapshot') {
      attachStore()
      if (!observer) {
        postToContent({
          type: 'snapshot_rejected',
          reason: 'store_not_ready',
        })
        postStatus()
        return
      }
      const status = observer.getStatus()
      if (status.isSpectator) {
        postToContent({
          type: 'snapshot_rejected',
          reason: 'spectator',
        })
        postStatus()
        return
      }
      const roomLabel =
        typeof data.roomLabel === 'string' && data.roomLabel.trim()
          ? data.roomLabel.trim()
          : undefined
      try {
        observer.emitSnapshot(roomLabel)
      } catch (err) {
        postToContent({
          type: 'snapshot_rejected',
          reason: 'serialize_error',
          detail: err instanceof Error ? err.message : String(err),
        })
      }
      return
    }

    if (data.type === 'send_chat') {
      const requestId = typeof data.requestId === 'string' ? data.requestId : ''
      attachStore()
      if (!observer) {
        postToContent({
          type: 'send_chat_result',
          requestId,
          ok: false,
          error: '魔典页面尚未加载完成，无法发送私聊',
        })
        return
      }
      try {
        const result = observer.sendChat({
          requestId,
          playerId: typeof data.playerId === 'string' ? data.playerId : undefined,
          seatIndex: typeof data.seatIndex === 'number' ? data.seatIndex : undefined,
          playerName: typeof data.playerName === 'string' ? data.playerName : undefined,
          text: typeof data.text === 'string' ? data.text : '',
        })
        postToContent({
          type: 'send_chat_result',
          requestId,
          ...result,
        })
      } catch (err) {
        postToContent({
          type: 'send_chat_result',
          requestId,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        })
      }
    }
  }

  window.addEventListener('message', onMessage)

  if (!attachStore()) {
    let attempts = 0
    pollTimer = window.setInterval(() => {
      attempts += 1
      if (attachStore() || attempts >= 120) {
        if (pollTimer !== null) {
          window.clearInterval(pollTimer)
          pollTimer = null
        }
      }
    }, 500)
  }

  win[PROBE_CTRL_KEY] = {
    version: PROBE_VERSION,
    mode: 'full',
    cleanup: () => {
      if (pollTimer !== null) {
        window.clearInterval(pollTimer)
        pollTimer = null
      }
      window.removeEventListener('message', onMessage)
      observer?.stop()
      observer = null
    },
  }
}

mountMainProbe()
