import { type CSSProperties } from 'react'
import { motion } from 'motion/react'
import {
  CLOCKTOWER_GEARS,
  DIAL_CENTER,
  DIAL_RADII,
  generateMinuteTicks,
  generateRomanNumerals,
  type MeshingGearSpec,
} from '../../lib/clocktowerGeometry'

const ROMAN_NUMERALS = generateRomanNumerals(
  DIAL_CENTER.cx,
  DIAL_CENTER.cy,
  DIAL_RADII.romanRing,
)
const MINUTE_TICKS = generateMinuteTicks(
  DIAL_CENTER.cx,
  DIAL_CENTER.cy,
  DIAL_RADII.minuteTrackInner + 3.5,
  DIAL_RADII.minuteTrackOuter,
  DIAL_RADII.minuteTrackInner,
)

const CROCKET_YS = [64, 84, 106, 128, 150, 170] as const

export function ClocktowerDefs() {
  return (
    <defs>
      <linearGradient id="ct-stone-main" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#35313B" />
        <stop offset="22%" stopColor="#27242C" />
        <stop offset="76%" stopColor="#1D1A21" />
        <stop offset="100%" stopColor="#141218" />
      </linearGradient>
      <linearGradient id="ct-stone-side" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#2B2831" />
        <stop offset="100%" stopColor="#16141A" />
      </linearGradient>
      <linearGradient id="ct-stone-spire" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stopColor="#45404E" />
        <stop offset="50%" stopColor="#26222C" />
        <stop offset="100%" stopColor="#151319" />
      </linearGradient>
      <linearGradient id="ct-rim-moon" x1="0" y1="0" x2="0.8" y2="1">
        <stop offset="0%" stopColor="#C7D5E4" stopOpacity="0.85" />
        <stop offset="55%" stopColor="#7A94AE" stopOpacity="0.45" />
        <stop offset="100%" stopColor="#35536B" stopOpacity="0.1" />
      </linearGradient>
      <linearGradient id="ct-brass-bezel" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#E6C98C" />
        <stop offset="48%" stopColor="#B8924C" />
        <stop offset="100%" stopColor="#6E5224" />
      </linearGradient>
      <linearGradient id="ct-brass-dark" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#B28C48" />
        <stop offset="55%" stopColor="#7D5E29" />
        <stop offset="100%" stopColor="#4B3717" />
      </linearGradient>
      <linearGradient id="ct-brass-deep" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor="#7E6131" />
        <stop offset="100%" stopColor="#3D2C14" />
      </linearGradient>
      <radialGradient id="ct-blood-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#B5453D" stopOpacity="0.58" />
        <stop offset="55%" stopColor="#8E3B36" stopOpacity="0.28" />
        <stop offset="100%" stopColor="#141115" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="ct-chamber-bg" cx="50%" cy="48%" r="55%">
        <stop offset="0%" stopColor="#331718" />
        <stop offset="58%" stopColor="#1B1216" />
        <stop offset="100%" stopColor="#0E0C10" />
      </radialGradient>
      <linearGradient id="ct-hand-gold" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#FBF3DF" />
        <stop offset="55%" stopColor="#D7B572" />
        <stop offset="100%" stopColor="#8F6D32" />
      </linearGradient>
      <linearGradient id="ct-hand-crimson" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor="#E56A61" />
        <stop offset="100%" stopColor="#8E3B36" />
      </linearGradient>
      <linearGradient id="ct-moon-sweep" x1="0" y1="0" x2="1" y2="0.2">
        <stop offset="0%" stopColor="#D3E1F0" stopOpacity="0" />
        <stop offset="48%" stopColor="#DCE8F5" stopOpacity="0.26" />
        <stop offset="65%" stopColor="#E6C98C" stopOpacity="0.16" />
        <stop offset="100%" stopColor="#D3E1F0" stopOpacity="0" />
      </linearGradient>
      <clipPath id="ct-dial-cavity-clip">
        <circle
          cx={DIAL_CENTER.cx}
          cy={DIAL_CENTER.cy}
          r={DIAL_RADII.cavityClip + 2}
        />
      </clipPath>
      <clipPath id="ct-tower-silhouette-clip">
        <path d="M 320 38 L 390 188 H 416 V 252 H 444 V 264 H 488 V 290 H 504 V 410 H 544 V 814 H 564 V 828 H 584 V 846 H 56 V 828 H 76 V 814 H 96 V 410 H 136 V 290 H 152 V 264 H 196 V 252 H 224 V 188 H 250 Z" />
      </clipPath>
    </defs>
  )
}

