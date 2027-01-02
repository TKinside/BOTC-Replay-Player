import crypto from 'node:crypto'
import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { verifyAdminPassword } from '../announcements/auth.ts'
import type { AuthUser } from '../accounts/schema.ts'
import { isShareExpired } from '../social/schema.ts'
import {
  computeSuggestedSeatPlayerIds,
  DEFAULT_NOTIFICATIONS_LIMIT,
  extractSeatsFromMatchJson,
  mapCommunityGroupBadge,
  truncateExcerpt,
  type AdminCommentItem,
  type AdminCommentsResponse,
  type ClaimAction,
  type ClaimedMatchItem,
  type ClaimedMatchesResponse,
  type ClaimedPlayerStats,
  type ClaimedPlayerTopRole,
  type ClaimMode,
  type ClaimStatus,
  type CommunityClaimSeat,
  type CommunityCommentAuthor,
  type CommunityCommentItem,
  type CommunityNotificationItem,
  type CommunityPendingClaim,
  type CommunitySeatBadge,
  type ExtractedSeatSnapshot,
  type IncomingClaimItem,
  type IncomingClaimsResponse,
  type MatchClaimsResponse,
  type MatchCommentsResponse,
  type NotificationKind,
  type NotificationsResponse,
  type SeatAlignment,
  type ValidAssignClaimInput,
  type ValidCreateClaimInput,
  type ValidCreateCommentInput,
  type ValidMatchSettingsPatch,
} from './schema.ts'

export interface CommunityStoreOptions {
  resolveAvatarUrl?: (key: string | null) => string | null
}

export type CommunityTarget =
  | { kind: 'match'; handle: string; clientId: string }
  | { kind: 'share'; slug: string; passcode: string | null }

export type CommunityErrorResult = {
  ok: false
  status: number
  code?:
    | 'NOT_FOUND'
    | 'PROFILE_PRIVATE'
    | 'LOGIN_REQUIRED'
    | 'REVOKED'
    | 'EXPIRED'
    | 'PASSCODE_REQUIRED'
    | 'INVALID_PASSCODE'
    | 'CONFLICT'
    | 'FORBIDDEN'
  error: string
}

export type CommunityResult<T> = ({ ok: true } & T) | CommunityErrorResult

interface ProfileUserRow {
  id: string
  handle: string
  display_name: string
  avatar_key: string | null
  profile_visibility: string
  status: string
  allow_public_profile: number
  group_name: string
  group_show_badge: number
  group_badge_tone: string
}

interface ResolvedMatchContext {
  matchRowId: string
  ownerUserId: string
  ownerHandle: string
  ownerDisplayName: string
  matchClientId: string
  title: string | null
  scriptName: string
  winner: string | null
  visibility: string
  commentsEnabled: boolean
  claimMode: ClaimMode
  bodyJson: string
  snapshotJson: string
  isOwner: boolean
}

interface CommentJoinRow {
  id: string
  match_row_id: string
  owner_user_id: string
  match_client_id: string
  author_user_id: string
  parent_comment_id: string | null
  reply_to_user_id: string | null
  body: string
  is_pinned: number
  like_count: number
  deleted_at: string | null
  created_at: string
  updated_at: string
  author_handle: string
  author_display_name: string
  author_avatar_key: string | null
  author_group_name: string
  author_group_show_badge: number
  author_group_badge_tone: string
  reply_handle: string | null
  reply_display_name: string | null
  reply_avatar_key: string | null
  reply_group_name: string | null
  reply_group_show_badge: number | null
  reply_group_badge_tone: string | null
}

interface ClaimJoinRow {
  id: string
  match_row_id: string
  owner_user_id: string
  match_client_id: string
  seat_player_id: string
  seat_index: number
  seat_name_snapshot: string
  role_id_snapshot: string | null
  role_name_snapshot: string | null
  faction_snapshot: string | null
  alignment_snapshot: string | null
  won_snapshot: number | null
  claimer_user_id: string
  status: string
  note: string
  assigned_by_owner: number
  reviewed_by_user_id: string | null
  reviewed_at: string | null
  created_at: string
  updated_at: string
  claimer_handle: string
  claimer_display_name: string
  claimer_avatar_key: string | null
  claimer_group_name: string
  claimer_group_show_badge: number
  claimer_group_badge_tone: string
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

function pct1(num: number, den: number): number | null {
  if (den <= 0) return null
  return Math.round((num / den) * 1000) / 10
}

function isUniqueConstraintError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err)
  return msg.includes('UNIQUE constraint failed')
}

function normalizeSeatAlignment(raw: string | null | undefined): SeatAlignment {
  if (raw === 'good' || raw === 'evil' || raw === 'custom') return raw
  return 'unknown'
}

function computeClaimedPlayerStats(items: ReadonlyArray<ClaimedMatchItem>): ClaimedPlayerStats {
  let totalGames = 0
  let decidedGames = 0
  let wins = 0
  let losses = 0
  let goodGames = 0
  let goodDecided = 0
  let goodWins = 0
  let evilGames = 0
  let evilDecided = 0
  let evilWins = 0

  const roleMap = new Map<
    string,
    {
      roleId: string | null
      roleName: string
      faction: string | null
      games: number
      decidedGames: number
      wins: number
    }
  >()

  for (const item of items) {
    totalGames += 1
    if (item.won === true) {
      decidedGames += 1
      wins += 1
    } else if (item.won === false) {
      decidedGames += 1
      losses += 1
    }

    if (item.alignment === 'good') {
      goodGames += 1
      if (item.won === true) {
        goodDecided += 1
        goodWins += 1
      } else if (item.won === false) {
        goodDecided += 1
      }
    } else if (item.alignment === 'evil') {
      evilGames += 1
      if (item.won === true) {
        evilDecided += 1
        evilWins += 1
      } else if (item.won === false) {
        evilDecided += 1
      }
    }

    const roleLabel = item.roleName?.trim() || item.roleId?.trim() || ''
    if (roleLabel) {
      const key = item.roleId ? `id:${item.roleId}` : `name:${roleLabel.toLowerCase()}`
      const bucket = roleMap.get(key) ?? {
        roleId: item.roleId,
        roleName: roleLabel,
        faction: item.faction,
        games: 0,
        decidedGames: 0,
        wins: 0,
      }
      bucket.games += 1
      if (item.won === true) {
        bucket.decidedGames += 1
        bucket.wins += 1
      } else if (item.won === false) {
        bucket.decidedGames += 1
      }
      roleMap.set(key, bucket)
    }
  }

  const topRoles: ClaimedPlayerTopRole[] = Array.from(roleMap.values())
    .sort((a, b) => b.games - a.games || b.wins - a.wins || a.roleName.localeCompare(b.roleName))
    .slice(0, 10)
    .map((r) => ({
      roleId: r.roleId,
      roleName: r.roleName,
      faction: r.faction,
      games: r.games,
      decidedGames: r.decidedGames,
      wins: r.wins,
      winRate: pct1(r.wins, r.decidedGames),
    }))

  return {
    totalGames,
    decidedGames,
    wins,
    losses,
    winRate: pct1(wins, decidedGames),
    goodGames,
    goodWins,
    goodWinRate: pct1(goodWins, goodDecided),
    evilGames,
    evilWins,
    evilWinRate: pct1(evilWins, evilDecided),
    topRoles,
  }
}

export interface CommunityStore {
  listComments: (
    target: CommunityTarget,
    viewerUserId: string | null,
    isAdmin: boolean,
    nowIso?: string,
  ) => CommunityResult<MatchCommentsResponse>
  createComment: (
    target: CommunityTarget,
    actorUser: AuthUser,
    input: ValidCreateCommentInput,
    nowIso?: string,
  ) => CommunityResult<{ comment: CommunityCommentItem }>
  toggleCommentLike: (
    commentId: string,
    actorUserId: string,
    nowIso?: string,
  ) => CommunityResult<{ liked: boolean; likeCount: number }>
  toggleCommentPin: (
    commentId: string,
    actorUserId: string,
    desiredPinned?: boolean,
    nowIso?: string,
  ) => CommunityResult<{ pinned: boolean }>
  deleteComment: (
    commentId: string,
    actor: { userId: string | null; isAdmin: boolean },
    nowIso?: string,
  ) => CommunityResult<{ id: string }>
  updateMatchSettings: (
    ownerUserId: string,
    clientId: string,
    patch: ValidMatchSettingsPatch,
  ) => CommunityResult<{ clientId: string; commentsEnabled: boolean; claimMode: ClaimMode }>
  listClaims: (
    target: CommunityTarget,
    viewerUser: AuthUser | null,
    nowIso?: string,
  ) => CommunityResult<MatchClaimsResponse>
  createClaim: (
    target: CommunityTarget,
    actorUser: AuthUser,
    input: ValidCreateClaimInput,
    nowIso?: string,
  ) => CommunityResult<{ claim: CommunityPendingClaim; autoApproved: boolean }>
  assignClaim: (
    ownerUser: AuthUser,
    clientId: string,
    input: ValidAssignClaimInput,
    nowIso?: string,
  ) => CommunityResult<{ claim: CommunityPendingClaim }>
  actOnClaim: (
    claimId: string,
    actorUserId: string,
    action: ClaimAction,
    nowIso?: string,
  ) => CommunityResult<{ claim: CommunityPendingClaim }>
  listIncomingClaims: (ownerUserId: string) => IncomingClaimsResponse
  listClaimedMatchesByHandle: (
    handle: string,
    viewerUserId: string | null,
  ) => CommunityResult<ClaimedMatchesResponse>
  listClaimedMatchesForUser: (userId: string) => ClaimedMatchesResponse
  listNotifications: (userId: string, limit?: number) => NotificationsResponse
  markNotificationRead: (
    userId: string,
    notificationId: string,
    nowIso?: string,
  ) => CommunityResult<{ id: string; readAt: string }>
  markAllNotificationsRead: (
    userId: string,
    nowIso?: string,
  ) => { updatedCount: number }
  listAdminComments: (query: {
    q: string
    handle: string
    limit: number
    offset: number
  }) => AdminCommentsResponse
}

