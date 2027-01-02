import { normalizeHandleInput, type UserGroupBadge } from './accountContent'

export type ClaimMode = 'approval' | 'instant' | 'closed'

export type ClaimStatus = 'pending' | 'approved' | 'rejected' | 'revoked'

export type ClaimAction = 'approve' | 'reject' | 'revoke' | 'withdraw' | 'unclaim'

export type NotificationKind =
  | 'comment'
  | 'reply'
  | 'claim_request'
  | 'claim_approved'
  | 'claim_rejected'
  | 'claim_assigned'
  | 'claim_revoked'

export type CommunityLocale = 'zh-CN' | 'en'

export type CommunityAlignment = 'good' | 'evil' | 'custom' | 'unknown'

export type CommunityMatchSource =
  | {
      kind: 'match'
      handle: string
      clientId: string
    }
  | {
      kind: 'share'
      slug: string
      passcode?: string
      matchClientId?: string
    }

export interface CommunityCommentAuthor {
  id: string
  userId?: string
  handle: string
  displayName: string
  avatarUrl: string | null
  groupBadge: UserGroupBadge | null
}

export interface CommunityReplyToUser {
  id: string
  handle: string
  displayName: string
}

export interface CommunitySeatBadge {
  isStoryteller: boolean
  seatIndex?: number
  seatName?: string
  roleId?: string | null
  roleName?: string | null
  faction?: string | null
}

export interface CommunityCommentItem {
  id: string
  matchClientId: string
  ownerHandle: string
  parentCommentId: string | null
  body: string
  isPinned: boolean
  likeCount: number
  likedByMe: boolean
  canDelete: boolean
  author: CommunityCommentAuthor
  replyToUser: CommunityReplyToUser | null
  seatBadge: CommunitySeatBadge | null
  createdAt: string
  updatedAt: string
  replies: CommunityCommentItem[]
}

export interface MatchCommentsResponse {
  commentsEnabled: boolean
  totalCount: number
  canModerate: boolean
  isOwner?: boolean
  items: CommunityCommentItem[]
}

export interface CommunityApprovedClaim {
  id: string
  claimer: CommunityCommentAuthor
  assignedByOwner: boolean
  note: string
  reviewedAt: string | null
  createdAt: string
}

export interface CommunityClaimSeat {
  seatPlayerId: string
  seatIndex: number
  seatName: string
  roleId: string | null
  roleName: string | null
  faction: string | null
  alignment: CommunityAlignment
  won: boolean | null
  approvedClaim: CommunityApprovedClaim | null
}

export interface CommunityPendingClaim {
  id: string
  seatPlayerId: string
  seatIndex: number
  seatName: string
  roleId: string | null
  roleName: string | null
  claimer: CommunityCommentAuthor
  status: ClaimStatus
  note: string
  assignedByOwner: boolean
  createdAt: string
  updatedAt: string
}

export interface MatchClaimsResponse {
  claimMode: ClaimMode
  isOwner: boolean
  seats: CommunityClaimSeat[]
  pendingClaims: CommunityPendingClaim[]
  myClaim: CommunityPendingClaim | null
  suggestedSeatPlayerIds: string[]
}

export interface IncomingClaimItem {
  id: string
  matchClientId: string
  ownerHandle: string
  matchTitle: string | null
  scriptName: string
  seatPlayerId: string
  seatIndex: number
  seatName: string
  roleId: string | null
  roleName: string | null
  claimer: CommunityCommentAuthor
  note: string
  createdAt: string
}

export interface IncomingClaimsResponse {
  pendingCount: number
  items: IncomingClaimItem[]
}

export interface ClaimedMatchItem {
  claimId: string
  ownerHandle: string
  ownerDisplayName: string
  ownerAvatarUrl: string | null
  matchClientId: string
  matchTitle: string | null
  scriptName: string
  scriptVersion: string | null
  playerCount: number
  winner: string | null
  playedAt: string
  matchUpdatedAt?: string
  seatPlayerId: string
  seatIndex: number
  seatName: string
  roleId: string | null
  roleName: string | null
  faction: string | null
  alignment: CommunityAlignment
  won: boolean | null
  claimedAt: string
}

