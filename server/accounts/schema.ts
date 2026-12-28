import crypto from 'node:crypto'

export type RegistrationMode = 'invite_only' | 'open' | 'closed'
export type ProfileVisibility = 'private' | 'logged_in' | 'public'
export type UserAccountStatus = 'active' | 'suspended'
export type GroupBadgeTone = 'neutral' | 'crystal' | 'brass' | 'crimson' | 'sage'
export type ExperimentalFeatureKey = 'grimoire_live_bridge'

export const EXPERIMENTAL_FEATURE_KEYS: readonly ExperimentalFeatureKey[] = [
  'grimoire_live_bridge',
]

export function parseExperimentalFeaturesJson(raw: unknown): ExperimentalFeatureKey[] {
  let list: unknown = raw
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    if (!trimmed) return []
    try {
      list = JSON.parse(trimmed)
    } catch {
      return []
    }
  }
  if (!Array.isArray(list)) return []
  const allowed = new Set<string>(EXPERIMENTAL_FEATURE_KEYS)
  const present = new Set<ExperimentalFeatureKey>()
  for (const item of list) {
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

export const MAX_GROUP_NAME_LEN = 24
export const MAX_GROUP_DESC_LEN = 120
export const MAX_GROUP_ID_LEN = 48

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
export const RECOVERY_CODE_COUNT = 8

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

export interface AuthUser {
  id: string
  handle: string
  displayName: string
  folioTitle: string
  bio: string
  avatarKey: string | null
  avatarUrl: string | null
  email: string | null
  emailVerified: boolean
  profileVisibility: ProfileVisibility
  showStatsOnProfile: boolean
  statsOptIn: boolean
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

export interface AdminUserSummary {
  id: string
  handle: string
  displayName: string
  email: string | null
  profileVisibility: ProfileVisibility
  statsOptIn: boolean
  statsExcluded: boolean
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

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; status: number; error: string }

const UNAMBIGUOUS_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function randomChars(length: number): string {
  const bytes = crypto.randomBytes(length)
  let out = ''
  for (let i = 0; i < length; i++) {
    out += UNAMBIGUOUS_ALPHABET[bytes[i]! % UNAMBIGUOUS_ALPHABET.length]!
  }
  return out
}

/** Generate human-friendly invite code formatted like `BOTC-XXXX-XXXX`. */
export function generateInviteCodePlaintext(): string {
  return `BOTC-${randomChars(4)}-${randomChars(4)}`
}

/** Normalize an invite code for constant hashing. */
export function normalizeCodeToken(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
}

/** Hash an invite code with SHA-256 (stored in DB instead of plaintext). */
export function hashInviteCode(raw: string): string {
  const normalized = normalizeCodeToken(raw)
  return crypto.createHash('sha256').update(`invite:${normalized}`, 'utf8').digest('hex')
}

/** Generate 8 single-use recovery codes formatted `XXXX-XXXX`. */
export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  const codes: string[] = []
  const seen = new Set<string>()
  while (codes.length < count) {
    const code = `${randomChars(4)}-${randomChars(4)}`
    if (seen.has(code)) continue
    seen.add(code)
    codes.push(code)
  }
  return codes
}

/** Hash a user recovery code scoped to `userId`. */
export function hashRecoveryCode(userId: string, rawCode: string): string {
  const normalized = normalizeCodeToken(rawCode)
  return crypto
    .createHash('sha256')
    .update(`recovery:${userId}:${normalized}`, 'utf8')
    .digest('hex')
}

/** Generate a 12-char temporary password for admin resets. */
export function generateTempPassword(): string {
  return `${randomChars(4)}-${randomChars(4)}-${randomChars(4)}`
}

function asObject(body: unknown): Record<string, unknown> | null {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return null
  }
  return body as Record<string, unknown>
}

export interface ValidRegisterInput {
  handle: string
  displayName: string
  password: string
  email: string | null
  inviteCode: string | null
}

