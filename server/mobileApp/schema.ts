import crypto from 'node:crypto'
import path from 'node:path'

export const APP_PLATFORMS = ['android', 'ios'] as const
export type AppPlatform = (typeof APP_PLATFORMS)[number]

export const APP_RELEASE_STATUSES = ['draft', 'published', 'archived'] as const
export type AppReleaseStatus = (typeof APP_RELEASE_STATUSES)[number]

export const ANDROID_APP_PACKAGE_NAME = 'top.botcreplayer.app'
export const RELEASE_PRESIGN_EXPIRES_SEC = 300

const CHANNEL_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/
const SHA256_HEX_RE = /^[a-f0-9]{64}$/i
const SHA256_FINGERPRINT_RE = /^[0-9A-F]{2}(:[0-9A-F]{2}){31}$/
const SAFE_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/

export const RELEASE_PRESIGN_EXT_MIME: Readonly<Record<string, string>> = {
  '.apk': 'application/vnd.android.package-archive',
  '.hbc': 'application/octet-stream',
  '.js': 'application/javascript',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
  '.json': 'application/json',
}

export interface AppReleaseRecord {
  id: string
  platform: AppPlatform
  channel: string
  versionName: string
  versionCode: number
  minSupportedCode: number
  forceUpdate: boolean
  releaseNotes: string
  cosKey: string
  sha256: string
  fileSize: number
  status: AppReleaseStatus
  publishedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface AppOtaBundleRecord {
  id: string
  platform: AppPlatform
  channel: string
  runtimeVersion: string
  bundleVersion: string
  releaseNotes: string
  manifestJson: string
  cosPrefix: string
  sha256: string
  status: AppReleaseStatus
  publishedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface CreateAppReleaseInput {
  platform: AppPlatform
  channel: string
  versionName: string
  versionCode: number
  minSupportedCode: number
  forceUpdate: boolean
  releaseNotes: string
  cosKey: string
  sha256: string
  fileSize: number
  status: AppReleaseStatus
}

export interface UpdateAppReleaseInput {
  platform?: AppPlatform
  channel?: string
  versionName?: string
  versionCode?: number
  minSupportedCode?: number
  forceUpdate?: boolean
  releaseNotes?: string
  cosKey?: string
  sha256?: string
  fileSize?: number
  status?: AppReleaseStatus
}

export interface CreateOtaBundleInput {
  platform: AppPlatform
  channel: string
  runtimeVersion: string
  bundleVersion: string
  releaseNotes: string
  manifestJson: string
  cosPrefix: string
  sha256: string
  status: AppReleaseStatus
}

export interface UpdateOtaBundleInput {
  platform?: AppPlatform
  channel?: string
  runtimeVersion?: string
  bundleVersion?: string
  releaseNotes?: string
  manifestJson?: string
  cosPrefix?: string
  sha256?: string
  status?: AppReleaseStatus
}

export interface PresignReleaseAssetInput {
  cosKey: string
  contentType: string
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; status: number; error: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export function isValidAppPlatform(value: unknown): value is AppPlatform {
  return typeof value === 'string' && (APP_PLATFORMS as readonly string[]).includes(value)
}

export function isValidAppReleaseStatus(value: unknown): value is AppReleaseStatus {
  return (
    typeof value === 'string' &&
    (APP_RELEASE_STATUSES as readonly string[]).includes(value)
  )
}

export function isValidChannel(value: unknown): value is string {
  return typeof value === 'string' && CHANNEL_RE.test(value.trim())
}

export function isValidEntityId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_ID_RE.test(value.trim())
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

/**
 * Sanitize a relative COS object key or asset sub-path.
 * Blocks path traversal (`..`, `.`), leading/trailing slashes, backslashes, NUL bytes,
 * URL schemes, and ASCII control characters.
 */
export function sanitizeCosRelativePath(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > 512) return null
  if (
    trimmed.startsWith('/') ||
    trimmed.endsWith('/') ||
    trimmed.includes('\\') ||
    trimmed.includes('\0') ||
    trimmed.includes('://') ||
    hasControlChars(trimmed)
  ) {
    return null
  }
  const segments = trimmed.split('/')
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') return null
  }
  return segments.join('/')
}

/**
 * Decode and sanitize an OTA asset path extracted from a URL.
 * Rejects raw or percent-encoded traversal, backslashes, NUL bytes, and absolute paths.
 */
export function sanitizeOtaAssetSubpath(rawSegmentsOrPath: string | readonly string[]): string | null {
  const rawSegments =
    typeof rawSegmentsOrPath === 'string'
      ? rawSegmentsOrPath.split('/')
      : rawSegmentsOrPath
  if (rawSegments.length === 0) return null
  const decodedSegments: string[] = []
  for (const rawSeg of rawSegments) {
    if (typeof rawSeg !== 'string' || rawSeg.length === 0) return null
    let decoded: string
    try {
      decoded = decodeURIComponent(rawSeg)
    } catch {
      return null
    }
    if (
      !decoded ||
      decoded === '.' ||
      decoded === '..' ||
      decoded.includes('/') ||
      decoded.includes('\\') ||
      decoded.includes('\0') ||
      hasControlChars(decoded)
    ) {
      return null
    }
    decodedSegments.push(decoded)
  }
  return sanitizeCosRelativePath(decodedSegments.join('/'))
}

export function resolveMimeFromAssetPath(assetPath: string): string {
  const ext = path.posix.extname(assetPath).toLowerCase()
  return RELEASE_PRESIGN_EXT_MIME[ext] ?? 'application/octet-stream'
}

export function parseSha256Fingerprints(raw: string | readonly string[] | undefined): string[] {
  if (!raw) return []
  const parts = typeof raw === 'string' ? raw.split(',') : raw
  const seen = new Set<string>()
  const result: string[] = []
  for (const part of parts) {
    if (typeof part !== 'string') continue
    const normalized = part.trim().toUpperCase()
    if (!SHA256_FINGERPRINT_RE.test(normalized)) continue
    if (!seen.has(normalized)) {
      seen.add(normalized)
      result.push(normalized)
    }
  }
  return result
}

export function buildAndroidAssetLinks(fingerprints: readonly string[]): unknown[] {
  if (fingerprints.length === 0) return []
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: ANDROID_APP_PACKAGE_NAME,
        sha256_cert_fingerprints: [...fingerprints],
      },
    },
  ]
}

