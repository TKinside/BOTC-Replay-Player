import { describe, expect, it } from 'vitest'
import {
  ALLOWED_MEDIA_MIME_TYPES,
  MAX_AVATAR_BYTES,
  MAX_EVENT_IMAGE_UPLOAD_BYTES,
  computeMediaUsageRatio,
  isAllowedEventImageSrc,
  isAllowedMediaMimeType,
} from './mediaContent'

describe('mediaContent helpers', () => {
  it('exposes expected byte limits and MIME allowlist', () => {
    expect(MAX_AVATAR_BYTES).toBe(2 * 1024 * 1024)
    expect(MAX_EVENT_IMAGE_UPLOAD_BYTES).toBe(4 * 1024 * 1024)
    expect(ALLOWED_MEDIA_MIME_TYPES).toEqual([
      'image/jpeg',
      'image/png',
      'image/webp',
    ])
  })

  it('validates allowed media MIME types strictly', () => {
    expect(isAllowedMediaMimeType('image/jpeg')).toBe(true)
    expect(isAllowedMediaMimeType('image/png')).toBe(true)
    expect(isAllowedMediaMimeType('image/webp')).toBe(true)
    expect(isAllowedMediaMimeType('IMAGE/WEBP')).toBe(true)
    expect(isAllowedMediaMimeType('image/svg+xml')).toBe(false)
    expect(isAllowedMediaMimeType('text/html')).toBe(false)
  })

  it('allows data:image/ and valid https:// URLs while rejecting unsafe schemes', () => {
    expect(isAllowedEventImageSrc('data:image/png;base64,iVBORw0KGgo=')).toBe(true)
    expect(isAllowedEventImageSrc('data:image/webp;base64,UklGRg==')).toBe(true)
    expect(
      isAllowedEventImageSrc(
        'https://bucket.cos.ap-shanghai.myqcloud.com/events/u1/abc.jpg',
      ),
    ).toBe(true)

    expect(isAllowedEventImageSrc('')).toBe(false)
    expect(isAllowedEventImageSrc('   ')).toBe(false)
    expect(isAllowedEventImageSrc('javascript:alert(1)')).toBe(false)
    expect(isAllowedEventImageSrc('http://example.com/a.png')).toBe(false)
    expect(isAllowedEventImageSrc('data:text/html,<script>alert(1)</script>')).toBe(
      false,
    )
    expect(isAllowedEventImageSrc('https://')).toBe(false)
    expect(isAllowedEventImageSrc('https://not a valid url')).toBe(false)
    expect(isAllowedEventImageSrc('file:///etc/passwd')).toBe(false)
  })

  it('clamps media usage ratio cleanly into [0, 1]', () => {
    expect(computeMediaUsageRatio(0, 100)).toBe(0)
    expect(computeMediaUsageRatio(25, 100)).toBe(0.25)
    expect(computeMediaUsageRatio(150, 100)).toBe(1)
    expect(computeMediaUsageRatio(-10, 100)).toBe(0)
    expect(computeMediaUsageRatio(50, 0)).toBe(0)
    expect(computeMediaUsageRatio(50, -20)).toBe(0)
    expect(computeMediaUsageRatio(Number.NaN, 100)).toBe(0)
    expect(computeMediaUsageRatio(50, Number.POSITIVE_INFINITY)).toBe(0)
  })
})