export function validateRegisterInput(
  body: unknown,
): ValidationResult<ValidRegisterInput> | { ok: true; honeypot: true } {
  const obj = asObject(body)
  if (!obj) {
    return { ok: false, status: 400, error: '请求体格式无效' }
  }
  if (typeof obj.website === 'string' && obj.website.trim().length > 0) {
    return { ok: true, honeypot: true }
  }

  const handle = typeof obj.handle === 'string' ? obj.handle.trim().toLowerCase() : ''
  if (!HANDLE_RE.test(handle)) {
    return {
      ok: false,
      status: 400,
      error: '用户名须为 3–24 位小写字母、数字、下划线或连字符，且以字母或数字开头',
    }
  }
  if (RESERVED_HANDLES.has(handle)) {
    return { ok: false, status: 400, error: '该用户名为系统保留词，请更换' }
  }

  const rawDisplay = typeof obj.displayName === 'string' ? obj.displayName.trim() : ''
  const displayName = rawDisplay || handle
  if (displayName.length > MAX_DISPLAY_NAME_LEN) {
    return { ok: false, status: 400, error: `昵称长度不能超过 ${MAX_DISPLAY_NAME_LEN} 个字符` }
  }

  const password = typeof obj.password === 'string' ? obj.password : ''
  if (password.length < MIN_PASSWORD_LEN || password.length > MAX_PASSWORD_LEN) {
    return {
      ok: false,
      status: 400,
      error: `密码长度须在 ${MIN_PASSWORD_LEN}–${MAX_PASSWORD_LEN} 位之间`,
    }
  }

  let email: string | null = null
  if (typeof obj.email === 'string' && obj.email.trim().length > 0) {
    const cleanEmail = obj.email.trim().toLowerCase()
    if (cleanEmail.length > MAX_EMAIL_LEN || !SIMPLE_EMAIL_RE.test(cleanEmail)) {
      return { ok: false, status: 400, error: '邮箱格式无效' }
    }
    email = cleanEmail
  }

  const inviteCode =
    typeof obj.inviteCode === 'string' && obj.inviteCode.trim().length > 0
      ? obj.inviteCode.trim()
      : null

  return { ok: true, value: { handle, displayName, password, email, inviteCode } }
}

export interface ValidLoginInput {
  identifier: string
  password: string
}

export function validateLoginInput(body: unknown): ValidationResult<ValidLoginInput> {
  const obj = asObject(body)
  if (!obj) return { ok: false, status: 400, error: '请求体格式无效' }
  const identifier =
    typeof obj.identifier === 'string' ? obj.identifier.trim().toLowerCase() : ''
  const password = typeof obj.password === 'string' ? obj.password : ''
  if (!identifier || !password) {
    return { ok: false, status: 400, error: '请输入用户名/邮箱和密码' }
  }
  if (password.length > MAX_PASSWORD_LEN) {
    return { ok: false, status: 400, error: '账号或密码错误' }
  }
  return { ok: true, value: { identifier, password } }
}

export interface ValidRecoverInput {
  handle: string
  recoveryCode: string
  newPassword: string
}

export function validateRecoverInput(body: unknown): ValidationResult<ValidRecoverInput> {
  const obj = asObject(body)
  if (!obj) return { ok: false, status: 400, error: '请求体格式无效' }
  const handle = typeof obj.handle === 'string' ? obj.handle.trim().toLowerCase() : ''
  const recoveryCode =
    typeof obj.recoveryCode === 'string' ? obj.recoveryCode.trim() : ''
  const newPassword = typeof obj.newPassword === 'string' ? obj.newPassword : ''
  if (!handle || !recoveryCode) {
    return { ok: false, status: 400, error: '请输入用户名与恢复码' }
  }
  if (newPassword.length < MIN_PASSWORD_LEN || newPassword.length > MAX_PASSWORD_LEN) {
    return {
      ok: false,
      status: 400,
      error: `新密码长度须在 ${MIN_PASSWORD_LEN}–${MAX_PASSWORD_LEN} 位之间`,
    }
  }
  return { ok: true, value: { handle, recoveryCode, newPassword } }
}