function parseManifestJson(raw: unknown): ValidationResult<string> {
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed || trimmed.length > 512 * 1024) {
      return { ok: false, status: 400, error: 'manifestJson 不能为空且不得超过 512KB' }
    }
    try {
      const parsed = JSON.parse(trimmed) as unknown
      if (!isRecord(parsed)) {
        return { ok: false, status: 400, error: 'manifestJson 必须为 JSON 对象' }
      }
      return { ok: true, value: JSON.stringify(parsed) }
    } catch {
      return { ok: false, status: 400, error: 'manifestJson 不是合法的 JSON' }
    }
  }
  if (isRecord(raw)) {
    const serialized = JSON.stringify(raw)
    if (serialized.length > 512 * 1024) {
      return { ok: false, status: 400, error: 'manifestJson 不得超过 512KB' }
    }
    return { ok: true, value: serialized }
  }
  return { ok: false, status: 400, error: 'manifestJson 必须为 JSON 对象或字符串' }
}

export function validateCreateAppReleaseInput(
  body: unknown,
): ValidationResult<CreateAppReleaseInput> {
  if (!isRecord(body)) {
    return { ok: false, status: 400, error: '请求体必须为 JSON 对象' }
  }
  const platform = body.platform ?? 'android'
  if (!isValidAppPlatform(platform)) {
    return { ok: false, status: 400, error: 'platform 必须为 android 或 ios' }
  }
  const channelRaw = body.channel === undefined ? 'stable' : body.channel
  if (!isValidChannel(channelRaw)) {
    return { ok: false, status: 400, error: 'channel 格式无效' }
  }
  const versionName =
    typeof body.versionName === 'string' ? body.versionName.trim() : ''
  if (!versionName || versionName.length > 64) {
    return { ok: false, status: 400, error: 'versionName 必须为 1–64 字符' }
  }
  const versionCode = Number(body.versionCode)
  if (!Number.isInteger(versionCode) || versionCode < 1) {
    return { ok: false, status: 400, error: 'versionCode 必须为正整数' }
  }
  const minSupportedCode =
    body.minSupportedCode === undefined ? 1 : Number(body.minSupportedCode)
  if (!Number.isInteger(minSupportedCode) || minSupportedCode < 1) {
    return { ok: false, status: 400, error: 'minSupportedCode 必须为正整数' }
  }
  const forceUpdate =
    body.forceUpdate === undefined ? false : Boolean(body.forceUpdate)
  const releaseNotes =
    body.releaseNotes === undefined
      ? ''
      : typeof body.releaseNotes === 'string'
        ? body.releaseNotes.trim()
        : null
  if (releaseNotes === null || releaseNotes.length > 16_000) {
    return { ok: false, status: 400, error: 'releaseNotes 格式无效或超出长度限制' }
  }
  const cosKey = sanitizeCosRelativePath(body.cosKey)
  if (!cosKey) {
    return { ok: false, status: 400, error: 'cosKey 必须为合法相对对象路径' }
  }
  const sha256 = typeof body.sha256 === 'string' ? body.sha256.trim().toLowerCase() : ''
  if (!SHA256_HEX_RE.test(sha256)) {
    return { ok: false, status: 400, error: 'sha256 必须为 64 位十六进制哈希' }
  }
  const fileSize = body.fileSize === undefined ? 0 : Number(body.fileSize)
  if (!Number.isInteger(fileSize) || fileSize < 0) {
    return { ok: false, status: 400, error: 'fileSize 必须为非负整数' }
  }
  const status = body.status === undefined ? 'draft' : body.status
  if (!isValidAppReleaseStatus(status)) {
    return { ok: false, status: 400, error: 'status 必须为 draft、published 或 archived' }
  }

  return {
    ok: true,
    value: {
      platform,
      channel: channelRaw.trim(),
      versionName,
      versionCode,
      minSupportedCode,
      forceUpdate,
      releaseNotes,
      cosKey,
      sha256,
      fileSize,
      status,
    },
  }
}

