import {
  createPendingEventBuffer,
  createTownsquareObserver,
  findTownsquareStore,
  type GrimoireBridgeEvent,
  type TownsquareObserver,
  type TownsquareStatusSnapshot,
} from '../probeCore'

interface GmRequestOptions {
  method: string
  url: string
  headers?: Record<string, string>
  data?: string
  timeout?: number
  onload?: (response: { status: number; responseText: string }) => void
  onerror?: (err: unknown) => void
  ontimeout?: () => void
}

declare const unsafeWindow: Window | undefined
declare const GM_xmlhttpRequest: ((details: GmRequestOptions) => void) | undefined

const USERSCRIPT_STORAGE_KEY = 'botc-live-bridge-userscript-v1'
const GRIMOIRE_ORIGIN = 'https://botcgrimoire.top'
const INSTALLED_FLAG = '__BOTC_LIVE_BRIDGE_USERSCRIPT_V1__'

interface PersistedUserscriptConfig {
  serverBaseUrl: string
  roomId: string
  publisherToken: string
  hostDisplayName: string
  paused: boolean
  expanded: boolean
}

const DEFAULT_CONFIG: PersistedUserscriptConfig = {
  serverBaseUrl: 'https://botc-replayer.top',
  roomId: '',
  publisherToken: '',
  hostDisplayName: '',
  paused: false,
  expanded: false,
}

function normalizeServerBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '')
  return trimmed || 'https://botc-replayer.top'
}

function loadConfig(): PersistedUserscriptConfig {
  try {
    const raw = window.sessionStorage.getItem(USERSCRIPT_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<PersistedUserscriptConfig>
      return {
        ...DEFAULT_CONFIG,
        ...parsed,
        serverBaseUrl: normalizeServerBaseUrl(
          typeof parsed.serverBaseUrl === 'string'
            ? parsed.serverBaseUrl
            : DEFAULT_CONFIG.serverBaseUrl,
        ),
      }
    }
  } catch {
    // Ignore storage errors
  }
  return { ...DEFAULT_CONFIG }
}

function saveConfig(cfg: PersistedUserscriptConfig): void {
  try {
    window.sessionStorage.setItem(USERSCRIPT_STORAGE_KEY, JSON.stringify(cfg))
  } catch {
    // Ignore storage errors
  }
}

function gmPostJson(
  url: string,
  body: unknown,
  headers: Record<string, string> = {},
): Promise<{ status: number; data: Record<string, unknown> }> {
  const payload = JSON.stringify(body)
  if (typeof GM_xmlhttpRequest === 'function') {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: 'POST',
        url,
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        data: payload,
        timeout: 12_000,
        onload(res) {
          let parsed: Record<string, unknown> = {}
          try {
            parsed = JSON.parse(res.responseText || '{}') as Record<string, unknown>
          } catch {
            // Non-JSON response
          }
          resolve({ status: res.status, data: parsed })
        },
        onerror(err) {
          reject(err instanceof Error ? err : new Error('请求发送失败'))
        },
        ontimeout() {
          reject(new Error('请求超时'))
        },
      })
    })
  }

  return fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
    body: payload,
  }).then(async (res) => {
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
    return { status: res.status, data }
  })
}

