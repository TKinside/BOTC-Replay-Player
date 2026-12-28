import { describe, expect, it } from 'vitest'
import type {
  GlobalStatsContributorItem,
  GlobalStatsRoleItem,
  GlobalStatsScriptItem,
} from './globalStatsApi'
import {
  compareNullableNumbers,
  computeScriptBalanceDelta,
  countGlobalRolesByFaction,
  DEFAULT_CONTRIBUTOR_SORT,
  DEFAULT_ROLE_SORT,
  DEFAULT_SCRIPT_SORT,
  filterAndSortGlobalContributors,
  filterAndSortGlobalRoles,
  filterAndSortGlobalScripts,
  scriptDefaultSortDir,
  toggleSortState,
} from './globalStatsSort'

const SAMPLE_SCRIPTS: GlobalStatsScriptItem[] = [
  {
    scriptKey: 'official:tb',
    nameZh: '暗流涌动',
    nameEn: 'Trouble Brewing',
    isOfficial: true,
    matches: 10,
    storytellerCount: 3,
    goodWins: 5,
    evilWins: 5,
    goodRate: 50,
    avgPlayers: 8.5,
    lowDiversity: false,
  },
  {
    scriptKey: 'official:bmr',
    nameZh: '黯月初升',
    nameEn: 'Bad Moon Rising',
    isOfficial: true,
    matches: 6,
    storytellerCount: 1,
    goodWins: 4,
    evilWins: 2,
    goodRate: 70,
    avgPlayers: 10.0,
    lowDiversity: true,
  },
  {
    scriptKey: 'custom:1111222233334444',
    nameZh: '群友原创本',
    nameEn: 'Custom Club',
    isOfficial: false,
    matches: 8,
    storytellerCount: 2,
    goodWins: 4,
    evilWins: 4,
    goodRate: 48,
    avgPlayers: 9.0,
    lowDiversity: false,
  },
  {
    scriptKey: 'official:snv',
    nameZh: '梦殒春宵',
    nameEn: 'Sects & Violets',
    isOfficial: true,
    matches: 3,
    storytellerCount: 2,
    goodWins: 0,
    evilWins: 0,
    goodRate: null,
    avgPlayers: 7.0,
    lowDiversity: false,
  },
]

const SAMPLE_ROLES: GlobalStatsRoleItem[] = [
  {
    roleKey: 'official:fortuneteller',
    nameZh: '占卜师',
    nameEn: 'Fortune Teller',
    faction: 'townsfolk',
    isOfficial: true,
    appearances: 12,
    pickRate: 40,
    storytellerCount: 3,
    decidedGames: 12,
    wins: 6,
    winRate: 50,
    survivedCount: 6,
    survivalRate: 50,
    lowDiversity: false,
  },
  {
    roleKey: 'official:washerwoman',
    nameZh: '洗衣妇',
    nameEn: 'Washerwoman',
    faction: 'townsfolk',
    isOfficial: true,
    appearances: 15,
    pickRate: 50,
    storytellerCount: 1,
    decidedGames: 15,
    wins: 9,
    winRate: 60,
    survivedCount: 3,
    survivalRate: 20,
    lowDiversity: true,
  },
  {
    roleKey: 'custom:abcd1234',
    nameZh: '夜巡者',
    nameEn: 'Night Watch',
    faction: 'townsfolk',
    isOfficial: false,
    appearances: 4,
    pickRate: 13.3,
    storytellerCount: 2,
    decidedGames: 0,
    wins: 0,
    winRate: null,
    survivedCount: 4,
    survivalRate: 100,
    lowDiversity: false,
  },
]

const SAMPLE_CONTRIBUTORS: GlobalStatsContributorItem[] = [
  {
    handle: 'alice',
    displayName: '鸦木说书人',
    avatarUrl: null,
    groupBadge: null,
    eligibleMatches: 12,
    goodRate: 55.5,
  },
  {
    handle: 'bob_clock',
    displayName: '夜钟司书',
    avatarUrl: null,
    groupBadge: null,
    eligibleMatches: 8,
    goodRate: 62.5,
  },
  {
    handle: 'charlie',
    displayName: '无胜率新人',
    avatarUrl: null,
    groupBadge: null,
    eligibleMatches: 5,
    goodRate: null,
  },
]

