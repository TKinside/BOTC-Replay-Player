import type { UserGroupBadge } from '@/lib/accountContent'
import { getOrFetch, invalidatePrefix } from './clientSwrCache'

const GLOBAL_STATS_CACHE_PREFIX = 'global-stats:'

/** Invalidate cached global stats responses (defaults to all `global-stats:` keys). */
export function invalidateGlobalStatsCache(
  prefix = GLOBAL_STATS_CACHE_PREFIX,
): void {
  invalidatePrefix(prefix)
}

export type GlobalStatsTimeRange = 'all' | '30d' | '90d' | 'year'
export type GlobalStatsPlayerBucket = 'all' | '5-6' | '7-9' | '10-12' | '13+'
export type GlobalStatsScope = 'all' | 'official' | 'custom'
export type GlobalStatsFactionFilter =
  | 'all'
  | 'townsfolk'
  | 'outsider'
  | 'minion'
  | 'demon'
  | 'traveler'

export interface GlobalStatsFilterParams {
  timeRange: GlobalStatsTimeRange
  playerBucket: GlobalStatsPlayerBucket
  scope: GlobalStatsScope
  minMatches: number
  scriptKey: string
  faction: GlobalStatsFactionFilter
}

export interface GlobalStatsBucketItem {
  bucket: '5-6' | '7-9' | '10-12' | '13+'
  matches: number
  goodWins: number
  evilWins: number
  goodRate: number | null
}

export interface GlobalStatsTrendItem {
  month: string
  matches: number
  goodWins: number
  evilWins: number
  goodRate: number | null
}

export interface GlobalStatsScriptItem {
  scriptKey: string
  nameZh: string
  nameEn: string
  isOfficial: boolean
  matches: number
  storytellerCount: number
  goodWins: number
  evilWins: number
  goodRate: number | null
  avgPlayers: number
  lowDiversity: boolean
}

export interface GlobalStatsRoleItem {
  roleKey: string
  nameZh: string
  nameEn: string
  faction: string
  isOfficial: boolean
  appearances: number
  pickRate: number | null
  storytellerCount: number
  decidedGames: number
  wins: number
  winRate: number | null
  survivedCount: number
  survivalRate: number | null
  lowDiversity: boolean
}

export interface GlobalStatsContributorItem {
  handle: string
  displayName: string
  avatarUrl: string | null
  groupBadge: UserGroupBadge | null
  eligibleMatches: number
  goodRate: number | null
}

export interface GlobalStatsPayload {
  cachedAt: string
  cacheTtlSeconds: number
  overview: {
    eligibleMatches: number
    storytellerCount: number
    goodWins: number
    evilWins: number
    goodRate: number | null
    evilRate: number | null
    avgPlayers: number
    qualifiedScriptsCount: number
    playerBuckets: GlobalStatsBucketItem[]
    monthlyTrend: GlobalStatsTrendItem[]
  }
  scripts: GlobalStatsScriptItem[]
  roles: GlobalStatsRoleItem[]
  contributors: GlobalStatsContributorItem[]
  availableScripts: Array<{
    scriptKey: string
    nameZh: string
    nameEn: string
    isOfficial: boolean
  }>
}

export interface GlobalScriptDetailPayload {
  cachedAt: string
  cacheTtlSeconds: number
  script: GlobalStatsScriptItem
  playerBuckets: GlobalStatsBucketItem[]
  monthlyTrend: GlobalStatsTrendItem[]
  roles: GlobalStatsRoleItem[]
}

export interface MyContributionMatchItem {
  clientId: string
  title: string | null
  scriptName: string
  playedAt: string
  playerCount: number
  effectiveWinner: string
  isEligible: boolean
  includeInGlobalStats: boolean
  visibility: string
}

export interface MyContributionStatusPayload {
  statsOptIn: boolean
  statsExcluded: boolean
  totalCloudMatches: number
  includedMatches: number
  eligibleIncludedMatches: number
  unincludedEligibleMatches: number
  matches: MyContributionMatchItem[]
}