export interface SelfProfilePatch {
  displayName?: string
  folioTitle?: string
  bio?: string
  email?: string | null
  profileVisibility?: ProfileVisibility
  showStatsOnProfile?: boolean
}

export function validateSelfProfilePatch(
  body: unknown,
): ValidationResult<SelfProfilePatch> {
  const obj = asObject(body)
  if (!obj) return { ok: false, status: 400, error: '请求体格式无效' }
  const patch: SelfProfilePatch = {}

  if ('displayName' in obj) {
    const clean = typeof obj.displayName === 'string' ? obj.displayName.trim() : ''
    if (!clean || clean.length > MAX_DISPLAY_NAME_LEN) {
      return {
        ok: false,
        status: 400,
        error: `昵称长度须为 1–${MAX_DISPLAY_NAME_LEN} 个字符`,
      }
    }
    patch.displayName = clean
  }
  if ('folioTitle' in obj) {
    if (
      obj.folioTitle !== null &&
      obj.folioTitle !== undefined &&
      typeof obj.folioTitle !== 'string'
    ) {
      return { ok: false, status: 400, error: '公开复盘库名称格式无效' }
    }
    const clean = typeof obj.folioTitle === 'string' ? obj.folioTitle.trim() : ''
    if (clean.length > MAX_FOLIO_TITLE_LEN) {
      return {
        ok: false,
        status: 400,
        error: `公开复盘库名称不能超过 ${MAX_FOLIO_TITLE_LEN} 个字符`,
      }
    }
    patch.folioTitle = clean
  }
  if ('bio' in obj) {
    const clean = typeof obj.bio === 'string' ? obj.bio.trim() : ''
    if (clean.length > MAX_BIO_LEN) {
      return { ok: false, status: 400, error: `个人简介不能超过 ${MAX_BIO_LEN} 字` }
    }
    patch.bio = clean
  }
  if ('email' in obj) {
    if (obj.email === null || obj.email === '') {
      patch.email = null
    } else if (typeof obj.email === 'string') {
      const clean = obj.email.trim().toLowerCase()
      if (clean.length > MAX_EMAIL_LEN || !SIMPLE_EMAIL_RE.test(clean)) {
        return { ok: false, status: 400, error: '邮箱格式无效' }
      }
      patch.email = clean
    } else {
      return { ok: false, status: 400, error: '邮箱格式无效' }
    }
  }
  if ('profileVisibility' in obj) {
    if (
      typeof obj.profileVisibility !== 'string' ||
      !(PROFILE_VISIBILITIES as readonly string[]).includes(obj.profileVisibility)
    ) {
      return { ok: false, status: 400, error: '主页隐私设置无效' }
    }
    patch.profileVisibility = obj.profileVisibility as ProfileVisibility
  }
  if ('showStatsOnProfile' in obj) {
    if (typeof obj.showStatsOnProfile !== 'boolean') {
      return { ok: false, status: 400, error: '统计展示开关无效' }
    }
    patch.showStatsOnProfile = obj.showStatsOnProfile
  }
  if (Object.keys(patch).length === 0) {
    return { ok: false, status: 400, error: '没有需要更新的字段' }
  }
  return { ok: true, value: patch }
}

