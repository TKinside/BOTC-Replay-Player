import { describe, expect, it } from 'vitest'
import {
  computeRowEnergies,
  computeVerticalSliceBounds,
  formatSliceFilename,
} from './longImageSlicer'

describe('longImageSlicer', () => {
  it('returns a single full bound when height fits within target slice height', () => {
    const rowEnergy = new Float32Array(900)
    const bounds = computeVerticalSliceBounds({
      rowEnergy,
      totalHeight: 900,
      targetSliceHeight: 1000,
    })
    expect(bounds).toEqual([{ index: 0, startY: 0, endY: 900, height: 900 }])
  })

  it('cuts inside low-energy blank gaps rather than slicing through simulated text lines', () => {
    const totalHeight = 3600
    const rowEnergy = new Float32Array(totalHeight)
    // Fill rows with "text" energy = 40 everywhere except two blank bands around 1180 and 2360.
    rowEnergy.fill(40)
    for (let y = 1150; y <= 1190; y++) rowEnergy[y] = 0
    for (let y = 2330; y <= 2380; y++) rowEnergy[y] = 0

    const bounds = computeVerticalSliceBounds({
      rowEnergy,
      totalHeight,
      targetSliceHeight: 1200,
      searchWindowPx: 180,
      overlapPx: 60,
    })

    expect(bounds.length).toBeGreaterThanOrEqual(3)
    expect(bounds[0]!.startY).toBe(0)
    // First cut lands cleanly inside the blank band [1150, 1190]
    expect(bounds[0]!.endY).toBeGreaterThanOrEqual(1150)
    expect(bounds[0]!.endY).toBeLessThanOrEqual(1190)
    // Second slice overlaps the end of the first slice by 60px
    expect(bounds[1]!.startY).toBe(bounds[0]!.endY - 60)
    // Second cut lands cleanly inside the blank band [2330, 2380]
    expect(bounds[1]!.endY).toBeGreaterThanOrEqual(2330)
    expect(bounds[1]!.endY).toBeLessThanOrEqual(2380)
    expect(bounds[bounds.length - 1]!.endY).toBe(totalHeight)
  })

  it('detects near-zero energy on uniform background rows and high energy on alternating pixels', () => {
    const width = 40
    const height = 20
    const rgba = new Uint8ClampedArray(width * height * 4)
    rgba.fill(245) // white background
    // Draw a crisp dark text-like bar on row 10
    for (let x = 0; x < width; x++) {
      const val = x % 2 === 0 ? 20 : 245
      const off = (10 * width + x) * 4
      rgba[off] = val
      rgba[off + 1] = val
      rgba[off + 2] = val
      rgba[off + 3] = 255
    }
    const energies = computeRowEnergies(rgba, width, height)
    expect(energies[2]).toBe(0)
    expect(energies[10]).toBeGreaterThan(50)
  })

  it('formats slice filenames cleanly with zero-padded indices', () => {
    expect(formatSliceFilename('复盘 长图.png', 0, 1)).toBe('复盘-长图.jpg')
    expect(formatSliceFilename('全员追忆(无华山).jpg', 2, 10)).toBe(
      '全员追忆-无华山-part-03-of-10.jpg',
    )
  })
})
