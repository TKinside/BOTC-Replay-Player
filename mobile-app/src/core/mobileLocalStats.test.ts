import { describe, expect, it, vi } from 'vitest';
import {
  aggregateLocalMatchStatsAsync,
} from './mobileLocalStats';
import {
  SAMPLE_MATCH_META_KEY,
  appendEvent,
  assignRole,
  computeMatchStats,
  createEmptyMatch,
  officialRoleLibrary,
  setMatchOutcome,
  type Match,
} from './sharedEngine';

function buildFixtureMatches(): Match[] {
  const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
  const bmr = officialRoleLibrary.buildEditionSnapshot('bmr', 'zh-CN');

  // 1) Good win (recent)
  let m1 = createEmptyMatch({
    title: '暗流善胜局',
    script: tb,
    initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
    initialPhaseMode: 'setup-only',
  });
  m1 = { ...m1, createdAt: '2026-12-25T10:00:00.000Z', updatedAt: '2026-12-25T11:00:00.000Z' };
  m1 = assignRole(m1, m1.players[0]!.id, 'washerwoman');
  m1 = assignRole(m1, m1.players[1]!.id, 'imp');
  m1 = assignRole(m1, m1.players[2]!.id, 'chef');
  m1 = assignRole(m1, m1.players[3]!.id, 'poisoner');
  m1 = assignRole(m1, m1.players[4]!.id, 'empath');
  m1 = setMatchOutcome(m1, { winner: 'good', note: '处决恶魔' });

  // 2) Evil win (recent, with role-change event exercising timeline path)
  let m2 = createEmptyMatch({
    title: '黯月恶胜局',
    script: bmr,
    initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
    initialPhaseMode: 'setup-only',
  });
  m2 = { ...m2, createdAt: '2026-12-20T10:00:00.000Z', updatedAt: '2026-12-20T12:00:00.000Z' };
  m2 = assignRole(m2, m2.players[0]!.id, 'grandmother');
  m2 = assignRole(m2, m2.players[1]!.id, 'zombuul');
  m2 = assignRole(m2, m2.players[2]!.id, 'chambermaid');
  m2 = appendEvent(m2, {
    id: 'ev-role-change-1',
    at: '2026-12-20T10:30:00.000Z',
    phaseId: m2.phases[0]!.id,
    typeId: 'role_change',
    text: '乙 转变为 僵怖',
    actorPlayerIds: [m2.players[1]!.id],
    targetPlayerIds: [m2.players[1]!.id],
    payload: { newRoleId: 'zombuul' },
  });
  m2 = setMatchOutcome(m2, { winner: 'evil', note: '恶魔存活到终局' });

  // 3) Ongoing match (older than 30d)
  let m3 = createEmptyMatch({
    title: '老暗流进行中',
    script: tb,
    initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
    initialPhaseMode: 'setup-only',
  });
  m3 = { ...m3, createdAt: '2026-08-01T10:00:00.000Z', updatedAt: '2026-08-01T11:00:00.000Z' };
  m3 = assignRole(m3, m3.players[0]!.id, 'washerwoman');

  // 4) Sample match (must be excluded)
  let mSample = createEmptyMatch({
    title: '示例演示局',
    script: tb,
    initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
    initialPhaseMode: 'setup-only',
  });
  mSample = {
    ...mSample,
    createdAt: '2026-12-28T10:00:00.000Z',
    updatedAt: '2026-12-28T11:00:00.000Z',
    meta: { ...(mSample.meta ?? {}), [SAMPLE_MATCH_META_KEY]: true },
  };
  mSample = setMatchOutcome(mSample, { winner: 'good', note: '示例' });

  return [m1, m2, m3, mSample];
}

