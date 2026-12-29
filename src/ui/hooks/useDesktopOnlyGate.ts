import { useEffect, useState } from 'react'
import {
  EXPERIMENTAL_FEATURES_CATALOG,
  type ExperimentalFeatureKey,
} from '@/lib/accountContent'
import { useAuth } from './useAuth'

export const DESKTOP_LIVE_BRIDGE_MIN_WIDTH = 1024
export const DESKTOP_LIVE_BRIDGE_MEDIA_QUERY = `(min-width: ${DESKTOP_LIVE_BRIDGE_MIN_WIDTH}px)`

function readIsDesktopViewport(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia(DESKTOP_LIVE_BRIDGE_MEDIA_QUERY).matches
}

/**
 * Reactive desktop-only gate (`viewport width >= 1024px`).
 * Returns `false` on narrow windows, mobile viewports, or non-browser environments.
 */
export function useDesktopOnlyGate(): boolean {
  const [isDesktop, setIsDesktop] = useState<boolean>(readIsDesktopViewport)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return
    }
    const mql = window.matchMedia(DESKTOP_LIVE_BRIDGE_MEDIA_QUERY)
    const update = () => setIsDesktop(mql.matches)
    update()

    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', update)
      return () => mql.removeEventListener('change', update)
    }
    mql.addListener(update)
    return () => mql.removeListener(update)
  }, [])

  return isDesktop
}

/**
 * Generic experimental feature gate driven by user group `experimentalFeatures`.
 * Users outside an authorized group see zero entry points and cannot access gated assets/APIs.
 */
export function useExperimentalFeature(feature: ExperimentalFeatureKey): boolean {
  const isDesktop = useDesktopOnlyGate()
  const { capabilities, user } = useAuth()
  const meta = EXPERIMENTAL_FEATURES_CATALOG.find((item) => item.key === feature)
  if (!capabilities.available || !capabilities.sync) return false
  if (meta?.desktopOnly && !isDesktop) return false
  return user?.experimentalFeatures.includes(feature) === true
}

/**
 * Combined visibility and access gate for Grimoire Live Bridge.
 * Requires desktop viewport (>= 1024px), server availability, and group permission.
 */
export function useLiveBridgeGate(): boolean {
  return useExperimentalFeature('grimoire_live_bridge')
}

/**
 * Experimental visibility and access gate for Script Maker studio (`/maker`).
 */
export function useScriptMakerGate(): boolean {
  return useExperimentalFeature('script_maker')
}
