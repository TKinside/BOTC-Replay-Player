import { type CSSProperties } from 'react'
import { motion } from 'motion/react'
import {
  AZIMUTH_RING_MOTION,
  DIAL_CENTER,
  DRAFTING_ARCS,
  DRAFTING_NODES,
  MAIN_CENTER,
  MINI_DIAL_GEARS,
  PAPER_SPECKLES,
  generateAzimuthTicks,
  generateDialTicks,
} from '../../lib/clocktowerGeometry'

const INK = '#2B241D'
const BRASS = '#9C7A3C'
const CARMINE = '#8E3B36'
const PARCHMENT = '#DFD6C3'

const AZIMUTH_TICKS = generateAzimuthTicks(AZIMUTH_RING_MOTION.radius, 48)
const DIAL_TICKS = generateDialTicks(DIAL_CENTER.cx, DIAL_CENTER.cy, 36, 41)

export function PaperSpecklesLayer() {
  return (
    <g className="op-speckles" pointerEvents="none">
      {PAPER_SPECKLES.map((dot) => (
        <circle
          key={dot.id}
          cx={dot.x}
          cy={dot.y}
          r={dot.r}
          fill={INK}
          fillOpacity={dot.opacity}
        />
      ))}
    </g>
  )
}

export function StaticDraftingGrid() {
  const { cx, cy } = MAIN_CENTER
  return (
    <g className="op-drafting-grid" fill="none">
      {/* Dual-center hairline concentric circles */}
      <circle cx={cx} cy={cy} r={326} stroke={INK} strokeOpacity="0.22" strokeWidth="0.75" strokeDasharray="3 6" />
      <circle cx={cx} cy={cy} r={268} stroke={INK} strokeOpacity="0.34" strokeWidth="0.9" />
      <circle cx={cx} cy={cy} r={208} stroke={BRASS} strokeOpacity="0.45" strokeWidth="0.8" />
      <circle cx={cx} cy={cy} r={154} stroke={INK} strokeOpacity="0.28" strokeWidth="0.8" />
      <circle cx={cx} cy={cy} r={104} stroke={INK} strokeOpacity="0.2" strokeWidth="0.7" />
      <circle cx={DIAL_CENTER.cx} cy={DIAL_CENTER.cy} r={88} stroke={INK} strokeOpacity="0.26" strokeWidth="0.75" strokeDasharray="2 4" />
      <circle cx={DIAL_CENTER.cx} cy={DIAL_CENTER.cy} r={66} stroke={BRASS} strokeOpacity="0.48" strokeWidth="0.85" />

      {/* Diagonal calibrated axes & thick ink sleeves */}
      <line className="op-draw-axis" x1="118" y1="702" x2="702" y2="118" stroke={INK} strokeOpacity="0.55" strokeWidth="1" />
      <line x1="494" y1="326" x2="554" y2="266" stroke={INK} strokeWidth="2.8" strokeLinecap="square" />
      <line x1="254" y1="566" x2="288" y2="532" stroke={INK} strokeWidth="2.2" strokeLinecap="square" />
      <line className="op-draw-axis" x1="150" y1="272" x2="670" y2="548" stroke={BRASS} strokeOpacity="0.48" strokeWidth="0.85" />
      <line className="op-draw-axis" x1="72" y1={cy} x2="748" y2={cy} stroke={INK} strokeOpacity="0.34" strokeWidth="0.85" />
      <line x1={cx} y1="26" x2={cx} y2="794" stroke={INK} strokeOpacity="0.16" strokeWidth="0.7" strokeDasharray="4 6" />

      {/* Architectural elevation datum baseline below plinth */}
      <line x1="268" y1="778" x2="552" y2="778" stroke={INK} strokeOpacity="0.55" strokeWidth="1" />
      <polygon points="268,774 272,778 268,782 264,778" fill={INK} />
      <polygon points="552,774 556,778 552,782 548,778" fill={INK} />
    </g>
  )
}