function SpireAndPinnacles() {
  return (
    <g>
      <circle
        cx={DIAL_CENTER.cx}
        cy={DIAL_CENTER.cy}
        r={284}
        fill="none"
        stroke="#B8924C"
        strokeOpacity="0.22"
        strokeWidth="0.9"
        strokeDasharray="3 6"
      />
      <line x1="320" y1="14" x2="320" y2="39" stroke="#D9BE87" strokeWidth="1.8" />
      <line x1="309" y1="24" x2="331" y2="24" stroke="#D9BE87" strokeWidth="1.4" />
      <polygon points="320,18 324,24 320,30 316,24" fill="#9E3A34" stroke="#E6C98C" strokeWidth="0.8" />

      <polygon points="320,38 250,188 320,188" fill="url(#ct-stone-spire)" />
      <polygon points="320,38 390,188 320,188" fill="#1C1921" />
      <polygon
        points="320,38 250,188 390,188"
        fill="none"
        stroke="#0C0A0E"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <line x1="320" y1="40" x2="320" y2="188" stroke="#9C7A3C" strokeWidth="1" strokeOpacity="0.75" />
      <path d="M 320 38 L 250 188" fill="none" stroke="url(#ct-rim-moon)" strokeWidth="1.35" />

      {CROCKET_YS.map((y) => {
        const halfW = ((y - 38) / 150) * 70
        const lx = Number((320 - halfW).toFixed(1))
        const rx = Number((320 + halfW).toFixed(1))
        return (
          <g key={y}>
            <polygon points={`${lx},${y} ${lx - 7},${y - 3} ${lx - 3},${y + 4}`} fill="#4C4858" stroke="#9BB0C5" strokeOpacity="0.55" strokeWidth="0.7" />
            <polygon points={`${rx},${y} ${rx + 7},${y - 3} ${rx + 3},${y + 4}`} fill="#28242E" stroke="#5B5466" strokeWidth="0.6" />
          </g>
        )
      })}

      <path d="M 311 158 V 126 Q 311 112 320 107 Q 329 112 329 126 V 158 Z" fill="#181216" stroke="#9C7A3C" strokeWidth="0.9" />
      <polygon points="213,108 199,188 227,188" fill="url(#ct-stone-spire)" stroke="#0C0A0E" strokeWidth="1.3" />
      <line x1="213" y1="98" x2="213" y2="108" stroke="#B8924C" strokeWidth="1.1" />
      <polygon points="427,108 413,188 441,188" fill="#1C1921" stroke="#0C0A0E" strokeWidth="1.3" />
      <line x1="427" y1="98" x2="427" y2="108" stroke="#B8924C" strokeWidth="1.1" />
      <polygon points="240,136 232,188 248,188" fill="#2A2732" stroke="#0C0A0E" strokeWidth="1" />
      <polygon points="400,136 392,188 408,188" fill="#1A1720" stroke="#0C0A0E" strokeWidth="1" />
    </g>
  )
}

