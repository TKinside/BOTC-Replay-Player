import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import {
  MOTION_EASE,
  MOTION_EASE_OUT_EXPO,
  motionExitTransition,
} from '../../lib/motionPrefs'
import type { PhaseTransitionDirection } from '../../lib/narrativeMotion'

export interface PhaseTransitionState {
  id: number
  direction: PhaseTransitionDirection
  label: string
}

interface PhaseTransitionOverlayProps {
  transition: PhaseTransitionState | null
  onComplete: (id: number) => void
}

const PHASE_ARCH_DURATION_MS = 750

function CelestialArchGraphic({ isToDay }: { isToDay: boolean }) {
  const accent = isToDay ? '#9C7A3C' : '#35536B'
  return (
    <svg
      aria-hidden="true"
      width="104"
      height="36"
      viewBox="0 0 104 36"
      fill="none"
      className="shrink-0 overflow-hidden"
    >
      {/* Horizon line and 1px engraved semicircular arch */}
      <line
        x1="6"
        y1="32"
        x2="98"
        y2="32"
        stroke="var(--line-ornament)"
        strokeWidth="0.75"
        strokeOpacity="0.8"
      />
      <path
        d="M18 32 A34 34 0 0 1 86 32"
        stroke={accent}
        strokeWidth="0.85"
        strokeDasharray="2 2.5"
        strokeOpacity="0.6"
      />
      <line
        x1="52"
        y1="1.5"
        x2="52"
        y2="4.5"
        stroke={accent}
        strokeWidth="0.9"
        strokeOpacity="0.75"
      />

      {/* Counter-orbiting 180deg celestial track settling incoming emblem at zenith (52, 10) */}
      <motion.g
        style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
        initial={{ rotate: isToDay ? -180 : 180 }}
        animate={{ rotate: 0 }}
        transition={{ duration: 0.48, ease: MOTION_EASE_OUT_EXPO }}
      >
        {/* Symmetric invisible bounding circle centered at arch pivot (52, 32) */}
        <circle cx="52" cy="32" r="26" fill="none" stroke="none" />

        {/* Zenith emblem (incoming phase) */}
        {isToDay ? (
          <g transform="translate(52 10)" className="text-[#9C7A3C]">
            <circle cx="0" cy="0" r="3.4" stroke="currentColor" strokeWidth="1.2" />
            <path
              d="M0 -6.2v1.6M0 4.6v1.6M-6.2 0h1.6M4.6 0h1.6M-4.3 -4.3l1.1 1.1M3.2 3.2l1.1 1.1M4.3 -4.3l-1.1 1.1M-3.2 3.2l-1.1 1.1"
              stroke="currentColor"
              strokeWidth="1.05"
              strokeLinecap="round"
            />
          </g>
        ) : (
          <g transform="translate(52 10)" className="text-[#35536B]">
            <path
              d="M3.4 2.8A4.8 4.8 0 0 1 -2.8 -3.4a4.8 4.8 0 1 0 6.2 6.2Z"
              fill="currentColor"
              fillOpacity="0.18"
              stroke="currentColor"
              strokeWidth="1.2"
              strokeLinejoin="round"
            />
          </g>
        )}

        {/* Nadir emblem (departing phase, mirrored 180deg below pivot) */}
        {isToDay ? (
          <g transform="translate(52 54)" className="text-[#35536B]">
            <path
              d="M3.4 2.8A4.8 4.8 0 0 1 -2.8 -3.4a4.8 4.8 0 1 0 6.2 6.2Z"
              stroke="currentColor"
              strokeWidth="1.1"
            />
          </g>
        ) : (
          <g transform="translate(52 54)" className="text-[#9C7A3C]">
            <circle cx="0" cy="0" r="3.2" stroke="currentColor" strokeWidth="1.1" />
          </g>
        )}
      </motion.g>
    </svg>
  )
}

/**
 * Restrained top-center 1px copperplate celestial arch banner + ultra-subtle top-edge
 * twilight/dawn breath wash shown briefly when advancing into a newly created Night or Day phase.
 * Never blocks pointer input and stays fully interruptible on rapid phase clicks.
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
      PHASE_ARCH_DURATION_MS,
    )
    return () => window.clearTimeout(timer)
  }, [activeId, onComplete])

  if (!motionOn || typeof document === 'undefined') {
    return null
  }

  return createPortal(
    <>
      {/* Ultra-subtle 10% top-edge twilight / warm-dawn atmospheric breath wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-x-0 top-0 z-[54] h-24 select-none"
      >
        <AnimatePresence mode="popLayout">
          {transition ? (
            <motion.div
              key={`wash-${transition.id}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{
                opacity: 0,
                transition: motionExitTransition(motionOn, 0.16),
              }}
              transition={{ duration: 0.22, ease: MOTION_EASE }}
              className="absolute inset-0"
              style={{
                backgroundImage:
                  transition.direction === 'to-day'
                    ? 'radial-gradient(ellipse 68% 90% at 50% 0%, rgb(156 122 60 / 0.11), transparent 72%)'
                    : 'radial-gradient(ellipse 68% 90% at 50% 0%, rgb(53 83 107 / 0.12), transparent 72%)',
              }}
            />
          ) : null}
        </AnimatePresence>
      </div>

      {/* Top-center 1px copperplate celestial arch ruler */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed top-16 left-1/2 z-[55] -translate-x-1/2 select-none"
      >
        <AnimatePresence mode="popLayout">
          {transition ? (
            <motion.div
              key={transition.id}
              data-testid="phase-transition-overlay"
              data-direction={transition.direction}
              initial={{ opacity: 0, y: -8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{
                opacity: 0,
                y: -5,
                scale: 0.985,
                transition: motionExitTransition(motionOn, 0.15),
              }}
              transition={{ duration: 0.2, ease: MOTION_EASE }}
              style={{
                borderTopColor:
                  transition.direction === 'to-day' ? '#9C7A3C' : '#35536B',
              }}
              className="grimoire-sheet flex max-w-[300px] flex-col items-center gap-1 overflow-hidden border-t-2 px-4 pt-1.5 pb-2 text-center shadow-[0_8px_22px_-12px_rgb(43_36_29_/_0.22)]"
            >
              <CelestialArchGraphic isToDay={transition.direction === 'to-day'} />
              <span className="font-manuscript text-xs font-semibold tracking-wide whitespace-nowrap text-[var(--ink)]">
                {transition.label} ·{' '}
                {t(
                  transition.direction === 'to-day'
                    ? 'editor:phaseOverlay.dawn'
                    : 'editor:phaseOverlay.night',
                )}
              </span>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>
    </>,
    document.body,
  )
}