export function validateChangePasswordInput(
  body: unknown,
): ValidationResult<{ currentPassword: string; newPassword: string }> {
  const obj = asObject(body)
  if (!obj) return { ok: false, status: 400, error: '请求体格式无效' }
  const currentPassword =
    typeof obj.currentPassword === 'string' ? obj.currentPassword : ''
  const newPassword = typeof obj.newPassword === 'string' ? obj.newPassword : ''
  if (!currentPassword) {
    return { ok: false, status: 400, error: '请输入当前密码' }
  }
  if (newPassword.length < MIN_PASSWORD_LEN || newPassword.length > MAX_PASSWORD_LEN) {
    return {
      ok: false,
      status: 400,
      error: `新密码长度须在 ${MIN_PASSWORD_LEN}–${MAX_PASSWORD_LEN} 位之间`,
    }
  }
  return { ok: true, value: { currentPassword, newPassword } }
}

export interface ValidInviteCreateInput {
  count: number
  maxUses: number
  expiresInDays: number | null
  note: string | null
  groupId: string | null
}

export function validateInviteCreateInput(
  body: unknown,
): ValidationResult<ValidInviteCreateInput> {
  const obj = asObject(body) ?? {}
  const rawCount = typeof obj.count === 'number' ? Math.floor(obj.count) : 1
  const count = Math.max(1, Math.min(20, Number.isFinite(rawCount) ? rawCount : 1))

  const rawMaxUses = typeof obj.maxUses === 'number' ? Math.floor(obj.maxUses) : 1
  if (!Number.isFinite(rawMaxUses) || rawMaxUses < 1 || rawMaxUses > 500) {
    return { ok: false, status: 400, error: '可用次数须在 1–500 之间' }
  }

  let expiresInDays: number | null = null
  if (obj.expiresInDays !== null && obj.expiresInDays !== undefined && obj.expiresInDays !== '') {
    const days = typeof obj.expiresInDays === 'number' ? Math.floor(obj.expiresInDays) : NaN
    if (!Number.isFinite(days) || days < 1 || days > 365) {
      return { ok: false, status: 400, error: '有效天数须在 1–365 之间' }
    }
    expiresInDays = days
  }

  const note =
    typeof obj.note === 'string' && obj.note.trim().length > 0
      ? obj.note.trim().slice(0, 64)
      : null

  let groupId: string | null = null
  if (obj.groupId !== null && obj.groupId !== undefined && obj.groupId !== '') {
    if (typeof obj.groupId !== 'string') {
      return { ok: false, status: 400, error: '用户分组参数无效' }
    }
    const clean = obj.groupId.trim()
    if (clean.length > MAX_GROUP_ID_LEN) {
      return { ok: false, status: 400, error: '用户分组参数无效' }
    }
    groupId = clean || null
  }

  return { ok: true, value: { count, maxUses: rawMaxUses, expiresInDays, note, groupId } }
}

export interface AdminUserPatchInput {
  status?: UserAccountStatus
  groupId?: string
  statsExcluded?: boolean
}

export function validateAdminUserPatch(
  body: unknown,
): ValidationResult<AdminUserPatchInput> {
  const obj = asObject(body)
  if (!obj) return { ok: false, status: 400, error: '请求体格式无效' }
  const patch: AdminUserPatchInput = {}

  if ('status' in obj) {
    if (
      typeof obj.status !== 'string' ||
      !(USER_ACCOUNT_STATUSES as readonly string[]).includes(obj.status)
    ) {
      return { ok: false, status: 400, error: '账号状态无效' }
    }
    patch.status = obj.status as UserAccountStatus
  }
  if ('groupId' in obj) {
    const clean = typeof obj.groupId === 'string' ? obj.groupId.trim() : ''
    if (!clean || clean.length > MAX_GROUP_ID_LEN) {
      return { ok: false, status: 400, error: '目标用户分组无效' }
    }
    patch.groupId = clean
  }
  if ('statsExcluded' in obj) {
    if (typeof obj.statsExcluded !== 'boolean') {
      return { ok: false, status: 400, error: 'statsExcluded 须为布尔值' }
    }
    patch.statsExcluded = obj.statsExcluded
  }
  if (Object.keys(patch).length === 0) {
    return { ok: false, status: 400, error: '没有需要更新的字段' }
  }
  return { ok: true, value: patch }
}

