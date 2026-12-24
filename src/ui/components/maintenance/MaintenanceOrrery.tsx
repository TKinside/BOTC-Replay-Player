import type { CSSProperties } from 'react'
import {
  AZIMUTH_RING_MOTION,
  DRAFTING_ARCS,
  MAIN_CENTER,
  generateAzimuthTicks,
} from '../../lib/clocktowerGeometry'
import {
  CONSTELLATIONS,
  ORRERY_CENTER,
  ORRERY_VIEWBOX,
  ORBITS,
  STARFIELD_VIEWBOX,
  STAR_FIELD,
  type CelestialBodyKind,
  type OrreryOrbitSpec,
} from '../../lib/maintenanceOrreryGeometry'
import {
  StaticBigBenBlueprint,
  StaticDraftingGrid,
} from '../motion/OpeningClocktowerLayers'
import { MAINTENANCE_ORRERY_CSS } from './maintenanceOrreryCss'

const INK = '#2B241D'
const BRASS = '#9C7A3C'
const CARMINE = '#8E3B36'
const CRYSTAL = '#35536B'
const PARCHMENT = '#DFD6C3'

const AZIMUTH_TICKS = generateAzimuthTicks(AZIMUTH_RING_MOTION.radius, 48)

function CelestialBodyGlyph({ body }: { body: CelestialBodyKind }) {
  if (body === 'sun') {
    return (
      <g>
        <circle cx="0" cy="0" r="16.5" fill="none" stroke={BRASS} strokeWidth="0.95" strokeOpacity="0.85" />
        <circle cx="0" cy="0" r="12.5" fill={CARMINE} stroke={INK} strokeWidth="0.85" strokeOpacity="0.72" />
        <circle cx="0" cy="0" r="2.4" fill={PARCHMENT} fillOpacity="0.88" />
      </g>
    )
  }
  if (body === 'moon') {
    return (
      <g>
        <circle cx="0" cy="0" r="13.8" fill="none" stroke={INK} strokeWidth="0.65" strokeOpacity="0.32" strokeDasharray="2 3" />
        <path
          d="M 2.6 -10.2 A 10.4 10.4 0 1 0 2.6 10.2 A 7.8 7.8 0 1 1 2.6 -10.2 Z"
          fill={CRYSTAL}
          stroke={INK}
          strokeWidth="0.8"
          strokeOpacity="0.68"
          strokeLinejoin="round"
        />
      </g>
    )
  }
  return (
    <g>
      <ellipse
        cx="0"
        cy="0"
        rx="14.5"
        ry="4.8"
        transform="rotate(-18)"
        fill="none"
        stroke={INK}
        strokeWidth="0.9"
        strokeOpacity="0.76"
      />
      <circle cx="0" cy="0" r="6.8" fill={BRASS} stroke={INK} strokeWidth="0.8" strokeOpacity="0.74" />
      <circle cx="-1.8" cy="-1.8" r="1.6" fill={PARCHMENT} fillOpacity="0.76" />
    </g>
  )
}

function OrbitEllipseLines() {
  return (
    <g fill="none">
      {ORBITS.map((orbit) => (
        <ellipse
          key={`ellipse-${orbit.id}`}
          cx={ORRERY_CENTER.cx}
          cy={ORRERY_CENTER.cy}
          rx={orbit.rx}
          ry={orbit.ry}
          transform={`rotate(${orbit.tiltDeg} ${ORRERY_CENTER.cx} ${ORRERY_CENTER.cy})`}
          stroke={orbit.id === 'sun' ? BRASS : INK}
          strokeOpacity={orbit.id === 'sun' ? 0.56 : 0.34}
          strokeWidth={orbit.id === 'sun' ? 1.05 : 0.8}
          strokeDasharray={orbit.id === 'planet' ? '4 5' : orbit.id === 'moon' ? '2 4' : 'none'}
        />
      ))}
    </g>
  )
}

