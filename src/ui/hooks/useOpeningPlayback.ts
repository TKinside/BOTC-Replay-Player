import { useCallback, useEffect, useState } from 'react'
import {
  OPENING_PLAY_EVENT,
  getSessionStorage,
  hasPlayedOpeningThisSession,
  markOpeningPlayed,
  resolveOpeningTimeScale,
  shouldAutoPlayOpening,
} from '../lib/openingIntro'
import { useAppSettings } from './useAppSettings'
import { useMotionLevel } from './useMotionLevel'

export interface OpeningPlayback {
  /** Remount key of the active opening run, or null when no overlay is shown. */
  run: number | null
  /** Timeline multiplier captured when the run started. */
  timeScale: number
  /** Hides the overlay; stable across renders. */
  onDone: () => void
}

/**
 * Owns the opening overlay lifecycle: auto-play decision on the first screen of
 * a browser session, the session "played" flag, and preview replays requested
 * through `OPENING_PLAY_EVENT`.
 */
export function useOpeningPlayback(pathname: string): OpeningPlayback {
  const motionLevel = useMotionLevel()
  const { settings } = useAppSettings()
  // Decided once from the first render; later setting changes never auto-start it.
  const [run, setRun] = useState<number | null>(() =>
    shouldAutoPlayOpening({
      enabled: settings.openingAnimationEnabled,
      motionLevel,
      pathname,
      alreadyPlayed: hasPlayedOpeningThisSession(getSessionStorage()),
    })
      ? 1
      : null,
  )
  const [timeScale, setTimeScale] = useState(() =>
    resolveOpeningTimeScale(window.innerWidth),
  )
  const onDone = useCallback(() => setRun(null), [])

  useEffect(() => {
    if (run !== null) markOpeningPlayed(getSessionStorage())
  }, [run])

  useEffect(() => {
    const replay = () => {
      setTimeScale(resolveOpeningTimeScale(window.innerWidth))
      setRun((prev) => (prev ?? 0) + 1)
    }
    window.addEventListener(OPENING_PLAY_EVENT, replay)
    return () => window.removeEventListener(OPENING_PLAY_EVENT, replay)
  }, [])

  return { run, timeScale, onDone }
}
