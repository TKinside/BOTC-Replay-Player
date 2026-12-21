import type { EventImageAttachment } from '@/domain'
import {
  compressAvatarFileToBlob,
  compressImageFileToAttachment,
} from '@/lib/imageAttachments'
import {
  isAllowedEventImageSrc,
  isAllowedMediaMimeType,
  MAX_EVENT_IMAGE_UPLOAD_BYTES,
  type MediaConfirmResponse,
  type MediaDeleteResponse,
  type MediaPresignRequest,
  type MediaPresignResponse,
} from '@/lib/mediaContent'

export class MediaApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'MediaApiError'
    this.status = status
  }
}

async function readJsonSafe(res: Response): Promise<unknown> {
  const ct = res.headers.get('content-type') ?? ''
  if (!ct.toLowerCase().includes('application/json')) return null
  try {
    return await res.json()
  } catch {
    return null
  }
}

function extractError(data: unknown, fallback: string): string {
  if (typeof data === 'object' && data !== null && 'error' in data) {
    const msg = (data as { error?: unknown }).error
    if (typeof msg === 'string' && msg.trim()) return msg
  }
  return fallback
}

async function requestMediaJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  })
  const data = await readJsonSafe(res)
  if (!res.ok) {
    throw new MediaApiError(res.status, extractError(data, `HTTP ${res.status}`))
  }
  return data as T
}

/** Convert a base64/percent-encoded `data:` URL into a Blob. */
export function dataUrlToBlob(dataUrl: string): Blob {
  const commaIdx = dataUrl.indexOf(',')
  if (commaIdx < 0) {
    throw new Error('无效的图片 data URL')
  }
  const meta = dataUrl.slice(0, commaIdx)
  const payload = dataUrl.slice(commaIdx + 1)
  const mimeMatch = /^data:([^;,]+)/i.exec(meta)
  const mime = mimeMatch?.[1]?.toLowerCase() ?? 'application/octet-stream'

  if (/;base64$/i.test(meta)) {
    const binary = atob(payload)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i)
    }
    return new Blob([bytes], { type: mime })
  }

  const decoded = decodeURIComponent(payload)
  return new Blob([decoded], { type: mime })
}

export async function requestMediaPresign(
  payload: MediaPresignRequest,
): Promise<MediaPresignResponse> {
  return requestMediaJson<MediaPresignResponse>('/api/media/presign', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

/** Direct PUT upload to a Tencent COS presigned URL (no same-origin cookies). */
export async function uploadBlobToCosPresignedUrl(
  putUrl: string,
  blob: Blob,
  contentType: string,
): Promise<void> {
  const res = await fetch(putUrl, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: blob,
  })
  if (!res.ok) {
    throw new MediaApiError(res.status, `COS upload failed (${res.status})`)
  }
}

export async function confirmMediaUpload(
  assetId: string,
): Promise<MediaConfirmResponse> {
  return requestMediaJson<MediaConfirmResponse>(
    `/api/media/${encodeURIComponent(assetId)}/confirm`,
    { method: 'POST' },
  )
}

export async function removeUserAvatar(): Promise<MediaDeleteResponse> {
  return requestMediaJson<MediaDeleteResponse>('/api/media/avatar', {
    method: 'DELETE',
  })
}

export async function deleteMediaAsset(
  assetId: string,
): Promise<MediaDeleteResponse> {
  return requestMediaJson<MediaDeleteResponse>(
    `/api/media/${encodeURIComponent(assetId)}`,
    { method: 'DELETE' },
  )
}

/** Compress, presign, direct PUT to COS, and confirm a new user avatar. */
export async function uploadAvatarFile(file: File): Promise<MediaConfirmResponse> {
  const { blob, contentType } = await compressAvatarFileToBlob(file)
  const presign = await requestMediaPresign({
    kind: 'avatar',
    contentType,
    byteSize: blob.size,
  })
  await uploadBlobToCosPresignedUrl(presign.putUrl, blob, contentType)
  return confirmMediaUpload(presign.assetId)
}

/**
 * Compresses an event image locally first, then uploads to COS when enabled.
 * Any COS/network/CORS/quota/503 error cleanly falls back to the local data URL
 * so offline or degraded editing never breaks.
 */
export async function uploadEventImageWithFallback(
  file: File,
  options: { cosEnabled: boolean },
): Promise<EventImageAttachment> {
  const attachment = await compressImageFileToAttachment(file)
  if (!options.cosEnabled) {
    return attachment
  }

  try {
    const blob = dataUrlToBlob(attachment.dataUrl)
    const mime = blob.type.toLowerCase()
    if (!isAllowedMediaMimeType(mime)) {
      throw new Error(`Unsupported event image MIME type: ${mime}`)
    }
    if (blob.size <= 0 || blob.size > MAX_EVENT_IMAGE_UPLOAD_BYTES) {
      throw new Error(`Compressed image exceeds upload limit (${blob.size} bytes)`)
    }
    const presign = await requestMediaPresign({
      kind: 'event_image',
      contentType: mime,
      byteSize: blob.size,
    })
    await uploadBlobToCosPresignedUrl(presign.putUrl, blob, mime)
    const confirmed = await confirmMediaUpload(presign.assetId)
    if (confirmed.publicUrl && isAllowedEventImageSrc(confirmed.publicUrl)) {
      return {
        ...attachment,
        dataUrl: confirmed.publicUrl,
      }
    }
    throw new Error('COS confirm response missing valid publicUrl')
  } catch (err) {
    console.warn(
      '[mediaApi] COS event image upload failed, falling back to local data URL:',
      err,
    )
    return attachment
  }
}