export function validateUpdateAppReleaseInput(
  body: unknown,
): ValidationResult<UpdateAppReleaseInput> {
  if (!isRecord(body)) {
    return { ok: false, status: 400, error: '请求体必须为 JSON 对象' }
  }
  const patch: UpdateAppReleaseInput = {}
  if (body.platform !== undefined) {
    if (!isValidAppPlatform(body.platform)) {
      return { ok: false, status: 400, error: 'platform 必须为 android 或 ios' }
    }
    patch.platform = body.platform
  }
  if (body.channel !== undefined) {
    if (!isValidChannel(body.channel)) {
      return { ok: false, status: 400, error: 'channel 格式无效' }
    }
    patch.channel = body.channel.trim()
  }
  if (body.versionName !== undefined) {
    const v = typeof body.versionName === 'string' ? body.versionName.trim() : ''
    if (!v || v.length > 64) {
      return { ok: false, status: 400, error: 'versionName 必须为 1–64 字符' }
    }
    patch.versionName = v
  }
  if (body.versionCode !== undefined) {
    const v = Number(body.versionCode)
    if (!Number.isInteger(v) || v < 1) {
      return { ok: false, status: 400, error: 'versionCode 必须为正整数' }
    }
    patch.versionCode = v
  }
  if (body.minSupportedCode !== undefined) {
    const v = Number(body.minSupportedCode)
    if (!Number.isInteger(v) || v < 1) {
      return { ok: false, status: 400, error: 'minSupportedCode 必须为正整数' }
    }
    patch.minSupportedCode = v
  }
  if (body.forceUpdate !== undefined) {
    patch.forceUpdate = Boolean(body.forceUpdate)
  }
  if (body.releaseNotes !== undefined) {
    if (typeof body.releaseNotes !== 'string' || body.releaseNotes.length > 16_000) {
      return { ok: false, status: 400, error: 'releaseNotes 格式无效或超出长度限制' }
    }
    patch.releaseNotes = body.releaseNotes.trim()
  }
  if (body.cosKey !== undefined) {
    const cosKey = sanitizeCosRelativePath(body.cosKey)
    if (!cosKey) {
      return { ok: false, status: 400, error: 'cosKey 必须为合法相对对象路径' }
    }
    patch.cosKey = cosKey
  }
  if (body.sha256 !== undefined) {
    const sha256 = typeof body.sha256 === 'string' ? body.sha256.trim().toLowerCase() : ''
    if (!SHA256_HEX_RE.test(sha256)) {
      return { ok: false, status: 400, error: 'sha256 必须为 64 位十六进制哈希' }
    }
    patch.sha256 = sha256
  }
  if (body.fileSize !== undefined) {
    const v = Number(body.fileSize)
    if (!Number.isInteger(v) || v < 0) {
      return { ok: false, status: 400, error: 'fileSize 必须为非负整数' }
    }
    patch.fileSize = v
  }
  if (body.status !== undefined) {
    if (!isValidAppReleaseStatus(body.status)) {
      return { ok: false, status: 400, error: 'status 必须为 draft、published 或 archived' }
    }
    patch.status = body.status
  }
  if (Object.keys(patch).length === 0) {
    return { ok: false, status: 400, error: '至少需要提供一个可更新字段' }
  }
  return { ok: true, value: patch }
}

