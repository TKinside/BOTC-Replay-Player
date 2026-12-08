import { createContext, useContext, useEffect, useState } from 'react'
import { isMotionEnabled, type MotionLevel } from '../lib/motionPrefs'

/** Effective (OS-adjusted) motion level shared by the whole UI tree. */
export const MotionLevelContext = createContext<MotionLevel>('immersive')

/** Returns the effective motion level after applying OS reduced-motion. */
export function useMotionLevel(): MotionLevel {
  return useContext(MotionLevelContext)
}

/** True when interaction and narrative animations are allowed. */
export function useMotionEnabled(): boolean {
  return isMotionEnabled(useContext(MotionLevelContext))
}

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

function readPrefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia(REDUCED_MOTION_QUERY).matches
}

/** Tracks the operating-system "reduce motion" preference live. */
export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(readPrefersReducedMotion)

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return
    }
    const query = window.matchMedia(REDUCED_MOTION_QUERY)
    const handleChange = () => setReduced(query.matches)
    query.addEventListener('change', handleChange)
    return () => query.removeEventListener('change', handleChange)
  }, [])

  return reduced
}
