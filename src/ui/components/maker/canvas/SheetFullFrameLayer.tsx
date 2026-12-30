import type { MakerThemeInset } from '@/lib/maker/themes'

export interface SheetFullFrameLayerProps {
  imageUrl: string
  thickness: number
  opacity: number
  sheetWidthPx: number
  sheetHeightPx: number
  /** Base safe-area margins at 100% thickness, already scaled to current sheet dimensions. */
  baseSafeInset: MakerThemeInset
  selected?: boolean
  zIndex?: number
  frameId?: string
}

/**
 * Full-page transparent ornamental/scenic frame layer.
 * - At 100% thickness: single edge-bleeding image (-1px anti-seam bleed inside overflow:hidden).
 * - At 101–120% thickness: 8-slice border assembly (4 corners scale outward from their outer corner,
 *   4 middle edge bands thicken inward without clipping central crests or outer edges).
 */
export function SheetFullFrameLayer({
  imageUrl,
  thickness,
  opacity,
  sheetWidthPx,
  sheetHeightPx,
  baseSafeInset,
  selected = false,
  zIndex = 6,
  frameId,
}: SheetFullFrameLayerProps) {
  const safeOpacity = Math.max(0, Math.min(1, opacity / 100))
  const safeThickness = Math.max(100, Math.min(120, Number.isFinite(thickness) ? thickness : 100))
  const s = safeThickness / 100

  if (!imageUrl || (safeOpacity <= 0 && !selected)) {
    return null
  }

  const w = Math.max(100, Math.round(sheetWidthPx))
  const h = Math.max(100, Math.round(sheetHeightPx))

  // Slice corner dimensions derived from base safe box so side rails & crests scale smoothly without clipping.
  const cw = Math.min(Math.round(w * 0.28), Math.max(baseSafeInset.left, baseSafeInset.right) + 16)
  const ch = Math.min(Math.round(h * 0.24), Math.max(baseSafeInset.top, baseSafeInset.bottom) + 16)
  const midSrcW = Math.max(1, w - cw * 2)
  const midSrcH = Math.max(1, h - ch * 2)

  const outCw = cw * s
  const outCh = ch * s
  const outMidW = Math.max(1, w - outCw * 2)
  const outMidH = Math.max(1, h - outCh * 2)

  const bleed = 1

  const renderSlice = (
    key: string,
    box: { left: number; top: number; width: number; height: number },
    imgRect: { left: number; top: number; width: number; height: number },
  ) => (
    <div
      key={key}
      style={{
        position: 'absolute',
        left: `${box.left}px`,
        top: `${box.top}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
        overflow: 'hidden',
        pointerEvents: 'none',
      }}
    >
      <img
        src={imageUrl}
        alt=""
        style={{
          position: 'absolute',
          left: `${imgRect.left}px`,
          top: `${imgRect.top}px`,
          width: `${imgRect.width}px`,
          height: `${imgRect.height}px`,
          maxWidth: 'none',
          maxHeight: 'none',
          objectFit: 'fill',
          display: 'block',
          pointerEvents: 'none',
        }}
      />
    </div>
  )

  return (
    <div
      aria-hidden="true"
      data-maker-full-frame={frameId || 'active'}
      data-maker-frame-thickness={Math.round(safeThickness)}
      style={{
        position: 'absolute',
        inset: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
        zIndex,
        opacity: safeOpacity,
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
            zIndex: 2,
          }}
        />
      ) : null}

      {safeThickness <= 100.1 ? (
        <img
          src={imageUrl}
          alt=""
          style={{
            position: 'absolute',
            top: `-${bleed}px`,
            left: `-${bleed}px`,
            width: `calc(100% + ${bleed * 2}px)`,
            height: `calc(100% + ${bleed * 2}px)`,
            maxWidth: 'none',
            maxHeight: 'none',
            objectFit: 'fill',
            display: 'block',
            pointerEvents: 'none',
          }}
        />
      ) : (
        <>
          {/* 4 scaled corners anchored to each outer sheet edge with 1px anti-seam overlap */}
          {renderSlice(
            'tl',
            { left: -bleed, top: -bleed, width: outCw + bleed + 0.6, height: outCh + bleed + 0.6 },
            { left: 0, top: 0, width: w * s, height: h * s },
          )}
          {renderSlice(
            'tr',
            { left: w - outCw - 0.6, top: -bleed, width: outCw + bleed + 0.6, height: outCh + bleed + 0.6 },
            { left: outCw - w * s + 0.6, top: 0, width: w * s, height: h * s },
          )}
          {renderSlice(
            'bl',
            { left: -bleed, top: h - outCh - 0.6, width: outCw + bleed + 0.6, height: outCh + bleed + 0.6 },
            { left: 0, top: outCh - h * s + 0.6, width: w * s, height: h * s },
          )}
          {renderSlice(
            'br',
            { left: w - outCw - 0.6, top: h - outCh - 0.6, width: outCw + bleed + 0.6, height: outCh + bleed + 0.6 },
            { left: outCw - w * s + 0.6, top: outCh - h * s + 0.6, width: w * s, height: h * s },
          )}

          {/* 4 middle edge bands thickened inward along perpendicular axis, fitted cleanly between corners */}
          {(() => {
            const sx = outMidW / midSrcW
            const sy = outMidH / midSrcH
            return (
              <>
                {renderSlice(
                  'top',
                  { left: outCw - 0.4, top: -bleed, width: outMidW + 0.8, height: outCh + bleed },
                  { left: -(cw * sx) + 0.4, top: 0, width: w * sx, height: h * s },
                )}
                {renderSlice(
                  'bottom',
                  { left: outCw - 0.4, top: h - outCh, width: outMidW + 0.8, height: outCh + bleed },
                  { left: -(cw * sx) + 0.4, top: outCh - h * s, width: w * sx, height: h * s },
                )}
                {renderSlice(
                  'left',
                  { left: -bleed, top: outCh - 0.4, width: outCw + bleed, height: outMidH + 0.8 },
                  { left: 0, top: -(ch * sy) + 0.4, width: w * s, height: h * sy },
                )}
                {renderSlice(
                  'right',
                  { left: w - outCw, top: outCh - 0.4, width: outCw + bleed, height: outMidH + 0.8 },
                  { left: outCw - w * s, top: -(ch * sy) + 0.4, width: w * s, height: h * sy },
                )}
              </>
            )
          })()}
        </>
      )}
    </div>
  )
}
