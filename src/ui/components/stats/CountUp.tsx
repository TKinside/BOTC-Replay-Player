import { useEffect, useRef, useState } from 'react'
import { animate } from 'motion/react'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { MOTION_DURATION, MOTION_EASE } from '../../lib/motionPrefs'

interface CountUpProps {
  value: number
  /** Number of decimal places rendered during and after the tween. */
  decimals?: number
}

/**
 * Tweens a KPI figure from its previous value (0 on mount) to `value`.
 * Renders the final value directly when motion is disabled.
 */
export function CountUp({ value, decimals = 0 }: CountUpProps) {
  const motionOn = useMotionEnabled()
  const [tweened, setTweened] = useState(0)
  const fromRef = useRef(0)

  useEffect(() => {
    if (!motionOn || !Number.isFinite(value)) {
      fromRef.current = value
      return
    }
    const controls = animate(fromRef.current, value, {
      duration: MOTION_DURATION.countUp,
      ease: MOTION_EASE,
      onUpdate: (latest) => setTweened(latest),
    })
    fromRef.current = value
    return () => controls.stop()
  }, [value, motionOn])

  const shown = motionOn && Number.isFinite(value) ? tweened : value
  return <>{shown.toFixed(decimals)}</>
}
