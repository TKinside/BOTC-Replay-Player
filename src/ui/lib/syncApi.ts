import type { Match, SavedCustomScript } from '@/domain'
import type { AuthUser } from '@/lib/accountContent'
import type {
  CloudPreferencesPayload,
  CloudTrashItem,
  CloudUsageSummary,
  MatchSnapshotSummary,
  SnapshotReason,
  SyncBootstrapResponse,
  SyncTrashKind,
} from '@/lib/syncContent'

export interface SyncBootstrapWithUser extends SyncBootstrapResponse {
  user?: AuthUser | null
}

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

type RawCloudMatchEnvelope = Omit<SyncBootstrapResponse['matches'][number], 'match'> & {
  scriptHash?: string | null
  match: (Omit<Match, 'script'> & { script?: Match['script']; scriptHash?: string }) | null
}

type RawCloudScriptEnvelope = Omit<SyncBootstrapResponse['scripts'][number], 'script'> & {
  snapshotHash?: string | null
  scriptHash?: string | null
  script:
    | (Omit<SavedCustomScript, 'snapshot'> & {
        snapshot?: SavedCustomScript['snapshot']
        snapshotHash?: string
      })
    | null
}

type RawSyncBootstrapResponse = Omit<SyncBootstrapWithUser, 'matches' | 'scripts'> & {
  scriptSnapshots?: Record<string, Match['script']>
  matches: RawCloudMatchEnvelope[]
  scripts: RawCloudScriptEnvelope[]
}

/**
 * Reconstructs inline `match.script` (and `script.snapshot` if deduplicated)
 * from the optional `scriptSnapshots` map returned when `?dedupeScripts=1` is active.
 * Legacy responses without `scriptSnapshots` pass through untouched.
 */
function hydrateDedupedBootstrap(
  raw: RawSyncBootstrapResponse,
): SyncBootstrapWithUser {
  const snapshots =
    raw.scriptSnapshots && typeof raw.scriptSnapshots === 'object'
      ? raw.scriptSnapshots
      : null

  const matches = raw.matches.map((env) => {
    const rawMatch = env.match
    if (!rawMatch) {
      return {
        clientId: env.clientId,
        version: env.version,
        serverUpdatedAt: env.serverUpdatedAt,
        deletedAt: env.deletedAt,
        match: null,
      }
    }
    let resolvedScript = rawMatch.script
    if (!resolvedScript && snapshots) {
      const hash = env.scriptHash ?? rawMatch.scriptHash
      if (hash && Object.prototype.hasOwnProperty.call(snapshots, hash)) {
        resolvedScript = snapshots[hash]
      }
    }
    if (!resolvedScript) {
      return {
        clientId: env.clientId,
        version: env.version,
        serverUpdatedAt: env.serverUpdatedAt,
        deletedAt: env.deletedAt,
        match: null,
      }
    }
    let hydratedMatch: Match
    if ('scriptHash' in rawMatch) {
      const rest = { ...rawMatch }
      delete rest.scriptHash
      hydratedMatch = { ...rest, script: resolvedScript } as Match
    } else if (rawMatch.script === resolvedScript) {
      hydratedMatch = rawMatch as Match
    } else {
      hydratedMatch = { ...rawMatch, script: resolvedScript } as Match
    }
    return {
      clientId: env.clientId,
      version: env.version,
      serverUpdatedAt: env.serverUpdatedAt,
      deletedAt: env.deletedAt,
      match: hydratedMatch,
    }
  })

  const scripts = raw.scripts.map((env) => {
    const rawScript = env.script
    if (!rawScript) {
      return {
        clientId: env.clientId,
        version: env.version,
        serverUpdatedAt: env.serverUpdatedAt,
        deletedAt: env.deletedAt,
        script: null,
      }
    }
    let resolvedSnapshot = rawScript.snapshot
    if (!resolvedSnapshot && snapshots) {
      const hash = env.snapshotHash ?? env.scriptHash ?? rawScript.snapshotHash
      if (hash && Object.prototype.hasOwnProperty.call(snapshots, hash)) {
        resolvedSnapshot = snapshots[hash]
      }
    }
    if (!resolvedSnapshot) {
      return {
        clientId: env.clientId,
        version: env.version,
        serverUpdatedAt: env.serverUpdatedAt,
        deletedAt: env.deletedAt,
        script: null,
      }
    }
    let hydratedScript: SavedCustomScript
    if ('snapshotHash' in rawScript) {
      const rest = { ...rawScript }
      delete rest.snapshotHash
      hydratedScript = { ...rest, snapshot: resolvedSnapshot } as SavedCustomScript
    } else if (rawScript.snapshot === resolvedSnapshot) {
      hydratedScript = rawScript as SavedCustomScript
    } else {
      hydratedScript = { ...rawScript, snapshot: resolvedSnapshot } as SavedCustomScript
    }
    return {
      clientId: env.clientId,
      version: env.version,
      serverUpdatedAt: env.serverUpdatedAt,
      deletedAt: env.deletedAt,
      script: hydratedScript,
    }
  })

  return {
    incremental: raw.incremental,
    hasCloudData: raw.hasCloudData,
    cursor: raw.cursor,
    serverTime: raw.serverTime,
    trashCount: raw.trashCount,
    usage: raw.usage,
    matches,
    scripts,
    preferences: raw.preferences,
    ...(raw.user !== undefined ? { user: raw.user } : {}),
  }
}

export async function fetchSyncBootstrap(
  since?: string | null,
  signal?: AbortSignal,
): Promise<SyncBootstrapWithUser> {
  const params = new URLSearchParams()
  if (since) params.set('since', since)
  params.set('dedupeScripts', '1')
  const raw = await syncRequest<RawSyncBootstrapResponse>(
    `/api/sync/bootstrap?${params.toString()}`,
    { signal },
  )
  return hydrateDedupedBootstrap(raw)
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
