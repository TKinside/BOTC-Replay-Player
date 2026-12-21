import type { CosConfig } from '../cos/client.ts'

export type MediaAssetKind = 'avatar' | 'event_image'
export type MediaAssetStatus = 'pending' | 'confirmed' | 'deleted'

export const MEDIA_ASSET_KINDS: readonly MediaAssetKind[] = ['avatar', 'event_image']

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024
export const MAX_EVENT_IMAGE_BYTES = 4 * 1024 * 1024
export const PRESIGN_EXPIRES_SEC = 120
export const PENDING_ORPHAN_MAX_AGE_MS = 24 * 60 * 60 * 1000

export const ALLOWED_MEDIA_CONTENT_TYPES: Readonly<Record<string, string>> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
}

export interface MediaAssetRecord {
  id: string
  userId: string
  cosKey: string
  kind: MediaAssetKind
  mimeType: string
  byteSize: number
  status: MediaAssetStatus
  createdAt: string
  confirmedAt: string | null
  deletedAt: string | null
}

export interface ValidPresignInput {
  kind: MediaAssetKind
  contentType: string
  ext: string
  byteSize: number
}

export type MediaValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; status: number; error: string }

/** Build a public COS HTTPS URL for an uploaded media object key. */
export function buildCosPublicUrl(
  cosConfig: Pick<CosConfig, 'mediaBucket' | 'region'>,
  key: string | null | undefined,
): string | null {
  if (!cosConfig.mediaBucket || !cosConfig.region || !key) {
    return null
  }
  const cleanKey = key.replace(/^\/+/, '')
  if (!cleanKey) return null
  return `https://${cosConfig.mediaBucket}.cos.${cosConfig.region}.myqcloud.com/${cleanKey}`
}

export function getMaxBytesForMediaKind(kind: MediaAssetKind): number {
  return kind === 'avatar' ? MAX_AVATAR_BYTES : MAX_EVENT_IMAGE_BYTES
}

export function validatePresignInput(body: unknown): MediaValidationResult<ValidPresignInput> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, status: 400, error: '请求体格式无效' }
  }
  const obj = body as Record<string, unknown>

  const kind = typeof obj.kind === 'string' ? obj.kind.trim() : ''
  if (!(MEDIA_ASSET_KINDS as readonly string[]).includes(kind)) {
    return { ok: false, status: 400, error: '不支持的图片类型' }
  }
  const typedKind = kind as MediaAssetKind

  const contentType =
    typeof obj.contentType === 'string' ? obj.contentType.trim().toLowerCase() : ''
  const ext = ALLOWED_MEDIA_CONTENT_TYPES[contentType]
  if (!ext) {
    return { ok: false, status: 400, error: '仅支持 JPEG、PNG 或 WebP 图片' }
  }

  const rawSize = typeof obj.byteSize === 'number' ? obj.byteSize : NaN
  if (!Number.isInteger(rawSize) || rawSize <= 0) {
    return { ok: false, status: 400, error: '图片大小无效' }
  }

  const maxBytes = getMaxBytesForMediaKind(typedKind)
  if (rawSize > maxBytes) {
    const maxMb = Math.floor(maxBytes / (1024 * 1024))
    return { ok: false, status: 413, error: `图片大小超出上限（最大 ${maxMb}MB）` }
  }

  return { ok: true, value: { kind: typedKind, contentType, ext, byteSize: rawSize } }
}
