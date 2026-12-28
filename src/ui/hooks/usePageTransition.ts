import { useCallback, useLayoutEffect, type MouseEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  resolveRouteTransitionDirection,
  shouldUsePageViewTransition,
} from '../lib/pageTransition'
import { useMotionLevel } from './useMotionLevel'

/** Upper bound for waiting on the routed page to commit inside the transition callback. */
const SETTLE_TIMEOUT_MS = 800

interface PendingPageNavigation {
  pathname: string
  resolve: () => void
}

let pendingNavigation: PendingPageNavigation | null = null
let activeTransition: ViewTransition | null = null
let viewTransitionActive = false

function stripTargetPath(to: string): string {
  const qIndex = to.indexOf('?')
  const hIndex = to.indexOf('#')
  let end = to.length
  if (qIndex >= 0 && qIndex < end) end = qIndex
  if (hIndex >= 0 && hIndex < end) end = hIndex
  return to.slice(0, end) || '/'
}

/**
 * Maps related sub-routes that share a single page component (such as `/stats`
 * and `/stats/global`) to a shared route key so switching between them does not
 * unmount and rebuild the page tree.
 */
export function resolvePageRouteKey(pathname: string): string {
  const clean = stripTargetPath(pathname).replace(/\/+$/, '') || '/'
  if (clean === '/stats' || clean === '/stats/global') {
    return '/stats'
  }
  return clean
}

/**
 * Returns true while a document View Transition is actively animating a route swap,
 * allowing `AppShell` to skip the redundant inner 200ms fallback fade-in.
 */
export function isPageViewTransitionActive(): boolean {
  if (viewTransitionActive || activeTransition !== null || pendingNavigation !== null) {
    return true
  }
  if (typeof document !== 'undefined') {
    return document.documentElement.classList.contains('vt-page')
  }
  return false
}

function armPendingNavigation(pathname: string): Promise<void> {
  pendingNavigation?.resolve()
  return new Promise<void>((resolve) => {
    const timer = window.setTimeout(() => settle(), SETTLE_TIMEOUT_MS)
    function settle() {
      window.clearTimeout(timer)
      if (pendingNavigation?.resolve === settle) pendingNavigation = null
      resolve()
    }
    pendingNavigation = { pathname, resolve: settle }
  })
}

/**
 * Resolves the pending route transition once the router commits the target
 * pathname. Mount once inside `AppShell`.
 */
export function usePageTransitionSettle(pathname: string): void {
  useLayoutEffect(() => {
    if (pendingNavigation && pendingNavigation.pathname === pathname) {
      pendingNavigation.resolve()
    }
  }, [pathname])
}

function supportsViewTransition(): boolean {
  return (
    typeof document !== 'undefined' &&
    typeof document.startViewTransition === 'function'
  )
}

/**
 * Click handler for route `<Link>` / `<NavLink>` elements that triggers a
 * restrained directional View Transition (`0.22s / 8px`) on `<main>` only.
 * Leaves middle-clicks, modifier clicks, and fallback environments untouched.
 */
export function usePageTransition(): (
  e: MouseEvent<HTMLAnchorElement>,
  to: string,
) => void {
  const navigate = useNavigate()
  const location = useLocation()
  const motionLevel = useMotionLevel()

  return useCallback(
    (e: MouseEvent<HTMLAnchorElement>, to: string) => {
      if (e.defaultPrevented || e.button !== 0) return
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return

      const targetPath = stripTargetPath(to)
      // Same shared page route key (e.g. /stats <-> /stats/global): stay mounted without outer VT slide.
      if (resolvePageRouteKey(location.pathname) === resolvePageRouteKey(targetPath)) {
        return
      }

      const allowed = shouldUsePageViewTransition({
        motionLevel,
        supportsViewTransition: supportsViewTransition(),
        fromPathname: location.pathname,
        toPathname: targetPath,
      })
      if (!allowed) return

      const dir = resolveRouteTransitionDirection(location.pathname, targetPath)
      if (dir === 'none') return

      e.preventDefault()
      try {
        activeTransition?.skipTransition()
      } catch {
        /* ignore */
      }

      const root = document.documentElement
      root.dataset.pageDir = dir
      root.classList.add('vt-page')
      viewTransitionActive = true

      let settled = false
      const cleanup = () => {
        if (settled) return
        settled = true
        viewTransitionActive = false
        root.classList.remove('vt-page')
        delete root.dataset.pageDir
      }

      const transition = document.startViewTransition(() => {
        const committed = armPendingNavigation(targetPath)
        navigate(to)
        return committed
      })
      activeTransition = transition
      void transition.ready?.catch(() => undefined)
      void transition.updateCallbackDone?.catch(() => undefined)
      void transition.finished
        .catch(() => undefined)
        .finally(() => {
          if (activeTransition === transition) activeTransition = null
          cleanup()
        })
    },
    [navigate, location.pathname, motionLevel],
  )
}
