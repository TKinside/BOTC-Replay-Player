import { AnimatePresence, motion } from 'motion/react'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { MOTION_EASE } from '../../lib/motionPrefs'
import { NARRATIVE_DURATION } from '../../lib/narrativeMotion'
import { ShroudBadge } from '../ShroudBadge'

interface ShroudDropOverlayProps {
  dead: boolean
  size: 'sm' | 'md'
  topClass?: string
}

/**
 * Draped death shroud overlay anchored above a seat disc.
 * Drops from above with a brief pendulum settle when `dead` becomes true.
 * Outer positioning span owns `-translate-x-1/2` so motion transforms never conflict.
 */
export function ShroudDropOverlay({
  dead,
  size,
  topClass = '-top-1.5',
}: ShroudDropOverlayProps) {
  const motionOn = useMotionEnabled()

  return (
    <span
      className={`pointer-events-none absolute ${topClass} left-1/2 z-10 -translate-x-1/2`}
    >
      <AnimatePresence>
        {dead && (
          <motion.span
            key="shroud"
            className="block"
            style={{ transformOrigin: '50% 0%' }}
            initial={
              motionOn
                ? { opacity: 0, y: -16, scaleY: 0.78, rotate: -7 }
                : false
            }
            animate={
              motionOn
                ? {
                    opacity: [0, 1, 1, 1, 1],
                    y: [-16, 1.5, 0, 0, 0],
                    scaleY: [0.78, 1.03, 1, 1, 1],
                    rotate: [-7, 4.5, -2.2, 0.8, 0],
                  }
                : { opacity: 1, y: 0, scaleY: 1, rotate: 0 }
            }
            exit={
              motionOn
                ? {
                    opacity: 0,
                    y: -10,
                    scaleY: 0.88,
                    transition: { duration: 0.2, ease: MOTION_EASE },
                  }
                : { opacity: 0, transition: { duration: 0 } }
            }
            transition={
              motionOn
                ? {
                    duration: NARRATIVE_DURATION.shroudDrop,
                    times: [0, 0.36, 0.62, 0.84, 1],
                    ease: MOTION_EASE,
                  }
                : { duration: 0 }
            }
          >
            <ShroudBadge size={size} />
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  )
}
