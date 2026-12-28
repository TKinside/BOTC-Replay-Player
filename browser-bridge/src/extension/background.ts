import type {
  GrimoireBridgeEvent,
  TownsquareStatusSnapshot,
} from '../probeCore'
import type {
  FolioEditorTargetTab,
  GuidedHudCommand,
  GuidedHudSyncState,
  HudConnectionMeta,
} from './hudProtocol'

type BridgeMode = 'direct' | 'relay'

interface PersistedBridgeState {
  mode: BridgeMode
  serverBaseUrl: string
  paused: boolean
  syncedCount: number
  directConnected: boolean
  relayConnected: boolean
  leftDockCollapsed: boolean
  roomId: string
  publisherToken: string
  hostDisplayName: string
  lastError: string
  pendingRelayQueue: GrimoireBridgeEvent[]
}

interface RuntimeStatusState {
  grimoireTabId: number | null
  grimoireDetected: boolean
  grimoireStatus: TownsquareStatusSnapshot
  folioTabCount: number
  activeTabKind: 'grimoire' | 'folio' | 'other'
  rightSidePanelWidth: number | null
  grimoireTabZoom: number
}

interface TabMessageResult {
  ok: boolean
  response?: Record<string, unknown>
}

const STORAGE_KEY = 'botcLiveBridgeExtStateV1'
const HUD_SESSION_STORAGE_KEY = 'botcLiveBridgeHudStateV1'
const GRIMOIRE_STATUS_SESSION_KEY = 'botcLiveBridgeGrimoireStatusV1'
const RIGHT_PANEL_WIDTH_SESSION_KEY = 'botcLiveBridgeRightPanelWidthV1'
const EXTENSION_VERSION = '0.6.0'
const GRIMOIRE_ORIGIN = 'https://botcgrimoire.top'
const GRIMOIRE_URL_PATTERNS = [
  'https://botcgrimoire.top/*',
  'https://*.botcgrimoire.top/*',
]
const FOLIO_URL_PATTERNS = [
  'https://botc-replayer.top/*',
  'http://127.0.0.1:3010/*',
  'http://localhost:3010/*',
]
const MAX_PENDING_QUEUE = 300

const DEFAULT_PERSISTED: PersistedBridgeState = {
  mode: 'direct',
  serverBaseUrl: 'https://botc-replayer.top',
  paused: false,
  syncedCount: 0,
  directConnected: false,
  relayConnected: false,
  leftDockCollapsed: false,
  roomId: '',
  publisherToken: '',
  hostDisplayName: '',
  lastError: '',
  pendingRelayQueue: [],
}

const EMPTY_GRIMOIRE_STATUS: TownsquareStatusSnapshot = {
  grimoireReady: false,
  isSpectator: false,
  playerCount: 0,
  isNight: false,
  sessionId: '',
}

let state: PersistedBridgeState = { ...DEFAULT_PERSISTED }
let latestHudState: GuidedHudSyncState | null = null
const runtime: RuntimeStatusState = {
  grimoireTabId: null,
  grimoireDetected: false,
  grimoireStatus: { ...EMPTY_GRIMOIRE_STATUS },
  folioTabCount: 0,
  activeTabKind: 'other',
  rightSidePanelWidth: null,
  grimoireTabZoom: 1,
}

let loadPromise: Promise<void> | null = null
let flushTimer: ReturnType<typeof setTimeout> | null = null
let isFlushingRelay = false
let relayRetryAttempts = 0
let pausedDirectQueue: GrimoireBridgeEvent[] = []
const directDebouncerFlushTimers: Record<
  'phase_toggle' | 'seat_state_diff',
  ReturnType<typeof setTimeout> | null
> = {
  phase_toggle: null,
  seat_state_diff: null,
}

function normalizeServerBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '')
  return trimmed || 'https://botc-replayer.top'
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function classifyTabUrl(url?: string): 'grimoire' | 'folio' | 'other' {
  if (!url || typeof url !== 'string') return 'other'
  try {
    const parsed = new URL(url)
    const host = parsed.hostname.toLowerCase()
    if (
      parsed.protocol === 'https:' &&
      (host === 'botcgrimoire.top' || host.endsWith('.botcgrimoire.top'))
    ) {
      return 'grimoire'
    }
    if (
      (parsed.protocol === 'https:' && host === 'botc-replayer.top') ||
      (parsed.protocol === 'http:' &&
        (host === '127.0.0.1' || host === 'localhost') &&
        parsed.port === '3010')
    ) {
      return 'folio'
    }
  } catch {
    // Non-URL (e.g. chrome://)
  }
  return 'other'
}

async function refreshActiveTabKind(): Promise<'grimoire' | 'folio' | 'other'> {
  try {
    let activeTab: chrome.tabs.Tab | undefined
    if (chrome.windows?.getLastFocused) {
      const normalWin = await new Promise<chrome.windows.Window | null>((resolve) => {
        chrome.windows.getLastFocused(
          { populate: true, windowTypes: ['normal'] },
          (win) => {
            if (chrome.runtime.lastError || !win) {
              resolve(null)
              return
            }
            resolve(win)
          },
        )
      })
      activeTab = normalWin?.tabs?.find((t) => t.active)
    }
    if (!activeTab) {
      const tabs = await queryTabs({ active: true, lastFocusedWindow: true })
      activeTab = tabs[0]
    }
    if (activeTab?.url) {
      runtime.activeTabKind = classifyTabUrl(activeTab.url)
    }
  } catch {
    // Ignore window query errors
  }
  return runtime.activeTabKind
}

function clampTabZoom(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return 1
  return Math.min(1.5, Math.max(0.5, Math.round(raw * 1000) / 1000))
}

function clampSidePanelWidth(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null
  const rounded = Math.round(raw)
  if (rounded < 260 || rounded > 640) return null
  return rounded
}

function saveRightPanelWidthSession(width: number | null): void {
  try {
    if (chrome.storage?.session) {
      chrome.storage.session.set({ [RIGHT_PANEL_WIDTH_SESSION_KEY]: width }, () => {
        void chrome.runtime.lastError
      })
    }
  } catch {
    // Session storage may be unavailable
  }
}

