import type { GroupBadgeTone, UserGroupBadge } from '../accounts/schema.ts'
import { resolveOfficialRole } from '../stats/officialCatalog.ts'

export type ClaimMode = 'approval' | 'instant' | 'closed'
export type ClaimStatus = 'pending' | 'approved' | 'rejected' | 'revoked'
export type ClaimAction = 'approve' | 'reject' | 'revoke' | 'withdraw' | 'unclaim'
export type SeatAlignment = 'good' | 'evil' | 'custom' | 'unknown'
export type NotificationKind =
  | 'comment'
  | 'reply'
  | 'claim_request'
  | 'claim_approved'
  | 'claim_rejected'
  | 'claim_assigned'
  | 'claim_revoked'

export const CLAIM_MODES: readonly ClaimMode[] = ['approval', 'instant', 'closed']
export const CLAIM_ACTIONS: readonly ClaimAction[] = [
  'approve',
  'reject',
  'revoke',
  'withdraw',
  'unclaim',
]

export const MAX_COMMENT_BODY_LEN = 2000
export const MAX_CLAIM_NOTE_LEN = 200
export const MAX_SEAT_PLAYER_ID_LEN = 128
export const MAX_EXCERPT_LEN = 120
export const DEFAULT_NOTIFICATIONS_LIMIT = 50
export const DEFAULT_ADMIN_COMMENTS_LIMIT = 20
export const MAX_ADMIN_COMMENTS_LIMIT = 100

export interface CommunityValidationError {
  ok: false
  status: number
  error: string
}

export type CommunityValidationResult<T> = { ok: true; value: T } | CommunityValidationError

export interface CommunityCommentAuthor {
  id: string
  userId: string
  handle: string
  displayName: string
  avatarUrl: string | null
  groupBadge: UserGroupBadge | null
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
  replyToUser: CommunityCommentAuthor | null
  seatBadge: CommunitySeatBadge | null
  createdAt: string
  updatedAt: string
  replies: CommunityCommentItem[]
}

