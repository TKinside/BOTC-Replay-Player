import {
  isIllustratedCornerOrnament,
  resolveOrnamentImageUrl,
  type MakerFrameId,
} from '@/lib/maker/themes'
import type {
  MakerBorderLineStyle,
  MakerCornerOrnamentId,
  MakerVectorCornerId,
} from '@/lib/maker/types'

export type ResolvedCornerOrnamentId = Exclude<MakerCornerOrnamentId, 'auto'>
export type ResolvedBorderLineStyle = Exclude<MakerBorderLineStyle, 'auto'>

function mapLegacyFrame(frame: MakerFrameId): {
  cornerId: ResolvedCornerOrnamentId
  borderLine: ResolvedBorderLineStyle
} {
  switch (frame) {
    case 'none':
      return { cornerId: 'none', borderLine: 'none' }
    case 'single':
      return { cornerId: 'none', borderLine: 'single' }
    case 'double':
      return { cornerId: 'none', borderLine: 'double' }
    case 'corner-ticks':
      return { cornerId: 'art-deco', borderLine: 'single' }
    case 'filigree':
      return { cornerId: 'filigree', borderLine: 'double' }
    case 'ornate-brass':
      return { cornerId: 'brass-gear', borderLine: 'double' }
    case 'scroll-edge':
      return { cornerId: 'chinese-cloud', borderLine: 'double' }
  }
}

/**
 * Corner ornament & paper border overlay shared by Front, Back, and Night-Order sheets.
 * Render priority:
 * 1. Custom full-sheet transparent overlay PNG/WebP (`customOverlayUrl`)
 * 2. Custom single top-left transparent corner (`customCornerUrl`) or 12 built-in illustrated RGBA WebPs
 * 3. Crisp inline vector SVG corners & border lines (ideal for minimal / ink-saver themes)
 */
