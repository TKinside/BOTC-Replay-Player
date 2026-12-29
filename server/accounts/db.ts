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
  parseExperimentalFeaturesJson,
  REGISTRATION_MODES,
  type AdminInviteCodeItem,
  type AdminUserPatchInput,
  type AdminUserSummary,
  type AuthUser,
  type GroupBadgeTone,
  type ProfileVisibility,
  type RegistrationMode,
  type SelfProfilePatch,
  type UserAccountStatus,
  type UserGroupBadge,
  type UserGroupSummary,
  type ValidCreateUserGroupInput,
  type ValidUpdateUserGroupInput,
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
  folio_title?: string
  bio: string
  avatar_key: string | null
  email: string | null
  email_verified: number
  password_hash: string
  recovery_hashes_json: string
  profile_visibility: string
  show_stats_on_profile: number
  stats_opt_in?: number
  stats_excluded?: number
  status: string
  group_id: string
  group_name: string
  group_quota_matches: number
  group_quota_scripts: number
  group_quota_media_bytes: number
  group_quota_shares: number
  group_allow_public_profile: number
  group_experimental_features?: string
  group_show_badge: number
  group_badge_tone: string
  used_media_bytes: number
  created_at: string
  updated_at: string
}

interface GroupRow {
  id: string
  name: string
  description: string
  is_default: number
  quota_matches: number
  quota_scripts: number
  quota_media_bytes: number
  quota_shares: number
  allow_public_profile: number
  experimental_features?: string
  show_badge: number
  badge_tone: string
  sort_order: number
  member_count?: number
  created_at: string
  updated_at: string
}

interface InviteRow {
  id: string
  code_prefix: string
  code_hash: string
  note: string | null
  group_id: string | null
  group_name?: string | null
  max_uses: number
  used_count: number
  expires_at: string | null
  revoked_at: string | null
  created_at: string
}

function mapGroupBadge(
  showBadge: number,
  name: string,
  tone: string,
): UserGroupBadge | null {
  if (showBadge !== 1) return null
  return { label: name, tone: tone as GroupBadgeTone }
}

