import { describe, expect, it } from 'vitest'
import {
  computeScaledDimensions,
  MAX_IMAGE_DIMENSION,
  readEventImages,
} from './imageAttachments'
import type { GameEvent } from '@/domain'

describe('imageAttachments helpers', () => {
  it('keeps dimensions unchanged when within max dimension', () => {
    expect(computeScaledDimensions(800, 600)).toEqual({ width: 800, height: 600 })
  })

  it('scales down large landscape and portrait images proportionally', () => {
    expect(computeScaledDimensions(2560, 1280, MAX_IMAGE_DIMENSION)).toEqual({
      width: 1280,
      height: 640,
    })
    expect(computeScaledDimensions(1000, 2000, 1000)).toEqual({
      width: 500,
      height: 1000,
    })
  })

  it('filters invalid entries when reading event images', () => {
    const ev: GameEvent = {
      id: 'e1',
      typeId: 'custom',
      phaseId: 'setup',
      at: '2026-01-01T00:00:00.000Z',
      payload: {},
      images: [
        { id: 'ok', dataUrl: 'data:image/png;base64,abc', width: 400, height: 300 },
        { id: 'bad', dataUrl: '', width: 0, height: 0 },
      ],
    }
    const list = readEventImages(ev)
    expect(list).toHaveLength(1)
    expect(list[0].id).toBe('ok')
  })
})