export function RotatingDraftingArcs({
  timeScale,
  dimmed,
}: {
  timeScale: number
  dimmed: boolean
}) {
  return (
    <g className={`op-arcs-layer${dimmed ? ' is-dimmed' : ''}`}>
      {/* Rotating 48-tick azimuth scale centered at MAIN_CENTER */}
      <g transform={`translate(${AZIMUTH_RING_MOTION.cx}, ${AZIMUTH_RING_MOTION.cy})`}>
        <motion.g
          data-testid="opening-azimuth-ring"
          initial={{ opacity: 0, rotate: AZIMUTH_RING_MOTION.startSweepDeg }}
          animate={{ opacity: 1, rotate: 0 }}
          transition={{
            duration: AZIMUTH_RING_MOTION.sweepDurationSec * 0.58 * timeScale,
            delay: (0.44 + AZIMUTH_RING_MOTION.sweepDelaySec * 0.5) * timeScale,
            ease: [0.16, 1, 0.3, 1],
          }}
          style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
        >
          <circle cx="0" cy="0" r={AZIMUTH_RING_MOTION.radius + 12} fill="transparent" />
          {AZIMUTH_TICKS.map((t) => (
            <line
              key={t.index}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke={INK}
              strokeOpacity={t.isMajor ? 0.65 : 0.38}
              strokeWidth={t.isMajor ? 1.15 : 0.75}
            />
          ))}
        </motion.g>
      </g>

      {/* 4 flat mineral circular arc wedges rotating cleanly into alignment */}
      {DRAFTING_ARCS.map((arc) => (
        <g key={arc.id} transform={`translate(${arc.cx}, ${arc.cy})`}>
          <motion.g
            data-testid={`opening-arc-${arc.id}`}
            initial={{ opacity: 0, rotate: arc.startSweepDeg }}
            animate={{ opacity: 1, rotate: 0 }}
            transition={{
              duration: arc.sweepDurationSec * 0.58 * timeScale,
              delay: (0.44 + arc.sweepDelaySec * 0.55) * timeScale,
              ease: [0.16, 1, 0.3, 1],
            }}
            style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
          >
            <circle cx="0" cy="0" r={arc.outerR + 2} fill="transparent" />
            <path
              d={arc.path}
              fill={arc.fill}
              stroke={arc.stroke}
              strokeWidth={arc.strokeWidth}
              strokeLinejoin="round"
            />
          </motion.g>
        </g>
      ))}
    </g>
  )
}

export function DraftingNodesLayer({
  timeScale,
  dimmed,
}: {
  timeScale: number
  dimmed: boolean
}) {
  return (
    <g className={`op-nodes-layer${dimmed ? ' is-dimmed' : ''}`}>
      {DRAFTING_NODES.map((node) => (
        <g key={node.id} transform={`translate(${node.x}, ${node.y})`}>
          <motion.g
            initial={{ opacity: 0, scale: 0 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{
              type: 'spring',
              stiffness: 420,
              damping: 28,
              delay: (0.48 + node.delaySec * 0.62) * timeScale,
            }}
            style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
          >
            <circle cx="0" cy="0" r={node.size + 2} fill="transparent" />
            {node.kind === 'diamond' ? (
              <polygon
                points={`0,${-node.size} ${node.size},0 0,${node.size} ${-node.size},0`}
                fill={node.fill}
              />
            ) : (
              <circle
                cx="0"
                cy="0"
                r={node.size}
                fill={node.fill}
                stroke={node.stroke}
                strokeWidth={node.stroke ? 1.15 : 0}
              />
            )}
          </motion.g>
        </g>
      ))}
    </g>
  )
}

function BigBenSpireAndBelfry() {
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      {/* Needle finial & cross */}
      <line x1="410" y1="42" x2="410" y2="66" stroke={INK} strokeWidth="1.25" />
      <line x1="402" y1="51" x2="418" y2="51" stroke={INK} strokeWidth="1" />
      <polygon points="410,48 413,51 410,54 407,51" fill={CARMINE} />

      {/* Concave slender upper Gothic spire */}
      <path d="M 410 64 Q 397 112 384 152 H 436 Q 423 112 410 64 Z" stroke={INK} strokeWidth="1.25" />
      <line x1="410" y1="64" x2="410" y2="152" stroke={BRASS} strokeWidth="0.9" />
      <line x1="398" y1="96" x2="422" y2="96" stroke={INK} strokeOpacity="0.5" strokeWidth="0.65" />
      <line x1="392" y1="122" x2="428" y2="122" stroke={INK} strokeOpacity="0.5" strokeWidth="0.65" />
      <path d="M 405 134 V 114 Q 405 107 410 104 Q 415 107 415 114 V 134 Z" stroke={INK} strokeWidth="0.75" />

      {/* Flanking slim corner spirelets */}
      <polygon points="376,126 372,152 380,152" stroke={INK} strokeWidth="0.85" />
      <polygon points="444,126 440,152 448,152" stroke={INK} strokeWidth="0.85" />

      {/* Mansard lower roof skirt */}
      <polygon points="384,152 436,152 454,204 366,204" stroke={INK} strokeWidth="1.25" />
      <line x1="396" y1="152" x2="386" y2="204" stroke={INK} strokeOpacity="0.38" strokeWidth="0.6" />
      <line x1="410" y1="152" x2="410" y2="204" stroke={INK} strokeOpacity="0.38" strokeWidth="0.6" />
      <line x1="424" y1="152" x2="434" y2="204" stroke={INK} strokeOpacity="0.38" strokeWidth="0.6" />
      <rect x="362" y="200" width="96" height="4" stroke={INK} strokeWidth="0.95" />

      {/* 4-lancet Gothic belfry lantern & hairline bell */}
      <rect x="366" y="204" width="88" height="62" stroke={INK} strokeWidth="1.25" />
      {[373, 391, 412, 430].map((lx) => (
        <path
          key={lx}
          d={`M ${lx} 258 V 222 Q ${lx} 214 ${lx + 6} 211 Q ${lx + 12} 214 ${lx + 12} 222 V 258 Z`}
          stroke={INK}
          strokeOpacity="0.72"
          strokeWidth="0.75"
        />
      ))}
      <path d="M 405 227 Q 405 221 410 221 Q 415 221 415 227 L 418 242 L 420 245 H 400 L 402 242 Z" stroke={CARMINE} strokeWidth="0.85" />
      <line x1="358" y1="264" x2="462" y2="264" stroke={INK} strokeWidth="1.15" />
    </g>
  )
}