function mapGroupRow(row: GroupRow): UserGroupSummary {
  const experimentalFeatures = parseExperimentalFeaturesJson(row.experimental_features)
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    isDefault: row.is_default === 1,
    quotaMatches: Number(row.quota_matches) || 1,
    quotaScripts: Number(row.quota_scripts) || 1,
    quotaMediaBytes: Math.max(0, Number(row.quota_media_bytes) || 0),
    quotaShares: Math.max(0, Number(row.quota_shares) || 0),
    allowPublicProfile: row.allow_public_profile === 1,
    allowLiveBridge: experimentalFeatures.includes('grimoire_live_bridge'),
    experimentalFeatures,
    showBadge: row.show_badge === 1,
    badgeTone: row.badge_tone as GroupBadgeTone,
    sortOrder: Number(row.sort_order) || 100,
    memberCount: Number(row.member_count) || 0,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

const USER_SELECT_WITH_GROUP = `
  u.id, u.handle, u.display_name, u.folio_title, u.bio, u.avatar_key, u.email, u.email_verified,
  u.password_hash, u.recovery_hashes_json, u.profile_visibility, u.show_stats_on_profile,
  u.stats_opt_in, u.stats_excluded,
  u.status, u.group_id, u.used_media_bytes, u.created_at, u.updated_at,
  g.name AS group_name,
  g.quota_matches AS group_quota_matches,
  g.quota_scripts AS group_quota_scripts,
  g.quota_media_bytes AS group_quota_media_bytes,
  g.quota_shares AS group_quota_shares,
  g.allow_public_profile AS group_allow_public_profile,
  g.experimental_features AS group_experimental_features,
  g.show_badge AS group_show_badge,
  g.badge_tone AS group_badge_tone
`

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
  const quotaMediaBytes =
    row.group_quota_media_bytes !== undefined && row.group_quota_media_bytes !== null
      ? Math.max(0, Number(row.group_quota_media_bytes) || 0)
      : DEFAULT_USER_QUOTAS.mediaBytes
  const quotaShares =
    row.group_quota_shares !== undefined && row.group_quota_shares !== null
      ? Math.max(0, Number(row.group_quota_shares) || 0)
      : 0
  const experimentalFeatures = parseExperimentalFeaturesJson(row.group_experimental_features)
  return {
    id: row.id,
    handle: row.handle,
    displayName: row.display_name,
    folioTitle: row.folio_title ?? '',
    bio: row.bio,
    avatarKey: row.avatar_key,
    avatarUrl: resolveAvatarUrl(row.avatar_key),
    email: row.email,
    emailVerified: row.email_verified === 1,
    profileVisibility: row.profile_visibility as ProfileVisibility,
    showStatsOnProfile: row.show_stats_on_profile === 1,
    statsOptIn: row.stats_opt_in === 1,
    status: row.status as UserAccountStatus,
    groupId: row.group_id,
    groupName: row.group_name,
    groupBadge: mapGroupBadge(row.group_show_badge, row.group_name, row.group_badge_tone),
    quotaMatches: Number(row.group_quota_matches) || DEFAULT_USER_QUOTAS.matches,
    quotaScripts: Number(row.group_quota_scripts) || DEFAULT_USER_QUOTAS.scripts,
    quotaMediaBytes,
    quotaShares,
    allowPublicProfile: row.group_allow_public_profile === 1,
    allowLiveBridge: experimentalFeatures.includes('grimoire_live_bridge'),
    experimentalFeatures,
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
    statsOptIn: user.statsOptIn,
    statsExcluded: row.stats_excluded === 1,
    status: user.status,
    groupId: user.groupId,
    groupName: user.groupName,
    groupBadge: user.groupBadge,
    quotaMatches: user.quotaMatches,
    quotaScripts: user.quotaScripts,
    quotaMediaBytes: user.quotaMediaBytes,
    quotaShares: user.quotaShares,
    allowPublicProfile: user.allowPublicProfile,
    allowLiveBridge: user.allowLiveBridge,
    experimentalFeatures: user.experimentalFeatures,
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
    groupId: row.group_id ?? null,
    groupName: row.group_name ?? null,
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

export type GroupMutationResult =
  | { ok: true; group: UserGroupSummary }
  | { ok: false; status: number; error: string }

export type DeleteGroupResult =
  | { ok: true; migratedUsers: number }
  | { ok: false; status: number; error: string }

export type CreateInviteCodesResult =
  | { ok: true; created: Array<{ item: AdminInviteCodeItem; code: string }> }
  | { ok: false; status: number; error: string }

export type AdminUserUpdateResult =
  | { ok: true; user: AdminUserSummary }
  | { ok: false; status: number; error: string }

export interface UserAccountStore {
  getRegistrationMode: () => RegistrationMode
  setRegistrationMode: (mode: RegistrationMode, nowIso?: string) => RegistrationMode
  listGroups: () => UserGroupSummary[]
  createGroup: (input: ValidCreateUserGroupInput, nowIso?: string) => GroupMutationResult
  updateGroup: (
    groupId: string,
    patch: ValidUpdateUserGroupInput,
    nowIso?: string,
  ) => GroupMutationResult
  deleteGroup: (groupId: string, nowIso?: string) => DeleteGroupResult
  createInviteCodes: (params: {
    count: number
    maxUses: number
    expiresInDays: number | null
    note: string | null
    groupId?: string | null
  }, nowIso?: string) => CreateInviteCodesResult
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
  deleteUserSelf: (
    userId: string,
    currentPassword: string,
    confirmHandle: string,
  ) => { ok: true; deletedCosKeys: string[] } | { ok: false; status: number; error: string }
  listUsersAdmin: (filter?: {
    q?: string
    status?: UserAccountStatus
    groupId?: string
    page?: number
    pageSize?: number
  }) => { items: AdminUserSummary[]; total: number; page: number; pageSize: number }
  updateUserAdmin: (
    userId: string,
    patch: AdminUserPatchInput,
    nowIso?: string,
  ) => AdminUserUpdateResult
  resetUserPasswordAdmin: (
    userId: string,
    nowIso?: string,
  ) => { user: AdminUserSummary; tempPassword: string } | null
}

export interface UserAccountStoreOptions {
  resolveAvatarUrl?: (key: string | null) => string | null
  onPublicDataChanged?: () => void
}

/** SQLite repository for user accounts, invite codes, sessions, and registration settings. */
export function createUserAccountStore(
  db: DatabaseSync,
  options?: UserAccountStoreOptions,
): UserAccountStore {
  const resolveAvatarUrl = options?.resolveAvatarUrl ?? (() => null)
  const onPublicDataChanged = options?.onPublicDataChanged
  let cachedRegistrationMode: RegistrationMode | null = null
  const toAuthUser = (row: UserRow): AuthUser => mapAuthUser(row, resolveAvatarUrl)
  const toAdminUser = (row: UserRow): AdminUserSummary => mapAdminUser(row, resolveAvatarUrl)
  const getSettingStmt = db.prepare('SELECT value_json FROM site_settings WHERE key = ?')
  const upsertSettingStmt = db.prepare(`
    INSERT INTO site_settings (key, value_json, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
  `)

  const findGroupByIdStmt = db.prepare(`
    SELECT g.*, (SELECT COUNT(*) FROM users u WHERE u.group_id = g.id) AS member_count
    FROM user_groups g
    WHERE g.id = ?
  `)
  const findDefaultGroupStmt = db.prepare(`
    SELECT g.*, 0 AS member_count
    FROM user_groups g
    WHERE g.is_default = 1
    LIMIT 1
  `)
  const listGroupsStmt = db.prepare(`
    SELECT g.*, (SELECT COUNT(*) FROM users u WHERE u.group_id = g.id) AS member_count
    FROM user_groups g
    ORDER BY g.sort_order ASC, g.created_at ASC
  `)

  const insertInviteStmt = db.prepare(`
    INSERT INTO invite_codes (id, code_prefix, code_hash, note, group_id, max_uses, used_count, expires_at, revoked_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 0, ?, NULL, ?)
  `)
  const listInvitesStmt = db.prepare(`
    SELECT i.id, i.code_prefix, i.code_hash, i.note, i.group_id, g.name AS group_name,
           i.max_uses, i.used_count, i.expires_at, i.revoked_at, i.created_at
    FROM invite_codes i
    LEFT JOIN user_groups g ON g.id = i.group_id
    ORDER BY i.created_at DESC
    LIMIT 200
  `)
  const findInviteByHashStmt = db.prepare(`
    SELECT i.id, i.code_prefix, i.code_hash, i.note, i.group_id, g.name AS group_name,
           i.max_uses, i.used_count, i.expires_at, i.revoked_at, i.created_at
    FROM invite_codes i
    LEFT JOIN user_groups g ON g.id = i.group_id
    WHERE i.code_hash = ?
  `)
  const incInviteUseStmt = db.prepare(`
    UPDATE invite_codes SET used_count = used_count + 1 WHERE id = ?
  `)
  const revokeInviteStmt = db.prepare(`
    UPDATE invite_codes SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL
  `)

  const findUserByIdStmt = db.prepare(`
    SELECT ${USER_SELECT_WITH_GROUP}
    FROM users u
    JOIN user_groups g ON g.id = u.group_id
    WHERE u.id = ?
  `)
  const findUserByHandleStmt = db.prepare(`
    SELECT ${USER_SELECT_WITH_GROUP}
    FROM users u
    JOIN user_groups g ON g.id = u.group_id
    WHERE u.handle = ?
  `)
  const findUserByEmailStmt = db.prepare(`
    SELECT ${USER_SELECT_WITH_GROUP}
    FROM users u
    JOIN user_groups g ON g.id = u.group_id
    WHERE u.email = ?
  `)
  const insertUserStmt = db.prepare(`
    INSERT INTO users (
      id, handle, display_name, bio, avatar_key, email, email_verified,
      password_hash, recovery_hashes_json, profile_visibility, show_stats_on_profile,
      status, group_id, quota_matches, quota_scripts, quota_media_bytes, used_media_bytes,
      created_at, updated_at
    ) VALUES (?, ?, ?, '', NULL, ?, 0, ?, ?, 'public', 1, 'active', ?, ?, ?, ?, 0, ?, ?)
  `)

  const insertSessionStmt = db.prepare(`
    INSERT OR REPLACE INTO user_sessions (token_hash, user_id, user_agent, expires_at, created_at)
    VALUES (?, ?, ?, ?, ?)
  `)
  const findSessionUserStmt = db.prepare(`
    SELECT ${USER_SELECT_WITH_GROUP}, s.expires_at AS session_expires_at
    FROM user_sessions s
    JOIN users u ON u.id = s.user_id
    JOIN user_groups g ON g.id = u.group_id
    WHERE s.token_hash = ?
  `)
  const deleteSessionStmt = db.prepare('DELETE FROM user_sessions WHERE token_hash = ?')
  const deleteUserSessionsStmt = db.prepare('DELETE FROM user_sessions WHERE user_id = ?')
  const purgeSessionsStmt = db.prepare('DELETE FROM user_sessions WHERE expires_at <= ?')

  return {
    getRegistrationMode() {
      if (cachedRegistrationMode !== null) {
        return cachedRegistrationMode
      }
      const row = getSettingStmt.get('registration_mode') as
        | { value_json: string }
        | undefined
      let resolved: RegistrationMode = 'invite_only'
      if (row) {
        try {
          const parsed = JSON.parse(row.value_json) as unknown
          if (
            typeof parsed === 'string' &&
            (REGISTRATION_MODES as readonly string[]).includes(parsed)
          ) {
            resolved = parsed as RegistrationMode
          }
        } catch {
          // Fallback to invite_only
        }
      }
      cachedRegistrationMode = resolved
      return resolved
    },

    setRegistrationMode(mode, nowIso = new Date().toISOString()) {
      upsertSettingStmt.run('registration_mode', JSON.stringify(mode), nowIso)
      cachedRegistrationMode = mode
      return mode
    },

    listGroups() {
      const rows = listGroupsStmt.all() as unknown as GroupRow[]
      return rows.map(mapGroupRow)
    },

    createGroup(input, nowIso = new Date().toISOString()) {
      const id = `grp_${crypto.randomBytes(4).toString('hex')}`
      db.exec('BEGIN IMMEDIATE')
      try {
        if (input.isDefault) {
          db.prepare('UPDATE user_groups SET is_default = 0, updated_at = ? WHERE is_default = 1').run(
            nowIso,
          )
        }
        db.prepare(`
          INSERT INTO user_groups (
            id, name, description, is_default,
            quota_matches, quota_scripts, quota_media_bytes, quota_shares,
            allow_public_profile, experimental_features, show_badge, badge_tone, sort_order,
            created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          id,
          input.name,
          input.description,
          input.isDefault ? 1 : 0,
          input.quotaMatches,
          input.quotaScripts,
          input.quotaMediaBytes,
          input.quotaShares,
          input.allowPublicProfile ? 1 : 0,
          JSON.stringify(
            input.experimentalFeatures ??
              (input.allowLiveBridge ? ['grimoire_live_bridge'] : []),
          ),
          input.showBadge ? 1 : 0,
          input.badgeTone,
          input.sortOrder,
          nowIso,
          nowIso,
        )
        const created = findGroupByIdStmt.get(id) as GroupRow | undefined
        db.exec('COMMIT')
        if (!created) return { ok: false, status: 500, error: '创建分组失败' }
        return { ok: true, group: mapGroupRow(created) }
      } catch (err) {
        try {
          db.exec('ROLLBACK')
        } catch {
          // Ignore rollback failure
        }
        const message = err instanceof Error ? err.message : ''
        if (message.includes('UNIQUE')) {
          return { ok: false, status: 409, error: '已存在同名用户分组' }
        }
        throw err
      }
    },

    updateGroup(groupId, patch, nowIso = new Date().toISOString()) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const existing = findGroupByIdStmt.get(groupId) as GroupRow | undefined
        if (!existing) {
          db.exec('ROLLBACK')
          return { ok: false, status: 404, error: '用户分组不存在' }
        }
        if (patch.isDefault === false && existing.is_default === 1) {
          db.exec('ROLLBACK')
          return { ok: false, status: 400, error: '请先将其他分组设为默认注册分组' }
        }
        if (patch.isDefault === true && existing.is_default !== 1) {
          db.prepare('UPDATE user_groups SET is_default = 0, updated_at = ? WHERE is_default = 1').run(
            nowIso,
          )
        }
        const sets: string[] = []
        const params: SQLInputValue[] = []
        if (patch.name !== undefined) {
          sets.push('name = ?')
          params.push(patch.name)
        }
        if (patch.description !== undefined) {
          sets.push('description = ?')
          params.push(patch.description)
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
        if (patch.quotaShares !== undefined) {
          sets.push('quota_shares = ?')
          params.push(patch.quotaShares)
        }
        if (patch.allowPublicProfile !== undefined) {
          sets.push('allow_public_profile = ?')
          params.push(patch.allowPublicProfile ? 1 : 0)
        }
        if (patch.experimentalFeatures !== undefined) {
          sets.push('experimental_features = ?')
          params.push(JSON.stringify(patch.experimentalFeatures))
        } else if (patch.allowLiveBridge !== undefined) {
          const currentFeatures = new Set(
            parseExperimentalFeaturesJson(existing.experimental_features),
          )
          if (patch.allowLiveBridge) {
            currentFeatures.add('grimoire_live_bridge')
          } else {
            currentFeatures.delete('grimoire_live_bridge')
          }
          const merged = parseExperimentalFeaturesJson([...currentFeatures])
          sets.push('experimental_features = ?')
          params.push(JSON.stringify(merged))
        }
        if (patch.showBadge !== undefined) {
          sets.push('show_badge = ?')
          params.push(patch.showBadge ? 1 : 0)
        }
        if (patch.badgeTone !== undefined) {
          sets.push('badge_tone = ?')
          params.push(patch.badgeTone)
        }
        if (patch.isDefault === true) {
          sets.push('is_default = 1')
        }
        if (patch.sortOrder !== undefined) {
          sets.push('sort_order = ?')
          params.push(patch.sortOrder)
        }
        sets.push('updated_at = ?')
        params.push(nowIso, groupId)
        db.prepare(`UPDATE user_groups SET ${sets.join(', ')} WHERE id = ?`).run(...params)
        const updated = findGroupByIdStmt.get(groupId) as GroupRow | undefined
        db.exec('COMMIT')
        if (!updated) return { ok: false, status: 500, error: '更新分组失败' }
        onPublicDataChanged?.()
        return { ok: true, group: mapGroupRow(updated) }
      } catch (err) {
        try {
          db.exec('ROLLBACK')
        } catch {
          // Ignore rollback failure
        }
        const message = err instanceof Error ? err.message : ''
        if (message.includes('UNIQUE')) {
          return { ok: false, status: 409, error: '已存在同名用户分组' }
        }
        throw err
      }
    },

    deleteGroup(groupId, nowIso = new Date().toISOString()) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const existing = findGroupByIdStmt.get(groupId) as GroupRow | undefined
        if (!existing) {
          db.exec('ROLLBACK')
          return { ok: false, status: 404, error: '用户分组不存在' }
        }
        if (existing.is_default === 1) {
          db.exec('ROLLBACK')
          return { ok: false, status: 400, error: '不能删除默认注册分组' }
        }
        const defaultGroup = findDefaultGroupStmt.get() as GroupRow | undefined
        const fallbackGroupId = defaultGroup?.id ?? 'member'
        const moveInfo = db
          .prepare('UPDATE users SET group_id = ?, updated_at = ? WHERE group_id = ?')
          .run(fallbackGroupId, nowIso, groupId)
        db.prepare('UPDATE invite_codes SET group_id = NULL WHERE group_id = ?').run(groupId)
        db.prepare('DELETE FROM user_groups WHERE id = ?').run(groupId)
        db.exec('COMMIT')
        onPublicDataChanged?.()
        return { ok: true, migratedUsers: Number(moveInfo.changes) || 0 }
      } catch (err) {
        try {
          db.exec('ROLLBACK')
        } catch {
          // Ignore rollback failure
        }
        throw err
      }
    },

    createInviteCodes(params, nowIso = new Date().toISOString()) {
      const expiresAt =
        params.expiresInDays !== null
          ? new Date(Date.parse(nowIso) + params.expiresInDays * 24 * 60 * 60 * 1000).toISOString()
          : null
      const requestedGroupId = params.groupId ?? null
      const targetGroup = requestedGroupId
        ? (findGroupByIdStmt.get(requestedGroupId) as GroupRow | undefined)
        : undefined
      if (requestedGroupId && !targetGroup) {
        return { ok: false, status: 400, error: '邀请码绑定的用户分组不存在' }
      }
      const created: Array<{ item: AdminInviteCodeItem; code: string }> = []
      db.exec('BEGIN IMMEDIATE')
      try {
        for (let i = 0; i < params.count; i++) {
          const code = generateInviteCodePlaintext()
          const id = crypto.randomUUID()
          const prefix = code.slice(0, 9)
          const hash = hashInviteCode(code)
          insertInviteStmt.run(
            id,
            prefix,
            hash,
            params.note,
            targetGroup?.id ?? null,
            params.maxUses,
            expiresAt,
            nowIso,
          )
          created.push({
            code,
            item: {
              id,
              codePrefix: prefix,
              note: params.note,
              groupId: targetGroup?.id ?? null,
              groupName: targetGroup?.name ?? null,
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
      return { ok: true, created }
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
        let matchedInviteGroupId: string | null = null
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
          matchedInviteGroupId = invite.group_id ?? null
        }

        if (matchedInviteId) {
          incInviteUseStmt.run(matchedInviteId)
        }

        const assignedGroup =
          (matchedInviteGroupId
            ? (findGroupByIdStmt.get(matchedInviteGroupId) as GroupRow | undefined)
            : undefined) ?? (findDefaultGroupStmt.get() as GroupRow | undefined)
        const targetGroupId = assignedGroup?.id ?? 'member'
        const targetQuotaMatches = Number(assignedGroup?.quota_matches) || DEFAULT_USER_QUOTAS.matches
        const targetQuotaScripts = Number(assignedGroup?.quota_scripts) || DEFAULT_USER_QUOTAS.scripts
        const targetQuotaMediaBytes = assignedGroup
          ? Math.max(0, Number(assignedGroup.quota_media_bytes) || 0)
          : DEFAULT_USER_QUOTAS.mediaBytes

        insertUserStmt.run(
          userId,
          params.handle,
          params.displayName,
          params.email,
          passwordHash,
          JSON.stringify(recoveryHashes),
          targetGroupId,
          targetQuotaMatches,
          targetQuotaScripts,
          targetQuotaMediaBytes,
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

      if (
        (patch.profileVisibility === 'public' || patch.profileVisibility === 'logged_in') &&
        existing.group_allow_public_profile !== 1
      ) {
        return {
          ok: false,
          status: 403,
          error: '当前用户分组未开放公开个人主页权限',
        }
      }

      const sets: string[] = []
      const params: SQLInputValue[] = []
      if (patch.displayName !== undefined) {
        sets.push('display_name = ?')
        params.push(patch.displayName)
      }
      if (patch.folioTitle !== undefined) {
        sets.push('folio_title = ?')
        params.push(patch.folioTitle)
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
      if (updated) {
        onPublicDataChanged?.()
        return { ok: true, user: toAuthUser(updated) }
      }
      return { ok: false, status: 500, error: '保存资料失败' }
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

    deleteUserSelf(userId, currentPassword, confirmHandle) {
      const existing = findUserByIdStmt.get(userId) as UserRow | undefined
      if (!existing) return { ok: false, status: 404, error: '账号不存在' }
      if (!verifyAdminPassword(currentPassword, existing.password_hash)) {
        return { ok: false, status: 401, error: '当前密码错误' }
      }
      if (confirmHandle.trim().toLowerCase() !== existing.handle.toLowerCase()) {
        return { ok: false, status: 400, error: '输入的用户名与当前账号不匹配' }
      }

      db.exec('BEGIN IMMEDIATE')
      try {
        const assetRows = db
          .prepare('SELECT cos_key FROM media_assets WHERE user_id = ?')
          .all(userId) as Array<{ cos_key: string }>
        const keySet = new Set<string>()
        for (const r of assetRows) {
          if (r.cos_key) keySet.add(r.cos_key)
        }
        if (existing.avatar_key) keySet.add(existing.avatar_key)

        db.prepare('DELETE FROM users WHERE id = ?').run(userId)
        db.exec(`
          DELETE FROM script_snapshots
          WHERE NOT EXISTS (SELECT 1 FROM user_matches m WHERE m.script_hash = script_snapshots.content_hash)
            AND NOT EXISTS (SELECT 1 FROM match_snapshots ms WHERE ms.script_hash = script_snapshots.content_hash)
            AND NOT EXISTS (SELECT 1 FROM user_scripts sc WHERE sc.snapshot_hash = script_snapshots.content_hash)
            AND NOT EXISTS (SELECT 1 FROM shares s WHERE s.script_hash = script_snapshots.content_hash);
        `)
        db.exec('COMMIT')
        onPublicDataChanged?.()
        return { ok: true, deletedCosKeys: Array.from(keySet) }
      } catch (err) {
        try {
          db.exec('ROLLBACK')
        } catch {
          // ignore
        }
        throw err
      }
    },

    listUsersAdmin(filter) {
      const page = Math.max(1, Math.floor(filter?.page ?? 1))
      const pageSize = Math.max(1, Math.min(50, Math.floor(filter?.pageSize ?? 20)))
      const whereParts: string[] = []
      const params: SQLInputValue[] = []

      if (filter?.status) {
        whereParts.push('u.status = ?')
        params.push(filter.status)
      }
      if (filter?.groupId && filter.groupId.trim()) {
        whereParts.push('u.group_id = ?')
        params.push(filter.groupId.trim())
      }
      if (filter?.q && filter.q.trim()) {
        const like = `%${filter.q.trim().toLowerCase()}%`
        whereParts.push('(LOWER(u.handle) LIKE ? OR LOWER(u.display_name) LIKE ? OR LOWER(COALESCE(u.email, \'\')) LIKE ?)')
        params.push(like, like, like)
      }
      const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : ''
      const countRow = db
        .prepare(`SELECT COUNT(*) AS cnt FROM users u ${whereSql}`)
        .get(...params) as { cnt: number }
      const total = Number(countRow.cnt) || 0
      const offset = (page - 1) * pageSize
      const rows = db
        .prepare(
          `SELECT ${USER_SELECT_WITH_GROUP}
           FROM users u
           JOIN user_groups g ON g.id = u.group_id
           ${whereSql}
           ORDER BY u.created_at DESC
           LIMIT ? OFFSET ?`,
        )
        .all(...params, pageSize, offset) as unknown as UserRow[]
      return { items: rows.map(toAdminUser), total, page, pageSize }
    },

    updateUserAdmin(userId, patch, nowIso = new Date().toISOString()) {
      const existing = findUserByIdStmt.get(userId) as UserRow | undefined
      if (!existing) return { ok: false, status: 404, error: '账号不存在' }
      const sets: string[] = []
      const params: SQLInputValue[] = []
      if (patch.status !== undefined) {
        sets.push('status = ?')
        params.push(patch.status)
      }
      if (patch.groupId !== undefined) {
        const targetGroup = findGroupByIdStmt.get(patch.groupId) as GroupRow | undefined
        if (!targetGroup) {
          return { ok: false, status: 400, error: '目标用户分组不存在' }
        }
        sets.push('group_id = ?')
        params.push(targetGroup.id)
      }
      if (patch.statsExcluded !== undefined) {
        sets.push('stats_excluded = ?')
        params.push(patch.statsExcluded ? 1 : 0)
      }
      sets.push('updated_at = ?')
      params.push(nowIso, userId)
      db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).run(...params)
      if (patch.status === 'suspended') {
        deleteUserSessionsStmt.run(userId)
      }
      const updated = findUserByIdStmt.get(userId) as UserRow | undefined
      if (updated) {
        onPublicDataChanged?.()
        return { ok: true, user: toAdminUser(updated) }
      }
      return { ok: false, status: 500, error: '更新账号失败' }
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