export function SheetFrameOverlay({
  frame,
  cornerId: cornerIdProp,
  borderLine: borderLineProp,
  cornerSize = 42,
  artSize = 188,
  sheetWidthPx = 794,
  customCornerUrl = '',
  customOverlayUrl = '',
  opacity,
  color,
  isDark = false,
  inset = 0,
  artInset = 0,
  selected = false,
  zIndex = 6,
  boundsStyle,
}: {
  frame?: MakerFrameId
  cornerId?: ResolvedCornerOrnamentId
  borderLine?: ResolvedBorderLineStyle
  cornerSize?: number
  artSize?: number
  sheetWidthPx?: number
  customCornerUrl?: string
  customOverlayUrl?: string
  opacity?: number
  color: string
  isDark?: boolean
  inset?: number
  artInset?: number
  selected?: boolean
  zIndex?: number
  /** Optional override for outer container positioning (e.g. non-bleed constrained between night strips). */
  boundsStyle?: { left?: number; right?: number; top?: number; bottom?: number }
}) {
  const legacy = frame ? mapLegacyFrame(frame) : { cornerId: 'none' as const, borderLine: 'none' as const }
  const resolvedCorner = cornerIdProp ?? legacy.cornerId
  const resolvedBorder = borderLineProp ?? legacy.borderLine

  const hasCustomOverlay = Boolean(customOverlayUrl?.trim())
  const hasCustomCorner = Boolean(customCornerUrl?.trim())
  const builtInArtUrl =
    !hasCustomOverlay && !hasCustomCorner && isIllustratedCornerOrnament(resolvedCorner)
      ? resolveOrnamentImageUrl(resolvedCorner)
      : null
  const activeCornerImageUrl = hasCustomCorner ? customCornerUrl.trim() : builtInArtUrl

  if (
    !hasCustomOverlay &&
    !activeCornerImageUrl &&
    resolvedCorner === 'none' &&
    resolvedBorder === 'none' &&
    !selected
  ) {
    return null
  }

  const baseOp =
    typeof opacity === 'number' && Number.isFinite(opacity)
      ? Math.max(0.05, Math.min(1, opacity))
      : activeCornerImageUrl || hasCustomOverlay
        ? 0.96
        : isDark
          ? 0.58
          : 0.72
  const lineMainOp = Math.min(1, baseOp * 0.78)
  const lineSubOp = Math.min(1, baseOp * 0.44)
  const safeVectorSize = Math.max(24, Math.min(84, cornerSize))
  const scaleFactor = Math.max(0.7, Math.min(1.3, (sheetWidthPx || 794) / 794))
  const scaledArtPx = Math.round(Math.max(100, Math.min(280, artSize || 188)) * scaleFactor)

  const containerLeft = boundsStyle?.left ?? 0
  const containerRight = boundsStyle?.right ?? 0
  const containerTop = boundsStyle?.top ?? 0
  const containerBottom = boundsStyle?.bottom ?? 0
  const lineInset = activeCornerImageUrl || hasCustomOverlay ? Math.max(8, inset) : inset
  const artEdge = Math.round(artInset) - 2

  return (
    <div
      aria-hidden="true"
      data-maker-ornament={hasCustomOverlay ? 'custom-overlay' : hasCustomCorner ? 'custom-corner' : resolvedCorner}
      style={{
        position: 'absolute',
        top: `${containerTop}px`,
        right: `${containerRight}px`,
        bottom: `${containerBottom}px`,
        left: `${containerLeft}px`,
        overflow: 'hidden',
        pointerEvents: 'none',
        zIndex,
      }}
    >
      {selected ? (
        <div
          data-maker-export-ignore="true"
          style={{
            position: 'absolute',
            inset: '4px',
            borderRadius: '3px',
            border: '1.5px dashed #C9A24E',
            pointerEvents: 'none',
          }}
        />
      ) : null}

      {resolvedBorder !== 'none' ? (
        <svg
          width="100%"
          height="100%"
          viewBox="0 0 1000 1000"
          preserveAspectRatio="none"
          style={{
            position: 'absolute',
            top: `${lineInset}px`,
            right: `${lineInset}px`,
            bottom: `${lineInset}px`,
            left: `${lineInset}px`,
            width: `calc(100% - ${lineInset * 2}px)`,
            height: `calc(100% - ${lineInset * 2}px)`,
            display: 'block',
            overflow: 'visible',
          }}
        >
          <rect
            x="2"
            y="2"
            width="996"
            height="996"
            fill="none"
            stroke={color}
            strokeOpacity={lineMainOp}
            strokeWidth={resolvedBorder === 'double' ? '1.45' : '1.15'}
            vectorEffect="non-scaling-stroke"
          />
          {resolvedBorder === 'double' ? (
            <rect
              x="9"
              y="9"
              width="982"
              height="982"
              fill="none"
              stroke={color}
              strokeOpacity={lineSubOp}
              strokeWidth="0.75"
              vectorEffect="non-scaling-stroke"
            />
          ) : null}
        </svg>
      ) : null}

      {hasCustomOverlay ? (
        <img
          src={customOverlayUrl.trim()}
          alt=""
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'fill',
            opacity: baseOp,
            pointerEvents: 'none',
            display: 'block',
          }}
        />
      ) : activeCornerImageUrl ? (
        <>
          {(['tl', 'tr', 'bl', 'br'] as const).map((pos) => (
            <img
              key={pos}
              src={activeCornerImageUrl}
              alt=""
              style={{
                position: 'absolute',
                width: `${scaledArtPx}px`,
                height: `${scaledArtPx}px`,
                objectFit: 'contain',
                objectPosition: 'top left',
                top: pos === 'tl' || pos === 'tr' ? `${artEdge}px` : undefined,
                bottom: pos === 'bl' || pos === 'br' ? `${artEdge}px` : undefined,
                left: pos === 'tl' || pos === 'bl' ? `${artEdge}px` : undefined,
                right: pos === 'tr' || pos === 'br' ? `${artEdge}px` : undefined,
                transform: cornerTransform(pos) || undefined,
                transformOrigin: 'center center',
                opacity: baseOp,
                pointerEvents: 'none',
                display: 'block',
              }}
            />
          ))}
        </>
      ) : resolvedCorner !== 'none' && !isIllustratedCornerOrnament(resolvedCorner) ? (
        <div style={{ position: 'absolute', inset: `${inset}px`, pointerEvents: 'none' }}>
          <CornerOrnament pos="tl" id={resolvedCorner} size={safeVectorSize} color={color} opacity={baseOp} />
          <CornerOrnament pos="tr" id={resolvedCorner} size={safeVectorSize} color={color} opacity={baseOp} />
          <CornerOrnament pos="bl" id={resolvedCorner} size={safeVectorSize} color={color} opacity={baseOp} />
          <CornerOrnament pos="br" id={resolvedCorner} size={safeVectorSize} color={color} opacity={baseOp} />
        </div>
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
    overflow: 'visible',
  }
}

type VectorCornerId = MakerVectorCornerId

