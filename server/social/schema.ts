import crypto from 'node:crypto'
import type { GroupBadgeTone, ProfileVisibility, UserGroupBadge } from '../accounts/schema.ts'
import {
  validateClientId,
  validateMatchUpsertBody,
  validateScriptUpsertBody,
  type ValidMatchUpsertInput,
  type ValidScriptUpsertInput,
} from '../sync/schema.ts'

export type ShareKind = 'match' | 'script'
export type ItemVisibility = 'private' | 'unlisted' | 'public'

export const SHARE_KINDS: readonly ShareKind[] = ['match', 'script']
export const ITEM_VISIBILITIES: readonly ItemVisibility[] = ['private', 'unlisted', 'public']
export const MAX_ACTIVE_SHARES_PER_USER = 200
export const SHARE_SLUG_LENGTH = 10
export const SHARE_PASSCODE_MIN_LEN = 4
export const SHARE_PASSCODE_MAX_LEN = 32
export const MAX_SHARE_EXPIRES_DAYS = 365
export const MAX_SEARCH_LIMIT = 50
export const DEFAULT_SEARCH_LIMIT = 24

const SLUG_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
const SHARE_SLUG_RE = /^[a-zA-Z0-9_-]{6,32}$/

export interface SocialValidationError {
  ok: false
  status: number
  error: string
}

export type SocialValidationResult<T> = { ok: true; value: T } | SocialValidationError

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Generate a URL-safe 10-character share slug using CSPRNG bytes. */
export function generateShareSlug(length = SHARE_SLUG_LENGTH): string {
  const bytes = crypto.randomBytes(length)
  let out = ''
  for (let i = 0; i < length; i++) {
    out += SLUG_ALPHABET[bytes[i]! % SLUG_ALPHABET.length]!
  }
  return out
}

export function isShareExpired(expiresAt: string | null, nowIso: string): boolean {
  if (!expiresAt) return false
  return expiresAt <= nowIso
}

export function validateHandleParam(raw: unknown): SocialValidationResult<string> {
  if (typeof raw !== 'string') {
    return { ok: false, status: 400, error: '无效的用户名' }
  }
  const clean = raw.trim().toLowerCase()
  if (!clean || clean.length > 32 || !/^[a-z0-9_-]+$/.test(clean)) {
    return { ok: false, status: 400, error: '用户名格式无效' }
  }
  return { ok: true, value: clean }
}

export function validateShareSlugParam(raw: unknown): SocialValidationResult<string> {
  if (typeof raw !== 'string') {
    return { ok: false, status: 400, error: '无效的分享链接' }
  }
  const clean = raw.trim()
  if (!SHARE_SLUG_RE.test(clean)) {
    return { ok: false, status: 400, error: '分享链接格式无效' }
  }
  return { ok: true, value: clean }
}

export function validateVisibilityKind(raw: unknown): ShareKind | null {
  return raw === 'match' || raw === 'script' ? raw : null
}

export function validateBatchVisibilityPatch(
  body: unknown,
): SocialValidationResult<'public' | 'private'> {
  const obj = isPlainObject(body) ? body : null
  if (!obj) {
    return { ok: false, status: 400, error: '请求体格式无效' }
  }
  const vis = typeof obj.visibility === 'string' ? obj.visibility.trim() : ''
  if (vis !== 'public' && vis !== 'private') {
    return { ok: false, status: 400, error: '批量可见性仅支持设为公开或私密' }
  }
  return { ok: true, value: vis }
}

export function validateVisibilityPatch(body: unknown): SocialValidationResult<ItemVisibility> {
  const obj = isPlainObject(body) ? body : null
  if (!obj) {
    return { ok: false, status: 400, error: '请求体格式无效' }
  }
  const vis = typeof obj.visibility === 'string' ? obj.visibility.trim() : ''
  if (!(ITEM_VISIBILITIES as readonly string[]).includes(vis)) {
    return { ok: false, status: 400, error: '无效的可见性设置' }
  }
  return { ok: true, value: vis as ItemVisibility }
}

export interface ValidCreateShareInput {
  kind: ShareKind
  clientId: string
  title: string | null
  passcode: string | null
  defaultBlind: boolean
  allowImport: boolean
  expiresInDays: number | null
  inlineMatch: ValidMatchUpsertInput | null
  inlineScript: ValidScriptUpsertInput | null
}

