import { useEffect, useRef, useState, type CSSProperties, type MutableRefObject } from 'react'
import {
  OPENING_EXIT_DURATION_MS,
  canEnterFromOpening,
  isOpeningEnterKey,
  resolveOpeningReadyDelayMs,
  type OpeningPhase,
} from '../../lib/openingIntro'

interface OpeningClocktowerProps {
  /** Timeline multiplier: 1 on desktop (2.8s), 0.78 on narrow viewports. */
  timeScale: number
  /** Invoked once after the click-to-enter exit animation finishes. */
  onDone: () => void
}

const INK = '#2E2720'
const INK_SOFT = '#6E6253'
const BRASS = '#9C7A3C'
const CARMINE = '#8E3B36'
const CRYSTAL = '#35536B'
const PAPER_FILL = '#F6F1E5'
const DIAL_FILL = '#FBF8F0'
const DESK = '#DFD6C3'

function useOpeningGateEffects(
  timeScale: number,
  phaseRef: MutableRefObject<OpeningPhase>,
  setPhase: (next: OpeningPhase) => void,
  onDone: () => void,
) {
  useEffect(() => {
    const prevHtmlOverflow = document.documentElement.style.overflow
    const prevBodyOverflow = document.body.style.overflow
    document.documentElement.style.overflow = 'hidden'
    document.body.style.overflow = 'hidden'

    const doneRef = { current: false }
    let exitTimer: number | null = null
    const readyTimer = window.setTimeout(() => {
      if (phaseRef.current === 'playing') {
        phaseRef.current = 'ready'
        setPhase('ready')
      }
    }, resolveOpeningReadyDelayMs(timeScale))

    const enterSite = () => {
      if (!canEnterFromOpening(phaseRef.current) || doneRef.current) return
      phaseRef.current = 'exiting'
      setPhase('exiting')
      exitTimer = window.setTimeout(() => {
        if (doneRef.current) return
        doneRef.current = true
        onDone()
      }, OPENING_EXIT_DURATION_MS)
    }

    const onPointerDown = (e: Event) => {
      e.preventDefault()
      e.stopImmediatePropagation()
      enterSite()
    }
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopImmediatePropagation()
      if (isOpeningEnterKey(e.key)) enterSite()
    }
    const onWheel = (e: Event) => {
      e.preventDefault()
      e.stopImmediatePropagation()
    }

    window.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('wheel', onWheel, { capture: true, passive: false })

    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow
      document.body.style.overflow = prevBodyOverflow
      window.clearTimeout(readyTimer)
      if (exitTimer !== null) window.clearTimeout(exitTimer)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('wheel', onWheel, true)
    }
  }, [onDone, phaseRef, setPhase, timeScale])
}

/**
 * Full-screen astrolabe, tarot and scrying-dial clocktower opening gate.
 * Plays ~2.8s without skipping (swallowing pointer/key/wheel input and locking
 * page scroll so shortcuts underneath cannot misfire), settles on a static
 * grimoire cover, and fades out smoothly over 0.45s on click (or Enter/Space).
 */
export function OpeningClocktower({ timeScale, onDone }: OpeningClocktowerProps) {
  const [phase, setPhase] = useState<OpeningPhase>('playing')
  const phaseRef = useRef<OpeningPhase>('playing')

  useEffect(() => {
    phaseRef.current = phase
  }, [phase])

  useOpeningGateEffects(timeScale, phaseRef, setPhase, onDone)

  const style = { '--op-k': String(timeScale) } as CSSProperties
  const stateClass =
    phase === 'exiting' ? ' is-exiting' : phase === 'ready' ? ' is-ready' : ''

  return (
    <div
      className={`botc-opening${stateClass}`}
      style={style}
      data-testid="opening-overlay"
      data-opening-phase={phase}
      aria-hidden="true"
    >
      <div className="op-paper-grain" />
      <TarotFrameOverlay />

      <div className="op-stage">
        <AstrolabeClocktowerSvg />
        <div className="op-title-block">
          <h2 className="op-title font-manuscript">《血染钟楼复盘器》</h2>
          <div className="op-rule" aria-hidden="true">
            <span className="op-rule-line" />
            <span className="op-rule-diamond" />
            <span className="op-rule-line" />
          </div>
          <p className="op-subtitle">RAVENSWOOD GRIMOIRE · BOTC REPLAY</p>
        </div>
      </div>

      <p className="op-enter-cue" data-testid="opening-enter-cue">
        点击任意位置 · 翻开魔典
      </p>
    </div>
  )
}

