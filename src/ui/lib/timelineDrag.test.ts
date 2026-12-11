import { describe, expect, it } from 'vitest'
import {
  computeAutoScrollVelocity,
  hasExceededDragThreshold,
  isNoOpDropTarget,
  resolveTimelineDropTarget,
  type DragItemRect,
  type DragPhaseRect,
} from './timelineDrag'

describe('hasExceededDragThreshold', () => {
  it('detects Euclidean distance threshold across horizontal, vertical, and diagonal moves', () => {
    expect(hasExceededDragThreshold(100, 100, 103, 103, 5)).toBe(false)
    expect(hasExceededDragThreshold(100, 100, 105, 100, 5)).toBe(true)
    expect(hasExceededDragThreshold(100, 100, 103, 104, 5)).toBe(true)
    expect(hasExceededDragThreshold(100, 100, 100, 104, 4)).toBe(true)
    expect(hasExceededDragThreshold(100, 100, 100, 103.5, 4)).toBe(false)
  })
})

describe('isNoOpDropTarget', () => {
  it('treats null, same index, and sourceIndex + 1 in the same phase as no-op', () => {
    expect(isNoOpDropTarget('night-1', 1, null)).toBe(true)
    expect(isNoOpDropTarget('night-1', 1, { phaseId: 'night-1', index: 1 })).toBe(
      true,
    )
    expect(isNoOpDropTarget('night-1', 1, { phaseId: 'night-1', index: 2 })).toBe(
      true,
    )
  })

  it('allows earlier slots, later non-adjacent slots, and cross-phase drops', () => {
    expect(isNoOpDropTarget('night-1', 1, { phaseId: 'night-1', index: 0 })).toBe(
      false,
    )
    expect(isNoOpDropTarget('night-1', 1, { phaseId: 'night-1', index: 3 })).toBe(
      false,
    )
    expect(isNoOpDropTarget('night-1', 1, { phaseId: 'day-1', index: 1 })).toBe(
      false,
    )
    expect(isNoOpDropTarget('night-1', 1, { phaseId: 'day-1', index: 2 })).toBe(
      false,
    )
  })
})

describe('resolveTimelineDropTarget', () => {
  const phases: DragPhaseRect[] = [
    { phaseId: 'setup', top: 100, bottom: 160, isExpanded: false, eventCount: 2 },
    { phaseId: 'night-1', top: 160, bottom: 400, isExpanded: true, eventCount: 3 },
    { phaseId: 'day-1', top: 410, bottom: 490, isExpanded: true, eventCount: 0 },
  ]
  const items: DragItemRect[] = [
    { eventId: 'e1', phaseId: 'night-1', index: 0, top: 200, bottom: 260 },
    { eventId: 'e2', phaseId: 'night-1', index: 1, top: 266, bottom: 326 },
    { eventId: 'e3', phaseId: 'night-1', index: 2, top: 332, bottom: 392 },
  ]

  it('resolves before/after midpoints accurately within an expanded phase', () => {
    expect(
      resolveTimelineDropTarget({
        clientX: 250,
        clientY: 220, // above midpoint 230 of item 0
        containerLeft: 100,
        containerRight: 600,
        phases,
        items,
      }),
    ).toEqual({ phaseId: 'night-1', index: 0 })

    expect(
      resolveTimelineDropTarget({
        clientX: 250,
        clientY: 240, // below midpoint 230 of item 0, above midpoint 296 of item 1
        containerLeft: 100,
        containerRight: 600,
        phases,
        items,
      }),
    ).toEqual({ phaseId: 'night-1', index: 1 })

    expect(
      resolveTimelineDropTarget({
        clientX: 250,
        clientY: 375, // below midpoint 362 of item 2
        containerLeft: 100,
        containerRight: 600,
        phases,
        items,
      }),
    ).toEqual({ phaseId: 'night-1', index: 3 })
  })

  it('appends to end for collapsed or empty phases and clamps out-of-range Y coordinates', () => {
    expect(
      resolveTimelineDropTarget({
        clientX: 250,
        clientY: 130, // collapsed setup with 2 events
        containerLeft: 100,
        containerRight: 600,
        phases,
        items,
      }),
    ).toEqual({ phaseId: 'setup', index: 2 })

    expect(
      resolveTimelineDropTarget({
        clientX: 250,
        clientY: 20, // above first phase -> clamp to setup
        containerLeft: 100,
        containerRight: 600,
        phases,
        items,
      }),
    ).toEqual({ phaseId: 'setup', index: 2 })

    expect(
      resolveTimelineDropTarget({
        clientX: 250,
        clientY: 450, // empty day-1
        containerLeft: 100,
        containerRight: 600,
        phases,
        items,
      }),
    ).toEqual({ phaseId: 'day-1', index: 0 })

    expect(
      resolveTimelineDropTarget({
        clientX: 250,
        clientY: 900, // below last phase -> clamp to day-1
        containerLeft: 100,
        containerRight: 600,
        phases,
        items,
      }),
    ).toEqual({ phaseId: 'day-1', index: 0 })
  })

  it('picks nearest phase across a small gap and cancels when dragged far horizontally outside', () => {
    expect(
      resolveTimelineDropTarget({
        clientX: 250,
        clientY: 403, // closer to night-1 bottom (400) than day-1 top (410)
        containerLeft: 100,
        containerRight: 600,
        phases,
        items,
      }),
    ).toEqual({ phaseId: 'night-1', index: 3 })

    expect(
      resolveTimelineDropTarget({
        clientX: 20, // < 100 - 64
        clientY: 220,
        containerLeft: 100,
        containerRight: 600,
        phases,
        items,
      }),
    ).toBeNull()

    expect(
      resolveTimelineDropTarget({
        clientX: 680, // > 600 + 64
        clientY: 220,
        containerLeft: 100,
        containerRight: 600,
        phases,
        items,
      }),
    ).toBeNull()
  })
})

describe('computeAutoScrollVelocity', () => {
  it('scrolls smoothly near top/bottom viewport edges and returns 0 in the safe middle', () => {
    expect(computeAutoScrollVelocity(400, 900)).toBe(0)
    expect(computeAutoScrollVelocity(72, 900)).toBe(0)
    expect(computeAutoScrollVelocity(828, 900)).toBe(0)

    const up = computeAutoScrollVelocity(10, 900)
    expect(up).toBeLessThan(0)
    expect(up).toBeGreaterThanOrEqual(-14)

    const down = computeAutoScrollVelocity(895, 900)
    expect(down).toBeGreaterThan(0)
    expect(down).toBeLessThanOrEqual(14)

    expect(computeAutoScrollVelocity(0, 0)).toBe(0)
  })
})
