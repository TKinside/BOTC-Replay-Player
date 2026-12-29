const PUBLIC_APP_FETCH_TIMEOUT_MS = 6000

export type PublicAppPlatform = 'android' | 'ios'

export interface PublicAppReleaseSummary {
  id: string
  platform: PublicAppPlatform
  channel: string
  versionName: string
  versionCode: number
  minSupportedCode: number
  forceUpdate: boolean
  releaseNotes: string
  sha256: string
  fileSize: number
  downloadUrl: string
  publishedAt: string | null
}

export interface PublicAppLatestResponse {
  available: boolean
  hasUpdate: boolean
  forceUpdate: boolean
  downloadUrl: string | null
  sha256: string | null
  fileSize: number | null
  releaseNotes: string | null
  latest: PublicAppReleaseSummary | null
}

const UNAVAILABLE_RESPONSE: PublicAppLatestResponse = {
  available: false,
  hasUpdate: false,
  forceUpdate: false,
  downloadUrl: null,
  sha256: null,
  fileSize: null,
  releaseNotes: null,
  latest: null,
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function isJsonResponse(res: Response): boolean {
  const contentType = res.headers.get('content-type') ?? ''
  return contentType.toLowerCase().includes('application/json')
}

function isSafeDownloadUrl(value: string): boolean {
  if (value.startsWith('/') && !value.startsWith('//')) return true
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'https:' || parsed.protocol === 'http:'
  } catch {
    return false
  }
}

function normalizeReleaseSummary(
  raw: unknown,
  fallbackDownloadUrl: string | null,
): PublicAppReleaseSummary | null {
  if (!isRecord(raw)) return null
  const id = typeof raw.id === 'string' ? raw.id.trim() : ''
  const versionName = typeof raw.versionName === 'string' ? raw.versionName.trim() : ''
  const rawDownloadUrl =
    typeof raw.downloadUrl === 'string' && raw.downloadUrl.trim()
      ? raw.downloadUrl.trim()
      : fallbackDownloadUrl ?? ''
  const platform = raw.platform === 'android' || raw.platform === 'ios' ? raw.platform : null
  const channel = typeof raw.channel === 'string' && raw.channel.trim() ? raw.channel.trim() : 'stable'
  const versionCode = typeof raw.versionCode === 'number' && Number.isFinite(raw.versionCode) ? raw.versionCode : null
  const minSupportedCode =
    typeof raw.minSupportedCode === 'number' && Number.isFinite(raw.minSupportedCode)
      ? raw.minSupportedCode
      : 0
  const fileSize =
    typeof raw.fileSize === 'number' && Number.isFinite(raw.fileSize) && raw.fileSize >= 0
      ? raw.fileSize
      : 0

  if (!id || !versionName || !platform || versionCode === null || !rawDownloadUrl || !isSafeDownloadUrl(rawDownloadUrl)) {
    return null
  }

  return {
    id,
    platform,
    channel,
    versionName,
    versionCode,
    minSupportedCode,
    forceUpdate: raw.forceUpdate === true,
    releaseNotes: typeof raw.releaseNotes === 'string' ? raw.releaseNotes : '',
    sha256: typeof raw.sha256 === 'string' ? raw.sha256.trim() : '',
    fileSize,
    downloadUrl: rawDownloadUrl,
    publishedAt: typeof raw.publishedAt === 'string' && raw.publishedAt.trim() ? raw.publishedAt.trim() : null,
  }
}

/**
 * Fetch the latest published native mobile release from `GET /api/app/latest`.
 * Gracefully degrades to `{ available: false, latest: null, ... }` on static hosts,
 * 404 responses, non-JSON payloads, or network errors without throwing.
 */
export async function fetchLatestPublicAppRelease(
  platform: PublicAppPlatform = 'android',
  channel = 'stable',
  signal?: AbortSignal,
): Promise<PublicAppLatestResponse> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), PUBLIC_APP_FETCH_TIMEOUT_MS)
  const onParentAbort = () => controller.abort()
  if (signal) {
    if (signal.aborted) controller.abort()
    else signal.addEventListener('abort', onParentAbort, { once: true })
  }

  try {
    const query = new URLSearchParams({
      platform,
      channel: channel.trim() || 'stable',
    })
    const res = await fetch(`/api/app/latest?${query.toString()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    })
    if (!res.ok || !isJsonResponse(res)) {
      return UNAVAILABLE_RESPONSE
    }

    const data: unknown = await res.json()
    if (!isRecord(data) || typeof data.hasUpdate !== 'boolean' || !('latest' in data)) {
      return UNAVAILABLE_RESPONSE
    }

    if (data.latest === null) {
      return {
        available: true,
        hasUpdate: false,
        forceUpdate: false,
        downloadUrl: null,
        sha256: null,
        fileSize: null,
        releaseNotes: null,
        latest: null,
      }
    }

    const topDownloadUrl =
      typeof data.downloadUrl === 'string' && data.downloadUrl.trim()
        ? data.downloadUrl.trim()
        : null
    const latest = normalizeReleaseSummary(data.latest, topDownloadUrl)
    if (!latest) {
      return UNAVAILABLE_RESPONSE
    }

    return {
      available: true,
      hasUpdate: data.hasUpdate,
      forceUpdate: data.forceUpdate === true,
      downloadUrl: latest.downloadUrl,
      sha256: typeof data.sha256 === 'string' ? data.sha256.trim() : latest.sha256,
      fileSize:
        typeof data.fileSize === 'number' && Number.isFinite(data.fileSize)
          ? data.fileSize
          : latest.fileSize,
      releaseNotes:
        typeof data.releaseNotes === 'string' ? data.releaseNotes : latest.releaseNotes,
      latest,
    }
  } catch {
    return UNAVAILABLE_RESPONSE
  } finally {
    clearTimeout(timer)
    if (signal) {
      signal.removeEventListener('abort', onParentAbort)
    }
  }
}
