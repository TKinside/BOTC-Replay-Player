/**
 * Pure media constraints, validation helpers, and API payload types.
 * Zero DOM or React dependencies so it can be shared and tested in Node.
 */

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024
export const MAX_EVENT_IMAGE_UPLOAD_BYTES = 4 * 1024 * 1024
export const AVATAR_DIMENSION = 256

export const ALLOWED_MEDIA_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const

export type MediaMimeType = (typeof ALLOWED_MEDIA_MIME_TYPES)[number]
export type MediaAssetKind = 'avatar' | 'event_image'
export type MediaAssetStatus = 'pending' | 'confirmed' | 'deleted'

const ALLOWED_MEDIA_MIME_SET: ReadonlySet<string> = new Set(ALLOWED_MEDIA_MIME_TYPES)

export interface MediaPresignRequest {
  kind: MediaAssetKind
  contentType: MediaMimeType
  byteSize: number
}

export interface MediaPresignResponse {
  assetId: string
  cosKey: string
  putUrl: string
  publicUrl: string | null
  contentType: string
  expiresSec: number
}

export interface MediaAssetSummary {
  id: string
  cosKey: string
  kind: MediaAssetKind
  mimeType: string
  byteSize: number
  status: MediaAssetStatus
  createdAt: string
  confirmedAt: string | null
  deletedAt: string | null
}

export interface MediaConfirmResponse {
  asset: MediaAssetSummary
  publicUrl: string | null
  usedMediaBytes: number
  quotaMediaBytes: number
  avatarUrl: string | null
}

export interface MediaDeleteResponse {
  ok: true
  usedMediaBytes: number
  quotaMediaBytes: number
  avatarUrl?: string | null
}

/** True when `mime` is one of the allowed raster upload MIME types. */
export function isAllowedMediaMimeType(mime: string): mime is MediaMimeType {
  return ALLOWED_MEDIA_MIME_SET.has(mime.trim().toLowerCase())
}

/**
 * Validates an event image source URL.
 * Allows inline `data:image/` URLs and valid `https://` URLs with a non-empty hostname.
 * Rejects `http:`, `javascript:`, `data:text/html`, and malformed URLs.
 */
export function isAllowedEventImageSrc(src: string): boolean {
  if (typeof src !== 'string') return false
  const trimmed = src.trim()
  if (!trimmed) return false
  if (trimmed.startsWith('data:image/')) return true
  if (!trimmed.startsWith('https://')) return false
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === 'https:' && parsed.hostname.trim().length > 0
  } catch {
    return false
  }
}

/** Computes media storage usage ratio clamped strictly to `[0, 1]`. */
export function computeMediaUsageRatio(used: number, quota: number): number {
  if (!Number.isFinite(used) || !Number.isFinite(quota) || quota <= 0) {
    return 0
  }
  const ratio = used / quota
  if (ratio <= 0) return 0
  if (ratio >= 1) return 1
  return ratio
}
