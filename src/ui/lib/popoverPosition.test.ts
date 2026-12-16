import { describe, expect, it } from 'vitest'
import { computePopoverPosition } from './popoverPosition'

describe('computePopoverPosition', () => {
  const viewport = { width: 1440, height: 900 }
  const panel = { width: 224, height: 180 }

  it('places align="left" below the trigger with top left origin', () => {
    const pos = computePopoverPosition(
      { top: 100, bottom: 136, left: 40, right: 160, width: 120, height: 36 },
      panel,
      viewport,
      { align: 'left' },
    )
    expect(pos).toEqual({
      top: 142,
      left: 40,
      placement: 'bottom',
      transformOrigin: 'top left',
    })
  })

  it('places align="right" flush with trigger right edge and top right origin', () => {
    const pos = computePopoverPosition(
      { top: 100, bottom: 136, left: 900, right: 1020, width: 120, height: 36 },
      panel,
      viewport,
      { align: 'right' },
    )
    expect(pos).toEqual({
      top: 142,
      left: 1020 - 224,
      placement: 'bottom',
      transformOrigin: 'top right',
    })
  })

  it('clamps horizontally inside viewport margins on left and right edges', () => {
    const leftEdge = computePopoverPosition(
      { top: 100, bottom: 136, left: 2, right: 80, width: 78, height: 36 },
      panel,
      viewport,
      { align: 'right', marginPx: 12 },
    )
    expect(leftEdge.left).toBe(12)

    const rightEdge = computePopoverPosition(
      { top: 100, bottom: 136, left: 1350, right: 1435, width: 85, height: 36 },
      panel,
      viewport,
      { align: 'left', marginPx: 12 },
    )
    expect(rightEdge.left).toBe(1440 - 224 - 12)
  })

  it('flips upward when bottom space overflows and updates transformOrigin', () => {
    const pos = computePopoverPosition(
      { top: 780, bottom: 816, left: 900, right: 1020, width: 120, height: 36 },
      panel,
      viewport,
      { align: 'right', offsetPx: 6, marginPx: 12 },
    )
    expect(pos).toEqual({
      top: 780 - 6 - 180,
      left: 1020 - 224,
      placement: 'top',
      transformOrigin: 'bottom right',
    })

    const posLeft = computePopoverPosition(
      { top: 780, bottom: 816, left: 80, right: 200, width: 120, height: 36 },
      panel,
      viewport,
      { align: 'left', offsetPx: 6, marginPx: 12 },
    )
    expect(posLeft.placement).toBe('top')
    expect(posLeft.transformOrigin).toBe('bottom left')
  })

  it('clamps cleanly inside a very small viewport without negative coordinates', () => {
    const pos = computePopoverPosition(
      { top: 60, bottom: 90, left: 4, right: 64, width: 60, height: 30 },
      { width: 280, height: 320 },
      { width: 240, height: 260 },
      { align: 'right', marginPx: 12 },
    )
    expect(pos.left).toBe(12)
    expect(pos.top).toBe(12)
  })
})