function loadRightPanelWidthSession(): Promise<number | null> {
  return new Promise((resolve) => {
    try {
      if (!chrome.storage?.session) {
        resolve(null)
        return
      }
      chrome.storage.session.get([RIGHT_PANEL_WIDTH_SESSION_KEY], (res) => {
        if (chrome.runtime.lastError) {
          resolve(null)
          return
        }
        resolve(clampSidePanelWidth(res?.[RIGHT_PANEL_WIDTH_SESSION_KEY]))
      })
    } catch {
      resolve(null)
    }
  })
}

async function refreshGrimoireTabZoom(tabId?: number): Promise<number> {
  const targetId = typeof tabId === 'number' ? tabId : runtime.grimoireTabId
  if (typeof targetId !== 'number' || !chrome.tabs?.getZoom) {
    return runtime.grimoireTabZoom
  }
  try {
    const zoom = await new Promise<number>((resolve) => {
      chrome.tabs.getZoom(targetId, (factor) => {
        if (chrome.runtime.lastError || typeof factor !== 'number') {
          resolve(1)
          return
        }
        resolve(clampTabZoom(factor))
      })
    })
    runtime.grimoireTabZoom = zoom
    return zoom
  } catch {
    return runtime.grimoireTabZoom
  }
}

function buildHudMeta(): HudConnectionMeta {
  return {
    grimoireDetected: runtime.grimoireDetected,
    grimoireReady: runtime.grimoireStatus.grimoireReady,
    isSpectator:
      runtime.grimoireStatus.grimoireReady && runtime.grimoireStatus.isSpectator,
    directConnected: state.mode === 'direct' && state.directConnected,
    folioTabCount: runtime.folioTabCount,
    ...(state.lastError ? { lastError: state.lastError } : {}),
    activeTabKind: runtime.activeTabKind,
    leftDockCollapsed: Boolean(state.leftDockCollapsed),
    ...(runtime.rightSidePanelWidth !== null
      ? { rightSidePanelWidth: runtime.rightSidePanelWidth }
      : {}),
    grimoireTabZoom: runtime.grimoireTabZoom,
  }
}

function clearDirectDebouncerFlushTimers(): void {
  for (const kind of ['phase_toggle', 'seat_state_diff'] as const) {
    const t = directDebouncerFlushTimers[kind]
    if (t !== null) {
      clearTimeout(t)
      directDebouncerFlushTimers[kind] = null
    }
  }
}

function scheduleDirectDebouncerFlush(kind: 'phase_toggle' | 'seat_state_diff'): void {
  const existing = directDebouncerFlushTimers[kind]
  if (existing !== null) {
    clearTimeout(existing)
  }
  const waitMs = kind === 'phase_toggle' ? 3150 : 6150
  directDebouncerFlushTimers[kind] = setTimeout(() => {
    directDebouncerFlushTimers[kind] = null
    void (async () => {
      await ensureLoaded()
      if (state.mode !== 'direct' || !state.directConnected || state.paused) return
      await broadcastToFolioTabs({ type: 'flush_debouncer_due' })
    })()
  }, waitMs)
}

function createTabSafe(createProps: chrome.tabs.CreateProperties): Promise<chrome.tabs.Tab | null> {
  return new Promise((resolve) => {
    chrome.tabs.create(createProps, (tab) => {
      if (chrome.runtime.lastError || !tab) {
        resolve(null)
        return
      }
      resolve(tab)
    })
  })
}

function getTabSafe(tabId: number): Promise<chrome.tabs.Tab | null> {
  return new Promise((resolve) => {
    chrome.tabs.get(tabId, (tab) => {
      if (chrome.runtime.lastError || !tab) {
        resolve(null)
        return
      }
      resolve(tab)
    })
  })
}

function waitForTabComplete(tabId: number, timeoutMs = 4500): Promise<void> {
  return new Promise((resolve) => {
    let settled = false
    const done = () => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      chrome.tabs.onUpdated.removeListener(onUpdated)
      resolve()
    }
    const onUpdated = (
      updatedTabId: number,
      changeInfo: chrome.tabs.OnUpdatedInfo,
    ) => {
      if (updatedTabId === tabId && changeInfo.status === 'complete') {
        done()
      }
    }
    chrome.tabs.onUpdated.addListener(onUpdated)
    const timer = setTimeout(done, timeoutMs)
    void getTabSafe(tabId).then((tab) => {
      if (tab?.status === 'complete') {
        done()
      }
    })
  })
}

async function openBackgroundFolioTab(): Promise<chrome.tabs.Tab | null> {
  const url = normalizeServerBaseUrl(state.serverBaseUrl)
  const created = await createTabSafe({ url, active: false })
  if (!created || typeof created.id !== 'number') {
    return null
  }
  await waitForTabComplete(created.id, 4500)
  await ensureFolioScriptsInjected(created.id)
  await delay(200)
  return created
}

async function focusOrOpenFolioTab(
  targetTab?: FolioEditorTargetTab,
): Promise<boolean> {
  const tabs = await resolveFolioTabs()
  const preferred =
    tabs.find((t) => typeof t.url === 'string' && t.url.includes('/matches/')) ??
    tabs[0]
  if (preferred && typeof preferred.id === 'number') {
    await new Promise<void>((resolve) => {
      chrome.tabs.update(preferred.id!, { active: true }, () => {
        void chrome.runtime.lastError
        resolve()
      })
    })
    if (typeof preferred.windowId === 'number' && chrome.windows?.update) {
      await new Promise<void>((resolve) => {
        chrome.windows.update(preferred.windowId, { focused: true }, () => {
          void chrome.runtime.lastError
          resolve()
        })
      })
    }
    if (targetTab) {
      const sent = await sendTabMessage(preferred.id, {
        scope: 'to_folio',
        type: 'switch_editor_tab',
        tab: targetTab,
      })
      if (!sent.ok) {
        const injected = await ensureFolioScriptsInjected(preferred.id)
        if (injected) {
          await delay(80)
          await sendTabMessage(preferred.id, {
            scope: 'to_folio',
            type: 'switch_editor_tab',
            tab: targetTab,
          })
        }
      }
    }
    return true
  }

  const opened = await createTabSafe({
    url: normalizeServerBaseUrl(state.serverBaseUrl),
    active: true,
  })
  return Boolean(opened)
}

