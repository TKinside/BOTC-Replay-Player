import type {
  AdminCommentsResponse,
  ClaimAction,
  ClaimedMatchesResponse,
  ClaimMode,
  CommunityCommentItem,
  CommunityMatchSource,
  CommunityPendingClaim,
  IncomingClaimsResponse,
  MatchClaimsResponse,
  MatchCommentsResponse,
  NotificationsResponse,
} from '@/lib/communityContent'

export class CommunityApiError extends Error {
  status: number
  code?: string

  constructor(status: number, message: string, code?: string) {
    super(message)
    this.name = 'CommunityApiError'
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

async function communityRequest<T>(url: string, init?: RequestInit): Promise<T> {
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
    throw new CommunityApiError(res.status, message, code)
  }
  return data as T
}

function buildSourceEndpoint(
  source: CommunityMatchSource,
  leaf: 'comments' | 'claims',
): { url: string; headers: Record<string, string> } {
  if (source.kind === 'match') {
    const handle = encodeURIComponent(source.handle.trim().toLowerCase())
    const clientId = encodeURIComponent(source.clientId.trim())
    return {
      url: `/api/community/matches/${handle}/${clientId}/${leaf}`,
      headers: {},
    }
  }
  const slug = encodeURIComponent(source.slug.trim())
  const headers: Record<string, string> = {}
  if (source.passcode?.trim()) {
    headers['x-share-passcode'] = source.passcode.trim()
  }
  return {
    url: `/api/community/shares/${slug}/${leaf}`,
    headers,
  }
}

// --- Comments ---

export async function fetchMatchComments(
  source: CommunityMatchSource,
  signal?: AbortSignal,
): Promise<MatchCommentsResponse> {
  const { url, headers } = buildSourceEndpoint(source, 'comments')
  return communityRequest<MatchCommentsResponse>(url, { headers, signal })
}

export async function postMatchComment(
  source: CommunityMatchSource,
  payload: {
    body: string
    parentCommentId?: string | null
    replyToUserId?: string | null
  },
): Promise<{ comment: CommunityCommentItem }> {
  const { url, headers } = buildSourceEndpoint(source, 'comments')
  return communityRequest<{ comment: CommunityCommentItem }>(url, {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
  })
}

export async function toggleCommentLike(
  commentId: string,
): Promise<{ liked: boolean; likeCount: number }> {
  return communityRequest<{ liked: boolean; likeCount: number }>(
    `/api/community/comments/${encodeURIComponent(commentId)}/like`,
    { method: 'POST' },
  )
}

export async function toggleCommentPin(
  commentId: string,
  pinned?: boolean,
): Promise<{ pinned: boolean }> {
  return communityRequest<{ pinned: boolean }>(
    `/api/community/comments/${encodeURIComponent(commentId)}/pin`,
    {
      method: 'PATCH',
      body: JSON.stringify(pinned === undefined ? {} : { pinned }),
    },
  )
}

export async function deleteCommunityComment(
  commentId: string,
): Promise<{ ok: true; id: string }> {
  return communityRequest<{ ok: true; id: string }>(
    `/api/community/comments/${encodeURIComponent(commentId)}`,
    { method: 'DELETE' },
  )
}

export async function updateMatchCommunitySettings(
  clientId: string,
  patch: {
    commentsEnabled?: boolean
    claimMode?: ClaimMode
  },
): Promise<{ clientId: string; commentsEnabled: boolean; claimMode: ClaimMode }> {
  return communityRequest<{
    clientId: string
    commentsEnabled: boolean
    claimMode: ClaimMode
  }>(`/api/community/matches/${encodeURIComponent(clientId.trim())}/settings`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  })
}

// --- Seat Claims ---

export async function fetchMatchClaims(
  source: CommunityMatchSource,
  signal?: AbortSignal,
): Promise<MatchClaimsResponse> {
  const { url, headers } = buildSourceEndpoint(source, 'claims')
  return communityRequest<MatchClaimsResponse>(url, { headers, signal })
}