export interface MatchCommentsResponse {
  commentsEnabled: boolean
  totalCount: number
  canModerate: boolean
  isOwner: boolean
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
  alignment: SeatAlignment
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
  matchUpdatedAt: string
  seatPlayerId: string
  seatIndex: number
  seatName: string
  roleId: string | null
  roleName: string | null
  faction: string | null
  alignment: SeatAlignment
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

export interface CommunityNotificationItem {
  id: string
  kind: NotificationKind
  actor: CommunityCommentAuthor | null
  ownerHandle: string
  matchClientId: string
  matchTitle: string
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

export interface AdminCommentItem {
  id: string
  body: string
  isPinned: boolean
  likeCount: number
  parentCommentId: string | null
  author: {
    id: string
    handle: string
    displayName: string
  }
  authorHandle: string
  authorDisplayName: string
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

export interface ValidCreateCommentInput {
  body: string
  parentCommentId: string | null
  replyToUserId: string | null
}

export interface ValidMatchSettingsPatch {
  commentsEnabled?: boolean
  claimMode?: ClaimMode
}

export interface ValidCreateClaimInput {
  seatPlayerId: string
  note: string
}

export interface ValidAssignClaimInput {
  seatPlayerId: string
  handle: string
  note: string
}

export interface ExtractedSeatSnapshot {
  seatPlayerId: string
  seatIndex: number
  seatName: string
  seatAlias: string | null
  roleId: string | null
  roleName: string | null
  faction: string | null
  alignment: SeatAlignment
  won: boolean | null
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function mapCommunityGroupBadge(
  showBadge: number,
  name: string,
  tone: string,
): UserGroupBadge | null {
  if (showBadge !== 1) return null
  return { label: name, tone: tone as GroupBadgeTone }
}

export function validateUuidLikeId(raw: unknown, label = 'ID'): CommunityValidationResult<string> {
  if (typeof raw !== 'string') {
    return { ok: false, status: 400, error: `无效的 ${label}` }
  }
  const clean = raw.trim()
  if (!clean || clean.length > 128 || !/^[a-zA-Z0-9._:-]+$/.test(clean)) {
    return { ok: false, status: 400, error: `${label} 格式无效` }
  }
  return { ok: true, value: clean }
}

export function validateCreateCommentInput(
  body: unknown,
): CommunityValidationResult<ValidCreateCommentInput> {
  const obj = isPlainObject(body) ? body : null
  if (!obj) {
    return { ok: false, status: 400, error: '请求体格式无效' }
  }
  if (typeof obj.body !== 'string') {
    return { ok: false, status: 400, error: '评论内容不能为空' }
  }
  const cleanBody = obj.body.trim()
  if (!cleanBody) {
    return { ok: false, status: 400, error: '评论内容不能为空' }
  }
  if (cleanBody.length > MAX_COMMENT_BODY_LEN) {
    return {
      ok: false,
      status: 400,
      error: `评论内容不能超过 ${MAX_COMMENT_BODY_LEN} 字`,
    }
  }

  let parentCommentId: string | null = null
  if (obj.parentCommentId !== undefined && obj.parentCommentId !== null && obj.parentCommentId !== '') {
    const check = validateUuidLikeId(obj.parentCommentId, '父评论 ID')
    if (!check.ok) return check
    parentCommentId = check.value
  }

  let replyToUserId: string | null = null
  if (obj.replyToUserId !== undefined && obj.replyToUserId !== null && obj.replyToUserId !== '') {
    const check = validateUuidLikeId(obj.replyToUserId, '回复目标用户 ID')
    if (!check.ok) return check
    replyToUserId = check.value
  }

  return {
    ok: true,
    value: {
      body: cleanBody,
      parentCommentId,
      replyToUserId,
    },
  }
}

export function validatePinCommentInput(
  body: unknown,
): CommunityValidationResult<{ pinned?: boolean }> {
  if (body === undefined || body === null || (typeof body === 'object' && Object.keys(body).length === 0)) {
    return { ok: true, value: {} }
  }
  const obj = isPlainObject(body) ? body : null
  if (!obj) {
    return { ok: false, status: 400, error: '请求体格式无效' }
  }
  if ('pinned' in obj) {
    if (typeof obj.pinned !== 'boolean') {
      return { ok: false, status: 400, error: 'pinned 须为布尔值' }
    }
    return { ok: true, value: { pinned: obj.pinned } }
  }
  return { ok: true, value: {} }
}

export function validateMatchSettingsPatch(
  body: unknown,
): CommunityValidationResult<ValidMatchSettingsPatch> {
  const obj = isPlainObject(body) ? body : null
  if (!obj) {
    return { ok: false, status: 400, error: '请求体格式无效' }
  }
  const patch: ValidMatchSettingsPatch = {}
  if ('commentsEnabled' in obj) {
    if (typeof obj.commentsEnabled !== 'boolean') {
      return { ok: false, status: 400, error: 'commentsEnabled 须为布尔值' }
    }
    patch.commentsEnabled = obj.commentsEnabled
  }
  if ('claimMode' in obj) {
    if (typeof obj.claimMode !== 'string' || !(CLAIM_MODES as readonly string[]).includes(obj.claimMode)) {
      return { ok: false, status: 400, error: 'claimMode 须为 approval、instant 或 closed' }
    }
    patch.claimMode = obj.claimMode as ClaimMode
  }
  if (Object.keys(patch).length === 0) {
    return { ok: false, status: 400, error: '没有需要更新的设置项' }
  }
  return { ok: true, value: patch }
}

export function validateCreateClaimInput(
  body: unknown,
): CommunityValidationResult<ValidCreateClaimInput> {
  const obj = isPlainObject(body) ? body : null
  if (!obj) {
    return { ok: false, status: 400, error: '请求体格式无效' }
  }
  const seatCheck = validateUuidLikeId(obj.seatPlayerId, '座位 ID')
  if (!seatCheck.ok) return seatCheck
  if (seatCheck.value.length > MAX_SEAT_PLAYER_ID_LEN) {
    return { ok: false, status: 400, error: '座位 ID 过长' }
  }

  let note = ''
  if (obj.note !== undefined && obj.note !== null) {
    if (typeof obj.note !== 'string') {
      return { ok: false, status: 400, error: '备注须为字符串' }
    }
    note = obj.note.trim().slice(0, MAX_CLAIM_NOTE_LEN)
  }

  return {
    ok: true,
    value: {
      seatPlayerId: seatCheck.value,
      note,
    },
  }
}

export function validateAssignClaimInput(
  body: unknown,
): CommunityValidationResult<ValidAssignClaimInput> {
  const obj = isPlainObject(body) ? body : null
  if (!obj) {
    return { ok: false, status: 400, error: '请求体格式无效' }
  }
  const seatCheck = validateUuidLikeId(obj.seatPlayerId, '座位 ID')
  if (!seatCheck.ok) return seatCheck
  if (typeof obj.handle !== 'string') {
    return { ok: false, status: 400, error: '请填写要指派的用户名' }
  }
  const cleanHandle = obj.handle.trim().replace(/^@+/, '').trim().toLowerCase()
  if (!cleanHandle || cleanHandle.length > 32 || !/^[a-z0-9_-]+$/.test(cleanHandle)) {
    return { ok: false, status: 400, error: '用户名格式无效' }
  }
  let note = ''
  if (obj.note !== undefined && obj.note !== null) {
    if (typeof obj.note !== 'string') {
      return { ok: false, status: 400, error: '备注须为字符串' }
    }
    note = obj.note.trim().slice(0, MAX_CLAIM_NOTE_LEN)
  }
  return {
    ok: true,
    value: {
      seatPlayerId: seatCheck.value,
      handle: cleanHandle,
      note,
    },
  }
}

export function validateClaimActionInput(body: unknown): CommunityValidationResult<ClaimAction> {
  const obj = isPlainObject(body) ? body : null
  if (!obj || typeof obj.action !== 'string') {
    return { ok: false, status: 400, error: '请指定有效的操作类型' }
  }
  const action = obj.action.trim()
  if (!(CLAIM_ACTIONS as readonly string[]).includes(action)) {
    return {
      ok: false,
      status: 400,
      error: '操作类型须为 approve、reject、revoke、withdraw 或 unclaim',
    }
  }
  return { ok: true, value: action as ClaimAction }
}

export function parseAdminCommentsQuery(raw: Record<string, unknown>): {
  q: string
  handle: string
  limit: number
  offset: number
} {
  const q = typeof raw.q === 'string' ? raw.q.trim().slice(0, 100) : ''
  const handle =
    typeof raw.handle === 'string'
      ? raw.handle.trim().replace(/^@+/, '').trim().toLowerCase().slice(0, 32)
      : ''
  const parsedLimit =
    typeof raw.limit === 'string' || typeof raw.limit === 'number'
      ? Number.parseInt(String(raw.limit), 10)
      : DEFAULT_ADMIN_COMMENTS_LIMIT
  const parsedOffset =
    typeof raw.offset === 'string' || typeof raw.offset === 'number'
      ? Number.parseInt(String(raw.offset), 10)
      : 0
  const limit = Number.isFinite(parsedLimit)
    ? Math.max(1, Math.min(MAX_ADMIN_COMMENTS_LIMIT, parsedLimit))
    : DEFAULT_ADMIN_COMMENTS_LIMIT
  const offset = Number.isFinite(parsedOffset) ? Math.max(0, parsedOffset) : 0
  return { q, handle, limit, offset }
}

export function truncateExcerpt(text: string, maxLen = MAX_EXCERPT_LEN): string {
  const singleLine = text.replace(/\s+/g, ' ').trim()
  if (singleLine.length <= maxLen) return singleLine
  return `${singleLine.slice(0, Math.max(1, maxLen - 1))}…`
}

interface RawRoleDef {
  id?: string
  name?: string
  faction?: string
}

interface RawPlayer {
  id?: string
  seatIndex?: number
  name?: string
  alias?: string
  roleId?: string
  cognitiveOverrideRoleId?: string
}

interface RawPhase {
  id?: string
}

interface RawEvent {
  id?: string
  phaseId?: string
  actorPlayerIds?: string[]
  targetPlayerIds?: string[]
  text?: string
}

interface RawMatchDoc {
  createdAt?: string
  updatedAt?: string
  players?: RawPlayer[]
  phases?: RawPhase[]
  events?: RawEvent[]
  outcome?: { winner?: string; note?: string }
  meta?: Record<string, unknown>
}

interface RawScriptDoc {
  roles?: RawRoleDef[]
}

const COLOR_TAG_RE = /\[#[0-9a-fA-F]{6}\|([^\]]+)\]/g
const ALIGN_TO_EVIL_RE =
  /(?:变为|变成了|变成|转为|转为了|转换成|成为|成为了|现在是)邪恶(?:阵营)?|\b(?:turn(?:s|ed)?|becomes?|became|is\s+now)\s+evil\b/iu
const ALIGN_TO_GOOD_RE =
  /(?:变为|变成了|变成|转为|转为了|转换成|成为|成为了|现在是)善良(?:阵营)?|\b(?:turn(?:s|ed)?|becomes?|became|is\s+now)\s+good\b/iu
const PLAYER_REF_RE = /@#([a-zA-Z0-9._:-]+)/g
const GOOD_WIN_RE =
  /(善良阵营|善良方|好人阵营|好人方|善良|好人)(?:获得胜利|赢得胜利|取得了?胜利|获胜|胜利|胜出|胜(?=$|[，,。！!\s]))|\b(good(?:\s+team)?|town)\s+(?:wins?|won|is\s+victorious|victorious)\b/iu
const EVIL_WIN_RE =
  /(邪恶阵营|邪恶方|坏人阵营|坏人方|邪恶|坏人)(?:获得胜利|赢得胜利|取得了?胜利|获胜|胜利|胜出|胜(?=$|[，,。！!\s]))|\b(evil(?:\s+team)?)\s+(?:wins?|won|is\s+victorious|victorious)\b/iu
const NEGATION_BEFORE_RE =
  /(?:不是|并非|而非|阻止|防止|未能让|无法让|没有让|不会让|不可能让|避免)\s*$|(?:\b(?:not|neither|nor|instead of|rather than|prevent(?:ed|ing)?|stop(?:ped|ping)?|cannot|can't|won't|wouldn't|didn't|did not|does not)\b)\s*$/iu
const HYPOTHETICAL_PREFIX_RE =
  /^(?:如果|若|倘若|假如|假设|只要|否则|除非|当.+时|if\b|unless\b|suppose\b|assuming\b|otherwise\b|whenever\b)/iu

function stripColorMarkup(text: string): string {
  return text.includes('[#') ? text.replace(COLOR_TAG_RE, '$1') : text
}

function defaultAlignmentForFaction(faction: string | null): SeatAlignment {
  if (faction === 'townsfolk' || faction === 'outsider') return 'good'
  if (faction === 'minion' || faction === 'demon') return 'evil'
  return 'unknown'
}

function orderMatchEvents(phases: RawPhase[], events: RawEvent[]): RawEvent[] {
  if (events.length <= 1) return events.slice()
  const ordered: RawEvent[] = []
  const seen = new Set<string>()
  for (const phase of phases) {
    if (!phase.id) continue
    for (const evt of events) {
      if (evt.phaseId === phase.id && evt.id) {
        ordered.push(evt)
        seen.add(evt.id)
      }
    }
  }
  for (const evt of events) {
    if (!evt.id || !seen.has(evt.id)) ordered.push(evt)
  }
  return ordered
}

function inferWinnerFromEvents(orderedEvents: RawEvent[]): 'good' | 'evil' | null {
  let latest: 'good' | 'evil' | null = null
  for (const evt of orderedEvents) {
    if (!evt.text) continue
    const plain = stripColorMarkup(evt.text).trim()
    if (!plain) continue
    const sentences = plain.split(/[\n。！？!?;；]+/u).map((s) => s.trim()).filter(Boolean)
    for (const sentence of sentences) {
      const explicit = /(?:游戏结束|宣布|\bgame\s+over\b|\bannounced?\b)/iu.test(sentence)
      if (HYPOTHETICAL_PREFIX_RE.test(sentence) && !explicit) continue
      const g = GOOD_WIN_RE.exec(sentence)
      const gOk = g !== null && !NEGATION_BEFORE_RE.test(sentence.slice(0, g.index))
      const e = EVIL_WIN_RE.exec(sentence)
      const eOk = e !== null && !NEGATION_BEFORE_RE.test(sentence.slice(0, e.index))
      if (gOk && eOk) latest = g.index >= e.index ? 'good' : 'evil'
      else if (gOk) latest = 'good'
      else if (eOk) latest = 'evil'
    }
  }
  return latest
}

/** Extract normalized seat rows (with real role, alignment, and win state) from stored match JSON. */
export function extractSeatsFromMatchJson(
  bodyJson: string,
  snapshotJson: string,
  storedWinner?: string | null,
): ExtractedSeatSnapshot[] {
  let match: RawMatchDoc
  let script: RawScriptDoc
  try {
    match = JSON.parse(bodyJson) as RawMatchDoc
    script = JSON.parse(snapshotJson) as RawScriptDoc
  } catch {
    return []
  }
  if (!match || typeof match !== 'object') return []

  const players = Array.isArray(match.players) ? match.players : []
  if (players.length === 0) return []

  const roleById = new Map<string, RawRoleDef>()
  if (script && typeof script === 'object' && Array.isArray(script.roles)) {
    for (const role of script.roles) {
      if (role && typeof role.id === 'string' && role.id.trim()) {
        roleById.set(role.id, role)
      }
    }
  }

  const phases = Array.isArray(match.phases) ? match.phases : []
  const events = Array.isArray(match.events) ? match.events : []
  const orderedEvents = orderMatchEvents(phases, events)

  const validIds = new Set<string>()
  for (const p of players) {
    if (p && typeof p.id === 'string' && p.id.trim()) validIds.add(p.id)
  }

  const alignMap = new Map<string, 'good' | 'evil'>()
  for (const evt of orderedEvents) {
    const plain = stripColorMarkup(evt.text ?? '')
    if (!plain) continue
    const clauses = plain.split(/[\n。！？!?;；，,]+/u).map((c) => c.trim()).filter(Boolean)
    for (const clause of clauses) {
      const refIds: string[] = []
      PLAYER_REF_RE.lastIndex = 0
      let m: RegExpExecArray | null
      while ((m = PLAYER_REF_RE.exec(clause)) !== null) {
        if (m[1] && validIds.has(m[1])) refIds.push(m[1])
      }
      const fallbackTargets = (evt.targetPlayerIds ?? evt.actorPlayerIds ?? []).filter((id) =>
        validIds.has(id),
      )
      const recipients = refIds.length > 0 ? refIds : fallbackTargets
      if (recipients.length === 0) continue
      if (ALIGN_TO_EVIL_RE.test(clause)) {
        for (const pid of recipients) alignMap.set(pid, 'evil')
      } else if (ALIGN_TO_GOOD_RE.test(clause)) {
        for (const pid of recipients) alignMap.set(pid, 'good')
      }
    }
  }

  const rawWinner = match.outcome?.winner ?? storedWinner ?? null
  let effectiveWinner: 'good' | 'evil' | null =
    rawWinner === 'good' || rawWinner === 'evil' ? rawWinner : null
  if (match.meta?.outcomeSource !== 'manual') {
    const fromEvents = inferWinnerFromEvents(orderedEvents)
    if (fromEvents) effectiveWinner = fromEvents
  }

  const seats: ExtractedSeatSnapshot[] = []
  players.forEach((p, idx) => {
    if (!p || typeof p.id !== 'string' || !p.id.trim()) return
    const seatIndex =
      typeof p.seatIndex === 'number' && Number.isFinite(p.seatIndex)
        ? Math.max(0, Math.floor(p.seatIndex))
        : idx
    const seatName = typeof p.name === 'string' && p.name.trim() ? p.name.trim() : `${seatIndex + 1}号`
    const seatAlias = typeof p.alias === 'string' && p.alias.trim() ? p.alias.trim() : null

    const actualRoleId =
      (typeof p.cognitiveOverrideRoleId === 'string' && p.cognitiveOverrideRoleId.trim()) ||
      (typeof p.roleId === 'string' && p.roleId.trim()) ||
      null

    let roleName: string | null = null
    let faction: string | null = null
    if (actualRoleId) {
      const roleDef = roleById.get(actualRoleId)
      if (roleDef) {
        const official = resolveOfficialRole({
          id: actualRoleId,
          name: roleDef.name ?? actualRoleId,
          faction: roleDef.faction,
        })
        roleName = official?.nameZh ?? (roleDef.name?.trim() || actualRoleId)
        faction = official?.faction ?? (roleDef.faction ?? null)
      } else {
        const official = resolveOfficialRole({ id: actualRoleId, name: actualRoleId })
        roleName = official?.nameZh ?? actualRoleId
        faction = official?.faction ?? null
      }
    }

    const alignment = alignMap.get(p.id) ?? defaultAlignmentForFaction(faction)
    const won: boolean | null =
      (effectiveWinner === 'good' || effectiveWinner === 'evil') &&
      (alignment === 'good' || alignment === 'evil')
        ? effectiveWinner === alignment
        : null

    seats.push({
      seatPlayerId: p.id,
      seatIndex,
      seatName,
      seatAlias,
      roleId: actualRoleId,
      roleName,
      faction,
      alignment,
      won,
    })
  })

  seats.sort((a, b) => a.seatIndex - b.seatIndex)
  return seats
}

function normalizeNameKey(raw: string): string {
  return raw.trim().toLowerCase()
}

/**
 * Compute seat IDs that likely belong to the current logged-in viewer based on
 * `displayName`, `handle`, and their saved `user_preferences.player_aliases_json`.
 */
export function computeSuggestedSeatPlayerIds(params: {
  seats: ReadonlyArray<ExtractedSeatSnapshot>
  approvedSeatIds: ReadonlySet<string>
  viewerDisplayName: string
  viewerHandle: string
  playerAliasesJson: string | null
}): string[] {
  const aliasMap = new Map<string, string>()
  if (params.playerAliasesJson) {
    try {
      const parsed = JSON.parse(params.playerAliasesJson) as unknown
      if (isPlainObject(parsed)) {
        for (const [rawKey, rawVal] of Object.entries(parsed)) {
          if (typeof rawVal !== 'string') continue
          const k = normalizeNameKey(rawKey)
          const v = normalizeNameKey(rawVal)
          if (k && v && k !== v) aliasMap.set(k, v)
        }
      }
    } catch {
      // ignore malformed alias json
    }
  }

  const resolveCanonical = (raw: string): string => {
    let cur = normalizeNameKey(raw)
    const visited = new Set<string>([cur])
    while (cur) {
      const next = aliasMap.get(cur)
      if (!next || visited.has(next)) break
      visited.add(next)
      cur = next
    }
    return cur
  }

  const viewerKeys = new Set<string>()
  const addViewerKey = (raw: string) => {
    const key = normalizeNameKey(raw)
    if (!key) return
    viewerKeys.add(key)
    const canonical = resolveCanonical(key)
    if (canonical) viewerKeys.add(canonical)
  }

  addViewerKey(params.viewerDisplayName)
  addViewerKey(params.viewerHandle)

  // Also include any alias source whose target canonical resolves to one of the viewer keys
  for (const [src] of aliasMap.entries()) {
    const canon = resolveCanonical(src)
    if (viewerKeys.has(canon)) {
      viewerKeys.add(src)
    }
  }

  const suggested: string[] = []
  for (const seat of params.seats) {
    if (params.approvedSeatIds.has(seat.seatPlayerId)) continue
    const candidates = [seat.seatName, ...(seat.seatAlias ? [seat.seatAlias] : [])]
    const hit = candidates.some((name) => {
      const norm = normalizeNameKey(name)
      if (!norm) return false
      if (viewerKeys.has(norm)) return true
      const canon = resolveCanonical(norm)
      return Boolean(canon && viewerKeys.has(canon))
    })
    if (hit) {
      suggested.push(seat.seatPlayerId)
    }
  }
  return suggested
}
