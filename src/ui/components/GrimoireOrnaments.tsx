/**
 * Restrained Clocktower, Celestial Astrolabe, and Tarot Geometric SVG ornaments
 * shared across the single-theme Storyteller's Vellum Grimoire UI.
 */

import { useEffect, useRef, type ReactNode, type RefObject } from 'react'
import {
  animate,
  motion,
  useMotionTemplate,
  useMotionValue,
  useSpring,
  useTransform,
  type MotionValue,
} from 'motion/react'
import wingAstrolabeUrl from '@/assets/images/bg-wing-astrolabe.webp'
import wingClocktowerUrl from '@/assets/images/bg-wing-clocktower.webp'
import { useAmbientRuntime } from '../hooks/useAmbientRuntime'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { useWingPointer } from '../hooks/useWingPointer'
import {
  MOTION_EASE,
  MOTION_EASE_IN,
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

const ASTROLABE_TICK_ANGLES = Array.from({ length: 24 }, (_, idx) => idx * 15)
const WING_BREATH_PERIOD_S = 18
const LENS_SPRING = { stiffness: 260, damping: 32, mass: 0.6 } as const
const LENS_RADIUS_PX = 160

function useBreathClock(running: boolean): MotionValue<number> {
  const clock = useMotionValue(0)
  const lastTsRef = useRef<number | null>(null)

  useEffect(() => {
    if (!running) {
      lastTsRef.current = null
      return
    }
    let rafId = 0
    const tick = (now: number) => {
      if (lastTsRef.current !== null) {
        const dt = Math.min(0.05, Math.max(0, (now - lastTsRef.current) / 1000))
        clock.set(clock.get() + dt)
      }
      lastTsRef.current = now
      rafId = window.requestAnimationFrame(tick)
    }
    rafId = window.requestAnimationFrame(tick)
    return () => {
      window.cancelAnimationFrame(rafId)
      lastTsRef.current = null
    }
  }, [running, clock])

  return clock
}

/**
 * Symmetrical folio-book margin etchings tucked beside the centered sheet:
 * - Left wing: sepia Gothic clocktower spire & lunar phases + faint meridian guide.
 * - Right wing: classical armillary sphere astrolabe + 1px slow vector cursor arc.
 * Breathes in 18s anti-phase (lunar vs solar) on spacious desktops, lights a 160px
 * candle lens under fine pointers, and dims silently on `/matches/*` routes.
 */
export function WideMarginConstellations({
  dimmed = false,
}: {
  dimmed?: boolean
}) {
  const flags = useAmbientRuntime()
  const motionOn = useMotionEnabled()
  const leftRef = useRef<HTMLDivElement | null>(null)
  const rightRef = useRef<HTMLDivElement | null>(null)
  const breathT = useBreathClock(flags.runConstellations && !dimmed)
  const dimMix = useMotionValue(dimmed ? 1 : 0)
  const pointer = useWingPointer(leftRef, rightRef, motionOn)

  useEffect(() => {
    const ctrl = animate(dimMix, dimmed ? 1 : 0, {
      duration: motionOn ? 0.3 : 0,
      ease: MOTION_EASE,
    })
    return () => ctrl.stop()
  }, [dimmed, dimMix, motionOn])

  return (
    <div
      data-testid="wide-margin-constellations"
      data-constellations-active={flags.runConstellations ? 'true' : 'false'}
      data-dimmed={dimmed ? 'true' : 'false'}
      aria-hidden="true"
      className="pointer-events-none fixed inset-y-0 left-0 right-0 z-0 hidden overflow-hidden select-none xl:block"
    >
      <EtchingWing
        ref={leftRef}
        side="left"
        imageUrl={wingClocktowerUrl}
        dimmed={dimmed}
        breathT={breathT}
        dimMix={dimMix}
        phase={0}
        lensActive={pointer.side === 'left'}
        pointerX={pointer.leftX}
        pointerY={pointer.leftY}
      >
        <svg
          className="absolute inset-y-0 left-4 h-full w-16 text-[#7d6847] opacity-65"
          fill="none"
          preserveAspectRatio="none"
          viewBox="0 0 64 880"
        >
          <line
            x1="28"
            y1="32"
            x2="28"
            y2="848"
            stroke="currentColor"
            strokeWidth="0.7"
            strokeDasharray="3 5"
          />
        </svg>
      </EtchingWing>
      <EtchingWing
        ref={rightRef}
        side="right"
        imageUrl={wingAstrolabeUrl}
        dimmed={dimmed}
        breathT={breathT}
        dimMix={dimMix}
        phase={Math.PI}
        lensActive={pointer.side === 'right'}
        pointerX={pointer.rightX}
        pointerY={pointer.rightY}
      >
        <AstrolabeCursorOverlay
          active={flags.runConstellations}
          boostTrigger={pointer.side === 'right' && !dimmed}
        />
      </EtchingWing>
    </div>
  )
}

interface EtchingWingProps {
  ref?: RefObject<HTMLDivElement | null>
  side: 'left' | 'right'
  imageUrl: string
  dimmed: boolean
  breathT: MotionValue<number>
  dimMix: MotionValue<number>
  phase: number
  lensActive: boolean
  pointerX: MotionValue<number>
  pointerY: MotionValue<number>
  children?: ReactNode
}

function EtchingWing({
  ref,
  side,
  imageUrl,
  dimmed,
  breathT,
  dimMix,
  phase,
  lensActive,
  pointerX,
  pointerY,
  children,
}: EtchingWingProps) {
  const baseOpacity = useTransform([breathT, dimMix], ([t, m]: number[]) => {
    const breath =
      0.24 + 0.04 * Math.sin((2 * Math.PI * t) / WING_BREATH_PERIOD_S + phase)
    return breath + (0.11 - breath) * m
  })

  return (
    <div
      ref={ref}
      data-side={side}
      className={`pointer-events-none absolute top-0 bottom-0 w-[max(9rem,calc((100vw-80rem)/2+7rem))] max-w-[30rem] overflow-hidden 2xl:w-[max(9rem,calc((100vw-90rem)/2+7rem))] ${
        side === 'left' ? 'left-0' : 'right-0'
      }`}
    >
      <motion.div
        data-testid={`wing-etching-base-${side}`}
        className="grimoire-wing-etching"
        data-side={side}
        style={{
          backgroundImage: `url(${imageUrl})`,
          opacity: baseOpacity,
        }}
      />
      <WingCandleLens
        side={side}
        imageUrl={imageUrl}
        dimmed={dimmed}
        active={lensActive}
        pointerX={pointerX}
        pointerY={pointerY}
      />
      <motion.div
        className="pointer-events-none absolute inset-0"
        style={{ opacity: baseOpacity }}
      >
        {children}
      </motion.div>
    </div>
  )
}

function WingCandleLens({
  side,
  imageUrl,
  dimmed,
  active,
  pointerX,
  pointerY,
}: {
  side: 'left' | 'right'
  imageUrl: string
  dimmed: boolean
  active: boolean
  pointerX: MotionValue<number>
  pointerY: MotionValue<number>
}) {
  const sx = useSpring(pointerX, LENS_SPRING)
  const sy = useSpring(pointerY, LENS_SPRING)
  const prevActiveRef = useRef(false)

  useEffect(() => {
    const wasActive = prevActiveRef.current
    prevActiveRef.current = active
    if (active && !wasActive) {
      sx.jump(pointerX.get())
      sy.jump(pointerY.get())
    }
  }, [active, pointerX, pointerY, sx, sy])

  const horizDeg = side === 'left' ? '90deg' : '270deg'
  const maskImage = useMotionTemplate`radial-gradient(circle ${LENS_RADIUS_PX}px at ${sx}px ${sy}px, #000 0%, rgb(0 0 0 / 0.55) 45%, transparent 100%), linear-gradient(${horizDeg}, #000 0%, #000 58%, transparent 100%), linear-gradient(180deg, transparent 0%, #000 12%, #000 86%, transparent 100%)`
  const strength = dimmed ? 0.22 : 0.44

  return (
    <motion.div
      data-testid={`wing-candle-lens-${side}`}
      data-side={side}
      className="grimoire-wing-lens"
      initial={false}
      animate={{ opacity: active ? strength : 0 }}
      transition={
        active
          ? { duration: 0.22, ease: MOTION_EASE }
          : { duration: 0.16, ease: MOTION_EASE_IN }
      }
      style={{
        backgroundImage: `url(${imageUrl})`,
        maskImage,
        WebkitMaskImage: maskImage,
      }}
    />
  )
}

function useHoverBoost(active: boolean, trigger: boolean): MotionValue<number> {
  const boost = useMotionValue(0)
  const prevTriggerRef = useRef(false)

  useEffect(() => {
    const prev = prevTriggerRef.current
    prevTriggerRef.current = trigger
    if (!prev && trigger && active) {
      animate(boost, boost.get() + 180, {
        duration: 1.2,
        ease: MOTION_EASE_OUT_EXPO,
      })
    }
  }, [active, boost, trigger])

  return boost
}

function AstrolabeCursorOverlay({
  active,
  boostTrigger,
}: {
  active: boolean
  boostTrigger: boolean
}) {
  const rot = useMotionValue(0)
  const boost = useHoverBoost(active, boostTrigger)
  const total = useTransform([rot, boost], ([a, b]: number[]) => a + b)

  useEffect(() => {
    if (!active) return
    const ctrl = animate(rot, rot.get() + 360, {
      duration: 240,
      repeat: Infinity,
      ease: 'linear',
    })
    return () => ctrl.stop()
  }, [active, rot])

  return (
    <svg
      data-testid="astrolabe-cursor-overlay"
      className="pointer-events-none absolute right-[12%] top-[27%] aspect-square w-[min(18rem,60%)] text-[#7d6847]"
      fill="none"
      viewBox="0 0 200 200"
    >
      <circle
        cx="100"
        cy="100"
        r="88"
        stroke="currentColor"
        strokeWidth="0.7"
        strokeDasharray="3 4"
        strokeOpacity="0.45"
      />
      {ASTROLABE_TICK_ANGLES.map((deg) => (
        <line
          key={deg}
          x1="100"
          y1="12"
          x2="100"
          y2="17"
          stroke="currentColor"
          strokeWidth="0.65"
          strokeOpacity="0.45"
          transform={`rotate(${deg} 100 100)`}
        />
      ))}
      <motion.g
        data-testid="astrolabe-cursor-hand"
        style={{
          rotate: total,
          transformBox: 'fill-box',
          transformOrigin: 'center',
        }}
      >
        <circle cx="100" cy="100" r="90" fill="none" stroke="none" />
        <path
          d="M 100 12 A 88 88 0 0 1 144 23.8"
          stroke="var(--brass)"
          strokeWidth="1.15"
          strokeOpacity="0.85"
        />
        <path
          d="M 144 20.8 L 147 23.8 L 144 26.8 L 141 23.8 Z"
          fill="var(--brass)"
          fillOpacity="0.85"
        />
      </motion.g>
    </svg>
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
