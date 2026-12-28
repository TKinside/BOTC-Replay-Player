import { EXTENSION_VERSION } from './version'

interface PopupBridgeState {
  version: string
  mode: 'direct' | 'relay'
  serverBaseUrl: string
  paused: boolean
  syncedCount: number
  directConnected: boolean
  relayConnected: boolean
  roomId: string
  hostDisplayName: string
  lastError: string
  pendingCount: number
  grimoireDetected: boolean
  grimoireReady: boolean
  isSpectator: boolean
  playerCount: number
  isNight: boolean
  folioTabCount: number
}

interface PopupResponse {
  ok?: boolean
  error?: string
  state?: PopupBridgeState
}

const elVersion = document.getElementById('ext-version') as HTMLDivElement
const elGrimoireTab = document.getElementById('grimoire-tab-status') as HTMLSpanElement
const elGrimoireRole = document.getElementById('grimoire-role-status') as HTMLSpanElement
const elLinkStatus = document.getElementById('link-status') as HTMLSpanElement
const elTabDirect = document.getElementById('tab-direct') as HTMLButtonElement
const elTabRelay = document.getElementById('tab-relay') as HTMLButtonElement
const elPanelDirect = document.getElementById('panel-direct') as HTMLDivElement
const elPanelRelay = document.getElementById('panel-relay') as HTMLDivElement
const elFolioTab = document.getElementById('folio-tab-status') as HTMLSpanElement
const elBtnDirectToggle = document.getElementById('btn-direct-toggle') as HTMLButtonElement
const elPresetLocal = document.getElementById('preset-local') as HTMLButtonElement
const elPresetProd = document.getElementById('preset-prod') as HTMLButtonElement
const elServerUrl = document.getElementById('input-server-url') as HTMLInputElement
const elPairCode = document.getElementById('input-pair-code') as HTMLInputElement
const elBtnRelayToggle = document.getElementById('btn-relay-toggle') as HTMLButtonElement
const elRelayPairedInfo = document.getElementById('relay-paired-info') as HTMLDivElement
const elBtnSnapshot = document.getElementById('btn-snapshot') as HTMLButtonElement
const elBtnOpenSidePanel = document.getElementById('btn-open-sidepanel') as HTMLButtonElement
const elBtnPause = document.getElementById('btn-pause') as HTMLButtonElement
const elSyncedCounter = document.getElementById('synced-counter') as HTMLDivElement
const elNoticeBar = document.getElementById('notice-bar') as HTMLDivElement

let currentState: PopupBridgeState | null = null
let cachedWindowId: number | null = null
let busy = false

elVersion.textContent = `v${EXTENSION_VERSION}`

// Pre-cache current windowId so chrome.sidePanel.open({ windowId }) fires synchronously inside click gesture
chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
  if (!chrome.runtime.lastError && tabs[0] && typeof tabs[0].windowId === 'number') {
    cachedWindowId = tabs[0].windowId
  }
})

function sendPopupCommand(payload: Record<string, unknown>): Promise<PopupResponse> {
  return new Promise((resolve) => {
    chrome.runtime.sendMessage(
      { scope: 'popup', ...payload },
      (res: unknown) => {
        if (chrome.runtime.lastError) {
          resolve({ ok: false, error: chrome.runtime.lastError.message })
          return
        }
        resolve((res as PopupResponse) ?? { ok: false })
      },
    )
  })
}

function showNotice(text: string, isError = false): void {
  if (!text) {
    elNoticeBar.classList.add('hidden')
    elNoticeBar.classList.remove('error')
    elNoticeBar.textContent = ''
    return
  }
  elNoticeBar.textContent = text
  elNoticeBar.classList.remove('hidden')
  elNoticeBar.classList.toggle('error', isError)
}

