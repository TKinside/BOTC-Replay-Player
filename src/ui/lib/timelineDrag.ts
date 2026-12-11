export interface DragDropTarget {
  phaseId: string
  index: number
}

export interface DragPhaseRect {
  phaseId: string
  top: number
  bottom: number
  isExpanded: boolean
  eventCount: number
}

export interface DragItemRect {
  eventId: string
  phaseId: string
  index: number
  top: number
  bottom: number
}

export const MOUSE_DRAG_THRESHOLD_PX = 5
export const TOUCH_HANDLE_DRAG_THRESHOLD_PX = 4
export const TOUCH_HANDLE_HOLD_ACTIVATE_MS = 180
export const TOUCH_BODY_LONG_PRESS_MS = 260
export const TOUCH_SCROLL_CANCEL_PX = 8
export const AUTO_SCROLL_EDGE_PX = 72
export const AUTO_SCROLL_MAX_STEP_PX = 14
export const HORIZONTAL_CANCEL_MARGIN_PX = 64

/**
 * Determine whether pointer movement from its origin meets the activation or
 * scroll-cancel Euclidean distance threshold.
 */
export function hasExceededDragThreshold(
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  thresholdPx: number,
): boolean {
  return Math.hypot(currentX - startX, currentY - startY) >= thresholdPx
}

/**
 * Return true when dropping at `target` would leave the dragged event in its
 * exact current slot (before itself or immediately after itself).
 */
export function isNoOpDropTarget(
  sourcePhaseId: string,
  sourceIndex: number,
  target: DragDropTarget | null,
): boolean {
  if (!target) return true
  if (target.phaseId !== sourcePhaseId) return false
  return target.index === sourceIndex || target.index === sourceIndex + 1
}

/**
 * Resolve the phase and 0-based insertion index for a pointer coordinate using
 * cached DOM bounding rectangles.
 */
export function resolveTimelineDropTarget(params: {
  clientX: number
  clientY: number
  containerLeft: number
  containerRight: number
  phases: readonly DragPhaseRect[]
  items: readonly DragItemRect[]
}): DragDropTarget | null {
  const { clientX, clientY, containerLeft, containerRight, phases, items } =
    params
  if (phases.length === 0) return null
  if (
    clientX < containerLeft - HORIZONTAL_CANCEL_MARGIN_PX ||
    clientX > containerRight + HORIZONTAL_CANCEL_MARGIN_PX
  ) {
    return null
  }

  let matchedPhase = phases.find(
    (p) => clientY >= p.top && clientY <= p.bottom,
  )
  if (!matchedPhase) {
    if (clientY < phases[0]!.top) {
      matchedPhase = phases[0]!
    } else if (clientY > phases[phases.length - 1]!.bottom) {
      matchedPhase = phases[phases.length - 1]!
    } else {
      let bestDist = Infinity
      for (const phase of phases) {
        const dist =
          clientY < phase.top
            ? phase.top - clientY
            : clientY > phase.bottom
              ? clientY - phase.bottom
              : 0
        if (dist < bestDist) {
          bestDist = dist
          matchedPhase = phase
        }
      }
    }
  }
  if (!matchedPhase) return null

  if (!matchedPhase.isExpanded || matchedPhase.eventCount === 0) {
    return {
      phaseId: matchedPhase.phaseId,
      index: matchedPhase.eventCount,
    }
  }

  const phaseItems = items
    .filter((item) => item.phaseId === matchedPhase.phaseId)
    .sort((a, b) => a.index - b.index)

  if (phaseItems.length === 0) {
    return {
      phaseId: matchedPhase.phaseId,
      index: matchedPhase.eventCount,
    }
  }

  for (const item of phaseItems) {
    const midpoint = (item.top + item.bottom) / 2
    if (clientY < midpoint) {
      return {
        phaseId: matchedPhase.phaseId,
        index: item.index,
      }
    }
  }

  return {
    phaseId: matchedPhase.phaseId,
    index: matchedPhase.eventCount,
  }
}

/**
 * Compute signed vertical scroll delta (px per frame) when dragging near the
 * top or bottom edge of the viewport.
 */
export function computeAutoScrollVelocity(
  clientY: number,
  viewportHeight: number,
  edgePx = AUTO_SCROLL_EDGE_PX,
  maxStepPx = AUTO_SCROLL_MAX_STEP_PX,
): number {
  if (viewportHeight <= 0 || edgePx <= 0) return 0

  if (clientY < edgePx) {
    const ratio = Math.min(1, Math.max(0, (edgePx - clientY) / edgePx))
    if (ratio <= 0.05) return 0
    return -Math.max(1, Math.round(ratio * ratio * maxStepPx))
  }

  if (clientY > viewportHeight - edgePx) {
    const ratio = Math.min(
      1,
      Math.max(0, (clientY - (viewportHeight - edgePx)) / edgePx),
    )
    if (ratio <= 0.05) return 0
    return Math.max(1, Math.round(ratio * ratio * maxStepPx))
  }

  return 0
}
