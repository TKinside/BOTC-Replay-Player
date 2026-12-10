import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react'
import { OPENING_DURATION_SEC } from '../../lib/openingIntro'

interface OpeningClocktowerProps {
  /** Timeline multiplier: 1 on desktop (3s), 0.75 on narrow viewports. */
  timeScale: number
  /** Invoked once when the overlay has fully faded out or was skipped. */
  onDone: () => void
}

/** Extra wall-clock margin before the safety timer force-finishes the overlay. */
const SAFETY_MARGIN_MS = 600

/**
 * Full-screen clocktower chime opening (CSS keyframes in `index.css`, `.botc-opening`).
 * Click, any key or wheel skips; the skipping input is swallowed so it never
 * reaches page shortcuts. Never blocks the app from loading underneath.
 */
export function OpeningClocktower({ timeScale, onDone }: OpeningClocktowerProps) {
  const [skipping, setSkipping] = useState(false)
  const doneRef = useRef(false)

  const finish = useCallback(() => {
    if (doneRef.current) return
    doneRef.current = true
    onDone()
  }, [onDone])

  useEffect(() => {
    const onSkip = (e: Event) => {
      e.preventDefault()
      e.stopImmediatePropagation()
      setSkipping(true)
    }
    window.addEventListener('keydown', onSkip, true)
    window.addEventListener('pointerdown', onSkip, true)
    window.addEventListener('wheel', onSkip, { capture: true, passive: false })
    const safetyTimer = window.setTimeout(
      finish,
      OPENING_DURATION_SEC * timeScale * 1000 + SAFETY_MARGIN_MS,
    )
    return () => {
      window.removeEventListener('keydown', onSkip, true)
      window.removeEventListener('pointerdown', onSkip, true)
      window.removeEventListener('wheel', onSkip, true)
      window.clearTimeout(safetyTimer)
    }
  }, [finish, timeScale])

  const style = { '--op-k': String(timeScale) } as CSSProperties

  return (
    <div
      className={`botc-opening${skipping ? ' is-skipping' : ''}`}
      style={style}
      data-testid="opening-overlay"
      aria-hidden="true"
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget && e.animationName === 'botc-op-out') {
          finish()
        }
      }}
    >
      <div className="op-vignette" />
      <div className="op-flash" />
      <div className="op-stage">
        <ClocktowerSvg />
        <div className="op-title font-manuscript">《血染钟楼复盘器》</div>
        <div className="op-subtitle">BOTC REPLAY PLAYER</div>
      </div>
      <div className="op-hint">点击或按任意键跳过</div>
    </div>
  )
}

const TOWER_INK = '#3A3128'
const DESK = '#DFD6C3'
const BRASS = '#9C7A3C'

function ClocktowerSvg() {
  return (
    <svg className="op-tower" viewBox="0 0 240 400" aria-hidden="true">
      <defs>
        <radialGradient id="botc-op-wave-fill" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#D6B26E" stopOpacity="0" />
          <stop offset="70%" stopColor="#D6B26E" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#D6B26E" stopOpacity="0" />
        </radialGradient>
      </defs>

      <circle className="op-wave" cx="120" cy="190" r="30" fill="url(#botc-op-wave-fill)" />
      <circle className="op-ripple op-r1" cx="120" cy="190" r="30" />
      <circle className="op-ripple op-r2" cx="120" cy="190" r="30" />
      <circle className="op-ripple op-r3" cx="120" cy="190" r="30" />
      <circle className="op-ripple op-r4" cx="120" cy="190" r="30" />

      <g className="op-jolt">
        <TowerMasonry />
        <TowerOpenings />
        <ClockFace />
      </g>
    </svg>
  )
}

/** Solid silhouette: spire, pinnacles, belfry, clock stage, shaft, buttresses and base. */
function TowerMasonry() {
  return (
    <>
      <g fill={TOWER_INK}>
        <circle cx="120" cy="9" r="3.2" />
        <rect x="119.2" y="0" width="1.6" height="9" />
        <rect x="115.5" y="3.4" width="9" height="1.4" />
        <polygon points="120,12 103,94 137,94" />
        <polygon points="96,70 92,98 100,98" />
        <polygon points="144,70 140,98 148,98" />
        <rect x="91" y="98" width="10" height="6" />
        <rect x="139" y="98" width="10" height="6" />
        <rect x="90" y="94" width="60" height="5" />
        <rect x="96" y="99" width="48" height="50" />
        <rect x="86" y="148" width="68" height="5" />
        <rect x="88" y="153" width="64" height="76" />
        <polygon points="84,124 80,153 88,153" />
        <polygon points="156,124 152,153 160,153" />
        <rect x="82" y="229" width="76" height="6" />
        <rect x="92" y="235" width="56" height="98" />
        <polygon points="80,333 80,262 86,252 92,252 92,333" />
        <polygon points="160,333 160,262 154,252 148,252 148,333" />
        <polygon points="74,333 74,300 80,292 80,333" />
        <polygon points="166,333 166,300 160,292 160,333" />
        <rect x="70" y="333" width="100" height="6" />
        <rect x="74" y="339" width="92" height="48" />
        <rect x="64" y="387" width="112" height="6" rx="1" />
        <rect x="58" y="393" width="124" height="5" rx="1" />
      </g>

      <g stroke={DESK} strokeOpacity="0.35" strokeWidth="0.8">
        <line x1="120" y1="18" x2="120" y2="92" />
        <line x1="108" y1="80" x2="132" y2="80" />
        <line x1="112" y1="62" x2="128" y2="62" />
      </g>
    </>
  )
}

