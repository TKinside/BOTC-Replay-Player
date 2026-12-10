import { useCallback, useLayoutEffect, type MouseEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { shouldUseInkTransition } from '../lib/openingIntro'
import { useMotionLevel } from './useMotionLevel'

/** Upper bound for waiting on the routed page to commit inside the transition callback. */
const SETTLE_TIMEOUT_MS = 1200

interface PendingInkNavigation {
  pathname: string
  resolve: () => void
}

let pendingNavigation: PendingInkNavigation | null = null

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
 * Resolves the pending ink navigation once the router has committed the
 * target route. Mount once in the app shell.
 */
export function useInkNavigationSettle(pathname: string): void {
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

function resolveInkOrigin(e: MouseEvent<HTMLElement>): { x: number; y: number } {
  // Keyboard activation reports detail === 0 and zero coordinates.
  if (e.detail === 0) {
    const rect = e.currentTarget.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  }
  return { x: e.clientX, y: e.clientY }
}

/**
 * Returns a click handler for header links that performs the ink-wash View
 * Transition when allowed; otherwise it leaves the default link navigation intact.
 */
export function useInkNavigate(): (e: MouseEvent<HTMLAnchorElement>, to: string) => void {
  const navigate = useNavigate()
  const location = useLocation()
  const motionLevel = useMotionLevel()

  return useCallback(
    (e: MouseEvent<HTMLAnchorElement>, to: string) => {
      if (e.defaultPrevented || e.button !== 0) return
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const allowed = shouldUseInkTransition({
        motionLevel,
        viewportWidth: window.innerWidth,
        supportsViewTransition: supportsViewTransition(),
        fromPathname: location.pathname,
        toPathname: to,
      })
      if (!allowed) return

      e.preventDefault()
      const root = document.documentElement
      const origin = resolveInkOrigin(e)
      root.style.setProperty('--ink-x', `${origin.x}px`)
      root.style.setProperty('--ink-y', `${origin.y}px`)

      const transition = document.startViewTransition(() => {
        const committed = armPendingNavigation(to)
        navigate(to)
        // Added after the old snapshot so the fringe layer exists only in the new state.
        root.classList.add('vt-ink')
        return committed
      })
      void transition.finished.finally(() => root.classList.remove('vt-ink'))
    },
    [navigate, location.pathname, motionLevel],
  )
}
