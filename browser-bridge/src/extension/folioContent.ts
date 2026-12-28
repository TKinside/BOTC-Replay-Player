import { EXTENSION_VERSION } from './version'

const FOLIO_DIRECT_CHANNEL = 'botc-folio-direct'
const INSTALLED_FLAG = '__BOTC_LIVE_BRIDGE_FOLIO_CONTENT_V1__'

interface FolioContentWindow extends Window {
  [INSTALLED_FLAG]?: boolean
}

const win = window as FolioContentWindow

function postToFolioPage(payload: Record<string, unknown>): void {
  window.postMessage(
    {
      channel: FOLIO_DIRECT_CHANNEL,
      ...payload,
    },
    '*',
  )
}

function sendToBackground(
  message: Record<string, unknown>,
  onResponse?: (response: Record<string, unknown> | undefined) => void,
): void {
  try {
    chrome.runtime.sendMessage(message, (response: unknown) => {
      if (chrome.runtime.lastError) {
        if (onResponse) onResponse(undefined)
        return
      }
      if (onResponse) {
        onResponse(
          response && typeof response === 'object'
            ? (response as Record<string, unknown>)
            : undefined,
        )
      }
    })
  } catch {
    if (onResponse) onResponse(undefined)
  }
}

function normalizeStatusFlags(res: Record<string, unknown> | undefined): {
  grimoireReady: boolean
  isSpectator: boolean
  playerCount: number
} {
  const grimoireReady = Boolean(res?.grimoireReady)
  const isSpectator = grimoireReady && Boolean(res?.isSpectator)
  const playerCount = typeof res?.playerCount === 'number' ? res.playerCount : 0
  return { grimoireReady, isSpectator, playerCount }
}

function postPingHandshakeToPage(res: Record<string, unknown> | undefined): void {
  const flags = normalizeStatusFlags(res)
  postToFolioPage({
    type: 'extension_hello',
    version:
      typeof res?.version === 'string' && res.version.trim()
        ? res.version.trim()
        : EXTENSION_VERSION,
    grimoireReady: flags.grimoireReady,
    isSpectator: flags.isSpectator,
  })
  postToFolioPage({
    type: 'grimoire_status',
    grimoireReady: flags.grimoireReady,
    isSpectator: flags.isSpectator,
    playerCount: flags.playerCount,
  })
  if (res?.directConnected === true) {
    postToFolioPage({
      type: 'direct_connected',
      sourceOrigin:
        typeof res.sourceOrigin === 'string' && res.sourceOrigin.trim()
          ? res.sourceOrigin.trim()
          : 'https://botcgrimoire.top',
    })
  }
}

