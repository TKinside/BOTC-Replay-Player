import type { Match, SavedCustomScript } from '@/domain'
import type {
  CloudPreferencesPayload,
  CloudTrashItem,
  CloudUsageSummary,
  MatchSnapshotSummary,
  SnapshotReason,
  SyncBootstrapResponse,
  SyncTrashKind,
} from '@/lib/syncContent'

export class SyncApiError extends Error {
  status: number
  code?: string
  constructor(status: number, message: string, code?: string) {
    super(message)
    this.name = 'SyncApiError'
    this.status = status
    this.code = code
  }
}

export class SyncConflictError extends SyncApiError {
  serverVersion: number
  serverUpdatedAt: string
  deletedAt: string | null
  serverMatch?: Match
  serverScript?: SavedCustomScript
  serverPreferences?: CloudPreferencesPayload

  constructor(params: {
    message: string
    serverVersion: number
    serverUpdatedAt: string
    deletedAt: string | null
    serverMatch?: Match
    serverScript?: SavedCustomScript
    serverPreferences?: CloudPreferencesPayload
  }) {
    super(409, params.message, 'VERSION_CONFLICT')
    this.name = 'SyncConflictError'
    this.serverVersion = params.serverVersion
    this.serverUpdatedAt = params.serverUpdatedAt
    this.deletedAt = params.deletedAt
    this.serverMatch = params.serverMatch
    this.serverScript = params.serverScript
    this.serverPreferences = params.serverPreferences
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

async function syncRequest<T>(url: string, init?: RequestInit): Promise<T> {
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
  if (res.status === 409 && typeof data === 'object' && data !== null) {
    const obj = data as {
      error?: string
      serverVersion?: number
      serverUpdatedAt?: string
      deletedAt?: string | null
      serverMatch?: Match
      serverScript?: SavedCustomScript
      serverPreferences?: CloudPreferencesPayload
    }
    throw new SyncConflictError({
      message: obj.error || '云端版本冲突',
      serverVersion: Number(obj.serverVersion) || 1,
      serverUpdatedAt: obj.serverUpdatedAt || new Date().toISOString(),
      deletedAt: obj.deletedAt ?? null,
      serverMatch: obj.serverMatch,
      serverScript: obj.serverScript,
      serverPreferences: obj.serverPreferences,
    })
  }
  if (!res.ok) {
    const obj =
      typeof data === 'object' && data !== null
        ? (data as { error?: string; code?: string })
        : null
    throw new SyncApiError(
      res.status,
      obj?.error || `HTTP ${res.status}`,
      obj?.code,
    )
  }
  return data as T
}

export function fetchSyncBootstrap(
  since?: string | null,
  signal?: AbortSignal,
): Promise<SyncBootstrapResponse> {
  const qs = since ? `?since=${encodeURIComponent(since)}` : ''
  return syncRequest<SyncBootstrapResponse>(`/api/sync/bootstrap${qs}`, { signal })
}

export function pushCloudMatch(params: {
  match: Match
  baseVersion: number | null
  force?: boolean
  snapshotReason?: Exclude<SnapshotReason, 'pre_restore'>
}): Promise<{
  ok: true
  clientId: string
  version: number
  serverUpdatedAt: string
  created: boolean
  deduped: boolean
  usage: CloudUsageSummary
}> {
  return syncRequest(`/api/sync/matches/${encodeURIComponent(params.match.id)}`, {
    method: 'PUT',
    body: JSON.stringify({
      match: params.match,
      baseVersion: params.baseVersion,
      force: params.force ?? false,
      snapshotReason: params.snapshotReason ?? 'auto',
    }),
  })
}

export function deleteCloudMatch(clientId: string): Promise<{
  ok: true
  version: number
  serverUpdatedAt: string
  deleted: boolean
  usage: CloudUsageSummary
}> {
  return syncRequest(`/api/sync/matches/${encodeURIComponent(clientId)}`, {
    method: 'DELETE',
  })
}

export function pushCloudScript(params: {
  script: SavedCustomScript
  baseVersion: number | null
  force?: boolean
}): Promise<{
  ok: true
  clientId: string
  version: number
  serverUpdatedAt: string
  created: boolean
  deduped: boolean
  usage: CloudUsageSummary
}> {
  return syncRequest(`/api/sync/scripts/${encodeURIComponent(params.script.id)}`, {
    method: 'PUT',
    body: JSON.stringify({
      script: params.script,
      baseVersion: params.baseVersion,
      force: params.force ?? false,
    }),
  })
}

export function deleteCloudScript(clientId: string): Promise<{
  ok: true
  version: number
  serverUpdatedAt: string
  deleted: boolean
  usage: CloudUsageSummary
}> {
  return syncRequest(`/api/sync/scripts/${encodeURIComponent(clientId)}`, {
    method: 'DELETE',
  })
}

export function pushCloudPreferences(params: {
  preferences: CloudPreferencesPayload
  baseVersion: number | null
  force?: boolean
}): Promise<{
  ok: true
  version: number
  serverUpdatedAt: string
  deduped: boolean
}> {
  return syncRequest('/api/sync/preferences', {
    method: 'PUT',
    body: JSON.stringify({
      preferences: params.preferences,
      baseVersion: params.baseVersion,
      force: params.force ?? false,
    }),
  })
}

export function fetchCloudTrash(): Promise<{
  items: CloudTrashItem[]
  usage: CloudUsageSummary
}> {
  return syncRequest('/api/sync/trash')
}

export function restoreCloudTrashItem(
  kind: SyncTrashKind,
  clientId: string,
): Promise<{
  ok: true
  kind: SyncTrashKind
  clientId: string
  version: number
  serverUpdatedAt: string
  item: Match | SavedCustomScript
  usage: CloudUsageSummary
}> {
  return syncRequest(
    `/api/sync/trash/${kind}/${encodeURIComponent(clientId)}/restore`,
    { method: 'POST' },
  )
}

export function purgeCloudTrashItem(
  kind: SyncTrashKind,
  clientId: string,
): Promise<{ ok: true; usage: CloudUsageSummary }> {
  return syncRequest(`/api/sync/trash/${kind}/${encodeURIComponent(clientId)}`, {
    method: 'DELETE',
  })
}

export function emptyCloudTrash(): Promise<{
  ok: true
  deletedMatches: number
  deletedScripts: number
  usage: CloudUsageSummary
}> {
  return syncRequest('/api/sync/trash', { method: 'DELETE' })
}

export function fetchMatchSnapshots(
  clientId: string,
): Promise<{ items: MatchSnapshotSummary[] }> {
  return syncRequest(`/api/sync/matches/${encodeURIComponent(clientId)}/snapshots`)
}

export function createManualMatchSnapshot(
  clientId: string,
): Promise<{ snapshot: MatchSnapshotSummary; items: MatchSnapshotSummary[] }> {
  return syncRequest(`/api/sync/matches/${encodeURIComponent(clientId)}/snapshots`, {
    method: 'POST',
    body: JSON.stringify({}),
  })
}

export function restoreMatchSnapshot(
  clientId: string,
  snapshotId: string,
): Promise<{
  ok: true
  clientId: string
  version: number
  serverUpdatedAt: string
  match: Match
  snapshots: MatchSnapshotSummary[]
}> {
  return syncRequest(
    `/api/sync/matches/${encodeURIComponent(clientId)}/snapshots/${encodeURIComponent(snapshotId)}/restore`,
    { method: 'POST' },
  )
}