function BelfryArcade() {
  const lancetXs = [250, 302, 354] as const
  return (
    <g>
      <rect x="216" y="188" width="208" height="10" fill="url(#ct-stone-main)" stroke="#0C0A0E" strokeWidth="1.2" />
      <line x1="216" y1="188" x2="424" y2="188" stroke="url(#ct-rim-moon)" strokeWidth="1" />
      <rect x="224" y="198" width="192" height="54" fill="url(#ct-stone-main)" stroke="#0C0A0E" strokeWidth="1.5" />

      {lancetXs.map((lx, idx) => (
        <g key={lx}>
          <path
            d={`M ${lx} 248 V 218 Q ${lx} 206 ${lx + 18} 202 Q ${lx + 36} 206 ${lx + 36} 218 V 248 Z`}
            fill="#191014"
            stroke="#595062"
            strokeWidth="0.9"
          />
          <path
            d={`M ${lx + 4} 246 V 220 Q ${lx + 4} 210 ${lx + 18} 207 Q ${lx + 32} 210 ${lx + 32} 220 V 246 Z`}
            fill="url(#ct-blood-glow)"
          />
          {idx === 1 ? (
            <path
              d="M 314 218 Q 314 212 320 212 Q 326 212 326 218 L 329 233 Q 332 238 334 240 H 306 Q 308 238 311 233 Z"
              fill="#5A4528"
              stroke="#B8924C"
              strokeOpacity="0.65"
              strokeWidth="0.7"
            />
          ) : (
            <line x1={lx + 18} y1="208" x2={lx + 18} y2="246" stroke="#393342" strokeWidth="0.9" />
          )}
        </g>
      ))}

      <rect x="196" y="252" width="248" height="12" fill="url(#ct-stone-main)" stroke="#0C0A0E" strokeWidth="1.5" />
      <line x1="196" y1="252" x2="444" y2="252" stroke="url(#ct-rim-moon)" strokeWidth="1.15" />
      <line x1="204" y1="258" x2="436" y2="258" stroke="#9C7A3C" strokeOpacity="0.45" strokeWidth="0.7" />
    </g>
  )
}

function ClockHousingAndButtresses() {
  const spandrels = [
    'M 164 282 V 272 H 176 M 168 276 L 172 276',
    'M 476 282 V 272 H 464 M 472 276 L 468 276',
    'M 164 656 V 668 H 176',
    'M 476 656 V 668 H 464',
  ]
  return (
    <g>
      {/* Left & Right Stepped Gothic Buttresses */}
      <polygon points="136,290 152,276 152,814 136,814" fill="url(#ct-stone-side)" stroke="#0C0A0E" strokeWidth="1.35" />
      <polygon points="504,290 488,276 488,814 504,814" fill="#17141B" stroke="#0C0A0E" strokeWidth="1.35" />
      <polygon points="96,410 136,390 136,814 96,814" fill="url(#ct-stone-side)" stroke="#0C0A0E" strokeWidth="1.45" />
      <polygon points="544,410 504,390 504,814 544,814" fill="#141117" stroke="#0C0A0E" strokeWidth="1.45" />
      {/* Outer pinnacle spires on buttresses */}
      <polygon points="116,358 106,404 126,404" fill="#322F3A" stroke="#0C0A0E" strokeWidth="1.1" />
      <polygon points="524,358 514,404 534,404" fill="#1C1921" stroke="#0C0A0E" strokeWidth="1.1" />
      <path d="M 96 814 V 410 L 136 390 V 290 L 152 276" fill="none" stroke="url(#ct-rim-moon)" strokeWidth="1.2" />

      {/* Main Monumental Clock Housing */}
      <rect x="152" y="264" width="336" height="416" fill="url(#ct-stone-main)" stroke="#0C0A0E" strokeWidth="1.6" />
      <rect x="162" y="272" width="316" height="398" fill="none" stroke="#4D4657" strokeWidth="0.75" />
      <line x1="152" y1="680" x2="488" y2="680" stroke="#9C7A3C" strokeOpacity="0.45" strokeWidth="0.9" />

      {spandrels.map((d, i) => (
        <path key={i} d={d} fill="none" stroke="#B8924C" strokeOpacity="0.65" strokeWidth="0.95" />
      ))}

      {/* Flanking blind Gothic lancet niches beside dial */}
      <path d="M 168 346 V 302 Q 168 288 180 284 Q 192 288 192 302 V 346 Z" fill="#17141C" stroke="#4F485A" strokeWidth="0.75" />
      <path d="M 448 346 V 302 Q 448 288 460 284 Q 472 288 472 302 V 346 Z" fill="#15121A" stroke="#4F485A" strokeWidth="0.75" />

      {/* Masonry horizontal joints */}
      <g stroke="#0F0D12" strokeOpacity="0.55" strokeWidth="0.6">
        <line x1="154" y1="360" x2="486" y2="360" />
        <line x1="154" y1="576" x2="486" y2="576" />
        <line x1="98" y1="520" x2="136" y2="520" />
        <line x1="504" y1="520" x2="542" y2="520" />
        <line x1="98" y1="660" x2="136" y2="660" />
        <line x1="504" y1="660" x2="542" y2="660" />
      </g>
    </g>
  )
}