describe('mobileLocalStats streaming aggregator', () => {
  it('matches computeMatchStats parity for all and 30d time ranges', async () => {
    const matches = buildFixtureMatches();
    const byId = new Map(matches.map((m) => [m.id, m]));
    const nowMs = Date.parse('2026-12-30T10:00:00.000Z');

    for (const range of ['all', '30d'] as const) {
      const expected = computeMatchStats(matches, {
        timeRange: range,
        minGames: 1,
        nowMs,
      });
      const actual = await aggregateLocalMatchStatsAsync({
        summaryIds: matches.map((m) => m.id),
        loadMatch: async (id) => byId.get(id) ?? null,
        timeRange: range,
        isCancelled: () => false,
        nowMs,
        yieldFn: async () => {},
      });

      expect(actual).not.toBeNull();
      expect(actual!.totalMatches).toBe(expected.totalMatches);
      expect(actual!.goodWins).toBe(expected.goodWins);
      expect(actual!.evilWins).toBe(expected.evilWins);
      expect(actual!.ongoingMatches).toBe(expected.ongoingMatches);
      expect(actual!.favoriteScript).toBe(expected.scripts[0]?.scriptName);
      expect(actual!.scripts.map((s) => [s.scriptName, s.games, s.goodWins, s.evilWins])).toEqual(
        expected.scripts.map((s) => [s.scriptName, s.games, s.goodWins, s.evilWins]),
      );
      expect(actual!.roles.slice(0, 6).map((r) => [r.groupKey, r.games, r.decidedGames, r.wins])).toEqual(
        expected.roles.slice(0, 6).map((r) => [r.groupKey, r.games, r.decidedGames, r.wins]),
      );
    }
  });

  it('aborts promptly when cancelled mid-scan', async () => {
    const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
    const template = createEmptyMatch({
      title: '压测局',
      script: tb,
      initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
      initialPhaseMode: 'setup-only',
    });

    const summaryIds = Array.from({ length: 120 }, (_, i) => `m-${i}`);
    let loadedCount = 0;
    let cancelled = false;
    const loadMatch = vi.fn(async (id: string) => {
      loadedCount += 1;
      if (loadedCount >= 5) {
        cancelled = true;
      }
      return { ...template, id };
    });

    const result = await aggregateLocalMatchStatsAsync({
      summaryIds,
      loadMatch,
      timeRange: 'all',
      isCancelled: () => cancelled,
      yieldFn: async () => {},
    });

    expect(result).toBeNull();
    expect(loadMatch.mock.calls.length).toBeLessThanOrEqual(7);
  });

  it('yields frequently across 50 matches to keep UI frames responsive', async () => {
    const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
    const template = createEmptyMatch({
      title: '帧让出局',
      script: tb,
      initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
      initialPhaseMode: 'setup-only',
    });

    const summaryIds = Array.from({ length: 50 }, (_, i) => `y-${i}`);
    const yieldFn = vi.fn(async () => {});
    const progressCalls: Array<[number, number]> = [];

    const result = await aggregateLocalMatchStatsAsync({
      summaryIds,
      loadMatch: async (id) => ({ ...template, id }),
      timeRange: 'all',
      isCancelled: () => false,
      onProgress: (done, total) => progressCalls.push([done, total]),
      yieldFn,
    });

    expect(result?.totalMatches).toBe(50);
    expect(yieldFn.mock.calls.length).toBeGreaterThanOrEqual(20);
    expect(progressCalls.length).toBeGreaterThanOrEqual(2);
    expect(progressCalls[progressCalls.length - 1]).toEqual([50, 50]);
  });

  it('scores custom alignment outcomes with desktop computeMatchStats parity', async () => {
    const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
    let mCustom = createEmptyMatch({
      title: '恋人自定阵营胜',
      script: tb,
      initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
      initialPhaseMode: 'setup-only',
    });
    mCustom = {
      ...mCustom,
      createdAt: '2026-12-26T10:00:00.000Z',
      updatedAt: '2026-12-26T12:00:00.000Z',
    };
    mCustom = assignRole(mCustom, mCustom.players[0]!.id, 'washerwoman');
    mCustom = assignRole(mCustom, mCustom.players[1]!.id, 'imp');
    mCustom = assignRole(mCustom, mCustom.players[2]!.id, 'chef');
    mCustom = appendEvent(mCustom, {
      id: 'ev-custom-align-1',
      at: '2026-12-26T10:30:00.000Z',
      phaseId: mCustom.phases[0]!.id,
      typeId: 'custom',
      text: `@#${mCustom.players[0]!.id}现在是恋人阵营`,
      actorPlayerIds: [mCustom.players[0]!.id],
      payload: {},
    });
    mCustom = setMatchOutcome(mCustom, {
      winner: 'other',
      note: '恋人',
    });

    const nowMs = Date.parse('2026-12-30T10:00:00.000Z');
    const expected = computeMatchStats([mCustom], {
      timeRange: 'all',
      minGames: 1,
      nowMs,
    });
    const actual = await aggregateLocalMatchStatsAsync({
      summaryIds: [mCustom.id],
      loadMatch: async () => mCustom,
      timeRange: 'all',
      isCancelled: () => false,
      nowMs,
      yieldFn: async () => {},
    });

    expect(actual).not.toBeNull();
    expect(actual!.totalMatches).toBe(1);
    expect(actual!.decidedMatches).toBe(0);
    const washerwoman = actual!.roles.find((r) => r.roleId === 'washerwoman');
    const imp = actual!.roles.find((r) => r.roleId === 'imp');
    const chef = actual!.roles.find((r) => r.roleId === 'chef');
    expect(washerwoman?.wins).toBe(1);
    expect(washerwoman?.decidedGames).toBe(1);
    expect(imp?.wins).toBe(0);
    expect(imp?.decidedGames).toBe(1);
    expect(chef?.wins).toBe(0);
    expect(chef?.decidedGames).toBe(1);
    expect(
      actual!.roles.map((r) => [r.groupKey, r.games, r.decidedGames, r.wins]),
    ).toEqual(
      expected.roles.map((r) => [r.groupKey, r.games, r.decidedGames, r.wins]),
    );
  });

  it('handles null/ongoing outcomes without fabricating win rates', async () => {
    const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
    let mOngoing = createEmptyMatch({
      title: '进行中对局',
      script: tb,
      initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
      initialPhaseMode: 'setup-only',
    });
    mOngoing = assignRole(mOngoing, mOngoing.players[0]!.id, 'washerwoman');
    mOngoing = assignRole(mOngoing, mOngoing.players[1]!.id, 'imp');

    const actual = await aggregateLocalMatchStatsAsync({
      summaryIds: [mOngoing.id],
      loadMatch: async () => mOngoing,
      timeRange: 'all',
      isCancelled: () => false,
      yieldFn: async () => {},
    });

    expect(actual).not.toBeNull();
    expect(actual!.totalMatches).toBe(1);
    expect(actual!.decidedMatches).toBe(0);
    expect(actual!.ongoingMatches).toBe(1);
    expect(actual!.recentStreakLabel).toBe('1 局进行中');
    expect(actual!.scripts[0]?.goodWinRate).toBeNull();
    expect(actual!.roles.every((r) => r.decidedGames === 0 && r.winRate === null)).toBe(true);
  });

  it('returns null when local history contains only sample matches', async () => {
    const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
    let mSample = createEmptyMatch({
      title: '示例对局',
      script: tb,
      initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
      initialPhaseMode: 'setup-only',
    });
    mSample = {
      ...mSample,
      meta: { ...(mSample.meta ?? {}), [SAMPLE_MATCH_META_KEY]: true },
    };
    mSample = setMatchOutcome(mSample, { winner: 'good', note: '示例' });

    const actual = await aggregateLocalMatchStatsAsync({
      summaryIds: [mSample.id],
      loadMatch: async () => mSample,
      timeRange: 'all',
      isCancelled: () => false,
      yieldFn: async () => {},
    });

    expect(actual).toBeNull();
  });
});
