import type {
  GuidedHudCommand,
  GuidedHudSyncState,
  HudConnectionMeta,
} from './hudProtocol'
import { createGuidedHudRenderer, HUD_STYLES, type GuidedHudRenderer } from './hudRenderer'

const HOST_ID = 'botc-folio-left-dock-host'
const PAGE_STYLE_ID = 'botc-folio-left-dock-page-style'
const ACTIVE_HTML_CLASS = 'botc-left-dock-active'
const CSS_WIDTH_VAR = '--botc-left-dock-width'
const WIDTH_STORAGE_KEY = 'botc-live-bridge-left-dock-width-v2'
const DEFAULT_DOCK_WIDTH = 400
const MIN_DOCK_WIDTH = 320
const MAX_DOCK_WIDTH = 540
const COLLAPSED_DOCK_WIDTH = 30

const PAGE_LAYOUT_CSS = `
html.botc-left-dock-active body {
  margin: 0 !important;
  overflow: hidden !important;
}
html.botc-left-dock-active #app {
  margin-left: var(--botc-left-dock-width, 400px) !important;
  width: calc(100vw - var(--botc-left-dock-width, 400px)) !important;
  max-width: calc(100vw - var(--botc-left-dock-width, 400px)) !important;
  height: 100vh !important;
  position: relative !important;
  transform: translateZ(0) !important;
  overflow: hidden !important;
  box-sizing: border-box !important;
}
`

const DOCK_SHADOW_STYLES = `
${HUD_STYLES}
:host {
  display: block;
  width: 100%;
  height: 100%;
  font-size: 14px;
  zoom: 1;
}
.ldock-wrap {
  position: relative;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: #F6F1E5;
  border-right: 1px solid #9C7A3C;
  box-shadow: 2px 0 10px rgba(32, 24, 16, 0.16);
  overflow: hidden;
}
.ldock-content {
  flex: 1 1 0;
  min-height: 0;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.ldock-content > .hud-root {
  flex: 1 1 0;
  min-height: 0;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
}
.ldock-resizer {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  width: 5px;
  cursor: col-resize;
  user-select: none;
  touch-action: none;
  z-index: 10;
  background: transparent;
}
.ldock-resizer:hover, .ldock-resizer.dragging {
  background: rgba(156, 122, 60, 0.32);
}
.ldock-collapsed-bar {
  appearance: none;
  width: 100%;
  height: 100%;
  border: none;
  border-right: 1px solid #9C7A3C;
  background: #F6F1E5;
  color: #2B241D;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 8px 2px;
  font-family: "PingFang SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif;
}
.ldock-collapsed-bar:hover {
  background: #EFE7D4;
}
.ldock-collapsed-arrow {
  font-size: 11px;
  color: #8E3B36;
  font-weight: 700;
}
.ldock-collapsed-label {
  writing-mode: vertical-rl;
  text-orientation: upright;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.14em;
  color: #2B241D;
}
.ldock-collapsed-count {
  font-size: 10px;
  font-weight: 700;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  padding: 1px 4px;
  border-radius: 2px;
  border: 1px solid rgba(142, 59, 54, 0.5);
  background: #F7EAE8;
  color: #8E3B36;
}
.ldock-hidden {
  display: none !important;
}
`

export interface GrimoireLeftDockOptions {
  onCommand: (command: GuidedHudCommand) => void
  onToggleLeftDock: (collapsed: boolean) => void
}

export interface GrimoireLeftDock {
  updateState(state: GuidedHudSyncState | null, meta: HudConnectionMeta): void
  destroy(): void
}

function clampWidth(raw: number): number {
  return Math.min(MAX_DOCK_WIDTH, Math.max(MIN_DOCK_WIDTH, Math.round(raw)))
}

function loadDockWidth(): number | null {
  try {
    const raw = window.localStorage.getItem(WIDTH_STORAGE_KEY)
    if (raw) {
      const n = Number(raw)
      if (Number.isFinite(n)) {
        return clampWidth(n)
      }
    }
  } catch {
    // Ignore storage errors
  }
  return null
}

function saveDockWidth(width: number): void {
  try {
    window.localStorage.setItem(WIDTH_STORAGE_KEY, String(clampWidth(width)))
  } catch {
    // Ignore storage errors
  }
}

function clearSavedDockWidth(): void {
  try {
    window.localStorage.removeItem(WIDTH_STORAGE_KEY)
  } catch {
    // Ignore storage errors
  }
}

function resolveActiveZoom(meta: HudConnectionMeta): number {
  const z = meta.grimoireTabZoom
  if (typeof z !== 'number' || !Number.isFinite(z)) return 1
  if (Math.abs(z - 1) <= 0.02) return 1
  return Math.min(1.5, Math.max(0.5, z))
}