function LowerPortalAndPlinth() {
  return (
    <g>
      <rect x="152" y="680" width="336" height="134" fill="url(#ct-stone-main)" stroke="#0C0A0E" strokeWidth="1.5" />
      {/* Flanking tall blind lancet windows */}
      <path d="M 184 794 V 720 Q 184 700 204 694 Q 224 700 224 720 V 794 Z" fill="#17131B" stroke="#4E4759" strokeWidth="0.85" />
      <line x1="204" y1="696" x2="204" y2="794" stroke="#35303D" strokeWidth="0.7" />
      <path d="M 416 794 V 720 Q 416 700 436 694 Q 456 700 456 720 V 794 Z" fill="#151118" stroke="#4E4759" strokeWidth="0.85" />
      <line x1="436" y1="696" x2="436" y2="794" stroke="#35303D" strokeWidth="0.7" />

      {/* Central Recessed Gothic Portal + Crimson Tympanum */}
      <path d="M 254 814 V 732 Q 254 696 320 688 Q 386 696 386 732 V 814 Z" fill="#100D13" stroke="#8F754C" strokeWidth="1.25" />
      <path d="M 254 814 V 732 Q 254 696 320 688" fill="none" stroke="url(#ct-rim-moon)" strokeWidth="0.95" />
      <path d="M 268 814 V 738 Q 268 708 320 701 Q 372 708 372 738 V 814 Z" fill="#1B1316" stroke="#5A5063" strokeWidth="0.9" />
      <circle cx="320" cy="726" r="14" fill="url(#ct-blood-glow)" stroke="#C9A96E" strokeOpacity="0.72" strokeWidth="0.95" />
      <circle cx="320" cy="726" r="5" fill="#9E3A34" fillOpacity="0.75" />
      <line x1="320" y1="744" x2="320" y2="814" stroke="#856A3F" strokeWidth="1.25" />
      <rect x="282" y="758" width="24" height="44" rx="2" fill="none" stroke="#3D323E" strokeWidth="0.75" />
      <rect x="334" y="758" width="24" height="44" rx="2" fill="none" stroke="#3D323E" strokeWidth="0.75" />
      <line x1="168" y1="688" x2="168" y2="814" stroke="#332E3C" strokeWidth="0.8" />
      <line x1="472" y1="688" x2="472" y2="814" stroke="#332E3C" strokeWidth="0.8" />

      {/* Three-tier stepped stone plinth */}
      <rect x="76" y="814" width="488" height="14" fill="url(#ct-stone-main)" stroke="#0C0A0E" strokeWidth="1.5" />
      <rect x="56" y="828" width="528" height="18" fill="#18151C" stroke="#0C0A0E" strokeWidth="1.6" />
      <line x1="76" y1="814" x2="564" y2="814" stroke="url(#ct-rim-moon)" strokeWidth="1" />
      <line x1="56" y1="828" x2="584" y2="828" stroke="#9C7A3C" strokeOpacity="0.35" strokeWidth="0.8" />
    </g>
  )
}

export function ArchitectureLayer() {
  return (
    <g className="op-tower-arch" data-testid="opening-architecture-layer">
      <SpireAndPinnacles />
      <BelfryArcade />
      <ClockHousingAndButtresses />
      <LowerPortalAndPlinth />
    </g>
  )
}

