import { describe, expect, it } from 'vitest'
import {
  findClosestSwapTargetSeat,
  SEAT_DRAG_THRESHOLD_PX,
  SEAT_SWAP_SNAP_RADIUS_PX,
  type SeatClientRect,
} from './seatingSeatDrag'

const sampleSeats: SeatClientRect[] = [
  {
    playerId: 'p1',
    left: 100,
    top: 100,
    right: 180,
    bottom: 180,
    centerX: 140,
    centerY: 140,
  },
  {
    playerId: 'p2',
    left: 300,
    top: 100,
    right: 380,
    bottom: 180,
    centerX: 340,
    centerY: 140,
  },
  {
    playerId: 'p3',
    left: 200,
    top: 300,
    right: 280,
    bottom: 380,
    centerX: 240,
    centerY: 340,
  },
]

describe('seatingSeatDrag geometry', () => {
  it('exposes restrained 6px drag threshold and 24px snap margin', () => {
    expect(SEAT_DRAG_THRESHOLD_PX).toBe(6)
    expect(SEAT_SWAP_SNAP_RADIUS_PX).toBe(24)
  })

  it('matches direct hit inside seat bounds and ignores the source seat', () => {
    expect(findClosestSwapTargetSeat(140, 140, sampleSeats, 'p1')).toBeNull()
    expect(findClosestSwapTargetSeat(335, 145, sampleSeats, 'p1')).toBe('p2')
  })

  it('snaps within expanded 24px margin and returns null when far away', () => {
    expect(findClosestSwapTargetSeat(395, 140, sampleSeats, 'p1')).toBe('p2')
    expect(findClosestSwapTargetSeat(420, 140, sampleSeats, 'p1')).toBeNull()
  })
})
