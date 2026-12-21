import crypto from 'node:crypto'

export type RegistrationMode = 'invite_only' | 'open' | 'closed'
export type ProfileVisibility = 'private' | 'logged_in' | 'public'
export type UserAccountStatus = 'active' | 'suspended'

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
  bio: string
  avatarKey: string | null
  avatarUrl: string | null
  email: string | null
  emailVerified: boolean
  profileVisibility: ProfileVisibility
  showStatsOnProfile: boolean
  status: UserAccountStatus
  quotaMatches: number
  quotaScripts: number
  quotaMediaBytes: number
  usedMediaBytes: number
  recoveryCodesRemaining: number
  createdAt: string
  updatedAt: string
}

export interface AdminInviteCodeItem {
  id: string
  codePrefix: string
  note: string | null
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
  status: UserAccountStatus
  quotaMatches: number
  quotaScripts: number
  quotaMediaBytes: number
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

  return { ok: true, value: { count, maxUses: rawMaxUses, expiresInDays, note } }
}

export interface AdminUserPatchInput {
  status?: UserAccountStatus
  quotaMatches?: number
  quotaScripts?: number
  quotaMediaBytes?: number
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
  if ('quotaMatches' in obj) {
    const val = typeof obj.quotaMatches === 'number' ? Math.floor(obj.quotaMatches) : NaN
    if (!Number.isFinite(val) || val < 1 || val > 50000) {
      return { ok: false, status: 400, error: '对局配额须在 1–50000 之间' }
    }
    patch.quotaMatches = val
  }
  if ('quotaScripts' in obj) {
    const val = typeof obj.quotaScripts === 'number' ? Math.floor(obj.quotaScripts) : NaN
    if (!Number.isFinite(val) || val < 1 || val > 10000) {
      return { ok: false, status: 400, error: '剧本配额须在 1–10000 之间' }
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
  if (Object.keys(patch).length === 0) {
    return { ok: false, status: 400, error: '没有需要更新的字段' }
  }
  return { ok: true, value: patch }
}