export function validateCreateOtaBundleInput(
  body: unknown,
): ValidationResult<CreateOtaBundleInput> {
  if (!isRecord(body)) {
    return { ok: false, status: 400, error: '请求体必须为 JSON 对象' }
  }
  const platform = body.platform ?? 'android'
  if (!isValidAppPlatform(platform)) {
    return { ok: false, status: 400, error: 'platform 必须为 android 或 ios' }
  }
  const channelRaw = body.channel === undefined ? 'stable' : body.channel
  if (!isValidChannel(channelRaw)) {
    return { ok: false, status: 400, error: 'channel 格式无效' }
  }
  const runtimeVersion =
    typeof body.runtimeVersion === 'string' ? body.runtimeVersion.trim() : ''
  if (!runtimeVersion || runtimeVersion.length > 64) {
    return { ok: false, status: 400, error: 'runtimeVersion 必须为 1–64 字符' }
  }
  const bundleVersion =
    typeof body.bundleVersion === 'string' ? body.bundleVersion.trim() : ''
  if (!bundleVersion || bundleVersion.length > 64) {
    return { ok: false, status: 400, error: 'bundleVersion 必须为 1–64 字符' }
  }
  const releaseNotes =
    body.releaseNotes === undefined
      ? ''
      : typeof body.releaseNotes === 'string'
        ? body.releaseNotes.trim()
        : null
  if (releaseNotes === null || releaseNotes.length > 16_000) {
    return { ok: false, status: 400, error: 'releaseNotes 格式无效或超出长度限制' }
  }
  const manifestChecked = parseManifestJson(body.manifestJson ?? body.manifest)
  if (!manifestChecked.ok) return manifestChecked
  const cosPrefix = sanitizeCosRelativePath(body.cosPrefix)
  if (!cosPrefix) {
    return { ok: false, status: 400, error: 'cosPrefix 必须为合法相对对象前缀' }
  }
  const sha256 = typeof body.sha256 === 'string' ? body.sha256.trim().toLowerCase() : ''
  if (!SHA256_HEX_RE.test(sha256)) {
    return { ok: false, status: 400, error: 'sha256 必须为 64 位十六进制哈希' }
  }
  const status = body.status === undefined ? 'draft' : body.status
  if (!isValidAppReleaseStatus(status)) {
    return { ok: false, status: 400, error: 'status 必须为 draft、published 或 archived' }
  }

  return {
    ok: true,
    value: {
      platform,
      channel: channelRaw.trim(),
      runtimeVersion,
      bundleVersion,
      releaseNotes,
      manifestJson: manifestChecked.value,
      cosPrefix,
      sha256,
      status,
    },
  }
}

