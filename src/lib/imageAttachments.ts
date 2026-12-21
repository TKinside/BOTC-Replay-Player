import type { EventImageAttachment, GameEvent } from '@/domain'
import {
  AVATAR_DIMENSION,
  isAllowedEventImageSrc,
  MAX_AVATAR_BYTES,
} from './mediaContent'

export const MAX_EVENT_IMAGES = 4
export const MAX_IMAGE_DIMENSION = 1280
export const MAX_IMAGE_FILE_BYTES = 12 * 1024 * 1024

/** Compute proportional target size clamped to `maxDim` on the longer edge. */
export function computeScaledDimensions(
  width: number,
  height: number,
  maxDim: number = MAX_IMAGE_DIMENSION,
): { width: number; height: number } {
  const safeW = Math.max(1, Math.round(width))
  const safeH = Math.max(1, Math.round(height))
  const longest = Math.max(safeW, safeH)
  if (longest <= maxDim) {
    return { width: safeW, height: safeH }
  }
  const scale = maxDim / longest
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
  }
}

/** Read attached images from a GameEvent (defensive for older persisted matches). */
export function readEventImages(
  event: Pick<GameEvent, 'images'>,
): EventImageAttachment[] {
  if (!Array.isArray(event.images)) return []
  return event.images.filter(
    (img): img is EventImageAttachment =>
      Boolean(img) &&
      typeof img.id === 'string' &&
      typeof img.dataUrl === 'string' &&
      isAllowedEventImageSrc(img.dataUrl),
  )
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

/**
 * Decode and compress an uploaded image File into an IndexedDB-friendly data URL
 * so it stays fast offline and never taints Canvas 2D during PNG export.
 */
export async function compressImageFileToAttachment(
  file: File,
): Promise<EventImageAttachment> {
  if (!file.type.startsWith('image/')) {
    throw new Error(`「${file.name}」不是受支持的图片格式`)
  }
  if (file.size > MAX_IMAGE_FILE_BYTES) {
    throw new Error(`「${file.name}」超过 12MB，请先压缩后上传`)
  }

  const rawDataUrl = await readFileAsDataUrl(file)
  const img = await loadImageElement(rawDataUrl)
  const naturalW = img.naturalWidth || img.width || 640
  const naturalH = img.naturalHeight || img.height || 480
  const target = computeScaledDimensions(naturalW, naturalH, MAX_IMAGE_DIMENSION)

  const canvas = document.createElement('canvas')
  canvas.width = target.width
  canvas.height = target.height
  const ctx = canvas.getContext('2d')

  let dataUrl = rawDataUrl
  if (ctx) {
    // Keep PNG for small/transparent PNGs, use high-quality JPEG for larger photos.
    const preferPng =
      file.type === 'image/png' && file.size <= 350 * 1024
    if (!preferPng) {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, target.width, target.height)
    }
    ctx.drawImage(img, 0, 0, target.width, target.height)
    dataUrl = preferPng
      ? canvas.toDataURL('image/png')
      : canvas.toDataURL('image/jpeg', 0.86)
  }

  return {
    id: `img-${crypto.randomUUID()}`,
    dataUrl,
    width: target.width,
    height: target.height,
  }
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality)
  })
}

/**
 * Center-crops and compresses an uploaded avatar image to a square 256×256 Blob
 * (WebP 0.85 with JPEG 0.85 fallback), verifying it fits within `MAX_AVATAR_BYTES`.
 */
export async function compressAvatarFileToBlob(
  file: File,
): Promise<{ blob: Blob; contentType: 'image/webp' | 'image/jpeg' }> {
  if (!file.type.startsWith('image/')) {
    throw new Error(`「${file.name}」不是受支持的图片格式`)
  }
  if (file.size > MAX_IMAGE_FILE_BYTES) {
    throw new Error(`「${file.name}」超过 12MB，请先压缩后上传`)
  }

  const rawDataUrl = await readFileAsDataUrl(file)
  const img = await loadImageElement(rawDataUrl)
  const naturalW = img.naturalWidth || img.width || AVATAR_DIMENSION
  const naturalH = img.naturalHeight || img.height || AVATAR_DIMENSION
  const cropSide = Math.max(1, Math.min(naturalW, naturalH))
  const sx = Math.max(0, Math.round((naturalW - cropSide) / 2))
  const sy = Math.max(0, Math.round((naturalH - cropSide) / 2))

  const canvas = document.createElement('canvas')
  canvas.width = AVATAR_DIMENSION
  canvas.height = AVATAR_DIMENSION
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('当前浏览器不支持头像裁剪')
  }

  ctx.fillStyle = '#F6F1E5'
  ctx.fillRect(0, 0, AVATAR_DIMENSION, AVATAR_DIMENSION)
  ctx.drawImage(
    img,
    sx,
    sy,
    cropSide,
    cropSide,
    0,
    0,
    AVATAR_DIMENSION,
    AVATAR_DIMENSION,
  )

  let blob = await canvasToBlob(canvas, 'image/webp', 0.85)
  let contentType: 'image/webp' | 'image/jpeg' = 'image/webp'
  if (!blob || blob.type !== 'image/webp') {
    blob = await canvasToBlob(canvas, 'image/jpeg', 0.85)
    contentType = 'image/jpeg'
  }
  if (!blob || blob.size <= 0) {
    throw new Error('头像压缩失败，请更换图片再试')
  }
  if (blob.size > MAX_AVATAR_BYTES) {
    throw new Error('压缩后的头像仍超过 2MB，请更换较小的图片')
  }
  return { blob, contentType }
}