/** Belfry louvres, cornice dentils, shaft lancet window and base door. */
function TowerOpenings() {
  return (
    <>
      <g fill={DESK}>
        <path d="M101 145 V117 Q101 106 108 102 Q115 106 115 117 V145 Z" />
        <path d="M125 145 V117 Q125 106 132 102 Q139 106 139 117 V145 Z" />
      </g>
      <g stroke={TOWER_INK} strokeWidth="1.4">
        {[122, 128, 134, 140].map((y) => (
          <g key={y}>
            <line x1="101" y1={y} x2="115" y2={y} />
            <line x1="125" y1={y} x2="139" y2={y} />
          </g>
        ))}
      </g>
      <g fill={DESK} fillOpacity="0.55">
        {[90, 97, 104, 111, 118, 125, 132, 139, 146].map((x) => (
          <rect key={x} x={x} y="149.5" width="3" height="2" />
        ))}
      </g>
      <path d="M110 318 V268 Q110 254 120 248 Q130 254 130 268 V318 Z" fill={DESK} />
      <g stroke={TOWER_INK} strokeWidth="1.6" fill="none">
        <line x1="120" y1="252" x2="120" y2="318" />
        <line x1="110" y1="286" x2="130" y2="286" />
      </g>
      <path d="M106 387 V362 Q106 348 120 344 Q134 348 134 362 V387 Z" fill={DESK} />
      <path d="M110 387 V363 Q110 352 120 349 Q130 352 130 363 V387 Z" fill="none" stroke={BRASS} strokeWidth="1" strokeOpacity="0.7" />
      <circle cx="126" cy="370" r="1.3" fill={TOWER_INK} />
    </>
  )
}

/** Clock dial with brass rings, ticks, spandrels, chime glow and animated hands. */
function ClockFace() {
  return (
    <>
      <circle className="op-face-glow" cx="120" cy="190" r="36" fill="#D6B26E" />
      <circle cx="120" cy="190" r="29.5" fill="none" stroke={BRASS} strokeWidth="2.4" />
      <circle cx="120" cy="190" r="26" fill="#F6F1E5" />
      <circle cx="120" cy="190" r="21" fill="none" stroke={BRASS} strokeWidth="0.6" strokeOpacity="0.7" />
      <g stroke={TOWER_INK} strokeLinecap="round">
        {[0, 30, 60].map((deg) => (
          <g
            key={deg}
            strokeWidth={deg === 0 ? 2 : 1}
            transform={deg === 0 ? undefined : `rotate(${deg} 120 190)`}
          >
            <line x1="120" y1="166" x2="120" y2={deg === 0 ? 171 : 169} />
            <line x1="144" y1="190" x2={deg === 0 ? 139 : 141} y2="190" />
            <line x1="120" y1="214" x2="120" y2={deg === 0 ? 209 : 211} />
            <line x1="96" y1="190" x2={deg === 0 ? 101 : 99} y2="190" />
          </g>
        ))}
      </g>
      <g fill={BRASS} fillOpacity="0.8">
        <path d="M92 158 h8 a10 10 0 0 0 -8 8 Z" />
        <path d="M148 158 h-8 a10 10 0 0 1 8 8 Z" />
        <path d="M92 224 h8 a10 10 0 0 1 -8 -8 Z" />
        <path d="M148 224 h-8 a10 10 0 0 0 8 -8 Z" />
      </g>
      <line className="op-hand op-hour" x1="120" y1="190" x2="120" y2="175" stroke={TOWER_INK} strokeWidth="3" strokeLinecap="round" />
      <line className="op-hand op-minute" x1="120" y1="190" x2="120" y2="168" stroke="#8E3B36" strokeWidth="2" strokeLinecap="round" />
      <circle cx="120" cy="190" r="2.6" fill={BRASS} />
    </>
  )
}