export function createGrimoireLeftDock(
  options: GrimoireLeftDockOptions,
): GrimoireLeftDock {
  let hostEl: HTMLDivElement | null = null
  let pageStyleEl: HTMLStyleElement | null = null
  let expandedWrapEl: HTMLDivElement | null = null
  let collapsedBtnEl: HTMLButtonElement | null = null
  let collapsedCountEl: HTMLSpanElement | null = null
  let renderer: GuidedHudRenderer | null = null
  let manualWidth: number | null = loadDockWidth()
  let syncedRightWidth: number | null = null
  let activeZoom = 1
  let isCollapsed = false
  let lastState: GuidedHudSyncState | null = null
  let lastMeta: HudConnectionMeta = {
    grimoireReady: false,
    isSpectator: false,
    directConnected: false,
    leftDockCollapsed: false,
  }

  function getTargetDipWidth(): number {
    return manualWidth ?? syncedRightWidth ?? DEFAULT_DOCK_WIDTH
  }

  function applyWidthAndZoom(): void {
    const dipWidth = isCollapsed ? COLLAPSED_DOCK_WIDTH : getTargetDipWidth()
    const cssWidth = Math.round(dipWidth / activeZoom)
    document.documentElement.style.setProperty(CSS_WIDTH_VAR, `${cssWidth}px`)
    if (hostEl) {
      hostEl.style.width = `${cssWidth}px`
    }
    const invZoom = activeZoom === 1 ? '' : String(1 / activeZoom)
    if (expandedWrapEl) {
      if (invZoom) {
        expandedWrapEl.style.zoom = invZoom
        expandedWrapEl.style.width = `${dipWidth}px`
        expandedWrapEl.style.height = `${Math.round(window.innerHeight * activeZoom)}px`
      } else {
        expandedWrapEl.style.zoom = ''
        expandedWrapEl.style.width = '100%'
        expandedWrapEl.style.height = '100%'
      }
    }
    if (collapsedBtnEl) {
      if (invZoom) {
        collapsedBtnEl.style.zoom = invZoom
        collapsedBtnEl.style.width = `${COLLAPSED_DOCK_WIDTH}px`
        collapsedBtnEl.style.height = `${Math.round(window.innerHeight * activeZoom)}px`
      } else {
        collapsedBtnEl.style.zoom = ''
        collapsedBtnEl.style.width = '100%'
        collapsedBtnEl.style.height = '100%'
      }
    }
  }

  const onWindowResize = () => {
    if (activeZoom !== 1 && hostEl) {
      applyWidthAndZoom()
    }
  }
  window.addEventListener('resize', onWindowResize)

  function ensurePageStyle(): void {
    if (!pageStyleEl || !pageStyleEl.isConnected) {
      const existing = document.getElementById(PAGE_STYLE_ID)
      if (existing) existing.remove()
      pageStyleEl = document.createElement('style')
      pageStyleEl.id = PAGE_STYLE_ID
      pageStyleEl.textContent = PAGE_LAYOUT_CSS
      ;(document.head ?? document.documentElement).appendChild(pageStyleEl)
    }
    document.documentElement.classList.add(ACTIVE_HTML_CLASS)
  }

  function teardownAll(): void {
    if (renderer) {
      renderer.destroy()
      renderer = null
    }
    if (hostEl) {
      hostEl.remove()
      hostEl = null
    }
    if (pageStyleEl) {
      pageStyleEl.remove()
      pageStyleEl = null
    }
    const leftoverStyle = document.getElementById(PAGE_STYLE_ID)
    if (leftoverStyle) leftoverStyle.remove()
    document.documentElement.classList.remove(ACTIVE_HTML_CLASS)
    document.documentElement.style.removeProperty(CSS_WIDTH_VAR)
    expandedWrapEl = null
    collapsedBtnEl = null
    collapsedCountEl = null
  }

  function syncCollapsedView(): void {
    if (!expandedWrapEl || !collapsedBtnEl) return
    expandedWrapEl.classList.toggle('ldock-hidden', isCollapsed)
    collapsedBtnEl.classList.toggle('ldock-hidden', !isCollapsed)
    applyWidthAndZoom()
  }

  function ensureMounted(): void {
    ensurePageStyle()
    if (hostEl && hostEl.isConnected) return
    const existing = document.getElementById(HOST_ID)
    if (existing) existing.remove()

    hostEl = document.createElement('div')
    hostEl.id = HOST_ID
    hostEl.style.position = 'fixed'
    hostEl.style.top = '0'
    hostEl.style.left = '0'
    hostEl.style.bottom = '0'
    hostEl.style.height = '100vh'
    hostEl.style.zIndex = '2147483000'
    hostEl.style.width = `${Math.round((isCollapsed ? COLLAPSED_DOCK_WIDTH : getTargetDipWidth()) / activeZoom)}px`

    const shadow = hostEl.attachShadow({ mode: 'open' })
    const styleEl = document.createElement('style')
    styleEl.textContent = DOCK_SHADOW_STYLES
    shadow.appendChild(styleEl)

    // Expanded left dock container
    expandedWrapEl = document.createElement('div')
    expandedWrapEl.className = 'ldock-wrap'

    const contentMount = document.createElement('div')
    contentMount.className = 'ldock-content'

    const resizerEl = document.createElement('div')
    resizerEl.className = 'ldock-resizer'
    resizerEl.title = '拖动调整宽度（双击恢复与右侧边栏同宽）'
    resizerEl.setAttribute('data-testid', 'left-dock-resizer')

    let dragging = false
    let startX = 0
    let startWidth = getTargetDipWidth()

    resizerEl.addEventListener('dblclick', (e: MouseEvent) => {
      e.preventDefault()
      if (isCollapsed) return
      clearSavedDockWidth()
      manualWidth = null
      applyWidthAndZoom()
    })

    resizerEl.addEventListener('pointerdown', (e: PointerEvent) => {
      if (e.button !== 0 || isCollapsed) return
      dragging = true
      startX = e.clientX
      startWidth = getTargetDipWidth()
      resizerEl.classList.add('dragging')
      try {
        resizerEl.setPointerCapture(e.pointerId)
      } catch {
        // Ignore capture errors
      }
    })

    resizerEl.addEventListener('pointermove', (e: PointerEvent) => {
      if (!dragging) return
      const dxDip = (e.clientX - startX) * activeZoom
      manualWidth = clampWidth(startWidth + dxDip)
      applyWidthAndZoom()
    })

    const endResize = (e: PointerEvent) => {
      if (!dragging) return
      dragging = false
      resizerEl.classList.remove('dragging')
      try {
        if (resizerEl.hasPointerCapture(e.pointerId)) {
          resizerEl.releasePointerCapture(e.pointerId)
        }
      } catch {
        // Ignore release errors
      }
      if (manualWidth !== null) {
        saveDockWidth(manualWidth)
      }
    }

    resizerEl.addEventListener('pointerup', endResize)
    resizerEl.addEventListener('pointercancel', endResize)

    expandedWrapEl.append(contentMount, resizerEl)

    // Collapsed 28px vertical parchment bar
    collapsedBtnEl = document.createElement('button')
    collapsedBtnEl.type = 'button'
    collapsedBtnEl.className = 'ldock-collapsed-bar ldock-hidden'
    collapsedBtnEl.title = '展开左侧发令台'
    collapsedBtnEl.setAttribute('data-testid', 'left-dock-expand-btn')

    const arrowSpan = document.createElement('span')
    arrowSpan.className = 'ldock-collapsed-arrow'
    arrowSpan.textContent = '▶'

    const labelSpan = document.createElement('span')
    labelSpan.className = 'ldock-collapsed-label'
    labelSpan.textContent = '发令台'

    collapsedCountEl = document.createElement('span')
    collapsedCountEl.className = 'ldock-collapsed-count ldock-hidden'

    collapsedBtnEl.append(arrowSpan, labelSpan, collapsedCountEl)
    collapsedBtnEl.addEventListener('click', () => {
      isCollapsed = false
      syncCollapsedView()
      options.onToggleLeftDock(false)
    })

    shadow.append(expandedWrapEl, collapsedBtnEl)
    // Mount directly onto document.documentElement (OUTSIDE #app!)
    document.documentElement.appendChild(hostEl)

    renderer = createGuidedHudRenderer({
      root: contentMount,
      layoutMode: 'left_console',
      onCommand: options.onCommand,
      onToggleLeftDock: (collapsed) => {
        isCollapsed = collapsed
        syncCollapsedView()
        options.onToggleLeftDock(collapsed)
      },
    })

    syncCollapsedView()
  }

  return {
    updateState(state: GuidedHudSyncState | null, meta: HudConnectionMeta): void {
      lastState = state
      lastMeta = meta

      if (
        typeof meta.rightSidePanelWidth === 'number' &&
        Number.isFinite(meta.rightSidePanelWidth)
      ) {
        syncedRightWidth = clampWidth(meta.rightSidePanelWidth)
      }
      activeZoom = resolveActiveZoom(meta)

      const shouldShow =
        Boolean(meta.grimoireReady) &&
        !meta.isSpectator &&
        Boolean(meta.directConnected) &&
        Boolean(state && state.connected)

      if (!shouldShow) {
        teardownAll()
        return
      }

      isCollapsed = Boolean(meta.leftDockCollapsed)
      ensureMounted()
      syncCollapsedView()

      if (collapsedCountEl && state) {
        const unsettled = state.queue.filter((q) => !q.settled).length
        collapsedCountEl.textContent = String(unsettled)
        collapsedCountEl.classList.toggle('ldock-hidden', unsettled <= 0)
      }

      renderer?.render(lastState, lastMeta)
    },

    destroy(): void {
      window.removeEventListener('resize', onWindowResize)
      teardownAll()
    },
  }
}