function bootUserscript(): void {
  const hostWin = (typeof unsafeWindow !== 'undefined' ? unsafeWindow : window) as Window & {
    [INSTALLED_FLAG]?: boolean
  }
  if (hostWin[INSTALLED_FLAG]) return
  hostWin[INSTALLED_FLAG] = true

  const config = loadConfig()
  const pendingBuffer = createPendingEventBuffer(300)
  let observer: TownsquareObserver | null = null
  let currentStatus: TownsquareStatusSnapshot = {
    grimoireReady: false,
    isSpectator: true,
    playerCount: 0,
    isNight: false,
    sessionId: '',
  }
  let syncedCount = 0
  let lastNotice = ''
  let lastNoticeIsError = false
  let flushing = false
  let retryAttempts = 0
  let flushTimer: number | null = null

  // Shadow-DOM isolated bottom-right 1px parchment badge
  const mountHost = document.createElement('div')
  mountHost.id = 'botc-folio-live-bridge-root'
  mountHost.style.position = 'fixed'
  mountHost.style.right = '14px'
  mountHost.style.bottom = '14px'
  mountHost.style.zIndex = '2147483000'
  mountHost.style.display = 'none'
  document.body.appendChild(mountHost)

  const shadow = mountHost.attachShadow({ mode: 'open' })
  shadow.innerHTML = `
    <style>
      :host {
        all: initial;
        font-family: "PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif;
        font-size: 12px;
        line-height: 1.4;
        color: #2B241D;
      }
      * { box-sizing: border-box; }
      .pill {
        appearance: none;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 6px 10px;
        background: #F6F1E5;
        color: #2B241D;
        border: 1px solid #9C7A3C;
        border-radius: 2px;
        box-shadow: 0 2px 8px rgba(32, 24, 16, 0.25);
        cursor: pointer;
        font-size: 12px;
        font-weight: 600;
      }
      .pill:hover { background: #EFE7D4; }
      .dot {
        width: 7px;
        height: 7px;
        border-radius: 50%;
        background: #9C7A3C;
        flex-shrink: 0;
      }
      .dot.ok { background: #2F6444; }
      .dot.warn { background: #8E3B36; }
      .panel {
        width: 288px;
        background: #F6F1E5;
        border: 1px solid #9C7A3C;
        border-radius: 2px;
        box-shadow: 0 4px 16px rgba(32, 24, 16, 0.3);
        padding: 10px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        border-bottom: 1px solid rgba(156, 122, 60, 0.45);
        padding-bottom: 6px;
      }
      .head-title { font-weight: 700; font-size: 13px; color: #2B241D; }
      .btn-min {
        appearance: none;
        border: 1px solid rgba(156, 122, 60, 0.55);
        border-radius: 2px;
        background: #FBF8F0;
        color: #6C5F51;
        padding: 2px 7px;
        cursor: pointer;
        font-size: 11px;
      }
      .box {
        background: #FBF8F0;
        border: 1px solid rgba(156, 122, 60, 0.4);
        border-radius: 2px;
        padding: 7px 8px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .row { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
      .muted { color: #6C5F51; font-size: 11px; }
      .presets { display: grid; grid-template-columns: 1fr 1fr; gap: 5px; }
      .btn {
        appearance: none;
        border: 1px solid #9C7A3C;
        border-radius: 2px;
        background: #FBF8F0;
        color: #2B241D;
        padding: 5px 8px;
        font-size: 12px;
        font-weight: 600;
        cursor: pointer;
      }
      .btn:hover:not(:disabled) { background: #EFE7D4; }
      .btn:disabled { opacity: 0.48; cursor: not-allowed; }
      .btn-preset { font-size: 11px; font-weight: 500; padding: 4px 5px; }
      .btn-preset.selected { border-color: #8E3B36; color: #8E3B36; background: #F5EAE4; }
      .btn-primary {
        background: #8E3B36;
        border-color: #8E3B36;
        color: #FBF8F0;
        padding: 7px 8px;
      }
      .btn-primary:hover:not(:disabled) { background: #762E2A; }
      .input {
        width: 100%;
        border: 1px solid rgba(156, 122, 60, 0.55);
        border-radius: 2px;
        background: #FFFDF8;
        color: #2B241D;
        padding: 5px 7px;
        font-size: 12px;
        outline: none;
      }
      .code-row { display: grid; grid-template-columns: 1fr auto; gap: 5px; }
      .code-input {
        font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
        letter-spacing: 0.16em;
        text-align: center;
        font-weight: 700;
      }
      .notice {
        font-size: 11px;
        padding: 5px 7px;
        border: 1px solid rgba(156, 122, 60, 0.45);
        border-radius: 2px;
        background: #F4ECDC;
        color: #6C5F51;
      }
      .notice.error {
        border-color: rgba(142, 59, 54, 0.55);
        background: #F7EAE8;
        color: #8E3B36;
      }
      .hidden { display: none !important; }
    </style>
    <button type="button" class="pill" id="us-pill">
      <span class="dot" id="us-dot"></span>
      <span id="us-pill-text">手札联动 · 未连接</span>
    </button>
    <div class="panel hidden" id="us-panel">
      <div class="head">
        <span class="head-title">说书人手札 · 魔典联动</span>
        <button type="button" class="btn-min" id="us-collapse">收起</button>
      </div>
      <div class="box">
        <div class="row">
          <span class="muted">状态</span>
          <strong id="us-status-text">说书人模式 · 未连接</strong>
        </div>
        <div class="presets">
          <button type="button" class="btn btn-preset" id="us-preset-local" data-url="http://127.0.0.1:3010">本地 3010</button>
          <button type="button" class="btn btn-preset" id="us-preset-prod" data-url="https://botc-replayer.top">线上正式</button>
        </div>
        <input type="url" class="input" id="us-server" placeholder="https://botc-replayer.top" />
        <div class="code-row">
          <input type="text" inputmode="numeric" maxlength="6" class="input code-input" id="us-code" placeholder="6位配对码" />
          <button type="button" class="btn" id="us-connect">连接</button>
        </div>
        <div class="muted hidden" id="us-paired-info"></div>
      </div>
      <button type="button" class="btn btn-primary" id="us-snapshot">
        立即同步当前魔典（开局快照）
      </button>
      <div class="row">
        <button type="button" class="btn" id="us-pause">暂停</button>
        <span class="muted" id="us-count">已同步 0 条</span>
      </div>
      <div class="notice hidden" id="us-notice"></div>
    </div>
  `

  const elPill = shadow.getElementById('us-pill') as HTMLButtonElement
  const elDot = shadow.getElementById('us-dot') as HTMLSpanElement
  const elPillText = shadow.getElementById('us-pill-text') as HTMLSpanElement
  const elPanel = shadow.getElementById('us-panel') as HTMLDivElement
  const elCollapse = shadow.getElementById('us-collapse') as HTMLButtonElement
  const elStatusText = shadow.getElementById('us-status-text') as HTMLElement
  const elPresetLocal = shadow.getElementById('us-preset-local') as HTMLButtonElement
  const elPresetProd = shadow.getElementById('us-preset-prod') as HTMLButtonElement
  const elServer = shadow.getElementById('us-server') as HTMLInputElement
  const elCode = shadow.getElementById('us-code') as HTMLInputElement
  const elConnect = shadow.getElementById('us-connect') as HTMLButtonElement
  const elPairedInfo = shadow.getElementById('us-paired-info') as HTMLDivElement
  const elSnapshot = shadow.getElementById('us-snapshot') as HTMLButtonElement
  const elPause = shadow.getElementById('us-pause') as HTMLButtonElement
  const elCount = shadow.getElementById('us-count') as HTMLSpanElement
  const elNotice = shadow.getElementById('us-notice') as HTMLDivElement

  const isConnected = (): boolean => Boolean(config.roomId && config.publisherToken)

  function setNotice(text: string, isError = false): void {
    lastNotice = text
    lastNoticeIsError = isError
    renderUi()
  }

  function renderUi(): void {
    // Strictly hidden when spectator or store not ready
    if (!currentStatus.grimoireReady || currentStatus.isSpectator) {
      mountHost.style.display = 'none'
      return
    }
    mountHost.style.display = 'block'

    const connected = isConnected()
    elPill.classList.toggle('hidden', config.expanded)
    elPanel.classList.toggle('hidden', !config.expanded)

    if (connected && config.paused) {
      elDot.className = 'dot warn'
      elPillText.textContent = `手札联动 · 已暂停 (${syncedCount})`
      elStatusText.textContent = '已暂停同步'
    } else if (connected) {
      elDot.className = 'dot ok'
      elPillText.textContent = `手札联动 · 已连接 (${syncedCount})`
      elStatusText.textContent = `已连接 · ${currentStatus.playerCount} 人`
    } else {
      elDot.className = 'dot'
      elPillText.textContent = '手札联动 · 未连接'
      elStatusText.textContent = `说书人模式 · ${currentStatus.playerCount} 人`
    }

    if (shadow.activeElement !== elServer) {
      elServer.value = config.serverBaseUrl
    }
    elPresetLocal.classList.toggle(
      'selected',
      config.serverBaseUrl === 'http://127.0.0.1:3010',
    )
    elPresetProd.classList.toggle(
      'selected',
      config.serverBaseUrl === 'https://botc-replayer.top',
    )

    elServer.disabled = connected
    elCode.disabled = connected
    elConnect.textContent = connected ? '断开' : '连接'
    elSnapshot.disabled = !connected
    elPause.disabled = !connected
    elPause.textContent = config.paused ? '继续' : '暂停'

    if (connected) {
      elPairedInfo.textContent = `已配对：${config.hostDisplayName || '说书人'}（${config.roomId}）`
      elPairedInfo.classList.remove('hidden')
    } else {
      elPairedInfo.textContent = ''
      elPairedInfo.classList.add('hidden')
    }

    const pendingSuffix = pendingBuffer.size() > 0 ? `（待重试 ${pendingBuffer.size()}）` : ''
    elCount.textContent = `已同步 ${syncedCount} 条${pendingSuffix}`

    if (lastNotice) {
      elNotice.textContent = lastNotice
      elNotice.classList.remove('hidden')
      elNotice.classList.toggle('error', lastNoticeIsError)
    } else {
      elNotice.classList.add('hidden')
      elNotice.classList.remove('error')
    }
  }

  function scheduleFlush(delayMs: number): void {
    if (flushTimer !== null) {
      window.clearTimeout(flushTimer)
      flushTimer = null
    }
    flushTimer = window.setTimeout(() => {
      flushTimer = null
      void flushPending()
    }, delayMs)
  }

  async function flushPending(): Promise<void> {
    if (flushing || config.paused || !isConnected() || pendingBuffer.size() === 0) {
      return
    }
    flushing = true
    const batch = pendingBuffer.peek(50)
    const url = `${config.serverBaseUrl}/api/live-bridge/rooms/${encodeURIComponent(config.roomId)}/events`

    try {
      const { status, data } = await gmPostJson(
        url,
        { events: batch },
        { Authorization: `Bearer ${config.publisherToken}` },
      )
      if (status >= 200 && status < 300) {
        const lastEv = batch[batch.length - 1]!
        pendingBuffer.ackUpTo(lastEv.seq, lastEv.sessionNonce)
        syncedCount += batch.length
        retryAttempts = 0
        flushing = false
        if (lastNoticeIsError) {
          setNotice('')
        } else {
          renderUi()
        }
        if (pendingBuffer.size() > 0) {
          scheduleFlush(80)
        }
        return
      }

      const errMsg =
        typeof data.error === 'string' && data.error.trim()
          ? data.error.trim()
          : `推送失败（HTTP ${status}）`

      if (status === 401 || status === 404) {
        config.roomId = ''
        config.publisherToken = ''
        config.hostDisplayName = ''
        saveConfig(config)
        pendingBuffer.clear()
        retryAttempts = 0
        flushing = false
        setNotice(`${errMsg}，请重新配对`, true)
        return
      }

      flushing = false
      retryAttempts += 1
      setNotice(errMsg, true)
      scheduleFlush(Math.min(15_000, 1500 * Math.pow(2, retryAttempts - 1)))
    } catch (err) {
      flushing = false
      retryAttempts += 1
      setNotice(
        err instanceof Error ? `网络异常，正在重试：${err.message}` : '网络异常，正在重试',
        true,
      )
      scheduleFlush(Math.min(15_000, 1500 * Math.pow(2, retryAttempts - 1)))
    }
  }

  function handleObserverEvent(event: GrimoireBridgeEvent): void {
    if (!isConnected()) return
    pendingBuffer.enqueue(event)
    renderUi()
    if (!config.paused) {
      scheduleFlush(event.kind === 'snapshot' ? 10 : 120)
    }
  }

  function attachStore(): boolean {
    if (observer) return true
    const store = findTownsquareStore(hostWin.document)
    if (!store) return false

    observer = createTownsquareObserver({
      store,
      onEvent: handleObserverEvent,
      onStatusChange(status) {
        currentStatus = status
        renderUi()
      },
    })
    currentStatus = observer.getStatus()
    renderUi()
    return true
  }

  elPill.addEventListener('click', () => {
    config.expanded = true
    saveConfig(config)
    renderUi()
  })

  elCollapse.addEventListener('click', () => {
    config.expanded = false
    saveConfig(config)
    renderUi()
  })

  for (const btn of [elPresetLocal, elPresetProd]) {
    btn.addEventListener('click', () => {
      if (isConnected()) return
      config.serverBaseUrl = normalizeServerBaseUrl(btn.dataset.url || '')
      saveConfig(config)
      renderUi()
    })
  }

  elServer.addEventListener('change', () => {
    config.serverBaseUrl = normalizeServerBaseUrl(elServer.value)
    saveConfig(config)
    renderUi()
  })

  elCode.addEventListener('input', () => {
    elCode.value = elCode.value.replace(/\D/g, '').slice(0, 6)
  })

  elConnect.addEventListener('click', () => {
    void (async () => {
      if (isConnected()) {
        if (flushTimer !== null) {
          window.clearTimeout(flushTimer)
          flushTimer = null
        }
        config.roomId = ''
        config.publisherToken = ''
        config.hostDisplayName = ''
        saveConfig(config)
        pendingBuffer.clear()
        setNotice('已断开配对连接。', false)
        return
      }

      const code = elCode.value.trim()
      if (!/^\d{6}$/.test(code)) {
        setNotice('请输入 6 位数字配对码。', true)
        return
      }
      config.serverBaseUrl = normalizeServerBaseUrl(elServer.value)
      saveConfig(config)
      elConnect.disabled = true

      try {
        const { status, data } = await gmPostJson(
          `${config.serverBaseUrl}/api/live-bridge/pair`,
          {
            pairCode: code,
            sourceOrigin: GRIMOIRE_ORIGIN,
            grimoireVersion: '3.3.1',
          },
        )
        if (
          status >= 200 &&
          status < 300 &&
          typeof data.roomId === 'string' &&
          typeof data.publisherToken === 'string'
        ) {
          config.roomId = data.roomId
          config.publisherToken = data.publisherToken
          config.hostDisplayName =
            typeof data.hostDisplayName === 'string' ? data.hostDisplayName : '说书人'
          config.paused = false
          saveConfig(config)
          elCode.value = ''
          pendingBuffer.clear()
          retryAttempts = 0
          setNotice('配对成功，正在发送开局快照。', false)
          observer?.emitSnapshot()
        } else {
          const errMsg =
            typeof data.error === 'string' && data.error.trim()
              ? data.error.trim()
              : `配对失败（HTTP ${status}）`
          setNotice(errMsg, true)
        }
      } catch (err) {
        setNotice(
          err instanceof Error ? `无法连接服务器：${err.message}` : '无法连接服务器',
          true,
        )
      } finally {
        elConnect.disabled = false
        renderUi()
      }
    })()
  })

  elSnapshot.addEventListener('click', () => {
    if (!observer || !isConnected()) return
    const emitted = observer.emitSnapshot()
    if (emitted) {
      setNotice('已发送当前魔典开局快照。', false)
    } else {
      setNotice('当前非说书人模式，无法发送快照。', true)
    }
  })

  elPause.addEventListener('click', () => {
    config.paused = !config.paused
    saveConfig(config)
    if (!config.paused) {
      setNotice('已恢复同步。', false)
      scheduleFlush(30)
    } else {
      setNotice('已暂停同步。', false)
    }
  })

  if (!attachStore()) {
    let tries = 0
    const pollId = window.setInterval(() => {
      tries += 1
      if (attachStore() || tries >= 120) {
        window.clearInterval(pollId)
      }
    }, 500)
  }
}

bootUserscript()
