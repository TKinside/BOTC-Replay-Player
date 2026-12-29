import {
  normalizeExperimentalFeatures,
  type AdminInviteCodeItem,
  type AdminOverviewStats,
  type AdminShareItem,
  type AdminUserSummary,
  type AuthUser,
  type BackupRunSummary,
  type BackupStatusSummary,
  type CreatedInviteCode,
  type CreateUserGroupPayload,
  type ExperimentalFeatureKey,
  type MaintenanceMode,
  type ProfileVisibility,
  type RegistrationMode,
  type SiteCapabilities,
  type UpdateUserGroupPayload,
  type UserAccountStatus,
  type UserGroupSummary,
} from '@/lib/accountContent'
import { parseSiteMaintenance } from '@/lib/siteMaintenance'

export const AUTH_CHANGED_EVENT = 'botc:auth-changed'
export const AUTH_OPEN_EVENT = 'botc:open-auth-modal'

export type AuthModalInitialTab = 'login' | 'register' | 'recover'

export interface RequestAuthModalOptions {
  tab?: AuthModalInitialTab
  target?: EventTarget
}

/** Dispatches a global event asking AppShell to open the Account modal on the requested tab. */
export function requestAuthModal(optionsOrTarget?: RequestAuthModalOptions | EventTarget): void {
  let tab: AuthModalInitialTab = 'login'
  let target: EventTarget | undefined
  if (optionsOrTarget && typeof (optionsOrTarget as EventTarget).dispatchEvent === 'function') {
    target = optionsOrTarget as EventTarget
  } else if (optionsOrTarget) {
    const opts = optionsOrTarget as RequestAuthModalOptions
    if (opts.tab) tab = opts.tab
    target = opts.target
  }
  const dispatcher = target ?? (typeof window !== 'undefined' ? window : undefined)
  dispatcher?.dispatchEvent(new CustomEvent<{ tab: AuthModalInitialTab }>(AUTH_OPEN_EVENT, { detail: { tab } }))
}

export const EMPTY_CAPABILITIES: SiteCapabilities = {
  available: false,
  auth: false,
  sync: false,
  social: false,
  media: false,
  liveBridge: false,
  scriptMaker: false,
  registrationMode: 'closed',
  cosBackupConfigured: false,
  cosMediaConfigured: false,
  maintenance: null,
}

export interface SiteCapabilitiesResponse extends SiteCapabilities {
  /** Embedded by server when maintenance is not blocking, eliminating a serial `/api/auth/me` RTT. */
  authenticated?: boolean
  /** Embedded alongside `authenticated` when maintenance is not blocking. */
  user?: AuthUser | null
}

/** Strips optional embedded session fields to yield pure `SiteCapabilities`. */
export function toSiteCapabilities(res: SiteCapabilitiesResponse): SiteCapabilities {
  return {
    available: res.available,
    auth: res.auth,
    sync: res.sync,
    social: res.social,
    media: res.media,
    liveBridge: res.liveBridge === true,
    scriptMaker: res.scriptMaker === true,
    registrationMode: res.registrationMode,
    cosBackupConfigured: res.cosBackupConfigured,
    cosMediaConfigured: res.cosMediaConfigured,
    maintenance: res.maintenance,
  }
}

/** Deep-compares two `SiteCapabilities` objects to avoid redundant context re-renders. */
export function areSiteCapabilitiesEqual(
  a: SiteCapabilities,
  b: SiteCapabilities,
): boolean {
  if (
    a.available !== b.available ||
    a.auth !== b.auth ||
    a.sync !== b.sync ||
    a.social !== b.social ||
    a.media !== b.media ||
    a.liveBridge !== b.liveBridge ||
    a.scriptMaker !== b.scriptMaker ||
    a.registrationMode !== b.registrationMode ||
    a.cosBackupConfigured !== b.cosBackupConfigured ||
    a.cosMediaConfigured !== b.cosMediaConfigured
  ) {
    return false
  }
  const ma = a.maintenance
  const mb = b.maintenance
  if (ma === mb) return true
  if (!ma || !mb) return false
  return (
    ma.mode === mb.mode &&
    ma.message === mb.message &&
    ma.expectedEndAt === mb.expectedEndAt &&
    ma.startedAt === mb.startedAt &&
    ma.bypass === mb.bypass
  )
}