export function validateCreateShareInput(body: unknown): SocialValidationResult<ValidCreateShareInput> {
  const obj = isPlainObject(body) ? body : null
  if (!obj) {
    return { ok: false, status: 400, error: '请求体格式无效' }
  }
  const kind = validateVisibilityKind(obj.kind)
  if (!kind) {
    return { ok: false, status: 400, error: '分享类型须为 match 或 script' }
  }
  const idCheck = validateClientId(obj.clientId)
  if (!idCheck.ok) return idCheck

  let title: string | null = null
  if (obj.title !== undefined && obj.title !== null) {
    if (typeof obj.title !== 'string') {
      return { ok: false, status: 400, error: '分享标题须为字符串' }
    }
    const cleanTitle = obj.title.trim().slice(0, 120)
    title = cleanTitle || null
  }

  let passcode: string | null = null
  if (obj.passcode !== undefined && obj.passcode !== null && obj.passcode !== '') {
    if (typeof obj.passcode !== 'string') {
      return { ok: false, status: 400, error: '访问密码格式无效' }
    }
    if (
      obj.passcode.trim().length < SHARE_PASSCODE_MIN_LEN ||
      obj.passcode.length > SHARE_PASSCODE_MAX_LEN
    ) {
      return {
        ok: false,
        status: 400,
        error: `访问密码长度须为 ${SHARE_PASSCODE_MIN_LEN}–${SHARE_PASSCODE_MAX_LEN} 位`,
      }
    }
    passcode = obj.passcode
  }

  const defaultBlind = obj.defaultBlind === true
  const allowImport = obj.allowImport === undefined ? true : obj.allowImport === true

  let expiresInDays: number | null = null
  if (obj.expiresInDays !== undefined && obj.expiresInDays !== null && obj.expiresInDays !== '') {
    const days = typeof obj.expiresInDays === 'number' ? Math.floor(obj.expiresInDays) : NaN
    if (!Number.isFinite(days) || days < 1 || days > MAX_SHARE_EXPIRES_DAYS) {
      return {
        ok: false,
        status: 400,
        error: `有效天数须在 1–${MAX_SHARE_EXPIRES_DAYS} 之间`,
      }
    }
    expiresInDays = days
  }

  let inlineMatch: ValidMatchUpsertInput | null = null
  let inlineScript: ValidScriptUpsertInput | null = null

  if (kind === 'match' && obj.match !== undefined && obj.match !== null) {
    const checked = validateMatchUpsertBody(idCheck.value, {
      baseVersion: null,
      match: obj.match,
    })
    if (!checked.ok) return checked
    inlineMatch = checked.value
  } else if (kind === 'script' && obj.script !== undefined && obj.script !== null) {
    const checked = validateScriptUpsertBody(idCheck.value, {
      baseVersion: null,
      script: obj.script,
    })
    if (!checked.ok) return checked
    inlineScript = checked.value
  }

  return {
    ok: true,
    value: {
      kind,
      clientId: idCheck.value,
      title,
      passcode,
      defaultBlind,
      allowImport,
      expiresInDays,
      inlineMatch,
      inlineScript,
    },
  }
}

export interface ValidUpdateShareInput {
  passcode?: string | null
  defaultBlind?: boolean
  allowImport?: boolean
  revoked?: boolean
}

export function validateUpdateShareInput(body: unknown): SocialValidationResult<ValidUpdateShareInput> {
  const obj = isPlainObject(body) ? body : null
  if (!obj) {
    return { ok: false, status: 400, error: '请求体格式无效' }
  }
  const patch: ValidUpdateShareInput = {}

  if ('passcode' in obj) {
    if (obj.passcode === null || obj.passcode === '') {
      patch.passcode = null
    } else if (typeof obj.passcode === 'string') {
      if (
        obj.passcode.trim().length < SHARE_PASSCODE_MIN_LEN ||
        obj.passcode.length > SHARE_PASSCODE_MAX_LEN
      ) {
        return {
          ok: false,
          status: 400,
          error: `访问密码长度须为 ${SHARE_PASSCODE_MIN_LEN}–${SHARE_PASSCODE_MAX_LEN} 位`,
        }
      }
      patch.passcode = obj.passcode
    } else {
      return { ok: false, status: 400, error: '访问密码格式无效' }
    }
  }
  if ('defaultBlind' in obj) {
    if (typeof obj.defaultBlind !== 'boolean') {
      return { ok: false, status: 400, error: 'defaultBlind 须为布尔值' }
    }
    patch.defaultBlind = obj.defaultBlind
  }
  if ('allowImport' in obj) {
    if (typeof obj.allowImport !== 'boolean') {
      return { ok: false, status: 400, error: 'allowImport 须为布尔值' }
    }
    patch.allowImport = obj.allowImport
  }
  if ('revoked' in obj) {
    if (typeof obj.revoked !== 'boolean') {
      return { ok: false, status: 400, error: 'revoked 须为布尔值' }
    }
    patch.revoked = obj.revoked
  }
  if (Object.keys(patch).length === 0) {
    return { ok: false, status: 400, error: '没有需要更新的字段' }
  }
  return { ok: true, value: patch }
}