describe('globalStatsSort helpers', () => {
  it('toggles sort direction and defaults balance to ascending', () => {
    const first = toggleSortState(DEFAULT_SCRIPT_SORT, 'balance', scriptDefaultSortDir)
    expect(first).toEqual({ key: 'balance', dir: 'asc' })
    const second = toggleSortState(first, 'balance', scriptDefaultSortDir)
    expect(second).toEqual({ key: 'balance', dir: 'desc' })
    const third = toggleSortState(second, 'goodRate', scriptDefaultSortDir)
    expect(third).toEqual({ key: 'goodRate', dir: 'desc' })
  })

  it('always pins null values last in both ascending and descending sorts', () => {
    expect(compareNullableNumbers(null, 10, 'asc')).toBeGreaterThan(0)
    expect(compareNullableNumbers(null, 10, 'desc')).toBeGreaterThan(0)
    expect(compareNullableNumbers(10, null, 'asc')).toBeLessThan(0)
    expect(compareNullableNumbers(10, null, 'desc')).toBeLessThan(0)
    expect(compareNullableNumbers(null, null, 'asc')).toBe(0)
  })

  it('sorts scripts by balance delta (50% first) and filters zh/en query + lowDiversity', () => {
    expect(computeScriptBalanceDelta(48)).toBe(2)
    expect(computeScriptBalanceDelta(50)).toBe(0)
    expect(computeScriptBalanceDelta(null)).toBeNull()

    const byBalanceAsc = filterAndSortGlobalScripts(SAMPLE_SCRIPTS, {
      query: '',
      hideLowDiversity: false,
      sort: { key: 'balance', dir: 'asc' },
    })
    expect(byBalanceAsc.map((s) => s.scriptKey)).toEqual([
      'official:tb',
      'custom:1111222233334444',
      'official:bmr',
      'official:snv',
    ])

    const byBalanceDesc = filterAndSortGlobalScripts(SAMPLE_SCRIPTS, {
      query: '',
      hideLowDiversity: false,
      sort: { key: 'balance', dir: 'desc' },
    })
    expect(byBalanceDesc.map((s) => s.scriptKey)).toEqual([
      'official:bmr',
      'custom:1111222233334444',
      'official:tb',
      'official:snv',
    ])

    const enFiltered = filterAndSortGlobalScripts(SAMPLE_SCRIPTS, {
      query: 'club',
      hideLowDiversity: true,
      sort: DEFAULT_SCRIPT_SORT,
    })
    expect(enFiltered.map((s) => s.scriptKey)).toEqual(['custom:1111222233334444'])

    const noLow = filterAndSortGlobalScripts(SAMPLE_SCRIPTS, {
      query: '',
      hideLowDiversity: true,
      sort: DEFAULT_SCRIPT_SORT,
    })
    expect(noLow.some((s) => s.scriptKey === 'official:bmr')).toBe(false)
  })

  it('filters roles by wiki alias, origin, lowDiversity, faction counts, and sorts all 4 keys', () => {
    const aliasHit = filterAndSortGlobalRoles(SAMPLE_ROLES, {
      faction: 'all',
      query: '预言家',
      sort: DEFAULT_ROLE_SORT,
    })
    expect(aliasHit.map((r) => r.roleKey)).toEqual(['official:fortuneteller'])

    const counts = countGlobalRolesByFaction(SAMPLE_ROLES, {
      origin: 'all',
      hideLowDiversity: true,
    })
    expect(counts.all).toBe(2)
    expect(counts.townsfolk).toBe(2)

    const customOnly = filterAndSortGlobalRoles(SAMPLE_ROLES, {
      faction: 'all',
      origin: 'custom',
      query: '',
      sort: DEFAULT_ROLE_SORT,
    })
    expect(customOnly.map((r) => r.roleKey)).toEqual(['custom:abcd1234'])

    const byWinAsc = filterAndSortGlobalRoles(SAMPLE_ROLES, {
      faction: 'all',
      query: '',
      sort: { key: 'winRate', dir: 'asc' },
    })
    expect(byWinAsc.map((r) => r.roleKey)).toEqual([
      'official:fortuneteller',
      'official:washerwoman',
      'custom:abcd1234',
    ])

    const bySurvDesc = filterAndSortGlobalRoles(SAMPLE_ROLES, {
      faction: 'all',
      query: '',
      sort: { key: 'survivalRate', dir: 'desc' },
    })
    expect(bySurvDesc.map((r) => r.roleKey)).toEqual([
      'custom:abcd1234',
      'official:fortuneteller',
      'official:washerwoman',
    ])
  })

  it('filters contributors by @handle or display name and sorts with null goodRate last', () => {
    const byHandle = filterAndSortGlobalContributors(SAMPLE_CONTRIBUTORS, {
      query: '@bob_clock',
      sort: DEFAULT_CONTRIBUTOR_SORT,
    })
    expect(byHandle.map((c) => c.handle)).toEqual(['bob_clock'])

    const byGoodDesc = filterAndSortGlobalContributors(SAMPLE_CONTRIBUTORS, {
      query: '',
      sort: { key: 'goodRate', dir: 'desc' },
    })
    expect(byGoodDesc.map((c) => c.handle)).toEqual(['bob_clock', 'alice', 'charlie'])

    const byGoodAsc = filterAndSortGlobalContributors(SAMPLE_CONTRIBUTORS, {
      query: '',
      sort: { key: 'goodRate', dir: 'asc' },
    })
    expect(byGoodAsc.map((c) => c.handle)).toEqual(['alice', 'bob_clock', 'charlie'])
  })
})
