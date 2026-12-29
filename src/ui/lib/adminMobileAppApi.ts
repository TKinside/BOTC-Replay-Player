export const APP_PLATFORMS = ['android', 'ios'] as const
export type AppPlatform = (typeof APP_PLATFORMS)[number]

export const APP_RELEASE_STATUSES = ['draft', 'published', 'archived'] as const
export type AppReleaseStatus = (typeof APP_RELEASE_STATUSES)[number]

export const ANDROID_APP_PACKAGE_NAME = 'top.botcreplayer.app'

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

export interface AdminAppReleaseFilters {
  platform?: AppPlatform
  channel?: string
  status?: AppReleaseStatus
}

export interface AdminOtaBundleFilters {
  platform?: AppPlatform
  channel?: string
  runtimeVersion?: string
  status?: AppReleaseStatus
}

export interface AdminAppReleasesResponse {
  items: AppReleaseRecord[]
  cosReleasesConfigured: boolean
}

export interface AdminOtaBundlesResponse {
  items: AppOtaBundleRecord[]
  cosReleasesConfigured: boolean
}

export interface PresignReleaseAssetPayload {
  cosKey: string
  contentType: string
}

export interface PresignReleaseAssetResponse {
  cosKey: string
  bucket: string
  putUrl: string
  contentType: string
  expiresSec: number
}

export interface CreateAppReleasePayload {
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

export type UpdateAppReleasePayload = Partial<CreateAppReleasePayload>

export interface CreateOtaBundlePayload {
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

export type UpdateOtaBundlePayload = Partial<CreateOtaBundlePayload>

export interface AndroidAssetLinkStatement {
  relation?: string[]
  target?: {
    namespace?: string
    package_name?: string
    sha256_cert_fingerprints?: string[]
  }
}

export class AdminMobileAppApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'AdminMobileAppApiError'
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

async function requestAdminJson<T>(url: string, init?: RequestInit): Promise<T> {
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
    throw new AdminMobileAppApiError(
      res.status,
      extractError(data, `HTTP ${res.status}`),
    )
  }
  if (data === null) {
    throw new AdminMobileAppApiError(res.status, `HTTP ${res.status}`)
  }
  return data as T
}

function buildQuery(params: Record<string, string | undefined>): string {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    const trimmed = v?.trim()
    if (trimmed) sp.set(k, trimmed)
  }
  const qs = sp.toString()
  return qs ? `?${qs}` : ''
}

export function buildReleaseDownloadPath(id: string): string {
  return `/api/app/download/${encodeURIComponent(id)}`
}

export async function fetchAdminAppReleases(
  filters?: AdminAppReleaseFilters,
): Promise<AdminAppReleasesResponse> {
  const qs = buildQuery({
    platform: filters?.platform,
    channel: filters?.channel,
    status: filters?.status,
  })
  const data = await requestAdminJson<Partial<AdminAppReleasesResponse>>(
    `/api/admin/app-releases${qs}`,
  )
  return {
    items: Array.isArray(data.items) ? data.items : [],
    cosReleasesConfigured: Boolean(data.cosReleasesConfigured),
  }
}

export async function presignAdminReleaseAsset({
  cosKey,
  contentType,
}: PresignReleaseAssetPayload): Promise<PresignReleaseAssetResponse> {
  return requestAdminJson<PresignReleaseAssetResponse>(
    '/api/admin/app-releases/presign',
    {
      method: 'POST',
      body: JSON.stringify({ cosKey, contentType }),
    },
  )
}

export async function uploadFileToPresignedUrl(
  putUrl: string,
  file: Blob,
  contentType: string,
): Promise<void> {
  const res = await fetch(putUrl, {
    method: 'PUT',
    headers: {
      'Content-Type': contentType,
    },
    body: file,
  })
  if (!res.ok) {
    throw new AdminMobileAppApiError(
      res.status,
      `COS upload failed (HTTP ${res.status})`,
    )
  }
}

export async function computeFileSha256Hex(file: Blob): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto API (crypto.subtle) is unavailable in this context')
  }
  const buffer = await file.arrayBuffer()
  const digest = await globalThis.crypto.subtle.digest('SHA-256', buffer)
  const bytes = new Uint8Array(digest)
  let hex = ''
  for (let i = 0; i < bytes.length; i += 1) {
    hex += bytes[i]!.toString(16).padStart(2, '0')
  }
  return hex
}

export async function createAdminAppRelease(
  payload: CreateAppReleasePayload,
): Promise<AppReleaseRecord> {
  const data = await requestAdminJson<{ item: AppReleaseRecord }>(
    '/api/admin/app-releases',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
  return data.item
}

export async function updateAdminAppRelease(
  id: string,
  patch: UpdateAppReleasePayload,
): Promise<AppReleaseRecord> {
  const data = await requestAdminJson<{ item: AppReleaseRecord }>(
    `/api/admin/app-releases/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
  )
  return data.item
}

export async function deleteAdminAppRelease(id: string): Promise<void> {
  await requestAdminJson<{ ok: boolean }>(
    `/api/admin/app-releases/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    },
  )
}

export async function fetchAdminOtaBundles(
  filters?: AdminOtaBundleFilters,
): Promise<AdminOtaBundlesResponse> {
  const qs = buildQuery({
    platform: filters?.platform,
    channel: filters?.channel,
    runtimeVersion: filters?.runtimeVersion,
    status: filters?.status,
  })
  const data = await requestAdminJson<Partial<AdminOtaBundlesResponse>>(
    `/api/admin/app-ota${qs}`,
  )
  return {
    items: Array.isArray(data.items) ? data.items : [],
    cosReleasesConfigured: Boolean(data.cosReleasesConfigured),
  }
}

export async function createAdminOtaBundle(
  payload: CreateOtaBundlePayload,
): Promise<AppOtaBundleRecord> {
  const data = await requestAdminJson<{ item: AppOtaBundleRecord }>(
    '/api/admin/app-ota',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
  return data.item
}

export async function updateAdminOtaBundle(
  id: string,
  patch: UpdateOtaBundlePayload,
): Promise<AppOtaBundleRecord> {
  const data = await requestAdminJson<{ item: AppOtaBundleRecord }>(
    `/api/admin/app-ota/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
  )
  return data.item
}

export async function deleteAdminOtaBundle(id: string): Promise<void> {
  await requestAdminJson<{ ok: boolean }>(
    `/api/admin/app-ota/${encodeURIComponent(id)}`,
    {
      method: 'DELETE',
    },
  )
}

export async function fetchPublicAssetLinks(): Promise<AndroidAssetLinkStatement[]> {
  const res = await fetch('/.well-known/assetlinks.json', {
    method: 'GET',
    cache: 'no-store',
  })
  const data = await readJsonSafe(res)
  if (!res.ok) {
    throw new AdminMobileAppApiError(
      res.status,
      extractError(data, `HTTP ${res.status}`),
    )
  }
  if (!Array.isArray(data)) {
    throw new AdminMobileAppApiError(res.status, 'Invalid assetlinks.json payload')
  }
  return data as AndroidAssetLinkStatement[]
}
