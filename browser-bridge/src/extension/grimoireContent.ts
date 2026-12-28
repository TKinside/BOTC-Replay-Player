import { createGrimoireLeftDock } from './grimoireLeftDock'
import type {
  GuidedHudCommand,
  GuidedHudSyncState,
  HudConnectionMeta,
} from './hudProtocol'

const BRIDGE_CHANNEL = 'botc-grimoire-main-bridge'
const INSTALLED_FLAG = '__BOTC_LIVE_BRIDGE_GRIMOIRE_CONTENT_V1__'

interface ContentWindow extends Window {
  [INSTALLED_FLAG]?: boolean
}

const win = window as ContentWindow

function postToMain(payload: Record<string, unknown>): void {
  window.postMessage(
    {
      channel: BRIDGE_CHANNEL,
      source: 'content',
      ...payload,
    },
    window.location.origin,
  )
}

function sendToBackground(
  message: Record<string, unknown>,
  onResponse?: (res: Record<string, unknown> | undefined) => void,
): void {
  try {
    chrome.runtime.sendMessage(message, (res: unknown) => {
      if (chrome.runtime.lastError) {
        if (onResponse) onResponse(undefined)
        return
      }
      if (onResponse) {
        onResponse(
          res && typeof res === 'object' ? (res as Record<string, unknown>) : undefined,
        )
      }
    })
  } catch {
    if (onResponse) onResponse(undefined)
  }
}

