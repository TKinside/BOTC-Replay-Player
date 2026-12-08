import { useEffect, type ReactNode } from 'react'
import { MotionConfig } from 'motion/react'
import { useAppSettings } from '../hooks/useAppSettings'
import {
  MotionLevelContext,
  usePrefersReducedMotion,
} from '../hooks/useMotionLevel'
import {
  MOTION_DURATION,
  MOTION_EASE,
  resolveEffectiveMotionLevel,
} from '../lib/motionPrefs'

/**
 * Resolves the effective motion level (user preference + OS reduced-motion),
 * exposes it through context, mirrors it to `html[data-motion]` for CSS gating,
 * and configures motion defaults for the whole tree.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  const { settings } = useAppSettings()
  const prefersReduced = usePrefersReducedMotion()
  const level = resolveEffectiveMotionLevel(settings.motionLevel, prefersReduced)

  useEffect(() => {
    document.documentElement.dataset.motion = level
  }, [level])

  return (
    <MotionLevelContext.Provider value={level}>
      <MotionConfig
        reducedMotion={level === 'off' ? 'always' : 'never'}
        transition={{
          duration: level === 'off' ? 0 : MOTION_DURATION.enter,
          ease: MOTION_EASE,
        }}
      >
        {children}
      </MotionConfig>
    </MotionLevelContext.Provider>
  )
}
