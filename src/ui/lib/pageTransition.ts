import type { MotionLevel } from './motionPrefs'

/**
 * Pure directional calculation and eligibility guards for top-level route and
 * editor workbench tab transitions. No React or DOM access.
 */

export type TransitionDirection = 'forward' | 'backward' | 'none'

export const EDITOR_TAB_ORDER = ['table', 'log', 'replay', 'export'] as const

const TOP_ROUTE_ORDER: Readonly<Record<string, number>> = {
  '/': 0,
  '/import': 0.5,
  '/stats': 1,
  '/settings': 2,
  '/admin': 3,
}

function stripHashAndQuery(target: string): string {
  const qIndex = target.indexOf('?')
  const hIndex = target.indexOf('#')
  let end = target.length
  if (qIndex >= 0 && qIndex < end) end = qIndex
  if (hIndex >= 0 && hIndex < end) end = hIndex
  return target.slice(0, end) || '/'
}

function isDetailPath(pathname: string): boolean {
  return (
    pathname.startsWith('/matches/') ||
    pathname.startsWith('/u/') ||
    pathname.startsWith('/s/') ||
    pathname === '/legal' ||
    pathname.startsWith('/legal/')
  )
}

/** Returns ordinal index for top-level pages, or null for detail/unknown paths. */
export function resolveRouteOrder(pathname: string): number | null {
  const clean = stripHashAndQuery(pathname)
  return Object.prototype.hasOwnProperty.call(TOP_ROUTE_ORDER, clean)
    ? TOP_ROUTE_ORDER[clean]!
    : null
}

/** Computes subtle horizontal transition direction between two route pathnames. */
export function resolveRouteTransitionDirection(
  fromPathname: string,
  toPathname: string,
): TransitionDirection {
  const from = stripHashAndQuery(fromPathname)
  const to = stripHashAndQuery(toPathname)
  if (from === to) return 'none'

  if (isDetailPath(to) && !isDetailPath(from)) return 'forward'
  if (isDetailPath(from) && !isDetailPath(to)) return 'backward'

  const fromOrder = resolveRouteOrder(from)
  const toOrder = resolveRouteOrder(to)
  if (fromOrder !== null && toOrder !== null) {
    return toOrder > fromOrder ? 'forward' : 'backward'
  }
  return 'forward'
}

/** Computes horizontal transition direction between match editor tabs. */
export function resolveEditorTabDirection(
  fromTab: string,
  toTab: string,
  order: readonly string[] = EDITOR_TAB_ORDER,
): TransitionDirection {
  if (fromTab === toTab) return 'none'
  const fromIdx = order.indexOf(fromTab)
  const toIdx = order.indexOf(toTab)
  if (fromIdx === -1 || toIdx === -1) return 'forward'
  return toIdx > fromIdx ? 'forward' : 'backward'
}

export interface PageViewTransitionInput {
  motionLevel: MotionLevel
  supportsViewTransition: boolean
  fromPathname: string
  toPathname: string
}

/** Decides whether route navigation should use View Transitions API instead of fallback fade. */
export function shouldUsePageViewTransition(
  input: PageViewTransitionInput,
): boolean {
  if (input.motionLevel === 'off') return false
  if (!input.supportsViewTransition) return false
  return (
    stripHashAndQuery(input.fromPathname) !== stripHashAndQuery(input.toPathname)
  )
}
