import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  GlobalStatsResponse,
  GlobalStatsTeaserResponse,
} from '../api/mobileApiClient';
import {
  assignRole,
  createEmptyMatch,
  officialRoleLibrary,
  setMatchOutcome,
  type Match,
} from './sharedEngine';
import {
  GLOBAL_STATS_CACHE_TTL_MS,
  buildGlobalStatsCacheKey,
  buildLocalStatsCacheKey,
  buildNonSampleIdsUpdatedAt,
  cancelLocalPrewarm,
  clearAllStatsCaches,
  getOrAggregateLocalStats,
  getOrFetchGlobalStats,
  getOrFetchGlobalTeaser,
  peekGlobalStats,
  peekGlobalTeaser,
  peekLocalStats,
  prewarmStatsInBackground,
} from './statsPreloadCache';

function createMockGlobalStats(matches = 120): GlobalStatsResponse {
  const goodWins = Math.floor(matches * 0.52);
  const evilWins = matches - goodWins;
  return {
    cachedAt: '2026-12-30T10:00:00.000Z',
    cacheTtlSeconds: 60,
    overview: {
      eligibleMatches: matches,
      storytellerCount: 18,
      goodWins,
      evilWins,
      goodRate: 52,
      evilRate: 48,
      avgPlayers: 9.5,
      qualifiedScriptsCount: 12,
      playerBuckets: [],
      monthlyTrend: [],
    },
    scripts: [
      {
        scriptKey: 'tb',
        nameZh: '暗流涌动',
        nameEn: 'Trouble Brewing',
        isOfficial: true,
        matches,
        storytellerCount: 12,
        goodWins,
        evilWins,
        goodRate: 52,
        avgPlayers: 9.5,
        lowDiversity: false,
      },
    ],
    roles: [],
    contributors: [],
    availableScripts: [
      {
        scriptKey: 'tb',
        nameZh: '暗流涌动',
        nameEn: 'Trouble Brewing',
        isOfficial: true,
      },
    ],
  };
}

function createMockTeaser(totalMatches = 350): GlobalStatsTeaserResponse {
  const goodWins = Math.floor(totalMatches * 0.514);
  const evilWins = totalMatches - goodWins;
  return {
    totalMatches,
    decidedMatches: totalMatches,
    storytellerCount: 24,
    scriptCount: 15,
    goodWins,
    evilWins,
    goodRate: 51.4,
    evilRate: 48.6,
    topScripts: [
      {
        scriptKey: 'tb',
        nameZh: '暗流涌动',
        nameEn: 'Trouble Brewing',
        isOfficial: true,
        matches: 150,
        goodRate: 53.2,
        evilRate: 46.8,
      },
    ],
    generatedAt: '2026-12-30T10:00:00.000Z',
  };
}

function createFixtureMatch(id: string, updatedAt: string): Match {
  const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
  let m = createEmptyMatch({
    title: `测试局 ${id}`,
    script: tb,
    initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
    initialPhaseMode: 'setup-only',
  });
  m = { ...m, id, createdAt: updatedAt, updatedAt };
  m = assignRole(m, m.players[0]!.id, 'washerwoman');
  m = assignRole(m, m.players[1]!.id, 'imp');
  m = setMatchOutcome(m, { winner: 'good', note: '处决恶魔' });
  return m;
}