function gearFillUrl(depth: MeshingGearSpec['depth']): string {
  if (depth === 'front') return 'url(#ct-brass-bezel)'
  if (depth === 'mid') return 'url(#ct-brass-dark)'
  return 'url(#ct-brass-deep)'
}

export function MechanicalGearsLayer() {
  const depthOrder: Record<MeshingGearSpec['depth'], number> = {
    deep: 0,
    mid: 1,
    front: 2,
  }
  const orderedGears = [...CLOCKTOWER_GEARS].sort(
    (a, b) => depthOrder[a.depth] - depthOrder[b.depth],
  )

  return (
    <g className="op-gears-layer" clipPath="url(#ct-dial-cavity-clip)">
      <circle cx={DIAL_CENTER.cx} cy={DIAL_CENTER.cy} r={126} fill="url(#ct-chamber-bg)" />
      <circle cx={DIAL_CENTER.cx} cy={DIAL_CENTER.cy} r={116} fill="url(#ct-blood-glow)" />

      {/* Delicate recessed astrolabe hairlines inside gear chamber */}
      <g fill="none" stroke="#9C7A3C" strokeOpacity="0.18" strokeWidth="0.75">
        <circle cx={DIAL_CENTER.cx} cy={DIAL_CENTER.cy} r={96} strokeDasharray="3 5" />
        <circle cx={DIAL_CENTER.cx} cy={DIAL_CENTER.cy} r={62} />
        <line x1={DIAL_CENTER.cx - 122} y1={DIAL_CENTER.cy} x2={DIAL_CENTER.cx + 122} y2={DIAL_CENTER.cy} />
        <line x1={DIAL_CENTER.cx} y1={DIAL_CENTER.cy - 122} x2={DIAL_CENTER.cx} y2={DIAL_CENTER.cy + 122} />
      </g>

      {/* Deep-plane swinging pendulum escapement anchored at (320, 404) */}
      <g transform={`translate(${DIAL_CENTER.cx}, ${DIAL_CENTER.cy - 64})`} opacity="0.62">
        <g className="op-pendulum">
          <line x1="0" y1="0" x2="0" y2="112" stroke="#8C6B35" strokeWidth="1.6" />
          <circle cx="0" cy="112" r="11" fill="url(#ct-brass-deep)" stroke="#C9A96E" strokeOpacity="0.55" strokeWidth="0.9" />
          <circle cx="0" cy="112" r="4" fill="#8E3B36" />
        </g>
        <circle cx="0" cy="0" r="3.5" fill="#B8924C" />
      </g>

      {orderedGears.map((gear) => {
        const rotorClass = gear.direction === 1 ? 'op-gear-cw' : 'op-gear-ccw'
        const rotorStyle = {
          '--gear-dur': `${gear.durationSec}s`,
          '--gear-phase': `${gear.initialAngleDeg}deg`,
        } as CSSProperties
        return (
          <g
            key={gear.id}
            transform={`translate(${DIAL_CENTER.cx + gear.dx}, ${DIAL_CENTER.cy + gear.dy})`}
            opacity={gear.depth === 'deep' ? 0.72 : gear.depth === 'mid' ? 0.88 : 0.96}
          >
            <g
              className={`op-gear-rotor ${rotorClass}`}
              data-testid={`opening-gear-${gear.id}`}
              style={rotorStyle}
            >
              {/* Symmetric zero-wobble invisible bounding circle centered strictly at (0, 0) */}
              <circle cx="0" cy="0" r={gear.outerRadius} fill="transparent" />
              <path
                d={gear.path}
                fill={gearFillUrl(gear.depth)}
                fillRule="evenodd"
                stroke="#2C1F0E"
                strokeWidth="0.9"
                strokeLinejoin="round"
              />
              <circle
                cx="0"
                cy="0"
                r={(gear.rootRadius + gear.innerRimRadius) / 2}
                fill="none"
                stroke="#F0D8A3"
                strokeOpacity="0.28"
                strokeWidth="0.8"
              />
              <circle
                cx="0"
                cy="0"
                r={gear.hubRadius * 0.68}
                fill="none"
                stroke="#D9B774"
                strokeOpacity="0.45"
                strokeWidth="0.9"
              />
            </g>
          </g>
        )
      })}
    </g>
  )
}