export class GlobalStatsApiError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function requestStatsJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
    ...init,
  })
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>
  if (!res.ok) {
    const msg = typeof data.error === 'string' ? data.error : `HTTP ${res.status}`
    throw new GlobalStatsApiError(res.status, msg)
  }
  return data as T
}

function buildFilterSearch(params: Partial<GlobalStatsFilterParams>): string {
  const qs = new URLSearchParams()
  if (params.timeRange && params.timeRange !== 'all') qs.set('timeRange', params.timeRange)
  if (params.playerBucket && params.playerBucket !== 'all') {
    qs.set('playerBucket', params.playerBucket)
  }
  if (params.scope && params.scope !== 'all') qs.set('scope', params.scope)
  if (params.minMatches !== undefined) qs.set('minMatches', String(params.minMatches))
  if (params.scriptKey) qs.set('scriptKey', params.scriptKey)
  if (params.faction && params.faction !== 'all') qs.set('faction', params.faction)
  const str = qs.toString()
  return str ? `?${str}` : ''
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

export interface GlobalStatsTeaserResponse {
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

export async function fetchGlobalStatsTeaser(
  signal?: AbortSignal,
): Promise<GlobalStatsTeaserResponse> {
  return getOrFetch(
    `${GLOBAL_STATS_CACHE_PREFIX}teaser`,
    () => requestStatsJson<GlobalStatsTeaserResponse>('/api/stats/global/teaser'),
    { signal },
  )
}

export async function fetchGlobalStats(
  params: GlobalStatsFilterParams,
  signal?: AbortSignal,
): Promise<GlobalStatsPayload> {
  const search = buildFilterSearch(params)
  return getOrFetch(
    `${GLOBAL_STATS_CACHE_PREFIX}main:${search}`,
    () => requestStatsJson<GlobalStatsPayload>(`/api/stats/global${search}`),
    { signal },
  )
}

export async function fetchGlobalScriptDetail(
  scriptKey: string,
  params: Pick<GlobalStatsFilterParams, 'timeRange' | 'playerBucket' | 'minMatches'>,
  signal?: AbortSignal,
): Promise<GlobalScriptDetailPayload> {
  return requestStatsJson(
    `/api/stats/global/scripts/${encodeURIComponent(scriptKey)}${buildFilterSearch(params)}`,
    { signal },
  )
}

export async function fetchMyGlobalStatsStatus(
  signal?: AbortSignal,
): Promise<MyContributionStatusPayload> {
  return requestStatsJson('/api/stats/global/me', { signal })
}

export async function updateGlobalStatsPreference(
  statsOptIn: boolean,
): Promise<MyContributionStatusPayload> {
  const res = await requestStatsJson<MyContributionStatusPayload>(
    '/api/stats/global/preferences',
    {
      method: 'PATCH',
      body: JSON.stringify({ statsOptIn }),
    },
  )
  invalidateGlobalStatsCache()
  return res
}

export async function batchUpdateGlobalStatsMatches(
  include: boolean,
): Promise<MyContributionStatusPayload> {
  const res = await requestStatsJson<MyContributionStatusPayload>(
    '/api/stats/global/matches/batch',
    {
      method: 'POST',
      body: JSON.stringify({ include }),
    },
  )
  invalidateGlobalStatsCache()
  return res
}

export async function updateMatchGlobalStatsOptIn(
  clientId: string,
  include: boolean,
): Promise<{ clientId: string; includeInGlobalStats: boolean; isEligible: boolean }> {
  const res = await requestStatsJson<{
    clientId: string
    includeInGlobalStats: boolean
    isEligible: boolean
  }>(`/api/stats/global/matches/${encodeURIComponent(clientId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ include }),
  })
  invalidateGlobalStatsCache()
  return res
}