async function focusGrimoireTab(): Promise<boolean> {
  const tab = await resolveGrimoireTab()
  if (!tab || typeof tab.id !== 'number') return false
  await new Promise<void>((resolve) => {
    chrome.tabs.update(tab.id!, { active: true }, () => {
      void chrome.runtime.lastError
      resolve()
    })
  })
  if (typeof tab.windowId === 'number' && chrome.windows?.update) {
    await new Promise<void>((resolve) => {
      chrome.windows.update(tab.windowId, { focused: true }, () => {
        void chrome.runtime.lastError
        resolve()
      })
    })
  }
  return true
}

function saveGrimoireStatusSession(status: TownsquareStatusSnapshot | null): void {
  try {
    if (chrome.storage?.session) {
      chrome.storage.session.set({ [GRIMOIRE_STATUS_SESSION_KEY]: status }, () => {
        void chrome.runtime.lastError
      })
    }
  } catch {
    // Session storage may be unavailable
  }
}

function loadGrimoireStatusSession(): Promise<TownsquareStatusSnapshot | null> {
  return new Promise((resolve) => {
    try {
      if (!chrome.storage?.session) {
        resolve(null)
        return
      }
      chrome.storage.session.get([GRIMOIRE_STATUS_SESSION_KEY], (res) => {
        if (chrome.runtime.lastError) {
          resolve(null)
          return
        }
        const stored = res?.[GRIMOIRE_STATUS_SESSION_KEY]
        resolve(
          stored && typeof stored === 'object'
            ? (stored as TownsquareStatusSnapshot)
            : null,
        )
      })
    } catch {
      resolve(null)
    }
  })
}

function applyGrimoireStatus(raw: Partial<TownsquareStatusSnapshot>): void {
  const grimoireReady = Boolean(raw.grimoireReady)
  runtime.grimoireStatus = {
    grimoireReady,
    isSpectator: grimoireReady && raw.isSpectator === true,
    playerCount: typeof raw.playerCount === 'number' ? raw.playerCount : 0,
    isNight: Boolean(raw.isNight),
    sessionId: typeof raw.sessionId === 'string' ? raw.sessionId : '',
  }
  saveGrimoireStatusSession(grimoireReady ? runtime.grimoireStatus : null)
}

function saveHudStateSession(hudState: GuidedHudSyncState | null): void {
  try {
    if (chrome.storage?.session) {
      chrome.storage.session.set({ [HUD_SESSION_STORAGE_KEY]: hudState }, () => {
        void chrome.runtime.lastError
      })
    }
  } catch {
    // Session storage may be unavailable
  }
}

function loadHudStateSession(): Promise<GuidedHudSyncState | null> {
  return new Promise((resolve) => {
    try {
      if (!chrome.storage?.session) {
        resolve(null)
        return
      }
      chrome.storage.session.get([HUD_SESSION_STORAGE_KEY], (res) => {
        if (chrome.runtime.lastError) {
          resolve(null)
          return
        }
        const stored = res?.[HUD_SESSION_STORAGE_KEY]
        resolve(
          stored && typeof stored === 'object' ? (stored as GuidedHudSyncState) : null,
        )
      })
    } catch {
      resolve(null)
    }
  })
}

function ensureLoaded(): Promise<void> {
  if (!loadPromise) {
    loadPromise = Promise.all([
      new Promise<void>((resolve) => {
        chrome.storage.local.get([STORAGE_KEY], (res) => {
          const stored = res?.[STORAGE_KEY] as Partial<PersistedBridgeState> | undefined
          if (stored && typeof stored === 'object') {
            state = {
              ...DEFAULT_PERSISTED,
              ...stored,
              pendingRelayQueue: Array.isArray(stored.pendingRelayQueue)
                ? stored.pendingRelayQueue.slice(-MAX_PENDING_QUEUE)
                : [],
            }
          }
          resolve()
        })
      }),
      loadHudStateSession().then((hud) => {
        if (hud && !latestHudState) {
          latestHudState = hud
        }
      }),
      loadGrimoireStatusSession().then((grimoireStatus) => {
        if (grimoireStatus && !runtime.grimoireStatus.grimoireReady) {
          runtime.grimoireStatus = {
            grimoireReady: Boolean(grimoireStatus.grimoireReady),
            isSpectator:
              Boolean(grimoireStatus.grimoireReady) &&
              grimoireStatus.isSpectator === true,
            playerCount:
              typeof grimoireStatus.playerCount === 'number'
                ? grimoireStatus.playerCount
                : 0,
            isNight: Boolean(grimoireStatus.isNight),
            sessionId:
              typeof grimoireStatus.sessionId === 'string'
                ? grimoireStatus.sessionId
                : '',
          }
          if (runtime.grimoireStatus.grimoireReady) {
            runtime.grimoireDetected = true
          }
        }
      }),
      loadRightPanelWidthSession().then((width) => {
        if (width !== null && runtime.rightSidePanelWidth === null) {
          runtime.rightSidePanelWidth = width
        }
      }),
    ]).then(() => undefined)
  }
  return loadPromise
}

function saveState(): void {
  chrome.storage.local.set({ [STORAGE_KEY]: state }, () => {
    void chrome.runtime.lastError
  })
}

function queryTabs(queryInfo: chrome.tabs.QueryInfo): Promise<chrome.tabs.Tab[]> {
  return new Promise((resolve) => {
    chrome.tabs.query(queryInfo, (tabs) => {
      if (chrome.runtime.lastError) {
        resolve([])
        return
      }
      resolve(tabs ?? [])
    })
  })
}