function BigBenClockStage({
  timeScale,
  staticHands = false,
}: {
  timeScale: number
  staticHands?: boolean
}) {
  const { cx, cy } = DIAL_CENTER
  return (
    <g>
      {/* Cantilevered square clock housing (124u wide) */}
      <rect x="348" y="266" width="124" height="128" fill={PARCHMENT} fillOpacity="0.76" stroke={INK} strokeWidth="1.3" />
      <rect x="357" y="275" width="106" height="110" fill="none" stroke={INK} strokeOpacity="0.45" strokeWidth="0.75" />
      <line x1="344" y1="266" x2="476" y2="266" stroke={INK} strokeWidth="1.35" />
      <line x1="344" y1="394" x2="476" y2="394" stroke={INK} strokeWidth="1.35" />

      {/* Corner spandrel brass brackets */}
      <path d="M 360 284 V 278 H 366 M 454 278 H 460 V 284 M 360 376 V 382 H 366 M 454 382 H 460 V 376" fill="none" stroke={BRASS} strokeWidth="0.85" />

      {/* 1px concentric clock face rings & lock resonance */}
      <circle cx={cx} cy={cy} r={46} fill={PARCHMENT} stroke={INK} strokeWidth="1.35" />
      <circle cx={cx} cy={cy} r={41} fill="none" stroke={BRASS} strokeWidth="0.85" />
      <circle cx={cx} cy={cy} r={34} fill="none" stroke={INK} strokeOpacity="0.35" strokeWidth="0.7" />
      <circle className="op-lock-ring" cx={cx} cy={cy} r={46} fill="none" stroke={BRASS} strokeWidth="1.2" />

      {DIAL_TICKS.map((t) => (
        <line
          key={t.index}
          x1={t.x1}
          y1={t.y1}
          x2={t.x2}
          y2={t.y2}
          stroke={t.isMidnight ? CARMINE : INK}
          strokeOpacity={t.isCardinal ? 0.9 : 0.55}
          strokeWidth={t.isMidnight ? 1.6 : t.isCardinal ? 1.15 : 0.75}
        />
      ))}
      <polygon points={`${cx},288 ${cx + 2.5},291 ${cx},294 ${cx - 2.5},291`} fill={CARMINE} />

      {/* 2 miniature 1px line-art meshing gears */}
      {MINI_DIAL_GEARS.map((g) => {
        const rotorClass = g.direction === 1 ? 'op-gear-cw' : 'op-gear-ccw'
        const rotorStyle = {
          '--gear-dur': `${g.durationSec}s`,
          '--gear-phase': `${g.initialAngleDeg}deg`,
        } as CSSProperties
        return (
          <g key={g.id} transform={`translate(${cx + g.dx}, ${cy + g.dy})`}>
            <g className={`op-gear-rotor ${rotorClass}`} data-testid={`opening-gear-${g.id}`} style={rotorStyle}>
              <circle cx="0" cy="0" r={g.outerRadius + 1} fill="transparent" />
              <path d={g.path} fill="none" stroke={BRASS} strokeOpacity="0.82" strokeWidth="0.8" strokeLinejoin="round" />
            </g>
          </g>
        )
      })}

      {/* Sharp Gothic mechanical hands locking crisply to midnight XII */}
      <g transform={`translate(${cx}, ${cy})`}>
        {staticHands ? (
          <>
            <g>
              <circle cx="0" cy="0" r={30} fill="transparent" />
              <polygon points="0,-27 2.4,-7 0,9 -2.4,-7" fill={INK} />
            </g>
            <g>
              <circle cx="0" cy="0" r={42} fill="transparent" />
              <polygon points="0,-39 1.6,-9 0,12 -1.6,-9" fill={CARMINE} />
            </g>
          </>
        ) : (
          <>
            <motion.g
              data-testid="opening-hour-hand"
              initial={{ rotate: -68 }}
              animate={{ rotate: 0 }}
              transition={{ type: 'spring', stiffness: 220, damping: 19, delay: 0.76 * timeScale }}
              style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
            >
              <circle cx="0" cy="0" r={30} fill="transparent" />
              <polygon points="0,-27 2.4,-7 0,9 -2.4,-7" fill={INK} />
            </motion.g>
            <motion.g
              data-testid="opening-minute-hand"
              initial={{ rotate: -168 }}
              animate={{ rotate: 0 }}
              transition={{ type: 'spring', stiffness: 230, damping: 18, delay: 0.8 * timeScale }}
              style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
            >
              <circle cx="0" cy="0" r={42} fill="transparent" />
              <polygon points="0,-39 1.6,-9 0,12 -1.6,-9" fill={CARMINE} />
            </motion.g>
          </>
        )}
        <circle cx="0" cy="0" r="3.4" fill={PARCHMENT} stroke={INK} strokeWidth="1.2" />
        <circle cx="0" cy="0" r="1.4" fill={CARMINE} />
      </g>
    </g>
  )
}

