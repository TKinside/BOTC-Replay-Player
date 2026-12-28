import { useEffect, useRef, useState, type CSSProperties, type MutableRefObject } from 'react'
import { motion } from 'motion/react'
import { useTranslation } from 'react-i18next'
import {
  OPENING_FAST_EXIT_DURATION_MS,
  canEnterFromOpening,
  isOpeningEnterKey,
  resolveOpeningCutDelayMs,
  resolveOpeningReadyDelayMs,
  type OpeningBeat,
  type OpeningPhase,
} from '../../lib/openingIntro'
import { DRAFTING_VIEWBOX } from '../../lib/clocktowerGeometry'
import {
  DraftingNodesLayer,
  PaperSpecklesLayer,
  RotatingDraftingArcs,
  SlenderBigBenBlueprint,
  StaticDraftingGrid,
} from './OpeningClocktowerLayers'
import '../../styles/openingPopUp.css'

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1]
const EASE_OUT_SMOOTH: [number, number, number, number] = [0.22, 1, 0.36, 1]

interface OpeningClocktowerProps {
  /** Timeline multiplier: 1 on desktop (~1.5s), 0.85 on narrow viewports. */
  timeScale: number
  /** Invoked once after the click-or-key exit animation finishes. */
  onDone: () => void
}

function useOpeningGateEffects(
  timeScale: number,
  phaseRef: MutableRefObject<OpeningPhase>,
  setPhase: (next: OpeningPhase) => void,
  setBeat: (next: OpeningBeat) => void,
  onDone: () => void,
) {
  useEffect(() => {
    const prevHtmlOverflow = document.documentElement.style.overflow
    const prevBodyOverflow = document.body.style.overflow
    document.documentElement.style.overflow = 'hidden'
    document.body.style.overflow = 'hidden'

    const doneRef = { current: false }
    let exitTimer: number | null = null
    let listenersDetached = false
    let overflowRestored = false

    const restoreOverflow = () => {
      if (overflowRestored) return
      overflowRestored = true
      document.documentElement.style.overflow = prevHtmlOverflow
      document.body.style.overflow = prevBodyOverflow
    }

    const cutTimer = window.setTimeout(() => {
      if (phaseRef.current === 'playing') {
        setBeat('title')
      }
    }, resolveOpeningCutDelayMs(timeScale))

    const readyTimer = window.setTimeout(() => {
      if (phaseRef.current === 'playing') {
        phaseRef.current = 'ready'
        setPhase('ready')
      }
    }, resolveOpeningReadyDelayMs(timeScale))

    const onPointerDown = (e: Event) => {
      if (!canEnterFromOpening(phaseRef.current)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      enterSite()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (!canEnterFromOpening(phaseRef.current)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (isOpeningEnterKey(e.key)) enterSite()
    }
    const onWheel = (e: Event) => {
      if (!canEnterFromOpening(phaseRef.current)) return
      e.preventDefault()
      e.stopImmediatePropagation()
    }

    const detachGateListeners = () => {
      if (listenersDetached) return
      listenersDetached = true
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('wheel', onWheel, true)
    }

    const enterSite = () => {
      if (!canEnterFromOpening(phaseRef.current) || doneRef.current) return
      phaseRef.current = 'exiting'
      // Immediately release input capture & scroll lock so clicks pass through during exit fade.
      detachGateListeners()
      restoreOverflow()
      setPhase('exiting')
      window.clearTimeout(cutTimer)
      window.clearTimeout(readyTimer)
      exitTimer = window.setTimeout(() => {
        if (doneRef.current) return
        doneRef.current = true
        onDone()
      }, OPENING_FAST_EXIT_DURATION_MS)
    }

    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('wheel', onWheel, { capture: true, passive: false })

    return () => {
      restoreOverflow()
      detachGateListeners()
      window.clearTimeout(cutTimer)
      window.clearTimeout(readyTimer)
      if (exitTimer !== null) window.clearTimeout(exitTimer)
    }
  }, [onDone, phaseRef, setBeat, setPhase, timeScale])
}

function CornerDraftingMarks() {
  const corners = [
    'M 22 42 V 22 H 42',
    'M 958 22 H 978 V 42',
    'M 22 658 V 678 H 42',
    'M 958 678 H 978 V 658',
  ]
  return (
    <svg
      className="op-tarot-frame"
      viewBox="0 0 1000 700"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <rect
        className="op-frame-outer"
        x="16"
        y="16"
        width="968"
        height="668"
        rx="1"
        fill="none"
        stroke="#9C7A3C"
        strokeOpacity="0.34"
        strokeWidth="0.9"
        vectorEffect="non-scaling-stroke"
      />
      {corners.map((d, i) => (
        <path
          key={i}
          className="op-frame-corner"
          d={d}
          fill="none"
          stroke="#2B241D"
          strokeOpacity="0.58"
          strokeWidth="1.1"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  )
}

/** 1px copperplate front cover geometric compass / clock-dial emblem + corner crosshairs. */
function CoverBlueprintGlyph() {
  const cx = 136
  const cy = 112
  const ticks = Array.from({ length: 12 }, (_, idx) => {
    const rad = (idx * 30 * Math.PI) / 180
    const isCardinal = idx % 3 === 0
    const r1 = isCardinal ? 42 : 45
    const r2 = 50
    return {
      idx,
      x1: Number((cx + Math.sin(rad) * r1).toFixed(2)),
      y1: Number((cy - Math.cos(rad) * r1).toFixed(2)),
      x2: Number((cx + Math.sin(rad) * r2).toFixed(2)),
      y2: Number((cy - Math.cos(rad) * r2).toFixed(2)),
      isCardinal,
    }
  })

  const crosshairs = [
    { x: 26, y: 20 },
    { x: 242, y: 20 },
    { x: 26, y: 200 },
    { x: 242, y: 200 },
  ] as const

  return (
    <svg
      className="popup-cover-glyph-svg"
      viewBox="0 0 260 220"
      fill="none"
      aria-hidden="true"
    >
      {/* Subtle architectural registration crosshairs (+) */}
      {crosshairs.map((pt, i) => (
        <g key={i} stroke="#2B241D" strokeOpacity="0.48" strokeWidth="0.75">
          <line x1={pt.x - 4.5} y1={pt.y} x2={pt.x + 4.5} y2={pt.y} />
          <line x1={pt.x} y1={pt.y - 4.5} x2={pt.x} y2={pt.y + 4.5} />
        </g>
      ))}

      {/* Fine orthographic center datum axes */}
      <line x1={cx} y1="30" x2={cx} y2="190" stroke="#9C7A3C" strokeOpacity="0.32" strokeWidth="0.7" />
      <line x1="56" y1={cy} x2="216" y2={cy} stroke="#9C7A3C" strokeOpacity="0.32" strokeWidth="0.7" />

      {/* Concentric 1px compass & clock-dial circles */}
      <circle cx={cx} cy={cy} r="58" stroke="#9C7A3C" strokeOpacity="0.42" strokeWidth="0.7" strokeDasharray="2 4" />
      <circle cx={cx} cy={cy} r="50" stroke="#2B241D" strokeOpacity="0.72" strokeWidth="0.9" />
      <circle cx={cx} cy={cy} r="36" stroke="#9C7A3C" strokeOpacity="0.58" strokeWidth="0.75" />
      <circle cx={cx} cy={cy} r="14" stroke="#2B241D" strokeOpacity="0.45" strokeWidth="0.7" />

      {ticks.map((tk) => (
        <line
          key={tk.idx}
          x1={tk.x1}
          y1={tk.y1}
          x2={tk.x2}
          y2={tk.y2}
          stroke={tk.idx === 0 ? '#8E3B36' : '#2B241D'}
          strokeOpacity={tk.isCardinal ? 0.78 : 0.42}
          strokeWidth={tk.isCardinal ? 0.95 : 0.65}
        />
      ))}

      {/* Minimalist 4-point compass needle & midnight marker */}
      <polygon
        points={`${cx},${cy - 32} ${cx + 3},${cy} ${cx},${cy + 24} ${cx - 3},${cy}`}
        stroke="#2B241D"
        strokeOpacity="0.72"
        strokeWidth="0.8"
      />
      <circle cx={cx} cy={cy} r="2.2" fill="#8E3B36" fillOpacity="0.82" />

      {/* Crisp Roman numeral XII above dial */}
      <text
        x={cx}
        y="46"
        textAnchor="middle"
        fill="#2B241D"
        fillOpacity="0.76"
        fontFamily="var(--font-serif)"
        fontSize="11"
        letterSpacing="2.4"
      >
        XII
      </text>
    </svg>
  )
}

/** Left open page architectural etching: crosshairs, moon/solar phase diagram, Roman marks & spine quarter-arcs. */
function LeftPageGeometricEtching() {
  const spineTicks = Array.from({ length: 13 }, (_, idx) => {
    const angleDeg = -72 + idx * 12
    const rad = (angleDeg * Math.PI) / 180
    const isMajor = idx % 3 === 0
    const r1 = isMajor ? 110 : 114
    const r2 = 120
    return {
      idx,
      x1: Number((260 - Math.cos(rad) * r1).toFixed(2)),
      y1: Number((110 + Math.sin(rad) * r1).toFixed(2)),
      x2: Number((260 - Math.cos(rad) * r2).toFixed(2)),
      y2: Number((110 + Math.sin(rad) * r2).toFixed(2)),
      isMajor,
    }
  })

  const crosshairs = [
    { x: 24, y: 20 },
    { x: 240, y: 20 },
    { x: 24, y: 200 },
    { x: 240, y: 200 },
  ] as const

  return (
    <svg
      className="popup-page-svg"
      viewBox="0 0 260 220"
      fill="none"
      aria-hidden="true"
    >
      {/* Inner 1px drafting border */}
      <rect
        x="14"
        y="12"
        width="234"
        height="196"
        stroke="#9C7A3C"
        strokeOpacity="0.4"
        strokeWidth="0.75"
      />

      {/* Corner registration crosshairs */}
      {crosshairs.map((pt, i) => (
        <g key={i} stroke="#2B241D" strokeOpacity="0.45" strokeWidth="0.7">
          <line x1={pt.x - 4} y1={pt.y} x2={pt.x + 4} y2={pt.y} />
          <line x1={pt.x} y1={pt.y - 4} x2={pt.x} y2={pt.y + 4} />
        </g>
      ))}

      {/* Subtle quarter-arcs radiating leftward from center spine crease (x = 260) */}
      <path d="M 260 32 A 78 78 0 0 0 260 188" stroke="#9C7A3C" strokeOpacity="0.42" strokeWidth="0.75" />
      <path d="M 260 4 A 106 106 0 0 0 260 216" stroke="#2B241D" strokeOpacity="0.34" strokeWidth="0.7" strokeDasharray="3 4" />
      <line x1="126" y1="110" x2="260" y2="110" stroke="#9C7A3C" strokeOpacity="0.35" strokeWidth="0.7" />
      {spineTicks.map((tk) => (
        <line
          key={tk.idx}
          x1={tk.x1}
          y1={tk.y1}
          x2={tk.x2}
          y2={tk.y2}
          stroke={tk.isMajor ? '#2B241D' : '#9C7A3C'}
          strokeOpacity={tk.isMajor ? 0.48 : 0.36}
          strokeWidth={tk.isMajor ? 0.85 : 0.65}
        />
      ))}

      {/* Minimalist crescent-moon & solar-circle phase diagram */}
      <g transform="translate(88, 110)">
        <line x1="0" y1="-56" x2="0" y2="56" stroke="#2B241D" strokeOpacity="0.34" strokeWidth="0.7" />
        <line x1="-56" y1="0" x2="56" y2="0" stroke="#2B241D" strokeOpacity="0.34" strokeWidth="0.7" />
        <circle cx="0" cy="0" r="44" stroke="#9C7A3C" strokeOpacity="0.48" strokeWidth="0.8" />
        <circle cx="0" cy="0" r="28" stroke="#2B241D" strokeOpacity="0.42" strokeWidth="0.75" strokeDasharray="2 3" />

        {/* Solar circle (upper) */}
        <circle cx="0" cy="-12" r="9.5" stroke="#9C7A3C" strokeOpacity="0.62" strokeWidth="0.85" />
        <circle cx="0" cy="-12" r="2.2" fill="#9C7A3C" fillOpacity="0.58" />

        {/* Lunar crescent (lower) */}
        <path
          d="M 4 8 A 9.5 9.5 0 1 0 4 24 A 7 7 0 1 1 4 8 Z"
          stroke="#2B241D"
          strokeOpacity="0.54"
          strokeWidth="0.8"
          fill="#2B241D"
          fillOpacity="0.1"
        />

        {/* Cardinal Roman compass marks (I · III · VI · IX) */}
        <text x="0" y="-47" textAnchor="middle" fill="#2B241D" fillOpacity="0.54" fontFamily="var(--font-serif)" fontSize="8" letterSpacing="1">
          I
        </text>
        <text x="51" y="3" textAnchor="middle" fill="#2B241D" fillOpacity="0.54" fontFamily="var(--font-serif)" fontSize="8" letterSpacing="0.8">
          III
        </text>
        <text x="0" y="55" textAnchor="middle" fill="#2B241D" fillOpacity="0.54" fontFamily="var(--font-serif)" fontSize="8" letterSpacing="0.8">
          VI
        </text>
        <text x="-51" y="3" textAnchor="middle" fill="#2B241D" fillOpacity="0.54" fontFamily="var(--font-serif)" fontSize="8" letterSpacing="0.8">
          IX
        </text>
      </g>
    </svg>
  )
}

/** Right open page architectural etching: spine-emanating astrolabe rings, radial drafting rays & lower scale bar. */
function RightPageGeometricEtching() {
  const rays = [-42, -21, 0, 21, 42] as const
  const scaleTicks = Array.from({ length: 13 }, (_, idx) => ({
    idx,
    x: 42 + idx * 14,
    isMajor: idx % 4 === 0,
  }))
  const crosshairs = [
    { x: 20, y: 20 },
    { x: 236, y: 20 },
    { x: 20, y: 200 },
    { x: 236, y: 200 },
  ] as const

  return (
    <svg
      className="popup-page-svg"
      viewBox="0 0 260 220"
      fill="none"
      aria-hidden="true"
    >
      {/* Inner 1px drafting border */}
      <rect
        x="12"
        y="12"
        width="234"
        height="196"
        stroke="#9C7A3C"
        strokeOpacity="0.4"
        strokeWidth="0.75"
      />

      {/* Mirrored corner registration crosshairs */}
      {crosshairs.map((pt, i) => (
        <g key={i} stroke="#2B241D" strokeOpacity="0.45" strokeWidth="0.7">
          <line x1={pt.x - 4} y1={pt.y} x2={pt.x + 4} y2={pt.y} />
          <line x1={pt.x} y1={pt.y - 4} x2={pt.x} y2={pt.y + 4} />
        </g>
      ))}

      {/* Concentric astrolabe rings radiating directly from the left spine crease (x = 0, y = 110) */}
      <path d="M 0 64 A 46 46 0 0 1 0 156" stroke="#2B241D" strokeOpacity="0.38" strokeWidth="0.8" />
      <path d="M 0 32 A 78 78 0 0 1 0 188" stroke="#9C7A3C" strokeOpacity="0.48" strokeWidth="0.8" />
      <path d="M 0 4 A 106 106 0 0 1 0 216" stroke="#2B241D" strokeOpacity="0.34" strokeWidth="0.7" strokeDasharray="3 4" />
      <path d="M 0 -34 A 144 144 0 0 1 138 152" stroke="#9C7A3C" strokeOpacity="0.36" strokeWidth="0.75" />

      {/* Fine radial drafting rays from spine center */}
      {rays.map((deg) => {
        const rad = (deg * Math.PI) / 180
        const x2 = Number((Math.cos(rad) * 184).toFixed(2))
        const y2 = Number((110 + Math.sin(rad) * 184).toFixed(2))
        return (
          <line
            key={deg}
            x1="0"
            y1="110"
            x2={x2}
            y2={y2}
            stroke={deg === 0 ? '#2B241D' : '#9C7A3C'}
            strokeOpacity={deg === 0 ? 0.38 : 0.34}
            strokeWidth="0.7"
          />
        )
      })}

      {/* Small orbital intersection nodes */}
      <circle cx="78" cy="110" r="2.6" fill="#F6F1E5" stroke="#2B241D" strokeOpacity="0.54" strokeWidth="0.8" />
      <polygon points="106,107 109,110 106,113 103,110" fill="#8E3B36" fillOpacity="0.58" />
      <circle cx="130" cy="60" r="2.2" fill="#9C7A3C" fillOpacity="0.52" />

      {/* Delicate lower architectural drafting scale bar */}
      <g>
        <line x1="42" y1="186" x2="210" y2="186" stroke="#2B241D" strokeOpacity="0.46" strokeWidth="0.8" />
        {scaleTicks.map((tk) => (
          <line
            key={tk.idx}
            x1={tk.x}
            y1={tk.isMajor ? 181 : 183}
            x2={tk.x}
            y2="186"
            stroke="#2B241D"
            strokeOpacity={tk.isMajor ? 0.52 : 0.36}
            strokeWidth={tk.isMajor ? 0.85 : 0.65}
          />
        ))}
      </g>
    </svg>
  )
}

function FlatDraftingFolioPedestal({ timeScale }: { timeScale: number }) {
  return (
    <div className="popup-book-anchor">
      <motion.div
        className="popup-book-rig"
        initial={{
          x: '0%',
          y: 40,
          rotateX: 24,
          rotateY: -10,
          scale: 0.96,
        }}
        animate={{
          x: '50%',
          y: 148,
          rotateX: 64,
          rotateY: 0,
          scale: 1,
        }}
        transition={{
          duration: 0.55 * timeScale,
          ease: EASE_OUT_EXPO,
        }}
      >
        <div className="popup-book-shadow" />

        {/* Right half 16px cuboid slab (world z = 0..16px) */}
        <div className="popup-right-block">
          <div className="popup-right-board" />
          <div className="popup-wall-bottom" />
          <div className="popup-wall-right" />
          <div className="popup-wall-top" />
          <div className="popup-wall-spine" />
          <div className="popup-right-page">
            <RightPageGeometricEtching />
          </div>
        </div>

        {/* Left hinged 16px cuboid slab pivoting around spine at world z = 16.5px */}
        <motion.div
          className="popup-left-flap"
          initial={{ rotateY: 0, z: 16.5 }}
          animate={{ rotateY: -180, z: 16.5 }}
          transition={{
            duration: 0.49 * timeScale,
            delay: 0.06 * timeScale,
            ease: EASE_OUT_EXPO,
          }}
        >
          <div className="popup-left-board-back" />
          <div className="popup-wall-bottom" />
          <div className="popup-wall-right" />
          <div className="popup-wall-top" />
          <div className="popup-wall-spine" />

          <div className="popup-left-cover-board">
            <div className="popup-cover-spine-rule" />
            <div className="popup-cover-hairline" />
            <CoverBlueprintGlyph />
          </div>

          <div className="popup-left-inner-page">
            <LeftPageGeometricEtching />
          </div>
        </motion.div>

        {/* Structural 16px spine cap joining left & right front page-edge walls */}
        <div className="popup-spine-cap-wrap">
          <motion.div
            className="popup-spine-cap"
            initial={{ opacity: 0, scaleX: 0.4 }}
            animate={{ opacity: 1, scaleX: 1 }}
            transition={{
              duration: 0.24 * timeScale,
              delay: 0.24 * timeScale,
              ease: EASE_OUT_SMOOTH,
            }}
          />
        </div>
      </motion.div>
    </div>
  )
}

/**
 * Architectural minimalist copperplate pop-up opening gate.
 * Beat 1 (0.00-0.55s): matte vellum 1px blueprint folio opens (-180deg) and lays
 *   flat onto the horizontal isometric drafting plane (rotateX 24 -> 64deg),
 *   revealing minimalist geometric etchings across both pages in the lower third.
 * Beat 2 (0.40-1.12s): slender 1px Big Ben blueprint, astrolabe rings, and twin
 *   meshing mini gears extrude vertically out of the center spine crease via GPU
 *   clip-path reveal + upward lift with a grounded plinth shadow on the pages.
 * Beat 3 (1.08-1.50s): minimalist serif title & brass diamond divider settle
 *   cleanly below the flattened book pedestal with a quiet enter/skip cue.
 * Interruptible immediately at any moment via click, Enter, Space, or Escape.
 */
export function OpeningClocktower({ timeScale, onDone }: OpeningClocktowerProps) {
  const { t, i18n } = useTranslation('common')
  const [phase, setPhase] = useState<OpeningPhase>('playing')
  const [beat, setBeat] = useState<OpeningBeat>('tower')
  const phaseRef = useRef<OpeningPhase>('playing')

  useEffect(() => {
    phaseRef.current = phase
  }, [phase])

  useOpeningGateEffects(timeScale, phaseRef, setPhase, setBeat, onDone)

  const isExiting = phase === 'exiting'
  const style = {
    '--op-k': String(timeScale),
    ...(isExiting
      ? {
          pointerEvents: 'none',
          transition: `opacity ${OPENING_FAST_EXIT_DURATION_MS}ms cubic-bezier(0.4, 0, 1, 1)`,
        }
      : null),
  } as CSSProperties
  const stageExitStyle: CSSProperties | undefined = isExiting
    ? {
        transition: `transform ${OPENING_FAST_EXIT_DURATION_MS}ms cubic-bezier(0.4, 0, 1, 1), opacity ${OPENING_FAST_EXIT_DURATION_MS}ms cubic-bezier(0.4, 0, 1, 1)`,
      }
    : undefined
  const stateClass =
    isExiting ? ' is-exiting' : phase === 'ready' ? ' is-ready' : ''
  const dimmed = beat === 'title'
  const enterCue = i18n.language.startsWith('en')
    ? 'Click anywhere or press Esc to enter'
    : '点击任意处或按 Esc 进入'

  return (
    <div
      className={`botc-opening popup-opening${stateClass}`}
      style={style}
      data-testid="opening-overlay"
      data-opening-phase={phase}
      data-opening-beat={beat}
      aria-hidden="true"
    >
      <div className="op-paper-grain" />
      <CornerDraftingMarks />

      <div className="popup-stage" style={stageExitStyle}>
        <FlatDraftingFolioPedestal timeScale={timeScale} />

        {/* Subtle foundation contact shadow on the open pages right at Big Ben's plinth */}
        <motion.div
          className="popup-plinth-shadow"
          initial={{ opacity: 0, scaleX: 0.45 }}
          animate={{ opacity: 1, scaleX: 1 }}
          transition={{
            duration: 0.56 * timeScale,
            delay: 0.42 * timeScale,
            ease: EASE_OUT_EXPO,
          }}
        />

        {/* Big Ben blueprint rising vertically out of the spine crease via crisp clip-path extrusion */}
        <div className="popup-tower-anchor">
          <motion.div
            className="popup-tower-plane"
            initial={{
              clipPath: 'inset(100% 0% 0% 0%)',
              y: 32,
              opacity: 0.92,
            }}
            animate={{
              clipPath: 'inset(0% 0% 0% 0%)',
              y: 0,
              opacity: 1,
            }}
            transition={{
              duration: 0.72 * timeScale,
              delay: 0.4 * timeScale,
              ease: EASE_OUT_EXPO,
            }}
          >
            {/* Subtle warm golden glow blooming behind the clock dial */}
            <motion.div
              className="popup-dial-glow"
              initial={{ opacity: 0, scale: 0.75 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{
                duration: 0.48 * timeScale,
                delay: 0.96 * timeScale,
                ease: EASE_OUT_SMOOTH,
              }}
            />

            <svg
              className="op-tower-svg"
              data-testid="opening-clocktower-svg"
              viewBox={`0 0 ${DRAFTING_VIEWBOX.width} ${DRAFTING_VIEWBOX.height}`}
              aria-hidden="true"
            >
              <PaperSpecklesLayer />
              <StaticDraftingGrid />
              <RotatingDraftingArcs timeScale={timeScale} dimmed={dimmed} />
              <SlenderBigBenBlueprint timeScale={timeScale} dimmed={dimmed} />
              <DraftingNodesLayer timeScale={timeScale} dimmed={dimmed} />
            </svg>
          </motion.div>
        </div>

        {beat === 'title' ? (
          <div className="op-title-band-anchor">
            <motion.div
              className="op-title-band"
              data-testid="opening-title-band"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{
                duration: 0.34 * timeScale,
                ease: EASE_OUT_SMOOTH,
              }}
            >
              <div className="op-title-band-line" aria-hidden="true">
                <span className="op-band-diamond" />
                <span className="op-band-rule" />
                <span className="op-band-diamond" />
              </div>
              <h2 className="op-title font-manuscript">{t('app.shortTitle')}</h2>
              <p className="op-subtitle">{t('app.openingSubtitle')}</p>
              <div className="op-title-band-line" aria-hidden="true">
                <span className="op-band-diamond is-brass" />
                <span className="op-band-rule" />
                <span className="op-band-diamond is-brass" />
              </div>
            </motion.div>
          </div>
        ) : null}
      </div>

      <p className="op-enter-cue" data-testid="opening-enter-cue">
        {enterCue}
      </p>
    </div>
  )
}
