import { useEffect, useMemo, useState } from 'react'
import {
  AMBIENT_DESKTOP_MIN_WIDTH,
  resolveAmbientFlags,
  type AmbientActiveFlags,
} from '../lib/ambientMotion'
import { isAmbientMotionEnabled } from '../lib/motionPrefs'
import { useMotionLevel } from './useMotionLevel'

function readPageHidden(): boolean {
  if (typeof document === 'undefined') return false
  return Boolean(document.hidden)
}

function readModalOpen(): boolean {
  if (typeof document === 'undefined') return false
  return document.querySelector('[aria-modal="true"]') !== null
}

function readViewportWidth(): number {
  if (typeof window === 'undefined') return AMBIENT_DESKTOP_MIN_WIDTH
  return window.innerWidth
}

/**
 * Observes page visibility, open `[aria-modal="true"]` dialogs, and viewport width
 * when ambient motion is enabled (`immersive`), returning resolved feature flags.
 */
export function useAmbientRuntime(): AmbientActiveFlags {
  const motionLevel = useMotionLevel()
  const ambientEnabled = isAmbientMotionEnabled(motionLevel)

  const [pageHidden, setPageHidden] = useState<boolean>(readPageHidden)
  const [modalOpen, setModalOpen] = useState<boolean>(readModalOpen)
  const [viewportWidth, setViewportWidth] = useState<number>(readViewportWidth)

  useEffect(() => {
    if (!ambientEnabled || typeof document === 'undefined' || typeof window === 'undefined') {
      return
    }

    let cancelled = false
    const syncState = () => {
      if (cancelled) return
      setPageHidden(readPageHidden())
      setModalOpen(readModalOpen())
      setViewportWidth(readViewportWidth())
    }

    // Re-sync via microtask when switching into immersive after being paused/disabled.
    queueMicrotask(syncState)

    const onVisibility = () => {
      if (!cancelled) setPageHidden(readPageHidden())
    }
    const onResize = () => {
      if (!cancelled) setViewportWidth(readViewportWidth())
    }

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('resize', onResize, { passive: true })

    let observer: MutationObserver | null = null
    if (typeof MutationObserver !== 'undefined' && document.body) {
      observer = new MutationObserver(() => {
        if (!cancelled) setModalOpen(readModalOpen())
      })
      observer.observe(document.body, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-modal'],
      })
    }

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('resize', onResize)
      observer?.disconnect()
    }
  }, [ambientEnabled])

  return useMemo(
    () =>
      resolveAmbientFlags({
        motionLevel,
        pageHidden,
        modalOpen,
        viewportWidth,
      }),
    [motionLevel, pageHidden, modalOpen, viewportWidth],
  )
}