function BigBenFlutedShaft() {
  const mullions = [383, 396, 410, 424, 437] as const
  const transoms = [468, 542, 616, 690, 744] as const
  return (
    <g data-testid="opening-tower-shaft" fill="none">
      {/* Tapered corbel transition under clock stage */}
      <polygon points="354,394 466,394 454,404 366,404" stroke={INK} strokeWidth="1.1" />
      {/* Slender main Gothic shaft: 88u wide, 360u tall */}
      <rect x="366" y="404" width="88" height="354" stroke={INK} strokeWidth="1.25" />

      {mullions.map((mx) => (
        <line
          key={mx}
          x1={mx}
          y1="404"
          x2={mx}
          y2="758"
          stroke={mx === 410 ? BRASS : INK}
          strokeOpacity={mx === 410 ? 0.55 : 0.45}
          strokeWidth={mx === 410 ? 0.85 : 0.65}
        />
      ))}

      {transoms.map((ty) => (
        <line
          key={ty}
          x1="366"
          y1={ty}
          x2="454"
          y2={ty}
          stroke={INK}
          strokeOpacity="0.48"
          strokeWidth="0.7"
        />
      ))}

      {/* Delicate pointed lancet hood tops at upper bay & entrance */}
      <path d="M 372 468 V 426 Q 380 412 388 426 V 468 M 398 468 V 426 Q 410 410 422 426 V 468 M 432 468 V 426 Q 440 412 448 426 V 468" stroke={INK} strokeOpacity="0.52" strokeWidth="0.65" />
      <path d="M 397 758 V 718 Q 410 704 423 718 V 758" stroke={INK} strokeWidth="0.95" />

      {/* Three-tier stepped stone plinth */}
      <rect x="361" y="758" width="98" height="9" stroke={INK} strokeWidth="1.1" />
      <rect x="353" y="767" width="114" height="11" stroke={INK} strokeWidth="1.25" />
    </g>
  )
}

export function SlenderBigBenBlueprint({
  timeScale,
  dimmed,
}: {
  timeScale: number
  dimmed: boolean
}) {
  return (
    <g
      data-testid="opening-bigben-blueprint"
      className={`op-tower-blueprint${dimmed ? ' is-dimmed' : ''}`}
    >
      <BigBenSpireAndBelfry />
      <BigBenFlutedShaft />
      <BigBenClockStage timeScale={timeScale} />
    </g>
  )
}

/** Static-hands Big Ben line blueprint safe for SSR / `renderToStaticMarkup` and maintenance orrery scenes. */
export function StaticBigBenBlueprint({ className }: { className?: string }) {
  return (
    <g className={className}>
      <BigBenSpireAndBelfry />
      <BigBenFlutedShaft />
      <BigBenClockStage timeScale={1} staticHands />
    </g>
  )
}
