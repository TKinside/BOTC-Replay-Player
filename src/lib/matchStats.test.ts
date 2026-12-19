import { afterEach, describe, expect, it } from 'vitest'
import type { Match, RoleDef } from '@/domain'
import { setAppLocale } from '@/i18n'
import { computeMatchStats } from './matchStats'
import { SAMPLE_MATCH_META_KEY } from './sampleMatch'

const ROLES: RoleDef[] = [
  { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official' },
  { id: 'drunk', name: '酒鬼', faction: 'outsider', ability: '你以为你是一个镇民角色，但其实你不是。', source: 'official' },
  { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
  { id: 'scarletwoman', name: '猩红女郎', faction: 'minion', source: 'official' },
  { id: 'fanggu', name: '方古', faction: 'demon', source: 'official' },
  { id: 'philosopher', name: '哲学家', faction: 'townsfolk', source: 'official' },
]

function makeMatch(partial: Partial<Match> & Pick<Match, 'id' | 'createdAt' | 'players'>): Match {
  return {
    schemaVersion: 1,
    updatedAt: partial.createdAt,
    script: {
      origin: { kind: 'official-library', editionId: 'tb' },
      id: 'tb',
      name: '暗流涌动',
      roles: ROLES,
    },
    settings: { showPrepPhase: true, showSeatNumbers: true, allowAliases: true },
    phases: [
      { id: 'setup', kind: 'setup', index: 0 },
      { id: 'n1', kind: 'night', index: 1 },
      { id: 'd1', kind: 'day', index: 1 },
    ],
    events: [],
    perspective: 'storyteller-omniscient',
    ...partial,
  }
}

describe('computeMatchStats', () => {
  it('computes player win/loss by final alignment and role stats by initial true role', () => {
    // Match 1: Evil wins.
    // p1: Alice starts as Washerwoman -> Scarlet Woman (or Evil) and Scarlet Woman becomes Imp -> Good/Evil attribution
    // p2: Bob starts as Drunk (perceived Washerwoman) -> dies, loses
    // p3: Carol starts as Scarlet Woman, becomes Imp mid-game, Evil wins!
    const m1 = makeMatch({
      id: 'm1',
      createdAt: '2026-11-20T10:00:00.000Z',
      players: [
        { id: 'p1', seatIndex: 0, name: ' Alice ', roleId: 'philosopher' },
        { id: 'p2', seatIndex: 1, name: 'Bob', roleId: 'washerwoman', cognitiveOverrideRoleId: 'drunk' },
        { id: 'p3', seatIndex: 2, name: 'Carol', roleId: 'scarletwoman' },
        { id: 'p4', seatIndex: 3, name: 'Dave', roleId: 'imp' },
      ],
      events: [
        // Philosopher becomes Washerwoman, stays good
        { id: 'e1', typeId: 'custom', phaseId: 'n1', at: '2026-11-20T10:05:00.000Z', payload: {}, text: '@#p1 现在是 @洗衣妇。' },
        // Carol (Scarlet Woman) becomes Imp
        { id: 'e2', typeId: 'custom', phaseId: 'd1', at: '2026-11-20T10:10:00.000Z', payload: {}, text: '@#p3 现在是 @小恶魔。' },
        // Bob dies
        { id: 'e3', typeId: 'custom', phaseId: 'n1', at: '2026-11-20T10:12:00.000Z', payload: {}, text: '@#p2 死亡。' },
        // Fang-gu / turn-evil check via alignment change on Alice? Let's test turn-evil in Match 2!
        { id: 'e4', typeId: 'custom', phaseId: 'd1', at: '2026-11-20T10:20:00.000Z', payload: {}, text: '游戏结束，邪恶阵营获胜。' },
      ],
    })

    // Match 2: Good wins, except Alice turned evil mid-game (so Alice loses even though she started as townsfolk!).
    // Also includes an alias "alice_alt" -> "Alice".
    const m2 = makeMatch({
      id: 'm2',
      createdAt: '2026-12-01T10:00:00.000Z',
      script: {
        origin: { kind: 'townsquare-json' },
        id: 'snv',
        name: '梦殒春宵',
        roles: ROLES,
      },
      outcome: { winner: 'good' },
      players: [
        { id: 'q1', seatIndex: 0, name: 'alice_alt', roleId: 'washerwoman' },
        { id: 'q2', seatIndex: 1, name: 'Bob', roleId: 'imp' },
      ],
      events: [
        { id: 'f1', typeId: 'custom', phaseId: 'n1', at: '2026-12-01T10:05:00.000Z', payload: {}, text: '@#q1 现在是 邪恶阵营。' },
      ],
    })

    // Match 3: Draw & Match 4: Ongoing — excluded from win-rate denominators
    const m3 = makeMatch({
      id: 'm3',
      createdAt: '2026-12-02T10:00:00.000Z',
      outcome: { winner: 'other', note: '平局' },
      players: [{ id: 'r1', seatIndex: 0, name: 'alice', roleId: 'imp' }],
    })
    const m4 = makeMatch({
      id: 'm4',
      createdAt: '2026-12-03T10:00:00.000Z',
      players: [{ id: 's1', seatIndex: 0, name: 'ALICE', roleId: 'imp' }],
    })

    const summary = computeMatchStats(
      [m1, m2, m3, m4],
      { timeRange: 'all', minGames: 1, nowMs: Date.parse('2026-12-05T00:00:00.000Z') },
      { alice_alt: 'Alice' },
    )

    expect(summary.totalMatches).toBe(4)
    expect(summary.finishedMatches).toBe(3)
    expect(summary.ongoingMatches).toBe(1)
    expect(summary.goodWins).toBe(1)
    expect(summary.evilWins).toBe(1)
    expect(summary.draws).toBe(1)
    expect(summary.goodWinRate).toBeCloseTo(0.5)
    expect(summary.evilWinRate).toBeCloseTo(0.5)
    expect(summary.trend).toHaveLength(3)
    expect(summary.trend[0]!.cumulativeEvilRate).toBeCloseTo(1)
    expect(summary.trend[1]!.cumulativeGoodRate).toBeCloseTo(0.5)

    // Alice played all 4 matches (via trim/case merge + alias "alice_alt")
    const alice = summary.players.find((p) => p.key === 'alice')!
    expect(alice.games).toBe(4)
    expect(alice.decidedGames).toBe(2)
    expect(alice.wins).toBe(0) // Lost m1 (good vs evil), lost m2 (turned evil vs good)
    expect(alice.draws).toBe(1)
    expect(alice.ongoing).toBe(1)
    expect(alice.winRate).toBe(0)
    expect(alice.goodGames).toBe(1)
    expect(alice.evilGames).toBe(3) // m2 (turned evil), m3 (imp), m4 (imp)
    expect(alice.survivalRate).toBe(1)
    expect(new Set(alice.aliasesUsed)).toEqual(
      new Set(['Alice', 'ALICE', 'alice', 'alice_alt']),
    )
    expect(alice.history.find((h) => h.matchId === 'm1')?.changedRole).toBe(true)

    // Initial true role rule: Drunk was assigned to Bob, NOT Washerwoman in m1
    const drunkRole = summary.roles.find((r) => r.roleId === 'drunk')!
    expect(drunkRole.games).toBe(1)
    expect(drunkRole.wins).toBe(0)
    expect(drunkRole.survivalRate).toBe(0)

    // Scarlet Woman became Imp in m1 -> only counted once under Scarlet Woman, NOT double-counted as Imp in m1
    const impRole = summary.roles.find((r) => r.roleId === 'imp')!
    expect(impRole.games).toBe(4) // m1 Dave, m2 Bob, m3 Alice, m4 Alice
    const swRole = summary.roles.find((r) => r.roleId === 'scarletwoman')!
    expect(swRole.games).toBe(1)
    expect(swRole.wins).toBe(1)

    // Philosopher stayed recorded under Philosopher (initial true role)
    const philoRole = summary.roles.find((r) => r.roleId === 'philosopher')!
    expect(philoRole.games).toBe(1)
  })

  it('filters by scriptName, timeRange, and minGames while preserving catalog lists', () => {
    const oldMatch = makeMatch({
      id: 'old',
      createdAt: '2025-01-05T10:00:00.000Z',
      outcome: { winner: 'good' },
      players: [{ id: 'p1', seatIndex: 0, name: 'Veteran', roleId: 'washerwoman' }],
    })
    const recentMatch = makeMatch({
      id: 'recent',
      createdAt: '2026-12-01T10:00:00.000Z',
      script: {
        origin: { kind: 'townsquare-json' },
        id: 'bmr',
        name: '黯月初升',
        roles: ROLES,
      },
      outcome: { winner: 'evil' },
      players: [{ id: 'p2', seatIndex: 0, name: 'Newbie', roleId: 'imp' }],
    })

    const filtered = computeMatchStats([oldMatch, recentMatch], {
      scriptName: '黯月初升',
      timeRange: '30d',
      minGames: 2,
      nowMs: Date.parse('2026-12-05T00:00:00.000Z'),
    })

    expect(filtered.totalMatches).toBe(1)
    expect(filtered.availableScripts).toEqual(['暗流涌动', '黯月初升'])
    expect(filtered.allObservedPlayerNames).toEqual(['Newbie', 'Veteran'])
    expect(filtered.players).toHaveLength(0) // minGames=2 filters Newbie (1 game)
    expect(filtered.roles).toHaveLength(0)
    expect(filtered.uniquePlayerCount).toBe(1)
  })
})

describe('computeMatchStats bilingual support', () => {
  afterEach(() => {
    setAppLocale('zh-CN', { persist: false })
  })

  it('localizes official script/role labels and parses English win, role, and death events', () => {
    setAppLocale('en', { persist: false })
    const mEn = makeMatch({
      id: 'm-en',
      createdAt: '2026-12-02T10:00:00.000Z',
      players: [
        { id: 'e1', seatIndex: 0, name: 'Alice', roleId: 'washerwoman' },
        { id: 'e2', seatIndex: 1, name: 'Bob', roleId: 'imp' },
      ],
      events: [
        {
          id: 'ev1',
          typeId: 'custom',
          phaseId: 'n1',
          at: '2026-12-02T10:05:00.000Z',
          payload: {},
          text: '@#e1 is now @Philosopher.',
        },
        {
          id: 'ev2',
          typeId: 'custom',
          phaseId: 'n1',
          at: '2026-12-02T10:06:00.000Z',
          payload: {},
          text: '@#e2 died.',
        },
        {
          id: 'ev3',
          typeId: 'announce',
          phaseId: 'd1',
          at: '2026-12-02T10:10:00.000Z',
          payload: {},
          text: 'Game over, Good team wins.',
        },
      ],
    })

    const summary = computeMatchStats([mEn], { timeRange: 'all', minGames: 1 })
    expect(summary.goodWins).toBe(1)
    expect(summary.availableScripts).toEqual(['Trouble Brewing'])
    const alice = summary.players.find((p) => p.key === 'alice')!
    expect(alice.wins).toBe(1)
    expect(alice.history[0]?.changedRole).toBe(true)
    const washerwomanStats = summary.roles.find((r) => r.roleId === 'washerwoman')!
    expect(washerwomanStats.role.name).toBe('Washerwoman')
    const impStats = summary.roles.find((r) => r.roleId === 'imp')!
    expect(impStats.survivalRate).toBe(0)
  })

  it('merges same-name script versions with drilldown breakdown, filters by version, and auto-buckets unversioned periods', () => {
    const rolesV1: RoleDef[] = [
      { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official' },
      { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
    ]
    const rolesV2: RoleDef[] = [
      ...rolesV1,
      { id: 'baron', name: '男爵', faction: 'minion', source: 'official' },
    ]

    const mV1 = makeMatch({
      id: 'ver-1',
      createdAt: '2026-10-05T10:00:00.000Z',
      script: {
        origin: { kind: 'townsquare-json' },
        id: 'custom-s',
        name: '同源剧本',
        version: 'v1',
        roles: rolesV1,
      },
      outcome: { winner: 'good' },
      players: [
        { id: 'p1', seatIndex: 0, name: '甲', roleId: 'washerwoman' },
        { id: 'p2', seatIndex: 1, name: '乙', roleId: 'imp' },
      ],
    })
    const mV2 = makeMatch({
      id: 'ver-2',
      createdAt: '2026-12-08T10:00:00.000Z',
      script: {
        origin: { kind: 'townsquare-json' },
        id: 'custom-s',
        name: '同源剧本',
        version: 'v2',
        roles: rolesV2,
      },
      outcome: { winner: 'evil' },
      players: [
        { id: 'p3', seatIndex: 0, name: '甲', roleId: 'washerwoman' },
        { id: 'p4', seatIndex: 1, name: '乙', roleId: 'imp' },
      ],
    })

    const combined = computeMatchStats([mV1, mV2], {
      scriptName: '同源剧本',
      timeRange: 'all',
      minGames: 1,
    })
    expect(combined.scripts).toHaveLength(1)
    expect(combined.scripts[0]?.finishedGames).toBe(2)
    expect(combined.scripts[0]?.versions?.map((v) => v.versionLabel)).toEqual([
      'v2',
      'v1',
    ])
    expect(combined.availableScriptVersions.map((o) => o.label)).toEqual([
      'v2',
      'v1',
    ])

    const onlyV1 = computeMatchStats([mV1, mV2], {
      scriptName: '同源剧本',
      scriptVersion: combined.availableScriptVersions.find((o) => o.label === 'v1')?.key,
      timeRange: 'all',
      minGames: 1,
    })
    expect(onlyV1.totalMatches).toBe(1)
    expect(onlyV1.goodWins).toBe(1)

    // Unversioned historical matches with different role content split automatically by YYYY-MM
    const mHistA = makeMatch({
      id: 'hist-a',
      createdAt: '2026-09-12T10:00:00.000Z',
      script: {
        origin: { kind: 'townsquare-json' },
        id: 'hist-s',
        name: '无标老剧本',
        roles: rolesV1,
      },
      outcome: { winner: 'good' },
      players: [{ id: 'ha', seatIndex: 0, name: '甲', roleId: 'washerwoman' }],
    })
    const mHistB = makeMatch({
      id: 'hist-b',
      createdAt: '2026-11-20T10:00:00.000Z',
      script: {
        origin: { kind: 'townsquare-json' },
        id: 'hist-s',
        name: '无标老剧本',
        roles: rolesV2,
      },
      outcome: { winner: 'evil' },
      players: [{ id: 'hb', seatIndex: 0, name: '乙', roleId: 'imp' }],
    })
    const histStats = computeMatchStats([mHistA, mHistB], {
      timeRange: 'all',
      minGames: 1,
    })
    expect(histStats.scripts[0]?.versions?.map((v) => v.versionLabel)).toEqual([
      '2026-11',
      '2026-09',
    ])
  })

  it('excludes onboarding sample matches from all stats aggregations', () => {
    const realMatch = makeMatch({
      id: 'real-only',
      createdAt: '2026-12-10T10:00:00.000Z',
      outcome: { winner: 'good' },
      players: [
        { id: 'r1', seatIndex: 0, name: '真实玩家', roleId: 'washerwoman' },
        { id: 'r2', seatIndex: 1, name: '真实恶魔', roleId: 'imp' },
      ],
    })
    const sampleMatch = makeMatch({
      id: 'sample-demo',
      createdAt: '2026-12-18T10:00:00.000Z',
      outcome: { winner: 'evil' },
      meta: { [SAMPLE_MATCH_META_KEY]: true },
      players: [
        { id: 's1', seatIndex: 0, name: '1号·阿文', roleId: 'washerwoman' },
        { id: 's2', seatIndex: 1, name: '8号·寒山', roleId: 'imp' },
      ],
    })

    const withOnlySample = computeMatchStats([sampleMatch], {
      timeRange: 'all',
      minGames: 1,
    })
    expect(withOnlySample.totalMatches).toBe(0)
    expect(withOnlySample.scripts).toHaveLength(0)
    expect(withOnlySample.players).toHaveLength(0)

    const mixed = computeMatchStats([sampleMatch, realMatch], {
      timeRange: 'all',
      minGames: 1,
    })
    expect(mixed.totalMatches).toBe(1)
    expect(mixed.goodWins).toBe(1)
    expect(mixed.evilWins).toBe(0)
    expect(mixed.players.map((p) => p.displayName).sort()).toEqual(
      ['真实玩家', '真实恶魔'].sort(),
    )
  })

  it('aggregates custom awards with ties, multi-awards, alias merging, live rename sync, and archived snapshots', () => {
    const m1 = makeMatch({
      id: 'aw-m1',
      createdAt: '2026-12-18T10:00:00.000Z',
      outcome: { winner: 'good' },
      players: [
        { id: 'p1', seatIndex: 0, name: '小明', roleId: 'washerwoman' },
        { id: 'p2', seatIndex: 1, name: '小红', roleId: 'imp' },
      ],
      meta: {
        playerAwards: [
          { awardId: 'mvp', playerId: 'p1', snapshotName: '旧MVP名', snapshotTone: 'brass' },
          { awardId: 'mvp', playerId: 'p2', snapshotName: '旧MVP名', snapshotTone: 'brass' },
          { awardId: 'deleted-award', playerId: 'p1', snapshotName: '最佳演技', snapshotTone: 'plum' },
        ],
      },
    })
    const m2 = makeMatch({
      id: 'aw-m2',
      createdAt: '2026-12-19T10:00:00.000Z',
      outcome: { winner: 'evil' },
      players: [
        { id: 'p1', seatIndex: 0, name: '明明', roleId: 'imp' },
        { id: 'p2', seatIndex: 1, name: '小红', roleId: 'washerwoman' },
      ],
      meta: {
        playerAwards: [
          { awardId: 'mvp', playerId: 'p1', snapshotName: 'MVP', snapshotTone: 'crystal' },
        ],
      },
    })
    const sampleWithAward = makeMatch({
      id: 'aw-sample',
      createdAt: '2026-12-19T12:00:00.000Z',
      outcome: { winner: 'good' },
      players: [{ id: 's1', seatIndex: 0, name: '示范', roleId: 'washerwoman' }],
      meta: {
        [SAMPLE_MATCH_META_KEY]: true,
        playerAwards: [
          { awardId: 'mvp', playerId: 's1', snapshotName: 'MVP', snapshotTone: 'brass' },
        ],
      },
    })
    const templates = [
      {
        id: 'mvp',
        name: '全场核心',
        tone: 'crystal' as const,
        description: '实时改名后的描述',
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-19T00:00:00.000Z',
      },
    ]

    const summary = computeMatchStats(
      [m1, m2, sampleWithAward],
      { timeRange: 'all', minGames: 1 },
      { 明明: '小明' },
      'zh-CN',
      undefined,
      templates,
    )

    expect(summary.totalAwardGrants).toBe(4)
    expect(summary.awards).toHaveLength(2)

    const liveMvp = summary.awards[0]!
    expect(liveMvp).toMatchObject({
      awardId: 'mvp',
      name: '全场核心',
      tone: 'crystal',
      description: '实时改名后的描述',
      archived: false,
      totalCount: 3,
      matchCount: 2,
    })
    expect(liveMvp.topRecipients[0]).toMatchObject({
      displayName: '小明',
      count: 2,
      games: 2,
      awardRate: 1,
    })

    const archived = summary.awards[1]!
    expect(archived).toMatchObject({
      awardId: 'deleted-award',
      name: '最佳演技',
      tone: 'plum',
      archived: true,
      totalCount: 1,
      matchCount: 1,
    })

    expect(summary.playerAwards[0]).toMatchObject({
      displayName: '小明',
      games: 2,
      totalAwards: 3,
    })
  })
})
