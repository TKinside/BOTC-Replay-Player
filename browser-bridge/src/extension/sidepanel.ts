import type {
  FolioEditorTargetTab,
  GuidedHudCommand,
  GuidedHudSyncState,
  HudConnectionMeta,
} from './hudProtocol'
import { createGuidedHudRenderer, HUD_STYLES } from './hudRenderer'

const mountEl = document.getElementById('sidepanel-root') as HTMLDivElement

const styleEl = document.createElement('style')
styleEl.textContent = HUD_STYLES
document.head.appendChild(styleEl)

let lastReportedWidth = 0
let resizeReportTimer: number | null = null

function reportSidePanelWidth(): void {
  const width = Math.round(window.innerWidth)
  if (!Number.isFinite(width) || width < 260 || width > 640) return
  if (Math.abs(width - lastReportedWidth) < 2) return
  lastReportedWidth = width
  sendSidePanelMessage({
    scope: 'sidepanel',
    type: 'report_width',
    width,
  })
}

function scheduleReportSidePanelWidth(): void {
  if (resizeReportTimer !== null) {
    window.clearTimeout(resizeReportTimer)
  }
  resizeReportTimer = window.setTimeout(() => {
    resizeReportTimer = null
    reportSidePanelWidth()
  }, 120)
}

function sendSidePanelMessage(
  payload: Record<string, unknown>,
  onResponse?: (res: Record<string, unknown> | undefined) => void,
): void {
  try {
    chrome.runtime.sendMessage(payload, (res: unknown) => {
      if (chrome.runtime.lastError) return
      if (onResponse) {
        onResponse(res as Record<string, unknown> | undefined)
      }
    })
  } catch {
    // Ignore runtime errors during reload
  }
}

const renderer = createGuidedHudRenderer({
  root: mountEl,
  layoutMode: 'right_logs',
  onCommand(command: GuidedHudCommand) {
    sendSidePanelMessage({
      scope: 'hud',
      type: 'hud_command',
      command,
    })
  },
  onQuickConnect() {
    sendSidePanelMessage({ scope: 'popup', type: 'connect_direct' }, (res) => {
      if (res && res.ok === false && typeof res.error === 'string') {
        hydrateFromBackground(res.error)
      } else {
        hydrateFromBackground()
      }
    })
  },
  onQuickSnapshot() {
    sendSidePanelMessage({ scope: 'popup', type: 'request_snapshot' }, (res) => {
      if (res && res.ok === false && typeof res.error === 'string') {
        hydrateFromBackground(res.error)
      } else {
        hydrateFromBackground()
      }
    })
  },
  onOpenFolioTab(targetTab?: FolioEditorTargetTab) {
    sendSidePanelMessage({
      scope: 'hud',
      type: 'focus_folio_tab',
      ...(targetTab ? { targetTab } : {}),
    })
  },
  onOpenGrimoireTab() {
    sendSidePanelMessage({
      scope: 'hud',
      type: 'focus_grimoire_tab',
    })
  },
  onToggleLeftDock(collapsed: boolean) {
    sendSidePanelMessage({
      scope: 'hud',
      type: 'set_left_dock_collapsed',
      collapsed,
    })
  },
})

function applyPayload(
  hudState: GuidedHudSyncState | null,
  meta?: HudConnectionMeta,
): void {
  renderer.render(hudState, meta)
}

function hydrateFromBackground(overrideError?: string): void {
  sendSidePanelMessage({ scope: 'sidepanel', type: 'get_hud_state' }, (res) => {
    if (!res) return
    const hudState =
      res.state && typeof res.state === 'object'
        ? (res.state as GuidedHudSyncState)
        : null
    const rawMeta =
      res.meta && typeof res.meta === 'object'
        ? (res.meta as HudConnectionMeta)
        : undefined
    const meta = overrideError
      ? {
          grimoireReady: rawMeta?.grimoireReady ?? false,
          isSpectator: rawMeta?.isSpectator ?? false,
          directConnected: rawMeta?.directConnected ?? false,
          ...(rawMeta?.grimoireDetected !== undefined
            ? { grimoireDetected: rawMeta.grimoireDetected }
            : {}),
          ...(rawMeta?.folioTabCount !== undefined
            ? { folioTabCount: rawMeta.folioTabCount }
            : {}),
          ...(rawMeta?.activeTabKind !== undefined
            ? { activeTabKind: rawMeta.activeTabKind }
            : {}),
          ...(rawMeta?.leftDockCollapsed !== undefined
            ? { leftDockCollapsed: rawMeta.leftDockCollapsed }
            : {}),
          ...(rawMeta?.rightSidePanelWidth !== undefined
            ? { rightSidePanelWidth: rawMeta.rightSidePanelWidth }
            : {}),
          ...(rawMeta?.grimoireTabZoom !== undefined
            ? { grimoireTabZoom: rawMeta.grimoireTabZoom }
            : {}),
          lastError: overrideError,
        }
      : rawMeta
    applyPayload(hudState, meta)
  })
}

chrome.runtime.onMessage.addListener((rawMsg: unknown, _sender, sendResponse) => {
  const msg = rawMsg as Record<string, unknown> | null
  if (!msg || msg.scope !== 'to_sidepanel') return false

  if (msg.type === 'hud_state') {
    const hudState =
      msg.state && typeof msg.state === 'object'
        ? (msg.state as GuidedHudSyncState)
        : null
    const meta =
      msg.meta && typeof msg.meta === 'object'
        ? (msg.meta as HudConnectionMeta)
        : undefined
    applyPayload(hudState, meta)
    sendResponse({ ok: true })
    return false
  }

  return false
})

if (chrome.storage?.onChanged) {
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return
    const extChange = changes.botcLiveBridgeExtStateV1
    if (!extChange) return
    const prevVal = extChange.oldValue as
      | { leftDockCollapsed?: boolean; directConnected?: boolean }
      | undefined
    const nextVal = extChange.newValue as
      | { leftDockCollapsed?: boolean; directConnected?: boolean }
      | undefined
    if (
      prevVal?.leftDockCollapsed !== nextVal?.leftDockCollapsed ||
      prevVal?.directConnected !== nextVal?.directConnected
    ) {
      hydrateFromBackground()
    }
  })
}

window.addEventListener('resize', scheduleReportSidePanelWidth)

hydrateFromBackground()
reportSidePanelWidth()
