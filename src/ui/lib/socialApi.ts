import type { Match, SavedCustomScript } from '@/domain'
import type {
  MyMatchVisibilityItem,
  PublicAuthorSummary,
  PublicMatchesFeedResponse,
  PublicMatchWinnerFilter,
  PublicPlazaTeaserResponse,
  PublicProfileResponse,
  PublicStorytellersFeedResponse,
  ShareRecordSummary,
  ShareViewResponse,
  SocialItemKind,
  SocialItemVisibility,
  StorytellerDirectoryItem,
} from '@/lib/socialContent'
import { getOrFetch, invalidatePrefix } from './clientSwrCache'

const SOCIAL_CACHE_PREFIX = 'social:'

/** Invalidate cached social feed & visibility responses (defaults to all `social:` keys). */
export function invalidateSocialCache(prefix = SOCIAL_CACHE_PREFIX): void {
  invalidatePrefix(prefix)
}

export class SocialApiError extends Error {
  status: number
  code?: string

  constructor(status: number, message: string, code?: string) {
    super(message)
    this.name = 'SocialApiError'
    this.status = status
    this.code = code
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

function extractErrorPayload(
  data: unknown,
  fallback: string,
): { message: string; code?: string } {
  if (typeof data === 'object' && data !== null) {
    const obj = data as { error?: unknown; code?: unknown }
    return {
      message: typeof obj.error === 'string' && obj.error.trim() ? obj.error : fallback,
      code: typeof obj.code === 'string' && obj.code.trim() ? obj.code : undefined,
    }
  }
  return { message: fallback }
}

async function socialRequest<T>(url: string, init?: RequestInit): Promise<T> {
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
    const { message, code } = extractErrorPayload(data, `HTTP ${res.status}`)
    throw new SocialApiError(res.status, message, code)
  }
  return data as T
}

export async function searchStorytellerProfiles(
  query: string,
  limit = 24,
  signal?: AbortSignal,
): Promise<StorytellerDirectoryItem[]> {
  const qs = new URLSearchParams()
  if (query.trim()) qs.set('q', query.trim())
  qs.set('limit', String(limit))
  const data = await socialRequest<{ items?: StorytellerDirectoryItem[] }>(
    `/api/profiles/search?${qs.toString()}`,
    { signal },
  )
  return data.items ?? []
}

export async function fetchPublicProfile(
  handle: string,
  signal?: AbortSignal,
): Promise<PublicProfileResponse> {
  return socialRequest<PublicProfileResponse>(
    `/api/profiles/${encodeURIComponent(handle.trim().toLowerCase())}`,
    { signal },
  )
}

export async function fetchPublicProfileMatch(
  handle: string,
  clientId: string,
  signal?: AbortSignal,
): Promise<{ author: PublicAuthorSummary; match: Match }> {
  return socialRequest(
    `/api/profiles/${encodeURIComponent(handle.trim().toLowerCase())}/matches/${encodeURIComponent(clientId)}`,
    { signal },
  )
}

export async function fetchPublicProfileScript(
  handle: string,
  clientId: string,
  signal?: AbortSignal,
): Promise<{ author: PublicAuthorSummary; script: SavedCustomScript }> {
  return socialRequest(
    `/api/profiles/${encodeURIComponent(handle.trim().toLowerCase())}/scripts/${encodeURIComponent(clientId)}`,
    { signal },
  )
}

export async function fetchBookmarks(
  signal?: AbortSignal,
): Promise<StorytellerDirectoryItem[]> {
  const data = await socialRequest<{ items?: StorytellerDirectoryItem[] }>(
    '/api/bookmarks',
    { signal },
  )
  return data.items ?? []
}

export async function addBookmark(
  handle: string,
): Promise<{ ok: true; isBookmarked: true }> {
  const res = await socialRequest<{ ok: true; isBookmarked: true }>(
    `/api/bookmarks/${encodeURIComponent(handle.trim().toLowerCase())}`,
    { method: 'POST' },
  )
  invalidateSocialCache()
  return res
}

export async function removeBookmark(
  handle: string,
): Promise<{ ok: true; isBookmarked: false }> {
  const res = await socialRequest<{ ok: true; isBookmarked: false }>(
    `/api/bookmarks/${encodeURIComponent(handle.trim().toLowerCase())}`,
    { method: 'DELETE' },
  )
  invalidateSocialCache()
  return res
}

export async function fetchPublicStorytellersFeed(
  params: {
    q?: string
    scriptName?: string
    winner?: PublicMatchWinnerFilter
    bookmarkedOnly?: boolean
  },
  signal?: AbortSignal,
): Promise<PublicStorytellersFeedResponse> {
  const qs = new URLSearchParams()
  if (params.q?.trim()) qs.set('q', params.q.trim())
  if (params.scriptName) qs.set('scriptName', params.scriptName)
  if (params.winner && params.winner !== 'all') qs.set('winner', params.winner)
  if (params.bookmarkedOnly) qs.set('bookmarkedOnly', '1')
  const query = qs.toString()
  const url = `/api/social/public-storytellers${query ? `?${query}` : ''}`
  return getOrFetch(
    `${SOCIAL_CACHE_PREFIX}public-storytellers:${query}`,
    () => socialRequest<PublicStorytellersFeedResponse>(url),
    { signal },
  )
}

export async function fetchPublicMatchesFeed(
  params: {
    q?: string
    scriptName?: string
    winner?: PublicMatchWinnerFilter
    handle?: string
    date?: string
    page?: number
    pageSize?: number
  },
  signal?: AbortSignal,
): Promise<PublicMatchesFeedResponse> {
  const qs = new URLSearchParams()
  if (params.q?.trim()) qs.set('q', params.q.trim())
  if (params.scriptName) qs.set('scriptName', params.scriptName)
  if (params.winner && params.winner !== 'all') qs.set('winner', params.winner)
  const cleanHandle = params.handle?.trim().replace(/^@+/, '').trim().toLowerCase()
  if (cleanHandle) qs.set('handle', cleanHandle)
  const cleanDate = params.date?.trim()
  if (cleanDate && /^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) qs.set('date', cleanDate)
  if (params.page && params.page > 1) qs.set('page', String(params.page))
  if (params.pageSize) qs.set('pageSize', String(params.pageSize))
  const query = qs.toString()
  const url = `/api/social/public-matches${query ? `?${query}` : ''}`
  return getOrFetch(
    `${SOCIAL_CACHE_PREFIX}public-matches:${query}`,
    () => socialRequest<PublicMatchesFeedResponse>(url),
    { signal },
  )
}

export async function fetchPublicPlazaTeaser(
  signal?: AbortSignal,
): Promise<PublicPlazaTeaserResponse> {
  return getOrFetch(
    `${SOCIAL_CACHE_PREFIX}public-teaser`,
    () =>
      socialRequest<PublicPlazaTeaserResponse>('/api/social/public-teaser', {
        cache: 'default',
      }),
    { signal },
  )
}

export async function fetchMyMatchesVisibility(
  signal?: AbortSignal,
): Promise<MyMatchVisibilityItem[]> {
  return getOrFetch(
    `${SOCIAL_CACHE_PREFIX}my-matches`,
    async () => {
      const data = await socialRequest<{ items?: MyMatchVisibilityItem[] }>(
        '/api/social/my-matches',
      )
      return data.items ?? []
    },
    { signal },
  )
}

export async function updateItemVisibility(
  kind: SocialItemKind,
  clientId: string,
  visibility: SocialItemVisibility,
): Promise<{
  ok: true
  kind: SocialItemKind
  clientId: string
  visibility: SocialItemVisibility
}> {
  const res = await socialRequest<{
    ok: true
    kind: SocialItemKind
    clientId: string
    visibility: SocialItemVisibility
  }>(`/api/social/visibility/${kind}/${encodeURIComponent(clientId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ visibility }),
  })
  invalidateSocialCache()
  return res
}

export async function batchUpdateItemVisibility(
  kind: SocialItemKind,
  visibility: 'public' | 'private',
): Promise<{
  ok: true
  kind: SocialItemKind
  visibility: 'public' | 'private'
  updatedCount: number
}> {
  const res = await socialRequest<{
    ok: true
    kind: SocialItemKind
    visibility: 'public' | 'private'
    updatedCount: number
  }>(`/api/social/visibility/${kind}/batch`, {
    method: 'PATCH',
    body: JSON.stringify({ visibility }),
  })
  invalidateSocialCache()
  return res
}

export async function fetchAllMyShares(
  signal?: AbortSignal,
): Promise<ShareRecordSummary[]> {
  return fetchItemShares(undefined, undefined, signal)
}

export async function fetchItemShares(
  kind?: SocialItemKind,
  clientId?: string,
  signal?: AbortSignal,
): Promise<ShareRecordSummary[]> {
  const qs = new URLSearchParams()
  if (kind) qs.set('kind', kind)
  if (clientId) qs.set('clientId', clientId)
  const query = qs.toString()
  const data = await socialRequest<{ items?: ShareRecordSummary[] }>(
    `/api/shares${query ? `?${query}` : ''}`,
    { signal },
  )
  return data.items ?? []
}

export async function createShareLink(payload: {
  kind: SocialItemKind
  clientId: string
  title?: string
  passcode?: string
  defaultBlind?: boolean
  allowImport?: boolean
  expiresInDays?: number | null
  match?: Match
  script?: SavedCustomScript
}): Promise<{ share: ShareRecordSummary }> {
  const res = await socialRequest<{ share: ShareRecordSummary }>('/api/shares', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  invalidateSocialCache()
  return res
}

export async function updateShareLink(
  slug: string,
  patch: {
    passcode?: string | null
    defaultBlind?: boolean
    allowImport?: boolean
    revoked?: boolean
  },
): Promise<{ share: ShareRecordSummary }> {
  const res = await socialRequest<{ share: ShareRecordSummary }>(
    `/api/shares/${encodeURIComponent(slug)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
  )
  invalidateSocialCache()
  return res
}

export async function deleteShareLink(slug: string): Promise<{ ok: true }> {
  const res = await socialRequest<{ ok: true }>(
    `/api/shares/${encodeURIComponent(slug)}`,
    {
      method: 'DELETE',
    },
  )
  invalidateSocialCache()
  return res
}

export async function fetchPublicShare(
  slug: string,
  signal?: AbortSignal,
): Promise<ShareViewResponse> {
  return socialRequest<ShareViewResponse>(
    `/api/s/${encodeURIComponent(slug.trim())}`,
    { signal },
  )
}

export async function verifyPublicSharePasscode(
  slug: string,
  passcode: string,
): Promise<ShareViewResponse> {
  return socialRequest<ShareViewResponse>(
    `/api/s/${encodeURIComponent(slug.trim())}/verify`,
    {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    },
  )
}
