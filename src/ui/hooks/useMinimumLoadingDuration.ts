import { useEffect, useRef, useState } from 'react'
import { useMotionEnabled } from './useMotionLevel'

/** Legacy minimum-loading constant kept exported for backwards compatibility. */
export const DEFAULT_MIN_LOADING_MS = 320
/** Delay before a pending skeleton visually reveals (fast local reads resolve with 0ms wait). */
export const DEFAULT_LOADING_DELAY_MS = 150
/** Minimum anti-flicker hold once a delayed skeleton has actually become visible. */
export const DEFAULT_ANTI_FLICKER_HOLD_MS = 220

/**
 * Pure helper computing remaining hold milliseconds so a revealed loading state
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
 * Delayed-reveal + anti-flicker loading gate:
 * - While `loading` is true, returns `true` so callers never flash empty/error states
 *   (paired with `GrimoireSkeleton`'s 150ms delayed CSS reveal so fast loads never flicker).
 * - If `loading` resolves within `delayMs` (default 150ms), releases IMMEDIATELY (0ms hold!).
 * - Once `loading` stays true past `delayMs`, holds at least `220ms` (or custom `minDurationMs`)
 *   from the reveal timestamp to prevent a brief skeleton flash.
 * - Collapses to an instant passthrough when reduced motion is active or `minDurationMs <= 0`.
 */
export function useMinimumLoadingDuration(
  loading: boolean,
  minDurationMs: number = DEFAULT_MIN_LOADING_MS,
  delayMs: number = DEFAULT_LOADING_DELAY_MS,
): boolean {
  const motionOn = useMotionEnabled()
  const effectiveHoldMs =
    minDurationMs === DEFAULT_MIN_LOADING_MS
      ? DEFAULT_ANTI_FLICKER_HOLD_MS
      : minDurationMs
  const holdEnabled =
    motionOn && Number.isFinite(effectiveHoldMs) && effectiveHoldMs > 0
  const effectiveDelayMs =
    Number.isFinite(delayMs) && delayMs > 0 ? delayMs : 0

  const [prevLoading, setPrevLoading] = useState(loading)
  const [cycleEpoch, setCycleEpoch] = useState(() =>
    holdEnabled && loading ? 1 : 0,
  )
  const [revealedEpoch, setRevealedEpoch] = useState(0)
  const [releasedEpoch, setReleasedEpoch] = useState(0)
  const revealedAtRef = useRef<number | null>(null)

  if (loading !== prevLoading) {
    setPrevLoading(loading)
    if (loading && holdEnabled) {
      setCycleEpoch(cycleEpoch + 1)
    }
  }

  if (!holdEnabled && releasedEpoch !== cycleEpoch) {
    setReleasedEpoch(cycleEpoch)
  }

  const isRevealed =
    holdEnabled && cycleEpoch > 0 && revealedEpoch === cycleEpoch
  const isHeld = isRevealed && cycleEpoch > releasedEpoch

  useEffect(() => {
    if (!holdEnabled) {
      revealedAtRef.current = null
      return
    }

    const targetEpoch = cycleEpoch

    if (loading) {
      if (revealedEpoch === targetEpoch || targetEpoch === 0) {
        return
      }
      if (effectiveDelayMs <= 0) {
        const timer = globalThis.setTimeout(() => {
          revealedAtRef.current = performance.now()
          setRevealedEpoch(targetEpoch)
        }, 0)
        return () => globalThis.clearTimeout(timer)
      }
      const delayTimer = globalThis.setTimeout(() => {
        revealedAtRef.current = performance.now()
        setRevealedEpoch(targetEpoch)
      }, effectiveDelayMs)
      return () => globalThis.clearTimeout(delayTimer)
    }

    if (!isHeld) {
      return
    }

    const remainingMs = computeRemainingHoldMs(
      revealedAtRef.current,
      performance.now(),
      effectiveHoldMs,
    )
    const releaseTimer = globalThis.setTimeout(() => {
      setReleasedEpoch(targetEpoch)
    }, remainingMs)
    return () => globalThis.clearTimeout(releaseTimer)
  }, [
    holdEnabled,
    loading,
    isHeld,
    cycleEpoch,
    revealedEpoch,
    effectiveDelayMs,
    effectiveHoldMs,
  ])

  if (!holdEnabled) {
    return loading
  }
  return loading || isHeld
}
