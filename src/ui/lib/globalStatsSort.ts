import { lookupWikiRole } from '@/lib/wikiRoleIndex'
import type {
  GlobalStatsContributorItem,
  GlobalStatsFactionFilter,
  GlobalStatsRoleItem,
  GlobalStatsScriptItem,
} from './globalStatsApi'

export type SortDirection = 'asc' | 'desc'

export interface SortState<K extends string> {
  key: K
  dir: SortDirection
}

export type GlobalScriptSortKey =
  | 'matches'
  | 'storytellerCount'
  | 'goodRate'
  | 'balance'
  | 'avgPlayers'

export type GlobalRoleSortKey =
  | 'appearances'
  | 'pickRate'
  | 'winRate'
  | 'survivalRate'

export type GlobalRoleOriginFilter = 'all' | 'official' | 'custom'

export type GlobalContributorSortKey = 'eligibleMatches' | 'goodRate'

export const DEFAULT_SCRIPT_SORT: SortState<GlobalScriptSortKey> = {
  key: 'matches',
  dir: 'desc',
}

export const DEFAULT_ROLE_SORT: SortState<GlobalRoleSortKey> = {
  key: 'appearances',
  dir: 'desc',
}

export const DEFAULT_CONTRIBUTOR_SORT: SortState<GlobalContributorSortKey> = {
  key: 'eligibleMatches',
  dir: 'desc',
}

/** Balance sorts closest to 50/50 first by default; all other metrics sort descending. */
export function scriptDefaultSortDir(key: GlobalScriptSortKey): SortDirection {
  return key === 'balance' ? 'asc' : 'desc'
}

export function toggleSortState<K extends string>(
  current: SortState<K>,
  nextKey: K,
  getDefaultDir?: (key: K) => SortDirection,
): SortState<K> {
  if (current.key === nextKey) {
    return { key: nextKey, dir: current.dir === 'desc' ? 'asc' : 'desc' }
  }
  return { key: nextKey, dir: getDefaultDir ? getDefaultDir(nextKey) : 'desc' }
}

/** Absolute percentage-point distance from a balanced 50% good win rate. */
export function computeScriptBalanceDelta(goodRate: number | null): number | null {
  if (goodRate === null || !Number.isFinite(goodRate)) return null
  return Math.round(Math.abs(goodRate - 50) * 10) / 10
}

/** Compares nullable numeric metrics while always keeping null/non-finite entries last. */
export function compareNullableNumbers(
  a: number | null,
  b: number | null,
  dir: SortDirection,
): number {
  const aBad = a === null || !Number.isFinite(a)
  const bBad = b === null || !Number.isFinite(b)
  if (aBad && bBad) return 0
  if (aBad) return 1
  if (bBad) return -1
  return dir === 'asc' ? a - b : b - a
}

function getScriptSortValue(
  script: GlobalStatsScriptItem,
  key: GlobalScriptSortKey,
): number | null {
  switch (key) {
    case 'matches':
      return script.matches
    case 'storytellerCount':
      return script.storytellerCount
    case 'goodRate':
      return script.goodRate
    case 'balance':
      return computeScriptBalanceDelta(script.goodRate)
    case 'avgPlayers':
      return script.avgPlayers
  }
}

export function filterAndSortGlobalScripts(
  scripts: readonly GlobalStatsScriptItem[],
  options: {
    query: string
    hideLowDiversity: boolean
    sort: SortState<GlobalScriptSortKey>
  },
): GlobalStatsScriptItem[] {
  const q = options.query.trim().toLowerCase()
  const filtered = scripts.filter((s) => {
    if (options.hideLowDiversity && s.lowDiversity) return false
    if (!q) return true
    return s.nameZh.toLowerCase().includes(q) || s.nameEn.toLowerCase().includes(q)
  })
  return filtered.sort((a, b) => {
    const primary = compareNullableNumbers(
      getScriptSortValue(a, options.sort.key),
      getScriptSortValue(b, options.sort.key),
      options.sort.dir,
    )
    if (primary !== 0) return primary
    if (b.matches !== a.matches) return b.matches - a.matches
    if (b.storytellerCount !== a.storytellerCount) {
      return b.storytellerCount - a.storytellerCount
    }
    return a.nameZh.localeCompare(b.nameZh, 'zh-CN')
  })
}

function extractBareRoleId(roleKey: string): string {
  return roleKey.startsWith('official:') ? roleKey.slice('official:'.length) : roleKey
}