function render(s: PopupBridgeState, flashMessage?: { text: string; isError: boolean }): void {
  currentState = s
  elVersion.textContent = `v${s.version || EXTENSION_VERSION}`

  // Grimoire tab status
  if (!s.grimoireDetected) {
    elGrimoireTab.textContent = '未打开 botcgrimoire.top'
    elGrimoireTab.className = 'value warn'
    elGrimoireRole.textContent = '未就绪'
    elGrimoireRole.className = 'value'
  } else if (!s.grimoireReady) {
    elGrimoireTab.textContent = '已检测到魔典页面（等待加载）'
    elGrimoireTab.className = 'value crystal'
    elGrimoireRole.textContent = '初始化中'
    elGrimoireRole.className = 'value'
  } else if (s.isSpectator) {
    elGrimoireTab.textContent = '已检测到魔典页面'
    elGrimoireTab.className = 'value ok'
    elGrimoireRole.textContent = '旁观者模式（已静默休眠）'
    elGrimoireRole.className = 'value warn'
  } else {
    elGrimoireTab.textContent = `已检测到魔典（${s.playerCount} 名玩家）`
    elGrimoireTab.className = 'value ok'
    elGrimoireRole.textContent = `说书人模式 · ${s.isNight ? '夜晚' : '白天'}`
    elGrimoireRole.className = 'value ok'
  }

  const isConnected = s.mode === 'direct' ? s.directConnected : s.relayConnected
  if (isConnected && s.paused) {
    elLinkStatus.textContent = '已暂停同步'
    elLinkStatus.className = 'value warn'
  } else if (s.mode === 'direct' && s.directConnected) {
    elLinkStatus.textContent = '同机直连中'
    elLinkStatus.className = 'value ok'
  } else if (s.mode === 'relay' && s.relayConnected) {
    elLinkStatus.textContent = '6 位配对码已连接'
    elLinkStatus.className = 'value ok'
  } else {
    elLinkStatus.textContent = '未连接'
    elLinkStatus.className = 'value'
  }

  // Mode tabs
  elTabDirect.classList.toggle('active', s.mode === 'direct')
  elTabRelay.classList.toggle('active', s.mode === 'relay')
  elPanelDirect.classList.toggle('hidden', s.mode !== 'direct')
  elPanelRelay.classList.toggle('hidden', s.mode !== 'relay')

  // Direct panel
  if (s.folioTabCount > 0) {
    elFolioTab.textContent = `已检测到 ${s.folioTabCount} 个手札页面`
    elFolioTab.className = 'value ok'
  } else {
    elFolioTab.textContent = '请先打开说书人手札页面'
    elFolioTab.className = 'value warn'
  }
  elBtnDirectToggle.textContent = s.directConnected ? '断开同机直连' : '连接同机手札'
  elBtnDirectToggle.disabled =
    busy ||
    (!s.directConnected &&
      (!s.grimoireDetected || (s.grimoireReady && s.isSpectator) || s.folioTabCount === 0))

  // Relay panel
  if (document.activeElement !== elServerUrl) {
    elServerUrl.value = s.serverBaseUrl
  }
  const normalizedUrl = s.serverBaseUrl.replace(/\/+$/, '')
  elPresetLocal.classList.toggle('selected', normalizedUrl === 'http://127.0.0.1:3010')
  elPresetProd.classList.toggle('selected', normalizedUrl === 'https://botc-replayer.top')
  elServerUrl.disabled = busy || s.relayConnected
  elPairCode.disabled = busy || s.relayConnected
  elBtnRelayToggle.textContent = s.relayConnected ? '断开' : '连接'
  elBtnRelayToggle.disabled = busy

  if (s.relayConnected && s.roomId) {
    elRelayPairedInfo.textContent = `已配对说书人：${s.hostDisplayName || '说书人'}（${s.roomId}）`
    elRelayPairedInfo.classList.remove('hidden')
  } else {
    elRelayPairedInfo.textContent = ''
    elRelayPairedInfo.classList.add('hidden')
  }

  // Snapshot & Pause
  const canOperateStoryteller = s.grimoireReady && !s.isSpectator
  elBtnSnapshot.disabled = busy || !canOperateStoryteller || !isConnected
  elBtnPause.textContent = s.paused ? '继续同步' : '暂停同步'
  elBtnPause.disabled = busy || !isConnected

  const pendingSuffix = s.pendingCount > 0 ? `（待重试 ${s.pendingCount}）` : ''
  elSyncedCounter.textContent = ''
  elSyncedCounter.appendChild(document.createTextNode('已同步 '))
  const countStrong = document.createElement('strong')
  countStrong.textContent = String(s.syncedCount)
  elSyncedCounter.appendChild(countStrong)
  elSyncedCounter.appendChild(document.createTextNode(` 条${pendingSuffix}`))

  if (flashMessage) {
    showNotice(flashMessage.text, flashMessage.isError)
  } else if (s.lastError) {
    showNotice(s.lastError, true)
  } else {
    showNotice('')
  }
}

async function refreshState(): Promise<void> {
  const res = await sendPopupCommand({ type: 'get_state' })
  if (res.state) {
    render(res.state)
  } else if (res.error) {
    showNotice(res.error, true)
  }
}

