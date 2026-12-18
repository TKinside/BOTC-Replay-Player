import type { AppLocale } from '@/i18n'
import type {
  AdminFeedbackPatchPayload,
  FeedbackCategory,
  FeedbackContextSnapshot,
  FeedbackCounts,
  FeedbackItem,
  FeedbackStatus,
  FeedbackSubmitPayload,
} from '@/lib/feedbackContent'
import { computeScaledDimensions } from '@/lib/imageAttachments'

export const FEEDBACK_OPEN_EVENT = 'botc:open-feedback'

const MAX_INPUT_IMAGE_BYTES = 12 * 1024 * 1024
const TARGET_UPLOAD_DATA_URL_BYTES = 1.6 * 1024 * 1024

export class FeedbackApiError extends Error {
  readonly status: number
  readonly retryAfterSec?: number

  constructor(message: string, status: number, retryAfterSec?: number) {
    super(message)
    this.name = 'FeedbackApiError'
    this.status = status
    this.retryAfterSec = retryAfterSec
  }
}

export interface FeedbackListResponse {
  items: FeedbackItem[]
  counts: FeedbackCounts
}

export interface CompressedFeedbackImage {
  id: string
  name: string
  dataUrl: string
  sizeBytes: number
}

/** Open the global feedback dialog from any route where backend feedback is enabled. */
export function requestFeedbackModal(): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new Event(FEEDBACK_OPEN_EVENT))
}

/** Collect non-identifying page diagnostics (never reads match, script, or player storage). */
export function collectFeedbackContext(
  pathname: string,
  locale: AppLocale,
): FeedbackContextSnapshot {
  const viewport =
    typeof window !== 'undefined'
      ? `${window.innerWidth}x${window.innerHeight}`
      : undefined
  const userAgent =
    typeof navigator !== 'undefined'
      ? navigator.userAgent.slice(0, 240)
      : undefined
  return {
    route: pathname.slice(0, 180),
    locale,
    ...(viewport ? { viewport } : {}),
    ...(userAgent ? { userAgent } : {}),
  }
}

async function parseErrorMessage(
  res: Response,
  fallback: string,
): Promise<{ message: string; retryAfterSec?: number }> {
  const contentType = res.headers.get('content-type') ?? ''
  if (!contentType.toLowerCase().includes('application/json')) {
    return { message: fallback }
  }
  try {
    const data = (await res.json()) as {
      error?: unknown
      retryAfterSec?: unknown
    }
    return {
      message:
        typeof data.error === 'string' && data.error.trim()
          ? data.error
          : fallback,
      retryAfterSec:
        typeof data.retryAfterSec === 'number' ? data.retryAfterSec : undefined,
    }
  } catch {
    return { message: fallback }
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('Failed to read image'))
    }
    reader.onerror = () => reject(new Error('Failed to read image'))
    reader.readAsDataURL(file)
  })
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Failed to decode image'))
    img.src = src
  })
}

/** Compress an uploaded/pasted screenshot into a compact data URL under 2MB. */
export async function compressFeedbackImageFile(
  file: File,
): Promise<CompressedFeedbackImage> {
  if (!file.type.startsWith('image/')) {
    throw new Error(`Unsupported image type: ${file.name || 'image'}`)
  }
  if (file.size > MAX_INPUT_IMAGE_BYTES) {
    throw new Error(`Image exceeds 12MB limit: ${file.name || 'image'}`)
  }

  const rawDataUrl = await readFileAsDataUrl(file)
  if (file.type === 'image/gif' && rawDataUrl.length <= TARGET_UPLOAD_DATA_URL_BYTES) {
    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: file.name || 'screenshot.gif',
      dataUrl: rawDataUrl,
      sizeBytes: file.size,
    }
  }

  const img = await loadImageElement(rawDataUrl)
  const target = computeScaledDimensions(
    img.naturalWidth || img.width || 640,
    img.naturalHeight || img.height || 480,
    1280,
  )
  const canvas = document.createElement('canvas')
  canvas.width = target.width
  canvas.height = target.height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D unsupported')

  if (file.type === 'image/png' && file.size <= 350 * 1024) {
    ctx.drawImage(img, 0, 0, target.width, target.height)
    const pngUrl = canvas.toDataURL('image/png')
    if (pngUrl.length <= TARGET_UPLOAD_DATA_URL_BYTES) {
      return {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: file.name || 'screenshot.png',
        dataUrl: pngUrl,
        sizeBytes: Math.round((pngUrl.length * 3) / 4),
      }
    }
  }

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, target.width, target.height)
  ctx.drawImage(img, 0, 0, target.width, target.height)

  for (const quality of [0.85, 0.72, 0.56]) {
    const jpegUrl = canvas.toDataURL('image/jpeg', quality)
    if (jpegUrl.length <= TARGET_UPLOAD_DATA_URL_BYTES) {
      return {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: file.name || 'screenshot.jpg',
        dataUrl: jpegUrl,
        sizeBytes: Math.round((jpegUrl.length * 3) / 4),
      }
    }
  }

  throw new Error('Compressed screenshot still exceeds 2MB')
}

export async function submitFeedback(
  payload: FeedbackSubmitPayload,
): Promise<{ id: string; createdAt: string }> {
  const res = await fetch('/api/feedback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    const { message, retryAfterSec } = await parseErrorMessage(
      res,
      '提交反馈失败，请稍后重试',
    )
    throw new FeedbackApiError(message, res.status, retryAfterSec)
  }
  return (await res.json()) as { id: string; createdAt: string }
}

export async function fetchAdminFeedback(params?: {
  status?: FeedbackStatus
  category?: FeedbackCategory
  q?: string
}): Promise<FeedbackListResponse> {
  const qs = new URLSearchParams()
  if (params?.status) qs.set('status', params.status)
  if (params?.category) qs.set('category', params.category)
  if (params?.q?.trim()) qs.set('q', params.q.trim())
  const suffix = qs.toString() ? `?${qs.toString()}` : ''
  const res = await fetch(`/api/admin/feedback${suffix}`, {
    method: 'GET',
    credentials: 'same-origin',
  })
  if (!res.ok) {
    const { message } = await parseErrorMessage(res, '加载反馈列表失败')
    throw new FeedbackApiError(message, res.status)
  }
  return (await res.json()) as FeedbackListResponse
}

export async function updateAdminFeedback(
  id: string,
  patch: AdminFeedbackPatchPayload,
): Promise<{ item: FeedbackItem; counts: FeedbackCounts }> {
  const res = await fetch(`/api/admin/feedback/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(patch),
  })
  if (!res.ok) {
    const { message } = await parseErrorMessage(res, '更新反馈失败')
    throw new FeedbackApiError(message, res.status)
  }
  return (await res.json()) as { item: FeedbackItem; counts: FeedbackCounts }
}

export async function deleteAdminFeedback(
  id: string,
): Promise<{ ok: true; counts: FeedbackCounts }> {
  const res = await fetch(`/api/admin/feedback/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  })
  if (!res.ok) {
    const { message } = await parseErrorMessage(res, '删除反馈失败')
    throw new FeedbackApiError(message, res.status)
  }
  return (await res.json()) as { ok: true; counts: FeedbackCounts }
}
