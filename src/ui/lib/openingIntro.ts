import type { MotionLevel } from './motionPrefs'

/**
 * Pure decision helpers for the astrolabe/clocktower opening gate.
 * No React or DOM access beyond injected storage / event target.
 */

export const OPENING_SESSION_KEY = 'botc:opening-played'
export const OPENING_PLAY_EVENT = 'botc:play-opening'

/** Viewports narrower than this shorten the opening timeline. */
export const INTRO_DESKTOP_MIN_WIDTH = 1024
/** Pop-up book intro unfold duration on desktop, in seconds. */
export const OPENING_DURATION_SEC = 1.5
/** Editorial title settle beat timing, in seconds. */
export const OPENING_CUT_SEC = 1.05
/** Timeline multiplier applied below `INTRO_DESKTOP_MIN_WIDTH`. */
export const OPENING_MOBILE_TIME_SCALE = 0.85
/** Click-or-key exit fade duration constant (legacy export), in milliseconds. */
export const OPENING_EXIT_DURATION_MS = 350
/** Tightened non-blocking exit fade duration used by OpeningClocktower, in milliseconds. */
export const OPENING_FAST_EXIT_DURATION_MS = 220

export type OpeningPhase = 'playing' | 'ready' | 'exiting'
export type OpeningBeat = 'tower' | 'title'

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

/** True when the route is a direct public profile, share, or legal landing page. */
export function isDirectPublicPath(pathname: string): boolean {
  return (
    pathname.startsWith('/u/') ||
    pathname.startsWith('/s/') ||
    pathname === '/legal' ||
    pathname.startsWith('/legal/')
  )
}

/** Decides whether the opening should auto-play on the first screen of this session. */
export function shouldAutoPlayOpening(input: OpeningAutoPlayInput): boolean {
  if (!input.enabled) return false
  if (input.motionLevel === 'off') return false
  if (input.alreadyPlayed) return false
  return !isAdminPath(input.pathname) && !isDirectPublicPath(input.pathname)
}

/** Returns the opening timeline multiplier for the given viewport width. */
export function resolveOpeningTimeScale(viewportWidth: number): number {
  return viewportWidth < INTRO_DESKTOP_MIN_WIDTH ? OPENING_MOBILE_TIME_SCALE : 1
}

/** Duration in ms before the pop-up intro settles into the calm ready state. */
export function resolveOpeningReadyDelayMs(timeScale: number): number {
  const safeScale = Number.isFinite(timeScale) && timeScale > 0 ? timeScale : 1
  return Math.round(OPENING_DURATION_SEC * safeScale * 1000)
}

/** Duration in ms before the editorial cut beat switches focus to the title band. */
export function resolveOpeningCutDelayMs(timeScale: number): number {
  const safeScale = Number.isFinite(timeScale) && timeScale > 0 ? timeScale : 1
  return Math.round(OPENING_CUT_SEC * safeScale * 1000)
}

/** Users may skip or enter immediately at any moment while playing or ready. */
export function canEnterFromOpening(phase: OpeningPhase): boolean {
  return phase === 'playing' || phase === 'ready'
}

/** Keyboard activation keys accepted to skip or enter from the opening gate. */
export function isOpeningEnterKey(key: string): boolean {
  return key === 'Enter' || key === ' ' || key === 'Escape'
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
