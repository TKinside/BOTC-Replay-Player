import type {
  AnnouncementInputPayload,
  AnnouncementItem,
} from '@/lib/announcementContent'
import { computeScaledDimensions } from '@/lib/imageAttachments'

const PUBLIC_FETCH_TIMEOUT_MS = 5000
const MAX_SERVER_UPLOAD_BYTES = 2 * 1024 * 1024
const MAX_INPUT_IMAGE_BYTES = 12 * 1024 * 1024

export class AnnouncementApiError extends Error {
  readonly status: number
  readonly retryAfterSec?: number

  constructor(message: string, status: number, retryAfterSec?: number) {
    super(message)
    this.name = 'AnnouncementApiError'
    this.status = status
    this.retryAfterSec = retryAfterSec
  }
}

export interface SiteInfo {
  icpBeian: string | null
  mpsBeian: string | null
  mpsBeianCode: string | null
}

export const EMPTY_SITE_INFO: SiteInfo = {
  icpBeian: null,
  mpsBeian: null,
  mpsBeianCode: null,
}

export interface PublicAnnouncementsResponse {
  available: boolean
  announcements: AnnouncementItem[]
  siteInfo: SiteInfo
}

export interface AdminSessionResponse {
  available: boolean
  configured: boolean
  authenticated: boolean
}

export interface UploadedImageResponse {
  url: string
  mime: string
  size: number
}

function isJsonResponse(res: Response): boolean {
  const contentType = res.headers.get('content-type') ?? ''
  return contentType.toLowerCase().includes('application/json')
}

async function parseErrorMessage(
  res: Response,
  fallback: string,
): Promise<{ message: string; retryAfterSec?: number }> {
  if (!isJsonResponse(res)) {
    return { message: fallback }
  }
  try {
    const data = (await res.json()) as {
      error?: unknown
      retryAfterSec?: unknown
    }
    const message =
      typeof data.error === 'string' && data.error.trim()
        ? data.error
        : fallback
    const retryAfterSec =
      typeof data.retryAfterSec === 'number' ? data.retryAfterSec : undefined
    return { message, retryAfterSec }
  } catch {
    return { message: fallback }
  }
}

function normalizeSiteInfo(raw: unknown): SiteInfo {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return EMPTY_SITE_INFO
  }
  const obj = raw as Record<string, unknown>
  const strOrNull = (val: unknown): string | null =>
    typeof val === 'string' && val.trim() ? val.trim() : null
  return {
    icpBeian: strOrNull(obj.icpBeian),
    mpsBeian: strOrNull(obj.mpsBeian),
    mpsBeianCode: strOrNull(obj.mpsBeianCode),
  }
}

/**
 * Fetch published announcements from `/api/announcements`.
 * Gracefully degrades to `{ available: false, announcements: [], siteInfo: EMPTY_SITE_INFO }` on static hosts or network errors.
 */
export async function fetchPublicAnnouncements(
  signal?: AbortSignal,
): Promise<PublicAnnouncementsResponse> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PUBLIC_FETCH_TIMEOUT_MS)
  const onParentAbort = () => controller.abort()
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener('abort', onParentAbort, { once: true })
  }

  try {
    const res = await fetch('/api/announcements', {
      method: 'GET',
      cache: 'no-cache',
      signal: controller.signal,
    })
    if (!res.ok || !isJsonResponse(res)) {
      return { available: false, announcements: [], siteInfo: EMPTY_SITE_INFO }
    }
    const data = (await res.json()) as {
      available?: unknown
      announcements?: unknown
      siteInfo?: unknown
    }
    const siteInfo = normalizeSiteInfo(data.siteInfo)
    if (data.available !== true || !Array.isArray(data.announcements)) {
      return { available: false, announcements: [], siteInfo }
    }
    return {
      available: true,
      announcements: data.announcements as AnnouncementItem[],
      siteInfo,
    }
  } catch {
    return { available: false, announcements: [], siteInfo: EMPTY_SITE_INFO }
  } finally {
    clearTimeout(timer)
    if (signal) {
      signal.removeEventListener('abort', onParentAbort)
    }
  }
}

export async function fetchAdminSession(): Promise<AdminSessionResponse> {
  try {
    const res = await fetch('/api/admin/session', {
      method: 'GET',
      credentials: 'same-origin',
    })
    if (res.status === 404 || !res.ok || !isJsonResponse(res)) {
      return { available: false, configured: false, authenticated: false }
    }
    const data = (await res.json()) as {
      available?: unknown
      configured?: unknown
      authenticated?: unknown
    }
    if (data.available !== true) {
      return { available: false, configured: false, authenticated: false }
    }
    return {
      available: true,
      configured: data.configured === true,
      authenticated: data.authenticated === true,
    }
  } catch {
    return { available: false, configured: false, authenticated: false }
  }
}