function sendTabMessage(
  tabId: number,
  message: Record<string, unknown>,
): Promise<TabMessageResult> {
  return new Promise((resolve) => {
    chrome.tabs.sendMessage(tabId, message, (response: unknown) => {
      if (chrome.runtime.lastError) {
        resolve({ ok: false })
        return
      }
      resolve({
        ok: true,
        response:
          response && typeof response === 'object'
            ? (response as Record<string, unknown>)
            : undefined,
      })
    })
  })
}

async function executeScriptSafe(
  details: chrome.scripting.ScriptInjection<unknown[], unknown>,
): Promise<boolean> {
  if (!chrome.scripting?.executeScript) return false
  try {
    await chrome.scripting.executeScript(details)
    return true
  } catch {
    return false
  }
}

async function ensureGrimoireScriptsInjected(tabId: number): Promise<boolean> {
  const okIsolated = await executeScriptSafe({
    target: { tabId },
    files: ['grimoire-content.js'],
    world: 'ISOLATED',
  })
  const okMain = await executeScriptSafe({
    target: { tabId },
    files: ['grimoire-main-probe.js'],
    world: 'MAIN',
  })
  return okIsolated && okMain
}

async function ensureFolioScriptsInjected(tabId: number): Promise<boolean> {
  return executeScriptSafe({
    target: { tabId },
    files: ['folio-content.js'],
    world: 'ISOLATED',
  })
}

async function injectAllOpenMatchingTabs(): Promise<void> {
  const [grimoireTabs, folioTabs] = await Promise.all([
    queryTabs({ url: GRIMOIRE_URL_PATTERNS }),
    queryTabs({ url: FOLIO_URL_PATTERNS }),
  ])
  for (const tab of grimoireTabs) {
    if (typeof tab.id === 'number') {
      await ensureGrimoireScriptsInjected(tab.id)
    }
  }
  for (const tab of folioTabs) {
    if (typeof tab.id === 'number') {
      await ensureFolioScriptsInjected(tab.id)
    }
  }
}

async function resolveGrimoireTab(): Promise<chrome.tabs.Tab | null> {
  const tabs = await queryTabs({ url: GRIMOIRE_URL_PATTERNS })
  runtime.grimoireDetected = tabs.length > 0
  if (tabs.length === 0) {
    runtime.grimoireTabId = null
    runtime.grimoireStatus = { ...EMPTY_GRIMOIRE_STATUS }
    saveGrimoireStatusSession(null)
    return null
  }
  const existing =
    runtime.grimoireTabId !== null
      ? tabs.find((t) => t.id === runtime.grimoireTabId)
      : undefined
  const active = tabs.find((t) => t.active)
  const chosen = existing ?? active ?? tabs[0]!
  runtime.grimoireTabId = typeof chosen.id === 'number' ? chosen.id : null
  if (runtime.grimoireTabId !== null) {
    await refreshGrimoireTabZoom(runtime.grimoireTabId)
  }
  return chosen
}

async function resolveFolioTabs(): Promise<chrome.tabs.Tab[]> {
  const tabs = await queryTabs({ url: FOLIO_URL_PATTERNS })
  runtime.folioTabCount = tabs.length
  return tabs
}

async function broadcastToFolioTabs(
  payload: Record<string, unknown>,
): Promise<number> {
  const tabs = await resolveFolioTabs()
  let delivered = 0
  for (const tab of tabs) {
    if (typeof tab.id !== 'number') continue
    let res = await sendTabMessage(tab.id, {
      scope: 'to_folio',
      ...payload,
    })
    if (!res.ok) {
      const injected = await ensureFolioScriptsInjected(tab.id)
      if (injected) {
        await delay(80)
        res = await sendTabMessage(tab.id, {
          scope: 'to_folio',
          ...payload,
        })
      }
    }
    if (res.ok) delivered += 1
  }
  return delivered
}

async function broadcastHudState(): Promise<void> {
  const meta = buildHudMeta()
  const grimoireTabs = await queryTabs({ url: GRIMOIRE_URL_PATTERNS })
  for (const tab of grimoireTabs) {
    if (typeof tab.id !== 'number') continue
    await sendTabMessage(tab.id, {
      scope: 'to_grimoire',
      type: 'hud_state',
      state: latestHudState,
      meta,
    })
  }
  try {
    chrome.runtime.sendMessage(
      {
        scope: 'to_sidepanel',
        type: 'hud_state',
        state: latestHudState,
        meta,
      },
      () => {
        void chrome.runtime.lastError
      },
    )
  } catch {
    // Ignore when no side panel is open
  }
}

async function requestGrimoireStatus(): Promise<TownsquareStatusSnapshot> {
  const tab = await resolveGrimoireTab()
  if (!tab || typeof tab.id !== 'number') {
    return runtime.grimoireStatus
  }

  let res = await sendTabMessage(tab.id, {
    scope: 'to_grimoire',
    type: 'request_status',
  })

  if (!res.ok || !res.response?.status) {
    const injected = await ensureGrimoireScriptsInjected(tab.id)
    if (injected) {
      await delay(150)
      res = await sendTabMessage(tab.id, {
        scope: 'to_grimoire',
        type: 'request_status',
      })
    }
  }

  if (res.ok && res.response?.status && typeof res.response.status === 'object') {
    applyGrimoireStatus(res.response.status as Partial<TownsquareStatusSnapshot>)
  }

  return runtime.grimoireStatus
}

async function requestGrimoireSnapshot(): Promise<{
  ok: boolean
  error?: string
}> {
  const tab = await resolveGrimoireTab()
  if (!tab || typeof tab.id !== 'number') {
    return { ok: false, error: '未检测到打开的 botcgrimoire.top 魔典页面' }
  }

  if (!runtime.grimoireStatus.grimoireReady) {
    await requestGrimoireStatus()
  }

  if (runtime.grimoireStatus.grimoireReady && runtime.grimoireStatus.isSpectator) {
    return { ok: false, error: '当前魔典处于旁观者模式，已静默禁止采集' }
  }

  let sent = await sendTabMessage(tab.id, {
    scope: 'to_grimoire',
    type: 'request_snapshot',
  })
  if (!sent.ok) {
    const injected = await ensureGrimoireScriptsInjected(tab.id)
    if (injected) {
      await delay(150)
      sent = await sendTabMessage(tab.id, {
        scope: 'to_grimoire',
        type: 'request_snapshot',
      })
    }
  }

  if (!sent.ok) {
    return { ok: false, error: '无法与魔典页面通信，请刷新魔典页面后重试' }
  }
  return { ok: true }
}

