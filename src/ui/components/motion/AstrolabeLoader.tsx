import { useEffect, useState } from 'react'
import { motion } from 'motion/react'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { MOTION_EASE, motionExitTransition } from '../../lib/motionPrefs'

export interface AstrolabeLoaderProps {
  label?: string
  delayMs?: number
  framed?: boolean
  className?: string
}

const FRAMED_SHELL_CLS =
  'rounded-[2px] border border-[var(--brass)]/55 bg-[var(--bg-elevated)]/95 px-5 py-3.5 shadow-[0_8px_22px_-12px_rgb(43_36_29_/_0.2)]'

const OUTER_TICKS = Array.from({ length: 12 }, (_, i) => {
  const rad = ((i * 30 - 90) * Math.PI) / 180
  const isCardinal = i % 3 === 0
  const rIn = isCardinal ? 16.5 : 17.5
  const rOut = 20.2
  return {
    key: i,
    x1: Number((22 + rIn * Math.cos(rad)).toFixed(2)),
    y1: Number((22 + rIn * Math.sin(rad)).toFixed(2)),
    x2: Number((22 + rOut * Math.cos(rad)).toFixed(2)),
    y2: Number((22 + rOut * Math.sin(rad)).toFixed(2)),
    isCardinal,
  }
})

/**
 * Minimalist 1px copperplate dual-ring astrolabe gear loader with optional
 * parchment brass frame and flicker-prevention delay (0ms default).
 */
export function AstrolabeLoader({
  label,
  delayMs = 0,
  framed = false,
  className = '',
}: AstrolabeLoaderProps) {
  const motionOn = useMotionEnabled()
  const immediate = delayMs <= 0 || !motionOn
  const [delayedVisible, setDelayedVisible] = useState(false)

  useEffect(() => {
    if (immediate) return
    const timer = window.setTimeout(() => setDelayedVisible(true), delayMs)
    return () => window.clearTimeout(timer)
  }, [immediate, delayMs])

  const visible = immediate || delayedVisible

  return (
    <motion.div
      data-testid="astrolabe-loader"
      initial={
        motionOn && delayMs <= 0
          ? { opacity: 0.92, scale: 0.97 }
          : immediate
            ? false
            : { opacity: 0 }
      }
      animate={visible ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.97 }}
      exit={{
        opacity: 0,
        scale: 0.97,
        transition: motionExitTransition(motionOn, 0.15),
      }}
      transition={{ duration: motionOn ? 0.2 : 0, ease: MOTION_EASE }}
      className={`flex flex-col items-center gap-2 text-center select-none ${framed ? FRAMED_SHELL_CLS : ''} ${className}`.trim()}
    >
      <svg
        aria-hidden="true"
        width="44"
        height="44"
        viewBox="0 0 44 44"
        fill="none"
        className="text-[var(--brass)]"
      >
        {/* Outer 12-tick calibration ring rotating CW */}
        <motion.g
          style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
          animate={motionOn ? { rotate: 360 } : { rotate: 0 }}
          transition={
            motionOn
              ? { duration: 12, repeat: Infinity, ease: 'linear' }
              : { duration: 0 }
          }
        >
          <circle cx="22" cy="22" r="21" fill="none" stroke="none" />
          <circle
            cx="22"
            cy="22"
            r="19.8"
            stroke="currentColor"
            strokeWidth="0.85"
            strokeOpacity="0.65"
          />
          {OUTER_TICKS.map((tick) => (
            <line
              key={tick.key}
              x1={tick.x1}
              y1={tick.y1}
              x2={tick.x2}
              y2={tick.y2}
              stroke="currentColor"
              strokeWidth={tick.isCardinal ? 1.05 : 0.8}
              strokeOpacity={tick.isCardinal ? 0.9 : 0.55}
            />
          ))}
        </motion.g>

        {/* Inner fine gear ring rotating CCW */}
        <motion.g
          style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
          animate={motionOn ? { rotate: -360 } : { rotate: 0 }}
          transition={
            motionOn
              ? { duration: 8, repeat: Infinity, ease: 'linear' }
              : { duration: 0 }
          }
        >
          <circle cx="22" cy="22" r="14" fill="none" stroke="none" />
          <circle
            cx="22"
            cy="22"
            r="12.2"
            stroke="currentColor"
            strokeWidth="0.9"
            strokeDasharray="2.5 2.3"
            strokeOpacity="0.78"
          />
          <circle
            cx="22"
            cy="22"
            r="8.8"
            stroke="currentColor"
            strokeWidth="0.75"
            strokeOpacity="0.45"
          />
        </motion.g>

        {/* Oscillating fine brass clock needle */}
        <motion.g
          style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
          animate={motionOn ? { rotate: [-18, 18, -18] } : { rotate: 0 }}
          transition={
            motionOn
              ? { duration: 2.6, repeat: Infinity, ease: 'easeInOut' }
              : { duration: 0 }
          }
        >
          <circle cx="22" cy="22" r="14" fill="none" stroke="none" />
          <line
            x1="22"
            y1="9.5"
            x2="22"
            y2="25.5"
            stroke="#8E3B36"
            strokeWidth="1"
            strokeLinecap="round"
          />
          <polygon points="22,8 23.4,10.5 20.6,10.5" fill="#8E3B36" />
        </motion.g>

        <circle
          cx="22"
          cy="22"
          r="2"
          fill="var(--bg-elevated)"
          stroke="currentColor"
          strokeWidth="1"
        />
      </svg>

      {label ? (
        <span className="font-manuscript text-xs tracking-wide text-[var(--ink-muted)]">
          {label}
        </span>
      ) : null}

      <div className="relative h-[1.5px] w-24 overflow-hidden bg-[var(--line)]/65">
        <span
          aria-hidden="true"
          className="grimoire-indeterminate-sweep absolute inset-y-0 left-0 w-2/5 bg-[var(--brass)]"
        />
      </div>
    </motion.div>
  )
}
