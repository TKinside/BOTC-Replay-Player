import type { MakerFrameId } from '@/lib/maker/themes'

/**
 * Editorial inline SVG paper border overlays shared by Front, Back, and Night-Order sheets.
 * Uses vector geometry only so PNG/PDF exports stay razor sharp at 1x–4x.
 */
export function SheetFrameOverlay({
  frame,
  color,
  isDark = false,
  inset = 10,
}: {
  frame: MakerFrameId
  color: string
  isDark?: boolean
  inset?: number
}) {
  if (frame === 'none') return null
  const mainOp = isDark ? 0.42 : 0.48
  const subOp = isDark ? 0.24 : 0.28

  return (
    <div
      aria-hidden="true"
      style={{
        position: 'absolute',
        inset: `${inset}px`,
        pointerEvents: 'none',
        zIndex: 1,
      }}
    >
      <svg
        width="100%"
        height="100%"
        viewBox="0 0 1000 1000"
        preserveAspectRatio="none"
        style={{ position: 'absolute', inset: 0, display: 'block', overflow: 'visible' }}
      >
        {frame === 'single' ? (
          <rect
            x="2"
            y="2"
            width="996"
            height="996"
            fill="none"
            stroke={color}
            strokeOpacity={mainOp}
            strokeWidth="1.2"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}

        {frame === 'double' ? (
          <>
            <rect
              x="2"
              y="2"
              width="996"
              height="996"
              fill="none"
              stroke={color}
              strokeOpacity={mainOp}
              strokeWidth="1.5"
              vectorEffect="non-scaling-stroke"
            />
            <rect
              x="9"
              y="9"
              width="982"
              height="982"
              fill="none"
              stroke={color}
              strokeOpacity={subOp}
              strokeWidth="0.75"
              vectorEffect="non-scaling-stroke"
            />
          </>
        ) : null}

        {frame === 'corner-ticks' ? (
          <rect
            x="6"
            y="6"
            width="988"
            height="988"
            fill="none"
            stroke={color}
            strokeOpacity={subOp * 0.85}
            strokeWidth="0.8"
            vectorEffect="non-scaling-stroke"
          />
        ) : null}

        {frame === 'filigree' || frame === 'ornate-brass' ? (
          <>
            <rect
              x="2"
              y="2"
              width="996"
              height="996"
              fill="none"
              stroke={color}
              strokeOpacity={mainOp}
              strokeWidth="1.4"
              vectorEffect="non-scaling-stroke"
            />
            <rect
              x="10"
              y="10"
              width="980"
              height="980"
              fill="none"
              stroke={color}
              strokeOpacity={subOp}
              strokeWidth="0.7"
              vectorEffect="non-scaling-stroke"
            />
          </>
        ) : null}

        {frame === 'scroll-edge' ? (
          <>
            <line
              x1="0"
              y1="2"
              x2="1000"
              y2="2"
              stroke={color}
              strokeOpacity={mainOp}
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
            <line
              x1="0"
              y1="9"
              x2="1000"
              y2="9"
              stroke={color}
              strokeOpacity={subOp}
              strokeWidth="0.8"
              vectorEffect="non-scaling-stroke"
            />
            <line
              x1="0"
              y1="991"
              x2="1000"
              y2="991"
              stroke={color}
              strokeOpacity={subOp}
              strokeWidth="0.8"
              vectorEffect="non-scaling-stroke"
            />
            <line
              x1="0"
              y1="998"
              x2="1000"
              y2="998"
              stroke={color}
              strokeOpacity={mainOp}
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
          </>
        ) : null}
      </svg>

      {/* Fixed-aspect corner ornaments so they never stretch across A4/Wide formats */}
      {frame === 'corner-ticks' ? (
        <>
          <CornerTick pos="tl" color={color} opacity={mainOp} />
          <CornerTick pos="tr" color={color} opacity={mainOp} />
          <CornerTick pos="bl" color={color} opacity={mainOp} />
          <CornerTick pos="br" color={color} opacity={mainOp} />
        </>
      ) : null}

      {frame === 'filigree' ? (
        <>
          <CornerFiligree pos="tl" color={color} opacity={mainOp + 0.12} />
          <CornerFiligree pos="tr" color={color} opacity={mainOp + 0.12} />
          <CornerFiligree pos="bl" color={color} opacity={mainOp + 0.12} />
          <CornerFiligree pos="br" color={color} opacity={mainOp + 0.12} />
        </>
      ) : null}

      {frame === 'ornate-brass' ? (
        <>
          <CornerBrass pos="tl" color={color} opacity={mainOp + 0.16} />
          <CornerBrass pos="tr" color={color} opacity={mainOp + 0.16} />
          <CornerBrass pos="bl" color={color} opacity={mainOp + 0.16} />
          <CornerBrass pos="br" color={color} opacity={mainOp + 0.16} />
        </>
      ) : null}

      {frame === 'scroll-edge' ? (
        <>
          <ScrollCorner pos="tl" color={color} opacity={mainOp + 0.14} />
          <ScrollCorner pos="tr" color={color} opacity={mainOp + 0.14} />
          <ScrollCorner pos="bl" color={color} opacity={mainOp + 0.14} />
          <ScrollCorner pos="br" color={color} opacity={mainOp + 0.14} />
        </>
      ) : null}
    </div>
  )
}

function cornerTransform(pos: 'tl' | 'tr' | 'bl' | 'br'): string {
  switch (pos) {
    case 'tl':
      return ''
    case 'tr':
      return 'scaleX(-1)'
    case 'bl':
      return 'scaleY(-1)'
    case 'br':
      return 'scale(-1, -1)'
  }
}

function cornerStyle(pos: 'tl' | 'tr' | 'bl' | 'br', size: number, offset = -1): React.CSSProperties {
  return {
    position: 'absolute',
    width: `${size}px`,
    height: `${size}px`,
    top: pos === 'tl' || pos === 'tr' ? `${offset}px` : undefined,
    bottom: pos === 'bl' || pos === 'br' ? `${offset}px` : undefined,
    left: pos === 'tl' || pos === 'bl' ? `${offset}px` : undefined,
    right: pos === 'tr' || pos === 'br' ? `${offset}px` : undefined,
    transform: cornerTransform(pos) || undefined,
    display: 'block',
  }
}

function CornerTick({ pos, color, opacity }: { pos: 'tl' | 'tr' | 'bl' | 'br'; color: string; opacity: number }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke={color} strokeOpacity={opacity} style={cornerStyle(pos, 20, -2)}>
      <path d="M1 14V1h13" strokeWidth="1.6" />
      <circle cx="5" cy="5" r="1.2" fill={color} stroke="none" />
    </svg>
  )
}