async function relaySendChatToGrimoire(params: {
  requestId: string
  seatIndex?: number
  playerId?: string
  playerName?: string
  text: string
}): Promise<Record<string, unknown>> {
  const tab = await resolveGrimoireTab()
  if (!tab || typeof tab.id !== 'number') {
    return {
      requestId: params.requestId,
      ok: false,
      error: '未检测到打开的 botcgrimoire.top 魔典页面',
    }
  }

  const payload = {
    scope: 'to_grimoire',
    type: 'send_chat',
    requestId: params.requestId,
    seatIndex: params.seatIndex,
    playerId: params.playerId,
    playerName: params.playerName,
    text: params.text,
  }

  let res = await sendTabMessage(tab.id, payload)
  if (!res.ok || res.response?.timedOut === true) {
    const injected = await ensureGrimoireScriptsInjected(tab.id)
    if (injected) {
      await delay(150)
      res = await sendTabMessage(tab.id, payload)
    }
  }

  if (!res.ok || !res.response) {
    return {
      requestId: params.requestId,
      ok: false,
      error: '无法向魔典页面发送私聊，请刷新魔典页面后重试',
    }
  }

  return res.response
}

function buildPopupSnapshot() {
  return {
    version: EXTENSION_VERSION,
    mode: state.mode,
    serverBaseUrl: state.serverBaseUrl,
    paused: state.paused,
    syncedCount: state.syncedCount,
    directConnected: state.directConnected,
    relayConnected: state.relayConnected,
    roomId: state.roomId,
    hostDisplayName: state.hostDisplayName,
    lastError: state.lastError,
    pendingCount:
      state.mode === 'relay'
        ? state.pendingRelayQueue.length
        : pausedDirectQueue.length,
    grimoireDetected: runtime.grimoireDetected,
    grimoireReady: runtime.grimoireStatus.grimoireReady,
    isSpectator: runtime.grimoireStatus.grimoireReady && runtime.grimoireStatus.isSpectator,
    playerCount: runtime.grimoireStatus.playerCount,
    isNight: runtime.grimoireStatus.isNight,
    folioTabCount: runtime.folioTabCount,
  }
}

function clearRelayFlushTimer(): void {
  if (flushTimer !== null) {
    clearTimeout(flushTimer)
    flushTimer = null
  }
}

function scheduleRelayFlush(delayMs: number): void {
  clearRelayFlushTimer()
  flushTimer = setTimeout(() => {
    flushTimer = null
    void flushRelayQueue()
  }, delayMs)
}