describe('statsPreloadCache', () => {
  beforeEach(() => {
    clearAllStatsCaches();
  });

  it('deduplicates concurrent inflight global stats requests without issuing duplicate fetches', async () => {
    let resolveFetch!: (value: GlobalStatsResponse) => void;
    const fetchMock = vi.fn(
      () =>
        new Promise<GlobalStatsResponse>((resolve) => {
          resolveFetch = resolve;
        }),
    );

    const p1 = getOrFetchGlobalStats({
      serverBaseUrl: 'https://botc.example',
      userId: 'u-1',
      token: 'tok-1',
      timeRange: 'all',
      fetchImpl: fetchMock,
    });
    const p2 = getOrFetchGlobalStats({
      serverBaseUrl: 'https://botc.example',
      userId: 'u-1',
      token: 'tok-1',
      timeRange: 'all',
      fetchImpl: fetchMock,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);

    const payload = createMockGlobalStats(200);
    resolveFetch(payload);

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual(payload);
    expect(r2).toEqual(payload);

    const key = buildGlobalStatsCacheKey('https://botc.example', 'u-1', 'all');
    expect(peekGlobalStats(key)).toEqual(payload);
  });

  it('serves 0ms cache hit for both cloud and local stats after background prewarm completes', async () => {
    const cloudPayload = createMockGlobalStats(88);
    const fetchGlobalMock = vi.fn(async () => cloudPayload);

    const m1 = createFixtureMatch('m-1', '2026-12-28T10:00:00.000Z');
    const m2 = createFixtureMatch('m-2', '2026-12-29T10:00:00.000Z');
    const byId = new Map<string, Match>([
      [m1.id, m1],
      [m2.id, m2],
    ]);
    const loadMatch = vi.fn(async (id: string) => byId.get(id) ?? null);

    const summaries = [
      { id: m1.id, updatedAt: m1.updatedAt },
      { id: m2.id, updatedAt: m2.updatedAt },
    ];
    const nonSampleIdsUpdatedAt = buildNonSampleIdsUpdatedAt(summaries);
    const authScopeKey = 'https://botc.example::u-2';

    const handle = prewarmStatsInBackground({
      serverBaseUrl: 'https://botc.example',
      userId: 'u-2',
      token: 'tok-2',
      timeRange: 'all',
      local: {
        authScopeKey,
        localReloadNonce: 0,
        nonSampleIdsUpdatedAt,
        summaryIds: summaries.map((s) => s.id),
        loadMatch,
        yieldFn: async () => {},
      },
      fetchGlobalStatsImpl: fetchGlobalMock,
    });

    await Promise.all([handle.cloudPromise, handle.localPromise]);

    const cloudKey = buildGlobalStatsCacheKey(
      'https://botc.example',
      'u-2',
      'all',
    );
    const localKey = buildLocalStatsCacheKey(
      authScopeKey,
      0,
      nonSampleIdsUpdatedAt,
      'all',
    );

    // 0ms synchronous peek hits
    expect(peekGlobalStats(cloudKey)).toEqual(cloudPayload);
    const localPeek = peekLocalStats(localKey);
    expect(localPeek).not.toBeUndefined();
    expect(localPeek?.totalMatches).toBe(2);

    // Opening StatsLeaderboardScreen hits cache with zero additional fetches or SQLite reads
    const secondCloudFetch = vi.fn(async () => createMockGlobalStats(999));
    const secondLoadMatch = vi.fn(async () => null);
    const cloudHit = await getOrFetchGlobalStats({
      serverBaseUrl: 'https://botc.example',
      userId: 'u-2',
      token: 'tok-2',
      timeRange: 'all',
      fetchImpl: secondCloudFetch,
    });
    const localHit = await getOrAggregateLocalStats({
      cacheKey: localKey,
      summaryIds: summaries.map((s) => s.id),
      loadMatch: secondLoadMatch,
      timeRange: 'all',
      yieldFn: async () => {},
    });

    expect(cloudHit).toEqual(cloudPayload);
    expect(localHit?.totalMatches).toBe(2);
    expect(secondCloudFetch).not.toHaveBeenCalled();
    expect(secondLoadMatch).not.toHaveBeenCalled();
  });

  it('attaches screen local aggregation to an active background prewarm without duplicate reads', async () => {
    const matches = Array.from({ length: 6 }, (_, idx) =>
      createFixtureMatch(`m-${idx}`, `2026-12-2${idx}T10:00:00.000Z`),
    );
    const byId = new Map(matches.map((m) => [m.id, m]));
    let releaseFirstRead!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirstRead = resolve;
    });
    let firstReadBlocked = true;

    const loadMatch = vi.fn(async (id: string) => {
      if (firstReadBlocked) {
        firstReadBlocked = false;
        await gate;
      }
      return byId.get(id) ?? null;
    });

    const nonSampleIdsUpdatedAt = buildNonSampleIdsUpdatedAt(matches);
    const authScopeKey = 'guest';
    const localKey = buildLocalStatsCacheKey(
      authScopeKey,
      0,
      nonSampleIdsUpdatedAt,
      'all',
    );

    const handle = prewarmStatsInBackground({
      serverBaseUrl: 'https://botc.example',
      local: {
        authScopeKey,
        nonSampleIdsUpdatedAt,
        summaryIds: matches.map((m) => m.id),
        loadMatch,
        yieldFn: async () => {},
      },
      fetchGlobalTeaserImpl: vi.fn(async () => createMockTeaser()),
    });

    const progressUpdates: Array<[number, number]> = [];
    const screenPromise = getOrAggregateLocalStats({
      cacheKey: localKey,
      summaryIds: matches.map((m) => m.id),
      loadMatch,
      timeRange: 'all',
      onProgress: (done, total) => progressUpdates.push([done, total]),
      yieldFn: async () => {},
    });

    releaseFirstRead();

    const [bgModel, screenModel] = await Promise.all([
      handle.localPromise,
      screenPromise,
    ]);
    expect(bgModel?.totalMatches).toBe(6);
    expect(screenModel?.totalMatches).toBe(6);
    expect(loadMatch).toHaveBeenCalledTimes(6);
    expect(progressUpdates.length).toBeGreaterThan(0);
    expect(progressUpdates[progressUpdates.length - 1]).toEqual([6, 6]);
  });

  it('cancels inflight prewarm and prevents stale writes on logout or mutation', async () => {
    let resolveCloud!: (value: GlobalStatsResponse) => void;
    const cloudFetch = vi.fn(
      () =>
        new Promise<GlobalStatsResponse>((resolve) => {
          resolveCloud = resolve;
        }),
    );

    const matches = Array.from({ length: 20 }, (_, i) =>
      createFixtureMatch(`c-${i}`, '2026-12-28T10:00:00.000Z'),
    );
    const byId = new Map(matches.map((m) => [m.id, m]));
    let reads = 0;
    const loadMatch = vi.fn(async (id: string) => {
      reads += 1;
      if (reads === 2) {
        // Simulate logout / cache clear mid-prewarm
        clearAllStatsCaches();
      }
      return byId.get(id) ?? null;
    });

    const nonSampleIdsUpdatedAt = buildNonSampleIdsUpdatedAt(matches);
    const authScopeKey = 'https://botc.example::u-logout';
    const handle = prewarmStatsInBackground({
      serverBaseUrl: 'https://botc.example',
      userId: 'u-logout',
      token: 'tok-logout',
      timeRange: 'all',
      local: {
        authScopeKey,
        nonSampleIdsUpdatedAt,
        summaryIds: matches.map((m) => m.id),
        loadMatch,
        yieldFn: async () => {},
      },
      fetchGlobalStatsImpl: cloudFetch,
    });

    const localResult = await handle.localPromise;
    expect(localResult).toBeNull();
    expect(loadMatch.mock.calls.length).toBeLessThanOrEqual(4);

    // Resolving the stale pre-logout cloud request must not repopulate the cache.
    resolveCloud(createMockGlobalStats(55));
    await handle.cloudPromise;

    const cloudKey = buildGlobalStatsCacheKey(
      'https://botc.example',
      'u-logout',
      'all',
    );
    const localKey = buildLocalStatsCacheKey(
      authScopeKey,
      0,
      nonSampleIdsUpdatedAt,
      'all',
    );
    expect(peekGlobalStats(cloudKey)).toBeNull();
    expect(peekLocalStats(localKey)).toBeUndefined();
  });

  it('cancels an active local prewarm when cancelLocalPrewarm is called on mutation', async () => {
    const matches = Array.from({ length: 16 }, (_, i) =>
      createFixtureMatch(`mut-${i}`, '2026-12-28T10:00:00.000Z'),
    );
    const byId = new Map(matches.map((m) => [m.id, m]));
    let count = 0;
    const loadMatch = vi.fn(async (id: string) => {
      count += 1;
      if (count === 3) {
        cancelLocalPrewarm();
      }
      return byId.get(id) ?? null;
    });

    const nonSampleIdsUpdatedAt = buildNonSampleIdsUpdatedAt(matches);
    const localKey = buildLocalStatsCacheKey(
      'guest',
      0,
      nonSampleIdsUpdatedAt,
      'all',
    );

    const res = await getOrAggregateLocalStats({
      cacheKey: localKey,
      summaryIds: matches.map((m) => m.id),
      loadMatch,
      timeRange: 'all',
      yieldFn: async () => {},
      isBackground: true,
    });

    expect(res).toBeNull();
    expect(loadMatch.mock.calls.length).toBeLessThanOrEqual(5);
    expect(peekLocalStats(localKey)).toBeUndefined();
  });

  it('caches guest teaser with 60s TTL and deduplicates inflight teaser calls', async () => {
    let resolveTeaser!: (value: GlobalStatsTeaserResponse) => void;
    const teaserFetch = vi.fn(
      () =>
        new Promise<GlobalStatsTeaserResponse>((resolve) => {
          resolveTeaser = resolve;
        }),
    );

    const baseNow = 1_700_000_000_000;
    const t1 = getOrFetchGlobalTeaser({
      serverBaseUrl: 'https://botc.example/',
      fetchImpl: teaserFetch,
      nowMs: baseNow,
    });
    const t2 = getOrFetchGlobalTeaser({
      serverBaseUrl: 'https://botc.example',
      fetchImpl: teaserFetch,
      nowMs: baseNow,
    });

    expect(teaserFetch).toHaveBeenCalledTimes(1);

    const payload = createMockTeaser(412);
    resolveTeaser(payload);
    const [r1, r2] = await Promise.all([t1, t2]);
    expect(r1).toEqual(payload);
    expect(r2).toEqual(payload);

    // Fresh within 60s TTL
    expect(peekGlobalTeaser('https://botc.example', baseNow + 10_000)).toEqual(
      payload,
    );
    // Expired at TTL boundary
    expect(
      peekGlobalTeaser(
        'https://botc.example',
        baseNow + GLOBAL_STATS_CACHE_TTL_MS,
      ),
    ).toBeNull();
  });
});