export interface ValidCreateUserGroupInput {
  name: string
  description: string
  quotaMatches: number
  quotaScripts: number
  quotaMediaBytes: number
  quotaShares: number
  allowPublicProfile: boolean
  allowLiveBridge?: boolean
  experimentalFeatures?: ExperimentalFeatureKey[]
  showBadge: boolean
  badgeTone: GroupBadgeTone
  isDefault: boolean
  sortOrder: number
}

export interface ValidUpdateUserGroupInput {
  name?: string
  description?: string
  quotaMatches?: number
  quotaScripts?: number
  quotaMediaBytes?: number
  quotaShares?: number
  allowPublicProfile?: boolean
  allowLiveBridge?: boolean
  experimentalFeatures?: ExperimentalFeatureKey[]
  showBadge?: boolean
  badgeTone?: GroupBadgeTone
  isDefault?: boolean
  sortOrder?: number
}

export function validateCreateUserGroupInput(
  body: unknown,
): ValidationResult<ValidCreateUserGroupInput> {
  const obj = asObject(body)
  if (!obj) return { ok: false, status: 400, error: '请求体格式无效' }

  const name = typeof obj.name === 'string' ? obj.name.trim() : ''
  if (!name || name.length > MAX_GROUP_NAME_LEN) {
    return { ok: false, status: 400, error: `分组名称须为 1–${MAX_GROUP_NAME_LEN} 个字符` }
  }

  const description = typeof obj.description === 'string' ? obj.description.trim() : ''
  if (description.length > MAX_GROUP_DESC_LEN) {
    return { ok: false, status: 400, error: `分组说明不能超过 ${MAX_GROUP_DESC_LEN} 个字符` }
  }

  const quotaMatches = typeof obj.quotaMatches === 'number' ? Math.floor(obj.quotaMatches) : NaN
  if (!Number.isFinite(quotaMatches) || quotaMatches < 1 || quotaMatches > 50000) {
    return { ok: false, status: 400, error: '对局上限须在 1–50000 之间' }
  }

  const quotaScripts = typeof obj.quotaScripts === 'number' ? Math.floor(obj.quotaScripts) : NaN
  if (!Number.isFinite(quotaScripts) || quotaScripts < 1 || quotaScripts > 10000) {
    return { ok: false, status: 400, error: '剧本上限须在 1–10000 之间' }
  }

  const quotaMediaMb = typeof obj.quotaMediaMb === 'number' ? Math.floor(obj.quotaMediaMb) : NaN
  if (!Number.isFinite(quotaMediaMb) || quotaMediaMb < 0 || quotaMediaMb > 5120) {
    return { ok: false, status: 400, error: '图片配额须在 0–5120 MB 之间' }
  }

  const quotaShares = typeof obj.quotaShares === 'number' ? Math.floor(obj.quotaShares) : NaN
  if (!Number.isFinite(quotaShares) || quotaShares < 0 || quotaShares > 5000) {
    return { ok: false, status: 400, error: '活跃分享上限须在 0–5000 之间' }
  }

  if (typeof obj.allowPublicProfile !== 'boolean') {
    return { ok: false, status: 400, error: '公开主页开关无效' }
  }
  if (
    'allowLiveBridge' in obj &&
    obj.allowLiveBridge !== undefined &&
    typeof obj.allowLiveBridge !== 'boolean'
  ) {
    return { ok: false, status: 400, error: '魔典实时联动开关无效' }
  }
  let experimentalFeatures: ExperimentalFeatureKey[] = []
  if ('experimentalFeatures' in obj && obj.experimentalFeatures !== undefined) {
    if (!Array.isArray(obj.experimentalFeatures)) {
      return { ok: false, status: 400, error: '实验性功能清单须为数组' }
    }
    const allowedSet = new Set<string>(EXPERIMENTAL_FEATURE_KEYS)
    for (const key of obj.experimentalFeatures) {
      if (typeof key !== 'string' || !allowedSet.has(key)) {
        return { ok: false, status: 400, error: '存在无效的实验性功能标识' }
      }
    }
    experimentalFeatures = parseExperimentalFeaturesJson(obj.experimentalFeatures)
  } else if (obj.allowLiveBridge === true) {
    experimentalFeatures = ['grimoire_live_bridge']
  }
  const allowLiveBridge = experimentalFeatures.includes('grimoire_live_bridge')
  if (typeof obj.showBadge !== 'boolean') {
    return { ok: false, status: 400, error: '徽章显示开关无效' }
  }

  const rawTone = typeof obj.badgeTone === 'string' ? obj.badgeTone.trim() : 'neutral'
  if (!(GROUP_BADGE_TONES as readonly string[]).includes(rawTone)) {
    return { ok: false, status: 400, error: '徽章配色无效' }
  }

  const isDefault = obj.isDefault === true
  const rawSort =
    typeof obj.sortOrder === 'number' && Number.isFinite(obj.sortOrder)
      ? Math.max(0, Math.min(9999, Math.floor(obj.sortOrder)))
      : 100

  return {
    ok: true,
    value: {
      name,
      description,
      quotaMatches,
      quotaScripts,
      quotaMediaBytes: quotaMediaMb * 1024 * 1024,
      quotaShares,
      allowPublicProfile: obj.allowPublicProfile,
      allowLiveBridge,
      experimentalFeatures,
      showBadge: obj.showBadge,
      badgeTone: rawTone as GroupBadgeTone,
      isDefault,
      sortOrder: rawSort,
    },
  }
}

