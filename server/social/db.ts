import crypto from 'node:crypto'
import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { hashAdminPassword, verifyAdminPassword } from '../announcements/auth.ts'
import type { AuthUser, GroupBadgeTone, ProfileVisibility, UserGroupBadge } from '../accounts/schema.ts'
import { hydrateMatch, hydrateScript } from '../sync/schema.ts'
import {
  DEFAULT_SEARCH_LIMIT,
  generateShareSlug,
  isShareExpired,
  MAX_SEARCH_LIMIT,
  type ItemVisibility,
  type MyMatchVisibilityItem,
  type OwnerShareItem,
  type ProfileSearchItem,
  type PublicMatchesFeedQuery,
  type PublicMatchesFeedResult,
  type PublicPlazaTeaserFolioItem,
  type PublicPlazaTeaserPayload,
  type PublicProfileAuthor,
  type PublicProfileMatchSummary,
  type PublicProfileScriptSummary,
  type PublicProfileStats,
  type PublicShareMeta,
  type PublicStorytellerFolioItem,
  type PublicStorytellerFolioPreviewMatch,
  type PublicStorytellersFeedQuery,
  type PublicStorytellersFeedResponse,
  type ShareKind,
  type ValidCreateShareInput,
  type ValidUpdateShareInput,
} from './schema.ts'

interface ProfileUserRow {
  id: string
  handle: string
  display_name: string
  folio_title: string
  bio: string
  avatar_key: string | null
  profile_visibility: string
  show_stats_on_profile: number
  status: string
  allow_public_profile: number
  group_name: string
  group_show_badge: number
  group_badge_tone: string
  created_at: string
  updated_at: string
}

function mapSocialGroupBadge(
  showBadge: number,
  name: string,
  tone: string,
): UserGroupBadge | null {
  if (showBadge !== 1) return null
  return { label: name, tone: tone as GroupBadgeTone }
}

interface SearchUserRow extends ProfileUserRow {
  public_match_count: number
  public_script_count: number
  is_bookmarked: number
}

interface MatchListRow {
  client_id: string
  title: string | null
  script_name: string
  script_version: string | null
  player_count: number
  event_count: number
  winner: string | null
  is_sample: number
  client_created_at: string
  client_updated_at: string
  share_slug: string | null
}

interface ScriptListRow {
  client_id: string
  name: string
  script_version: string | null
  snapshot_json: string
  custom_role_actions_json: string | null
  client_updated_at: string
}

interface FullMatchRow {
  user_id: string
  client_id: string
  visibility: string
  body_json: string
  snapshot_json: string
}

interface FullScriptRow {
  user_id: string
  client_id: string
  name: string
  script_version: string | null
  content_hash: string | null
  pinned: number
  visibility: string
  custom_role_actions_json: string | null
  raw_json: string | null
  last_used_at: string | null
  client_created_at: string
  client_updated_at: string
  snapshot_json: string
}

interface OwnerShareRow {
  id: string
  slug: string
  user_id: string
  kind: string
  client_id: string
  title: string | null
  script_name: string
  script_version: string | null
  script_hash: string
  passcode_hash: string | null
  default_blind: number
  allow_import: number
  view_count: number
  expires_at: string | null
  revoked_at: string | null
  created_at: string
  updated_at: string
}

interface ShareRow extends OwnerShareRow {
  body_json: string
}

interface PublicShareJoinRow extends ShareRow {
  snapshot_json: string
  author_handle: string
  author_display_name: string
  author_folio_title: string
  author_avatar_key: string | null
  author_profile_visibility: string
  author_allow_public_profile: number
  author_group_name: string
  author_group_show_badge: number
  author_group_badge_tone: string
}

export interface SocialStoreOptions {
  resolveAvatarUrl?: (key: string | null) => string | null
}

function runInImmediateTx<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (err) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // Ignore rollback failure when transaction is already closed
    }
    throw err
  }
}

