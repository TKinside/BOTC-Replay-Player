/**
 * Restrained Clocktower, Celestial Astrolabe, and Tarot Geometric SVG ornaments
 * shared across the single-theme Storyteller's Vellum Grimoire UI.
 */

import { useEffect } from 'react'
import { animate, motion, useMotionValue } from 'motion/react'
import { useAmbientRuntime } from '../hooks/useAmbientRuntime'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import {
  MOTION_EASE_OUT_EXPO,
  MOTION_SPRINGS,
  motionSpring,
} from '../lib/motionPrefs'

export function TarotCornerBrackets({
  inset = 'inset-1.5',
  ornate = false,
  className = '',
}: {
  inset?: string
  /** Larger corner diamond-and-arch brackets for main stage panels. */
  ornate?: boolean
  className?: string
}) {
  const arm = ornate ? 'w-3.5 h-3.5' : 'w-2.5 h-2.5'
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none absolute ${inset} z-0 rounded-[3px] border border-[var(--line-ornament)]/30 ${className}`}
    >
      <span
        className={`absolute -top-px -left-px ${arm} border-t border-l border-[var(--line-ornament)]`}
      />
      <span
        className={`absolute -top-px -right-px ${arm} border-t border-r border-[var(--line-ornament)]`}
      />
      <span
        className={`absolute -bottom-px -left-px ${arm} border-b border-l border-[var(--line-ornament)]`}
      />
      <span
        className={`absolute -bottom-px -right-px ${arm} border-b border-r border-[var(--line-ornament)]`}
      />
      {ornate && (
        <>
          <span className="absolute top-1 left-1 size-1 rotate-45 bg-[var(--line-ornament)]/75" />
          <span className="absolute top-1 right-1 size-1 rotate-45 bg-[var(--line-ornament)]/75" />
          <span className="absolute bottom-1 left-1 size-1 rotate-45 bg-[var(--line-ornament)]/75" />
          <span className="absolute bottom-1 right-1 size-1 rotate-45 bg-[var(--line-ornament)]/75" />
        </>
      )}
    </div>
  )
}

export function StarDiamondDivider({ className = '' }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`flex items-center gap-3 ${className}`}
    >
      <div className="h-px flex-1 bg-gradient-to-r from-transparent via-[var(--line-ornament)]/55 to-[var(--line-ornament)]/75" />
      <svg
        className="size-3 shrink-0 text-[var(--brass)]/70"
        fill="currentColor"
        viewBox="0 0 16 16"
      >
        <path d="M8 1L9.6 6.4L15 8L9.6 9.6L8 15L6.4 9.6L1 8L6.4 6.4Z" />
      </svg>
      <div className="h-px flex-1 bg-gradient-to-l from-transparent via-[var(--line-ornament)]/55 to-[var(--line-ornament)]/75" />
    </div>
  )
}

export function ClocktowerArcWatermark({
  className = '',
  compact = false,
}: {
  className?: string
  compact?: boolean
}) {
  return (
    <svg
      aria-hidden="true"
      className={`pointer-events-none select-none text-[var(--brass)] ${
        compact ? 'opacity-[0.07]' : 'opacity-[0.11]'
      } ${className}`}
      fill="none"
      viewBox="0 0 120 120"
    >
      <circle
        cx="60"
        cy="60"
        r="52"
        stroke="currentColor"
        strokeWidth="1"
        strokeDasharray="3 4"
      />
      <circle cx="60" cy="60" r="42" stroke="currentColor" strokeWidth="1.2" />
      <circle cx="60" cy="60" r="28" stroke="currentColor" strokeWidth="0.7" />
      <line x1="60" y1="6" x2="60" y2="114" stroke="currentColor" strokeWidth="0.6" />
      <line x1="6" y1="60" x2="114" y2="60" stroke="currentColor" strokeWidth="0.6" />
      <line x1="23" y1="23" x2="97" y2="97" stroke="currentColor" strokeWidth="0.5" strokeDasharray="2 3" />
      <line x1="97" y1="23" x2="23" y2="97" stroke="currentColor" strokeWidth="0.5" strokeDasharray="2 3" />
      <path d="M60 18L63 28L60 32L57 28Z" fill="currentColor" fillOpacity="0.65" />
      <circle cx="60" cy="60" r="3.5" fill="currentColor" fillOpacity="0.65" />
    </svg>
  )
}

/**
 * Default medieval clocktower-and-astrolabe emblem inside the Round Table crystal ball
 * when a script has no custom logo URL (or the external logo fails to load).
 */
export function DefaultScriptEmblem({
  className = 'size-8 text-[var(--crystal)]',
}: {
  className?: string
}) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      viewBox="0 0 48 48"
    >
      <circle cx="24" cy="24" r="20" stroke="currentColor" strokeWidth="1.2" strokeOpacity="0.7" />
      <circle
        cx="24"
        cy="24"
        r="16"
        stroke="currentColor"
        strokeWidth="0.8"
        strokeDasharray="2 2.5"
        strokeOpacity="0.65"
      />
      {/* Clocktower hands at midnight/11 */}
      <line x1="24" y1="24" x2="24" y2="12" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <line x1="24" y1="24" x2="17" y2="17" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
      {/* Cardinal ticks */}
      <line x1="24" y1="4" x2="24" y2="7" stroke="currentColor" strokeWidth="1.1" />
      <line x1="44" y1="24" x2="41" y2="24" stroke="currentColor" strokeWidth="1.1" />
      <line x1="24" y1="44" x2="24" y2="41" stroke="currentColor" strokeWidth="1.1" />
      <line x1="4" y1="24" x2="7" y2="24" stroke="currentColor" strokeWidth="1.1" />
      <circle cx="24" cy="24" r="2.2" fill="currentColor" />
    </svg>
  )
}

/**
 * Symmetrical classical celestial constellation star-charts tucked into wide-desktop
 * outer margins (`>= 1536px` / `2xl` wings and `xl` edges) so 2560px displays feel balanced.
 */
export function WideMarginConstellations() {
  const flags = useAmbientRuntime()

  return (
    <div
      data-testid="wide-margin-constellations"
      data-constellations-active={flags.runConstellations ? 'true' : 'false'}
      aria-hidden="true"
      className="pointer-events-none fixed inset-y-0 left-0 right-0 z-0 hidden overflow-hidden select-none min-[1480px]:block"
    >
      <ConstellationWing side="left" active={flags.runConstellations} />
      <ConstellationWing side="right" active={flags.runConstellations} />
    </div>
  )
}

function ConstellationWing({
  side,
  active,
}: {
  side: 'left' | 'right'
  active: boolean
}) {
  const isRight = side === 'right'
  const upperRot = useMotionValue(0)
  const lowerRot = useMotionValue(0)

  useEffect(() => {
    if (!active) return
    const ctrlUpper = animate(upperRot, upperRot.get() + 360, {
      duration: 220,
      repeat: Infinity,
      ease: 'linear',
    })
    const ctrlLower = animate(lowerRot, lowerRot.get() - 360, {
      duration: 260,
      repeat: Infinity,
      ease: 'linear',
    })
    return () => {
      ctrlUpper.stop()
      ctrlLower.stop()
    }
  }, [active, upperRot, lowerRot])

  const twinkleAnim = (duration: number, delay: number) =>
    active
      ? {
          animate: { opacity: [1, 0.35, 1] },
          transition: {
            duration,
            delay,
            repeat: Infinity,
            ease: 'easeInOut' as const,
          },
        }
      : {
          animate: { opacity: 1 },
          transition: { duration: 0.25 },
        }

  return (
    <div
      className={`absolute top-12 bottom-8 flex w-[calc((100vw-80rem)/2)] max-w-[26rem] overflow-hidden 2xl:w-[calc((100vw-90rem)/2)] items-center justify-center text-[#7d6847] opacity-[0.17] ${
        isRight ? 'right-0' : 'left-0'
      }`}
    >
      <svg
        className={`h-[86vh] w-full ${isRight ? '-scale-x-100' : ''}`}
        fill="none"
        preserveAspectRatio="xMidYMid slice"
        viewBox="0 0 260 880"
      >
        {/* Outer vertical celestial meridian & faint ecliptic arcs */}
        <line x1="36" y1="24" x2="36" y2="856" stroke="currentColor" strokeWidth="0.7" strokeDasharray="3 5" />
        <path d="M-40 240 A 240 240 0 0 1 200 440 A 240 240 0 0 1 -40 640" stroke="currentColor" strokeWidth="0.8" strokeDasharray="4 5" />

        {/* Upper Constellation: Clocktower Crown (pivoted locally at 132, 180) */}
        <g transform="translate(132 180)">
          <motion.g style={{ rotate: upperRot }}>
            <g transform="translate(-132 -180)">
              <circle cx="132" cy="180" r="76" stroke="currentColor" strokeWidth="0.65" strokeDasharray="2 4" />
              <path
                d="M72 132 L114 96 L168 112 L196 164 L152 214 L96 198 Z M114 96 L132 152 L168 112 M132 152 L152 214"
                stroke="currentColor"
                strokeWidth="0.9"
              />
              <motion.circle cx="72" cy="132" r="2.6" fill="currentColor" {...twinkleAnim(4.6, 0.2)} />
              <motion.circle cx="114" cy="96" r="3.2" fill="currentColor" {...twinkleAnim(5.8, 1.4)} />
              <circle cx="168" cy="112" r="2.4" fill="currentColor" />
              <motion.circle cx="196" cy="164" r="3" fill="currentColor" {...twinkleAnim(5.1, 2.3)} />
              <circle cx="152" cy="214" r="2.5" fill="currentColor" />
              <circle cx="96" cy="198" r="2.2" fill="currentColor" />
              <motion.path
                d="M132 145 L134 150 L139 152 L134 154 L132 159 L130 154 L125 152 L130 150 Z"
                fill="currentColor"
                {...twinkleAnim(4.2, 0.8)}
              />
            </g>
          </motion.g>
        </g>

        {/* Mid Crescent & Meridian Pointer */}
        <path
          d="M112 418 A 14 14 0 1 0 112 446 A 10 10 0 1 1 112 418 Z"
          fill="currentColor"
          fillOpacity="0.65"
        />
        <path
          d="M66 378 L112 432 L176 410 L212 456"
          stroke="currentColor"
          strokeWidth="0.8"
          strokeDasharray="2 3"
        />
        <circle cx="66" cy="378" r="2" fill="currentColor" />
        <circle cx="176" cy="410" r="2.4" fill="currentColor" />
        <circle cx="212" cy="456" r="2.8" fill="currentColor" />

        {/* Lower Constellation: Astrolabe Scales (pivoted locally at 136, 680) */}
        <g transform="translate(136 680)">
          <motion.g style={{ rotate: lowerRot }}>
            <g transform="translate(-136 -680)">
              <circle cx="136" cy="680" r="88" stroke="currentColor" strokeWidth="0.65" strokeDasharray="2 4" />
              <path
                d="M64 646 L112 612 L174 634 L208 688 L158 738 L94 720 L64 646 M112 612 L136 680 L158 738"
                stroke="currentColor"
                strokeWidth="0.9"
              />
              <motion.circle cx="64" cy="646" r="2.4" fill="currentColor" {...twinkleAnim(6.2, 0.6)} />
              <circle cx="112" cy="612" r="3.2" fill="currentColor" />
              <motion.circle cx="174" cy="634" r="2.6" fill="currentColor" {...twinkleAnim(4.9, 1.9)} />
              <circle cx="208" cy="688" r="2.8" fill="currentColor" />
              <motion.circle cx="158" cy="738" r="3" fill="currentColor" {...twinkleAnim(6.6, 2.8)} />
              <circle cx="94" cy="720" r="2.2" fill="currentColor" />
              <motion.path
                d="M136 673 L138 678 L143 680 L138 682 L136 687 L134 682 L129 680 L134 678 Z"
                fill="currentColor"
                {...twinkleAnim(4.4, 1.1)}
              />
            </g>
          </motion.g>
        </g>

        {/* Scattered background micro-stars */}
        <circle cx="52" cy="276" r="1.4" fill="currentColor" />
        <circle cx="188" cy="296" r="1.5" fill="currentColor" />
        <circle cx="92" cy="512" r="1.6" fill="currentColor" />
        <circle cx="192" cy="548" r="1.3" fill="currentColor" />
        <circle cx="76" cy="792" r="1.5" fill="currentColor" />
        <circle cx="182" cy="804" r="1.7" fill="currentColor" />
      </svg>
    </div>
  )
}

/**
 * Miniature 1px copperplate Big Ben clock-dial & slender spire crest for the
 * shared AppShell masthead, echoing the opening blueprint aesthetic.
 */
export function DraftingClocktowerCrest({
  className = 'size-7 text-[var(--ink)]',
  hovered = false,
}: {
  className?: string
  hovered?: boolean
}) {
  const motionOn = useMotionEnabled()
  return (
    <svg
      aria-hidden="true"
      className={`pointer-events-none shrink-0 select-none ${className}`}
      fill="none"
      viewBox="0 0 28 28"
    >
      {/* Outer calibrated dial rings */}
      <circle cx="14" cy="15.5" r="10.2" stroke="currentColor" strokeWidth="0.75" strokeOpacity="0.45" />
      <circle cx="14" cy="15.5" r="7.2" stroke="var(--brass)" strokeWidth="0.85" strokeOpacity="0.75" />
      {/* Slender spire crown */}
      <path d="M14 1.5 L15.8 6 L12.2 6 Z" stroke="currentColor" strokeWidth="0.75" strokeOpacity="0.8" />
      <line x1="14" y1="0.8" x2="14" y2="15.5" stroke="currentColor" strokeWidth="0.6" strokeOpacity="0.32" />
      {/* Horizontal and diagonal drafting axes */}
      <line x1="2.2" y1="15.5" x2="25.8" y2="15.5" stroke="currentColor" strokeWidth="0.55" strokeOpacity="0.28" />
      <line x1="6.8" y1="8.3" x2="21.2" y2="22.7" stroke="var(--brass)" strokeWidth="0.5" strokeOpacity="0.35" />
      <line x1="21.2" y1="8.3" x2="6.8" y2="22.7" stroke="var(--brass)" strokeWidth="0.5" strokeOpacity="0.35" />
      {/* Cardinal tick marks */}
      <line x1="14" y1="7" x2="14" y2="9.4" stroke="var(--accent)" strokeWidth="0.9" />
      <line x1="14" y1="21.6" x2="14" y2="24" stroke="currentColor" strokeWidth="0.75" strokeOpacity="0.7" />
      <line x1="5.5" y1="15.5" x2="7.9" y2="15.5" stroke="currentColor" strokeWidth="0.75" strokeOpacity="0.7" />
      <line x1="20.1" y1="15.5" x2="22.5" y2="15.5" stroke="currentColor" strokeWidth="0.75" strokeOpacity="0.7" />
      {/* Clock hands pivoted cleanly around dial center (14, 15.5) */}
      <g transform="translate(14 15.5)">
        <motion.g
          initial={false}
          animate={{ rotate: hovered && motionOn ? 30 : 0 }}
          transition={motionSpring(motionOn, MOTION_SPRINGS.mechanical)}
        >
          <g transform="translate(-14 -15.5)">
            <line x1="14" y1="15.5" x2="14" y2="10.8" stroke="currentColor" strokeWidth="1" strokeLinecap="round" />
          </g>
        </motion.g>
        <motion.g
          initial={false}
          animate={{ rotate: hovered && motionOn ? 8 : 0 }}
          transition={motionSpring(motionOn, MOTION_SPRINGS.mechanical)}
        >
          <g transform="translate(-14 -15.5)">
            <line x1="14" y1="15.5" x2="17.8" y2="13.8" stroke="var(--accent)" strokeWidth="1" strokeLinecap="round" />
          </g>
        </motion.g>
      </g>
      <polygon points="14,13.9 15.6,15.5 14,17.1 12.4,15.5" fill="var(--accent)" />
    </svg>
  )
}

/**
 * Crisp 1px architectural drafting rule with center diamond fiducial & tick stops.
 */
export function DraftingRuleDivider({
  className = '',
}: {
  className?: string
}) {
  const motionOn = useMotionEnabled()
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none flex items-center gap-2 ${className}`}
    >
      <span className="h-2.5 w-px bg-[var(--line-ornament)]/75" />
      <motion.div
        initial={motionOn ? { scaleX: 0, opacity: 0.35 } : false}
        animate={{ scaleX: 1, opacity: 1 }}
        transition={{
          duration: motionOn ? 0.32 : 0,
          ease: MOTION_EASE_OUT_EXPO,
        }}
        style={{ transformOrigin: 'right center' }}
        className="h-px flex-1 bg-[var(--line)]"
      />
      <span className="h-1.5 w-px bg-[var(--brass)]/65" />
      <motion.span
        initial={motionOn ? { scale: 0.5, opacity: 0 } : false}
        animate={{ scale: 1, opacity: 1 }}
        transition={{
          duration: motionOn ? 0.22 : 0,
          ease: MOTION_EASE_OUT_EXPO,
        }}
        className="size-1.5 rotate-45 bg-[var(--brass)]/80"
      />
      <span className="h-1.5 w-px bg-[var(--brass)]/65" />
      <motion.div
        initial={motionOn ? { scaleX: 0, opacity: 0.35 } : false}
        animate={{ scaleX: 1, opacity: 1 }}
        transition={{
          duration: motionOn ? 0.32 : 0,
          ease: MOTION_EASE_OUT_EXPO,
        }}
        style={{ transformOrigin: 'left center' }}
        className="h-px flex-1 bg-[var(--line)]"
      />
      <span className="h-2.5 w-px bg-[var(--line-ornament)]/75" />
    </div>
  )
}
