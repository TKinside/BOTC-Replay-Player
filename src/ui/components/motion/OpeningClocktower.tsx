import { useEffect, useRef, useState, type CSSProperties, type MutableRefObject } from 'react'
import { motion } from 'motion/react'
import { useTranslation } from 'react-i18next'
import {
  OPENING_EXIT_DURATION_MS,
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

interface OpeningClocktowerProps {
  /** Timeline multiplier: 1 on desktop (~2.1s), 0.85 on narrow viewports. */
  timeScale: number
  /** Invoked once after the click-to-enter exit animation finishes. */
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
      window.clearTimeout(cutTimer)
      window.clearTimeout(readyTimer)
      if (exitTimer !== null) window.clearTimeout(exitTimer)
      window.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('wheel', onWheel, true)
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

/**
 * Warm-parchment kinetic drafting & slender 1px Big Ben blueprint opening gate.
 * Beat 1 (~1.38s): multi-ring arcs spin smoothly into calibration while Big Ben
 * rises and hands lock to midnight XII.
 * Beat 2 (1.38s–2.10s): steady-stage fade dims the blueprint and reveals the
 * wide-tracked title across expanding 1px rules, then settles for click-to-enter.
 */
export function OpeningClocktower({ timeScale, onDone }: OpeningClocktowerProps) {
  const { t } = useTranslation('common')
  const [phase, setPhase] = useState<OpeningPhase>('playing')
  const [beat, setBeat] = useState<OpeningBeat>('tower')
  const phaseRef = useRef<OpeningPhase>('playing')

  useEffect(() => {
    phaseRef.current = phase
  }, [phase])

  useOpeningGateEffects(timeScale, phaseRef, setPhase, setBeat, onDone)

  const style = { '--op-k': String(timeScale) } as CSSProperties
  const stateClass =
    phase === 'exiting' ? ' is-exiting' : phase === 'ready' ? ' is-ready' : ''
  const dimmed = beat === 'title'

  return (
    <div
      className={`botc-opening${stateClass}`}
      style={style}
      data-testid="opening-overlay"
      data-opening-phase={phase}
      data-opening-beat={beat}
      aria-hidden="true"
    >
      <div className="op-paper-grain" />
      <CornerDraftingMarks />

      <div className="op-stage">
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

        {beat === 'title' ? (
          <div className="op-title-band-anchor">
            <motion.div
              className="op-title-band"
              data-testid="opening-title-band"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{
                duration: 0.24 * timeScale,
                ease: [0.22, 1, 0.36, 1],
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
        {t('app.openingCue')}
      </p>
    </div>
  )
}