async function flushRelayQueue(): Promise<void> {
  await ensureLoaded()
  if (isFlushingRelay) return
  if (
    state.mode !== 'relay' ||
    !state.relayConnected ||
    state.paused ||
    !state.roomId ||
    !state.publisherToken
  ) {
    return
  }
  if (state.pendingRelayQueue.length === 0) return

  isFlushingRelay = true
  const batch = state.pendingRelayQueue.slice(0, 50)
  const url = `${normalizeServerBaseUrl(state.serverBaseUrl)}/api/live-bridge/rooms/${encodeURIComponent(state.roomId)}/events`

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${state.publisherToken}`,
      },
      body: JSON.stringify({ events: batch }),
    })

    if (res.ok) {
      const lastBatchSeq = batch[batch.length - 1]!.seq
      const batchNonce = batch[batch.length - 1]!.sessionNonce
      state.pendingRelayQueue = state.pendingRelayQueue.filter((ev) => {
        if (ev.sessionNonce !== batchNonce) return true
        return ev.seq > lastBatchSeq
      })
      state.syncedCount += batch.length
      state.lastError = ''
      relayRetryAttempts = 0
      saveState()
      isFlushingRelay = false
      if (state.pendingRelayQueue.length > 0) {
        scheduleRelayFlush(80)
      }
      return
    }

    let serverError = `推送失败（HTTP ${res.status}）`
    try {
      const errBody = (await res.json()) as { error?: string }
      if (typeof errBody?.error === 'string' && errBody.error.trim()) {
        serverError = errBody.error.trim()
      }
    } catch {
      // Ignore non-JSON error body
    }

    if (res.status === 401 || res.status === 404) {
      state.relayConnected = false
      state.roomId = ''
      state.publisherToken = ''
      state.hostDisplayName = ''
      state.pendingRelayQueue = []
      state.lastError = `${serverError}，请重新配对`
      relayRetryAttempts = 0
      saveState()
      isFlushingRelay = false
      return
    }

    state.lastError = serverError
    saveState()
    isFlushingRelay = false
    relayRetryAttempts += 1
    const backoffMs = Math.min(15_000, 1500 * Math.pow(2, relayRetryAttempts - 1))
    scheduleRelayFlush(backoffMs)
  } catch (err) {
    state.lastError =
      err instanceof Error ? `网络异常，正在重试：${err.message}` : '网络异常，正在重试'
    saveState()
    isFlushingRelay = false
    relayRetryAttempts += 1
    const backoffMs = Math.min(15_000, 1500 * Math.pow(2, relayRetryAttempts - 1))
    scheduleRelayFlush(backoffMs)
  }
}

async function handleIncomingGrimoireEvent(
  event: GrimoireBridgeEvent,
  reportedStatus?: Partial<TownsquareStatusSnapshot>,
): Promise<void> {
  await ensureLoaded()

  if (reportedStatus && typeof reportedStatus === 'object') {
    applyGrimoireStatus(reportedStatus)
  } else if (!runtime.grimoireStatus.grimoireReady) {
    runtime.grimoireStatus = {
      ...runtime.grimoireStatus,
      grimoireReady: true,
      isSpectator: false,
    }
  }

  if (runtime.grimoireStatus.grimoireReady && runtime.grimoireStatus.isSpectator) {
    return
  }

  if (state.mode === 'direct') {
    if (!state.directConnected) return
    if (state.paused) {
      pausedDirectQueue.push(event)
      if (pausedDirectQueue.length > MAX_PENDING_QUEUE) {
        pausedDirectQueue = pausedDirectQueue.slice(-MAX_PENDING_QUEUE)
      }
      return
    }
    const delivered = await broadcastToFolioTabs({
      type: 'direct_event',
      event,
    })
    if (delivered > 0) {
      state.syncedCount += 1
      state.lastError = ''
      saveState()
      if (event.kind === 'phase_toggle' || event.kind === 'seat_state_diff') {
        scheduleDirectDebouncerFlush(event.kind)
      }
    }
    return
  }

  if (state.mode === 'relay') {
    if (!state.relayConnected) return
    state.pendingRelayQueue.push(event)
    if (state.pendingRelayQueue.length > MAX_PENDING_QUEUE) {
      state.pendingRelayQueue = state.pendingRelayQueue.slice(-MAX_PENDING_QUEUE)
    }
    saveState()
    if (!state.paused) {
      scheduleRelayFlush(event.kind === 'snapshot' ? 10 : 120)
    }
  }
}

async function connectDirectMode(): Promise<{ ok: boolean; error?: string }> {
  await ensureLoaded()
  let folioTabs = await resolveFolioTabs()
  if (folioTabs.length === 0) {
    await openBackgroundFolioTab()
    folioTabs = await resolveFolioTabs()
  }
  if (folioTabs.length === 0) {
    state.lastError = '未检测到打开的说书人手札页面，请先打开手札'
    saveState()
    return { ok: false, error: state.lastError }
  }
  const grimoireTab = await resolveGrimoireTab()
  if (!grimoireTab) {
    state.lastError = '未检测到打开的 botcgrimoire.top 魔典页面'
    saveState()
    return { ok: false, error: state.lastError }
  }

  await requestGrimoireStatus()

  if (runtime.grimoireStatus.grimoireReady && runtime.grimoireStatus.isSpectator) {
    state.lastError = '当前魔典为旁观者模式，无法开启说书人联动'
    saveState()
    return { ok: false, error: state.lastError }
  }

  state.mode = 'direct'
  state.directConnected = true
  state.paused = false
  state.lastError = ''
  saveState()

  await broadcastToFolioTabs({
    type: 'grimoire_status',
    grimoireReady: runtime.grimoireStatus.grimoireReady,
    isSpectator: runtime.grimoireStatus.grimoireReady && runtime.grimoireStatus.isSpectator,
    playerCount: runtime.grimoireStatus.playerCount,
  })
  await broadcastToFolioTabs({
    type: 'direct_connected',
    sourceOrigin: GRIMOIRE_ORIGIN,
  })
  await broadcastHudState()

  const snapRes = await requestGrimoireSnapshot()
  if (!snapRes.ok && snapRes.error) {
    state.lastError = snapRes.error
    saveState()
    await broadcastHudState()
    return { ok: false, error: snapRes.error }
  }
  await broadcastHudState()
  return { ok: true }
}

async function disconnectDirectMode(): Promise<void> {
  await ensureLoaded()
  clearDirectDebouncerFlushTimers()
  const wasConnected = state.directConnected
  state.directConnected = false
  pausedDirectQueue = []
  latestHudState = null
  saveHudStateSession(null)
  saveGrimoireStatusSession(null)
  saveState()
  if (wasConnected) {
    await broadcastToFolioTabs({ type: 'direct_disconnected' })
  }
  await broadcastHudState()
}

async function pairRelayMode(
  serverBaseUrl: string,
  pairCode: string,
): Promise<{ ok: boolean; error?: string }> {
  await ensureLoaded()
  const normalizedUrl = normalizeServerBaseUrl(serverBaseUrl)
  const cleanCode = pairCode.trim()
  if (!/^\d{6}$/.test(cleanCode)) {
    state.lastError = '请输入 6 位数字配对码'
    saveState()
    return { ok: false, error: state.lastError }
  }

  state.serverBaseUrl = normalizedUrl
  saveState()

  try {
    const res = await fetch(`${normalizedUrl}/api/live-bridge/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pairCode: cleanCode,
        sourceOrigin: GRIMOIRE_ORIGIN,
        grimoireVersion: '3.3.1',
      }),
    })

    const data = (await res.json().catch(() => ({}))) as {
      roomId?: string
      publisherToken?: string
      hostDisplayName?: string
      error?: string
    }

    if (!res.ok || !data.roomId || !data.publisherToken) {
      state.lastError = data.error || `配对失败（HTTP ${res.status}）`
      saveState()
      return { ok: false, error: state.lastError }
    }

    await disconnectDirectMode()
    state.mode = 'relay'
    state.relayConnected = true
    state.roomId = data.roomId
    state.publisherToken = data.publisherToken
    state.hostDisplayName = data.hostDisplayName || '说书人'
    state.paused = false
    state.lastError = ''
    state.pendingRelayQueue = []
    relayRetryAttempts = 0
    saveState()

    await requestGrimoireSnapshot()
    return { ok: true }
  } catch (err) {
    state.lastError =
      err instanceof Error ? `无法连接服务器：${err.message}` : '无法连接服务器'
    saveState()
    return { ok: false, error: state.lastError }
  }
}

async function disconnectRelayMode(): Promise<void> {
  await ensureLoaded()
  clearRelayFlushTimer()
  state.relayConnected = false
  state.roomId = ''
  state.publisherToken = ''
  state.hostDisplayName = ''
  state.pendingRelayQueue = []
  state.lastError = ''
  relayRetryAttempts = 0
  saveState()
}

chrome.runtime.onInstalled.addListener(() => {
  void injectAllOpenMatchingTabs()
})

chrome.tabs.onActivated.addListener(() => {
  void (async () => {
    await ensureLoaded()
    await refreshActiveTabKind()
    await broadcastHudState()
  })()
})