/** SQLite repository for Phase 12 match comments, 1-to-1 seat claims, notifications, and moderation. */
export function createCommunityStore(
  db: DatabaseSync,
  options?: CommunityStoreOptions,
): CommunityStore {
  const resolveAvatarUrl = options?.resolveAvatarUrl ?? (() => null)

  const findUserByHandleStmt = db.prepare(`
    SELECT u.id, u.handle, u.display_name, u.avatar_key, u.profile_visibility, u.status,
           g.allow_public_profile, g.name AS group_name,
           g.show_badge AS group_show_badge, g.badge_tone AS group_badge_tone
    FROM users u
    JOIN user_groups g ON g.id = u.group_id
    WHERE u.handle = ?
  `)

  const findUserByIdStmt = db.prepare(`
    SELECT u.id, u.handle, u.display_name, u.avatar_key, u.profile_visibility, u.status,
           g.allow_public_profile, g.name AS group_name,
           g.show_badge AS group_show_badge, g.badge_tone AS group_badge_tone
    FROM users u
    JOIN user_groups g ON g.id = u.group_id
    WHERE u.id = ?
  `)

  const findMatchByOwnerAndClientIdStmt = db.prepare(`
    SELECT m.id, m.user_id, m.client_id, m.title, m.script_name, m.winner, m.visibility,
           m.comments_enabled, m.claim_mode, m.body_json, s.snapshot_json
    FROM user_matches m
    JOIN script_snapshots s ON s.content_hash = m.script_hash
    WHERE m.user_id = ? AND m.client_id = ? AND m.deleted_at IS NULL
  `)

  const findShareMatchStmt = db.prepare(`
    SELECT sh.slug, sh.user_id, sh.client_id, sh.passcode_hash, sh.expires_at, sh.revoked_at,
           u.handle AS owner_handle, u.display_name AS owner_display_name, u.status AS owner_status
    FROM shares sh
    JOIN users u ON u.id = sh.user_id
    WHERE sh.slug = ? AND sh.kind = 'match'
  `)

  const insertNotificationStmt = db.prepare(`
    INSERT INTO user_notifications (
      id, recipient_user_id, actor_user_id, kind,
      owner_handle, match_client_id, match_title, seat_name,
      comment_id, claim_id, excerpt, read_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
  `)

  function mapAuthor(params: {
    id: string
    handle: string
    displayName: string
    avatarKey: string | null
    groupShowBadge: number
    groupName: string
    groupBadgeTone: string
  }): CommunityCommentAuthor {
    return {
      id: params.id,
      userId: params.id,
      handle: params.handle,
      displayName: params.displayName,
      avatarUrl: resolveAvatarUrl(params.avatarKey),
      groupBadge: mapCommunityGroupBadge(
        params.groupShowBadge,
        params.groupName,
        params.groupBadgeTone,
      ),
    }
  }

  function mapAuthUserToAuthor(user: AuthUser): CommunityCommentAuthor {
    return {
      id: user.id,
      userId: user.id,
      handle: user.handle,
      displayName: user.displayName,
      avatarUrl: user.avatarUrl,
      groupBadge: user.groupBadge,
    }
  }

  function mapProfileRowToAuthor(row: ProfileUserRow): CommunityCommentAuthor {
    return mapAuthor({
      id: row.id,
      handle: row.handle,
      displayName: row.display_name,
      avatarKey: row.avatar_key,
      groupShowBadge: row.group_show_badge,
      groupName: row.group_name,
      groupBadgeTone: row.group_badge_tone,
    })
  }

  function emitNotification(params: {
    recipientUserId: string
    actorUserId: string | null
    kind: NotificationKind
    ownerHandle: string
    matchClientId: string
    matchTitle: string | null
    seatName?: string | null
    commentId?: string | null
    claimId?: string | null
    excerpt?: string
    nowIso: string
  }): void {
    if (!params.recipientUserId) return
    if (params.actorUserId && params.recipientUserId === params.actorUserId) return
    insertNotificationStmt.run(
      crypto.randomUUID(),
      params.recipientUserId,
      params.actorUserId,
      params.kind,
      params.ownerHandle,
      params.matchClientId,
      params.matchTitle ?? null,
      params.seatName ?? null,
      params.commentId ?? null,
      params.claimId ?? null,
      truncateExcerpt(params.excerpt ?? ''),
      params.nowIso,
    )
  }

  function checkProfileAccess(
    handle: string,
    viewerUserId: string | null,
  ): { ok: true; user: ProfileUserRow; isOwner: boolean } | CommunityErrorResult {
    const cleanHandle = handle.trim().toLowerCase()
    const user = findUserByHandleStmt.get(cleanHandle) as ProfileUserRow | undefined
    if (!user || user.status !== 'active') {
      return { ok: false, status: 404, code: 'NOT_FOUND', error: '未找到该用户' }
    }
    const isOwner = viewerUserId !== null && viewerUserId === user.id
    if (!isOwner && (user.profile_visibility === 'private' || user.allow_public_profile !== 1)) {
      return {
        ok: false,
        status: 403,
        code: 'PROFILE_PRIVATE',
        error: '该用户未公开个人主页',
      }
    }
    if (!isOwner && user.profile_visibility === 'logged_in' && !viewerUserId) {
      return {
        ok: false,
        status: 401,
        code: 'LOGIN_REQUIRED',
        error: '登录后可查看该用户主页',
      }
    }
    return { ok: true, user, isOwner }
  }

  function resolveTargetMatch(
    target: CommunityTarget,
    viewerUserId: string | null,
    nowIso: string,
  ): { ok: true; ctx: ResolvedMatchContext } | CommunityErrorResult {
    if (target.kind === 'match') {
      const access = checkProfileAccess(target.handle, viewerUserId)
      if (!access.ok) return access
      const { user, isOwner } = access

      const matchRow = findMatchByOwnerAndClientIdStmt.get(user.id, target.clientId) as
        | {
            id: string
            user_id: string
            client_id: string
            title: string | null
            script_name: string
            winner: string | null
            visibility: string
            comments_enabled: number
            claim_mode: string
            body_json: string
            snapshot_json: string
          }
        | undefined

      if (!matchRow || (!isOwner && matchRow.visibility !== 'public')) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: '该对局不存在或未公开' }
      }

      return {
        ok: true,
        ctx: {
          matchRowId: matchRow.id,
          ownerUserId: user.id,
          ownerHandle: user.handle,
          ownerDisplayName: user.display_name,
          matchClientId: matchRow.client_id,
          title: matchRow.title,
          scriptName: matchRow.script_name,
          winner: matchRow.winner,
          visibility: matchRow.visibility,
          commentsEnabled: matchRow.comments_enabled === 1,
          claimMode: (matchRow.claim_mode as ClaimMode) || 'approval',
          bodyJson: matchRow.body_json,
          snapshotJson: matchRow.snapshot_json,
          isOwner,
        },
      }
    }

    // Share slug target
    const shareRow = findShareMatchStmt.get(target.slug) as
      | {
          slug: string
          user_id: string
          client_id: string
          passcode_hash: string | null
          expires_at: string | null
          revoked_at: string | null
          owner_handle: string
          owner_display_name: string
          owner_status: string
        }
      | undefined
    if (!shareRow || shareRow.owner_status !== 'active') {
      return { ok: false, status: 404, code: 'NOT_FOUND', error: '分享链接不存在' }
    }
    if (shareRow.revoked_at !== null) {
      return { ok: false, status: 410, code: 'REVOKED', error: '该分享链接已被撤回' }
    }
    if (isShareExpired(shareRow.expires_at, nowIso)) {
      return { ok: false, status: 410, code: 'EXPIRED', error: '该分享链接已过期' }
    }
    if (shareRow.passcode_hash) {
      if (!target.passcode) {
        return {
          ok: false,
          status: 403,
          code: 'PASSCODE_REQUIRED',
          error: '需要提供正确的分享访问口令',
        }
      }
      if (!verifyAdminPassword(target.passcode, shareRow.passcode_hash)) {
        return {
          ok: false,
          status: 403,
          code: 'INVALID_PASSCODE',
          error: '分享访问口令错误',
        }
      }
    }

    const matchRow = findMatchByOwnerAndClientIdStmt.get(
      shareRow.user_id,
      shareRow.client_id,
    ) as
      | {
          id: string
          user_id: string
          client_id: string
          title: string | null
          script_name: string
          winner: string | null
          visibility: string
          comments_enabled: number
          claim_mode: string
          body_json: string
          snapshot_json: string
        }
      | undefined

    if (!matchRow) {
      return {
        ok: false,
        status: 404,
        code: 'NOT_FOUND',
        error: '该分享对局尚未同步至云端，暂不支持评论与认领',
      }
    }

    return {
      ok: true,
      ctx: {
        matchRowId: matchRow.id,
        ownerUserId: shareRow.user_id,
        ownerHandle: shareRow.owner_handle,
        ownerDisplayName: shareRow.owner_display_name,
        matchClientId: matchRow.client_id,
        title: matchRow.title,
        scriptName: matchRow.script_name,
        winner: matchRow.winner,
        visibility: matchRow.visibility,
        commentsEnabled: matchRow.comments_enabled === 1,
        claimMode: (matchRow.claim_mode as ClaimMode) || 'approval',
        bodyJson: matchRow.body_json,
        snapshotJson: matchRow.snapshot_json,
        isOwner: viewerUserId !== null && viewerUserId === shareRow.user_id,
      },
    }
  }

  function buildSeatBadgeMapForMatch(
    ctx: ResolvedMatchContext,
  ): Map<string, CommunitySeatBadge> {
    const map = new Map<string, CommunitySeatBadge>()
    map.set(ctx.ownerUserId, { isStoryteller: true })

    const seats = extractSeatsFromMatchJson(ctx.bodyJson, ctx.snapshotJson, ctx.winner)
    const seatById = new Map<string, ExtractedSeatSnapshot>()
    for (const s of seats) seatById.set(s.seatPlayerId, s)

    const approvedRows = db
      .prepare(`
        SELECT claimer_user_id, seat_player_id, seat_index, seat_name_snapshot,
               role_id_snapshot, role_name_snapshot, faction_snapshot
        FROM match_seat_claims
        WHERE match_row_id = ? AND status = 'approved'
      `)
      .all(ctx.matchRowId) as unknown as Array<{
      claimer_user_id: string
      seat_player_id: string
      seat_index: number
      seat_name_snapshot: string
      role_id_snapshot: string | null
      role_name_snapshot: string | null
      faction_snapshot: string | null
    }>

    for (const row of approvedRows) {
      if (row.claimer_user_id === ctx.ownerUserId) continue
      const liveSeat = seatById.get(row.seat_player_id)
      map.set(row.claimer_user_id, {
        isStoryteller: false,
        seatIndex: liveSeat ? liveSeat.seatIndex : Number(row.seat_index) || 0,
        seatName: liveSeat ? liveSeat.seatName : row.seat_name_snapshot,
        roleId: liveSeat ? liveSeat.roleId : row.role_id_snapshot,
        roleName: liveSeat ? liveSeat.roleName : row.role_name_snapshot,
        faction: liveSeat ? liveSeat.faction : row.faction_snapshot,
      })
    }
    return map
  }

  function mapClaimRowToPending(
    row: ClaimJoinRow,
    seatById?: ReadonlyMap<string, ExtractedSeatSnapshot>,
  ): CommunityPendingClaim {
    const live = seatById?.get(row.seat_player_id)
    return {
      id: row.id,
      seatPlayerId: row.seat_player_id,
      seatIndex: live ? live.seatIndex : Number(row.seat_index) || 0,
      seatName: live ? live.seatName : row.seat_name_snapshot,
      roleId: live ? live.roleId : row.role_id_snapshot,
      roleName: live ? live.roleName : row.role_name_snapshot,
      claimer: mapAuthor({
        id: row.claimer_user_id,
        handle: row.claimer_handle,
        displayName: row.claimer_display_name,
        avatarKey: row.claimer_avatar_key,
        groupShowBadge: row.claimer_group_show_badge,
        groupName: row.claimer_group_name,
        groupBadgeTone: row.claimer_group_badge_tone,
      }),
      status: row.status as ClaimStatus,
      note: row.note,
      assignedByOwner: row.assigned_by_owner === 1,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  function fetchClaimJoinRow(claimId: string): ClaimJoinRow | undefined {
    return db
      .prepare(`
        SELECT c.*,
               u.handle AS claimer_handle,
               u.display_name AS claimer_display_name,
               u.avatar_key AS claimer_avatar_key,
               g.name AS claimer_group_name,
               g.show_badge AS claimer_group_show_badge,
               g.badge_tone AS claimer_group_badge_tone
        FROM match_seat_claims c
        JOIN users u ON u.id = c.claimer_user_id
        JOIN user_groups g ON g.id = u.group_id
        WHERE c.id = ?
      `)
      .get(claimId) as unknown as ClaimJoinRow | undefined
  }

  function listClaimedMatchesForUserImpl(userId: string): ClaimedMatchesResponse {
    const rows = db
      .prepare(`
        SELECT c.id AS claim_id,
               c.seat_player_id,
               c.seat_index,
               c.seat_name_snapshot,
               c.role_id_snapshot,
               c.role_name_snapshot,
               c.faction_snapshot,
               c.alignment_snapshot,
               c.won_snapshot,
               c.reviewed_at,
               c.created_at AS claim_created_at,
               m.client_id AS match_client_id,
               m.title AS match_title,
               m.script_name,
               m.script_version,
               m.player_count,
               m.winner,
               m.client_created_at,
               m.client_updated_at,
               m.body_json,
               ss.snapshot_json,
               owner.handle AS owner_handle,
               owner.display_name AS owner_display_name,
               owner.avatar_key AS owner_avatar_key
        FROM match_seat_claims c
        JOIN user_matches m ON m.id = c.match_row_id
        JOIN script_snapshots ss ON ss.content_hash = m.script_hash
        JOIN users owner ON owner.id = m.user_id
        JOIN user_groups og ON og.id = owner.group_id
        WHERE c.claimer_user_id = ?
          AND c.status = 'approved'
          AND m.deleted_at IS NULL
          AND m.visibility = 'public'
          AND owner.status = 'active'
          AND og.allow_public_profile = 1
          AND owner.profile_visibility = 'public'
        ORDER BY m.client_updated_at DESC, c.updated_at DESC
      `)
      .all(userId) as unknown as Array<{
      claim_id: string
      seat_player_id: string
      seat_index: number
      seat_name_snapshot: string
      role_id_snapshot: string | null
      role_name_snapshot: string | null
      faction_snapshot: string | null
      alignment_snapshot: string | null
      won_snapshot: number | null
      reviewed_at: string | null
      claim_created_at: string
      match_client_id: string
      match_title: string | null
      script_name: string
      script_version: string | null
      player_count: number
      winner: string | null
      client_created_at: string
      client_updated_at: string
      body_json: string
      snapshot_json: string
      owner_handle: string
      owner_display_name: string
      owner_avatar_key: string | null
    }>

    const items: ClaimedMatchItem[] = rows.map((row) => {
      const liveSeats = extractSeatsFromMatchJson(row.body_json, row.snapshot_json, row.winner)
      const live = liveSeats.find((s) => s.seatPlayerId === row.seat_player_id)
      const alignment: SeatAlignment = live
        ? live.alignment
        : normalizeSeatAlignment(row.alignment_snapshot)
      const won: boolean | null = live
        ? live.won
        : row.won_snapshot === 1
          ? true
          : row.won_snapshot === 0
            ? false
            : null

      return {
        claimId: row.claim_id,
        ownerHandle: row.owner_handle,
        ownerDisplayName: row.owner_display_name,
        ownerAvatarUrl: resolveAvatarUrl(row.owner_avatar_key),
        matchClientId: row.match_client_id,
        matchTitle: row.match_title,
        scriptName: row.script_name,
        scriptVersion: row.script_version,
        playerCount: Number(row.player_count) || 0,
        winner: row.winner,
        playedAt: row.client_created_at,
        matchUpdatedAt: row.client_updated_at,
        seatPlayerId: row.seat_player_id,
        seatIndex: live ? live.seatIndex : Number(row.seat_index) || 0,
        seatName: live ? live.seatName : row.seat_name_snapshot,
        roleId: live ? live.roleId : row.role_id_snapshot,
        roleName: live ? live.roleName : row.role_name_snapshot,
        faction: live ? live.faction : row.faction_snapshot,
        alignment,
        won,
        claimedAt: row.reviewed_at ?? row.claim_created_at,
      }
    })

    return {
      items,
      total: items.length,
      stats: computeClaimedPlayerStats(items),
    }
  }

  return {
    listComments(target, viewerUserId, isAdmin, nowIso = new Date().toISOString()) {
      const resolved = resolveTargetMatch(target, viewerUserId, nowIso)
      if (!resolved.ok) return resolved
      const { ctx } = resolved

      const rows = db
        .prepare(`
          SELECT c.*,
                 au.handle AS author_handle,
                 au.display_name AS author_display_name,
                 au.avatar_key AS author_avatar_key,
                 ag.name AS author_group_name,
                 ag.show_badge AS author_group_show_badge,
                 ag.badge_tone AS author_group_badge_tone,
                 ru.handle AS reply_handle,
                 ru.display_name AS reply_display_name,
                 ru.avatar_key AS reply_avatar_key,
                 rg.name AS reply_group_name,
                 rg.show_badge AS reply_group_show_badge,
                 rg.badge_tone AS reply_group_badge_tone
          FROM match_comments c
          JOIN users au ON au.id = c.author_user_id
          JOIN user_groups ag ON ag.id = au.group_id
          LEFT JOIN users ru ON ru.id = c.reply_to_user_id
          LEFT JOIN user_groups rg ON rg.id = ru.group_id
          WHERE c.match_row_id = ? AND c.deleted_at IS NULL
          ORDER BY c.is_pinned DESC, c.created_at ASC
        `)
        .all(ctx.matchRowId) as unknown as CommentJoinRow[]

      const likedSet = new Set<string>()
      if (viewerUserId && rows.length > 0) {
        const ids = rows.map((r) => r.id)
        const placeholders = ids.map(() => '?').join(', ')
        const likedRows = db
          .prepare(
            `SELECT comment_id FROM match_comment_likes WHERE user_id = ? AND comment_id IN (${placeholders})`,
          )
          .all(viewerUserId, ...ids) as unknown as Array<{ comment_id: string }>
        for (const lr of likedRows) likedSet.add(lr.comment_id)
      }

      const seatBadges = buildSeatBadgeMapForMatch(ctx)
      const mapRow = (row: CommentJoinRow): CommunityCommentItem => ({
        id: row.id,
        matchClientId: ctx.matchClientId,
        ownerHandle: ctx.ownerHandle,
        parentCommentId: row.parent_comment_id,
        body: row.body,
        isPinned: row.is_pinned === 1,
        likeCount: Number(row.like_count) || 0,
        likedByMe: likedSet.has(row.id),
        canDelete:
          isAdmin ||
          ctx.isOwner ||
          (viewerUserId !== null && viewerUserId === row.author_user_id),
        author: mapAuthor({
          id: row.author_user_id,
          handle: row.author_handle,
          displayName: row.author_display_name,
          avatarKey: row.author_avatar_key,
          groupShowBadge: row.author_group_show_badge,
          groupName: row.author_group_name,
          groupBadgeTone: row.author_group_badge_tone,
        }),
        replyToUser:
          row.reply_to_user_id && row.reply_handle && row.reply_display_name
            ? mapAuthor({
                id: row.reply_to_user_id,
                handle: row.reply_handle,
                displayName: row.reply_display_name,
                avatarKey: row.reply_avatar_key,
                groupShowBadge: Number(row.reply_group_show_badge) || 0,
                groupName: row.reply_group_name ?? '',
                groupBadgeTone: row.reply_group_badge_tone ?? 'neutral',
              })
            : null,
        seatBadge: seatBadges.get(row.author_user_id) ?? null,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        replies: [],
      })

      const topLevel: CommunityCommentItem[] = []
      const topMap = new Map<string, CommunityCommentItem>()
      const pendingReplies: CommentJoinRow[] = []

      for (const row of rows) {
        if (row.parent_comment_id === null) {
          const item = mapRow(row)
          topLevel.push(item)
          topMap.set(item.id, item)
        } else {
          pendingReplies.push(row)
        }
      }

      pendingReplies.sort((a, b) => a.created_at.localeCompare(b.created_at))
      let visibleReplyCount = 0
      for (const replyRow of pendingReplies) {
        const parent = topMap.get(replyRow.parent_comment_id!)
        if (!parent) continue
        parent.replies.push(mapRow(replyRow))
        visibleReplyCount += 1
      }

      return {
        ok: true,
        commentsEnabled: ctx.commentsEnabled,
        totalCount: topLevel.length + visibleReplyCount,
        canModerate: ctx.isOwner || isAdmin,
        isOwner: ctx.isOwner,
        items: topLevel,
      }
    },

    createComment(target, actorUser, input, nowIso = new Date().toISOString()) {
      const resolved = resolveTargetMatch(target, actorUser.id, nowIso)
      if (!resolved.ok) return resolved
      const { ctx } = resolved

      if (!ctx.commentsEnabled) {
        return {
          ok: false,
          status: 403,
          code: 'FORBIDDEN',
          error: '该对局已关闭评论功能',
        }
      }

      let parentRow:
        | { id: string; author_user_id: string; parent_comment_id: string | null }
        | undefined
      if (input.parentCommentId) {
        parentRow = db
          .prepare(`
            SELECT id, author_user_id, parent_comment_id
            FROM match_comments
            WHERE id = ? AND match_row_id = ? AND deleted_at IS NULL
          `)
          .get(input.parentCommentId, ctx.matchRowId) as
          | { id: string; author_user_id: string; parent_comment_id: string | null }
          | undefined
        if (!parentRow) {
          return { ok: false, status: 404, code: 'NOT_FOUND', error: '父评论不存在或已删除' }
        }
        if (parentRow.parent_comment_id !== null) {
          return { ok: false, status: 400, error: '仅支持一级回复，无法继续嵌套回复' }
        }
      }

      let replyToUserRow: ProfileUserRow | null = null
      if (input.replyToUserId) {
        const found = findUserByIdStmt.get(input.replyToUserId) as ProfileUserRow | undefined
        if (!found || found.status !== 'active') {
          return { ok: false, status: 400, error: '回复目标用户不存在' }
        }
        replyToUserRow = found
      }

      const commentId = crypto.randomUUID()
      const matchDisplayTitle = ctx.title?.trim() || ctx.scriptName

      runInImmediateTx(db, () => {
        db.prepare(`
          INSERT INTO match_comments (
            id, match_row_id, owner_user_id, match_client_id, author_user_id,
            parent_comment_id, reply_to_user_id, body, is_pinned, like_count,
            deleted_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, NULL, ?, ?)
        `).run(
          commentId,
          ctx.matchRowId,
          ctx.ownerUserId,
          ctx.matchClientId,
          actorUser.id,
          parentRow ? parentRow.id : null,
          replyToUserRow ? replyToUserRow.id : null,
          input.body,
          nowIso,
          nowIso,
        )

        const notified = new Set<string>([actorUser.id])
        if (parentRow) {
          if (replyToUserRow && !notified.has(replyToUserRow.id)) {
            notified.add(replyToUserRow.id)
            emitNotification({
              recipientUserId: replyToUserRow.id,
              actorUserId: actorUser.id,
              kind: 'reply',
              ownerHandle: ctx.ownerHandle,
              matchClientId: ctx.matchClientId,
              matchTitle: matchDisplayTitle,
              commentId,
              excerpt: input.body,
              nowIso,
            })
          }
          if (!notified.has(parentRow.author_user_id)) {
            notified.add(parentRow.author_user_id)
            emitNotification({
              recipientUserId: parentRow.author_user_id,
              actorUserId: actorUser.id,
              kind: 'reply',
              ownerHandle: ctx.ownerHandle,
              matchClientId: ctx.matchClientId,
              matchTitle: matchDisplayTitle,
              commentId,
              excerpt: input.body,
              nowIso,
            })
          }
          if (!notified.has(ctx.ownerUserId)) {
            notified.add(ctx.ownerUserId)
            emitNotification({
              recipientUserId: ctx.ownerUserId,
              actorUserId: actorUser.id,
              kind: 'comment',
              ownerHandle: ctx.ownerHandle,
              matchClientId: ctx.matchClientId,
              matchTitle: matchDisplayTitle,
              commentId,
              excerpt: input.body,
              nowIso,
            })
          }
        } else if (!notified.has(ctx.ownerUserId)) {
          notified.add(ctx.ownerUserId)
          emitNotification({
            recipientUserId: ctx.ownerUserId,
            actorUserId: actorUser.id,
            kind: 'comment',
            ownerHandle: ctx.ownerHandle,
            matchClientId: ctx.matchClientId,
            matchTitle: matchDisplayTitle,
            commentId,
            excerpt: input.body,
            nowIso,
          })
        }
      })

      const seatBadges = buildSeatBadgeMapForMatch(ctx)
      const comment: CommunityCommentItem = {
        id: commentId,
        matchClientId: ctx.matchClientId,
        ownerHandle: ctx.ownerHandle,
        parentCommentId: parentRow ? parentRow.id : null,
        body: input.body,
        isPinned: false,
        likeCount: 0,
        likedByMe: false,
        canDelete: true,
        author: mapAuthUserToAuthor(actorUser),
        replyToUser: replyToUserRow ? mapProfileRowToAuthor(replyToUserRow) : null,
        seatBadge: seatBadges.get(actorUser.id) ?? null,
        createdAt: nowIso,
        updatedAt: nowIso,
        replies: [],
      }

      return { ok: true, comment }
    },

    toggleCommentLike(commentId, actorUserId, nowIso = new Date().toISOString()) {
      return runInImmediateTx(db, () => {
        const row = db
          .prepare(`
            SELECT c.id, c.match_row_id, c.owner_user_id, c.match_client_id, c.like_count,
                   m.visibility, m.deleted_at AS match_deleted_at
            FROM match_comments c
            JOIN user_matches m ON m.id = c.match_row_id
            WHERE c.id = ? AND c.deleted_at IS NULL
          `)
          .get(commentId) as
          | {
              id: string
              match_row_id: string
              owner_user_id: string
              match_client_id: string
              like_count: number
              visibility: string
              match_deleted_at: string | null
            }
          | undefined

        if (!row || row.match_deleted_at !== null) {
          return { ok: false, status: 404, code: 'NOT_FOUND', error: '评论不存在或已删除' }
        }

        if (row.owner_user_id !== actorUserId && row.visibility !== 'public') {
          const activeShare = db
            .prepare(`
              SELECT 1 AS hit
              FROM shares
              WHERE user_id = ? AND kind = 'match' AND client_id = ?
                AND revoked_at IS NULL
                AND (expires_at IS NULL OR expires_at > ?)
              LIMIT 1
            `)
            .get(row.owner_user_id, row.match_client_id, nowIso)
          if (!activeShare) {
            return { ok: false, status: 403, code: 'FORBIDDEN', error: '无权操作该评论' }
          }
        }

        const existing = db
          .prepare('SELECT 1 AS hit FROM match_comment_likes WHERE comment_id = ? AND user_id = ?')
          .get(commentId, actorUserId)

        let liked: boolean
        if (existing) {
          db.prepare('DELETE FROM match_comment_likes WHERE comment_id = ? AND user_id = ?').run(
            commentId,
            actorUserId,
          )
          db.prepare(
            'UPDATE match_comments SET like_count = MAX(0, like_count - 1) WHERE id = ?',
          ).run(commentId)
          liked = false
        } else {
          db.prepare(
            'INSERT INTO match_comment_likes (comment_id, user_id, created_at) VALUES (?, ?, ?)',
          ).run(commentId, actorUserId, nowIso)
          db.prepare('UPDATE match_comments SET like_count = like_count + 1 WHERE id = ?').run(
            commentId,
          )
          liked = true
        }

        const updated = db
          .prepare('SELECT like_count FROM match_comments WHERE id = ?')
          .get(commentId) as { like_count: number }
        return {
          ok: true,
          liked,
          likeCount: Number(updated.like_count) || 0,
        }
      })
    },

    toggleCommentPin(commentId, actorUserId, desiredPinned, nowIso = new Date().toISOString()) {
      const row = db
        .prepare(`
          SELECT id, owner_user_id, parent_comment_id, is_pinned
          FROM match_comments
          WHERE id = ? AND deleted_at IS NULL
        `)
        .get(commentId) as
        | {
            id: string
            owner_user_id: string
            parent_comment_id: string | null
            is_pinned: number
          }
        | undefined

      if (!row) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: '评论不存在或已删除' }
      }
      if (row.owner_user_id !== actorUserId) {
        return { ok: false, status: 403, code: 'FORBIDDEN', error: '仅对局作者可置顶评论' }
      }
      if (row.parent_comment_id !== null) {
        return { ok: false, status: 400, error: '仅主评论支持置顶' }
      }

      const nextPinned = desiredPinned !== undefined ? desiredPinned : row.is_pinned !== 1
      db.prepare('UPDATE match_comments SET is_pinned = ?, updated_at = ? WHERE id = ?').run(
        nextPinned ? 1 : 0,
        nowIso,
        commentId,
      )
      return { ok: true, pinned: nextPinned }
    },

    deleteComment(commentId, actor, nowIso = new Date().toISOString()) {
      const row = db
        .prepare(`
          SELECT id, author_user_id, owner_user_id
          FROM match_comments
          WHERE id = ? AND deleted_at IS NULL
        `)
        .get(commentId) as
        | { id: string; author_user_id: string; owner_user_id: string }
        | undefined

      if (!row) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: '评论不存在或已删除' }
      }
      const allowed =
        actor.isAdmin ||
        (actor.userId !== null &&
          (actor.userId === row.author_user_id || actor.userId === row.owner_user_id))
      if (!allowed) {
        return { ok: false, status: 403, code: 'FORBIDDEN', error: '无权删除该评论' }
      }

      db.prepare('UPDATE match_comments SET deleted_at = ?, updated_at = ? WHERE id = ?').run(
        nowIso,
        nowIso,
        commentId,
      )
      return { ok: true, id: commentId }
    },

    updateMatchSettings(ownerUserId, clientId, patch) {
      const row = db
        .prepare(`
          SELECT id, comments_enabled, claim_mode
          FROM user_matches
          WHERE user_id = ? AND client_id = ? AND deleted_at IS NULL
        `)
        .get(ownerUserId, clientId) as
        | { id: string; comments_enabled: number; claim_mode: string }
        | undefined

      if (!row) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: '未找到对应的云端对局' }
      }

      const nextCommentsEnabled =
        patch.commentsEnabled !== undefined ? patch.commentsEnabled : row.comments_enabled === 1
      const nextClaimMode: ClaimMode =
        patch.claimMode !== undefined ? patch.claimMode : (row.claim_mode as ClaimMode)

      db.prepare(
        'UPDATE user_matches SET comments_enabled = ?, claim_mode = ? WHERE id = ?',
      ).run(nextCommentsEnabled ? 1 : 0, nextClaimMode, row.id)

      return {
        ok: true,
        clientId,
        commentsEnabled: nextCommentsEnabled,
        claimMode: nextClaimMode,
      }
    },

    listClaims(target, viewerUser, nowIso = new Date().toISOString()) {
      const resolved = resolveTargetMatch(target, viewerUser?.id ?? null, nowIso)
      if (!resolved.ok) return resolved
      const { ctx } = resolved

      const extractedSeats = extractSeatsFromMatchJson(ctx.bodyJson, ctx.snapshotJson, ctx.winner)
      const seatById = new Map<string, ExtractedSeatSnapshot>()
      for (const s of extractedSeats) seatById.set(s.seatPlayerId, s)

      const activeClaimRows = db
        .prepare(`
          SELECT c.*,
                 u.handle AS claimer_handle,
                 u.display_name AS claimer_display_name,
                 u.avatar_key AS claimer_avatar_key,
                 g.name AS claimer_group_name,
                 g.show_badge AS claimer_group_show_badge,
                 g.badge_tone AS claimer_group_badge_tone
          FROM match_seat_claims c
          JOIN users u ON u.id = c.claimer_user_id
          JOIN user_groups g ON g.id = u.group_id
          WHERE c.match_row_id = ? AND c.status IN ('approved', 'pending')
          ORDER BY c.created_at ASC
        `)
        .all(ctx.matchRowId) as unknown as ClaimJoinRow[]

      const approvedBySeatId = new Map<string, ClaimJoinRow>()
      const pendingRows: ClaimJoinRow[] = []
      let myApprovedRow: ClaimJoinRow | null = null
      let myPendingRow: ClaimJoinRow | null = null

      for (const row of activeClaimRows) {
        if (row.status === 'approved') {
          approvedBySeatId.set(row.seat_player_id, row)
          if (viewerUser && row.claimer_user_id === viewerUser.id) {
            myApprovedRow = row
          }
        } else if (row.status === 'pending') {
          pendingRows.push(row)
          if (viewerUser && row.claimer_user_id === viewerUser.id) {
            myPendingRow = row
          }
        }
      }

      const seats: CommunityClaimSeat[] = extractedSeats.map((seat) => {
        const approved = approvedBySeatId.get(seat.seatPlayerId)
        return {
          seatPlayerId: seat.seatPlayerId,
          seatIndex: seat.seatIndex,
          seatName: seat.seatName,
          roleId: seat.roleId,
          roleName: seat.roleName,
          faction: seat.faction,
          alignment: seat.alignment,
          won: seat.won,
          approvedClaim: approved
            ? {
                id: approved.id,
                claimer: mapAuthor({
                  id: approved.claimer_user_id,
                  handle: approved.claimer_handle,
                  displayName: approved.claimer_display_name,
                  avatarKey: approved.claimer_avatar_key,
                  groupShowBadge: approved.claimer_group_show_badge,
                  groupName: approved.claimer_group_name,
                  groupBadgeTone: approved.claimer_group_badge_tone,
                }),
                assignedByOwner: approved.assigned_by_owner === 1,
                note: approved.note,
                reviewedAt: approved.reviewed_at,
                createdAt: approved.created_at,
              }
            : null,
        }
      })

      const visiblePending = pendingRows
        .filter((row) => ctx.isOwner || (viewerUser !== null && row.claimer_user_id === viewerUser.id))
        .map((row) => mapClaimRowToPending(row, seatById))

      const myClaimRow = myApprovedRow ?? myPendingRow
      const myClaim = myClaimRow ? mapClaimRowToPending(myClaimRow, seatById) : null

      let suggestedSeatPlayerIds: string[] = []
      if (viewerUser && !myApprovedRow) {
        const prefRow = db
          .prepare('SELECT player_aliases_json FROM user_preferences WHERE user_id = ?')
          .get(viewerUser.id) as { player_aliases_json: string | null } | undefined
        suggestedSeatPlayerIds = computeSuggestedSeatPlayerIds({
          seats: extractedSeats,
          approvedSeatIds: new Set(approvedBySeatId.keys()),
          viewerDisplayName: viewerUser.displayName,
          viewerHandle: viewerUser.handle,
          playerAliasesJson: prefRow?.player_aliases_json ?? null,
        })
      }

      return {
        ok: true,
        claimMode: ctx.claimMode,
        isOwner: ctx.isOwner,
        seats,
        pendingClaims: visiblePending,
        myClaim,
        suggestedSeatPlayerIds,
      }
    },

    createClaim(target, actorUser, input, nowIso = new Date().toISOString()) {
      const resolved = resolveTargetMatch(target, actorUser.id, nowIso)
      if (!resolved.ok) return resolved
      const { ctx } = resolved

      if (ctx.claimMode === 'closed') {
        return { ok: false, status: 403, code: 'FORBIDDEN', error: '该对局已关闭座位认领' }
      }

      const extractedSeats = extractSeatsFromMatchJson(ctx.bodyJson, ctx.snapshotJson, ctx.winner)
      const seat = extractedSeats.find((s) => s.seatPlayerId === input.seatPlayerId)
      if (!seat) {
        return { ok: false, status: 400, error: '未找到该座位' }
      }

      const autoApproved = ctx.claimMode === 'instant'
      const claimId = crypto.randomUUID()
      const matchDisplayTitle = ctx.title?.trim() || ctx.scriptName

      try {
        const txResult = runInImmediateTx<CommunityResult<{ claimId: string }>>(db, () => {
          const seatTaken = db
            .prepare(
              "SELECT id FROM match_seat_claims WHERE match_row_id = ? AND seat_player_id = ? AND status = 'approved'",
            )
            .get(ctx.matchRowId, seat.seatPlayerId)
          if (seatTaken) {
            return { ok: false, status: 409, code: 'CONFLICT', error: '该座位已被认领' }
          }

          const userAlreadyApproved = db
            .prepare(
              "SELECT id FROM match_seat_claims WHERE match_row_id = ? AND claimer_user_id = ? AND status = 'approved'",
            )
            .get(ctx.matchRowId, actorUser.id)
          if (userAlreadyApproved) {
            return {
              ok: false,
              status: 409,
              code: 'CONFLICT',
              error: '你已认领本局其他座位，请先取消当前认领',
            }
          }

          const userAlreadyPending = db
            .prepare(
              "SELECT id FROM match_seat_claims WHERE match_row_id = ? AND claimer_user_id = ? AND status = 'pending'",
            )
            .get(ctx.matchRowId, actorUser.id)
          if (userAlreadyPending) {
            return {
              ok: false,
              status: 409,
              code: 'CONFLICT',
              error: '你在本局已有待审批的认领申请，请先撤回',
            }
          }

          const wonInt = seat.won === true ? 1 : seat.won === false ? 0 : null
          db.prepare(`
            INSERT INTO match_seat_claims (
              id, match_row_id, owner_user_id, match_client_id,
              seat_player_id, seat_index, seat_name_snapshot,
              role_id_snapshot, role_name_snapshot, faction_snapshot,
              alignment_snapshot, won_snapshot,
              claimer_user_id, status, note, assigned_by_owner,
              reviewed_by_user_id, reviewed_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, ?, ?, ?)
          `).run(
            claimId,
            ctx.matchRowId,
            ctx.ownerUserId,
            ctx.matchClientId,
            seat.seatPlayerId,
            seat.seatIndex,
            seat.seatName,
            seat.roleId,
            seat.roleName,
            seat.faction,
            seat.alignment,
            wonInt,
            actorUser.id,
            autoApproved ? 'approved' : 'pending',
            input.note,
            autoApproved ? nowIso : null,
            nowIso,
            nowIso,
          )

          if (autoApproved) {
            const competing = db
              .prepare(`
                SELECT id, claimer_user_id, seat_name_snapshot
                FROM match_seat_claims
                WHERE match_row_id = ? AND seat_player_id = ? AND status = 'pending' AND id != ?
              `)
              .all(ctx.matchRowId, seat.seatPlayerId, claimId) as unknown as Array<{
              id: string
              claimer_user_id: string
              seat_name_snapshot: string
            }>
            if (competing.length > 0) {
              db.prepare(`
                UPDATE match_seat_claims
                SET status = 'rejected', updated_at = ?
                WHERE match_row_id = ? AND seat_player_id = ? AND status = 'pending' AND id != ?
              `).run(nowIso, ctx.matchRowId, seat.seatPlayerId, claimId)
              for (const comp of competing) {
                emitNotification({
                  recipientUserId: comp.claimer_user_id,
                  actorUserId: actorUser.id,
                  kind: 'claim_rejected',
                  ownerHandle: ctx.ownerHandle,
                  matchClientId: ctx.matchClientId,
                  matchTitle: matchDisplayTitle,
                  seatName: comp.seat_name_snapshot,
                  claimId: comp.id,
                  excerpt: comp.seat_name_snapshot,
                  nowIso,
                })
              }
            }
          } else {
            emitNotification({
              recipientUserId: ctx.ownerUserId,
              actorUserId: actorUser.id,
              kind: 'claim_request',
              ownerHandle: ctx.ownerHandle,
              matchClientId: ctx.matchClientId,
              matchTitle: matchDisplayTitle,
              seatName: seat.seatName,
              claimId,
              excerpt: input.note || seat.seatName,
              nowIso,
            })
          }

          return { ok: true, claimId }
        })

        if (!txResult.ok) return txResult
      } catch (err) {
        if (isUniqueConstraintError(err)) {
          return { ok: false, status: 409, code: 'CONFLICT', error: '该座位或用户已被认领' }
        }
        throw err
      }

      const row = fetchClaimJoinRow(claimId)!
      return {
        ok: true,
        claim: mapClaimRowToPending(row),
        autoApproved,
      }
    },

    assignClaim(ownerUser, clientId, input, nowIso = new Date().toISOString()) {
      const matchRow = findMatchByOwnerAndClientIdStmt.get(ownerUser.id, clientId) as
        | {
            id: string
            user_id: string
            client_id: string
            title: string | null
            script_name: string
            winner: string | null
            body_json: string
            snapshot_json: string
          }
        | undefined

      if (!matchRow) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: '未找到对应的云端对局' }
      }

      const targetUser = findUserByHandleStmt.get(input.handle) as ProfileUserRow | undefined
      if (!targetUser || targetUser.status !== 'active') {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: '未找到目标用户' }
      }

      const extractedSeats = extractSeatsFromMatchJson(
        matchRow.body_json,
        matchRow.snapshot_json,
        matchRow.winner,
      )
      const seat = extractedSeats.find((s) => s.seatPlayerId === input.seatPlayerId)
      if (!seat) {
        return { ok: false, status: 400, error: '未找到该座位' }
      }

      const claimId = crypto.randomUUID()
      const matchDisplayTitle = matchRow.title?.trim() || matchRow.script_name

      try {
        const txResult = runInImmediateTx<CommunityResult<{ claimId: string }>>(db, () => {
          const seatTaken = db
            .prepare(
              "SELECT id, claimer_user_id FROM match_seat_claims WHERE match_row_id = ? AND seat_player_id = ? AND status = 'approved'",
            )
            .get(matchRow.id, seat.seatPlayerId) as
            | { id: string; claimer_user_id: string }
            | undefined
          if (seatTaken) {
            return {
              ok: false,
              status: 409,
              code: 'CONFLICT',
              error:
                seatTaken.claimer_user_id === targetUser.id
                  ? '该用户已绑定此座位'
                  : '该座位已被其他用户认领，请先撤销原认领',
            }
          }

          const userTaken = db
            .prepare(
              "SELECT id FROM match_seat_claims WHERE match_row_id = ? AND claimer_user_id = ? AND status = 'approved'",
            )
            .get(matchRow.id, targetUser.id)
          if (userTaken) {
            return {
              ok: false,
              status: 409,
              code: 'CONFLICT',
              error: '该用户已认领本局其他座位，请先撤销原认领',
            }
          }

          // Clear conflicting pending claims on this seat or by this target user
          const conflictingPending = db
            .prepare(`
              SELECT id, claimer_user_id, seat_name_snapshot
              FROM match_seat_claims
              WHERE match_row_id = ?
                AND status = 'pending'
                AND (seat_player_id = ? OR claimer_user_id = ?)
            `)
            .all(matchRow.id, seat.seatPlayerId, targetUser.id) as unknown as Array<{
            id: string
            claimer_user_id: string
            seat_name_snapshot: string
          }>

          if (conflictingPending.length > 0) {
            db.prepare(`
              UPDATE match_seat_claims
              SET status = 'rejected', reviewed_by_user_id = ?, reviewed_at = ?, updated_at = ?
              WHERE match_row_id = ?
                AND status = 'pending'
                AND (seat_player_id = ? OR claimer_user_id = ?)
            `).run(
              ownerUser.id,
              nowIso,
              nowIso,
              matchRow.id,
              seat.seatPlayerId,
              targetUser.id,
            )

            for (const comp of conflictingPending) {
              if (comp.claimer_user_id !== targetUser.id) {
                emitNotification({
                  recipientUserId: comp.claimer_user_id,
                  actorUserId: ownerUser.id,
                  kind: 'claim_rejected',
                  ownerHandle: ownerUser.handle,
                  matchClientId: matchRow.client_id,
                  matchTitle: matchDisplayTitle,
                  seatName: comp.seat_name_snapshot,
                  claimId: comp.id,
                  excerpt: comp.seat_name_snapshot,
                  nowIso,
                })
              }
            }
          }

          const wonInt = seat.won === true ? 1 : seat.won === false ? 0 : null
          db.prepare(`
            INSERT INTO match_seat_claims (
              id, match_row_id, owner_user_id, match_client_id,
              seat_player_id, seat_index, seat_name_snapshot,
              role_id_snapshot, role_name_snapshot, faction_snapshot,
              alignment_snapshot, won_snapshot,
              claimer_user_id, status, note, assigned_by_owner,
              reviewed_by_user_id, reviewed_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, 1, ?, ?, ?, ?)
          `).run(
            claimId,
            matchRow.id,
            ownerUser.id,
            matchRow.client_id,
            seat.seatPlayerId,
            seat.seatIndex,
            seat.seatName,
            seat.roleId,
            seat.roleName,
            seat.faction,
            seat.alignment,
            wonInt,
            targetUser.id,
            input.note,
            ownerUser.id,
            nowIso,
            nowIso,
            nowIso,
          )

          emitNotification({
            recipientUserId: targetUser.id,
            actorUserId: ownerUser.id,
            kind: 'claim_assigned',
            ownerHandle: ownerUser.handle,
            matchClientId: matchRow.client_id,
            matchTitle: matchDisplayTitle,
            seatName: seat.seatName,
            claimId,
            excerpt: input.note || seat.seatName,
            nowIso,
          })

          return { ok: true, claimId }
        })

        if (!txResult.ok) return txResult
      } catch (err) {
        if (isUniqueConstraintError(err)) {
          return { ok: false, status: 409, code: 'CONFLICT', error: '该座位或用户存在认领冲突' }
        }
        throw err
      }

      const row = fetchClaimJoinRow(claimId)!
      return { ok: true, claim: mapClaimRowToPending(row) }
    },

    actOnClaim(claimId, actorUserId, action, nowIso = new Date().toISOString()) {
      try {
        const txResult = runInImmediateTx<CommunityResult<{ claimId: string }>>(db, () => {
          const existing = db
            .prepare(`
              SELECT c.*,
                     m.title AS match_title,
                     m.script_name,
                     m.winner,
                     m.body_json,
                     m.deleted_at AS match_deleted_at,
                     ss.snapshot_json,
                     ou.handle AS owner_handle
              FROM match_seat_claims c
              JOIN user_matches m ON m.id = c.match_row_id
              JOIN script_snapshots ss ON ss.content_hash = m.script_hash
              JOIN users ou ON ou.id = c.owner_user_id
              WHERE c.id = ?
            `)
            .get(claimId) as
            | (ClaimJoinRow & {
                match_title: string | null
                script_name: string
                winner: string | null
                body_json: string
                match_deleted_at: string | null
                snapshot_json: string
                owner_handle: string
              })
            | undefined

          if (!existing || existing.match_deleted_at !== null) {
            return { ok: false, status: 404, code: 'NOT_FOUND', error: '认领记录不存在' }
          }

          const isOwner = existing.owner_user_id === actorUserId
          const isClaimer = existing.claimer_user_id === actorUserId
          const matchDisplayTitle = existing.match_title?.trim() || existing.script_name

          if (action === 'approve' || action === 'reject') {
            if (!isOwner) {
              return { ok: false, status: 403, code: 'FORBIDDEN', error: '仅对局作者可执行审批' }
            }
            if (existing.status !== 'pending') {
              return { ok: false, status: 409, code: 'CONFLICT', error: '该认领申请已处理' }
            }

            if (action === 'reject') {
              db.prepare(`
                UPDATE match_seat_claims
                SET status = 'rejected', reviewed_by_user_id = ?, reviewed_at = ?, updated_at = ?
                WHERE id = ?
              `).run(actorUserId, nowIso, nowIso, claimId)

              emitNotification({
                recipientUserId: existing.claimer_user_id,
                actorUserId,
                kind: 'claim_rejected',
                ownerHandle: existing.owner_handle,
                matchClientId: existing.match_client_id,
                matchTitle: matchDisplayTitle,
                seatName: existing.seat_name_snapshot,
                claimId,
                excerpt: existing.seat_name_snapshot,
                nowIso,
              })
              return { ok: true, claimId }
            }

            // approve
            const seatTaken = db
              .prepare(
                "SELECT id FROM match_seat_claims WHERE match_row_id = ? AND seat_player_id = ? AND status = 'approved' AND id != ?",
              )
              .get(existing.match_row_id, existing.seat_player_id, claimId)
            if (seatTaken) {
              return { ok: false, status: 409, code: 'CONFLICT', error: '该座位已被其他用户认领' }
            }
            const userTaken = db
              .prepare(
                "SELECT id FROM match_seat_claims WHERE match_row_id = ? AND claimer_user_id = ? AND status = 'approved' AND id != ?",
              )
              .get(existing.match_row_id, existing.claimer_user_id, claimId)
            if (userTaken) {
              return { ok: false, status: 409, code: 'CONFLICT', error: '该用户已认领本局其他座位' }
            }

            const seats = extractSeatsFromMatchJson(
              existing.body_json,
              existing.snapshot_json,
              existing.winner,
            )
            const liveSeat = seats.find((s) => s.seatPlayerId === existing.seat_player_id)
            const seatIndex = liveSeat ? liveSeat.seatIndex : existing.seat_index
            const seatName = liveSeat ? liveSeat.seatName : existing.seat_name_snapshot
            const roleId = liveSeat ? liveSeat.roleId : existing.role_id_snapshot
            const roleName = liveSeat ? liveSeat.roleName : existing.role_name_snapshot
            const faction = liveSeat ? liveSeat.faction : existing.faction_snapshot
            const alignment = liveSeat
              ? liveSeat.alignment
              : normalizeSeatAlignment(existing.alignment_snapshot)
            const wonInt = liveSeat
              ? liveSeat.won === true
                ? 1
                : liveSeat.won === false
                  ? 0
                  : null
              : existing.won_snapshot

            db.prepare(`
              UPDATE match_seat_claims
              SET status = 'approved',
                  seat_index = ?,
                  seat_name_snapshot = ?,
                  role_id_snapshot = ?,
                  role_name_snapshot = ?,
                  faction_snapshot = ?,
                  alignment_snapshot = ?,
                  won_snapshot = ?,
                  reviewed_by_user_id = ?,
                  reviewed_at = ?,
                  updated_at = ?
              WHERE id = ?
            `).run(
              seatIndex,
              seatName,
              roleId,
              roleName,
              faction,
              alignment,
              wonInt,
              actorUserId,
              nowIso,
              nowIso,
              claimId,
            )

            // Reject competing pending claims on the same seat or by the same claimer
            const competing = db
              .prepare(`
                SELECT id, claimer_user_id, seat_name_snapshot
                FROM match_seat_claims
                WHERE match_row_id = ?
                  AND status = 'pending'
                  AND id != ?
                  AND (seat_player_id = ? OR claimer_user_id = ?)
              `)
              .all(
                existing.match_row_id,
                claimId,
                existing.seat_player_id,
                existing.claimer_user_id,
              ) as unknown as Array<{
              id: string
              claimer_user_id: string
              seat_name_snapshot: string
            }>

            if (competing.length > 0) {
              db.prepare(`
                UPDATE match_seat_claims
                SET status = 'rejected', reviewed_by_user_id = ?, reviewed_at = ?, updated_at = ?
                WHERE match_row_id = ?
                  AND status = 'pending'
                  AND id != ?
                  AND (seat_player_id = ? OR claimer_user_id = ?)
              `).run(
                actorUserId,
                nowIso,
                nowIso,
                existing.match_row_id,
                claimId,
                existing.seat_player_id,
                existing.claimer_user_id,
              )

              for (const comp of competing) {
                if (comp.claimer_user_id !== existing.claimer_user_id) {
                  emitNotification({
                    recipientUserId: comp.claimer_user_id,
                    actorUserId,
                    kind: 'claim_rejected',
                    ownerHandle: existing.owner_handle,
                    matchClientId: existing.match_client_id,
                    matchTitle: matchDisplayTitle,
                    seatName: comp.seat_name_snapshot,
                    claimId: comp.id,
                    excerpt: comp.seat_name_snapshot,
                    nowIso,
                  })
                }
              }
            }

            emitNotification({
              recipientUserId: existing.claimer_user_id,
              actorUserId,
              kind: 'claim_approved',
              ownerHandle: existing.owner_handle,
              matchClientId: existing.match_client_id,
              matchTitle: matchDisplayTitle,
              seatName,
              claimId,
              excerpt: seatName,
              nowIso,
            })

            return { ok: true, claimId }
          }

          if (action === 'revoke') {
            if (!isOwner) {
              return { ok: false, status: 403, code: 'FORBIDDEN', error: '仅对局作者可撤销已通过认领' }
            }
            if (existing.status !== 'approved') {
              return { ok: false, status: 409, code: 'CONFLICT', error: '仅已通过的认领可被撤销' }
            }
            db.prepare(`
              UPDATE match_seat_claims
              SET status = 'revoked', reviewed_by_user_id = ?, reviewed_at = ?, updated_at = ?
              WHERE id = ?
            `).run(actorUserId, nowIso, nowIso, claimId)

            emitNotification({
              recipientUserId: existing.claimer_user_id,
              actorUserId,
              kind: 'claim_revoked',
              ownerHandle: existing.owner_handle,
              matchClientId: existing.match_client_id,
              matchTitle: matchDisplayTitle,
              seatName: existing.seat_name_snapshot,
              claimId,
              excerpt: existing.seat_name_snapshot,
              nowIso,
            })
            return { ok: true, claimId }
          }

          if (action === 'withdraw') {
            if (!isClaimer) {
              return { ok: false, status: 403, code: 'FORBIDDEN', error: '仅申请人可撤回自己的申请' }
            }
            if (existing.status !== 'pending') {
              return { ok: false, status: 409, code: 'CONFLICT', error: '仅待审批的申请可撤回' }
            }
            db.prepare(`
              UPDATE match_seat_claims
              SET status = 'revoked', reviewed_by_user_id = ?, reviewed_at = ?, updated_at = ?
              WHERE id = ?
            `).run(actorUserId, nowIso, nowIso, claimId)
            return { ok: true, claimId }
          }

          // unclaim
          if (!isClaimer) {
            return { ok: false, status: 403, code: 'FORBIDDEN', error: '仅认领本人可取消座位绑定' }
          }
          if (existing.status !== 'approved') {
            return { ok: false, status: 409, code: 'CONFLICT', error: '仅已通过的认领可取消绑定' }
          }
          db.prepare(`
            UPDATE match_seat_claims
            SET status = 'revoked', reviewed_by_user_id = ?, reviewed_at = ?, updated_at = ?
            WHERE id = ?
          `).run(actorUserId, nowIso, nowIso, claimId)
          return { ok: true, claimId }
        })

        if (!txResult.ok) return txResult
      } catch (err) {
        if (isUniqueConstraintError(err)) {
          return { ok: false, status: 409, code: 'CONFLICT', error: '该座位或用户已被认领' }
        }
        throw err
      }

      const row = fetchClaimJoinRow(claimId)!
      return { ok: true, claim: mapClaimRowToPending(row) }
    },

    listIncomingClaims(ownerUserId) {
      const countRow = db
        .prepare(`
          SELECT COUNT(*) AS cnt
          FROM match_seat_claims c
          JOIN user_matches m ON m.id = c.match_row_id
          WHERE c.owner_user_id = ? AND c.status = 'pending' AND m.deleted_at IS NULL
        `)
        .get(ownerUserId) as { cnt: number }

      const rows = db
        .prepare(`
          SELECT c.id, c.match_client_id, c.seat_player_id, c.seat_index,
                 c.seat_name_snapshot, c.role_id_snapshot, c.role_name_snapshot,
                 c.claimer_user_id, c.note, c.created_at,
                 m.title AS match_title, m.script_name,
                 ou.handle AS owner_handle,
                 cu.handle AS claimer_handle,
                 cu.display_name AS claimer_display_name,
                 cu.avatar_key AS claimer_avatar_key,
                 cg.name AS claimer_group_name,
                 cg.show_badge AS claimer_group_show_badge,
                 cg.badge_tone AS claimer_group_badge_tone
          FROM match_seat_claims c
          JOIN user_matches m ON m.id = c.match_row_id
          JOIN users ou ON ou.id = c.owner_user_id
          JOIN users cu ON cu.id = c.claimer_user_id
          JOIN user_groups cg ON cg.id = cu.group_id
          WHERE c.owner_user_id = ? AND c.status = 'pending' AND m.deleted_at IS NULL
          ORDER BY c.created_at DESC
          LIMIT 100
        `)
        .all(ownerUserId) as unknown as Array<{
        id: string
        match_client_id: string
        seat_player_id: string
        seat_index: number
        seat_name_snapshot: string
        role_id_snapshot: string | null
        role_name_snapshot: string | null
        claimer_user_id: string
        note: string
        created_at: string
        match_title: string | null
        script_name: string
        owner_handle: string
        claimer_handle: string
        claimer_display_name: string
        claimer_avatar_key: string | null
        claimer_group_name: string
        claimer_group_show_badge: number
        claimer_group_badge_tone: string
      }>

      const items: IncomingClaimItem[] = rows.map((row) => ({
        id: row.id,
        matchClientId: row.match_client_id,
        ownerHandle: row.owner_handle,
        matchTitle: row.match_title,
        scriptName: row.script_name,
        seatPlayerId: row.seat_player_id,
        seatIndex: Number(row.seat_index) || 0,
        seatName: row.seat_name_snapshot,
        roleId: row.role_id_snapshot,
        roleName: row.role_name_snapshot,
        claimer: mapAuthor({
          id: row.claimer_user_id,
          handle: row.claimer_handle,
          displayName: row.claimer_display_name,
          avatarKey: row.claimer_avatar_key,
          groupShowBadge: row.claimer_group_show_badge,
          groupName: row.claimer_group_name,
          groupBadgeTone: row.claimer_group_badge_tone,
        }),
        note: row.note,
        createdAt: row.created_at,
      }))

      return {
        pendingCount: Number(countRow.cnt) || 0,
        items,
      }
    },

    listClaimedMatchesByHandle(handle, viewerUserId) {
      const access = checkProfileAccess(handle, viewerUserId)
      if (!access.ok) return access
      return { ok: true, ...listClaimedMatchesForUserImpl(access.user.id) }
    },

    listClaimedMatchesForUser(userId) {
      return listClaimedMatchesForUserImpl(userId)
    },

    listNotifications(userId, limit = DEFAULT_NOTIFICATIONS_LIMIT) {
      const clampedLimit = Math.max(1, Math.min(100, Math.floor(limit)))
      const unreadRow = db
        .prepare(
          'SELECT COUNT(*) AS cnt FROM user_notifications WHERE recipient_user_id = ? AND read_at IS NULL',
        )
        .get(userId) as { cnt: number }

      const rows = db
        .prepare(`
          SELECT n.id, n.kind, n.actor_user_id, n.owner_handle, n.match_client_id,
                 n.match_title, n.seat_name, n.comment_id, n.claim_id, n.excerpt,
                 n.read_at, n.created_at,
                 au.handle AS actor_handle,
                 au.display_name AS actor_display_name,
                 au.avatar_key AS actor_avatar_key,
                 ag.name AS actor_group_name,
                 ag.show_badge AS actor_group_show_badge,
                 ag.badge_tone AS actor_group_badge_tone
          FROM user_notifications n
          LEFT JOIN users au ON au.id = n.actor_user_id
          LEFT JOIN user_groups ag ON ag.id = au.group_id
          WHERE n.recipient_user_id = ?
          ORDER BY n.created_at DESC
          LIMIT ?
        `)
        .all(userId, clampedLimit) as unknown as Array<{
        id: string
        kind: string
        actor_user_id: string | null
        owner_handle: string
        match_client_id: string
        match_title: string | null
        seat_name: string | null
        comment_id: string | null
        claim_id: string | null
        excerpt: string
        read_at: string | null
        created_at: string
        actor_handle: string | null
        actor_display_name: string | null
        actor_avatar_key: string | null
        actor_group_name: string | null
        actor_group_show_badge: number | null
        actor_group_badge_tone: string | null
      }>

      const items: CommunityNotificationItem[] = rows.map((row) => ({
        id: row.id,
        kind: row.kind as NotificationKind,
        actor:
          row.actor_user_id && row.actor_handle && row.actor_display_name
            ? mapAuthor({
                id: row.actor_user_id,
                handle: row.actor_handle,
                displayName: row.actor_display_name,
                avatarKey: row.actor_avatar_key,
                groupShowBadge: Number(row.actor_group_show_badge) || 0,
                groupName: row.actor_group_name ?? '',
                groupBadgeTone: row.actor_group_badge_tone ?? 'neutral',
              })
            : null,
        ownerHandle: row.owner_handle,
        matchClientId: row.match_client_id,
        matchTitle: row.match_title ?? '',
        seatName: row.seat_name,
        commentId: row.comment_id,
        claimId: row.claim_id,
        excerpt: row.excerpt,
        readAt: row.read_at,
        createdAt: row.created_at,
      }))

      return {
        unreadCount: Number(unreadRow.cnt) || 0,
        items,
      }
    },

    markNotificationRead(userId, notificationId, nowIso = new Date().toISOString()) {
      const existing = db
        .prepare(
          'SELECT id, read_at FROM user_notifications WHERE id = ? AND recipient_user_id = ?',
        )
        .get(notificationId, userId) as { id: string; read_at: string | null } | undefined
      if (!existing) {
        return { ok: false, status: 404, code: 'NOT_FOUND', error: '通知不存在' }
      }
      const readAt = existing.read_at ?? nowIso
      if (!existing.read_at) {
        db.prepare('UPDATE user_notifications SET read_at = ? WHERE id = ?').run(
          readAt,
          notificationId,
        )
      }
      return { ok: true, id: notificationId, readAt }
    },

    markAllNotificationsRead(userId, nowIso = new Date().toISOString()) {
      const info = db
        .prepare(
          'UPDATE user_notifications SET read_at = ? WHERE recipient_user_id = ? AND read_at IS NULL',
        )
        .run(nowIso, userId)
      return { updatedCount: Number(info.changes) || 0 }
    },

    listAdminComments(query) {
      const whereParts: string[] = ['c.deleted_at IS NULL']
      const params: SQLInputValue[] = []

      if (query.q) {
        const like = `%${escapeLikePattern(query.q.toLowerCase())}%`
        whereParts.push(
          "(LOWER(c.body) LIKE ? ESCAPE '\\' OR LOWER(COALESCE(m.title, '')) LIKE ? ESCAPE '\\' OR LOWER(m.script_name) LIKE ? ESCAPE '\\' OR LOWER(au.handle) LIKE ? ESCAPE '\\' OR LOWER(au.display_name) LIKE ? ESCAPE '\\' OR LOWER(ou.handle) LIKE ? ESCAPE '\\')",
        )
        params.push(like, like, like, like, like, like)
      }
      if (query.handle) {
        whereParts.push('(LOWER(au.handle) = ? OR LOWER(ou.handle) = ?)')
        params.push(query.handle, query.handle)
      }

      const whereSql = `WHERE ${whereParts.join(' AND ')}`
      const countRow = db
        .prepare(`
          SELECT COUNT(*) AS cnt
          FROM match_comments c
          JOIN user_matches m ON m.id = c.match_row_id
          JOIN users au ON au.id = c.author_user_id
          JOIN users ou ON ou.id = c.owner_user_id
          ${whereSql}
        `)
        .get(...params) as { cnt: number }

      const rows = db
        .prepare(`
          SELECT c.id, c.body, c.is_pinned, c.like_count, c.parent_comment_id,
                 c.match_client_id, c.created_at,
                 au.id AS author_id, au.handle AS author_handle, au.display_name AS author_display_name,
                 ou.handle AS owner_handle, ou.display_name AS owner_display_name,
                 m.title AS match_title, m.script_name
          FROM match_comments c
          JOIN user_matches m ON m.id = c.match_row_id
          JOIN users au ON au.id = c.author_user_id
          JOIN users ou ON ou.id = c.owner_user_id
          ${whereSql}
          ORDER BY c.created_at DESC
          LIMIT ? OFFSET ?
        `)
        .all(...params, query.limit, query.offset) as unknown as Array<{
        id: string
        body: string
        is_pinned: number
        like_count: number
        parent_comment_id: string | null
        match_client_id: string
        created_at: string
        author_id: string
        author_handle: string
        author_display_name: string
        owner_handle: string
        owner_display_name: string
        match_title: string | null
        script_name: string
      }>

      const items: AdminCommentItem[] = rows.map((row) => ({
        id: row.id,
        body: row.body,
        isPinned: row.is_pinned === 1,
        likeCount: Number(row.like_count) || 0,
        parentCommentId: row.parent_comment_id,
        author: {
          id: row.author_id,
          handle: row.author_handle,
          displayName: row.author_display_name,
        },
        authorHandle: row.author_handle,
        authorDisplayName: row.author_display_name,
        ownerHandle: row.owner_handle,
        ownerDisplayName: row.owner_display_name,
        matchClientId: row.match_client_id,
        matchTitle: row.match_title,
        scriptName: row.script_name,
        createdAt: row.created_at,
      }))

      return {
        items,
        total: Number(countRow.cnt) || 0,
        limit: query.limit,
        offset: query.offset,
      }
    },
  }
}