function TarotFrameOverlay() {
  const cornerMarks = [
    'M 20 36 L 20 20 L 36 20 M 25 25 L 29 21 L 33 25 L 29 29 Z',
    'M 964 20 L 980 20 L 980 36 M 967 25 L 971 21 L 975 25 L 971 29 Z',
    'M 20 664 L 20 680 L 36 680 M 25 675 L 29 671 L 33 675 L 29 679 Z',
    'M 964 680 L 980 680 L 980 664 M 967 675 L 971 671 L 975 675 L 971 679 Z',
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
        x="14"
        y="14"
        width="972"
        height="672"
        rx="2"
        fill="none"
        stroke={BRASS}
        strokeOpacity="0.45"
        strokeWidth="1"
        vectorEffect="non-scaling-stroke"
      />
      <rect
        className="op-frame-inner"
        x="20"
        y="20"
        width="960"
        height="660"
        rx="1"
        fill="none"
        stroke={INK}
        strokeOpacity="0.18"
        strokeWidth="0.8"
        vectorEffect="non-scaling-stroke"
      />
      {cornerMarks.map((d, i) => (
        <path
          key={i}
          className="op-frame-corner"
          d={d}
          fill="none"
          stroke={BRASS}
          strokeOpacity="0.7"
          strokeWidth="1"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  )
}

function AstrolabeClocktowerSvg() {
  return (
    <svg className="op-astrolabe" viewBox="0 0 420 420" aria-hidden="true">
      <defs>
        <clipPath id="botc-op-crystal-clip">
          <circle cx="210" cy="210" r="42" />
        </clipPath>
      </defs>

      <g className="op-focus-lock">
        <AstrolabeDraftingLayer />
        <ClocktowerArchitecture />
        <ScryingMidnightDial />
      </g>
    </svg>
  )
}

function AstrolabeDraftingLayer() {
  const hourTicks = Array.from({ length: 12 }, (_, idx) => idx * 30)
  const subTicks = Array.from({ length: 24 }, (_, idx) => idx * 15).filter(
    (deg) => deg % 30 !== 0,
  )

  return (
    <g className="op-drafting-layer">
      {/* Diagonal copperplate drafting axis & small solid nodes */}
      <line
        className="op-axis op-draw-axis"
        x1="56"
        y1="364"
        x2="364"
        y2="56"
        stroke={INK}
        strokeOpacity="0.45"
        strokeWidth="0.95"
      />
      <line
        className="op-axis op-draw-axis"
        x1="78"
        y1="114"
        x2="342"
        y2="306"
        stroke={BRASS}
        strokeOpacity="0.38"
        strokeWidth="0.75"
      />
      <circle className="op-node" cx="94" cy="326" r="2.6" fill={INK} />
      <circle className="op-node" cx="326" cy="94" r="2.6" fill={INK} />
      <circle className="op-node" cx="348" cy="72" r="1.8" fill={CARMINE} />
      <polygon className="op-node" points="72,344 76,348 72,352 68,348" fill={BRASS} />

      {/* Outer astrolabe ring & 12-seat zodiac ticks */}
      <circle
        className="op-ring-outer"
        cx="210"
        cy="210"
        r="178"
        fill="none"
        stroke={INK}
        strokeOpacity="0.52"
        strokeWidth="1"
      />
      <g className="op-ticks" stroke={INK} strokeOpacity="0.48">
        {hourTicks.map((deg) => (
          <line
            key={`h-${deg}`}
            x1="210"
            y1="32"
            x2="210"
            y2="40"
            strokeWidth="1.1"
            transform={`rotate(${deg} 210 210)`}
          />
        ))}
        {subTicks.map((deg) => (
          <line
            key={`s-${deg}`}
            x1="210"
            y1="32"
            x2="210"
            y2="36"
            strokeWidth="0.75"
            transform={`rotate(${deg} 210 210)`}
          />
        ))}
      </g>

      {/* Cardinal tarot diamond markers */}
      <g className="op-cardinals" fill={INK}>
        <polygon points="210,27 214,32 210,37 206,32" />
        <polygon points="393,210 388,214 383,210 388,206" />
        <polygon points="210,393 214,388 210,383 206,388" />
        <polygon points="27,210 32,214 37,210 32,206" />
      </g>

      {/* Middle brass orbit + clockwise sapphire partial arc */}
      <circle
        className="op-ring-mid"
        cx="210"
        cy="210"
        r="152"
        fill="none"
        stroke={BRASS}
        strokeOpacity="0.65"
        strokeWidth="0.95"
      />
      <g className="op-spin-cw">
        <path
          d="M 210 58 A 152 152 0 0 1 341.6 134"
          fill="none"
          stroke={CRYSTAL}
          strokeWidth="1.7"
          strokeLinecap="round"
        />
        <circle cx="210" cy="58" r="2.8" fill={CRYSTAL} />
        <circle cx="341.6" cy="134" r="2.2" fill={CRYSTAL} />
      </g>

      {/* Inner orbit + counter-clockwise brass partial arc */}
      <circle
        className="op-ring-inner"
        cx="210"
        cy="210"
        r="118"
        fill="none"
        stroke={INK}
        strokeOpacity="0.32"
        strokeWidth="0.85"
      />
      <g className="op-spin-ccw">
        <path
          d="M 108 269 A 118 118 0 0 0 250 321"
          fill="none"
          stroke={BRASS}
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <polygon points="108,265 112,269 108,273 104,269" fill={BRASS} />
        <circle cx="250" cy="321" r="2.2" fill={BRASS} />
      </g>

      {/* Celestial moon & compass star symbols on left/right astrolabe axes */}
      <g className="op-celestials">
        <path
          d="M 62 200 A 10 10 0 1 0 62 220 A 13 13 0 0 1 62 200 Z"
          fill={CARMINE}
          fillOpacity="0.88"
        />
        <circle cx="66" cy="210" r="1.4" fill={CARMINE} />
        <g stroke={CRYSTAL} strokeWidth="1" strokeLinecap="round">
          <line x1="360" y1="201" x2="360" y2="219" />
          <line x1="351" y1="210" x2="369" y2="210" />
          <line x1="354" y1="204" x2="366" y2="216" />
          <line x1="366" y1="204" x2="354" y2="216" />
        </g>
        <circle cx="360" cy="210" r="2" fill={DIAL_FILL} stroke={CRYSTAL} strokeWidth="0.9" />
      </g>
    </g>
  )
}

function ClocktowerArchitecture() {
  return (
    <g className="op-tower-arch">
      {/* Finial star & spire outline */}
      <line x1="210" y1="39" x2="210" y2="49" stroke={INK} strokeWidth="1.2" />
      <line x1="205.5" y1="43" x2="214.5" y2="43" stroke={INK} strokeWidth="1.1" />
      <polygon
        points="210,49 194,124 226,124"
        fill={PAPER_FILL}
        stroke={INK}
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      <line x1="210" y1="53" x2="210" y2="124" stroke={BRASS} strokeWidth="0.85" />
      <line x1="200" y1="98" x2="220" y2="98" stroke={INK} strokeOpacity="0.45" strokeWidth="0.8" />

      {/* Twin spire pinnacles */}
      <polygon points="187,98 183,124 191,124" fill={PAPER_FILL} stroke={INK} strokeWidth="1" />
      <polygon points="233,98 229,124 237,124" fill={PAPER_FILL} stroke={INK} strokeWidth="1" />

      {/* Belfry with twin lancet windows */}
      <rect x="184" y="124" width="52" height="32" fill={PAPER_FILL} stroke={INK} strokeWidth="1.2" />
      <path d="M 192 153 V 137 Q 192 129 199 127 Q 206 129 206 137 V 153 Z" fill={DESK} stroke={INK} strokeWidth="0.95" />
      <path d="M 214 153 V 137 Q 214 129 221 127 Q 228 129 228 137 V 153 Z" fill={DESK} stroke={INK} strokeWidth="0.95" />

      {/* Central housing framing the scrying dial */}
      <rect x="160" y="156" width="100" height="108" fill={PAPER_FILL} stroke={INK} strokeWidth="1.25" />
      <line x1="156" y1="156" x2="264" y2="156" stroke={INK} strokeWidth="1.35" />
      <line x1="156" y1="264" x2="264" y2="264" stroke={INK} strokeWidth="1.35" />
      {/* Corner brackets inside housing */}
      <g fill="none" stroke={BRASS} strokeWidth="0.9" strokeOpacity="0.8">
        <path d="M 164 168 V 160 H 172" />
        <path d="M 248 160 H 256 V 168" />
        <path d="M 164 252 V 260 H 172" />
        <path d="M 248 260 H 256 V 252" />
      </g>

      {/* Lower tower shaft, stepped buttresses & lancet door */}
      <rect x="176" y="264" width="68" height="96" fill={PAPER_FILL} stroke={INK} strokeWidth="1.2" />
      <polygon points="164,360 164,284 176,274 176,360" fill={PAPER_FILL} stroke={INK} strokeWidth="1.1" />
      <polygon points="256,360 256,284 244,274 244,360" fill={PAPER_FILL} stroke={INK} strokeWidth="1.1" />
      <path
        d="M 200 322 V 286 Q 200 274 210 270 Q 220 274 220 286 V 322 Z"
        fill={DESK}
        stroke={INK}
        strokeWidth="1"
      />
      <line x1="210" y1="272" x2="210" y2="322" stroke={INK} strokeWidth="0.85" />
      <path
        d="M 197 360 V 338 Q 197 328 210 325 Q 223 328 223 338 V 360 Z"
        fill={DESK}
        stroke={BRASS}
        strokeWidth="1.1"
      />
      <line x1="154" y1="360" x2="266" y2="360" stroke={INK} strokeWidth="1.4" />
      <line x1="146" y1="366" x2="274" y2="366" stroke={INK} strokeOpacity="0.65" strokeWidth="1" />
    </g>
  )
}

function ScryingMidnightDial() {
  const dialTicks = Array.from({ length: 12 }, (_, idx) => idx * 30)

  return (
    <g className="op-scrying-dial">
      {/* Subtle single calibration ring at midnight lock */}
      <circle
        className="op-lock-ring"
        cx="210"
        cy="210"
        r="46"
        fill="none"
        stroke={BRASS}
        strokeWidth="1.1"
        vectorEffect="non-scaling-stroke"
      />

      {/* Scrying orb / midnight dial face */}
      <circle cx="210" cy="210" r="46" fill={DIAL_FILL} stroke={BRASS} strokeWidth="1.8" />
      <circle cx="210" cy="210" r="42" fill="none" stroke={INK} strokeOpacity="0.35" strokeWidth="0.75" />

      {/* Delicate astrolabe meridian curves inside the crystal sphere */}
      <g clipPath="url(#botc-op-crystal-clip)" fill="none" stroke={CRYSTAL} strokeOpacity="0.28" strokeWidth="0.85">
        <ellipse cx="210" cy="210" rx="22" ry="42" />
        <ellipse cx="210" cy="210" rx="42" ry="18" />
        <circle cx="210" cy="210" r="24" strokeDasharray="2 3" />
      </g>

      {/* Hour ticks & top XII */}
      <g stroke={INK} strokeOpacity="0.75" strokeLinecap="round">
        {dialTicks.map((deg) => (
          <line
            key={deg}
            x1="210"
            y1="170"
            x2="210"
            y2={deg % 90 === 0 ? '176' : '173'}
            strokeWidth={deg % 90 === 0 ? '1.3' : '0.85'}
            transform={`rotate(${deg} 210 210)`}
          />
        ))}
      </g>
      <text
        x="210"
        y="185"
        textAnchor="middle"
        fill={INK_SOFT}
        fontSize="6.5"
        fontWeight="600"
        letterSpacing="0.6"
      >
        XII
      </text>

      {/* Mechanical clock hands rotating crisply to midnight */}
      <line
        className="op-hand op-hour"
        x1="210"
        y1="215"
        x2="210"
        y2="188"
        stroke={INK}
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <line
        className="op-hand op-minute"
        x1="210"
        y1="217"
        x2="210"
        y2="177"
        stroke={CARMINE}
        strokeWidth="1.6"
        strokeLinecap="round"
      />
      <circle cx="210" cy="210" r="2.6" fill={DIAL_FILL} stroke={BRASS} strokeWidth="1.4" />
    </g>
  )
}