chrome.tabs.onUpdated.addListener((_tabId, changeInfo) => {
  if (!changeInfo.url && changeInfo.status !== 'complete') return
  void (async () => {
    await ensureLoaded()
    await refreshActiveTabKind()
    await broadcastHudState()
  })()
})

  if (chrome.tabs?.onZoomChange) {
  chrome.tabs.onZoomChange.addListener((info) => {
    void (async () => {
      await ensureLoaded()
      if (runtime.grimoireTabId === null || info.tabId !== runtime.grimoireTabId) return
      const nextZoom = clampTabZoom(info.newZoomFactor)
      if (Math.abs(nextZoom - runtime.grimoireTabZoom) < 0.005) return
      runtime.grimoireTabZoom = nextZoom
      await broadcastHudState()
    })()
  })
}

if (chrome.windows?.onFocusChanged) {
  chrome.windows.onFocusChanged.addListener(() => {
    void (async () => {
      await ensureLoaded()
      await refreshActiveTabKind()
      await broadcastHudState()
    })()
  })
}

chrome.tabs.onRemoved.addListener((tabId) => {
  void (async () => {
    await ensureLoaded()
    if (runtime.grimoireTabId === tabId) {
      runtime.grimoireTabId = null
      await resolveGrimoireTab()
      await broadcastToFolioTabs({
        type: 'grimoire_status',
        grimoireReady: runtime.grimoireStatus.grimoireReady,
        isSpectator: runtime.grimoireStatus.grimoireReady && runtime.grimoireStatus.isSpectator,
        playerCount: runtime.grimoireStatus.playerCount,
      })
      await broadcastHudState()
    } else {
      const remainingFolio = await resolveFolioTabs()
      if (remainingFolio.length === 0 && state.directConnected) {
        state.directConnected = false
        pausedDirectQueue = []
        latestHudState = null
        saveHudStateSession(null)
        saveState()
        await broadcastHudState()
      }
    }
  })()
})