function CornerOrnament({
  pos,
  id,
  size,
  color,
  opacity,
}: {
  pos: 'tl' | 'tr' | 'bl' | 'br'
  id: VectorCornerId
  size: number
  color: string
  opacity: number
}) {
  const style = cornerStyle(pos, size, -1)
  switch (id) {
    case 'filigree':
      return (
        <svg viewBox="0 0 48 48" fill="none" stroke={color} strokeOpacity={opacity} style={style}>
          <path d="M2 42V14C2 7.4 7.4 2 14 2h28" strokeWidth="1.5" />
          <path d="M7 34V15C7 10.6 10.6 7 15 7h19" strokeWidth="0.9" />
          <path d="M2 14c5.5 0 12-6.5 12-12" strokeWidth="1.05" />
          <path d="M14 7c-2.5 5-2 10 3 10 3.2 0 4.5-2.6 2.8-4.5-1.5-1.7-4.5-.8-4.3 1.4" strokeWidth="0.85" />
          <path d="M7 14c5-2.5 10-2 10 3 0 3.2-2.6 4.5-4.5 2.8-1.7-1.5-.8-4.5 1.4-4.3" strokeWidth="0.85" />
          <polygon points="9,9 12.2,12.2 9,15.4 5.8,12.2" fill={color} fillOpacity={opacity * 0.78} stroke="none" />
          <circle cx="43" cy="2" r="1.6" fill={color} fillOpacity={opacity * 0.85} stroke="none" />
          <circle cx="2" cy="43" r="1.6" fill={color} fillOpacity={opacity * 0.85} stroke="none" />
        </svg>
      )

    case 'brass-gear':
      return (
        <svg viewBox="0 0 48 48" fill="none" stroke={color} strokeOpacity={opacity} style={style}>
          <path d="M2 44V2h42" strokeWidth="1.7" />
          <path d="M6 34V6h28" strokeWidth="0.85" strokeOpacity={opacity * 0.75} />
          <path d="M2 22a20 20 0 0 0 20-20" strokeWidth="1.3" />
          <path d="M2 16a14 14 0 0 0 14-14" strokeWidth="0.95" />
          <path d="M8.5 20.6l2.4 3.4 2.4-1.3-1.2-3.9" strokeWidth="1.05" fill={color} fillOpacity={opacity * 0.25} />
          <path d="M16.2 16.2l3 2.8 1.9-1.9-2.8-3" strokeWidth="1.05" fill={color} fillOpacity={opacity * 0.25} />
          <path d="M20.6 8.5l3.4 2.4-1.3 2.4-3.9-1.2" strokeWidth="1.05" fill={color} fillOpacity={opacity * 0.25} />
          <circle cx="6.5" cy="6.5" r="3" strokeWidth="1.1" fill={color} fillOpacity={opacity * 0.22} />
          <circle cx="6.5" cy="6.5" r="1.2" fill={color} stroke="none" />
          <circle cx="38" cy="6" r="1.4" fill={color} stroke="none" />
          <circle cx="6" cy="38" r="1.4" fill={color} stroke="none" />
          <circle cx="44" cy="2" r="1.4" fill={color} stroke="none" />
          <circle cx="2" cy="44" r="1.4" fill={color} stroke="none" />
        </svg>
      )

    case 'gothic-arch':
      return (
        <svg viewBox="0 0 48 48" fill="none" stroke={color} strokeOpacity={opacity} style={style}>
          <path d="M2 45V2h43" strokeWidth="1.5" />
          <path d="M2 20L20 2" strokeWidth="1.05" />
          <path d="M6 34V16C6 10 10 6 16 6h18" strokeWidth="1" />
          <path d="M6 16Q14 14 16 6" strokeWidth="1.1" />
          <path d="M2 30Q10 26 12 18Q18 14 26 12Q30 6 32 2" strokeWidth="0.75" strokeOpacity={opacity * 0.72} />
          <path
            d="M11 4.5L12.1 9.9 17.5 11 12.1 12.1 11 17.5 9.9 12.1 4.5 11 9.9 9.9Z"
            fill={color}
            fillOpacity={opacity * 0.85}
            stroke="none"
          />
          <circle cx="41" cy="6" r="1.2" fill={color} stroke="none" />
          <circle cx="6" cy="41" r="1.2" fill={color} stroke="none" />
        </svg>
      )

    case 'chinese-cloud':
      return (
        <svg viewBox="0 0 48 48" fill="none" stroke={color} strokeOpacity={opacity} style={style}>
          <path d="M2 44V2h42" strokeWidth="1.8" />
          <path d="M2 14h12V2" strokeWidth="1.25" />
          <path d="M6 10h4V6" strokeWidth="1.05" />
          <path d="M14 14h10V6h18" strokeWidth="1" />
          <path d="M14 14v10H6v18" strokeWidth="1" />
          <path d="M19 19c3.5-3.5 8-3 8.5 1 .4 3.2-3 4.8-5.2 2.8" strokeWidth="0.95" />
          <path d="M19 19c-3.5 3.5-3 8 1 8.5 3.2.4 4.8-3 2.8-5.2" strokeWidth="0.95" />
          <rect x="2" y="2" width="4" height="4" fill={color} fillOpacity={opacity * 0.72} stroke="none" />
        </svg>
      )

    case 'botanical':
      return (
        <svg viewBox="0 0 48 48" fill="none" stroke={color} strokeOpacity={opacity} style={style}>
          <path d="M4 44C4 22 14 4 44 4" strokeWidth="1.15" />
          <path d="M4 4C8 4 12 8 12 12C8 12 4 8 4 4Z" fill={color} fillOpacity={opacity * 0.65} strokeWidth="0.9" />
          <path d="M18 9c2.5-3.2 6.5-4 8.5-2.5-1.6 2.8-5 4.2-8.5 2.5Z" fill={color} fillOpacity={opacity * 0.4} strokeWidth="0.85" />
          <path d="M29 6c2.2-2.6 5.6-3.2 7.5-1.8-1.4 2.3-4.6 3.3-7.5 1.8Z" fill={color} fillOpacity={opacity * 0.36} strokeWidth="0.8" />
          <path d="M22 11c1.8 2.6 4.8 3.6 7 2.8-1.2-2.4-4-3.8-7-2.8Z" fill={color} fillOpacity={opacity * 0.32} strokeWidth="0.8" />
          <path d="M9 18c-3.2 2.5-4 6.5-2.5 8.5 2.8-1.6 4.2-5 2.5-8.5Z" fill={color} fillOpacity={opacity * 0.4} strokeWidth="0.85" />
          <path d="M6 29c-2.6 2.2-3.2 5.6-1.8 7.5 2.3-1.4 3.3-4.6 1.8-7.5Z" fill={color} fillOpacity={opacity * 0.36} strokeWidth="0.8" />
          <path d="M11 22c2.6 1.8 3.6 4.8 2.8 7-2.4-1.2-3.8-4-2.8-7Z" fill={color} fillOpacity={opacity * 0.32} strokeWidth="0.8" />
          <circle cx="44" cy="4" r="1.4" fill={color} stroke="none" />
          <circle cx="4" cy="44" r="1.4" fill={color} stroke="none" />
        </svg>
      )

    case 'astral-compass':
      return (
        <svg viewBox="0 0 48 48" fill="none" stroke={color} strokeOpacity={opacity} style={style}>
          <path d="M2 30A28 28 0 0 0 30 2" strokeWidth="1.2" />
          <path d="M2 22A20 20 0 0 0 22 2" strokeWidth="0.8" strokeDasharray="2.5 2.5" />
          <line x1="2" y1="2" x2="34" y2="2" strokeWidth="1.15" />
          <line x1="2" y1="2" x2="2" y2="34" strokeWidth="1.15" />
          <line x1="26" y1="12" x2="29" y2="14" strokeWidth="0.9" />
          <line x1="21" y1="21" x2="24" y2="24" strokeWidth="0.9" />
          <line x1="12" y1="26" x2="14" y2="29" strokeWidth="0.9" />
          <path
            d="M11 3L12.6 9.4 19 11 12.6 12.6 11 19 9.4 12.6 3 11 9.4 9.4Z"
            fill={color}
            fillOpacity={opacity * 0.85}
            stroke="none"
          />
          <circle cx="38" cy="2" r="1.4" fill={color} stroke="none" />
          <circle cx="2" cy="38" r="1.4" fill={color} stroke="none" />
          <circle cx="26" cy="26" r="1" fill={color} stroke="none" />
        </svg>
      )

    case 'art-deco':
      return (
        <svg viewBox="0 0 48 48" fill="none" stroke={color} strokeOpacity={opacity} style={style}>
          <path d="M2 42V2h40" strokeWidth="1.8" />
          <path d="M7 32V7h25" strokeWidth="1.1" />
          <path d="M12 22V12h10" strokeWidth="0.9" />
          <polygon points="7,7 12,7 7,12" fill={color} fillOpacity={opacity * 0.82} stroke="none" />
          <line x1="15" y1="2" x2="2" y2="15" strokeWidth="0.85" />
          <polygon points="15,15 18,18 15,21 12,18" fill={color} fillOpacity={opacity * 0.7} stroke="none" />
          <circle cx="44" cy="2" r="1.5" fill={color} stroke="none" />
          <circle cx="2" cy="44" r="1.5" fill={color} stroke="none" />
        </svg>
      )
  }
}