function OrbitingBodiesLayer({ layer }: { layer: 'back' | 'front' }) {
  return (
    <g className={layer === 'front' ? 'mo-layer-front' : 'mo-layer-back'}>
      {ORBITS.map((orbit: OrreryOrbitSpec) => {
        const k = orbit.ry / orbit.rx
        const invK = 1 / k
        const isFrontStatic = orbit.phaseDeg < 180
        const rad = (orbit.phaseDeg * Math.PI) / 180
        const staticDepth = 0.94 + Math.sin(rad) * 0.22
        const staticOpacity = 0.72 + Math.sin(rad) * 0.26
        const motionVars = {
          '--period': `${orbit.periodSec}s`,
          '--phase-deg': `${orbit.phaseDeg}deg`,
          '--phase-frac': `${orbit.phaseFrac}`,
          '--static-front': isFrontStatic ? '1' : '0',
          '--static-scale': `${staticDepth.toFixed(3)}`,
          '--static-opacity': `${Math.max(0.46, Math.min(1, staticOpacity)).toFixed(3)}`,
        } as CSSProperties

        return (
          <g
            key={`${layer}-${orbit.id}`}
            style={motionVars}
            transform={`translate(${ORRERY_CENTER.cx} ${ORRERY_CENTER.cy}) rotate(${orbit.tiltDeg}) scale(1 ${k.toFixed(5)})`}
          >
            <g className={layer === 'front' ? 'mo-front-gate' : undefined}>
              <g className="mo-orbit">
                <g transform={`translate(${orbit.rx} 0)`}>
                  <g className="mo-counter">
                    <g transform={`scale(1 ${invK.toFixed(5)}) rotate(${-orbit.tiltDeg})`}>
                      <g className="mo-depth">
                        <CelestialBodyGlyph body={orbit.body} />
                      </g>
                    </g>
                  </g>
                </g>
              </g>
            </g>
          </g>
        )
      })}
    </g>
  )
}

export interface MaintenanceOrreryProps {
  variant: 'full' | 'compact'
  animated: boolean
  className?: string
}

/**
 * Shared celestial orrery SVG: opening-animation Big Ben blueprint centered inside
 * an astrolabe dial with three tilted elliptical orbits and front/back depth occlusion.
 * Pure SVG + inline scoped CSS so it works both in React and `renderToStaticMarkup`.
 */
export function MaintenanceOrrery({
  variant,
  animated,
  className = '',
}: MaintenanceOrreryProps) {
  const isFull = variant === 'full'
  const rootClass = `mo-root${animated ? ' mo-animated' : ''}${className ? ` ${className}` : ''}`

  return (
    <svg
      viewBox={`0 0 ${ORRERY_VIEWBOX.width} ${ORRERY_VIEWBOX.height}`}
      className={rootClass}
      aria-hidden="true"
      focusable="false"
      style={{ pointerEvents: 'none' }}
    >
      <style>{MAINTENANCE_ORRERY_CSS}</style>

      {/* Astrolabe drafting circles and axes */}
      <g opacity={isFull ? 1 : 0.45}>
        <StaticDraftingGrid />
      </g>

      {/* Outer azimuth tick ring (slow 180s rotation) */}
      <g transform={`translate(${MAIN_CENTER.cx} ${MAIN_CENTER.cy})`}>
        <g className="mo-ring-cw">
          {AZIMUTH_TICKS.map((t) => (
            <line
              key={t.index}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke={INK}
              strokeOpacity={t.isMajor ? 0.58 : 0.32}
              strokeWidth={t.isMajor ? 1.15 : 0.75}
            />
          ))}
        </g>
      </g>

      {/* Counter-rotating mineral drafting arcs — each rotates strictly around its own concentric center */}
      {isFull ? (
        <g opacity={0.78}>
          {DRAFTING_ARCS.map((arc) => (
            <g key={arc.id} transform={`translate(${arc.cx} ${arc.cy})`}>
              <g className="mo-arcs-ccw">
                <path
                  d={arc.path}
                  fill={arc.fill}
                  stroke={arc.stroke}
                  strokeWidth={arc.strokeWidth}
                  strokeLinejoin="round"
                />
              </g>
            </g>
          ))}
        </g>
      ) : null}

      {/* Tilted elliptical orbit guides */}
      <OrbitEllipseLines />

      {/* Back half of orbiting celestial bodies (drawn behind the tower) */}
      <OrbitingBodiesLayer layer="back" />

      {/* Central Big Ben line-art blueprint with live meshing dial gears */}
      <StaticBigBenBlueprint className="mo-tower" />

      {/* Front half of orbiting celestial bodies (occluded cleanly via mo-front-gate) */}
      <OrbitingBodiesLayer layer="front" />
    </svg>
  )
}

