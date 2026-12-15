export const SEAT_DRAG_THRESHOLD_PX = 6
export const SEAT_SWAP_SNAP_RADIUS_PX = 24

export interface SeatClientRect {
  playerId: string
  left: number
  top: number
  right: number
  bottom: number
  centerX: number
  centerY: number
}

/**
 * Determine which target seat a dragged seat should swap with at `(pointerX, pointerY)`.
 * Prefers direct hit inside a seat bounding box, then nearest seat center within 24px margin.
 */
export function findClosestSwapTargetSeat(
  pointerX: number,
  pointerY: number,
  seatRects: readonly SeatClientRect[],
  draggingPlayerId: string,
): string | null {
  let directMatchId: string | null = null
  let directDistSq = Infinity

  let nearestId: string | null = null
  let nearestDistSq = Infinity

  for (const rect of seatRects) {
    if (rect.playerId === draggingPlayerId) continue

    const dx = pointerX - rect.centerX
    const dy = pointerY - rect.centerY
    const distSq = dx * dx + dy * dy

    const insideDirect =
      pointerX >= rect.left &&
      pointerX <= rect.right &&
      pointerY >= rect.top &&
      pointerY <= rect.bottom

    if (insideDirect && distSq < directDistSq) {
      directDistSq = distSq
      directMatchId = rect.playerId
    }

    const insideExpanded =
      pointerX >= rect.left - SEAT_SWAP_SNAP_RADIUS_PX &&
      pointerX <= rect.right + SEAT_SWAP_SNAP_RADIUS_PX &&
      pointerY >= rect.top - SEAT_SWAP_SNAP_RADIUS_PX &&
      pointerY <= rect.bottom + SEAT_SWAP_SNAP_RADIUS_PX

    if (insideExpanded && distSq < nearestDistSq) {
      nearestDistSq = distSq
      nearestId = rect.playerId
    }
  }

  return directMatchId ?? nearestId
}
