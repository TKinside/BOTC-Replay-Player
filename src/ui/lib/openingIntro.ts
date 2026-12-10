import type { MotionLevel } from './motionPrefs'

/**
 * Pure decision helpers for the clocktower opening animation and the ink-wash
 * page transition. No React or DOM access beyond injected storage / event target.
 */

export const OPENING_SESSION_KEY = 'botc:opening-played'
export const OPENING_PLAY_EVENT = 'botc:play-opening'

/** Viewports narrower than this use the shortened opening and plain-fade page transitions. */
export const INTRO_DESKTOP_MIN_WIDTH = 1024
/** Full opening timeline length on desktop, in seconds. */
export const OPENING_DURATION_SEC = 3
/** Timeline multiplier applied below `INTRO_DESKTOP_MIN_WIDTH` (3s -> 2.25s). */
export const OPENING_MOBILE_TIME_SCALE = 0.75

export interface SessionStorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

export interface OpeningAutoPlayInput {
  enabled: boolean
  motionLevel: MotionLevel
  pathname: string
  alreadyPlayed: boolean
}

/** True when the route belongs to the self-hosted admin console. */
export function isAdminPath(pathname: string): boolean {
  return pathname === '/admin' || pathname.startsWith('/admin/')
}

/** Decides whether the opening should auto-play on the first screen of this session. */
export function shouldAutoPlayOpening(input: OpeningAutoPlayInput): boolean {
  if (!input.enabled) return false
  if (input.motionLevel === 'off') return false
  if (input.alreadyPlayed) return false
  return !isAdminPath(input.pathname)
}

/** Returns the opening timeline multiplier for the given viewport width. */
export function resolveOpeningTimeScale(viewportWidth: number): number {
  return viewportWidth < INTRO_DESKTOP_MIN_WIDTH ? OPENING_MOBILE_TIME_SCALE : 1
}

/** Reads the per-session played flag; storage failures are treated as "not played". */
export function hasPlayedOpeningThisSession(
  storage: SessionStorageLike | null,
): boolean {
  if (!storage) return false
  try {
    return storage.getItem(OPENING_SESSION_KEY) === '1'
  } catch {
    return false
  }
}

/** Persists the per-session played flag; storage failures are ignored. */
export function markOpeningPlayed(storage: SessionStorageLike | null): void {
  if (!storage) return
  try {
    storage.setItem(OPENING_SESSION_KEY, '1')
  } catch {
    // Private mode or quota errors: the opening may replay on refresh, which is harmless.
  }
}

/** Returns `window.sessionStorage` when accessible, otherwise null. */
export function getSessionStorage(): SessionStorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage
    }
  } catch {
    // Storage access can throw in sandboxed iframes.
  }
  return null
}

/** Asks the app shell to replay the opening immediately (settings preview). */
export function requestOpeningPlayback(target?: EventTarget): void {
  const dispatcher =
    target ?? (typeof window !== 'undefined' ? window : undefined)
  dispatcher?.dispatchEvent(new Event(OPENING_PLAY_EVENT))
}

export interface InkTransitionInput {
  motionLevel: MotionLevel
  viewportWidth: number
  supportsViewTransition: boolean
  fromPathname: string
  toPathname: string
}

/** Decides whether a header navigation should use the ink-wash View Transition. */
export function shouldUseInkTransition(input: InkTransitionInput): boolean {
  if (input.motionLevel === 'off') return false
  if (!input.supportsViewTransition) return false
  if (input.viewportWidth < INTRO_DESKTOP_MIN_WIDTH) return false
  return input.fromPathname !== input.toPathname
}
