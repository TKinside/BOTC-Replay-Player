import type { Match, SavedCustomScript } from '@/domain'
import {
  normalizeHandleInput,
  type GroupBadgeTone,
  type ProfileVisibility,
  type UserGroupBadge,
} from './accountContent'

export type { ProfileVisibility }

export type SocialItemKind = 'match' | 'script'
export type SocialItemVisibility = 'private' | 'unlisted' | 'public'

export interface PublicAuthorSummary {
  handle: string
  displayName: string
  folioTitle?: string
  avatarUrl: string | null
  profileVisibility: ProfileVisibility
  groupBadge?: UserGroupBadge | null
}

export interface StorytellerDirectoryItem {
  handle: string
  displayName: string
  folioTitle?: string
  bio: string
  avatarUrl: string | null
  profileVisibility: ProfileVisibility
  groupBadge?: UserGroupBadge | null
  publicMatchCount: number
  publicScriptCount: number
  isBookmarked?: boolean
  bookmarkedAt?: string | null
}

export interface PublicProfile {
  handle: string
  displayName: string
  folioTitle?: string
  bio: string
  avatarUrl: string | null
  profileVisibility: ProfileVisibility
  groupBadge?: UserGroupBadge | null
  showStatsOnProfile: boolean
  createdAt: string
}

export interface ProfileTopScriptItem {
  scriptName: string
  count: number
  goodWins?: number
  evilWins?: number
}

export interface ProfileStatsSummary {
  totalMatches: number
  goodWins: number
  evilWins: number
  otherCount: number
  totalPlayers?: number
  topScripts: ProfileTopScriptItem[]
}

export interface PublicProfileMatchSummary {
  clientId: string
  title: string
  scriptName: string
  scriptVersion: string | null
  playerCount: number
  eventCount: number
  winner: 'good' | 'evil' | 'other' | 'unset' | null
  createdAt?: string
  updatedAt: string
  shareSlug?: string | null
}

export interface PublicProfileScriptSummary {
  clientId: string
  name: string
  scriptVersion: string | null
  roleCount: number
  quickActionCount: number
  updatedAt: string
}

export interface ProfileOwnerTotals {
  totalMatches: number
  publicMatches: number
  totalScripts: number
  publicScripts: number
}

export interface PublicProfileResponse {
  profile: PublicProfile
  isOwner: boolean
  isBookmarked: boolean
  stats: ProfileStatsSummary | null
  ownerTotals?: ProfileOwnerTotals
  matches: PublicProfileMatchSummary[]
  scripts: PublicProfileScriptSummary[]
}

export type PublicMatchWinnerFilter = 'all' | 'good' | 'evil' | 'ongoing'

export interface PublicMatchFeedItem {
  clientId: string
  title: string | null
  scriptName: string
  scriptVersion: string | null
  playerCount: number
  eventCount: number
  winner: 'good' | 'evil' | 'other' | 'unset' | null
  createdAt: string
  updatedAt: string
  author: {
    handle: string
    displayName: string
    avatarUrl?: string | null
    groupBadge?: UserGroupBadge | null
  }
}

export interface PublicMatchesTimelineBucket {
  date: string
  count: number
  goodWins: number
  evilWins: number
  otherCount: number
}

