import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'motion/react'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { MOTION_EASE } from '../../lib/motionPrefs'
import {
  NARRATIVE_DURATION,
  type PhaseTransitionDirection,
} from '../../lib/narrativeMotion'

export interface PhaseTransitionState {
  id: number
  direction: PhaseTransitionDirection
  label: string
}

interface PhaseTransitionOverlayProps {
  transition: PhaseTransitionState | null
  onComplete: (id: number) => void
}

/**
 * Non-blocking diagonal atmospheric wash played on Night <-> Day switches.
 * Always pointer-events-none so typing, clicks, and shortcuts remain responsive.
 */
export function PhaseTransitionOverlay({
  transition,
  onComplete,
}: PhaseTransitionOverlayProps) {
  const motionOn = useMotionEnabled()
  const activeId = motionOn ? transition?.id : undefined

  // Safety timeout guarantees cleanup even if background tab throttling skips onAnimationComplete.
  useEffect(() => {
    if (activeId === undefined) return
    const timer = window.setTimeout(() => onComplete(activeId), 1050)
    return () => window.clearTimeout(timer)
  }, [activeId, onComplete])

  if (!motionOn || !transition || typeof document === 'undefined') {
    return null
  }

  const isToDay = transition.direction === 'to-day'
  const sweepGradient = isToDay
    ? 'linear-gradient(135deg, rgba(43, 30, 18, 0.16) 0%, rgba(156, 122, 60, 0.08) 44%, rgba(255, 250, 235, 0.22) 100%)'
    : 'linear-gradient(315deg, rgba(156, 122, 60, 0.08) 0%, rgba(53, 83, 107, 0.14) 52%, rgba(28, 34, 48, 0.18) 100%)'

  return createPortal(
    <div
      data-testid="phase-transition-overlay"
      data-direction={transition.direction}
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 z-[55] overflow-hidden select-none"
    >
      <motion.div
        key={`sweep-${transition.id}`}
        className="absolute -inset-[25%]"
        style={{ background: sweepGradient }}
        initial={{ opacity: 0, x: isToDay ? '-18%' : '18%', y: isToDay ? '-18%' : '18%' }}
        animate={{
          opacity: [0, 1, 1, 0],
          x: isToDay ? ['-18%', '0%', '10%', '18%'] : ['18%', '0%', '-10%', '-18%'],
          y: isToDay ? ['-18%', '0%', '10%', '18%'] : ['18%', '0%', '-10%', '-18%'],
        }}
        transition={{
          duration: NARRATIVE_DURATION.phaseTransition,
          times: [0, 0.24, 0.68, 1],
          ease: MOTION_EASE,
        }}
        onAnimationComplete={() => onComplete(transition.id)}
      />

      <motion.div
        key={`crest-${transition.id}`}
        className="absolute right-6 bottom-6 flex items-center gap-2 rounded-full border border-[var(--brass)]/70 bg-[var(--bg-elevated)]/94 px-3.5 py-1.5 text-xs font-medium text-[var(--ink)] shadow-md"
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: [0, 1, 1, 0], y: [10, 0, 0, -4] }}
        transition={{
          duration: NARRATIVE_DURATION.phaseTransition,
          times: [0, 0.24, 0.68, 1],
          ease: MOTION_EASE,
        }}
      >
        {isToDay ? (
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            className="shrink-0 text-[#9C7A3C]"
          >
            <circle cx="8" cy="8" r="3" stroke="currentColor" strokeWidth="1.4" />
            <path
              d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4"
              stroke="currentColor"
              strokeWidth="1.3"
              strokeLinecap="round"
            />
          </svg>
        ) : (
          <svg
            width="14"
            height="14"
            viewBox="0 0 16 16"
            fill="none"
            className="shrink-0 text-[#35536B]"
          >
            <path
              d="M11.8 10.6A5.2 5.2 0 0 1 5.4 4.2a5.2 5.2 0 1 0 6.4 6.4Z"
              fill="currentColor"
              fillOpacity="0.18"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinejoin="round"
            />
          </svg>
        )}
        <span className="font-manuscript">
          {transition.label} · {isToDay ? '晨晓' : '入夜'}
        </span>
      </motion.div>
    </div>,
    document.body,
  )
}
