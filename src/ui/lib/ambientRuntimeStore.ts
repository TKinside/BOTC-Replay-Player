import { AMBIENT_DESKTOP_MIN_WIDTH } from './ambientMotion'

export interface AmbientRuntimeSnapshot {
  pageHidden: boolean
  modalOpen: boolean
  viewportWidth: number
}

const SERVER_SNAPSHOT: AmbientRuntimeSnapshot = Object.freeze({
  pageHidden: false,
  modalOpen: false,
  viewportWidth: AMBIENT_DESKTOP_MIN_WIDTH,
})

function readPageHidden(): boolean {
  if (typeof document === 'undefined') return false
  return Boolean(document.hidden)
}

function readViewportWidth(): number {
  if (typeof window === 'undefined') return AMBIENT_DESKTOP_MIN_WIDTH
  return window.innerWidth
}

let modalCount = 0
let listenersAttached = false
const subscribers = new Set<() => void>()

let snapshot: AmbientRuntimeSnapshot = {
  pageHidden: readPageHidden(),
  modalOpen: false,
  viewportWidth: readViewportWidth(),
}

function emit(): void {
  for (const listener of subscribers) {
    listener()
  }
}

function updateSnapshot(partial: Partial<AmbientRuntimeSnapshot>): void {
  const nextPageHidden = partial.pageHidden ?? snapshot.pageHidden
  const nextModalOpen = partial.modalOpen ?? snapshot.modalOpen
  const nextViewportWidth = partial.viewportWidth ?? snapshot.viewportWidth
  if (
    nextPageHidden === snapshot.pageHidden &&
    nextModalOpen === snapshot.modalOpen &&
    nextViewportWidth === snapshot.viewportWidth
  ) {
    return
  }
  snapshot = {
    pageHidden: nextPageHidden,
    modalOpen: nextModalOpen,
    viewportWidth: nextViewportWidth,
  }
  emit()
}

function onVisibilityChange(): void {
  updateSnapshot({ pageHidden: readPageHidden() })
}

function onWindowResize(): void {
  updateSnapshot({ viewportWidth: readViewportWidth() })
}

function attachGlobalListeners(): void {
  if (listenersAttached) return
  if (typeof document === 'undefined' || typeof window === 'undefined') return
  listenersAttached = true
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('resize', onWindowResize, { passive: true })
  // Refresh snapshot synchronously upon attaching so subscribers see current state.
  updateSnapshot({
    pageHidden: readPageHidden(),
    modalOpen: modalCount > 0,
    viewportWidth: readViewportWidth(),
  })
}

function detachGlobalListeners(): void {
  if (!listenersAttached) return
  listenersAttached = false
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', onVisibilityChange)
  }
  if (typeof window !== 'undefined') {
    window.removeEventListener('resize', onWindowResize)
  }
}

/**
 * Registers an open modal dialog with the shared ambient runtime store so
 * desktop ambient layers pause without observing `document.body` mutations.
 * Returns an idempotent cleanup function to call when the modal closes.
 */
export function registerOpenModal(): () => void {
  let released = false
  modalCount += 1
  updateSnapshot({ modalOpen: modalCount > 0 })
  return () => {
    if (released) return
    released = true
    modalCount = Math.max(0, modalCount - 1)
    updateSnapshot({ modalOpen: modalCount > 0 })
  }
}

/**
 * Subscribes a listener to shared visibility, modal count, and viewport width updates.
 * Global DOM listeners are ref-counted and attached only while subscribed.
 */
export function subscribeAmbientRuntime(listener: () => void): () => void {
  subscribers.add(listener)
  if (subscribers.size === 1) {
    attachGlobalListeners()
  }
  return () => {
    subscribers.delete(listener)
    if (subscribers.size === 0) {
      detachGlobalListeners()
    }
  }
}

/** Returns the current referentially stable ambient runtime snapshot. */
export function getAmbientRuntimeSnapshot(): AmbientRuntimeSnapshot {
  return snapshot
}

/** Returns the deterministic SSR fallback snapshot. */
export function getAmbientRuntimeServerSnapshot(): AmbientRuntimeSnapshot {
  return SERVER_SNAPSHOT
}