function ClockBezelAndNumerals() {
  const { cx, cy } = DIAL_CENTER
  const hourDots = Array.from({ length: 12 }, (_, idx) => idx * 30)
  const cuspMarks = Array.from({ length: 8 }, (_, idx) => idx * 45)
  const chapterBand = `M ${cx} ${cy - 184} A 184 184 0 1 0 ${cx} ${cy + 184} A 184 184 0 1 0 ${cx} ${cy - 184} Z M ${cx} ${cy - 126} A 126 126 0 1 1 ${cx} ${cy + 126} A 126 126 0 1 1 ${cx} ${cy - 126} Z`

  return (
    <g>
      <circle cx={cx} cy={cy} r={DIAL_RADII.stoneArch + 5} fill="none" stroke="#0A080C" strokeWidth="5" opacity="0.65" />
      <circle cx={cx} cy={cy} r={DIAL_RADII.stoneArch} fill="none" stroke="#312C38" strokeWidth="14" />
      <circle cx={cx} cy={cy} r={DIAL_RADII.stoneArch + 7} fill="none" stroke="url(#ct-rim-moon)" strokeWidth="1.2" />

      {hourDots.map((deg) => (
        <circle
          key={`boss-${deg}`}
          cx={cx}
          cy={cy - 205}
          r="3.2"
          fill="#4A4455"
          stroke="#9DB3C9"
          strokeOpacity="0.5"
          strokeWidth="0.7"
          transform={`rotate(${deg} ${cx} ${cy})`}
        />
      ))}

      {/* Dark obsidian chapter ring leaving the R<126 gear chamber open */}
      <path d={chapterBand} fill="#141117" fillOpacity="0.93" fillRule="evenodd" />

      <circle cx={cx} cy={cy} r={DIAL_RADII.outerBezel} fill="none" stroke="url(#ct-brass-bezel)" strokeWidth="6" />
      <circle cx={cx} cy={cy} r={184} fill="none" stroke="#241B0D" strokeWidth="1.2" />
      <circle cx={cx} cy={cy} r={DIAL_RADII.minuteTrackInner} fill="none" stroke="#9C7A3C" strokeOpacity="0.6" strokeWidth="1" />
      <circle cx={cx} cy={cy} r={DIAL_RADII.innerBezel} fill="none" stroke="url(#ct-brass-bezel)" strokeWidth="3.2" />
      <circle cx={cx} cy={cy} r={DIAL_RADII.cavityClip} fill="none" stroke="#1E150A" strokeWidth="1.1" />

      {cuspMarks.map((deg) => (
        <polygon
          key={`cusp-${deg}`}
          points={`${cx},${cy - 118} ${cx + 4},${cy - 126} ${cx - 4},${cy - 126}`}
          fill="#B8924C"
          fillOpacity="0.75"
          transform={`rotate(${deg} ${cx} ${cy})`}
        />
      ))}

      {MINUTE_TICKS.map((tick) => (
        <line
          key={tick.index}
          x1={tick.x1}
          y1={tick.y1}
          x2={tick.x2}
          y2={tick.y2}
          stroke={tick.isHour ? '#E6C98C' : '#968875'}
          strokeOpacity={tick.isHour ? 0.92 : 0.55}
          strokeWidth={tick.isHour ? 2.1 : 0.95}
          strokeLinecap="round"
        />
      ))}

      {ROMAN_NUMERALS.map((item) => (
        <text
          key={item.label}
          x={item.x}
          y={item.y}
          textAnchor="middle"
          dominantBaseline="central"
          data-testid={`opening-numeral-${item.label}`}
          fill={item.isMidnight ? '#E97C72' : '#EFE2C6'}
          fontFamily="var(--font-serif)"
          fontSize={item.isMidnight ? '23' : item.hourIndex % 3 === 0 ? '19' : '16.5'}
          fontWeight={item.isMidnight ? '700' : '600'}
          letterSpacing="0.04em"
        >
          {item.label}
        </text>
      ))}
    </g>
  )
}