export interface MaintenanceStarfieldProps {
  animated: boolean
  className?: string
}

/**
 * Full-viewport star field with twinkling stars and rotating real constellations
 * (Big Dipper, Orion, Cassiopeia) without labels.
 */
export function MaintenanceStarfield({
  animated,
  className = '',
}: MaintenanceStarfieldProps) {
  const { width, height } = STARFIELD_VIEWBOX
  const rootClass = `mo-root${animated ? ' mo-animated' : ''}${className ? ` ${className}` : ''}`

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMid slice"
      className={rootClass}
      aria-hidden="true"
      focusable="false"
      style={{ pointerEvents: 'none' }}
    >
      <style>{MAINTENANCE_ORRERY_CSS}</style>

      {/* Subtle twinkling star field */}
      <g>
        {STAR_FIELD.map((star) => {
          const style = {
            '--star-op': `${star.opacity}`,
            '--tw-dur': `${star.twinkleSec}s`,
            '--tw-delay': `${star.delaySec}s`,
          } as CSSProperties
          return (
            <circle
              key={star.id}
              className="mo-star"
              cx={(star.x * width).toFixed(1)}
              cy={(star.y * height).toFixed(1)}
              r={star.r}
              fill={star.tint === 'brass' ? BRASS : INK}
              style={style}
            />
          )
        })}
      </g>

      {/* Real constellations drawn sequentially every 18s (54s cycle) */}
      <g>
        {CONSTELLATIONS.map((c, idx) => {
          const style = {
            '--const-delay': `${c.cycleDelaySec}s`,
          } as CSSProperties
          const ox = c.anchor.x * width
          const oy = c.anchor.y * height
          const cw = c.anchor.width * width
          const ch = c.anchor.height * height

          return (
            <g
              key={c.id}
              className={idx === 0 ? 'mo-constellation-static' : undefined}
              style={style}
            >
              {c.segments.map(([fromIdx, toIdx], sIdx) => {
                const a = c.stars[fromIdx]!
                const b = c.stars[toIdx]!
                return (
                  <line
                    key={sIdx}
                    className="mo-const-line"
                    pathLength={1}
                    x1={(ox + a.x * cw).toFixed(1)}
                    y1={(oy + a.y * ch).toFixed(1)}
                    x2={(ox + b.x * cw).toFixed(1)}
                    y2={(oy + b.y * ch).toFixed(1)}
                    stroke={BRASS}
                    strokeWidth="1"
                    strokeLinecap="round"
                  />
                )
              })}
              {c.stars.map((star, sIdx) => (
                <circle
                  key={sIdx}
                  className="mo-const-star"
                  cx={(ox + star.x * cw).toFixed(1)}
                  cy={(oy + star.y * ch).toFixed(1)}
                  r={(star.mag * 2.1).toFixed(2)}
                  fill={BRASS}
                  stroke={INK}
                  strokeWidth="0.6"
                  strokeOpacity="0.6"
                />
              ))}
            </g>
          )
        })}
      </g>
    </svg>
  )
}
