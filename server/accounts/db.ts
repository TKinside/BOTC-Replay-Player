import crypto from 'node:crypto'
import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import {
  generateSessionToken,
  hashAdminPassword,
  hashSessionToken,
  verifyAdminPassword,
} from '../announcements/auth.ts'
import {
  DEFAULT_USER_QUOTAS,
  generateInviteCodePlaintext,
  generateRecoveryCodes,
  generateTempPassword,
  hashInviteCode,
  hashRecoveryCode,
  REGISTRATION_MODES,
  type AdminInviteCodeItem,
  type AdminUserPatchInput,
  type AdminUserSummary,
  type AuthUser,
  type ProfileVisibility,
  type RegistrationMode,
  type SelfProfilePatch,
  type UserAccountStatus,
} from './schema.ts'

export const USER_SESSION_COOKIE_NAME = 'botc_user_session'
export const USER_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000
export const USER_SESSION_MAX_AGE_SECONDS = Math.floor(USER_SESSION_TTL_MS / 1000)

export function buildUserSessionCookie(token: string, secure: boolean): string {
  const parts = [
    `${USER_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    `Max-Age=${USER_SESSION_MAX_AGE_SECONDS}`,
  ]
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

export function buildClearUserSessionCookie(secure: boolean): string {
  const parts = [
    `${USER_SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    'Max-Age=0',
  ]
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

interface UserRow {
  id: string
  handle: string
  display_name: string
  bio: string
  avatar_key: string | null
  email: string | null
  email_verified: number
  password_hash: string
  recovery_hashes_json: string
  profile_visibility: string
  show_stats_on_profile: number
  status: string
  quota_matches: number
  quota_scripts: number
  quota_media_bytes: number
  used_media_bytes: number
  created_at: string
  updated_at: string
}

interface InviteRow {
  id: string
  code_prefix: string
  code_hash: string
  note: string | null
  max_uses: number
  used_count: number
  expires_at: string | null
  revoked_at: string | null
  created_at: string
}

function parseRecoveryHashes(raw: string): string[] {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    return parsed.filter((x): x is string => typeof x === 'string')
  } catch {
    return []
  }
}

function mapAuthUser(
  row: UserRow,
  resolveAvatarUrl: (key: string | null) => string | null,
): AuthUser {
  return {
    id: row.id,
    handle: row.handle,
    displayName: row.display_name,
    bio: row.bio,
    avatarKey: row.avatar_key,
    avatarUrl: resolveAvatarUrl(row.avatar_key),
    email: row.email,
    emailVerified: row.email_verified === 1,
    profileVisibility: row.profile_visibility as ProfileVisibility,
    showStatsOnProfile: row.show_stats_on_profile === 1,
    status: row.status as UserAccountStatus,
    quotaMatches: Number(row.quota_matches) || DEFAULT_USER_QUOTAS.matches,
    quotaScripts: Number(row.quota_scripts) || DEFAULT_USER_QUOTAS.scripts,
    quotaMediaBytes: Number(row.quota_media_bytes) || DEFAULT_USER_QUOTAS.mediaBytes,
    usedMediaBytes: Number(row.used_media_bytes) || 0,
    recoveryCodesRemaining: parseRecoveryHashes(row.recovery_hashes_json).length,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function mapAdminUser(
  row: UserRow,
  resolveAvatarUrl: (key: string | null) => string | null,
): AdminUserSummary {
  const user = mapAuthUser(row, resolveAvatarUrl)
  return {
    id: user.id,
    handle: user.handle,
    displayName: user.displayName,
    email: user.email,
    profileVisibility: user.profileVisibility,
    status: user.status,
    quotaMatches: user.quotaMatches,
    quotaScripts: user.quotaScripts,
    quotaMediaBytes: user.quotaMediaBytes,
    usedMediaBytes: user.usedMediaBytes,
    recoveryCodesRemaining: user.recoveryCodesRemaining,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  }
}

function mapInviteRow(row: InviteRow): AdminInviteCodeItem {
  return {
    id: row.id,
    codePrefix: row.code_prefix,
    note: row.note,
    maxUses: Number(row.max_uses) || 1,
    usedCount: Number(row.used_count) || 0,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
  }
}

export type RegisterResult =
  | { ok: true; user: AuthUser; recoveryCodes: string[] }
  | { ok: false; status: number; error: string }

export type AuthResult =
  | { ok: true; user: AuthUser }
  | { ok: false; status: number; error: string }

export type RecoverResult =
  | { ok: true; user: AuthUser; recoveryCodesRemaining: number }
  | { ok: false; status: number; error: string }

export interface UserAccountStore {
  getRegistrationMode: () => RegistrationMode
  setRegistrationMode: (mode: RegistrationMode, nowIso?: string) => RegistrationMode
  createInviteCodes: (params: {
    count: number
    maxUses: number
    expiresInDays: number | null
    note: string | null
  }, nowIso?: string) => Array<{ item: AdminInviteCodeItem; code: string }>
  listInviteCodes: () => AdminInviteCodeItem[]
  revokeInviteCode: (id: string, nowIso?: string) => boolean
  registerUser: (params: {
    handle: string
    displayName: string
    password: string
    email: string | null
    inviteCode: string | null
    requireInvite: boolean
  }, nowIso?: string) => RegisterResult
  authenticateUser: (identifier: string, password: string) => AuthResult
  createUserSession: (userId: string, userAgent: string | null, nowIso?: string) => string
  findValidUserSession: (tokenHash: string, nowIso?: string) => AuthUser | null
  deleteUserSession: (tokenHash: string) => void
  deleteAllUserSessions: (userId: string) => void
  purgeExpiredUserSessions: (nowIso?: string) => number
  recoverPasswordWithCode: (
    handle: string,
    recoveryCode: string,
    newPassword: string,
    nowIso?: string,
  ) => RecoverResult
  updateSelfProfile: (
    userId: string,
    patch: SelfProfilePatch,
    nowIso?: string,
  ) => AuthResult
  changePassword: (
    userId: string,
    currentPassword: string,
    newPassword: string,
    nowIso?: string,
  ) => { ok: true } | { ok: false; status: number; error: string }
  regenerateRecoveryCodes: (
    userId: string,
    currentPassword: string,
    nowIso?: string,
  ) => { ok: true; recoveryCodes: string[] } | { ok: false; status: number; error: string }
  listUsersAdmin: (filter?: {
    q?: string
    status?: UserAccountStatus
    page?: number
    pageSize?: number
  }) => { items: AdminUserSummary[]; total: number; page: number; pageSize: number }
  updateUserAdmin: (
    userId: string,
    patch: AdminUserPatchInput,
    nowIso?: string,
  ) => AdminUserSummary | null
  resetUserPasswordAdmin: (
    userId: string,
    nowIso?: string,
  ) => { user: AdminUserSummary; tempPassword: string } | null
}

export interface UserAccountStoreOptions {
  resolveAvatarUrl?: (key: string | null) => string | null
}

/** SQLite repository for user accounts, invite codes, sessions, and registration settings. */
export function createUserAccountStore(
  db: DatabaseSync,
  options?: UserAccountStoreOptions,
): UserAccountStore {
  const resolveAvatarUrl = options?.resolveAvatarUrl ?? (() => null)
  const toAuthUser = (row: UserRow): AuthUser => mapAuthUser(row, resolveAvatarUrl)
  const toAdminUser = (row: UserRow): AdminUserSummary => mapAdminUser(row, resolveAvatarUrl)
  const getSettingStmt = db.prepare('SELECT value_json FROM site_settings WHERE key = ?')
  const upsertSettingStmt = db.prepare(`
    INSERT INTO site_settings (key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `)

  const insertInviteStmt = db.prepare(`
    INSERT INTO invite_codes (id, code_prefix, code_hash, note, max_uses, used_count, expires_at, revoked_at, created_at)
    VALUES (?, ?, ?, ?, ?, 0, ?, NULL, ?)
  `)
  const listInvitesStmt = db.prepare(`
    SELECT id, code_prefix, code_hash, note, max_uses, used_count, expires_at, revoked_at, created_at
    FROM invite_codes
    ORDER BY created_at DESC
    LIMIT 200
  `)
  const findInviteByHashStmt = db.prepare(`
    SELECT id, code_prefix, code_hash, note, max_uses, used_count, expires_at, revoked_at, created_at
    FROM invite_codes
    WHERE code_hash = ?
  `)
  const incInviteUseStmt = db.prepare(`
    UPDATE invite_codes SET used_count = used_count + 1 WHERE id = ?
  `)
  const revokeInviteStmt = db.prepare(`
    UPDATE invite_codes SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL
  `)

  const findUserByIdStmt = db.prepare('SELECT * FROM users WHERE id = ?')
  const findUserByHandleStmt = db.prepare('SELECT * FROM users WHERE handle = ?')
  const findUserByEmailStmt = db.prepare('SELECT * FROM users WHERE email = ?')
  const insertUserStmt = db.prepare(`
    INSERT INTO users (
      id, handle, display_name, bio, avatar_key, email, email_verified,
      password_hash, recovery_hashes_json, profile_visibility, show_stats_on_profile,
      status, quota_matches, quota_scripts, quota_media_bytes, used_media_bytes,
      created_at, updated_at
    ) VALUES (?, ?, ?, '', NULL, ?, 0, ?, ?, 'private', 0, 'active', ?, ?, ?, 0, ?, ?)
  `)

  const insertSessionStmt = db.prepare(`
    INSERT OR REPLACE INTO user_sessions (token_hash, user_id, user_agent, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?)
  `)
  const findSessionUserStmt = db.prepare(`
    SELECT u.*, s.expires_at AS session_expires_at
    FROM user_sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ?
  `)
  const deleteSessionStmt = db.prepare('DELETE FROM user_sessions WHERE token_hash = ?')
  const deleteUserSessionsStmt = db.prepare('DELETE FROM user_sessions WHERE user_id = ?')
  const purgeSessionsStmt = db.prepare('DELETE FROM user_sessions WHERE expires_at <= ?')

  return {
    getRegistrationMode() {
      const row = getSettingStmt.get('registration_mode') as
        | { value_json: string }
        | undefined
      if (!row) return 'invite_only'
      try {
        const parsed = JSON.parse(row.value_json) as unknown
        if (
          typeof parsed === 'string' &&
          (REGISTRATION_MODES as readonly string[]).includes(parsed)
        ) {
          return parsed as RegistrationMode
        }
      } catch {
        // Fallback below
      }
      return 'invite_only'
    },

    setRegistrationMode(mode, nowIso = new Date().toISOString()) {
      upsertSettingStmt.run('registration_mode', JSON.stringify(mode), nowIso)
      return mode
    },

    createInviteCodes(params, nowIso = new Date().toISOString()) {
      const expiresAt =
        params.expiresInDays !== null
          ? new Date(Date.parse(nowIso) + params.expiresInDays * 24 * 60 * 60 * 1000).toISOString()
          : null
      const created: Array<{ item: AdminInviteCodeItem; code: string }> = []
      db.exec('BEGIN IMMEDIATE')
      try {
        for (let i = 0; i < params.count; i++) {
          const code = generateInviteCodePlaintext()
          const id = crypto.randomUUID()
          const prefix = code.slice(0, 9)
          const hash = hashInviteCode(code)
          insertInviteStmt.run(id, prefix, hash, params.note, params.maxUses, expiresAt, nowIso)
          created.push({
            code,
            item: {
              id,
              codePrefix: prefix,
              note: params.note,
              maxUses: params.maxUses,
              usedCount: 0,
              expiresAt,
              revokedAt: null,
              createdAt: nowIso,
            },
          })
        }
        db.exec('COMMIT')
      } catch (err) {
        try {
          db.exec('ROLLBACK')
        } catch {
          // Ignore rollback failure
        }
        throw err
      }
      return created
    },

    listInviteCodes() {
      const rows = listInvitesStmt.all() as unknown as InviteRow[]
      return rows.map(mapInviteRow)
    },

    revokeInviteCode(id, nowIso = new Date().toISOString()) {
      const info = revokeInviteStmt.run(nowIso, id)
      return Number(info.changes) > 0
    },

    registerUser(params, nowIso = new Date().toISOString()) {
      const userId = crypto.randomUUID()
      const passwordHash = hashAdminPassword(params.password)
      const recoveryCodes = generateRecoveryCodes()
      const recoveryHashes = recoveryCodes.map((code) => hashRecoveryCode(userId, code))

      db.exec('BEGIN IMMEDIATE')
      try {
        if (findUserByHandleStmt.get(params.handle)) {
          db.exec('ROLLBACK')
          return { ok: false, status: 409, error: '该用户名已被注册' }
        }
        if (params.email && findUserByEmailStmt.get(params.email)) {
          db.exec('ROLLBACK')
          return { ok: false, status: 409, error: '该邮箱已被其他账号绑定' }
        }

        let matchedInviteId: string | null = null
        if (params.requireInvite) {
          if (!params.inviteCode) {
            db.exec('ROLLBACK')
            return { ok: false, status: 400, error: '当前处于内测邀请制，请填写邀请码' }
          }
          const inviteHash = hashInviteCode(params.inviteCode)
          const invite = findInviteByHashStmt.get(inviteHash) as InviteRow | undefined
          if (!invite || invite.revoked_at) {
            db.exec('ROLLBACK')
            return { ok: false, status: 400, error: '邀请码无效或已作废' }
          }
          if (invite.expires_at && invite.expires_at <= nowIso) {
            db.exec('ROLLBACK')
            return { ok: false, status: 400, error: '邀请码已过期' }
          }
          if (Number(invite.used_count) >= Number(invite.max_uses)) {
            db.exec('ROLLBACK')
            return { ok: false, status: 400, error: '邀请码使用次数已用尽' }
          }
          matchedInviteId = invite.id
        }

        if (matchedInviteId) {
          incInviteUseStmt.run(matchedInviteId)
        }

        insertUserStmt.run(
          userId,
          params.handle,
          params.displayName,
          params.email,
          passwordHash,
          JSON.stringify(recoveryHashes),
          DEFAULT_USER_QUOTAS.matches,
          DEFAULT_USER_QUOTAS.scripts,
          DEFAULT_USER_QUOTAS.mediaBytes,
          nowIso,
          nowIso,
        )
        const inserted = findUserByIdStmt.get(userId) as UserRow | undefined
        db.exec('COMMIT')
        if (!inserted) {
          return { ok: false, status: 500, error: '创建账号失败' }
        }
        return { ok: true, user: toAuthUser(inserted), recoveryCodes }
      } catch (err) {
        try {
          db.exec('ROLLBACK')
        } catch {
          // Ignore rollback failure
        }
        const message = err instanceof Error ? err.message : ''
        if (message.includes('UNIQUE')) {
          return { ok: false, status: 409, error: '用户名或邮箱已被占用' }
        }
        throw err
      }
    },

    authenticateUser(identifier, password) {
      const clean = identifier.trim().toLowerCase()
      const row = (
        clean.includes('@')
          ? findUserByEmailStmt.get(clean)
          : findUserByHandleStmt.get(clean)
      ) as UserRow | undefined
      if (!row || !verifyAdminPassword(password, row.password_hash)) {
        return { ok: false, status: 401, error: '账号或密码错误' }
      }
      if (row.status === 'suspended') {
        return { ok: false, status: 403, error: '该账号已被停用，请联系管理员' }
      }
      return { ok: true, user: toAuthUser(row) }
    },

    createUserSession(userId, userAgent, nowIso = new Date().toISOString()) {
      const rawToken = generateSessionToken()
      const tokenHash = hashSessionToken(rawToken)
      const expiresAtIso = new Date(Date.parse(nowIso) + USER_SESSION_TTL_MS).toISOString()
      const safeUa = userAgent ? userAgent.slice(0, 200) : null
      insertSessionStmt.run(tokenHash, userId, safeUa, expiresAtIso, nowIso)
      return rawToken
    },

    findValidUserSession(tokenHash, nowIso = new Date().toISOString()) {
      const row = findSessionUserStmt.get(tokenHash) as
        | (UserRow & { session_expires_at: string })
        | undefined
      if (!row) return null
      if (row.session_expires_at <= nowIso || row.status !== 'active') {
        deleteSessionStmt.run(tokenHash)
        return null
      }
      return toAuthUser(row)
    },

    deleteUserSession(tokenHash) {
      deleteSessionStmt.run(tokenHash)
    },

    deleteAllUserSessions(userId) {
      deleteUserSessionsStmt.run(userId)
    },

    purgeExpiredUserSessions(nowIso = new Date().toISOString()) {
      const info = purgeSessionsStmt.run(nowIso)
      return Number(info.changes)
    },

    recoverPasswordWithCode(
      handle,
      recoveryCode,
      newPassword,
      nowIso = new Date().toISOString(),
    ) {
      const cleanHandle = handle.trim().toLowerCase()
      const row = findUserByHandleStmt.get(cleanHandle) as UserRow | undefined
      if (!row) {
        return { ok: false, status: 401, error: '用户名或恢复码无效' }
      }
      if (row.status === 'suspended') {
        return { ok: false, status: 403, error: '该账号已被停用，请联系管理员' }
      }

      const targetHash = hashRecoveryCode(row.id, recoveryCode)
      const hashes = parseRecoveryHashes(row.recovery_hashes_json)
      const targetBuf = Buffer.from(targetHash, 'hex')
      let matchIdx = -1
      for (let i = 0; i < hashes.length; i++) {
        const hex = hashes[i]!
        if (hex.length !== targetHash.length) continue
        try {
          if (crypto.timingSafeEqual(Buffer.from(hex, 'hex'), targetBuf)) {
            matchIdx = i
            break
          }
        } catch {
          // Ignore malformed hash entries
        }
      }
      if (matchIdx === -1) {
        return { ok: false, status: 401, error: '用户名或恢复码无效' }
      }

      const remaining = hashes.filter((_, idx) => idx !== matchIdx)
      const nextPasswordHash = hashAdminPassword(newPassword)
      db.exec('BEGIN IMMEDIATE')
      try {
        db.prepare(`
          UPDATE users
          SET password_hash = ?, recovery_hashes_json = ?, updated_at = ?
          WHERE id = ?
        `).run(nextPasswordHash, JSON.stringify(remaining), nowIso, row.id)
        deleteUserSessionsStmt.run(row.id)
        db.exec('COMMIT')
      } catch (err) {
        try {
          db.exec('ROLLBACK')
        } catch {
          // Ignore rollback failure
        }
        throw err
      }
      const updated = findUserByIdStmt.get(row.id) as UserRow | undefined
      if (!updated) {
        return { ok: false, status: 500, error: '重置密码失败' }
      }
      return { ok: true, user: toAuthUser(updated), recoveryCodesRemaining: remaining.length }
    },

    updateSelfProfile(userId, patch, nowIso = new Date().toISOString()) {
      const existing = findUserByIdStmt.get(userId) as UserRow | undefined
      if (!existing) return { ok: false, status: 404, error: '账号不存在' }

      if (patch.email && patch.email !== existing.email) {
        const conflict = findUserByEmailStmt.get(patch.email) as UserRow | undefined
        if (conflict && conflict.id !== userId) {
          return { ok: false, status: 409, error: '该邮箱已被其他账号绑定' }
        }
      }

      const sets: string[] = []
      const params: SQLInputValue[] = []
      if (patch.displayName !== undefined) {
        sets.push('display_name = ?')
        params.push(patch.displayName)
      }
      if (patch.bio !== undefined) {
        sets.push('bio = ?')
        params.push(patch.bio)
      }
      if (patch.email !== undefined) {
        sets.push('email = ?')
        params.push(patch.email)
        if (patch.email !== existing.email) {
          sets.push('email_verified = 0')
        }
      }
      if (patch.profileVisibility !== undefined) {
        sets.push('profile_visibility = ?')
        params.push(patch.profileVisibility)
      }
      if (patch.showStatsOnProfile !== undefined) {
        sets.push('show_stats_on_profile = ?')
        params.push(patch.showStatsOnProfile ? 1 : 0)
      }
      sets.push('updated_at = ?')
      params.push(nowIso, userId)
      db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...params)
      const updated = findUserByIdStmt.get(userId) as UserRow | undefined
      return updated
        ? { ok: true, user: toAuthUser(updated) }
        : { ok: false, status: 500, error: '保存资料失败' }
    },

    changePassword(userId, currentPassword, newPassword, nowIso = new Date().toISOString()) {
      const existing = findUserByIdStmt.get(userId) as UserRow | undefined
      if (!existing) return { ok: false, status: 404, error: '账号不存在' }
      if (!verifyAdminPassword(currentPassword, existing.password_hash)) {
        return { ok: false, status: 401, error: '当前密码错误' }
      }
      const nextHash = hashAdminPassword(newPassword)
      db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
        nextHash,
        nowIso,
        userId,
      )
      return { ok: true }
    },

    regenerateRecoveryCodes(userId, currentPassword, nowIso = new Date().toISOString()) {
      const existing = findUserByIdStmt.get(userId) as UserRow | undefined
      if (!existing) return { ok: false, status: 404, error: '账号不存在' }
      if (!verifyAdminPassword(currentPassword, existing.password_hash)) {
        return { ok: false, status: 401, error: '当前密码错误' }
      }
      const recoveryCodes = generateRecoveryCodes()
      const hashes = recoveryCodes.map((c) => hashRecoveryCode(userId, c))
      db.prepare(
        'UPDATE users SET recovery_hashes_json = ?, updated_at = ? WHERE id = ?',
      ).run(JSON.stringify(hashes), nowIso, userId)
      return { ok: true, recoveryCodes }
    },

    listUsersAdmin(filter) {
      const page = Math.max(1, Math.floor(filter?.page ?? 1))
      const pageSize = Math.max(1, Math.min(50, Math.floor(filter?.pageSize ?? 20)))
      const whereParts: string[] = []
      const params: SQLInputValue[] = []

      if (filter?.status) {
        whereParts.push('status = ?')
        params.push(filter.status)
      }
      if (filter?.q && filter.q.trim()) {
        const like = `%${filter.q.trim().toLowerCase()}%`
        whereParts.push('(LOWER(handle) LIKE ? OR LOWER(display_name) LIKE ? OR LOWER(COALESCE(email, \'\')) LIKE ?)')
        params.push(like, like, like)
      }
      const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : ''
      const countRow = db
        .prepare(`SELECT COUNT(*) AS cnt FROM users ${whereSql}`)
        .get(...params) as { cnt: number }
      const total = Number(countRow.cnt) || 0
      const offset = (page - 1) * pageSize
      const rows = db
        .prepare(
          `SELECT * FROM users ${whereSql} ORDER BY created_at DESC LIMIT ? OFFSET ?`,
        )
        .all(...params, pageSize, offset) as unknown as UserRow[]
      return { items: rows.map(toAdminUser), total, page, pageSize }
    },

    updateUserAdmin(userId, patch, nowIso = new Date().toISOString()) {
      const existing = findUserByIdStmt.get(userId) as UserRow | undefined
      if (!existing) return null
      const sets: string[] = []
      const params: SQLInputValue[] = []
      if (patch.status !== undefined) {
        sets.push('status = ?')
        params.push(patch.status)
      }
      if (patch.quotaMatches !== undefined) {
        sets.push('quota_matches = ?')
        params.push(patch.quotaMatches)
      }
      if (patch.quotaScripts !== undefined) {
        sets.push('quota_scripts = ?')
        params.push(patch.quotaScripts)
      }
      if (patch.quotaMediaBytes !== undefined) {
        sets.push('quota_media_bytes = ?')
        params.push(patch.quotaMediaBytes)
      }
      sets.push('updated_at = ?')
      params.push(nowIso, userId)
      db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...params)
      if (patch.status === 'suspended') {
        deleteUserSessionsStmt.run(userId)
      }
      const updated = findUserByIdStmt.get(userId) as UserRow | undefined
      return updated ? toAdminUser(updated) : null
    },

    resetUserPasswordAdmin(userId, nowIso = new Date().toISOString()) {
      const existing = findUserByIdStmt.get(userId) as UserRow | undefined
      if (!existing) return null
      const tempPassword = generateTempPassword()
      const nextHash = hashAdminPassword(tempPassword)
      db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(
        nextHash,
        nowIso,
        userId,
      )
      deleteUserSessionsStmt.run(userId)
      const updated = findUserByIdStmt.get(userId) as UserRow | undefined
      return updated ? { user: toAdminUser(updated), tempPassword } : null
    },
  }
}
