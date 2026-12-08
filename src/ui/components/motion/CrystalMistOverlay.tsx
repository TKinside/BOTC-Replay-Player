import { useEffect } from 'react'
import { animate, motion, useMotionValue } from 'motion/react'
import { useAmbientRuntime } from '../../hooks/useAmbientRuntime'
import { MOTION_EASE } from '../../lib/motionPrefs'

interface CrystalMistOverlayProps {
  hovered: boolean
  part?: 'halo' | 'mist' | 'both'
}

/**
 * Swirling internal mist and responsive outer halo for the round-table centerpiece.
 * Driven by MotionValues so pausing freezes rotation in place without snapping back to 0deg.
 */
export function CrystalMistOverlay({
  hovered,
  part = 'both',
}: CrystalMistOverlayProps) {
  const flags = useAmbientRuntime()
  const rotA = useMotionValue(0)
  const rotB = useMotionValue(0)

  const shouldSpin = flags.runCrystalMist && (part === 'mist' || part === 'both')

  useEffect(() => {
    if (!shouldSpin) return
    const ctrlA = animate(rotA, rotA.get() + 360, {
      duration: 32,
      repeat: Infinity,
      ease: 'linear',
    })
    const ctrlB = animate(rotB, rotB.get() - 360, {
      duration: 48,
      repeat: Infinity,
      ease: 'linear',
    })
    return () => {
      ctrlA.stop()
      ctrlB.stop()
    }
  }, [shouldSpin, rotA, rotB])

  if (!flags.ambientEnabled) {
    return null
  }

  return (
    <>
      {(part === 'halo' || part === 'both') && (
        <motion.div
          data-testid="crystal-hover-halo"
          aria-hidden="true"
          className="pointer-events-none absolute -inset-3 rounded-full"
          style={{
            background:
              'radial-gradient(circle, rgba(53, 83, 107, 0.24) 42%, rgba(156, 122, 60, 0.22) 66%, transparent 74%)',
            boxShadow: hovered
              ? '0 0 22px 2px rgba(156, 122, 60, 0.22), inset 0 0 12px rgba(53, 83, 107, 0.16)'
              : '0 0 10px 0 rgba(156, 122, 60, 0.1)',
          }}
          initial={false}
          animate={{
            opacity: hovered ? 0.95 : 0.42,
            scale: hovered ? 1.06 : 1,
          }}
          transition={{ duration: 0.35, ease: MOTION_EASE }}
        />
      )}

      {(part === 'mist' || part === 'both') && (
        <motion.div
          data-testid="crystal-mist-layer"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[5] overflow-hidden rounded-full"
          initial={false}
          animate={{ opacity: hovered ? 0.82 : 0.55 }}
          transition={{ duration: 0.35, ease: MOTION_EASE }}
        >
          <motion.div
            className="absolute -inset-[18%] rounded-full"
            style={{
              rotate: rotA,
              background:
                'radial-gradient(circle at 32% 30%, rgba(251, 248, 240, 0.58) 0%, rgba(53, 83, 107, 0.16) 44%, transparent 72%)',
            }}
          />
          <motion.div
            className="absolute -inset-[16%] rounded-full"
            style={{
              rotate: rotB,
              background:
                'radial-gradient(circle at 68% 66%, rgba(201, 169, 110, 0.28) 0%, rgba(53, 83, 107, 0.14) 48%, transparent 74%)',
            }}
          />
        </motion.div>
      )}
    </>
  )
}