if (!win[INSTALLED_FLAG]) {
  win[INSTALLED_FLAG] = true

  let latestHudState: GuidedHudSyncState | null = null
  let latestMeta: HudConnectionMeta = {
    grimoireReady: false,
    isSpectator: false,
    directConnected: false,
    leftDockCollapsed: false,
  }

  const leftDock = createGrimoireLeftDock({
    onCommand(command: GuidedHudCommand) {
      sendToBackground({
        scope: 'hud',
        type: 'hud_command',
        command,
      })
    },
    onToggleLeftDock(collapsed: boolean) {
      sendToBackground({
        scope: 'hud',
        type: 'set_left_dock_collapsed',
        collapsed,
      })
    },
  })

  function syncLeftDock(): void {
    leftDock.updateState(latestHudState, latestMeta)
  }

  window.addEventListener('message', (evt: MessageEvent) => {
    if (evt.source !== window) return
    const data = evt.data as Record<string, unknown> | null
    if (!data || data.channel !== BRIDGE_CHANNEL || data.source !== 'main') {
      return
    }

    if (data.type === 'status' && data.status && typeof data.status === 'object') {
      const s = data.status as { grimoireReady?: boolean; isSpectator?: boolean }
      const ready = Boolean(s.grimoireReady)
      latestMeta = {
        ...latestMeta,
        grimoireReady: ready,
        isSpectator: ready && s.isSpectator === true,
      }
      syncLeftDock()
      sendToBackground({
        scope: 'grimoire',
        type: 'grimoire_status',
        status: data.status,
      })
      return
    }

    if (data.type === 'bridge_event' && data.event) {
      sendToBackground({
        scope: 'grimoire',
        type: 'bridge_event',
        event: data.event,
        ...(data.status ? { status: data.status } : {}),
      })
      return
    }

    if (data.type === 'snapshot_rejected') {
      sendToBackground({
        scope: 'grimoire',
        type: 'snapshot_rejected',
        reason: typeof data.reason === 'string' ? data.reason : 'unknown',
      })
    }
  })

  chrome.runtime.onMessage.addListener((msg: unknown, _sender, sendResponse) => {
    const data = msg as Record<string, unknown> | null
    if (!data || data.scope !== 'to_grimoire') return false

    if (data.type === 'request_snapshot') {
      postToMain({
        type: 'request_snapshot',
        ...(typeof data.roomLabel === 'string' ? { roomLabel: data.roomLabel } : {}),
      })
      sendResponse({ ok: true })
      return false
    }

    if (data.type === 'request_status') {
      let settled = false
      const finish = (status: unknown) => {
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        window.removeEventListener('message', onStatusReply)
        sendResponse({ ok: Boolean(status), status: status ?? null })
      }
      const onStatusReply = (evt: MessageEvent) => {
        if (evt.source !== window) return
        const reply = evt.data as Record<string, unknown> | null
        if (!reply || reply.channel !== BRIDGE_CHANNEL || reply.source !== 'main') {
          return
        }
        if (reply.type === 'status' && reply.status) {
          finish(reply.status)
        }
      }
      window.addEventListener('message', onStatusReply)
      const timer = window.setTimeout(() => finish(null), 700)
      postToMain({ type: 'request_status' })
      return true
    }

    if (data.type === 'send_chat') {
      const requestId = typeof data.requestId === 'string' ? data.requestId : ''
      let settled = false
      const finish = (result: Record<string, unknown>) => {
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        window.removeEventListener('message', onSendReply)
        sendResponse(result)
      }
      const onSendReply = (evt: MessageEvent) => {
        if (evt.source !== window) return
        const reply = evt.data as Record<string, unknown> | null
        if (!reply || reply.channel !== BRIDGE_CHANNEL || reply.source !== 'main') {
          return
        }
        if (reply.type === 'send_chat_result' && reply.requestId === requestId) {
          finish({
            requestId,
            ok: Boolean(reply.ok),
            ...(typeof reply.error === 'string' ? { error: reply.error } : {}),
            ...(typeof reply.playerId === 'string' ? { playerId: reply.playerId } : {}),
            ...(typeof reply.formattedMessage === 'string'
              ? { formattedMessage: reply.formattedMessage }
              : {}),
            ...(typeof reply.wraithNotifiedCount === 'number'
              ? { wraithNotifiedCount: reply.wraithNotifiedCount }
              : {}),
          })
        }
      }
      window.addEventListener('message', onSendReply)
      const timer = window.setTimeout(
        () =>
          finish({
            requestId,
            ok: false,
            timedOut: true,
            error: '向魔典页面发送私聊超时，请确认魔典标签页处于活动状态',
          }),
        1500,
      )
      postToMain({
        type: 'send_chat',
        requestId,
        seatIndex: data.seatIndex,
        playerId: data.playerId,
        playerName: data.playerName,
        text: data.text,
      })
      return true
    }

    if (data.type === 'hud_state') {
      latestHudState =
        data.state && typeof data.state === 'object'
          ? (data.state as GuidedHudSyncState)
          : null
      if (data.meta && typeof data.meta === 'object') {
        const m = data.meta as Partial<HudConnectionMeta>
        latestMeta = {
          grimoireReady:
            typeof m.grimoireReady === 'boolean'
              ? m.grimoireReady
              : latestMeta.grimoireReady,
          isSpectator:
            typeof m.isSpectator === 'boolean' ? m.isSpectator : latestMeta.isSpectator,
          directConnected: Boolean(m.directConnected),
          activeTabKind: m.activeTabKind ?? latestMeta.activeTabKind,
          leftDockCollapsed: Boolean(m.leftDockCollapsed),
          ...(typeof m.rightSidePanelWidth === 'number'
            ? { rightSidePanelWidth: m.rightSidePanelWidth }
            : latestMeta.rightSidePanelWidth !== undefined
              ? { rightSidePanelWidth: latestMeta.rightSidePanelWidth }
              : {}),
          ...(typeof m.grimoireTabZoom === 'number'
            ? { grimoireTabZoom: m.grimoireTabZoom }
            : latestMeta.grimoireTabZoom !== undefined
              ? { grimoireTabZoom: latestMeta.grimoireTabZoom }
              : {}),
        }
      }
      syncLeftDock()
      sendResponse({ ok: true })
      return false
    }

    return false
  })

  // Trigger initial status handshake & hydrate cached HUD state for Left Dock
  postToMain({ type: 'request_status' })
  window.setTimeout(() => postToMain({ type: 'request_status' }), 1000)
  sendToBackground({ scope: 'grimoire', type: 'request_hud_state' }, (res) => {
    if (!res) return
    latestHudState =
      res.state && typeof res.state === 'object'
        ? (res.state as GuidedHudSyncState)
        : null
    if (res.meta && typeof res.meta === 'object') {
      const m = res.meta as Partial<HudConnectionMeta>
      const grimoireReady = Boolean(m.grimoireReady) || latestMeta.grimoireReady
      const isSpectator = m.grimoireReady
        ? Boolean(m.isSpectator)
        : latestMeta.isSpectator
      latestMeta = {
        grimoireReady,
        isSpectator: grimoireReady && isSpectator,
        directConnected: Boolean(m.directConnected),
        activeTabKind: m.activeTabKind,
        leftDockCollapsed: Boolean(m.leftDockCollapsed),
        ...(typeof m.rightSidePanelWidth === 'number'
          ? { rightSidePanelWidth: m.rightSidePanelWidth }
          : {}),
        ...(typeof m.grimoireTabZoom === 'number'
          ? { grimoireTabZoom: m.grimoireTabZoom }
          : {}),
      }
    }
    syncLeftDock()
  })
}