export interface ClaimedPlayerTopRole {
  roleId: string | null
  roleName: string
  faction: string | null
  games: number
  decidedGames: number
  wins: number
  winRate: number | null
}

export interface ClaimedPlayerStats {
  totalGames: number
  decidedGames: number
  wins: number
  losses: number
  winRate: number | null
  goodGames: number
  goodWins: number
  goodWinRate: number | null
  evilGames: number
  evilWins: number
  evilWinRate: number | null
  topRoles: ClaimedPlayerTopRole[]
}

export interface ClaimedMatchesResponse {
  items: ClaimedMatchItem[]
  total: number
  stats: ClaimedPlayerStats
}

export interface CommunityNotificationActor {
  id: string
  handle: string
  displayName: string
  avatarUrl: string | null
}

export interface CommunityNotificationItem {
  id: string
  kind: NotificationKind
  actor: CommunityNotificationActor | null
  ownerHandle: string
  matchClientId: string
  matchTitle: string | null
  seatName: string | null
  commentId: string | null
  claimId: string | null
  excerpt: string
  readAt: string | null
  createdAt: string
}

export interface NotificationsResponse {
  unreadCount: number
  items: CommunityNotificationItem[]
}

export interface AdminCommentAuthor {
  id: string
  handle: string
  displayName: string
}

export interface AdminCommentItem {
  id: string
  body: string
  isPinned: boolean
  likeCount: number
  parentCommentId: string | null
  author: AdminCommentAuthor
  authorHandle?: string
  authorDisplayName?: string
  ownerHandle: string
  ownerDisplayName: string
  matchClientId: string
  matchTitle: string | null
  scriptName: string
  createdAt: string
}

export interface AdminCommentsResponse {
  items: AdminCommentItem[]
  total: number
  limit: number
  offset: number
}

export const COMMENT_MAX_LENGTH = 800
export const CLAIM_NOTE_MAX_LENGTH = 120

/** Format a 0-based seat index into a human-readable seat number (`1号` / `Seat 1`). */
export function formatSeatNumber(
  seatIndex: number,
  locale: CommunityLocale = 'zh-CN',
): string {
  const oneBased = Math.max(1, Math.floor(seatIndex) + 1)
  return locale === 'en' ? `Seat ${oneBased}` : `${oneBased}号`
}

/**
 * Format a match identity badge for comments or claim chips.
 * When `blindMode === true`, role names are strictly omitted to prevent spoilers.
 */
export function formatSeatBadgeLabel(
  badge: CommunitySeatBadge | null | undefined,
  blindMode = false,
  locale: CommunityLocale = 'zh-CN',
): string {
  if (!badge) return ''
  const isEn = locale === 'en'
  if (badge.isStoryteller) {
    return isEn ? 'Storyteller' : '说书人'
  }
  const hasSeatIndex =
    typeof badge.seatIndex === 'number' && Number.isFinite(badge.seatIndex) && badge.seatIndex >= 0
  const seatLabel = hasSeatIndex
    ? formatSeatNumber(badge.seatIndex!, locale)
    : (badge.seatName?.trim() ?? '')

  if (!seatLabel) return ''
  if (blindMode) {
    return seatLabel
  }
  const roleName = badge.roleName?.trim()
  return roleName ? `${seatLabel} · ${roleName}` : seatLabel
}

/** Format a claim mode enum value into a localized label. */
export function formatClaimModeLabel(
  mode: ClaimMode,
  locale: CommunityLocale = 'zh-CN',
): string {
  const isEn = locale === 'en'
  switch (mode) {
    case 'approval':
      return isEn ? 'Approval required' : '需说书人审批'
    case 'instant':
      return isEn ? 'Instant claim' : '免审直接认领'
    case 'closed':
      return isEn ? 'Claims closed' : '已关闭认领'
  }
}

