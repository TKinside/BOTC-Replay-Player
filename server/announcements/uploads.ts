import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { detectImageMimeFromBytes } from '../imageProxy.ts'

export const MAX_UPLOAD_BYTES = 2 * 1024 * 1024

const UPLOAD_MIME_TO_EXT: Readonly<Record<string, string>> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
}

const UPLOAD_EXT_TO_MIME: Readonly<Record<string, string>> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
}

export const SAFE_UPLOAD_FILENAME_RE = /^[a-f0-9-]+\.(png|jpg|webp|gif)$/i

export type UploadValidationResult =
  | { ok: true; mime: string; ext: string }
  | { ok: false; status: number; error: string }

export interface SavedUploadResult {
  url: string
  filename: string
  mime: string
  size: number
}

export function isSafeUploadFilename(filename: string): boolean {
  return (
    typeof filename === 'string' &&
    filename.length <= 128 &&
    !filename.includes('..') &&
    !filename.includes('/') &&
    !filename.includes('\\') &&
    SAFE_UPLOAD_FILENAME_RE.test(filename)
  )
}

export function resolveUploadMimeFromFilename(filename: string): string | null {
  if (!isSafeUploadFilename(filename)) return null
  const ext = path.extname(filename).toLowerCase()
  return UPLOAD_EXT_TO_MIME[ext] ?? null
}

/** Validate uploaded bytes against size limit and strict raster image magic bytes. */
export function validateAndDetectUpload(
  buffer: Uint8Array,
): UploadValidationResult {
  if (!buffer || buffer.byteLength === 0) {
    return { ok: false, status: 400, error: '上传图片不能为空' }
  }
  if (buffer.byteLength > MAX_UPLOAD_BYTES) {
    return { ok: false, status: 413, error: '单张图片不能超过 2MB' }
  }

  const detectedMime = detectImageMimeFromBytes(buffer)
  if (!detectedMime) {
    return { ok: false, status: 400, error: '无法识别为有效图片文件' }
  }
  const ext = UPLOAD_MIME_TO_EXT[detectedMime]
  if (!ext) {
    return {
      ok: false,
      status: 400,
      error: '仅支持 PNG、JPEG、WebP 或 GIF 图片',
    }
  }

  return { ok: true, mime: detectedMime, ext }
}

/** Validate and persist an uploaded announcement image to `uploadsDir`. */
export function saveUploadedImage(
  uploadsDir: string,
  buffer: Uint8Array,
): { ok: true; value: SavedUploadResult } | { ok: false; status: number; error: string } {
  const check = validateAndDetectUpload(buffer)
  if (!check.ok) return check

  fs.mkdirSync(uploadsDir, { recursive: true })
  const filename = `${crypto.randomUUID()}${check.ext}`
  const targetPath = path.join(uploadsDir, filename)
  fs.writeFileSync(targetPath, buffer)

  return {
    ok: true,
    value: {
      url: `/uploads/${filename}`,
      filename,
      mime: check.mime,
      size: buffer.byteLength,
    },
  }
}