if (!win[INSTALLED_FLAG]) {
  win[INSTALLED_FLAG] = true

  window.addEventListener('message', (evt: MessageEvent) => {
    if (evt.source !== window) return
    const data = evt.data as Record<string, unknown> | null
    if (!data || data.channel !== FOLIO_DIRECT_CHANNEL) return

    if (data.type === 'folio_ping') {
      sendToBackground({ scope: 'folio', type: 'folio_ping' }, (res) => {
        postPingHandshakeToPage(res)
      })
      return
    }

    if (data.type === 'folio_direct_connect') {
      sendToBackground({ scope: 'folio', type: 'folio_direct_connect' }, (res) => {
        if (res && res.ok === false && typeof res.error === 'string' && res.error.trim()) {
          postToFolioPage({
            type: 'direct_error',
            error: res.error.trim(),
          })
        }
      })
      return
    }

    if (data.type === 'folio_request_snapshot') {
      sendToBackground({ scope: 'folio', type: 'folio_request_snapshot' }, (res) => {
        if (res && res.ok === false && typeof res.error === 'string' && res.error.trim()) {
          postToFolioPage({
            type: 'direct_error',
            error: res.error.trim(),
          })
        }
      })
      return
    }

    if (data.type === 'folio_direct_disconnect') {
      sendToBackground({ scope: 'folio', type: 'folio_direct_disconnect' })
      return
    }

    if (data.type === 'folio_send_chat') {
      const requestId = typeof data.requestId === 'string' ? data.requestId : ''
      sendToBackground(
        {
          scope: 'folio',
          type: 'folio_send_chat',
          requestId,
          seatIndex: typeof data.seatIndex === 'number' ? data.seatIndex : undefined,
          playerId: typeof data.playerId === 'string' ? data.playerId : undefined,
          playerName: typeof data.playerName === 'string' ? data.playerName : undefined,
          text: typeof data.text === 'string' ? data.text : '',
        },
        (res) => {
          if (!res) {
            postToFolioPage({
              type: 'direct_send_chat_result',
              requestId,
              ok: false,
              error: '扩展连接已断开，请刷新手札页面后重试',
            })
            return
          }
          postToFolioPage({
            type: 'direct_send_chat_result',
            requestId,
            ok: Boolean(res.ok),
            ...(typeof res.error === 'string' ? { error: res.error } : {}),
            ...(typeof res.playerId === 'string' ? { playerId: res.playerId } : {}),
            ...(typeof res.formattedMessage === 'string'
              ? { formattedMessage: res.formattedMessage }
              : {}),
            ...(typeof res.wraithNotifiedCount === 'number'
              ? { wraithNotifiedCount: res.wraithNotifiedCount }
              : {}),
          })
        },
      )
      return
    }

    if (data.type === 'folio_hud_state') {
      sendToBackground({
        scope: 'folio',
        type: 'folio_hud_state',
        state: data.state ?? null,
      })
    }
  })

  chrome.runtime.onMessage.addListener((msg: unknown, _sender, sendResponse) => {
    const data = msg as Record<string, unknown> | null
    if (!data || data.scope !== 'to_folio') return false

    if (data.type === 'extension_hello') {
      const flags = normalizeStatusFlags(data)
      postToFolioPage({
        type: 'extension_hello',
        version: typeof data.version === 'string' ? data.version : EXTENSION_VERSION,
        grimoireReady: flags.grimoireReady,
        isSpectator: flags.isSpectator,
      })
      sendResponse({ ok: true })
      return false
    }

    if (data.type === 'grimoire_status') {
      const flags = normalizeStatusFlags(data)
      postToFolioPage({
        type: 'grimoire_status',
        grimoireReady: flags.grimoireReady,
        isSpectator: flags.isSpectator,
        playerCount: flags.playerCount,
      })
      sendResponse({ ok: true })
      return false
    }

    if (data.type === 'direct_connected') {
      postToFolioPage({
        type: 'direct_connected',
        sourceOrigin:
          typeof data.sourceOrigin === 'string'
            ? data.sourceOrigin
            : 'https://botcgrimoire.top',
      })
      sendResponse({ ok: true })
      return false
    }

    if (data.type === 'direct_disconnected') {
      postToFolioPage({ type: 'direct_disconnected' })
      sendResponse({ ok: true })
      return false
    }

    if (data.type === 'direct_error' && typeof data.error === 'string') {
      postToFolioPage({
        type: 'direct_error',
        error: data.error,
      })
      sendResponse({ ok: true })
      return false
    }

    if (data.type === 'direct_event' && data.event) {
      postToFolioPage({
        type: 'direct_event',
        event: data.event,
      })
      sendResponse({ ok: true })
      return false
    }

    if (data.type === 'hud_command' && data.command) {
      postToFolioPage({
        type: 'hud_command',
        command: data.command,
      })
      sendResponse({ ok: true })
      return false
    }

    if (data.type === 'flush_debouncer_due') {
      postToFolioPage({
        type: 'flush_debouncer_due',
      })
      sendResponse({ ok: true })
      return false
    }

    if (data.type === 'switch_editor_tab' && typeof data.tab === 'string') {
      postToFolioPage({
        type: 'switch_editor_tab',
        tab: data.tab,
      })
      sendResponse({ ok: true })
      return false
    }

    return false
  })

  // Proactively announce extension availability in case Folio already mounted
  sendToBackground({ scope: 'folio', type: 'folio_ping' }, (res) => {
    postPingHandshakeToPage(res)
  })
}