export function validateUpdateOtaBundleInput(
  body: unknown,
): ValidationResult<UpdateOtaBundleInput> {
  if (!isRecord(body)) {
    return { ok: false, status: 400, error: '请求体必须为 JSON 对象' }
  }
  const patch: UpdateOtaBundleInput = {}
  if (body.platform !== undefined) {
    if (!isValidAppPlatform(body.platform)) {
      return { ok: false, status: 400, error: 'platform 必须为 android 或 ios' }
    }
    patch.platform = body.platform
  }
  if (body.channel !== undefined) {
    if (!isValidChannel(body.channel)) {
      return { ok: false, status: 400, error: 'channel 格式无效' }
    }
    patch.channel = body.channel.trim()
  }
  if (body.runtimeVersion !== undefined) {
    const v = typeof body.runtimeVersion === 'string' ? body.runtimeVersion.trim() : ''
    if (!v || v.length > 64) {
      return { ok: false, status: 400, error: 'runtimeVersion 必须为 1–64 字符' }
    }
    patch.runtimeVersion = v
  }
  if (body.bundleVersion !== undefined) {
    const v = typeof body.bundleVersion === 'string' ? body.bundleVersion.trim() : ''
    if (!v || v.length > 64) {
      return { ok: false, status: 400, error: 'bundleVersion 必须为 1–64 字符' }
    }
    patch.bundleVersion = v
  }
  if (body.releaseNotes !== undefined) {
    if (typeof body.releaseNotes !== 'string' || body.releaseNotes.length > 16_000) {
      return { ok: false, status: 400, error: 'releaseNotes 格式无效或超出长度限制' }
    }
    patch.releaseNotes = body.releaseNotes.trim()
  }
  if (body.manifestJson !== undefined || body.manifest !== undefined) {
    const manifestChecked = parseManifestJson(body.manifestJson ?? body.manifest)
    if (!manifestChecked.ok) return manifestChecked
    patch.manifestJson = manifestChecked.value
  }
  if (body.cosPrefix !== undefined) {
    const cosPrefix = sanitizeCosRelativePath(body.cosPrefix)
    if (!cosPrefix) {
      return { ok: false, status: 400, error: 'cosPrefix 必须为合法相对对象前缀' }
    }
    patch.cosPrefix = cosPrefix
  }
  if (body.sha256 !== undefined) {
    const sha256 = typeof body.sha256 === 'string' ? body.sha256.trim().toLowerCase() : ''
    if (!SHA256_HEX_RE.test(sha256)) {
      return { ok: false, status: 400, error: 'sha256 必须为 64 位十六进制哈希' }
    }
    patch.sha256 = sha256
  }
  if (body.status !== undefined) {
    if (!isValidAppReleaseStatus(body.status)) {
      return { ok: false, status: 400, error: 'status 必须为 draft、published 或 archived' }
    }
    patch.status = body.status
  }
  if (Object.keys(patch).length === 0) {
    return { ok: false, status: 400, error: '至少需要提供一个可更新字段' }
  }
  return { ok: true, value: patch }
}

export function validatePresignReleaseAssetInput(
  body: unknown,
): ValidationResult<PresignReleaseAssetInput> {
  if (!isRecord(body)) {
    return { ok: false, status: 400, error: '请求体必须为 JSON 对象' }
  }

  let cosKey: string | null = null
  if (typeof body.key === 'string') {
    cosKey = sanitizeCosRelativePath(body.key)
  } else if (typeof body.cosKey === 'string') {
    cosKey = sanitizeCosRelativePath(body.cosKey)
  } else if (typeof body.filename === 'string') {
    const rawFile = body.filename.trim()
    if (
      !rawFile ||
      rawFile.includes('/') ||
      rawFile.includes('\\') ||
      rawFile.includes('\0') ||
      rawFile === '.' ||
      rawFile === '..'
    ) {
      return { ok: false, status: 400, error: 'filename 包含非法路径字符' }
    }
    const defaultPrefix = body.kind === 'ota' ? 'app-ota' : 'app-releases'
    const prefix =
      body.prefix !== undefined ? sanitizeCosRelativePath(body.prefix) : defaultPrefix
    if (!prefix) {
      return { ok: false, status: 400, error: 'prefix 包含非法路径字符' }
    }
    cosKey = sanitizeCosRelativePath(`${prefix}/${crypto.randomUUID().slice(0, 8)}-${rawFile}`)
  }

  if (!cosKey) {
    return { ok: false, status: 400, error: '缺少合法的 key 或 filename（禁止路径穿越）' }
  }

  const ext = path.posix.extname(cosKey).toLowerCase()
  const defaultMime = RELEASE_PRESIGN_EXT_MIME[ext]
  if (!defaultMime) {
    return {
      ok: false,
      status: 400,
      error: '仅允许预签名 .apk/.hbc/.js/.png/.webp/.ttf/.json 文件',
    }
  }

  let contentType = defaultMime
  if (body.contentType !== undefined) {
    if (
      typeof body.contentType !== 'string' ||
      !body.contentType.trim() ||
      body.contentType.length > 128 ||
      /[\r\n\0]/.test(body.contentType)
    ) {
      return { ok: false, status: 400, error: 'contentType 格式无效' }
    }
    contentType = body.contentType.trim()
  }

  return { ok: true, value: { cosKey, contentType } }
}
