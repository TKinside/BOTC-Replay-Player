export type RegistrationMode = 'invite_only' | 'open' | 'closed'
export type MaintenanceMode = 'off' | 'cloud' | 'full'
export type ProfileVisibility = 'private' | 'logged_in' | 'public'
export type UserAccountStatus = 'active' | 'suspended'
export type GroupBadgeTone = 'neutral' | 'crystal' | 'brass' | 'crimson' | 'sage'
export type ExperimentalFeatureKey = 'grimoire_live_bridge' | 'script_maker'

export interface ExperimentalFeatureMeta {
  key: ExperimentalFeatureKey
  desktopOnly?: boolean
}

export const EXPERIMENTAL_FEATURES_CATALOG: readonly ExperimentalFeatureMeta[] = [
  {
    key: 'grimoire_live_bridge',
    desktopOnly: true,
  },
  {
    key: 'script_maker',
    desktopOnly: false,
  },
]

export const EXPERIMENTAL_FEATURE_KEYS: readonly ExperimentalFeatureKey[] =
  EXPERIMENTAL_FEATURES_CATALOG.map((item) => item.key)

export function normalizeExperimentalFeatures(
  raw: unknown,
): ExperimentalFeatureKey[] {
  if (!Array.isArray(raw)) return []
  const allowed = new Set<string>(EXPERIMENTAL_FEATURE_KEYS)
  const present = new Set<ExperimentalFeatureKey>()
  for (const item of raw) {
    if (typeof item === 'string' && allowed.has(item)) {
      present.add(item as ExperimentalFeatureKey)
    }
  }
  return EXPERIMENTAL_FEATURE_KEYS.filter((k) => present.has(k))
}

export const GROUP_BADGE_TONES: readonly GroupBadgeTone[] = [
  'neutral',
  'crystal',
  'brass',
  'crimson',
  'sage',
]

export interface UserGroupBadge {
  label: string
  tone: GroupBadgeTone
}

export interface UserGroupSummary {
  id: string
  name: string
  description: string
  isDefault: boolean
  quotaMatches: number
  quotaScripts: number
  quotaMediaBytes: number
  quotaShares: number
  allowPublicProfile: boolean
  allowLiveBridge: boolean
  experimentalFeatures: ExperimentalFeatureKey[]
  showBadge: boolean
  badgeTone: GroupBadgeTone
  sortOrder: number
  memberCount: number
  createdAt: string
  updatedAt: string
}

export interface CreateUserGroupPayload {
  name: string
  description?: string
  quotaMatches: number
  quotaScripts: number
  quotaMediaMb: number
  quotaShares: number
  allowPublicProfile: boolean
  allowLiveBridge?: boolean
  experimentalFeatures?: ExperimentalFeatureKey[]
  showBadge: boolean
  badgeTone: GroupBadgeTone
  isDefault?: boolean
  sortOrder?: number
}

export interface UpdateUserGroupPayload {
  name?: string
  description?: string
  quotaMatches?: number
  quotaScripts?: number
  quotaMediaMb?: number
  quotaShares?: number
  allowPublicProfile?: boolean
  allowLiveBridge?: boolean
  experimentalFeatures?: ExperimentalFeatureKey[]
  showBadge?: boolean
  badgeTone?: GroupBadgeTone
  isDefault?: boolean
  sortOrder?: number
}

export const REGISTRATION_MODES: readonly RegistrationMode[] = [
  'invite_only',
  'open',
  'closed',
]

export const PROFILE_VISIBILITIES: readonly ProfileVisibility[] = [
  'private',
  'logged_in',
  'public',
]

export const USER_ACCOUNT_STATUSES: readonly UserAccountStatus[] = [
  'active',
  'suspended',
]

export const HANDLE_RE = /^[a-z0-9][a-z0-9_-]{2,23}$/
export const SIMPLE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
export const MIN_PASSWORD_LEN = 8
export const MAX_PASSWORD_LEN = 128
export const MAX_DISPLAY_NAME_LEN = 32
export const MAX_FOLIO_TITLE_LEN = 24
export const MAX_BIO_LEN = 200
export const MAX_EMAIL_LEN = 120

export const DEFAULT_USER_QUOTAS = {
  matches: 500,
  scripts: 200,
  mediaBytes: 50 * 1024 * 1024,
} as const

export const RESERVED_HANDLES: ReadonlySet<string> = new Set([
  'admin',
  'api',
  'auth',
  'login',
  'register',
  'settings',
  'stats',
  'matches',
  'import',
  'uploads',
  'share',
  'shares',
  'u',
  's',
  'system',
  'root',
  'support',
  'botc',
])

export interface SiteMaintenanceState {
  mode: 'cloud' | 'full'
  message: string
  expectedEndAt: string | null
  startedAt: string
  bypass: boolean
}

export interface SiteCapabilities {
  available: boolean
  auth: boolean
  sync: boolean
  social: boolean
  media: boolean
  liveBridge: boolean
  scriptMaker: boolean
  registrationMode: RegistrationMode
  cosBackupConfigured: boolean
  cosMediaConfigured: boolean
  maintenance: SiteMaintenanceState | null
}