export function validatePasscodeVerifyInput(body: unknown): SocialValidationResult<string> {
  const obj = isPlainObject(body) ? body : null
  if (!obj || typeof obj.passcode !== 'string' || obj.passcode.length === 0 || obj.passcode.length > 64) {
    return { ok: false, status: 400, error: '请输入访问密码' }
  }
  return { ok: true, value: obj.passcode }
}

export interface ProfileSearchItem {
  handle: string
  displayName: string
  folioTitle: string
  bio: string
  avatarUrl: string | null
  profileVisibility: ProfileVisibility
  groupBadge: UserGroupBadge | null
  publicMatchCount: number
  publicScriptCount: number
  isBookmarked: boolean
}

export interface PublicProfileMatchSummary {
  clientId: string
  title: string | null
  scriptName: string
  scriptVersion: string | null
  playerCount: number
  eventCount: number
  winner: string | null
  updatedAt: string
  createdAt: string
  shareSlug: string | null
}

export interface PublicProfileScriptSummary {
  clientId: string
  name: string
  scriptVersion: string | null
  roleCount: number
  quickActionCount: number
  updatedAt: string
}

export interface PublicProfileStats {
  totalMatches: number
  goodWins: number
  evilWins: number
  otherCount: number
  totalPlayers: number
  topScripts: Array<{
    scriptName: string
    count: number
    goodWins: number
    evilWins: number
  }>
}

export interface PublicProfileAuthor {
  handle: string
  displayName: string
  folioTitle: string
  avatarUrl: string | null
  profileVisibility: ProfileVisibility
  groupBadge: UserGroupBadge | null
}

export const PUBLIC_MATCH_WINNER_FILTERS = ['all', 'good', 'evil', 'ongoing'] as const
export type PublicMatchWinnerFilter = (typeof PUBLIC_MATCH_WINNER_FILTERS)[number]

export interface PublicMatchesFeedQuery {
  q: string
  scriptName: string
  winner: PublicMatchWinnerFilter
  handle?: string
  date?: string
  page: number
  pageSize: number
}

export interface PublicStorytellersFeedQuery {
  q: string
  scriptName: string
  winner: PublicMatchWinnerFilter
  bookmarkedOnly: boolean
}

export interface PublicStorytellerFolioPreviewMatch {
  clientId: string
  title: string | null
  scriptName: string
  scriptVersion: string | null
  playerCount: number
  eventCount: number
  winner: 'good' | 'evil' | 'other' | 'unset' | null
  updatedAt: string
}

export interface PublicStorytellerFolioItem {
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
  topScripts: Array<{ scriptName: string; count: number }>
  previewMatches: PublicStorytellerFolioPreviewMatch[]
}

export interface PublicStorytellersFeedResponse {
  items: PublicStorytellerFolioItem[]
  totalStorytellers: number
  totalMatchingMatches: number
  availableScripts: Array<{ scriptName: string; count: number }>
}

export interface PublicMatchFeedItem {
  clientId: string
  title: string | null
  scriptName: string
  scriptVersion: string | null
  playerCount: number
  eventCount: number
  winner: string | null
  createdAt: string
  updatedAt: string
  author: {
    handle: string
    displayName: string
    avatarUrl: string | null
    groupBadge: UserGroupBadge | null
  }
}

export interface PublicMatchesTimelineBucket {
  date: string
  count: number
  goodWins: number
  evilWins: number
  otherCount: number
}