function normalizeAuthUser(raw: AuthUser): AuthUser {
  const experimentalFeatures: ExperimentalFeatureKey[] = Array.isArray(
    raw?.experimentalFeatures,
  )
    ? normalizeExperimentalFeatures(raw.experimentalFeatures)
    : raw?.allowLiveBridge === true
      ? ['grimoire_live_bridge']
      : []
  return {
    ...raw,
    experimentalFeatures,
    allowLiveBridge: experimentalFeatures.includes('grimoire_live_bridge'),
  }
}

function normalizeUserGroup(raw: UserGroupSummary): UserGroupSummary {
  const experimentalFeatures: ExperimentalFeatureKey[] = Array.isArray(
    raw?.experimentalFeatures,
  )
    ? normalizeExperimentalFeatures(raw.experimentalFeatures)
    : raw?.allowLiveBridge === true
      ? ['grimoire_live_bridge']
      : []
  return {
    ...raw,
    experimentalFeatures,
    allowLiveBridge: experimentalFeatures.includes('grimoire_live_bridge'),
  }
}

export class AuthApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'AuthApiError'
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

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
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
    throw new AuthApiError(res.status, extractError(data, `HTTP ${res.status}`))
  }
  return data as T
}

/** Probe server capabilities (and optional embedded session); safely degrades on static hosts. */
export async function fetchSiteCapabilities(
  signal?: AbortSignal,
): Promise<SiteCapabilitiesResponse> {
  try {
    const res = await fetch('/api/capabilities', {
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
    })
    if (!res.ok) return EMPTY_CAPABILITIES
    const data = await readJsonSafe(res)
    if (typeof data !== 'object' || data === null) return EMPTY_CAPABILITIES
    const obj = data as Partial<SiteCapabilitiesResponse>
    if (obj.available !== true) return EMPTY_CAPABILITIES
    const base: SiteCapabilitiesResponse = {
      available: true,
      auth: Boolean(obj.auth),
      sync: Boolean(obj.sync),
      social: Boolean(obj.social),
      media: Boolean(obj.media),
      liveBridge: obj.liveBridge === true,
      scriptMaker: obj.scriptMaker === true,
      registrationMode: obj.registrationMode ?? 'invite_only',
      cosBackupConfigured: Boolean(obj.cosBackupConfigured),
      cosMediaConfigured: Boolean(obj.cosMediaConfigured),
      maintenance: parseSiteMaintenance(obj.maintenance),
    }
    if (typeof obj.authenticated === 'boolean') {
      base.authenticated = obj.authenticated
      base.user =
        obj.authenticated && obj.user ? normalizeAuthUser(obj.user) : null
    }
    return base
  } catch {
    return EMPTY_CAPABILITIES
  }
}

export async function fetchCurrentUser(signal?: AbortSignal): Promise<AuthUser | null> {
  try {
    const res = await fetch('/api/auth/me', {
      credentials: 'same-origin',
      cache: 'no-store',
      signal,
    })
    if (!res.ok) return null
    const data = await readJsonSafe(res)
    if (typeof data !== 'object' || data === null) return null
    const obj = data as { authenticated?: boolean; user?: AuthUser | null }
    return obj.authenticated && obj.user ? normalizeAuthUser(obj.user) : null
  } catch {
    return null
  }
}

