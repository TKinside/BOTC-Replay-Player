import { useEffect, useRef, useState } from 'react'
import { useMotionEnabled } from './useMotionLevel'

export const DEFAULT_MIN_LOADING_MS = 320

/**
 * Pure helper computing remaining hold milliseconds so a loading state
 * stays visible for at least `minDurationMs`.
 */
export function computeRemainingHoldMs(
  startedAtMs: number | null,
  nowMs: number,
  minDurationMs: number,
): number {
  if (
    startedAtMs === null ||
    !Number.isFinite(startedAtMs) ||
    !Number.isFinite(nowMs) ||
    !Number.isFinite(minDurationMs) ||
    minDurationMs <= 0
  ) {
    return 0
  }
  const elapsed = Math.max(0, nowMs - startedAtMs)
  return Math.max(0, Math.ceil(minDurationMs - elapsed))
}

/**
 * Keeps a loading flag active for at least `minDurationMs` once entered,
 * preventing 1-frame flicker when local or cached data resolves immediately.
 * Collapses to an instant passthrough when reduced motion is active or
 * `minDurationMs <= 0`.
 */
export function useMinimumLoadingDuration(
  loading: boolean,
  minDurationMs: number = DEFAULT_MIN_LOADING_MS,
): boolean {
  const motionOn = useMotionEnabled()
  const holdEnabled = motionOn && Number.isFinite(minDurationMs) && minDurationMs > 0

  const [prevLoading, setPrevLoading] = useState(loading)
  const [cycleEpoch, setCycleEpoch] = useState(() => (holdEnabled && loading ? 1 : 0))
  const [releasedEpoch, setReleasedEpoch] = useState(0)
  const startedAtRef = useRef<number | null>(null)
  const startedEpochRef = useRef<number>(0)

  if (loading !== prevLoading) {
    setPrevLoading(loading)
    if (loading && holdEnabled) {
      setCycleEpoch(cycleEpoch + 1)
    }
  }

  if (!holdEnabled && releasedEpoch !== cycleEpoch) {
    setReleasedEpoch(cycleEpoch)
  }

  const isHeld = holdEnabled && cycleEpoch > releasedEpoch

  useEffect(() => {
    if (!holdEnabled) {
      startedAtRef.current = null
      startedEpochRef.current = 0
      return
    }

    if (loading) {
      if (startedEpochRef.current !== cycleEpoch) {
        startedEpochRef.current = cycleEpoch
        startedAtRef.current = performance.now()
      }
      return
    }

    if (!isHeld) {
      return
    }

    const remainingMs = computeRemainingHoldMs(
      startedAtRef.current,
      performance.now(),
      minDurationMs,
    )
    const targetEpoch = cycleEpoch
    const timer = globalThis.setTimeout(() => {
      setReleasedEpoch(targetEpoch)
    }, remainingMs)
    return () => globalThis.clearTimeout(timer)
  }, [holdEnabled, loading, isHeld, cycleEpoch, minDurationMs])

  if (!holdEnabled) {
    return loading
  }
  return loading || isHeld
}