chrome.runtime.onMessage.addListener((rawMsg: unknown, sender, sendResponse) => {
  const msg = rawMsg as Record<string, unknown> | null
  if (!msg || typeof msg.scope !== 'string') return false

  if (msg.scope === 'grimoire') {
    if (msg.type === 'request_hud_state') {
      void (async () => {
        await ensureLoaded()
        sendResponse({ ok: true, state: latestHudState, meta: buildHudMeta() })
      })()
      return true
    }

    void (async () => {
      await ensureLoaded()
      if (typeof sender.tab?.id === 'number') {
        runtime.grimoireTabId = sender.tab.id
        runtime.grimoireDetected = true
      }

      if (msg.type === 'grimoire_status' && msg.status && typeof msg.status === 'object') {
        applyGrimoireStatus(msg.status as Partial<TownsquareStatusSnapshot>)
        await broadcastToFolioTabs({
          type: 'grimoire_status',
          grimoireReady: runtime.grimoireStatus.grimoireReady,
          isSpectator:
            runtime.grimoireStatus.grimoireReady && runtime.grimoireStatus.isSpectator,
          playerCount: runtime.grimoireStatus.playerCount,
        })
        await broadcastHudState()
        return
      }

      if (msg.type === 'bridge_event' && msg.event && typeof msg.event === 'object') {
        const reportedStatus =
          msg.status && typeof msg.status === 'object'
            ? (msg.status as Partial<TownsquareStatusSnapshot>)
            : undefined
        await handleIncomingGrimoireEvent(
          msg.event as GrimoireBridgeEvent,
          reportedStatus,
        )
        return
      }

      if (msg.type === 'snapshot_rejected') {
        if (msg.reason === 'spectator') {
          state.lastError = '当前魔典处于旁观者模式，已静默禁止采集'
        } else if (msg.reason === 'serialize_error') {
          const detail =
            typeof msg.detail === 'string' && msg.detail.trim()
              ? msg.detail.trim()
              : '未知错误'
          state.lastError = `快照导出失败：${detail}`
        } else {
          state.lastError = '魔典尚未就绪，请等待页面加载完成'
        }
        saveState()
        await broadcastHudState()
        if (state.mode === 'direct') {
          await broadcastToFolioTabs({
            type: 'direct_error',
            error: state.lastError,
          })
        }
      }
    })()
    return false
  }

  if (msg.scope === 'folio') {
    if (msg.type === 'folio_hud_state') {
      void (async () => {
        await ensureLoaded()
        latestHudState =
          msg.state && typeof msg.state === 'object'
            ? (msg.state as GuidedHudSyncState)
            : null
        saveHudStateSession(latestHudState)
        await broadcastHudState()
      })()
      return false
    }

    void (async () => {
      await ensureLoaded()
      await resolveFolioTabs()
      if (msg.type === 'folio_ping') {
        await requestGrimoireStatus()
        sendResponse({
          version: EXTENSION_VERSION,
          grimoireReady: runtime.grimoireStatus.grimoireReady,
          isSpectator:
            runtime.grimoireStatus.grimoireReady && runtime.grimoireStatus.isSpectator,
          playerCount: runtime.grimoireStatus.playerCount,
          directConnected: state.mode === 'direct' && state.directConnected,
        })
        return
      }

      if (msg.type === 'folio_direct_connect') {
        const result = await connectDirectMode()
        sendResponse(result)
        return
      }

      if (msg.type === 'folio_request_snapshot') {
        const result = await requestGrimoireSnapshot()
        sendResponse(result)
        return
      }

      if (msg.type === 'folio_direct_disconnect') {
        await disconnectDirectMode()
        sendResponse({ ok: true })
        return
      }

      if (msg.type === 'folio_send_chat') {
        const result = await relaySendChatToGrimoire({
          requestId: typeof msg.requestId === 'string' ? msg.requestId : '',
          seatIndex: typeof msg.seatIndex === 'number' ? msg.seatIndex : undefined,
          playerId: typeof msg.playerId === 'string' ? msg.playerId : undefined,
          playerName: typeof msg.playerName === 'string' ? msg.playerName : undefined,
          text: typeof msg.text === 'string' ? msg.text : '',
        })
        sendResponse(result)
        return
      }

      sendResponse({ ok: false })
    })()
    return true
  }

  if (msg.scope === 'hud') {
    void (async () => {
      await ensureLoaded()
      if (msg.type === 'hud_command' && msg.command && typeof msg.command === 'object') {
        const delivered = await broadcastToFolioTabs({
          type: 'hud_command',
          command: msg.command as GuidedHudCommand,
        })
        sendResponse({ ok: delivered > 0 })
        return
      }

      if (msg.type === 'focus_folio_tab') {
        const rawTab = msg.targetTab
        const targetTab: FolioEditorTargetTab | undefined =
          rawTab === 'log' || rawTab === 'export' || rawTab === 'replay'
            ? rawTab
            : undefined
        const focused = await focusOrOpenFolioTab(targetTab)
        await refreshActiveTabKind()
        await broadcastHudState()
        sendResponse({ ok: focused })
        return
      }

      if (msg.type === 'focus_grimoire_tab') {
        const focused = await focusGrimoireTab()
        await refreshActiveTabKind()
        await broadcastHudState()
        sendResponse({ ok: focused })
        return
      }

      if (msg.type === 'set_left_dock_collapsed') {
        state.leftDockCollapsed = Boolean(msg.collapsed)
        saveState()
        const senderUrl = typeof sender.tab?.url === 'string' ? sender.tab.url : ''
        if (
          classifyTabUrl(senderUrl) === 'grimoire' &&
          !runtime.grimoireStatus.grimoireReady
        ) {
          runtime.grimoireDetected = true
          applyGrimoireStatus({
            ...runtime.grimoireStatus,
            grimoireReady: true,
            isSpectator: false,
          })
        }
        if (!runtime.grimoireStatus.grimoireReady && state.directConnected) {
          await requestGrimoireStatus()
        }
        await refreshActiveTabKind()
        await broadcastHudState()
        sendResponse({ ok: true, leftDockCollapsed: state.leftDockCollapsed })
        return
      }

      sendResponse({ ok: false })
    })()
    return true
  }

  if (msg.scope === 'sidepanel') {
    void (async () => {
      await ensureLoaded()
      if (msg.type === 'report_width') {
        const nextWidth = clampSidePanelWidth(msg.width)
        if (nextWidth !== null) {
          const prev = runtime.rightSidePanelWidth
          runtime.rightSidePanelWidth = nextWidth
          saveRightPanelWidthSession(nextWidth)
          if (prev === null || Math.abs(nextWidth - prev) >= 2) {
            await broadcastHudState()
          }
        }
        sendResponse({ ok: true, rightSidePanelWidth: runtime.rightSidePanelWidth })
        return
      }
      if (msg.type === 'get_hud_state') {
        await Promise.all([
          resolveGrimoireTab(),
          resolveFolioTabs(),
          refreshActiveTabKind(),
        ])
        await requestGrimoireStatus()
        sendResponse({
          ok: true,
          state: latestHudState,
          meta: buildHudMeta(),
        })
        return
      }
      sendResponse({ ok: false })
    })()
    return true
  }

  if (msg.scope === 'popup') {
    void (async () => {
      await ensureLoaded()

      if (msg.type === 'get_state') {
        await Promise.all([resolveGrimoireTab(), resolveFolioTabs()])
        await requestGrimoireStatus()
        sendResponse({ ok: true, state: buildPopupSnapshot() })
        return
      }

      if (msg.type === 'set_mode') {
        const nextMode: BridgeMode = msg.mode === 'relay' ? 'relay' : 'direct'
        state.mode = nextMode
        state.lastError = ''
        saveState()
        sendResponse({ ok: true, state: buildPopupSnapshot() })
        return
      }

      if (msg.type === 'set_server') {
        if (typeof msg.serverBaseUrl === 'string') {
          state.serverBaseUrl = normalizeServerBaseUrl(msg.serverBaseUrl)
          saveState()
        }
        sendResponse({ ok: true, state: buildPopupSnapshot() })
        return
      }

      if (msg.type === 'connect_direct') {
        const result = await connectDirectMode()
        sendResponse({ ...result, state: buildPopupSnapshot() })
        return
      }

      if (msg.type === 'pair_relay') {
        const result = await pairRelayMode(
          typeof msg.serverBaseUrl === 'string' ? msg.serverBaseUrl : state.serverBaseUrl,
          typeof msg.pairCode === 'string' ? msg.pairCode : '',
        )
        sendResponse({ ...result, state: buildPopupSnapshot() })
        return
      }

      if (msg.type === 'disconnect') {
        if (state.mode === 'direct') {
          await disconnectDirectMode()
        } else {
          await disconnectRelayMode()
        }
        sendResponse({ ok: true, state: buildPopupSnapshot() })
        return
      }

      if (msg.type === 'request_snapshot') {
        const result = await requestGrimoireSnapshot()
        if (!result.ok && result.error) {
          state.lastError = result.error
          saveState()
        } else {
          state.lastError = ''
          saveState()
        }
        await broadcastHudState()
        sendResponse({ ...result, state: buildPopupSnapshot() })
        return
      }

      if (msg.type === 'toggle_pause') {
        state.paused = !state.paused
        saveState()
        if (!state.paused) {
          if (state.mode === 'direct' && state.directConnected && pausedDirectQueue.length > 0) {
            const toFlush = pausedDirectQueue
            pausedDirectQueue = []
            for (const ev of toFlush) {
              const delivered = await broadcastToFolioTabs({
                type: 'direct_event',
                event: ev,
              })
              if (delivered > 0) {
                state.syncedCount += 1
              }
            }
            saveState()
          } else if (state.mode === 'relay' && state.relayConnected) {
            scheduleRelayFlush(50)
          }
        }
        sendResponse({ ok: true, state: buildPopupSnapshot() })
        return
      }

      sendResponse({ ok: false, state: buildPopupSnapshot() })
    })()
    return true
  }

  return false
})