function escapeLikePattern(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`)
}

function normalizeFolioWinner(
  raw: string | null,
): 'good' | 'evil' | 'other' | 'unset' | null {
  if (raw === 'good' || raw === 'evil' || raw === 'other' || raw === 'unset') {
    return raw
  }
  return null
}

function countSnapshotRoles(snapshotJson: string): number {
  try {
    const parsed = JSON.parse(snapshotJson) as { roles?: unknown }
    return Array.isArray(parsed.roles) ? parsed.roles.length : 0
  } catch {
    return 0
  }
}

function countQuickActions(customRoleActionsJson: string | null): number {
  if (!customRoleActionsJson) return 0
  try {
    const parsed = JSON.parse(customRoleActionsJson) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return 0
    let total = 0
    for (const val of Object.values(parsed as Record<string, unknown>)) {
      if (Array.isArray(val)) total += val.length
    }
    return total
  } catch {
    return 0
  }
}

function mapOwnerShare(row: OwnerShareRow, pendingViews = 0): OwnerShareItem {
  return {
    id: row.id,
    slug: row.slug,
    kind: row.kind as ShareKind,
    clientId: row.client_id,
    title: row.title,
    scriptName: row.script_name,
    scriptVersion: row.script_version,
    hasPasscode: Boolean(row.passcode_hash),
    defaultBlind: row.default_blind === 1,
    allowImport: row.allow_import === 1,
    viewCount: (Number(row.view_count) || 0) + pendingViews,
    expiresAt: row.expires_at,
    revokedAt: row.revoked_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function buildScriptShareBodyJson(scriptObj: Record<string, unknown>): string {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(scriptObj)) {
    if (k === 'snapshot') continue
    out[k] = v
  }
  return JSON.stringify(out)
}

function hydrateSharePayload(
  kind: ShareKind,
  bodyJson: string,
  snapshotJson: string,
): { match?: Record<string, unknown>; script?: Record<string, unknown> } {
  if (kind === 'match') {
    return { match: hydrateMatch(bodyJson, snapshotJson) }
  }
  const body = JSON.parse(bodyJson) as Record<string, unknown>
  const snapshot = JSON.parse(snapshotJson) as Record<string, unknown>
  return { script: { ...body, snapshot } }
}

function computeProfileStats(matches: MatchListRow[]): PublicProfileStats {
  let totalMatches = 0
  let goodWins = 0
  let evilWins = 0
  let otherCount = 0
  let totalPlayers = 0
  const scriptBuckets = new Map<
    string,
    { scriptName: string; count: number; goodWins: number; evilWins: number }
  >()

  for (const m of matches) {
    if (m.is_sample === 1) continue
    totalMatches += 1
    totalPlayers += Number(m.player_count) || 0
    if (m.winner === 'good') {
      goodWins += 1
    } else if (m.winner === 'evil') {
      evilWins += 1
    } else {
      otherCount += 1
    }
    const key = m.script_name || '未命名剧本'
    const bucket = scriptBuckets.get(key) ?? {
      scriptName: key,
      count: 0,
      goodWins: 0,
      evilWins: 0,
    }
    bucket.count += 1
    if (m.winner === 'good') bucket.goodWins += 1
    else if (m.winner === 'evil') bucket.evilWins += 1
    scriptBuckets.set(key, bucket)
  }

  const topScripts = Array.from(scriptBuckets.values())
    .sort((a, b) => b.count - a.count || a.scriptName.localeCompare(b.scriptName))
    .slice(0, 6)

  return {
    totalMatches,
    goodWins,
    evilWins,
    otherCount,
    totalPlayers,
    topScripts,
  }
}

export type SocialErrorResult = {
  ok: false
  status: number
  code?: 'NOT_FOUND' | 'PROFILE_PRIVATE' | 'LOGIN_REQUIRED' | 'REVOKED' | 'EXPIRED'
  error: string
}

export type GetProfileResult =
  | {
      ok: true
      profile: {
        handle: string
        displayName: string
        folioTitle: string
        bio: string
        avatarUrl: string | null
        profileVisibility: ProfileVisibility
        groupBadge: UserGroupBadge | null
        showStatsOnProfile: boolean
        createdAt: string
      }
      isOwner: boolean
      isBookmarked: boolean
      stats: PublicProfileStats | null
      ownerTotals?: {
        totalMatches: number
        publicMatches: number
        totalScripts: number
        publicScripts: number
      }
      matches: PublicProfileMatchSummary[]
      scripts: PublicProfileScriptSummary[]
    }
  | SocialErrorResult

export type GetProfileMatchResult =
  | { ok: true; author: PublicProfileAuthor; match: Record<string, unknown> }
  | SocialErrorResult

export type GetProfileScriptResult =
  | { ok: true; author: PublicProfileAuthor; script: Record<string, unknown> }
  | SocialErrorResult

export type PublicShareResult =
  | {
      ok: true
      locked: true
      share: PublicShareMeta
    }
  | {
      ok: true
      locked: false
      share: PublicShareMeta
      match?: Record<string, unknown>
      script?: Record<string, unknown>
    }
  | SocialErrorResult

export interface SocialStore {
  searchProfiles: (params: {
    q?: string
    limit?: number
    viewerUserId: string | null
  }) => ProfileSearchItem[]
  listPublicMatches: (query: PublicMatchesFeedQuery) => PublicMatchesFeedResult
  listPublicStorytellerFolios: (
    viewerUserId: string,
    query: PublicStorytellersFeedQuery,
  ) => PublicStorytellersFeedResponse
  listMyMatchesVisibility: (userId: string) => MyMatchVisibilityItem[]
  getPublicTeaser: (nowMs?: number) => PublicPlazaTeaserPayload
  getProfile: (
    handle: string,
    viewerUserId: string | null,
    nowIso?: string,
  ) => GetProfileResult
  getProfileMatch: (
    handle: string,
    clientId: string,
    viewerUserId: string | null,
  ) => GetProfileMatchResult
  getProfileScript: (
    handle: string,
    clientId: string,
    viewerUserId: string | null,
  ) => GetProfileScriptResult
  listBookmarks: (userId: string) => Array<ProfileSearchItem & { createdAt: string }>
  addBookmark: (
    userId: string,
    handle: string,
    nowIso?: string,
  ) => { ok: true; handle: string; isBookmarked: true } | SocialErrorResult
  removeBookmark: (userId: string, handle: string) => { ok: true; handle: string; isBookmarked: false }
  updateItemVisibility: (
    userId: string,
    kind: ShareKind,
    clientId: string,
    visibility: ItemVisibility,
  ) => { ok: true; kind: ShareKind; clientId: string; visibility: ItemVisibility } | SocialErrorResult
  batchUpdateVisibility: (
    userId: string,
    kind: ShareKind,
    visibility: 'public' | 'private',
  ) => { ok: true; kind: ShareKind; visibility: 'public' | 'private'; updatedCount: number } | SocialErrorResult
  getShareOgInfo: (
    slug: string,
    nowIso?: string,
  ) => {
    slug: string
    kind: ShareKind
    title: string | null
    scriptName: string
    scriptVersion: string | null
    hasPasscode: boolean
    authorDisplayName: string | null
    playerCount: number | null
    winner: string | null
  } | null
  getProfileOgInfo: (handle: string) => {
    handle: string
    displayName: string
    bio: string
    publicMatchCount: number
    publicScriptCount: number
  } | null
  listShares: (
    userId: string,
    filter?: { kind?: ShareKind; clientId?: string },
  ) => OwnerShareItem[]
  createShare: (
    user: Pick<AuthUser, 'id'>,
    input: ValidCreateShareInput,
    nowIso?: string,
  ) => { ok: true; share: OwnerShareItem } | SocialErrorResult
  updateShare: (
    userId: string,
    slug: string,
    patch: ValidUpdateShareInput,
    nowIso?: string,
  ) => { ok: true; share: OwnerShareItem } | SocialErrorResult
  deleteShare: (userId: string, slug: string) => boolean
  getPublicShare: (slug: string, nowIso?: string) => PublicShareResult
  verifySharePasscode: (slug: string, passcode: string, nowIso?: string) => PublicShareResult
  invalidatePublicCache: () => void
  flushViewCounts: () => void
}

interface CachedStorytellerFolioBase extends Omit<PublicStorytellerFolioItem, 'isBookmarked'> {
  authorId: string
}

/** SQLite repository for Phase 3 opted-in profiles, bookmarks, visibility, and share links. */
export function createSocialStore(
  db: DatabaseSync,
  options?: SocialStoreOptions,
): SocialStore {
  const resolveAvatarUrl = options?.resolveAvatarUrl ?? (() => null)
  const TEASER_TTL_MS = 3 * 60 * 1000
  const PUBLIC_CACHE_TTL_MS = 30 * 1000
  const MAX_CACHED_MATCH_PAGES = 10
  const VIEW_COUNT_FLUSH_INTERVAL_MS = 30 * 1000
  const VIEW_COUNT_FLUSH_THRESHOLD = 20

  let teaserCache: { expiresAt: number; payload: PublicPlazaTeaserPayload } | null = null
  const defaultMatchesPageCache = new Map<
    string,
    { expiresAt: number; payload: PublicMatchesFeedResult }
  >()
  let defaultTimelineBucketsCache: {
    expiresAt: number
    buckets: PublicMatchesFeedResult['timelineBuckets']
  } | null = null
  let defaultAvailableScriptsCache: {
    expiresAt: number
    scripts: PublicMatchesFeedResult['availableScripts']
  } | null = null
  let defaultStorytellersCache: {
    expiresAt: number
    folios: CachedStorytellerFolioBase[]
    totalMatchingMatches: number
    availableScripts: Array<{ scriptName: string; count: number }>
  } | null = null

  const pendingViewCounts = new Map<string, number>()
  let pendingViewTotal = 0
  let viewCountFlushTimer: ReturnType<typeof setTimeout> | null = null

  function invalidatePublicCache(): void {
    teaserCache = null
    defaultMatchesPageCache.clear()
    defaultTimelineBucketsCache = null
    defaultAvailableScriptsCache = null
    defaultStorytellersCache = null
  }

  const findUserByHandleStmt = db.prepare(`
    SELECT u.id, u.handle, u.display_name, u.folio_title, u.bio, u.avatar_key, u.profile_visibility,
           u.show_stats_on_profile, u.status, u.created_at, u.updated_at,
           g.allow_public_profile,
           g.name AS group_name,
           g.show_badge AS group_show_badge,
           g.badge_tone AS group_badge_tone
    FROM users u
    JOIN user_groups g ON g.id = u.group_id
    WHERE u.handle = ?
  `)
  const findUserShareQuotaStmt = db.prepare(`
    SELECT g.quota_shares
    FROM users u
    JOIN user_groups g ON g.id = u.group_id
    WHERE u.id = ?
  `)
  const checkBookmarkStmt = db.prepare(
    'SELECT 1 AS hit FROM user_bookmarks WHERE user_id = ? AND target_user_id = ?',
  )
  const listViewerBookmarkIdsStmt = db.prepare(
    'SELECT target_user_id FROM user_bookmarks WHERE user_id = ?',
  )
  const upsertSnapshotStmt = db.prepare(`
    INSERT OR IGNORE INTO script_snapshots (
      content_hash, script_name, script_version, snapshot_json, byte_size, created_at
    ) VALUES (?, ?, ?, ?, ?, ?)
  `)
  const countActiveSharesStmt = db.prepare(`
    SELECT COUNT(*) AS cnt
    FROM shares
    WHERE user_id = ?
      AND revoked_at IS NULL
      AND (expires_at IS NULL OR expires_at > ?)
  `)
  const findShareBySlugStmt = db.prepare('SELECT * FROM shares WHERE slug = ?')
  const findPublicShareStmt = db.prepare(`
    SELECT sh.*,
           ss.snapshot_json,
           u.handle AS author_handle,
           u.display_name AS author_display_name,
           u.folio_title AS author_folio_title,
           u.avatar_key AS author_avatar_key,
           u.profile_visibility AS author_profile_visibility,
           g.allow_public_profile AS author_allow_public_profile,
           g.name AS author_group_name,
           g.show_badge AS author_group_show_badge,
           g.badge_tone AS author_group_badge_tone
    FROM shares sh
    JOIN script_snapshots ss ON ss.content_hash = sh.script_hash
    JOIN users u ON u.id = sh.user_id
    JOIN user_groups g ON g.id = u.group_id
    WHERE sh.slug = ?
  `)
  const addShareViewStmt = db.prepare(
    'UPDATE shares SET view_count = view_count + ? WHERE id = ?',
  )

  function flushViewCounts(): void {
    if (viewCountFlushTimer !== null) {
      clearTimeout(viewCountFlushTimer)
      viewCountFlushTimer = null
    }
    if (pendingViewCounts.size === 0) {
      pendingViewTotal = 0
      return
    }
    const entries = Array.from(pendingViewCounts.entries())
    pendingViewCounts.clear()
    pendingViewTotal = 0
    try {
      runInImmediateTx(db, () => {
        for (const [shareId, delta] of entries) {
          if (delta > 0) {
            addShareViewStmt.run(delta, shareId)
          }
        }
      })
    } catch {
      // Ignore flush errors if database is already closed during shutdown
    }
  }

  function bufferShareView(shareId: string): void {
    pendingViewCounts.set(shareId, (pendingViewCounts.get(shareId) ?? 0) + 1)
    pendingViewTotal += 1
    if (pendingViewTotal >= VIEW_COUNT_FLUSH_THRESHOLD) {
      flushViewCounts()
      return
    }
    if (viewCountFlushTimer === null) {
      viewCountFlushTimer = setTimeout(() => {
        viewCountFlushTimer = null
        flushViewCounts()
      }, VIEW_COUNT_FLUSH_INTERVAL_MS)
      if (typeof viewCountFlushTimer.unref === 'function') {
        viewCountFlushTimer.unref()
      }
    }
  }

  function checkProfileAccess(
    handle: string,
    viewerUserId: string | null,
  ): { ok: true; user: ProfileUserRow; isOwner: boolean } | SocialErrorResult {
    const cleanHandle = handle.trim().toLowerCase()
    const row = findUserByHandleStmt.get(cleanHandle) as ProfileUserRow | undefined
    if (!row || row.status !== 'active') {
      return { ok: false, status: 404, code: 'NOT_FOUND', error: '未找到该说书人' }
    }
    const isOwner = viewerUserId !== null && viewerUserId === row.id
    if (!isOwner && (row.profile_visibility === 'private' || row.allow_public_profile !== 1)) {
      return {
        ok: false,
        status: 403,
        code: 'PROFILE_PRIVATE',
        error: '该说书人未公开个人主页',
      }
    }
    if (!isOwner && row.profile_visibility === 'logged_in' && !viewerUserId) {
      return {
        ok: false,
        status: 401,
        code: 'LOGIN_REQUIRED',
        error: '登录后可查看该说书人主页',
      }
    }
    return { ok: true, user: row, isOwner }
  }

  function mapPublicShareMeta(row: PublicShareJoinRow, viewCountOverride?: number): PublicShareMeta {
    return {
      slug: row.slug,
      kind: row.kind as ShareKind,
      title: row.title,
      scriptName: row.script_name,
      scriptVersion: row.script_version,
      hasPasscode: Boolean(row.passcode_hash),
      defaultBlind: row.default_blind === 1,
      allowImport: row.allow_import === 1,
      viewCount:
        viewCountOverride ??
        ((Number(row.view_count) || 0) + (pendingViewCounts.get(row.id) ?? 0)),
      expiresAt: row.expires_at,
      createdAt: row.created_at,
      author: {
        handle: row.author_handle,
        displayName: row.author_display_name,
        folioTitle: row.author_folio_title ?? '',
        avatarUrl: resolveAvatarUrl(row.author_avatar_key),
        profileVisibility:
          row.author_allow_public_profile === 1
            ? (row.author_profile_visibility as ProfileVisibility)
            : 'private',
        groupBadge: mapSocialGroupBadge(
          row.author_group_show_badge,
          row.author_group_name,
          row.author_group_badge_tone,
        ),
      },
    }
  }

  return {
    searchProfiles(params) {
      const limit = Math.max(1, Math.min(MAX_SEARCH_LIMIT, Math.floor(params.limit ?? DEFAULT_SEARCH_LIMIT)))
      const q = (params.q ?? '').trim().toLowerCase()
      const viewerId = params.viewerUserId

      const whereParts = ["u.status = 'active'", 'g.allow_public_profile = 1']
      const sqlParams: SQLInputValue[] = [viewerId ?? '']

      if (viewerId) {
        whereParts.push("u.profile_visibility IN ('public', 'logged_in')")
      } else {
        whereParts.push("u.profile_visibility = 'public'")
      }
      if (q) {
        const like = `%${escapeLikePattern(q)}%`
        whereParts.push(
          "(LOWER(u.handle) LIKE ? ESCAPE '\\' OR LOWER(u.display_name) LIKE ? ESCAPE '\\')",
        )
        sqlParams.push(like, like)
      }
      sqlParams.push(limit)

      const rows = db
        .prepare(`
          SELECT u.id, u.handle, u.display_name, u.folio_title, u.bio, u.avatar_key, u.profile_visibility,
                 u.show_stats_on_profile, u.status, u.created_at, u.updated_at,
                 g.allow_public_profile,
                 g.name AS group_name,
                 g.show_badge AS group_show_badge,
                 g.badge_tone AS group_badge_tone,
                 (SELECT COUNT(*) FROM user_matches m WHERE m.user_id = u.id AND m.deleted_at IS NULL AND m.visibility = 'public') AS public_match_count,
                 (SELECT COUNT(*) FROM user_scripts sc WHERE sc.user_id = u.id AND sc.deleted_at IS NULL AND sc.visibility = 'public') AS public_script_count,
                 CASE WHEN EXISTS (
                   SELECT 1 FROM user_bookmarks b WHERE b.user_id = ? AND b.target_user_id = u.id
                 ) THEN 1 ELSE 0 END AS is_bookmarked
          FROM users u
          JOIN user_groups g ON g.id = u.group_id
          WHERE ${whereParts.join(' AND ')}
          ORDER BY u.updated_at DESC, u.created_at DESC
          LIMIT ?
        `)
        .all(...sqlParams) as unknown as SearchUserRow[]

      return rows.map((row) => ({
        handle: row.handle,
        displayName: row.display_name,
        folioTitle: row.folio_title ?? '',
        bio: row.bio,
        avatarUrl: resolveAvatarUrl(row.avatar_key),
        profileVisibility: row.profile_visibility as ProfileVisibility,
        groupBadge: mapSocialGroupBadge(
          row.group_show_badge,
          row.group_name,
          row.group_badge_tone,
        ),
        publicMatchCount: Number(row.public_match_count) || 0,
        publicScriptCount: Number(row.public_script_count) || 0,
        isBookmarked: viewerId !== null && row.is_bookmarked === 1,
      }))
    },

    listPublicMatches(query) {
      const nowMs = Date.now()
      const baseWhere = [
        'm.deleted_at IS NULL',
        "m.visibility = 'public'",
        'm.is_sample = 0',
        "u.status = 'active'",
        'g.allow_public_profile = 1',
        "u.profile_visibility IN ('public', 'logged_in')",
      ]
      const normalizedHandle = query.handle
        ? query.handle.trim().replace(/^@+/, '').trim().toLowerCase()
        : ''
      const cleanDate =
        typeof query.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(query.date.trim())
          ? query.date.trim()
          : ''
      const isUnfilteredBase =
        !normalizedHandle && !query.q && !query.scriptName && !query.winner
      const isDefaultUnfilteredPage = isUnfilteredBase && !cleanDate
      const pageCacheKey = `${query.page}:${query.pageSize}`

      if (isDefaultUnfilteredPage) {
        const cachedPage = defaultMatchesPageCache.get(pageCacheKey)
        if (cachedPage && cachedPage.expiresAt > nowMs) {
          return cachedPage.payload
        }
      }

      const bucketWhereParts = [...baseWhere]
      const bucketParams: SQLInputValue[] = []

      if (normalizedHandle) {
        bucketWhereParts.push('u.handle = ?')
        bucketParams.push(normalizedHandle)
      }
      if (query.q) {
        const like = `%${escapeLikePattern(query.q.toLowerCase())}%`
        bucketWhereParts.push(
          "(LOWER(COALESCE(m.title, '')) LIKE ? ESCAPE '\\' OR LOWER(m.script_name) LIKE ? ESCAPE '\\' OR LOWER(u.handle) LIKE ? ESCAPE '\\' OR LOWER(u.display_name) LIKE ? ESCAPE '\\')",
        )
        bucketParams.push(like, like, like, like)
      }
      if (query.scriptName) {
        bucketWhereParts.push('m.script_name = ?')
        bucketParams.push(query.scriptName)
      }
      if (query.winner === 'good') {
        bucketWhereParts.push("m.winner = 'good'")
      } else if (query.winner === 'evil') {
        bucketWhereParts.push("m.winner = 'evil'")
      } else if (query.winner === 'ongoing') {
        bucketWhereParts.push("(m.winner IS NULL OR m.winner NOT IN ('good', 'evil'))")
      }

      let timelineBuckets: PublicMatchesFeedResult['timelineBuckets']
      if (
        isUnfilteredBase &&
        defaultTimelineBucketsCache &&
        defaultTimelineBucketsCache.expiresAt > nowMs
      ) {
        timelineBuckets = defaultTimelineBucketsCache.buckets
      } else {
        const bucketWhereSql = bucketWhereParts.join(' AND ')
        const bucketRows = db
          .prepare(`
            SELECT SUBSTR(m.client_updated_at, 1, 10) AS day_date,
                   COUNT(*) AS cnt,
                   SUM(CASE WHEN m.winner = 'good' THEN 1 ELSE 0 END) AS good_wins,
                   SUM(CASE WHEN m.winner = 'evil' THEN 1 ELSE 0 END) AS evil_wins,
                   SUM(CASE WHEN m.winner IS NULL OR m.winner NOT IN ('good', 'evil') THEN 1 ELSE 0 END) AS other_count
            FROM user_matches m
            JOIN users u ON u.id = m.user_id
            JOIN user_groups g ON g.id = u.group_id
            WHERE ${bucketWhereSql}
              AND LENGTH(m.client_updated_at) >= 10
            GROUP BY day_date
            ORDER BY day_date DESC
            LIMIT 90
          `)
          .all(...bucketParams) as unknown as Array<{
          day_date: string
          cnt: number
          good_wins: number
          evil_wins: number
          other_count: number
        }>
        timelineBuckets = bucketRows.map((b) => ({
          date: b.day_date,
          count: Number(b.cnt) || 0,
          goodWins: Number(b.good_wins) || 0,
          evilWins: Number(b.evil_wins) || 0,
          otherCount: Number(b.other_count) || 0,
        }))
        if (isUnfilteredBase) {
          defaultTimelineBucketsCache = {
            expiresAt: nowMs + PUBLIC_CACHE_TTL_MS,
            buckets: timelineBuckets,
          }
        }
      }

      const whereParts = [...bucketWhereParts]
      const params: SQLInputValue[] = [...bucketParams]
      if (cleanDate) {
        const parsedDay = new Date(`${cleanDate}T00:00:00.000Z`)
        if (
          Number.isFinite(parsedDay.getTime()) &&
          parsedDay.toISOString().slice(0, 10) === cleanDate
        ) {
          parsedDay.setUTCDate(parsedDay.getUTCDate() + 1)
          const nextDay = parsedDay.toISOString().slice(0, 10)
          whereParts.push('m.client_updated_at >= ? AND m.client_updated_at < ?')
          params.push(cleanDate, nextDay)
        } else {
          whereParts.push('1 = 0')
        }
      }

      const whereSql = whereParts.join(' AND ')
      const countRow = db
        .prepare(`
          SELECT COUNT(*) AS cnt
          FROM user_matches m
          JOIN users u ON u.id = m.user_id
          JOIN user_groups g ON g.id = u.group_id
          WHERE ${whereSql}
        `)
        .get(...params) as { cnt: number }
      const total = Number(countRow.cnt) || 0
      const offset = (query.page - 1) * query.pageSize

      const rows = db
        .prepare(`
          SELECT m.client_id, m.title, m.script_name, m.script_version,
                 m.player_count, m.event_count, m.winner,
                 m.client_created_at, m.client_updated_at,
                 u.handle AS author_handle,
                 u.display_name AS author_display_name,
                 u.avatar_key AS author_avatar_key,
                 g.name AS author_group_name,
                 g.show_badge AS author_group_show_badge,
                 g.badge_tone AS author_group_badge_tone
          FROM user_matches m
          JOIN users u ON u.id = m.user_id
          JOIN user_groups g ON g.id = u.group_id
          WHERE ${whereSql}
          ORDER BY m.client_updated_at DESC, m.server_updated_at DESC
          LIMIT ? OFFSET ?
        `)
        .all(...params, query.pageSize, offset) as unknown as Array<{
        client_id: string
        title: string | null
        script_name: string
        script_version: string | null
        player_count: number
        event_count: number
        winner: string | null
        client_created_at: string
        client_updated_at: string
        author_handle: string
        author_display_name: string
        author_avatar_key: string | null
        author_group_name: string
        author_group_show_badge: number
        author_group_badge_tone: string
      }>

      let availableScripts: PublicMatchesFeedResult['availableScripts']
      if (
        !normalizedHandle &&
        defaultAvailableScriptsCache &&
        defaultAvailableScriptsCache.expiresAt > nowMs
      ) {
        availableScripts = defaultAvailableScriptsCache.scripts
      } else {
        const scriptWhere = [...baseWhere]
        const scriptParams: SQLInputValue[] = []
        if (normalizedHandle) {
          scriptWhere.push('u.handle = ?')
          scriptParams.push(normalizedHandle)
        }

        const scriptRows = db
          .prepare(`
            SELECT m.script_name, COUNT(*) AS cnt
            FROM user_matches m
            JOIN users u ON u.id = m.user_id
            JOIN user_groups g ON g.id = u.group_id
            WHERE ${scriptWhere.join(' AND ')}
            GROUP BY m.script_name
            ORDER BY cnt DESC, m.script_name ASC
            LIMIT 50
          `)
          .all(...scriptParams) as unknown as Array<{ script_name: string; cnt: number }>

        availableScripts = scriptRows.map((r) => ({
          scriptName: r.script_name,
          count: Number(r.cnt) || 0,
        }))
        if (!normalizedHandle) {
          defaultAvailableScriptsCache = {
            expiresAt: nowMs + PUBLIC_CACHE_TTL_MS,
            scripts: availableScripts,
          }
        }
      }

      const payload: PublicMatchesFeedResult = {
        items: rows.map((row) => ({
          clientId: row.client_id,
          title: row.title,
          scriptName: row.script_name,
          scriptVersion: row.script_version,
          playerCount: Number(row.player_count) || 0,
          eventCount: Number(row.event_count) || 0,
          winner: row.winner,
          createdAt: row.client_created_at,
          updatedAt: row.client_updated_at,
          author: {
            handle: row.author_handle,
            displayName: row.author_display_name,
            avatarUrl: resolveAvatarUrl(row.author_avatar_key),
            groupBadge: mapSocialGroupBadge(
              row.author_group_show_badge,
              row.author_group_name,
              row.author_group_badge_tone,
            ),
          },
        })),
        total,
        page: query.page,
        pageSize: query.pageSize,
        availableScripts,
        timelineBuckets,
      }

      if (isDefaultUnfilteredPage) {
        if (defaultMatchesPageCache.size >= MAX_CACHED_MATCH_PAGES) {
          const oldestKey = defaultMatchesPageCache.keys().next().value
          if (oldestKey !== undefined) defaultMatchesPageCache.delete(oldestKey)
        }
        defaultMatchesPageCache.set(pageCacheKey, {
          expiresAt: nowMs + PUBLIC_CACHE_TTL_MS,
          payload,
        })
      }

      return payload
    },

    listPublicStorytellerFolios(viewerUserId, query) {
      const nowMs = Date.now()
      const baseWhere = [
        'm.deleted_at IS NULL',
        "m.visibility = 'public'",
        'm.is_sample = 0',
        "u.status = 'active'",
        'g.allow_public_profile = 1',
        "u.profile_visibility IN ('public', 'logged_in')",
      ]

      const viewerBookmarkRows = listViewerBookmarkIdsStmt.all(viewerUserId) as unknown as Array<{
        target_user_id: string
      }>
      const bookmarkedIds = new Set(viewerBookmarkRows.map((r) => r.target_user_id))

      const isUnfilteredBase = !query.q && !query.scriptName && !query.winner

      const sortFolioItems = (list: PublicStorytellerFolioItem[]) =>
        list.sort((a, b) => {
          if (a.isBookmarked !== b.isBookmarked) return a.isBookmarked ? -1 : 1
          if (a.latestUpdatedAt !== b.latestUpdatedAt) {
            return b.latestUpdatedAt > a.latestUpdatedAt ? 1 : -1
          }
          if (a.matchingMatchCount !== b.matchingMatchCount) {
            return b.matchingMatchCount - a.matchingMatchCount
          }
          return a.handle.localeCompare(b.handle)
        })

      if (isUnfilteredBase) {
        if (!defaultStorytellersCache || defaultStorytellersCache.expiresAt <= nowMs) {
          const rows = db
            .prepare(`
              SELECT m.client_id, m.title, m.script_name, m.script_version,
                     m.player_count, m.event_count, m.winner,
                     m.client_updated_at,
                     u.id AS author_id,
                     u.handle AS author_handle,
                     u.display_name AS author_display_name,
                     u.folio_title AS author_folio_title,
                     u.bio AS author_bio,
                     u.avatar_key AS author_avatar_key,
                     g.name AS author_group_name,
                     g.show_badge AS author_group_show_badge,
                     g.badge_tone AS author_group_badge_tone
              FROM user_matches m
              JOIN users u ON u.id = m.user_id
              JOIN user_groups g ON g.id = u.group_id
              WHERE ${baseWhere.join(' AND ')}
              ORDER BY m.client_updated_at DESC, m.server_updated_at DESC
            `)
            .all() as unknown as Array<{
            client_id: string
            title: string | null
            script_name: string
            script_version: string | null
            player_count: number
            event_count: number
            winner: string | null
            client_updated_at: string
            author_id: string
            author_handle: string
            author_display_name: string
            author_folio_title: string
            author_bio: string
            author_avatar_key: string | null
            author_group_name: string
            author_group_show_badge: number
            author_group_badge_tone: string
          }>

          const folioAccMap = new Map<
            string,
            {
              authorId: string
              handle: string
              displayName: string
              folioTitle: string
              bio: string
              avatarUrl: string | null
              groupBadge: UserGroupBadge | null
              matchingMatchCount: number
              goodWins: number
              evilWins: number
              otherCount: number
              latestUpdatedAt: string
              scriptCounts: Map<string, number>
              previewMatches: PublicStorytellerFolioPreviewMatch[]
            }
          >()
          const globalScriptCounts = new Map<string, number>()

          for (const row of rows) {
            let acc = folioAccMap.get(row.author_id)
            if (!acc) {
              acc = {
                authorId: row.author_id,
                handle: row.author_handle,
                displayName: row.author_display_name,
                folioTitle: row.author_folio_title ?? '',
                bio: row.author_bio,
                avatarUrl: resolveAvatarUrl(row.author_avatar_key),
                groupBadge: mapSocialGroupBadge(
                  row.author_group_show_badge,
                  row.author_group_name,
                  row.author_group_badge_tone,
                ),
                matchingMatchCount: 0,
                goodWins: 0,
                evilWins: 0,
                otherCount: 0,
                latestUpdatedAt: row.client_updated_at,
                scriptCounts: new Map(),
                previewMatches: [],
              }
              folioAccMap.set(row.author_id, acc)
            }

            acc.matchingMatchCount += 1
            if (row.client_updated_at > acc.latestUpdatedAt) {
              acc.latestUpdatedAt = row.client_updated_at
            }
            if (row.winner === 'good') {
              acc.goodWins += 1
            } else if (row.winner === 'evil') {
              acc.evilWins += 1
            } else {
              acc.otherCount += 1
            }

            const scriptKey = row.script_name || '未命名剧本'
            acc.scriptCounts.set(scriptKey, (acc.scriptCounts.get(scriptKey) ?? 0) + 1)
            globalScriptCounts.set(
              row.script_name,
              (globalScriptCounts.get(row.script_name) ?? 0) + 1,
            )

            if (acc.previewMatches.length < 3) {
              acc.previewMatches.push({
                clientId: row.client_id,
                title: row.title,
                scriptName: row.script_name,
                scriptVersion: row.script_version,
                playerCount: Number(row.player_count) || 0,
                eventCount: Number(row.event_count) || 0,
                winner: normalizeFolioWinner(row.winner),
                updatedAt: row.client_updated_at,
              })
            }
          }

          const folios: CachedStorytellerFolioBase[] = Array.from(folioAccMap.values()).map(
            (acc) => ({
              authorId: acc.authorId,
              handle: acc.handle,
              displayName: acc.displayName,
              folioTitle: acc.folioTitle,
              bio: acc.bio,
              avatarUrl: acc.avatarUrl,
              groupBadge: acc.groupBadge,
              publicMatchCount: acc.matchingMatchCount,
              matchingMatchCount: acc.matchingMatchCount,
              goodWins: acc.goodWins,
              evilWins: acc.evilWins,
              otherCount: acc.otherCount,
              latestUpdatedAt: acc.latestUpdatedAt,
              topScripts: Array.from(acc.scriptCounts.entries())
                .map(([scriptName, count]) => ({ scriptName, count }))
                .sort((a, b) => b.count - a.count || a.scriptName.localeCompare(b.scriptName))
                .slice(0, 3),
              previewMatches: acc.previewMatches,
            }),
          )

          const availableScripts = Array.from(globalScriptCounts.entries())
            .map(([scriptName, count]) => ({ scriptName, count }))
            .sort(
              (a, b) =>
                b.count - a.count ||
                (a.scriptName < b.scriptName ? -1 : a.scriptName > b.scriptName ? 1 : 0),
            )
            .slice(0, 50)

          defaultStorytellersCache = {
            expiresAt: nowMs + PUBLIC_CACHE_TTL_MS,
            folios,
            totalMatchingMatches: rows.length,
            availableScripts,
          }
          defaultAvailableScriptsCache = {
            expiresAt: nowMs + PUBLIC_CACHE_TTL_MS,
            scripts: availableScripts,
          }
        }

        const items: PublicStorytellerFolioItem[] = []
        let totalMatchingMatches = 0
        for (const base of defaultStorytellersCache.folios) {
          const isBookmarked = bookmarkedIds.has(base.authorId)
          if (query.bookmarkedOnly && !isBookmarked) continue
          const { authorId: _authorId, ...rest } = base
          items.push({ ...rest, isBookmarked })
          totalMatchingMatches += base.matchingMatchCount
        }
        sortFolioItems(items)

        return {
          items,
          totalStorytellers: items.length,
          totalMatchingMatches: query.bookmarkedOnly
            ? totalMatchingMatches
            : defaultStorytellersCache.totalMatchingMatches,
          availableScripts: defaultStorytellersCache.availableScripts,
        }
      }

      const getAvailableScripts = (): Array<{ scriptName: string; count: number }> => {
        if (defaultAvailableScriptsCache && defaultAvailableScriptsCache.expiresAt > nowMs) {
          return defaultAvailableScriptsCache.scripts
        }
        const scriptRows = db
          .prepare(`
            SELECT m.script_name, COUNT(*) AS cnt
            FROM user_matches m
            JOIN users u ON u.id = m.user_id
            JOIN user_groups g ON g.id = u.group_id
            WHERE ${baseWhere.join(' AND ')}
            GROUP BY m.script_name
            ORDER BY cnt DESC, m.script_name ASC
            LIMIT 50
          `)
          .all() as unknown as Array<{ script_name: string; cnt: number }>
        const scripts = scriptRows.map((r) => ({
          scriptName: r.script_name,
          count: Number(r.cnt) || 0,
        }))
        defaultAvailableScriptsCache = {
          expiresAt: nowMs + PUBLIC_CACHE_TTL_MS,
          scripts,
        }
        return scripts
      }

      if (query.bookmarkedOnly && bookmarkedIds.size === 0) {
        return {
          items: [],
          totalStorytellers: 0,
          totalMatchingMatches: 0,
          availableScripts: getAvailableScripts(),
        }
      }

      const whereParts = [...baseWhere]
      const params: SQLInputValue[] = []
      let bookmarkJoinSql = ''

      if (query.bookmarkedOnly) {
        bookmarkJoinSql = 'JOIN user_bookmarks b ON b.user_id = ? AND b.target_user_id = u.id'
        params.push(viewerUserId)
      }
      if (query.q) {
        const like = `%${escapeLikePattern(query.q.toLowerCase())}%`
        whereParts.push(
          "(LOWER(COALESCE(m.title, '')) LIKE ? ESCAPE '\\' OR LOWER(m.script_name) LIKE ? ESCAPE '\\' OR LOWER(u.handle) LIKE ? ESCAPE '\\' OR LOWER(u.display_name) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(u.folio_title, '')) LIKE ? ESCAPE '\\')",
        )
        params.push(like, like, like, like, like)
      }
      if (query.scriptName) {
        whereParts.push('m.script_name = ?')
        params.push(query.scriptName)
      }
      if (query.winner === 'good') {
        whereParts.push("m.winner = 'good'")
      } else if (query.winner === 'evil') {
        whereParts.push("m.winner = 'evil'")
      } else if (query.winner === 'ongoing') {
        whereParts.push("(m.winner IS NULL OR m.winner NOT IN ('good', 'evil'))")
      }

      const rows = db
        .prepare(`
          SELECT m.client_id, m.title, m.script_name, m.script_version,
                 m.player_count, m.event_count, m.winner,
                 m.client_updated_at,
                 u.id AS author_id,
                 u.handle AS author_handle,
                 u.display_name AS author_display_name,
                 u.folio_title AS author_folio_title,
                 u.bio AS author_bio,
                 u.avatar_key AS author_avatar_key,
                 g.name AS author_group_name,
                 g.show_badge AS author_group_show_badge,
                 g.badge_tone AS author_group_badge_tone
          FROM user_matches m
          JOIN users u ON u.id = m.user_id
          JOIN user_groups g ON g.id = u.group_id
          ${bookmarkJoinSql}
          WHERE ${whereParts.join(' AND ')}
          ORDER BY m.client_updated_at DESC, m.server_updated_at DESC
        `)
        .all(...params) as unknown as Array<{
        client_id: string
        title: string | null
        script_name: string
        script_version: string | null
        player_count: number
        event_count: number
        winner: string | null
        client_updated_at: string
        author_id: string
        author_handle: string
        author_display_name: string
        author_folio_title: string
        author_bio: string
        author_avatar_key: string | null
        author_group_name: string
        author_group_show_badge: number
        author_group_badge_tone: string
      }>

      const publicCountsByUserId = new Map<string, number>()
      if (rows.length > 0) {
        const authorIds = Array.from(new Set(rows.map((r) => r.author_id)))
        const placeholders = authorIds.map(() => '?').join(', ')
        const countRows = db
          .prepare(`
            SELECT m.user_id, COUNT(*) AS cnt
            FROM user_matches m
            WHERE m.user_id IN (${placeholders})
              AND m.deleted_at IS NULL
              AND m.visibility = 'public'
              AND m.is_sample = 0
            GROUP BY m.user_id
          `)
          .all(...authorIds) as unknown as Array<{ user_id: string; cnt: number }>
        for (const cr of countRows) {
          publicCountsByUserId.set(cr.user_id, Number(cr.cnt) || 0)
        }
      }

      const folioMap = new Map<
        string,
        {
          handle: string
          displayName: string
          folioTitle: string
          bio: string
          avatarUrl: string | null
          groupBadge: UserGroupBadge | null
          isBookmarked: boolean
          publicMatchCount: number
          matchingMatchCount: number
          goodWins: number
          evilWins: number
          otherCount: number
          latestUpdatedAt: string
          scriptCounts: Map<string, number>
          previewMatches: PublicStorytellerFolioPreviewMatch[]
        }
      >()

      for (const row of rows) {
        let acc = folioMap.get(row.author_id)
        if (!acc) {
          acc = {
            handle: row.author_handle,
            displayName: row.author_display_name,
            folioTitle: row.author_folio_title ?? '',
            bio: row.author_bio,
            avatarUrl: resolveAvatarUrl(row.author_avatar_key),
            groupBadge: mapSocialGroupBadge(
              row.author_group_show_badge,
              row.author_group_name,
              row.author_group_badge_tone,
            ),
            isBookmarked: bookmarkedIds.has(row.author_id),
            publicMatchCount: publicCountsByUserId.get(row.author_id) ?? 0,
            matchingMatchCount: 0,
            goodWins: 0,
            evilWins: 0,
            otherCount: 0,
            latestUpdatedAt: row.client_updated_at,
            scriptCounts: new Map(),
            previewMatches: [],
          }
          folioMap.set(row.author_id, acc)
        }

        acc.matchingMatchCount += 1
        if (row.client_updated_at > acc.latestUpdatedAt) {
          acc.latestUpdatedAt = row.client_updated_at
        }
        if (row.winner === 'good') {
          acc.goodWins += 1
        } else if (row.winner === 'evil') {
          acc.evilWins += 1
        } else {
          acc.otherCount += 1
        }

        const scriptKey = row.script_name || '未命名剧本'
        acc.scriptCounts.set(scriptKey, (acc.scriptCounts.get(scriptKey) ?? 0) + 1)

        if (acc.previewMatches.length < 3) {
          acc.previewMatches.push({
            clientId: row.client_id,
            title: row.title,
            scriptName: row.script_name,
            scriptVersion: row.script_version,
            playerCount: Number(row.player_count) || 0,
            eventCount: Number(row.event_count) || 0,
            winner: normalizeFolioWinner(row.winner),
            updatedAt: row.client_updated_at,
          })
        }
      }

      const items: PublicStorytellerFolioItem[] = Array.from(folioMap.values())
        .filter((acc) => acc.matchingMatchCount >= 1)
        .map((acc) => ({
          handle: acc.handle,
          displayName: acc.displayName,
          folioTitle: acc.folioTitle,
          bio: acc.bio,
          avatarUrl: acc.avatarUrl,
          groupBadge: acc.groupBadge,
          isBookmarked: acc.isBookmarked,
          publicMatchCount: acc.publicMatchCount,
          matchingMatchCount: acc.matchingMatchCount,
          goodWins: acc.goodWins,
          evilWins: acc.evilWins,
          otherCount: acc.otherCount,
          latestUpdatedAt: acc.latestUpdatedAt,
          topScripts: Array.from(acc.scriptCounts.entries())
            .map(([scriptName, count]) => ({ scriptName, count }))
            .sort((a, b) => b.count - a.count || a.scriptName.localeCompare(b.scriptName))
            .slice(0, 3),
          previewMatches: acc.previewMatches,
        }))
      sortFolioItems(items)

      return {
        items,
        totalStorytellers: items.length,
        totalMatchingMatches: rows.length,
        availableScripts: getAvailableScripts(),
      }
    },

    getPublicTeaser(nowMs = Date.now()) {
      if (teaserCache && teaserCache.expiresAt > nowMs) {
        return teaserCache.payload
      }
      const baseConds = [
        "m.visibility = 'public'",
        'm.deleted_at IS NULL',
        'm.is_sample = 0',
        "u.status = 'active'",
        'g.allow_public_profile = 1',
        "u.profile_visibility = 'public'",
      ].join(' AND ')

      const totals = db
        .prepare(`
          SELECT COUNT(*) AS total_matches,
                 COUNT(DISTINCT m.user_id) AS total_storytellers
          FROM user_matches m
          JOIN users u ON u.id = m.user_id
          JOIN user_groups g ON g.id = u.group_id
          WHERE ${baseConds}
        `)
        .get() as { total_matches: number; total_storytellers: number }

      const topScriptRows = db
        .prepare(`
          SELECT m.script_name, COUNT(*) AS cnt
          FROM user_matches m
          JOIN users u ON u.id = m.user_id
          JOIN user_groups g ON g.id = u.group_id
          WHERE ${baseConds}
          GROUP BY m.script_name
          ORDER BY cnt DESC, m.script_name ASC
          LIMIT 5
        `)
        .all() as unknown as Array<{ script_name: string; cnt: number }>

      const topAuthorRows = db
        .prepare(`
          SELECT u.id AS user_id,
                 u.display_name,
                 u.folio_title,
                 g.show_badge AS group_show_badge,
                 g.badge_tone AS group_badge_tone,
                 COUNT(*) AS public_match_count,
                 MAX(m.client_updated_at) AS latest_updated_at
          FROM user_matches m
          JOIN users u ON u.id = m.user_id
          JOIN user_groups g ON g.id = u.group_id
          WHERE ${baseConds}
          GROUP BY u.id
          ORDER BY public_match_count DESC, latest_updated_at DESC
          LIMIT 3
        `)
        .all() as unknown as Array<{
        user_id: string
        display_name: string
        folio_title: string
        group_show_badge: number
        group_badge_tone: string
        public_match_count: number
        latest_updated_at: string
      }>

      const authorScriptStmt = db.prepare(`
        SELECT m.script_name, COUNT(*) AS cnt
        FROM user_matches m
        WHERE m.user_id = ?
          AND m.visibility = 'public'
          AND m.deleted_at IS NULL
          AND m.is_sample = 0
        GROUP BY m.script_name
        ORDER BY cnt DESC, m.script_name ASC
        LIMIT 3
      `)

      const featuredFolios: PublicPlazaTeaserFolioItem[] = topAuthorRows.map((row) => {
        const scripts = authorScriptStmt.all(row.user_id) as unknown as Array<{
          script_name: string
          cnt: number
        }>
        const seedKey = crypto
          .createHash('sha256')
          .update(`folio-teaser:${row.user_id}`, 'utf8')
          .digest('hex')
          .slice(0, 12)
        const groupBadgeTone =
          row.group_show_badge === 1
            ? (row.group_badge_tone as GroupBadgeTone)
            : null
        return {
          folioTitle: row.folio_title ?? '',
          displayName: row.display_name,
          publicMatchCount: Number(row.public_match_count) || 0,
          topScripts: scripts.map((s) => s.script_name),
          groupBadgeTone,
          seedKey,
        }
      })

      const payload: PublicPlazaTeaserPayload = {
        totalStorytellers: Number(totals.total_storytellers) || 0,
        totalPublicMatches: Number(totals.total_matches) || 0,
        topScripts: topScriptRows.map((r) => ({
          scriptName: r.script_name,
          count: Number(r.cnt) || 0,
        })),
        featuredFolios,
        generatedAt: new Date(nowMs).toISOString(),
      }
      teaserCache = { expiresAt: nowMs + TEASER_TTL_MS, payload }
      return payload
    },

    listMyMatchesVisibility(userId) {
      const rows = db
        .prepare(`
          SELECT client_id, title, script_name, script_version,
                 player_count, event_count, winner, is_sample, visibility,
                 client_created_at, client_updated_at
          FROM user_matches
          WHERE user_id = ? AND deleted_at IS NULL
          ORDER BY client_updated_at DESC, server_updated_at DESC
        `)
        .all(userId) as unknown as Array<{
        client_id: string
        title: string | null
        script_name: string
        script_version: string | null
        player_count: number
        event_count: number
        winner: string | null
        is_sample: number
        visibility: string
        client_created_at: string
        client_updated_at: string
      }>
      return rows.map((row) => ({
        clientId: row.client_id,
        title: row.title,
        scriptName: row.script_name,
        scriptVersion: row.script_version,
        playerCount: Number(row.player_count) || 0,
        eventCount: Number(row.event_count) || 0,
        winner: row.winner,
        isSample: row.is_sample === 1,
        visibility: row.visibility as ItemVisibility,
        createdAt: row.client_created_at,
        updatedAt: row.client_updated_at,
      }))
    },

    getProfile(handle, viewerUserId, nowIso = new Date().toISOString()) {
      const access = checkProfileAccess(handle, viewerUserId)
      if (!access.ok) return access
      const { user, isOwner } = access

      const isBookmarked =
        viewerUserId !== null && !isOwner
          ? Boolean(checkBookmarkStmt.get(viewerUserId, user.id))
          : false

      const matchRows = db
        .prepare(`
          SELECT m.client_id, m.title, m.script_name, m.script_version,
                 m.player_count, m.event_count, m.winner, m.is_sample,
                 m.client_created_at, m.client_updated_at,
                 (
                   SELECT sh.slug
                   FROM shares sh
                   WHERE sh.user_id = m.user_id
                     AND sh.kind = 'match'
                     AND sh.client_id = m.client_id
                     AND sh.revoked_at IS NULL
                     AND sh.passcode_hash IS NULL
                     AND (sh.expires_at IS NULL OR sh.expires_at > ?)
                   ORDER BY sh.created_at DESC
                   LIMIT 1
                 ) AS share_slug
          FROM user_matches m
          WHERE m.user_id = ? AND m.deleted_at IS NULL AND m.visibility = 'public'
          ORDER BY m.client_updated_at DESC
        `)
        .all(nowIso, user.id) as unknown as MatchListRow[]

      const scriptRows = db
        .prepare(`
          SELECT sc.client_id, sc.name, sc.script_version,
                 s.snapshot_json, sc.custom_role_actions_json, sc.client_updated_at
          FROM user_scripts sc
          JOIN script_snapshots s ON s.content_hash = sc.snapshot_hash
          WHERE sc.user_id = ? AND sc.deleted_at IS NULL AND sc.visibility = 'public'
          ORDER BY sc.client_updated_at DESC
        `)
        .all(user.id) as unknown as ScriptListRow[]

      const stats =
        user.show_stats_on_profile === 1 || isOwner ? computeProfileStats(matchRows) : null

      const ownerTotals = isOwner
        ? (() => {
            const counts = db
              .prepare(`
                SELECT
                  (SELECT COUNT(*) FROM user_matches WHERE user_id = ? AND deleted_at IS NULL) AS total_matches,
                  (SELECT COUNT(*) FROM user_matches WHERE user_id = ? AND deleted_at IS NULL AND visibility = 'public') AS public_matches,
                  (SELECT COUNT(*) FROM user_scripts WHERE user_id = ? AND deleted_at IS NULL) AS total_scripts,
                  (SELECT COUNT(*) FROM user_scripts WHERE user_id = ? AND deleted_at IS NULL AND visibility = 'public') AS public_scripts
              `)
              .get(user.id, user.id, user.id, user.id) as {
              total_matches: number
              public_matches: number
              total_scripts: number
              public_scripts: number
            }
            return {
              totalMatches: Number(counts.total_matches) || 0,
              publicMatches: Number(counts.public_matches) || 0,
              totalScripts: Number(counts.total_scripts) || 0,
              publicScripts: Number(counts.public_scripts) || 0,
            }
          })()
        : undefined

      return {
        ok: true,
        profile: {
          handle: user.handle,
          displayName: user.display_name,
          folioTitle: user.folio_title ?? '',
          bio: user.bio,
          avatarUrl: resolveAvatarUrl(user.avatar_key),
          profileVisibility: user.profile_visibility as ProfileVisibility,
          groupBadge: mapSocialGroupBadge(
            user.group_show_badge,
            user.group_name,
            user.group_badge_tone,
          ),
          showStatsOnProfile: user.show_stats_on_profile === 1,
          createdAt: user.created_at,
        },
        isOwner,
        isBookmarked,
        stats,
        ...(ownerTotals ? { ownerTotals } : {}),
        matches: matchRows.map((m) => ({
          clientId: m.client_id,
          title: m.title,
          scriptName: m.script_name,
          scriptVersion: m.script_version,
          playerCount: Number(m.player_count) || 0,
          eventCount: Number(m.event_count) || 0,
          winner: m.winner,
          updatedAt: m.client_updated_at,
          createdAt: m.client_created_at,
          shareSlug: m.share_slug ?? null,
        })),
        scripts: scriptRows.map((sc) => ({
          clientId: sc.client_id,
          name: sc.name,
          scriptVersion: sc.script_version,
          roleCount: countSnapshotRoles(sc.snapshot_json),
          quickActionCount: countQuickActions(sc.custom_role_actions_json),
          updatedAt: sc.client_updated_at,
        })),
      }
    },

    getProfileMatch(handle, clientId, viewerUserId) {
      const access = checkProfileAccess(handle, viewerUserId)
      if (!access.ok) return access
      const { user, isOwner } = access

      const row = db
        .prepare(`
          SELECT m.user_id, m.client_id, m.visibility, m.body_json, s.snapshot_json
          FROM user_matches m
          JOIN script_snapshots s ON s.content_hash = m.script_hash
          WHERE m.user_id = ? AND m.client_id = ? AND m.deleted_at IS NULL
        `)
        .get(user.id, clientId) as FullMatchRow | undefined

      if (!row || (!isOwner && row.visibility !== 'public')) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: '该对局不存在或未公开' }
      }
      return {
        ok: true,
        author: {
          handle: user.handle,
          displayName: user.display_name,
          folioTitle: user.folio_title ?? '',
          avatarUrl: resolveAvatarUrl(user.avatar_key),
          profileVisibility:
            user.allow_public_profile === 1
              ? (user.profile_visibility as ProfileVisibility)
              : 'private',
          groupBadge: mapSocialGroupBadge(
            user.group_show_badge,
            user.group_name,
            user.group_badge_tone,
          ),
        },
        match: hydrateMatch(row.body_json, row.snapshot_json),
      }
    },

    getProfileScript(handle, clientId, viewerUserId) {
      const access = checkProfileAccess(handle, viewerUserId)
      if (!access.ok) return access
      const { user, isOwner } = access

      const row = db
        .prepare(`
          SELECT sc.user_id, sc.client_id, sc.name, sc.script_version, sc.content_hash,
                 sc.pinned, sc.visibility, sc.custom_role_actions_json, sc.raw_json,
                 sc.last_used_at, sc.client_created_at, sc.client_updated_at, s.snapshot_json
          FROM user_scripts sc
          JOIN script_snapshots s ON s.content_hash = sc.snapshot_hash
          WHERE sc.user_id = ? AND sc.client_id = ? AND sc.deleted_at IS NULL
        `)
        .get(user.id, clientId) as FullScriptRow | undefined

      if (!row || (!isOwner && row.visibility !== 'public')) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: '该剧本不存在或未公开' }
      }
      return {
        ok: true,
        author: {
          handle: user.handle,
          displayName: user.display_name,
          folioTitle: user.folio_title ?? '',
          avatarUrl: resolveAvatarUrl(user.avatar_key),
          profileVisibility:
            user.allow_public_profile === 1
              ? (user.profile_visibility as ProfileVisibility)
              : 'private',
          groupBadge: mapSocialGroupBadge(
            user.group_show_badge,
            user.group_name,
            user.group_badge_tone,
          ),
        },
        script: hydrateScript(row, row.snapshot_json),
      }
    },

    listBookmarks(userId) {
      const rows = db
        .prepare(`
          SELECT u.id, u.handle, u.display_name, u.folio_title, u.bio, u.avatar_key, u.profile_visibility,
                 u.show_stats_on_profile, u.status, u.created_at, u.updated_at,
                 g.allow_public_profile,
                 g.name AS group_name,
                 g.show_badge AS group_show_badge,
                 g.badge_tone AS group_badge_tone,
                 b.created_at AS bookmark_created_at,
                 (SELECT COUNT(*) FROM user_matches m WHERE m.user_id = u.id AND m.deleted_at IS NULL AND m.visibility = 'public') AS public_match_count,
                 (SELECT COUNT(*) FROM user_scripts sc WHERE sc.user_id = u.id AND sc.deleted_at IS NULL AND sc.visibility = 'public') AS public_script_count
          FROM user_bookmarks b
          JOIN users u ON u.id = b.target_user_id
          JOIN user_groups g ON g.id = u.group_id
          WHERE b.user_id = ?
            AND u.status = 'active'
            AND g.allow_public_profile = 1
            AND u.profile_visibility IN ('public', 'logged_in')
          ORDER BY b.created_at DESC
        `)
        .all(userId) as unknown as Array<
        ProfileUserRow & {
          bookmark_created_at: string
          public_match_count: number
          public_script_count: number
        }
      >

      return rows.map((row) => ({
        handle: row.handle,
        displayName: row.display_name,
        folioTitle: row.folio_title ?? '',
        bio: row.bio,
        avatarUrl: resolveAvatarUrl(row.avatar_key),
        profileVisibility: row.profile_visibility as ProfileVisibility,
        groupBadge: mapSocialGroupBadge(
          row.group_show_badge,
          row.group_name,
          row.group_badge_tone,
        ),
        publicMatchCount: Number(row.public_match_count) || 0,
        publicScriptCount: Number(row.public_script_count) || 0,
        isBookmarked: true,
        createdAt: row.bookmark_created_at,
      }))
    },

    addBookmark(userId, handle, nowIso = new Date().toISOString()) {
      const cleanHandle = handle.trim().toLowerCase()
      const target = findUserByHandleStmt.get(cleanHandle) as ProfileUserRow | undefined
      if (!target || target.status !== 'active') {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: '未找到该说书人' }
      }
      if (target.id === userId) {
        return { ok: false, status: 400, error: '不能收藏自己的主页' }
      }
      if (target.profile_visibility === 'private' || target.allow_public_profile !== 1) {
        return {
          ok: false,
          status: 403,
          code: 'PROFILE_PRIVATE',
          error: '该说书人未公开个人主页',
        }
      }
      db.prepare(`
        INSERT OR IGNORE INTO user_bookmarks (user_id, target_user_id, created_at)
        VALUES (?, ?, ?)
      `).run(userId, target.id, nowIso)
      invalidatePublicCache()
      return { ok: true, handle: target.handle, isBookmarked: true }
    },

    removeBookmark(userId, handle) {
      const cleanHandle = handle.trim().toLowerCase()
      const target = findUserByHandleStmt.get(cleanHandle) as ProfileUserRow | undefined
      if (target) {
        db.prepare('DELETE FROM user_bookmarks WHERE user_id = ? AND target_user_id = ?').run(
          userId,
          target.id,
        )
        invalidatePublicCache()
      }
      return { ok: true, handle: target?.handle ?? cleanHandle, isBookmarked: false }
    },

    updateItemVisibility(userId, kind, clientId, visibility) {
      if (visibility === 'public') {
        const allowRow = db
          .prepare('SELECT g.allow_public_profile FROM users u JOIN user_groups g ON g.id = u.group_id WHERE u.id = ?')
          .get(userId) as { allow_public_profile: number } | undefined
        if (!allowRow || allowRow.allow_public_profile !== 1) {
          return {
            ok: false,
            status: 403,
            code: 'PROFILE_PRIVATE',
            error: '当前用户分组未开放公开展示权限',
          }
        }
      }
      const info =
        kind === 'match'
          ? db
              .prepare(
                'UPDATE user_matches SET visibility = ? WHERE user_id = ? AND client_id = ? AND deleted_at IS NULL',
              )
              .run(visibility, userId, clientId)
          : db
              .prepare(
                'UPDATE user_scripts SET visibility = ? WHERE user_id = ? AND client_id = ? AND deleted_at IS NULL',
              )
              .run(visibility, userId, clientId)
      if (Number(info.changes) === 0) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: '未找到对应的云端记录' }
      }
      invalidatePublicCache()
      return { ok: true, kind, clientId, visibility }
    },

    batchUpdateVisibility(userId, kind, visibility) {
      if (visibility === 'public') {
        const allowRow = db
          .prepare('SELECT g.allow_public_profile FROM users u JOIN user_groups g ON g.id = u.group_id WHERE u.id = ?')
          .get(userId) as { allow_public_profile: number } | undefined
        if (!allowRow || allowRow.allow_public_profile !== 1) {
          return {
            ok: false,
            status: 403,
            code: 'PROFILE_PRIVATE',
            error: '当前用户分组未开放公开展示权限',
          }
        }
      }
      const info =
        kind === 'match'
          ? db
              .prepare(
                'UPDATE user_matches SET visibility = ? WHERE user_id = ? AND deleted_at IS NULL',
              )
              .run(visibility, userId)
          : db
              .prepare(
                'UPDATE user_scripts SET visibility = ? WHERE user_id = ? AND deleted_at IS NULL',
              )
              .run(visibility, userId)
      const updatedCount = Number(info.changes) || 0
      if (updatedCount > 0) {
        invalidatePublicCache()
      }
      return {
        ok: true,
        kind,
        visibility,
        updatedCount,
      }
    },

    getShareOgInfo(slug, nowIso = new Date().toISOString()) {
      const row = findPublicShareStmt.get(slug) as PublicShareJoinRow | undefined
      if (!row || row.revoked_at !== null || isShareExpired(row.expires_at, nowIso)) {
        return null
      }
      const hasPasscode = Boolean(row.passcode_hash)
      let playerCount: number | null = null
      let winner: string | null = null
      if (!hasPasscode && row.kind === 'match') {
        try {
          const body = JSON.parse(row.body_json) as {
            players?: unknown[]
            outcome?: { winner?: string }
          }
          if (Array.isArray(body.players)) playerCount = body.players.length
          if (typeof body.outcome?.winner === 'string') winner = body.outcome.winner
        } catch {
          // ignore malformed preview payload
        }
      }
      return {
        slug: row.slug,
        kind: row.kind as ShareKind,
        title: row.title,
        scriptName: row.script_name,
        scriptVersion: row.script_version,
        hasPasscode,
        authorDisplayName: hasPasscode ? null : row.author_display_name,
        playerCount,
        winner,
      }
    },

    getProfileOgInfo(handle) {
      const clean = handle.trim().toLowerCase()
      const row = findUserByHandleStmt.get(clean) as ProfileUserRow | undefined
      if (
        !row ||
        row.status !== 'active' ||
        row.profile_visibility !== 'public' ||
        row.allow_public_profile !== 1
      ) {
        return null
      }
      const counts = db
        .prepare(`
          SELECT
            (SELECT COUNT(*) FROM user_matches WHERE user_id = ? AND deleted_at IS NULL AND visibility = 'public') AS public_matches,
            (SELECT COUNT(*) FROM user_scripts WHERE user_id = ? AND deleted_at IS NULL AND visibility = 'public') AS public_scripts
        `)
        .get(row.id, row.id) as { public_matches: number; public_scripts: number }
      return {
        handle: row.handle,
        displayName: row.display_name,
        bio: row.bio,
        publicMatchCount: Number(counts.public_matches) || 0,
        publicScriptCount: Number(counts.public_scripts) || 0,
      }
    },

    listShares(userId, filter) {
      const whereParts = ['user_id = ?']
      const params: SQLInputValue[] = [userId]
      if (filter?.kind) {
        whereParts.push('kind = ?')
        params.push(filter.kind)
      }
      if (filter?.clientId) {
        whereParts.push('client_id = ?')
        params.push(filter.clientId)
      }
      const rows = db
        .prepare(`
          SELECT id, slug, user_id, kind, client_id, title, script_name, script_version,
                 script_hash, passcode_hash, default_blind, allow_import, view_count,
                 expires_at, revoked_at, created_at, updated_at
          FROM shares
          WHERE ${whereParts.join(' AND ')}
          ORDER BY created_at DESC
          LIMIT 250
        `)
        .all(...params) as unknown as OwnerShareRow[]
      return rows.map((row) => mapOwnerShare(row, pendingViewCounts.get(row.id) ?? 0))
    },

    createShare(user, input, nowIso = new Date().toISOString()) {
      return runInImmediateTx(db, () => {
        const quotaRow = findUserShareQuotaStmt.get(user.id) as { quota_shares: number } | undefined
        const quotaShares = Math.max(0, Number(quotaRow?.quota_shares) || 0)
        if (quotaShares <= 0) {
          return {
            ok: false,
            status: 403,
            error: '当前用户分组未开放创建分享链接权限',
          }
        }
        const activeCount = Number(
          (countActiveSharesStmt.get(user.id, nowIso) as { cnt: number }).cnt,
        )
        if (activeCount >= quotaShares) {
          return {
            ok: false,
            status: 403,
            error: `有效分享链接已达上限（${quotaShares} 条），请先撤回或删除旧链接`,
          }
        }

        let title = input.title
        let scriptName = ''
        let scriptVersion: string | null = null
        let scriptHash = ''
        let bodyJson = ''

        if (input.kind === 'match') {
          if (input.inlineMatch) {
            const m = input.inlineMatch
            upsertSnapshotStmt.run(
              m.snapshot.hash,
              m.snapshot.name,
              m.snapshot.version,
              m.snapshot.json,
              m.snapshot.byteSize,
              nowIso,
            )
            title = title ?? m.title
            scriptName = m.scriptName
            scriptVersion = m.scriptVersion
            scriptHash = m.snapshot.hash
            bodyJson = m.bodyJson
          } else {
            const existing = db
              .prepare(`
                SELECT title, script_name, script_version, script_hash, body_json
                FROM user_matches
                WHERE user_id = ? AND client_id = ? AND deleted_at IS NULL
              `)
              .get(user.id, input.clientId) as
              | {
                  title: string | null
                  script_name: string
                  script_version: string | null
                  script_hash: string
                  body_json: string
                }
              | undefined
            if (!existing) {
              return {
                ok: false,
                status: 404,
                code: 'NOT_FOUND',
                error: '云端尚无此对局记录，请先同步或随请求上传',
              }
            }
            title = title ?? existing.title
            scriptName = existing.script_name
            scriptVersion = existing.script_version
            scriptHash = existing.script_hash
            bodyJson = existing.body_json
          }
        } else {
          if (input.inlineScript) {
            const sc = input.inlineScript
            upsertSnapshotStmt.run(
              sc.snapshot.hash,
              sc.snapshot.name,
              sc.snapshot.version,
              sc.snapshot.json,
              sc.snapshot.byteSize,
              nowIso,
            )
            const fullScriptObj = hydrateScript(
              {
                client_id: sc.clientId,
                name: sc.name,
                script_version: sc.scriptVersion,
                content_hash: sc.contentHash,
                pinned: sc.pinned ? 1 : 0,
                custom_role_actions_json: sc.customRoleActionsJson,
                raw_json: sc.rawJson,
                last_used_at: sc.lastUsedAt,
                client_created_at: sc.clientCreatedAt,
                client_updated_at: sc.clientUpdatedAt,
              },
              sc.snapshot.json,
            )
            title = title ?? sc.name
            scriptName = sc.name
            scriptVersion = sc.scriptVersion
            scriptHash = sc.snapshot.hash
            bodyJson = buildScriptShareBodyJson(fullScriptObj)
          } else {
            const existing = db
              .prepare(`
                SELECT sc.client_id, sc.name, sc.script_version, sc.content_hash,
                       sc.pinned, sc.custom_role_actions_json, sc.raw_json,
                       sc.last_used_at, sc.client_created_at, sc.client_updated_at,
                       sc.snapshot_hash, s.snapshot_json
                FROM user_scripts sc
                JOIN script_snapshots s ON s.content_hash = sc.snapshot_hash
                WHERE sc.user_id = ? AND sc.client_id = ? AND sc.deleted_at IS NULL
              `)
              .get(user.id, input.clientId) as (FullScriptRow & { snapshot_hash: string }) | undefined
            if (!existing) {
              return {
                ok: false,
                status: 404,
                code: 'NOT_FOUND',
                error: '云端尚无此剧本记录，请先同步或随请求上传',
              }
            }
            const fullScriptObj = hydrateScript(existing, existing.snapshot_json)
            title = title ?? existing.name
            scriptName = existing.name
            scriptVersion = existing.script_version
            scriptHash = existing.snapshot_hash
            bodyJson = buildScriptShareBodyJson(fullScriptObj)
          }
        }

        const passcodeHash = input.passcode ? hashAdminPassword(input.passcode) : null
        const expiresAt =
          input.expiresInDays !== null
            ? new Date(Date.parse(nowIso) + input.expiresInDays * 24 * 60 * 60 * 1000).toISOString()
            : null

        const id = crypto.randomUUID()
        let slug = ''
        for (let attempt = 0; attempt < 5; attempt++) {
          const candidate = generateShareSlug()
          if (!findShareBySlugStmt.get(candidate)) {
            slug = candidate
            break
          }
        }
        if (!slug) {
          return { ok: false, status: 500, error: '生成分享链接失败，请重试' }
        }

        db.prepare(`
          INSERT INTO shares (
            id, slug, user_id, kind, client_id, title, script_name, script_version,
            script_hash, body_json, passcode_hash, default_blind, allow_import,
            view_count, expires_at, revoked_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, NULL, ?, ?)
        `).run(
          id,
          slug,
          user.id,
          input.kind,
          input.clientId,
          title,
          scriptName,
          scriptVersion,
          scriptHash,
          bodyJson,
          passcodeHash,
          input.defaultBlind ? 1 : 0,
          input.allowImport ? 1 : 0,
          expiresAt,
          nowIso,
          nowIso,
        )

        const created = findShareBySlugStmt.get(slug) as unknown as ShareRow
        return { ok: true, share: mapOwnerShare(created) }
      })
    },

    updateShare(userId, slug, patch, nowIso = new Date().toISOString()) {
      const existing = db
        .prepare('SELECT * FROM shares WHERE slug = ? AND user_id = ?')
        .get(slug, userId) as ShareRow | undefined
      if (!existing) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: '分享链接不存在' }
      }
      const sets: string[] = []
      const params: SQLInputValue[] = []
      if ('passcode' in patch) {
        sets.push('passcode_hash = ?')
        params.push(patch.passcode ? hashAdminPassword(patch.passcode) : null)
      }
      if (patch.defaultBlind !== undefined) {
        sets.push('default_blind = ?')
        params.push(patch.defaultBlind ? 1 : 0)
      }
      if (patch.allowImport !== undefined) {
        sets.push('allow_import = ?')
        params.push(patch.allowImport ? 1 : 0)
      }
      if (patch.revoked !== undefined) {
        sets.push('revoked_at = ?')
        params.push(patch.revoked ? existing.revoked_at ?? nowIso : null)
      }
      sets.push('updated_at = ?')
      params.push(nowIso, existing.id)
      db.prepare(`UPDATE shares SET ${sets.join(', ')} WHERE id = ?`).run(...params)
      const updated = findShareBySlugStmt.get(slug) as unknown as ShareRow
      return { ok: true, share: mapOwnerShare(updated, pendingViewCounts.get(updated.id) ?? 0) }
    },

    deleteShare(userId, slug) {
      const info = db
        .prepare('DELETE FROM shares WHERE slug = ? AND user_id = ?')
        .run(slug, userId)
      return Number(info.changes) > 0
    },

    getPublicShare(slug, nowIso = new Date().toISOString()) {
      const row = findPublicShareStmt.get(slug) as PublicShareJoinRow | undefined
      if (!row) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: '分享链接不存在' }
      }
      if (row.revoked_at !== null) {
        return { ok: false, status: 410, code: 'REVOKED', error: '该分享链接已被撤回' }
      }
      if (isShareExpired(row.expires_at, nowIso)) {
        return { ok: false, status: 410, code: 'EXPIRED', error: '该分享链接已过期' }
      }
      if (row.passcode_hash) {
        return { ok: true, locked: true, share: mapPublicShareMeta(row) }
      }
      const nextViews = (Number(row.view_count) || 0) + (pendingViewCounts.get(row.id) ?? 0) + 1
      bufferShareView(row.id)
      const payload = hydrateSharePayload(row.kind as ShareKind, row.body_json, row.snapshot_json)
      return {
        ok: true,
        locked: false,
        share: mapPublicShareMeta(row, nextViews),
        ...payload,
      }
    },

    verifySharePasscode(slug, passcode, nowIso = new Date().toISOString()) {
      const row = findPublicShareStmt.get(slug) as PublicShareJoinRow | undefined
      if (!row) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: '分享链接不存在' }
      }
      if (row.revoked_at !== null) {
        return { ok: false, status: 410, code: 'REVOKED', error: '该分享链接已被撤回' }
      }
      if (isShareExpired(row.expires_at, nowIso)) {
        return { ok: false, status: 410, code: 'EXPIRED', error: '该分享链接已过期' }
      }
      if (row.passcode_hash && !verifyAdminPassword(passcode, row.passcode_hash)) {
        return { ok: false, status: 403, error: '访问密码错误' }
      }
      const nextViews = (Number(row.view_count) || 0) + (pendingViewCounts.get(row.id) ?? 0) + 1
      bufferShareView(row.id)
      const payload = hydrateSharePayload(row.kind as ShareKind, row.body_json, row.snapshot_json)
      return {
        ok: true,
        locked: false,
        share: mapPublicShareMeta(row, nextViews),
        ...payload,
      }
    },

    invalidatePublicCache,
    flushViewCounts,
  }
}
