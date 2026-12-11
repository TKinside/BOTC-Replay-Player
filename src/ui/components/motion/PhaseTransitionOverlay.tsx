import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { MOTION_EASE, motionExitTransition } from '../../lib/motionPrefs'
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

function PhaseStampIcon({ isToDay }: { isToDay: boolean }) {
  if (isToDay) {
    return (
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
    )
  }
  return (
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
  )
}

/**
 * Compact, non-blocking bottom-right copperplate corner stamp shown only when
 * advancing into a newly created Night or Day phase. Never covers the screen.
 */
export function PhaseTransitionOverlay({
  transition,
  onComplete,
}: PhaseTransitionOverlayProps) {
  const { t } = useLocale()
  const motionOn = useMotionEnabled()
  const activeId = motionOn ? transition?.id : undefined

  useEffect(() => {
    if (activeId === undefined) return
    const timer = window.setTimeout(
      () => onComplete(activeId),
      Math.round(NARRATIVE_DURATION.phaseTransition * 1000),
    )
    return () => window.clearTimeout(timer)
  }, [activeId, onComplete])

  if (!motionOn || typeof document === 'undefined') {
    return null
  }

  const isToDay = transition?.direction === 'to-day'

  return createPortal(
    <div
      aria-hidden="true"
      className="pointer-events-none fixed right-6 bottom-6 z-[55] select-none"
    >
      <AnimatePresence>
        {transition && (
          <motion.div
            key="phase-stamp-shell"
            data-testid="phase-transition-overlay"
            data-direction={transition.direction}
            initial={{ opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{
              opacity: 0,
              y: -4,
              scale: 0.99,
              transition: motionExitTransition(
                motionOn,
                NARRATIVE_DURATION.phaseStampExit,
              ),
            }}
            transition={{
              duration: NARRATIVE_DURATION.phaseStampEnter,
              ease: MOTION_EASE,
            }}
            className={`grimoire-sheet flex items-center gap-2 overflow-hidden border-l-2 px-3 py-1.5 text-xs font-medium text-[var(--ink)] shadow-[0_6px_18px_-8px_rgb(43_36_29_/_0.18)] transition-colors duration-200 ${
              isToDay ? 'border-l-[#9C7A3C]' : 'border-l-[#35536B]'
            }`}
          >
            <AnimatePresence mode="popLayout" initial={false}>
              <motion.span
                key={transition.id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{
                  opacity: 0,
                  y: -4,
                  transition: motionExitTransition(motionOn, 0.12),
                }}
                transition={{ duration: 0.16, ease: MOTION_EASE }}
                className="inline-flex items-center gap-2 whitespace-nowrap"
              >
                <PhaseStampIcon isToDay={isToDay} />
                <span className="font-manuscript whitespace-nowrap">
                  {transition.label} · {t(isToDay ? 'editor:phaseOverlay.dawn' : 'editor:phaseOverlay.night')}
                </span>
              </motion.span>
            </AnimatePresence>
          </motion.div>
        )}
      </AnimatePresence>
    </div>,
    document.body,
  )
}