export async function submitSeatClaim(
  source: CommunityMatchSource,
  payload: {
    seatPlayerId: string
    note?: string
  },
): Promise<{ claim: CommunityPendingClaim; autoApproved: boolean }> {
  const { url, headers } = buildSourceEndpoint(source, 'claims')
  return communityRequest<{ claim: CommunityPendingClaim; autoApproved: boolean }>(
    url,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    },
  )
}

export async function assignSeatClaimByOwner(
  clientId: string,
  payload: {
    seatPlayerId: string
    handle: string
    note?: string
  },
): Promise<{ claim: CommunityPendingClaim }> {
  return communityRequest<{ claim: CommunityPendingClaim }>(
    `/api/community/matches/${encodeURIComponent(clientId.trim())}/claims/assign`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

export async function actOnSeatClaim(
  claimId: string,
  action: ClaimAction,
): Promise<{ claim: CommunityPendingClaim }> {
  return communityRequest<{ claim: CommunityPendingClaim }>(
    `/api/community/claims/${encodeURIComponent(claimId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ action }),
    },
  )
}

export async function fetchIncomingClaims(
  signal?: AbortSignal,
): Promise<IncomingClaimsResponse> {
  return communityRequest<IncomingClaimsResponse>('/api/community/claims/incoming', {
    signal,
  })
}

export async function fetchProfileClaimedMatches(
  handle: string,
  signal?: AbortSignal,
): Promise<ClaimedMatchesResponse> {
  return communityRequest<ClaimedMatchesResponse>(
    `/api/community/profiles/${encodeURIComponent(handle.trim().toLowerCase())}/claimed-matches`,
    { signal },
  )
}

export async function fetchMyClaimedMatches(
  signal?: AbortSignal,
): Promise<ClaimedMatchesResponse> {
  return communityRequest<ClaimedMatchesResponse>('/api/community/me/claimed-matches', {
    signal,
  })
}

// --- Notifications ---

export async function fetchCommunityNotifications(
  signal?: AbortSignal,
): Promise<NotificationsResponse> {
  return communityRequest<NotificationsResponse>('/api/community/notifications', {
    signal,
  })
}

export async function markCommunityNotificationRead(
  id: string,
): Promise<{ ok: true; id: string; readAt: string }> {
  return communityRequest<{ ok: true; id: string; readAt: string }>(
    `/api/community/notifications/${encodeURIComponent(id)}/read`,
    { method: 'POST' },
  )
}

export async function markAllCommunityNotificationsRead(): Promise<{
  ok: true
  updatedCount: number
}> {
  return communityRequest<{ ok: true; updatedCount: number }>(
    '/api/community/notifications/read-all',
    { method: 'POST' },
  )
}

// --- Admin Comments Moderation ---

export async function fetchAdminComments(
  params?: {
    q?: string
    handle?: string
    limit?: number
    offset?: number
  },
  signal?: AbortSignal,
): Promise<AdminCommentsResponse> {
  const qs = new URLSearchParams()
  if (params?.q?.trim()) qs.set('q', params.q.trim())
  const cleanHandle = params?.handle?.trim().replace(/^@+/, '').trim().toLowerCase()
  if (cleanHandle) qs.set('handle', cleanHandle)
  if (typeof params?.limit === 'number' && params.limit > 0) {
    qs.set('limit', String(params.limit))
  }
  if (typeof params?.offset === 'number' && params.offset >= 0) {
    qs.set('offset', String(params.offset))
  }
  const query = qs.toString()
  return communityRequest<AdminCommentsResponse>(
    `/api/admin/comments${query ? `?${query}` : ''}`,
    { signal },
  )
}

export async function deleteAdminComment(
  commentId: string,
): Promise<{ ok: true; id: string }> {
  return communityRequest<{ ok: true; id: string }>(
    `/api/admin/comments/${encodeURIComponent(commentId)}`,
    { method: 'DELETE' },
  )
}