export function validateDeleteAccountInput(
  body: unknown,
): ValidationResult<{ currentPassword: string; confirmHandle: string }> {
  const obj = asObject(body)
  if (!obj) return { ok: false, status: 400, error: '请求体格式无效' }
  const currentPassword = typeof obj.currentPassword === 'string' ? obj.currentPassword : ''
  if (!currentPassword) {
    return { ok: false, status: 400, error: '请输入当前密码以确认注销' }
  }
  const rawHandle = typeof obj.confirmHandle === 'string' ? obj.confirmHandle : ''
  const confirmHandle = rawHandle.trim().toLowerCase().replace(/^@+/, '')
  if (!confirmHandle) {
    return { ok: false, status: 400, error: '请输入你的用户名以确认注销' }
  }
  return { ok: true, value: { currentPassword, confirmHandle } }
}

export function validateUpdateUserGroupInput(
  body: unknown,
): ValidationResult<ValidUpdateUserGroupInput> {
  const obj = asObject(body)
  if (!obj) return { ok: false, status: 400, error: '请求体格式无效' }
  const patch: ValidUpdateUserGroupInput = {}

  if ('name' in obj) {
    const clean = typeof obj.name === 'string' ? obj.name.trim() : ''
    if (!clean || clean.length > MAX_GROUP_NAME_LEN) {
      return { ok: false, status: 400, error: `分组名称须为 1–${MAX_GROUP_NAME_LEN} 个字符` }
    }
    patch.name = clean
  }
  if ('description' in obj) {
    const clean = typeof obj.description === 'string' ? obj.description.trim() : ''
    if (clean.length > MAX_GROUP_DESC_LEN) {
      return { ok: false, status: 400, error: `分组说明不能超过 ${MAX_GROUP_DESC_LEN} 个字符` }
    }
    patch.description = clean
  }
  if ('quotaMatches' in obj) {
    const val = typeof obj.quotaMatches === 'number' ? Math.floor(obj.quotaMatches) : NaN
    if (!Number.isFinite(val) || val < 1 || val > 50000) {
      return { ok: false, status: 400, error: '对局上限须在 1–50000 之间' }
    }
    patch.quotaMatches = val
  }
  if ('quotaScripts' in obj) {
    const val = typeof obj.quotaScripts === 'number' ? Math.floor(obj.quotaScripts) : NaN
    if (!Number.isFinite(val) || val < 1 || val > 10000) {
      return { ok: false, status: 400, error: '剧本上限须在 1–10000 之间' }
    }
    patch.quotaScripts = val
  }
  if ('quotaMediaMb' in obj) {
    const mb = typeof obj.quotaMediaMb === 'number' ? Math.floor(obj.quotaMediaMb) : NaN
    if (!Number.isFinite(mb) || mb < 0 || mb > 5120) {
      return { ok: false, status: 400, error: '图片配额须在 0–5120 MB 之间' }
    }
    patch.quotaMediaBytes = mb * 1024 * 1024
  }
  if ('quotaShares' in obj) {
    const val = typeof obj.quotaShares === 'number' ? Math.floor(obj.quotaShares) : NaN
    if (!Number.isFinite(val) || val < 0 || val > 5000) {
      return { ok: false, status: 400, error: '活跃分享上限须在 0–5000 之间' }
    }
    patch.quotaShares = val
  }
  if ('allowPublicProfile' in obj) {
    if (typeof obj.allowPublicProfile !== 'boolean') {
      return { ok: false, status: 400, error: '公开主页开关无效' }
    }
    patch.allowPublicProfile = obj.allowPublicProfile
  }
  if ('experimentalFeatures' in obj) {
    if (!Array.isArray(obj.experimentalFeatures)) {
      return { ok: false, status: 400, error: '实验性功能清单须为数组' }
    }
    const allowedSet = new Set<string>(EXPERIMENTAL_FEATURE_KEYS)
    for (const key of obj.experimentalFeatures) {
      if (typeof key !== 'string' || !allowedSet.has(key)) {
        return { ok: false, status: 400, error: '存在无效的实验性功能标识' }
      }
    }
    const normalized = parseExperimentalFeaturesJson(obj.experimentalFeatures)
    patch.experimentalFeatures = normalized
    patch.allowLiveBridge = normalized.includes('grimoire_live_bridge')
  } else if ('allowLiveBridge' in obj) {
    if (typeof obj.allowLiveBridge !== 'boolean') {
      return { ok: false, status: 400, error: '魔典实时联动开关无效' }
    }
    patch.allowLiveBridge = obj.allowLiveBridge
    patch.experimentalFeatures = obj.allowLiveBridge ? ['grimoire_live_bridge'] : []
  }
  if ('showBadge' in obj) {
    if (typeof obj.showBadge !== 'boolean') {
      return { ok: false, status: 400, error: '徽章显示开关无效' }
    }
    patch.showBadge = obj.showBadge
  }
  if ('badgeTone' in obj) {
    const rawTone = typeof obj.badgeTone === 'string' ? obj.badgeTone.trim() : ''
    if (!(GROUP_BADGE_TONES as readonly string[]).includes(rawTone)) {
      return { ok: false, status: 400, error: '徽章配色无效' }
    }
    patch.badgeTone = rawTone as GroupBadgeTone
  }
  if ('isDefault' in obj) {
    if (typeof obj.isDefault !== 'boolean') {
      return { ok: false, status: 400, error: '默认分组开关无效' }
    }
    patch.isDefault = obj.isDefault
  }
  if ('sortOrder' in obj) {
    const val = typeof obj.sortOrder === 'number' ? Math.floor(obj.sortOrder) : NaN
    if (!Number.isFinite(val) || val < 0 || val > 9999) {
      return { ok: false, status: 400, error: '排序值须在 0–9999 之间' }
    }
    patch.sortOrder = val
  }
  if (Object.keys(patch).length === 0) {
    return { ok: false, status: 400, error: '没有需要更新的字段' }
  }
  return { ok: true, value: patch }
}