export interface AuthUser {
  id: string
  handle: string
  displayName: string
  folioTitle?: string
  bio: string
  avatarKey: string | null
  avatarUrl?: string | null
  email: string | null
  emailVerified: boolean
  profileVisibility: ProfileVisibility
  showStatsOnProfile: boolean
  statsOptIn?: boolean
  status: UserAccountStatus
  groupId: string
  groupName: string
  groupBadge: UserGroupBadge | null
  quotaMatches: number
  quotaScripts: number
  quotaMediaBytes: number
  quotaShares: number
  allowPublicProfile: boolean
  allowLiveBridge: boolean
  experimentalFeatures: ExperimentalFeatureKey[]
  usedMediaBytes: number
  recoveryCodesRemaining: number
  createdAt: string
  updatedAt: string
}

export interface AdminInviteCodeItem {
  id: string
  codePrefix: string
  note: string | null
  groupId: string | null
  groupName: string | null
  maxUses: number
  usedCount: number
  expiresAt: string | null
  revokedAt: string | null
  createdAt: string
}

export interface CreatedInviteCode {
  item: AdminInviteCodeItem
  code: string
}

export interface AdminUserSummary {
  id: string
  handle: string
  displayName: string
  email: string | null
  profileVisibility: ProfileVisibility
  statsOptIn?: boolean
  statsExcluded?: boolean
  status: UserAccountStatus
  groupId: string
  groupName: string
  groupBadge: UserGroupBadge | null
  quotaMatches: number
  quotaScripts: number
  quotaMediaBytes: number
  quotaShares: number
  allowPublicProfile: boolean
  allowLiveBridge?: boolean
  experimentalFeatures?: ExperimentalFeatureKey[]
  usedMediaBytes: number
  recoveryCodesRemaining: number
  createdAt: string
  updatedAt: string
}

export interface BackupRunSummary {
  id: string
  trigger: 'auto' | 'manual'
  status: 'success' | 'failed' | 'skipped'
  cosKey: string | null
  byteSize: number | null
  durationMs: number
  errorMessage: string | null
  createdAt: string
}

export interface BackupStatusSummary {
  configured: boolean
  region: string
  bucket: string | null
  enabled: boolean
  targetHourUtc8: number
  running: boolean
  lastSuccessAt: string | null
  lastRun: BackupRunSummary | null
}

export interface AdminOverviewAlert {
  id: string
  level: 'warn' | 'danger'
  code:
    | 'DISK_HIGH'
    | 'DISK_CRITICAL'
    | 'COS_HIGH'
    | 'COS_CRITICAL'
    | 'BACKUP_FAILED'
    | 'BACKUP_STALE'
  message: string
}

export interface AdminOverviewStats {
  generatedAt: string
  users: {
    total: number
    active: number
    suspended: number
    groups: Array<{
      id: string
      name: string
      badgeTone: GroupBadgeTone
      count: number
    }>
  }
  content: {
    matches: number
    trashMatches: number
    scripts: number
    trashScripts: number
    snapshots: number
    scriptSnapshots: number
    totalShares: number
    activeShares: number
    totalShareViews: number
  }
  storage: {
    sqliteBytes: number
    announcementUploadsBytes?: number
    feedbackUploadsBytes?: number
    dataDirOtherBytes?: number
    hostNonAppBytes?: number | null
    diskTotalBytes: number | null
    diskFreeBytes: number | null
    diskUsedBytes: number | null
    diskUsedRatio: number | null
    cosMediaUsedBytes: number
    cosMediaSoftCapBytes: number
    cosMediaRatio: number
  }
  runtime?: {
    uptimeSec: number
    nodeVersion: string
    nodeEnv: string
    maintenanceEnabled: boolean
    maintenanceMode?: MaintenanceMode
  }
  backup: BackupStatusSummary
  alerts: AdminOverviewAlert[]
}

export interface AdminShareItem {
  id: string
  slug: string
  kind: 'match' | 'script'
  clientId: string
  title: string | null
  scriptName: string
  scriptVersion: string | null
  hasPasscode: boolean
  defaultBlind: boolean
  allowImport: boolean
  viewCount: number
  expiresAt: string | null
  revokedAt: string | null
  createdAt: string
  authorHandle: string
  authorDisplayName: string
}

/** Normalize user handle to trimmed lowercase. */
export function normalizeHandleInput(raw: string): string {
  return raw.trim().toLowerCase()
}

/** Format byte size into human-readable B / KB / MB / GB label. */
export function formatByteSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes) || bytes < 0) {
    return '—'
  }
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`
}

/** Build downloadable plain-text recovery sheet for user offline safekeeping. */
export function formatRecoveryCodesDocument(
  handle: string,
  codes: readonly string[],
): string {
  const lines = [
    "Storyteller's Folio (说书人手札) — 账号恢复码",
    `账号 / Handle: @${handle}`,
    `生成时间 / Generated: ${new Date().toISOString()}`,
    '',
    '每组恢复码仅可使用一次，请妥善保存在本地安全位置，切勿泄露给他人：',
    '',
    ...codes.map((code, idx) => `${String(idx + 1).padStart(2, ' ')}. ${code}`),
    '',
  ]
  return lines.join('\n')
}
