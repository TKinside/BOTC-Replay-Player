export const GLOBAL_STATS_TIME_RANGES = ['all', '30d', '90d', 'year'] as const
export type GlobalStatsTimeRange = (typeof GLOBAL_STATS_TIME_RANGES)[number]

export const GLOBAL_STATS_PLAYER_BUCKETS = ['all', '5-6', '7-9', '10-12', '13+'] as const
export type GlobalStatsPlayerBucketFilter = (typeof GLOBAL_STATS_PLAYER_BUCKETS)[number]

export const GLOBAL_STATS_SCOPES = ['all', 'official', 'custom'] as const
export type GlobalStatsScope = (typeof GLOBAL_STATS_SCOPES)[number]

export const GLOBAL_STATS_FACTIONS = [
  'all',
  'townsfolk',
  'outsider',
  'minion',
  'demon',
  'traveler',
] as const
export type GlobalStatsFactionFilter = (typeof GLOBAL_STATS_FACTIONS)[number]

export const SCRIPT_KEY_RE = /^(?:official:[a-z0-9_-]{1,32}|custom:[0-9a-f]{16})$/

export interface GlobalStatsQuery {
  timeRange: GlobalStatsTimeRange
  playerBucket: GlobalStatsPlayerBucketFilter
  scope: GlobalStatsScope
  minMatches: number
  scriptKey: string | null
  faction: GlobalStatsFactionFilter
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; status: number; error: string }

function parseEnum<T extends string>(
  raw: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  if (typeof raw !== 'string') return fallback
  const trimmed = raw.trim()
  return (allowed as readonly string[]).includes(trimmed) ? (trimmed as T) : fallback
}

export function parseGlobalStatsQuery(raw: Record<string, unknown>): GlobalStatsQuery {
  const timeRange = parseEnum(raw.timeRange, GLOBAL_STATS_TIME_RANGES, 'all')
  const playerBucket = parseEnum(raw.playerBucket, GLOBAL_STATS_PLAYER_BUCKETS, 'all')
  const scope = parseEnum(raw.scope, GLOBAL_STATS_SCOPES, 'all')
  const faction = parseEnum(raw.faction, GLOBAL_STATS_FACTIONS, 'all')

  let minMatches = 3
  if (typeof raw.minMatches === 'string' || typeof raw.minMatches === 'number') {
    const parsed = Number.parseInt(String(raw.minMatches), 10)
    if (Number.isFinite(parsed)) {
      minMatches = Math.max(1, Math.min(100, parsed))
    }
  }

  let scriptKey: string | null = null
  if (typeof raw.scriptKey === 'string') {
    const trimmed = raw.scriptKey.trim()
    if (SCRIPT_KEY_RE.test(trimmed)) {
      scriptKey = trimmed
    }
  }

  return { timeRange, playerBucket, scope, minMatches, scriptKey, faction }
}

export function validateScriptKeyParam(raw: unknown): ValidationResult<string> {
  if (typeof raw !== 'string' || !SCRIPT_KEY_RE.test(raw.trim())) {
    return { ok: false, status: 400, error: '无效的剧本标识' }
  }
  return { ok: true, value: raw.trim() }
}

export function validatePreferencesBody(body: unknown): ValidationResult<{ statsOptIn: boolean }> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, status: 400, error: '请求体格式无效' }
  }
  const value = (body as Record<string, unknown>).statsOptIn
  if (typeof value !== 'boolean') {
    return { ok: false, status: 400, error: 'statsOptIn 须为布尔值' }
  }
  return { ok: true, value: { statsOptIn: value } }
}

export function validateIncludeBody(body: unknown): ValidationResult<{ include: boolean }> {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { ok: false, status: 400, error: '请求体格式无效' }
  }
  const value = (body as Record<string, unknown>).include
  if (typeof value !== 'boolean') {
    return { ok: false, status: 400, error: 'include 须为布尔值' }
  }
  return { ok: true, value: { include: value } }
}

export function resolveTimeRangeCutoffIso(
  timeRange: GlobalStatsTimeRange,
  nowMs = Date.now(),
): string | null {
  if (timeRange === 'all') return null
  if (timeRange === '30d') return new Date(nowMs - 30 * 24 * 60 * 60 * 1000).toISOString()
  if (timeRange === '90d') return new Date(nowMs - 90 * 24 * 60 * 60 * 1000).toISOString()
  const d = new Date(nowMs)
  return new Date(Date.UTC(d.getUTCFullYear(), 0, 1)).toISOString()
}

export interface GlobalStatsTeaserScriptItem {
  scriptKey: string
  nameZh: string
  nameEn: string
  isOfficial: boolean
  matches: number
  goodRate: number | null
  evilRate: number | null
}

export interface GlobalStatsTeaserPayload {
  totalMatches: number
  decidedMatches: number
  storytellerCount: number
  scriptCount: number
  goodWins: number
  evilWins: number
  goodRate: number | null
  evilRate: number | null
  topScripts: GlobalStatsTeaserScriptItem[]
  generatedAt: string
}