/** Matches localized role names, bare role id, and Chinese wiki aliases. */
export function matchesGlobalRoleQuery(
  role: GlobalStatsRoleItem,
  normalizedQuery: string,
): boolean {
  if (!normalizedQuery) return true
  if (role.nameZh.toLowerCase().includes(normalizedQuery)) return true
  if (role.nameEn.toLowerCase().includes(normalizedQuery)) return true
  const bareId = extractBareRoleId(role.roleKey)
  if (bareId.toLowerCase().includes(normalizedQuery)) return true
  if (role.isOfficial) {
    const wiki = lookupWikiRole({ id: bareId, name: role.nameZh }, 'zh-CN')
    if (wiki?.aliases?.some((alias) => alias.toLowerCase().includes(normalizedQuery))) {
      return true
    }
  }
  return false
}

export function countGlobalRolesByFaction(
  roles: readonly GlobalStatsRoleItem[],
  options: { origin?: GlobalRoleOriginFilter; hideLowDiversity?: boolean } = {},
): Record<GlobalStatsFactionFilter, number> {
  const origin = options.origin ?? 'all'
  const hideLowDiversity = options.hideLowDiversity ?? false
  const counts: Record<GlobalStatsFactionFilter, number> = {
    all: 0,
    townsfolk: 0,
    outsider: 0,
    minion: 0,
    demon: 0,
    traveler: 0,
  }
  for (const r of roles) {
    if (origin === 'official' && !r.isOfficial) continue
    if (origin === 'custom' && r.isOfficial) continue
    if (hideLowDiversity && r.lowDiversity) continue
    counts.all += 1
    if (
      r.faction === 'townsfolk' ||
      r.faction === 'outsider' ||
      r.faction === 'minion' ||
      r.faction === 'demon' ||
      r.faction === 'traveler'
    ) {
      counts[r.faction] += 1
    }
  }
  return counts
}

function getRoleSortValue(
  role: GlobalStatsRoleItem,
  key: GlobalRoleSortKey,
): number | null {
  switch (key) {
    case 'appearances':
      return role.appearances
    case 'pickRate':
      return role.pickRate
    case 'winRate':
      return role.winRate
    case 'survivalRate':
      return role.survivalRate
  }
}

export function filterAndSortGlobalRoles(
  roles: readonly GlobalStatsRoleItem[],
  options: {
    faction: GlobalStatsFactionFilter
    origin?: GlobalRoleOriginFilter
    query: string
    hideLowDiversity?: boolean
    sort: SortState<GlobalRoleSortKey>
  },
): GlobalStatsRoleItem[] {
  const origin = options.origin ?? 'all'
  const hideLowDiversity = options.hideLowDiversity ?? false
  const q = options.query.trim().toLowerCase()
  const filtered = roles.filter((r) => {
    if (origin === 'official' && !r.isOfficial) return false
    if (origin === 'custom' && r.isOfficial) return false
    if (hideLowDiversity && r.lowDiversity) return false
    if (options.faction !== 'all' && r.faction !== options.faction) return false
    return matchesGlobalRoleQuery(r, q)
  })
  return filtered.sort((a, b) => {
    const primary = compareNullableNumbers(
      getRoleSortValue(a, options.sort.key),
      getRoleSortValue(b, options.sort.key),
      options.sort.dir,
    )
    if (primary !== 0) return primary
    if (b.appearances !== a.appearances) return b.appearances - a.appearances
    if (b.wins !== a.wins) return b.wins - a.wins
    return a.nameZh.localeCompare(b.nameZh, 'zh-CN')
  })
}

export function filterAndSortGlobalContributors(
  contributors: readonly GlobalStatsContributorItem[],
  options: {
    query: string
    sort: SortState<GlobalContributorSortKey>
  },
): GlobalStatsContributorItem[] {
  const q = options.query.trim().toLowerCase().replace(/^@+/, '')
  const filtered = q
    ? contributors.filter(
        (c) =>
          c.displayName.toLowerCase().includes(q) ||
          c.handle.toLowerCase().includes(q),
      )
    : contributors.slice()
  return filtered.sort((a, b) => {
    const aVal = options.sort.key === 'eligibleMatches' ? a.eligibleMatches : a.goodRate
    const bVal = options.sort.key === 'eligibleMatches' ? b.eligibleMatches : b.goodRate
    const primary = compareNullableNumbers(aVal, bVal, options.sort.dir)
    if (primary !== 0) return primary
    if (b.eligibleMatches !== a.eligibleMatches) {
      return b.eligibleMatches - a.eligibleMatches
    }
    return a.handle.localeCompare(b.handle)
  })
}
