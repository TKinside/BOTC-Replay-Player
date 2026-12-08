import { motion } from 'motion/react'
import { useAmbientRuntime } from '../../hooks/useAmbientRuntime'
import { MOTION_EASE } from '../../lib/motionPrefs'

interface TitleGildedShimmerProps {
  text: string
}

/**
 * Renders the masthead title with a restrained, one-shot diagonal gilded light
 * sweep across its glyphs on mount when immersive mode is active.
 */
export function TitleGildedShimmer({ text }: TitleGildedShimmerProps) {
  const flags = useAmbientRuntime()

  return (
    <span className="relative inline-block">
      <span>{text}</span>
      {flags.runTitleShimmer && (
        <motion.span
          data-testid="title-gilded-shimmer"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 select-none bg-clip-text text-transparent"
          style={{
            backgroundImage:
              'linear-gradient(112deg, transparent 22%, rgba(201, 169, 110, 0.35) 42%, rgba(236, 206, 134, 0.96) 50%, rgba(156, 122, 60, 0.45) 58%, transparent 78%)',
            backgroundSize: '230% 100%',
          }}
          initial={{ backgroundPosition: '150% 0%', opacity: 0 }}
          animate={{
            backgroundPosition: '-110% 0%',
            opacity: [0, 1, 1, 0],
          }}
          transition={{
            delay: 0.45,
            duration: 1.45,
            times: [0, 0.14, 0.84, 1],
            ease: MOTION_EASE,
          }}
        >
          {text}
        </motion.span>
      )}
    </span>
  )
}