export interface PublicMatchesFeedResult {
  items: PublicMatchFeedItem[]
  total: number
  page: number
  pageSize: number
  availableScripts: Array<{ scriptName: string; count: number }>
  timelineBuckets: PublicMatchesTimelineBucket[]
}

export interface MyMatchVisibilityItem {
  clientId: string
  title: string | null
  scriptName: string
  scriptVersion: string | null
  playerCount: number
  eventCount: number
  winner: string | null
  isSample: boolean
  visibility: ItemVisibility
  createdAt: string
  updatedAt: string
}

export interface PublicPlazaTeaserFolioItem {
  folioTitle: string
  displayName: string
  publicMatchCount: number
  topScripts: string[]
  groupBadgeTone: GroupBadgeTone | null
  seedKey: string
}

export interface PublicPlazaTeaserPayload {
  totalStorytellers: number
  totalPublicMatches: number
  topScripts: Array<{ scriptName: string; count: number }>
  featuredFolios: PublicPlazaTeaserFolioItem[]
  generatedAt: string
}

export function parsePublicMatchesFeedQuery(
  raw: Record<string, unknown>,
): PublicMatchesFeedQuery {
  const q = typeof raw.q === 'string' ? raw.q.trim().slice(0, 80) : ''
  const scriptName = typeof raw.scriptName === 'string' ? raw.scriptName.trim().slice(0, 120) : ''
  const rawWinner = typeof raw.winner === 'string' ? raw.winner.trim() : 'all'
  const winner: PublicMatchWinnerFilter = (
    PUBLIC_MATCH_WINNER_FILTERS as readonly string[]
  ).includes(rawWinner)
    ? (rawWinner as PublicMatchWinnerFilter)
    : 'all'
  const normalizedHandle =
    typeof raw.handle === 'string'
      ? raw.handle.trim().replace(/^@+/, '').trim().toLowerCase().slice(0, 32)
      : ''
  const rawDate = typeof raw.date === 'string' ? raw.date.trim() : ''
  const date = /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : ''
  const parsedPage =
    typeof raw.page === 'string' || typeof raw.page === 'number'
      ? Number.parseInt(String(raw.page), 10)
      : 1
  const parsedSize =
    typeof raw.pageSize === 'string' || typeof raw.pageSize === 'number'
      ? Number.parseInt(String(raw.pageSize), 10)
      : 20
  const page = Number.isFinite(parsedPage) ? Math.max(1, parsedPage) : 1
  const pageSize = Number.isFinite(parsedSize) ? Math.max(1, Math.min(50, parsedSize)) : 20
  return {
    q,
    scriptName,
    winner,
    ...(normalizedHandle ? { handle: normalizedHandle } : {}),
    ...(date ? { date } : {}),
    page,
    pageSize,
  }
}

export function parsePublicStorytellersFeedQuery(
  raw: Record<string, unknown>,
): PublicStorytellersFeedQuery {
  const q = typeof raw.q === 'string' ? raw.q.trim().slice(0, 80) : ''
  const scriptName = typeof raw.scriptName === 'string' ? raw.scriptName.trim().slice(0, 120) : ''
  const rawWinner = typeof raw.winner === 'string' ? raw.winner.trim() : 'all'
  const winner: PublicMatchWinnerFilter = (
    PUBLIC_MATCH_WINNER_FILTERS as readonly string[]
  ).includes(rawWinner)
    ? (rawWinner as PublicMatchWinnerFilter)
    : 'all'
  const rawBookmarked = raw.bookmarkedOnly
  const bookmarkedOnly =
    rawBookmarked === true ||
    rawBookmarked === 1 ||
    (typeof rawBookmarked === 'string' &&
      ['1', 'true'].includes(rawBookmarked.trim().toLowerCase()))
  return { q, scriptName, winner, bookmarkedOnly }
}

export interface OwnerShareItem {
  id: string
  slug: string
  kind: ShareKind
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
  updatedAt: string
}

export interface PublicShareMeta {
  slug: string
  kind: ShareKind
  title: string | null
  scriptName: string
  scriptVersion: string | null
  hasPasscode: boolean
  defaultBlind: boolean
  allowImport: boolean
  viewCount: number
  expiresAt: string | null
  createdAt: string
  author: PublicProfileAuthor
}
