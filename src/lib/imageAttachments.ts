import type { EventImageAttachment, GameEvent } from '@/domain'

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
      img.dataUrl.startsWith('data:image/'),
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
