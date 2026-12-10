import { useEffect, useRef, useState, type CSSProperties, type MutableRefObject } from 'react'
import { motion } from 'motion/react'
import {
  OPENING_EXIT_DURATION_MS,
  canEnterFromOpening,
  isOpeningEnterKey,
  resolveOpeningReadyDelayMs,
  type OpeningPhase,
} from '../../lib/openingIntro'
import { OPENING_DUST_MOTES, TOWER_VIEWBOX } from '../../lib/clocktowerGeometry'
import {
  ArchitectureLayer,
  ClockFaceLayer,
  ClocktowerDefs,
  MechanicalGearsLayer,
  MoonlightSweepOverlay,
} from './OpeningClocktowerLayers'

interface OpeningClocktowerProps {
  /** Timeline multiplier: 1 on desktop (~1.05s), 0.85 on narrow viewports. */
  timeScale: number
  /** Invoked once after the click-to-enter exit animation finishes. */
  onDone: () => void
}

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

function AtmosphereBackdrop() {
  return (
    <>
      <div className="op-paper-grain" />
      <div className="op-backlight" />
      <div className="op-motes" aria-hidden="true">
        {OPENING_DUST_MOTES.map((mote) => {
          const style = {
            left: `${mote.leftPct}%`,
            top: `${mote.topPct}%`,
            width: `${mote.sizePx}px`,
            height: `${mote.sizePx}px`,
            '--mote-dur': `${mote.durationSec}s`,
            '--mote-delay': `${mote.delaySec}s`,
            '--mote-dx': `${mote.driftX}px`,
            '--mote-dy': `${mote.driftY}px`,
          } as CSSProperties
          return (
            <span
              key={mote.id}
              className={`op-mote ${mote.tone === 'moon' ? 'op-mote-moon' : 'op-mote-brass'}`}
              style={style}
            />
          )
        })}
      </div>
      <CornerFrameOverlay />
    </>
  )
}

function CornerFrameOverlay() {
  const corners = [
    'M 22 44 V 22 H 44',
    'M 956 22 H 978 V 44',
    'M 22 656 V 678 H 44',
    'M 956 678 H 978 V 656',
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
        rx="2"
        fill="none"
        stroke="#9C7A3C"
        strokeOpacity="0.28"
        strokeWidth="1"
        vectorEffect="non-scaling-stroke"
      />
      {corners.map((d, i) => (
        <path
          key={i}
          className="op-frame-corner"
          d={d}
          fill="none"
          stroke="#C9A96E"
          strokeOpacity="0.62"
          strokeWidth="1.2"
          vectorEffect="non-scaling-stroke"
        />
      ))}
    </svg>
  )
}

/**
 * Full-screen nocturnal Gothic mechanical clocktower opening gate.
 * Unfolds across 4 layered horological strata over ~1.05s (unskippable while
 * unfolding, keeping page scroll locked), settles with meshing gears turning,
 * and fades out over 0.45s on click or Enter/Space to reveal the Grimoire app.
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
      <AtmosphereBackdrop />

      <div className="op-stage">
        <svg
          className="op-tower-svg"
          data-testid="opening-clocktower-svg"
          viewBox={`0 0 ${TOWER_VIEWBOX.width} ${TOWER_VIEWBOX.height}`}
          aria-hidden="true"
        >
          <ClocktowerDefs />
          <ArchitectureLayer />
          <MechanicalGearsLayer />
          <ClockFaceLayer timeScale={timeScale} />
          <MoonlightSweepOverlay />
        </svg>

        <motion.div
          className="op-title-block"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{
            duration: 0.34 * timeScale,
            delay: 0.7 * timeScale,
            ease: [0.22, 1, 0.36, 1],
          }}
        >
          <h2 className="op-title font-manuscript">《血染钟楼复盘器》</h2>
          <div className="op-rule" aria-hidden="true">
            <span className="op-rule-line" />
            <span className="op-rule-diamond" />
            <span className="op-rule-line" />
          </div>
          <p className="op-subtitle">RAVENSWOOD GRIMOIRE · BOTC REPLAY</p>
        </motion.div>
      </div>

      <p className="op-enter-cue" data-testid="opening-enter-cue">
        点击任意位置 · 翻开魔典
      </p>
    </div>
  )
}