export async function registerAccount(payload: {
  handle: string
  displayName: string
  password: string
  email?: string
  inviteCode?: string
  website?: string
}): Promise<{ user: AuthUser; recoveryCodes: string[] }> {
  const data = await requestJson<{ user: AuthUser; recoveryCodes: string[] }>(
    '/api/auth/register',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
  return { ...data, user: normalizeAuthUser(data.user) }
}

export async function loginAccount(payload: {
  identifier: string
  password: string
}): Promise<{ user: AuthUser }> {
  const data = await requestJson<{ user: AuthUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return { ...data, user: normalizeAuthUser(data.user) }
}

export async function logoutAccount(): Promise<void> {
  await requestJson('/api/auth/logout', { method: 'POST' })
}

export async function recoverAccountPassword(payload: {
  handle: string
  recoveryCode: string
  newPassword: string
}): Promise<{ user: AuthUser; recoveryCodesRemaining: number }> {
  const data = await requestJson<{ user: AuthUser; recoveryCodesRemaining: number }>(
    '/api/auth/recover',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
  return { ...data, user: normalizeAuthUser(data.user) }
}

export async function updateSelfProfile(patch: {
  displayName?: string
  folioTitle?: string
  bio?: string
  email?: string | null
  profileVisibility?: ProfileVisibility
  showStatsOnProfile?: boolean
}): Promise<{ user: AuthUser }> {
  const data = await requestJson<{ user: AuthUser }>('/api/auth/me', {
    method: 'PATCH',
    body: JSON.stringify(patch),
  })
  return { ...data, user: normalizeAuthUser(data.user) }
}

export const updateMyProfile = updateSelfProfile

export async function changeAccountPassword(payload: {
  currentPassword: string
  newPassword: string
}): Promise<void> {
  await requestJson('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export async function regenerateRecoveryCodes(
  currentPassword: string,
): Promise<{ recoveryCodes: string[] }> {
  return requestJson('/api/auth/regenerate-recovery-codes', {
    method: 'POST',
    body: JSON.stringify({ currentPassword }),
  })
}

// --- Admin APIs ---

export async function fetchAdminRegistrationMode(): Promise<RegistrationMode> {
  const data = await requestJson<{ registrationMode: RegistrationMode }>(
    '/api/admin/settings/registration',
  )
  return data.registrationMode
}

export async function updateAdminRegistrationMode(
  registrationMode: RegistrationMode,
): Promise<RegistrationMode> {
  const data = await requestJson<{ registrationMode: RegistrationMode }>(
    '/api/admin/settings/registration',
    { method: 'PATCH', body: JSON.stringify({ registrationMode }) },
  )
  return data.registrationMode
}

export async function fetchAdminGroups(): Promise<UserGroupSummary[]> {
  const data = await requestJson<{ items: UserGroupSummary[] }>('/api/admin/groups')
  return (data.items ?? []).map(normalizeUserGroup)
}

export async function createAdminGroup(
  payload: CreateUserGroupPayload,
): Promise<UserGroupSummary> {
  const data = await requestJson<{ group: UserGroupSummary }>('/api/admin/groups', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return normalizeUserGroup(data.group)
}

export async function updateAdminGroup(
  id: string,
  patch: UpdateUserGroupPayload,
): Promise<UserGroupSummary> {
  const data = await requestJson<{ group: UserGroupSummary }>(
    `/api/admin/groups/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify(patch) },
  )
  return normalizeUserGroup(data.group)
}

export async function deleteAdminGroup(
  id: string,
): Promise<{ ok: true; migratedUsers: number }> {
  return requestJson(`/api/admin/groups/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
}

export async function fetchAdminInvites(): Promise<AdminInviteCodeItem[]> {
  const data = await requestJson<{ items: AdminInviteCodeItem[] }>('/api/admin/invites')
  return data.items ?? []
}

export async function createAdminInvites(payload: {
  count: number
  maxUses: number
  expiresInDays: number | null
  note?: string
  groupId?: string | null
}): Promise<CreatedInviteCode[]> {
  const data = await requestJson<{ created: CreatedInviteCode[] }>('/api/admin/invites', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  return data.created ?? []
}

export async function revokeAdminInvite(id: string): Promise<void> {
  await requestJson(`/api/admin/invites/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

export async function fetchAdminUsers(params?: {
  q?: string
  status?: UserAccountStatus
  groupId?: string
  page?: number
}): Promise<{ items: AdminUserSummary[]; total: number; page: number; pageSize: number }> {
  const qs = new URLSearchParams()
  if (params?.q?.trim()) qs.set('q', params.q.trim())
  if (params?.status) qs.set('status', params.status)
  if (params?.groupId) qs.set('groupId', params.groupId)
  if (params?.page) qs.set('page', String(params.page))
  const query = qs.toString()
  return requestJson(`/api/admin/users${query ? `?${query}` : ''}`)
}

export async function updateAdminUser(
  id: string,
  patch: {
    status?: UserAccountStatus
    groupId?: string
    statsExcluded?: boolean
  },
): Promise<AdminUserSummary> {
  const data = await requestJson<{ user: AdminUserSummary }>(
    `/api/admin/users/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: JSON.stringify(patch) },
  )
  return data.user
}

export async function resetAdminUserPassword(
  id: string,
): Promise<{ user: AdminUserSummary; tempPassword: string }> {
  return requestJson(`/api/admin/users/${encodeURIComponent(id)}/reset-password`, {
    method: 'POST',
  })
}

export async function fetchAdminBackups(): Promise<{
  status: BackupStatusSummary
  runs: BackupRunSummary[]
}> {
  return requestJson('/api/admin/backups')
}

export async function runAdminBackupNow(): Promise<{
  ok: boolean
  run: BackupRunSummary
  error?: string
  status: BackupStatusSummary
  runs: BackupRunSummary[]
}> {
  const res = await fetch('/api/admin/backups/run', {
    method: 'POST',
    credentials: 'same-origin',
    cache: 'no-store',
  })
  const data = await readJsonSafe(res)
  if (res.status === 401) {
    throw new AuthApiError(401, extractError(data, '未登录或管理员会话已过期'))
  }
  if (typeof data !== 'object' || data === null) {
    throw new AuthApiError(res.status, `HTTP ${res.status}`)
  }
  return data as {
    ok: boolean
    run: BackupRunSummary
    error?: string
    status: BackupStatusSummary
    runs: BackupRunSummary[]
  }
}

export async function deleteSelfAccount(payload: {
  currentPassword: string
  confirmHandle: string
}): Promise<{ ok: true }> {
  const data = await requestJson<{ ok: true }>('/api/auth/me', {
    method: 'DELETE',
    body: JSON.stringify(payload),
  })
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(AUTH_CHANGED_EVENT))
  }
  return data
}

export async function fetchAdminOverview(): Promise<AdminOverviewStats> {
  return requestJson<AdminOverviewStats>('/api/admin/overview')
}

export async function fetchAdminShares(params?: {
  q?: string
  status?: 'active' | 'all'
  page?: number
}): Promise<{ items: AdminShareItem[]; total: number; page: number; pageSize: number }> {
  const qs = new URLSearchParams()
  if (params?.q?.trim()) qs.set('q', params.q.trim())
  if (params?.status) qs.set('status', params.status)
  if (params?.page) qs.set('page', String(params.page))
  const query = qs.toString()
  return requestJson(`/api/admin/shares${query ? `?${query}` : ''}`)
}

export async function revokeAdminShare(
  slug: string,
): Promise<{ ok: true; slug: string; revokedAt: string }> {
  return requestJson(`/api/admin/shares/${encodeURIComponent(slug)}/revoke`, {
    method: 'POST',
  })
}

export interface AdminMaintenanceState {
  mode: MaintenanceMode
  enabled: boolean
  message: string
  expectedEndAt: string | null
  startedAt: string | null
  updatedAt: string | null
}

export async function fetchAdminMaintenance(): Promise<{
  maintenance: AdminMaintenanceState
}> {
  return requestJson('/api/admin/settings/maintenance')
}

export async function updateAdminMaintenance(payload: {
  mode: MaintenanceMode
  enabled?: boolean
  message: string
  expectedEndAt: string | null
}): Promise<{ maintenance: AdminMaintenanceState }> {
  return requestJson('/api/admin/settings/maintenance', {
    method: 'PUT',
    body: JSON.stringify({
      ...payload,
      enabled: payload.mode !== 'off',
    }),
  })
}

export function buildMaintenancePreviewUrl(params?: {
  message?: string
  expectedEndAt?: string | null
}): string {
  const qs = new URLSearchParams()
  if (params?.message !== undefined) {
    qs.set('message', params.message.trim())
  }
  if (params?.expectedEndAt !== undefined) {
    qs.set('expectedEndAt', params.expectedEndAt ?? '')
  }
  const query = qs.toString()
  return `/api/admin/settings/maintenance/preview${query ? `?${query}` : ''}`
}
