/**
 * Pure positioning geometry for origin-anchored popovers.
 * Pure module: no React, no DOM access.
 */

export type PopoverAlign = 'left' | 'right'
export type PopoverPlacement = 'bottom' | 'top'

export interface PopoverAnchorRect {
  top: number
  bottom: number
  left: number
  right: number
  width: number
  height: number
}

export interface PopoverSize {
  width: number
  height: number
}

export interface PopoverViewport {
  width: number
  height: number
}

export interface PopoverPositionOptions {
  align?: PopoverAlign
  offsetPx?: number
  marginPx?: number
}

export interface PopoverPositionResult {
  top: number
  left: number
  placement: PopoverPlacement
  transformOrigin: string
}

function clamp(value: number, min: number, max: number): number {
  if (value < min) return min
  if (value > max) return max
  return value
}

/**
 * Computes fixed viewport coordinates and origin for an anchored popover,
 * clamping within viewport margins and flipping above when bottom space overflows.
 */
export function computePopoverPosition(
  anchor: PopoverAnchorRect,
  panel: PopoverSize,
  viewport: PopoverViewport,
  options: PopoverPositionOptions = {},
): PopoverPositionResult {
  const align = options.align ?? 'right'
  const offsetPx = options.offsetPx ?? 6
  const marginPx = options.marginPx ?? 12

  const maxLeft = Math.max(marginPx, viewport.width - panel.width - marginPx)
  const rawLeft = align === 'left' ? anchor.left : anchor.right - panel.width
  const left = clamp(rawLeft, marginPx, maxLeft)

  const bottomTop = anchor.bottom + offsetPx
  const topSpace = anchor.top - offsetPx
  const bottomSpace = viewport.height - bottomTop
  const fitsBottom = bottomTop + panel.height <= viewport.height - marginPx
  const fitsTop = topSpace - panel.height >= marginPx
  const preferTop = !fitsBottom && (fitsTop || topSpace > bottomSpace)

  const placement: PopoverPlacement = preferTop ? 'top' : 'bottom'
  const rawTop = preferTop ? anchor.top - offsetPx - panel.height : bottomTop
  const maxTop = Math.max(marginPx, viewport.height - panel.height - marginPx)
  const top = clamp(rawTop, marginPx, maxTop)

  const originY = placement === 'bottom' ? 'top' : 'bottom'
  const originX = align === 'left' ? 'left' : 'right'

  return {
    top,
    left,
    placement,
    transformOrigin: `${originY} ${originX}`,
  }
}