export interface PublicMatchesFeedResponse {
  items: PublicMatchFeedItem[]
  total: number
  page: number
  pageSize: number
  availableScripts: Array<{ scriptName: string; count: number }>
  timelineBuckets?: PublicMatchesTimelineBucket[]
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
  folioTitle?: string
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

export interface MyMatchVisibilityItem {
  clientId: string
  title: string | null
  scriptName: string
  scriptVersion: string | null
  playerCount: number
  eventCount: number
  winner: string | null
  isSample: boolean
  visibility: SocialItemVisibility
  createdAt: string
  updatedAt: string
}

export interface ShareRecordSummary {
  id: string
  slug: string
  kind: SocialItemKind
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
  kind: SocialItemKind
  title: string | null
  scriptName: string
  scriptVersion: string | null
  hasPasscode: boolean
  defaultBlind: boolean
  allowImport: boolean
  viewCount: number
  expiresAt: string | null
  createdAt: string
  author: PublicAuthorSummary
}

export type ShareViewResponse =
  | {
      locked: true
      share: PublicShareMeta
    }
  | {
      locked: false
      share: PublicShareMeta
      match?: Match
      script?: SavedCustomScript
    }

export interface PublicPlazaTeaserFolioItem {
  folioTitle: string
  displayName: string
  publicMatchCount: number
  topScripts: string[]
  groupBadgeTone: GroupBadgeTone | null
  seedKey: string
}

export interface PublicPlazaTeaserResponse {
  totalStorytellers: number
  totalPublicMatches: number
  topScripts: Array<{ scriptName: string; count: number }>
  featuredFolios: PublicPlazaTeaserFolioItem[]
  generatedAt: string
}

export const SHARE_PASSCODE_MIN_LEN = 4
export const SHARE_PASSCODE_MAX_LEN = 32

/** Build canonical client-side route path for a share link. */
export function buildSharePath(slug: string): string {
  return `/s/${encodeURIComponent(slug.trim())}`
}

/** Build canonical client-side route path for a storyteller profile page. */
export function buildProfilePath(handle: string): string {
  return `/u/${encodeURIComponent(normalizeHandleInput(handle))}`
}

/** Trim surrounding whitespace from an optional share link passcode. */
export function normalizeSharePasscode(raw: string): string {
  return raw.trim()
}

/** Validate optional share link passcode (empty allowed, otherwise 4–32 chars). */
export function isValidSharePasscode(raw: string): boolean {
  const normalized = normalizeSharePasscode(raw)
  if (!normalized) return true
  return (
    normalized.length >= SHARE_PASSCODE_MIN_LEN &&
    normalized.length <= SHARE_PASSCODE_MAX_LEN
  )
}

const ASCII_WORD_RE = /^[A-Za-z0-9]/

/**
 * Extract a concise parchment crest monogram from a storyteller's display name
 * or fallback handle (1 char for CJK/non-Latin, up to 2 uppercase chars for Latin).
 */
export function extractAvatarMonogram(
  displayName: string | null | undefined,
  handle?: string | null,
): string {
  const source = (displayName ?? '').trim() || (handle ?? '').trim().replace(/^@+/, '')
  if (!source) return '?'
  const chars = Array.from(source)
  const firstChar = chars[0] ?? '?'
  if (!ASCII_WORD_RE.test(firstChar)) {
    return firstChar
  }
  const parts = source.split(/[\s_-]+/).filter(Boolean)
  if (parts.length >= 2) {
    const a = Array.from(parts[0]!)[0] ?? ''
    const b = Array.from(parts[1]!)[0] ?? ''
    if (ASCII_WORD_RE.test(a) && ASCII_WORD_RE.test(b)) {
      return `${a}${b}`.toUpperCase()
    }
  }
  return firstChar.toUpperCase()
}

/** Filter public profile match summaries by title, script name, or version. */
export function filterProfileMatches(
  matches: readonly PublicProfileMatchSummary[],
  query: string,
): PublicProfileMatchSummary[] {
  const q = query.trim().toLowerCase()
  if (!q) return matches.slice()
  return matches.filter((m) => {
    const title = m.title.toLowerCase()
    const scriptName = m.scriptName.toLowerCase()
    const version = (m.scriptVersion ?? '').toLowerCase()
    return title.includes(q) || scriptName.includes(q) || version.includes(q)
  })
}

/** Filter public profile script summaries by name or version. */
export function filterProfileScripts(
  scripts: readonly PublicProfileScriptSummary[],
  query: string,
): PublicProfileScriptSummary[] {
  const q = query.trim().toLowerCase()
  if (!q) return scripts.slice()
  return scripts.filter((s) => {
    const name = s.name.toLowerCase()
    const version = (s.scriptVersion ?? '').toLowerCase()
    return name.includes(q) || version.includes(q)
  })
}

/** Format share link expiration timestamp into a compact human-readable label. */
export function formatShareExpiry(
  expiresAt: string | null | undefined,
  locale: 'zh-CN' | 'en' = 'zh-CN',
  nowMs = Date.now(),
): string {
  const isEn = locale === 'en'
  if (!expiresAt) return isEn ? 'Never expires' : '永久有效'
  const ts = Date.parse(expiresAt)
  if (!Number.isFinite(ts)) return ''
  const diffMs = ts - nowMs
  if (diffMs <= 0) return isEn ? 'Expired' : '已过期'
  const hourMs = 3_600_000
  const dayMs = 86_400_000
  if (diffMs < dayMs) {
    const hours = Math.max(1, Math.ceil(diffMs / hourMs))
    return isEn ? `Expires in ${hours}h` : `${hours} 小时后过期`
  }
  const days = Math.ceil(diffMs / dayMs)
  return isEn ? `Expires in ${days}d` : `${days} 天后过期`
}

/** Returns true when a share link is neither revoked nor past its expiry time. */
export function isShareActive(
  share: Pick<ShareRecordSummary, 'revokedAt' | 'expiresAt'>,
  nowMs = Date.now(),
): boolean {
  if (share.revokedAt) return false
  if (!share.expiresAt) return true
  const ts = Date.parse(share.expiresAt)
  if (!Number.isFinite(ts)) return true
  return ts > nowMs
}

/** Compute clamped 0..100 integer win rate percentage. */
export function computeWinRatePercent(wins: number, total: number): number {
  if (!Number.isFinite(wins) || !Number.isFinite(total) || total <= 0) return 0
  return Math.max(0, Math.min(100, Math.round((wins / total) * 100)))
}