elTabDirect.addEventListener('click', () => {
  void (async () => {
    busy = true
    const res = await sendPopupCommand({ type: 'set_mode', mode: 'direct' })
    busy = false
    if (res.state) render(res.state)
  })()
})

elTabRelay.addEventListener('click', () => {
  void (async () => {
    busy = true
    const res = await sendPopupCommand({ type: 'set_mode', mode: 'relay' })
    busy = false
    if (res.state) render(res.state)
  })()
})

for (const presetBtn of [elPresetLocal, elPresetProd]) {
  presetBtn.addEventListener('click', () => {
    const url = presetBtn.dataset.url || ''
    elServerUrl.value = url
    void (async () => {
      const res = await sendPopupCommand({ type: 'set_server', serverBaseUrl: url })
      if (res.state) render(res.state)
    })()
  })
}

elServerUrl.addEventListener('change', () => {
  void (async () => {
    const res = await sendPopupCommand({
      type: 'set_server',
      serverBaseUrl: elServerUrl.value,
    })
    if (res.state) render(res.state)
  })()
})

elPairCode.addEventListener('input', () => {
  elPairCode.value = elPairCode.value.replace(/\D/g, '').slice(0, 6)
})

elBtnDirectToggle.addEventListener('click', () => {
  void (async () => {
    if (!currentState) return
    busy = true
    const res = currentState.directConnected
      ? await sendPopupCommand({ type: 'disconnect' })
      : await sendPopupCommand({ type: 'connect_direct' })
    busy = false
    if (res.state) {
      render(
        res.state,
        res.ok
          ? {
              text: res.state.directConnected
                ? '已连接同机手札并触发开局快照同步。'
                : '已断开同机直连。',
              isError: false,
            }
          : { text: res.error || '连接失败', isError: true },
      )
    }
  })()
})

elBtnRelayToggle.addEventListener('click', () => {
  void (async () => {
    if (!currentState) return
    busy = true
    const res = currentState.relayConnected
      ? await sendPopupCommand({ type: 'disconnect' })
      : await sendPopupCommand({
          type: 'pair_relay',
          serverBaseUrl: elServerUrl.value,
          pairCode: elPairCode.value,
        })
    busy = false
    if (res.state) {
      if (res.ok && res.state.relayConnected) {
        elPairCode.value = ''
      }
      render(
        res.state,
        res.ok
          ? {
              text: res.state.relayConnected
                ? '配对成功，已触发开局快照同步。'
                : '已断开配对连接。',
              isError: false,
            }
          : { text: res.error || '配对失败', isError: true },
      )
    }
  })()
})

elBtnSnapshot.addEventListener('click', () => {
  void (async () => {
    busy = true
    const res = await sendPopupCommand({ type: 'request_snapshot' })
    busy = false
    if (res.state) {
      render(
        res.state,
        res.ok
          ? { text: '已发送当前魔典开局快照。', isError: false }
          : { text: res.error || '同步快照失败', isError: true },
      )
    }
  })()
})

elBtnOpenSidePanel.addEventListener('click', () => {
  const sidePanelApi = (
    chrome as unknown as {
      sidePanel?: { open?: (opts: { windowId: number }) => Promise<void> }
    }
  ).sidePanel
  if (!sidePanelApi?.open) {
    showNotice('当前浏览器版本暂不支持侧边栏发令台。', true)
    return
  }

  const openForWindow = (windowId: number) => {
    void sidePanelApi
      .open!({ windowId })
      .then(() => {
        window.close()
      })
      .catch((err: unknown) => {
        showNotice(
          err instanceof Error ? `无法打开侧边栏：${err.message}` : '无法打开侧边栏。',
          true,
        )
      })
  }

  if (cachedWindowId !== null) {
    openForWindow(cachedWindowId)
    return
  }

  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const wid = tabs[0]?.windowId
    if (typeof wid === 'number') {
      cachedWindowId = wid
      openForWindow(wid)
    } else {
      showNotice('未能定位当前浏览器窗口，请重试。', true)
    }
  })
})

elBtnPause.addEventListener('click', () => {
  void (async () => {
    busy = true
    const res = await sendPopupCommand({ type: 'toggle_pause' })
    busy = false
    if (res.state) {
      render(res.state, {
        text: res.state.paused ? '已暂停事件同步。' : '已恢复事件同步。',
        isError: false,
      })
    }
  })()
})

void refreshState()
window.setInterval(() => {
  if (!busy) {
    void refreshState()
  }
}, 2500)