function ClockHands({ timeScale }: { timeScale: number }) {
  const { cx, cy } = DIAL_CENTER
  return (
    <g transform={`translate(${cx}, ${cy})`}>
      {/* Sculpted Crescent-Moon Hour Hand */}
      <motion.g
        data-testid="opening-hour-hand"
        initial={{ rotate: -72 }}
        animate={{ rotate: 0 }}
        transition={{
          type: 'spring',
          stiffness: 125,
          damping: 15,
          mass: 1.0,
          delay: 0.42 * timeScale,
        }}
        style={{ originX: 0.5, originY: 0.5, transformBox: 'fill-box' }}
      >
        <circle cx="0" cy="0" r={116} fill="transparent" />
        <path
          d="M 0 28 L 5 12 L 3 -56 Q 18 -64 16 -79 Q 8 -69 0 -69 Q -8 -69 -16 -79 Q -18 -64 -3 -56 L 0 -106 L 3 -56 L -3 -56 L -5 12 Z"
          fill="url(#ct-hand-gold)"
          stroke="#1B1309"
          strokeWidth="1.1"
          strokeLinejoin="round"
        />
        <polygon points="0,-106 4,-74 0,-80 -4,-74" fill="url(#ct-hand-gold)" />
      </motion.g>

      {/* Pierced Gothic Lancet-Spire Minute Hand */}
      <motion.g
        data-testid="opening-minute-hand"
        initial={{ rotate: -172 }}
        animate={{ rotate: 0 }}
        transition={{
          type: 'spring',
          stiffness: 135,
          damping: 14.5,
          mass: 0.92,
          delay: 0.46 * timeScale,
        }}
        style={{ originX: 0.5, originY: 0.5, transformBox: 'fill-box' }}
      >
        <circle cx="0" cy="0" r={158} fill="transparent" />
        <path
          d="M 0 38 L 6 18 L 2.8 -122 L 0 -152 L -2.8 -122 L -6 18 Z"
          fill="url(#ct-hand-gold)"
          stroke="#1B1309"
          strokeWidth="1"
          strokeLinejoin="round"
        />
        <polygon points="0,-152 3.4,-120 0,-112 -3.4,-120" fill="url(#ct-hand-crimson)" />
        <polygon points="0,30 3,18 0,6 -3,18" fill="#171318" />
      </motion.g>

      {/* Center Brass Arbor Cap & Crimson Jewel */}
      <circle cx="0" cy="0" r={DIAL_RADII.hubOuter} fill="url(#ct-brass-bezel)" stroke="#1E150A" strokeWidth="1.4" />
      <circle cx="0" cy="0" r={DIAL_RADII.hubInner} fill="url(#ct-hand-crimson)" stroke="#F6E5BE" strokeWidth="0.9" />
    </g>
  )
}

export function ClockFaceLayer({ timeScale }: { timeScale: number }) {
  return (
    <g className="op-scrying-dial" data-testid="opening-clock-face">
      <circle
        className="op-lock-ring"
        cx={DIAL_CENTER.cx}
        cy={DIAL_CENTER.cy}
        r={DIAL_RADII.outerBezel + 2}
        fill="none"
        stroke="#D8B66E"
        strokeWidth="1.5"
      />
      <ClockBezelAndNumerals />
      <ClockHands timeScale={timeScale} />
    </g>
  )
}

export function MoonlightSweepOverlay() {
  return (
    <g clipPath="url(#ct-tower-silhouette-clip)" pointerEvents="none">
      <rect
        className="op-moon-sweep"
        x="-140"
        y="0"
        width="180"
        height="860"
        fill="url(#ct-moon-sweep)"
      />
    </g>
  )
}