/** Format a percentage value in the 0–100 range (or null when unavailable). */
export function formatClaimedWinRate(rate: number | null | undefined): string {
  if (typeof rate !== 'number' || !Number.isFinite(rate)) return '—'
  const clamped = Math.max(0, Math.min(100, rate))
  return Number.isInteger(clamped) ? `${clamped}%` : `${clamped.toFixed(1)}%`
}

/**
 * Build an in-app route path that navigates directly to the match or plaza
 * associated with a community notification.
 */
export function buildNotificationTargetPath(
  item: Pick<
    CommunityNotificationItem,
    'kind' | 'ownerHandle' | 'matchClientId' | 'commentId' | 'claimId'
  >,
): string {
  const handle = normalizeHandleInput((item.ownerHandle ?? '').trim().replace(/^@+/, ''))
  const matchClientId = (item.matchClientId ?? '').trim()

  if (handle && matchClientId) {
    const qs = new URLSearchParams()
    qs.set('m', matchClientId)
    if (item.kind === 'comment' || item.kind === 'reply') {
      qs.set('focus', 'comments')
      if (item.commentId?.trim()) {
        qs.set('comment', item.commentId.trim())
      }
    } else {
      qs.set('focus', 'claims')
      if (item.claimId?.trim()) {
        qs.set('claim', item.claimId.trim())
      }
    }
    return `/u/${encodeURIComponent(handle)}?${qs.toString()}`
  }

  if (handle) {
    return `/u/${encodeURIComponent(handle)}`
  }

  if (item.kind === 'claim_request') {
    return '/public?tab=mine'
  }

  return '/public'
}

/** Format a concise, natural notification summary line for both locales. */
export function formatNotificationText(
  item: Pick<CommunityNotificationItem, 'kind' | 'actor' | 'matchTitle' | 'seatName'>,
  locale: CommunityLocale = 'zh-CN',
): string {
  const isEn = locale === 'en'
  const actorName =
    item.actor?.displayName?.trim() ||
    (item.actor?.handle ? `@${item.actor.handle}` : isEn ? 'A player' : '一位玩家')
  const matchLabel = item.matchTitle?.trim() || (isEn ? 'a match' : '一场对局')
  const seatLabel = item.seatName?.trim() || (isEn ? 'a seat' : '该座位')

  switch (item.kind) {
    case 'comment':
      return isEn
        ? `${actorName} commented on "${matchLabel}".`
        : `${actorName} 评论了你的对局「${matchLabel}」`
    case 'reply':
      return isEn
        ? `${actorName} replied to your comment on "${matchLabel}".`
        : `${actorName} 回复了你在「${matchLabel}」中的评论`
    case 'claim_request':
      return isEn
        ? `${actorName} requested to claim ${seatLabel} in "${matchLabel}".`
        : `${actorName} 申请认领「${matchLabel}」中的 ${seatLabel}`
    case 'claim_approved':
      return isEn
        ? `${actorName} approved your claim for ${seatLabel} in "${matchLabel}".`
        : `${actorName} 通过了你在「${matchLabel}」中 ${seatLabel} 的认领申请`
    case 'claim_rejected':
      return isEn
        ? `${actorName} declined your claim for ${seatLabel} in "${matchLabel}".`
        : `${actorName} 未通过你在「${matchLabel}」中 ${seatLabel} 的认领申请`
    case 'claim_assigned':
      return isEn
        ? `${actorName} assigned you ${seatLabel} in "${matchLabel}".`
        : `${actorName} 将「${matchLabel}」中的 ${seatLabel} 指派给了你`
    case 'claim_revoked':
      return isEn
        ? `${actorName} revoked your claim for ${seatLabel} in "${matchLabel}".`
        : `${actorName} 撤销了你在「${matchLabel}」中 ${seatLabel} 的认领绑定`
  }
}