export async function adminLogin(password: string): Promise<void> {
  const res = await fetch('/api/admin/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  })
  if (!res.ok) {
    const { message, retryAfterSec } = await parseErrorMessage(
      res,
      res.status === 404 ? '公告后台仅在自托管服务器可用' : '登录失败，请重试',
    )
    throw new AnnouncementApiError(message, res.status, retryAfterSec)
  }
}

export async function adminLogout(): Promise<void> {
  const res = await fetch('/api/admin/logout', {
    method: 'POST',
    credentials: 'same-origin',
  })
  if (!res.ok) {
    const { message } = await parseErrorMessage(res, '退出登录失败')
    throw new AnnouncementApiError(message, res.status)
  }
}

export async function fetchAdminAnnouncements(): Promise<AnnouncementItem[]> {
  const res = await fetch('/api/admin/announcements', {
    method: 'GET',
    credentials: 'same-origin',
  })
  if (!res.ok) {
    const { message } = await parseErrorMessage(res, '加载公告列表失败')
    throw new AnnouncementApiError(message, res.status)
  }
  const data = (await res.json()) as { announcements?: AnnouncementItem[] }
  return Array.isArray(data.announcements) ? data.announcements : []
}

export async function createAdminAnnouncement(
  input: AnnouncementInputPayload,
): Promise<AnnouncementItem> {
  const res = await fetch('/api/admin/announcements', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!res.ok) {
    const { message } = await parseErrorMessage(res, '创建公告失败')
    throw new AnnouncementApiError(message, res.status)
  }
  const data = (await res.json()) as { announcement: AnnouncementItem }
  return data.announcement
}

export async function updateAdminAnnouncement(
  id: string,
  input: AnnouncementInputPayload,
): Promise<AnnouncementItem> {
  const res = await fetch(`/api/admin/announcements/${encodeURIComponent(id)}`, {
    method: 'PUT',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  })
  if (!res.ok) {
    const { message } = await parseErrorMessage(res, '更新公告失败')
    throw new AnnouncementApiError(message, res.status)
  }
  const data = (await res.json()) as { announcement: AnnouncementItem }
  return data.announcement
}

export async function deleteAdminAnnouncement(id: string): Promise<void> {
  const res = await fetch(`/api/admin/announcements/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    credentials: 'same-origin',
  })
  if (!res.ok) {
    const { message } = await parseErrorMessage(res, '删除公告失败')
    throw new AnnouncementApiError(message, res.status)
  }
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result)
      else reject(new Error('无法读取图片文件'))
    }
    reader.onerror = () => reject(new Error('图片读取失败'))
    reader.readAsDataURL(file)
  })
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('图片解码失败'))
    img.src = src
  })
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mime: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob)
        else reject(new Error('图片编码失败'))
      },
      mime,
      quality,
    )
  })
}

async function compressAnnouncementImageFile(file: File): Promise<Blob> {
  if (!file.type.startsWith('image/')) {
    throw new Error(`「${file.name || '文件'}」不是受支持的图片格式`)
  }
  if (file.size > MAX_INPUT_IMAGE_BYTES) {
    throw new Error(`「${file.name || '图片'}」超过 12MB，请先压缩后上传`)
  }
  if (file.type === 'image/gif' && file.size <= MAX_SERVER_UPLOAD_BYTES) {
    return file
  }

  const rawDataUrl = await readFileAsDataUrl(file)
  const img = await loadImageElement(rawDataUrl)
  const naturalW = img.naturalWidth || img.width || 640
  const naturalH = img.naturalHeight || img.height || 480
  const target = computeScaledDimensions(naturalW, naturalH)

  const canvas = document.createElement('canvas')
  canvas.width = target.width
  canvas.height = target.height
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('浏览器不支持画布压缩')
  }

  const preferPng = file.type === 'image/png' && file.size <= 350 * 1024
  if (preferPng) {
    ctx.drawImage(img, 0, 0, target.width, target.height)
    const pngBlob = await canvasToBlob(canvas, 'image/png')
    if (pngBlob.size <= MAX_SERVER_UPLOAD_BYTES) {
      return pngBlob
    }
  }

  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, target.width, target.height)
  ctx.drawImage(img, 0, 0, target.width, target.height)

  for (const quality of [0.86, 0.72, 0.58]) {
    const jpegBlob = await canvasToBlob(canvas, 'image/jpeg', quality)
    if (jpegBlob.size <= MAX_SERVER_UPLOAD_BYTES) {
      return jpegBlob
    }
  }

  throw new Error('图片压缩后仍超过 2MB 上限，请更换较小图片')
}

/** Compress an image in-browser and upload raw bytes to `/api/admin/uploads`. */
export async function compressAndUploadAnnouncementImage(
  file: File,
): Promise<UploadedImageResponse> {
  const blob = await compressAnnouncementImageFile(file)
  const res = await fetch('/api/admin/uploads', {
    method: 'POST',
    credentials: 'same-origin',
    headers: {
      'Content-Type': blob.type || 'application/octet-stream',
    },
    body: blob,
  })
  if (!res.ok) {
    const { message } = await parseErrorMessage(res, '图片上传失败')
    throw new AnnouncementApiError(message, res.status)
  }
  return (await res.json()) as UploadedImageResponse
}