function CornerFiligree({ pos, color, opacity }: { pos: 'tl' | 'tr' | 'bl' | 'br'; color: string; opacity: number }) {
  return (
    <svg viewBox="0 0 36 36" fill="none" stroke={color} strokeOpacity={opacity} style={cornerStyle(pos, 32, -1)}>
      <path d="M2 28V10C2 5.6 5.6 2 10 2h18" strokeWidth="1.2" />
      <path d="M6 20V11C6 8.2 8.2 6 11 6h9" strokeWidth="0.85" />
      <path d="M2 10c4 0 8-4 8-8" strokeWidth="0.9" />
      <polygon points="8,8 10.5,10.5 8,13 5.5,10.5" fill={color} fillOpacity="0.65" stroke="none" />
    </svg>
  )
}

function CornerBrass({ pos, color, opacity }: { pos: 'tl' | 'tr' | 'bl' | 'br'; color: string; opacity: number }) {
  return (
    <svg viewBox="0 0 40 40" fill="none" stroke={color} strokeOpacity={opacity} style={cornerStyle(pos, 36, -1)}>
      <path d="M2 32V2h30" strokeWidth="1.4" />
      <path d="M7 22V7h15" strokeWidth="0.9" />
      <rect x="2" y="2" width="10" height="10" strokeWidth="1.1" />
      <polygon points="7,4.2 9.8,7 7,9.8 4.2,7" fill={color} fillOpacity="0.72" stroke="none" />
      <line x1="12" y1="7" x2="26" y2="7" strokeWidth="0.75" />
      <line x1="7" y1="12" x2="7" y2="26" strokeWidth="0.75" />
      <circle cx="29" cy="7" r="1.3" fill={color} stroke="none" />
      <circle cx="7" cy="29" r="1.3" fill={color} stroke="none" />
    </svg>
  )
}

function ScrollCorner({ pos, color, opacity }: { pos: 'tl' | 'tr' | 'bl' | 'br'; color: string; opacity: number }) {
  return (
    <svg viewBox="0 0 28 28" fill="none" stroke={color} strokeOpacity={opacity} style={cornerStyle(pos, 26, -1)}>
      <path d="M2 18V2h16" strokeWidth="1.4" />
      <path d="M2 10h8V2" strokeWidth="1" />
      <path d="M10 10h6V2" strokeWidth="0.75" strokeOpacity={opacity * 0.7} />
      <path d="M2 16h8v-6" strokeWidth="0.75" strokeOpacity={opacity * 0.7} />
    </svg>
  )
}
