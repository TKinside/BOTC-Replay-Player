import { describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../api/mobileApiClient';
import {
  CACHED_USER_PREF_KEY,
  SESSION_TOKEN_SECRET_KEY,
  createAuthSyncStore,
} from '../storage/authSyncStore';
import { createMobileMatchStore } from '../storage/matchStore';
import {
  MOBILE_BACKUP_SCHEMA,
  buildMobileBackupBundleAsync,
  parseMobileBackupBundleAsync,
} from '../storage/mobileBackup';
import type { MobileDatabaseAdapter } from '../storage/mobileDatabase';
import {
  createWebMobileDatabase,
  type StorageLike,
} from '../storage/mobileDatabase.web';
import { createMemorySecureStore } from '../storage/mobileSecureStore';
import { aggregateLocalMatchStatsAsync } from './mobileLocalStats';
import {
  assignRole,
  computeMatchStats,
  createEmptyMatch,
  createSampleMatch,
  officialRoleLibrary,
  setMatchOutcome,
  type Match,
  type SavedCustomScript,
} from './sharedEngine';

function createMemoryStorage(): StorageLike {
  const backing = new Map<string, string>();
  return {
    getItem: (key) => backing.get(key) ?? null,
    setItem: (key, value) => {
      backing.set(key, value);
    },
    removeItem: (key) => {
      backing.delete(key);
    },
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

function createDeferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeAuthUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: 'chaos-user-1',
    handle: 'chaos_storyteller',
    displayName: '混沌说书人',
    folioTitle: '混沌手札',
    bio: '',
    avatarKey: null,
    avatarUrl: null,
    email: null,
    emailVerified: false,
    profileVisibility: 'private',
    showStatsOnProfile: false,
    statsOptIn: true,
    status: 'active',
    groupId: 'default',
    groupName: '标准说书人',
    groupBadge: null,
    quotaMatches: 500,
    quotaScripts: 200,
    quotaMediaBytes: 50 * 1024 * 1024,
    quotaShares: 200,
    allowPublicProfile: true,
    allowLiveBridge: false,
    experimentalFeatures: [],
    usedMediaBytes: 0,
    recoveryCodesRemaining: 8,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeCapabilitiesPayload(user: AuthUser | null, authenticated: boolean) {
  return {
    available: true,
    auth: true,
    sync: true,
    social: true,
    liveBridge: false,
    media: false,
    registrationMode: 'open',
    cosBackupConfigured: false,
    cosMediaConfigured: false,
    maintenance: null,
    authenticated,
    user,
  };
}

const EMPTY_USAGE = {
  usedMatches: 0,
  quotaMatches: 500,
  usedScripts: 0,
  quotaScripts: 200,
  trashMatches: 0,
  trashScripts: 0,
};

function makeMatch(params: {
  id: string;
  title: string;
  updatedAt: string;
  createdAt?: string;
  winner?: 'good' | 'evil' | 'other' | null;
  outcomeNote?: string;
  editionId?: 'tb' | 'bmr' | 'snv';
}): Match {
  const script = officialRoleLibrary.buildEditionSnapshot(
    params.editionId ?? 'tb',
    'zh-CN',
  );
  let m = createEmptyMatch({
    title: params.title,
    script,
    initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
    initialPhaseMode: 'setup-only',
  });
  m = {
    ...m,
    id: params.id,
    createdAt: params.createdAt ?? params.updatedAt,
    updatedAt: params.updatedAt,
  };
  if (params.editionId === 'bmr') {
    m = assignRole(m, m.players[0]!.id, 'grandmother');
    m = assignRole(m, m.players[1]!.id, 'chambermaid');
    m = assignRole(m, m.players[2]!.id, 'exorcist');
    m = assignRole(m, m.players[3]!.id, 'godfather');
    m = assignRole(m, m.players[4]!.id, 'zombuul');
  } else {
    m = assignRole(m, m.players[0]!.id, 'washerwoman');
    m = assignRole(m, m.players[1]!.id, 'fortuneteller');
    m = assignRole(m, m.players[2]!.id, 'chef');
    m = assignRole(m, m.players[3]!.id, 'poisoner');
    m = assignRole(m, m.players[4]!.id, 'imp');
  }
  if (params.winner) {
    m = setMatchOutcome(m, {
      winner: params.winner,
      note: params.outcomeNote ?? '',
    });
  }
  return {
    ...m,
    id: params.id,
    createdAt: params.createdAt ?? params.updatedAt,
    updatedAt: params.updatedAt,
  };
}

function makeCustomScript(id: string, name: string, updatedAt: string): SavedCustomScript {
  const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
  return {
    id,
    name,
    version: 'v1.0',
    pinned: false,
    createdAt: updatedAt,
    updatedAt,
    snapshot: {
      ...tb,
      id,
      name,
      origin: { kind: 'townsquare-json' },
    },
  };
}

describe('realUserChaos: matchStore concurrency storms', () => {
  it('serializes interleaved saveMatch, deleteMatch, and refresh so stale refresh never clobbers newer edits or resurrects deletions', async () => {
    const baseDb = createWebMobileDatabase(createMemoryStorage());
    const staleRefreshGate = createDeferred<void>();
    let interceptFirstListAfterSeed = false;
    let listGateUsed = false;

    const delayedDb: MobileDatabaseAdapter = {
      ...baseDb,
      async listMatchSummaries() {
        const snapshot = await baseDb.listMatchSummaries();
        if (interceptFirstListAfterSeed && !listGateUsed) {
          listGateUsed = true;
          await staleRefreshGate.promise;
        }
        return snapshot;
      },
    };

    const store = createMobileMatchStore({ adapter: delayedDb, seedMatches: [] });
    await store.ensureSeeded();

    const mKeep = makeMatch({
      id: 'storm-keep',
      title: '初始标题 v1',
      updatedAt: '2026-12-28T10:00:00.000Z',
    });
    const mDelete = makeMatch({
      id: 'storm-delete',
      title: '将被删除局',
      updatedAt: '2026-12-28T10:01:00.000Z',
    });
    await store.saveMatch(mKeep);
    await store.saveMatch(mDelete);

    // Start a slow refresh BEFORE issuing rapid edits and deletes.
    interceptFirstListAfterSeed = true;
    const refreshPromise = store.refresh();

    // Fire rapid interleaved saves & delete while refresh is pending.
    const savePromises: Array<Promise<unknown>> = [];
    for (let v = 2; v <= 10; v += 1) {
      savePromises.push(
        store.saveMatch({
          ...mKeep,
          title: `极速编辑 v${v}`,
          updatedAt: `2026-12-28T10:0${v}:00.000Z`,
        }),
      );
    }
    const delPromise = store.deleteMatch(mDelete.id);

    // Release stale refresh gate & await everything.
    staleRefreshGate.resolve();
    await Promise.all([refreshPromise, ...savePromises, delPromise]);

    const snap = store.getSnapshot();
    expect(snap.summaries.some((s) => s.id === mDelete.id)).toBe(false);
    expect(await store.getMatch(mDelete.id)).toBeNull();
    expect(snap.summaries.find((s) => s.id === mKeep.id)?.title).toBe('极速编辑 v10');
    expect((await store.getMatch(mKeep.id))?.title).toBe('极速编辑 v10');
  });

  it('keeps UI snapshot consistent on deleteMatch even when adapter.setPreference throws', async () => {
    const baseDb = createWebMobileDatabase(createMemoryStorage());
    let failActivePref = false;
    const flakyDb: MobileDatabaseAdapter = {
      ...baseDb,
      async setPreference(key, value) {
        if (failActivePref && key === 'mobile.activeMatchId.v1') {
          throw new Error('Preference write failed');
        }
        return baseDb.setPreference(key, value);
      },
    };

    const store = createMobileMatchStore({ adapter: flakyDb, seedMatches: [] });
    await store.ensureSeeded();

    const m1 = makeMatch({
      id: 'del-pref-1',
      title: '首局',
      updatedAt: '2026-12-28T11:00:00.000Z',
    });
    const m2 = makeMatch({
      id: 'del-pref-2',
      title: '次局',
      updatedAt: '2026-12-28T10:00:00.000Z',
    });
    await store.saveMatch(m1);
    await store.saveMatch(m2);
    await store.setActiveMatchId(m1.id);

    failActivePref = true;
    await store.deleteMatch(m1.id);

    expect(store.getSnapshot().summaries.map((s) => s.id)).toEqual([m2.id]);
    expect(store.getSnapshot().activeMatchId).toBe(m2.id);
    expect(await store.getMatch(m1.id)).toBeNull();
  });
});

describe('realUserChaos: authSyncStore offline, timeout, mid-sync race & conflict resilience', () => {
  it('retains cached user and offline syncState on both network error and HTTP 500 cold-start, then syncs on reconnect', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    const cachedUser = makeAuthUser({
      id: 'cold-user-1',
      handle: 'cold_keeper',
      displayName: '冷启动守秘人',
    });
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_cold_start_1');
    await db.setPreference(CACHED_USER_PREF_KEY, cachedUser);

    const matchStore = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await matchStore.ensureSeeded();

    // Case A: HTTP 500 on /api/capabilities during cold start
    let mode: '500' | 'offline' | 'online' = '500';
    const mockFetch: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      if (mode === '500') {
        return jsonResponse({ error: 'Internal Server Error' }, 500);
      }
      if (mode === 'offline') {
        throw new TypeError('Network request failed');
      }
      if (url.includes('/api/capabilities')) {
        return jsonResponse(makeCapabilitiesPayload(cachedUser, true));
      }
      if (url.includes('/api/sync/bootstrap')) {
        return jsonResponse({
          incremental: false,
          hasCloudData: false,
          cursor: '2026-12-29T10:00:00.000Z',
          serverTime: '2026-12-29T10:00:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [],
          scripts: [],
          preferences: null,
        });
      }
      return jsonResponse({ ok: true });
    });

    const store500 = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: mockFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });
    await store500.initialize();
    expect(store500.getSnapshot().authenticated).toBe(true);
    expect(store500.getSnapshot().user?.handle).toBe('cold_keeper');
    expect(store500.getSnapshot().syncState).toBe('offline');
    expect(await secureStore.getSecret(SESSION_TOKEN_SECRET_KEY)).toBe('tok_cold_start_1');
    store500.dispose();

    // Case B: Network failure on cold start, then reconnect succeeds
    mode = 'offline';
    const storeOffline = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: mockFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: true,
      autoSyncDebounceMs: 20,
    });
    await storeOffline.initialize();
    expect(storeOffline.getSnapshot().authenticated).toBe(true);
    expect(storeOffline.getSnapshot().user?.displayName).toBe('冷启动守秘人');
    expect(storeOffline.getSnapshot().syncState).toBe('offline');

    // Network recovers -> syncOnReconnect brings store cleanly to 'synced'
    mode = 'online';
    await storeOffline.syncOnReconnect();
    expect(storeOffline.getSnapshot().syncState).toBe('synced');
    expect(storeOffline.getSnapshot().authenticated).toBe(true);
    storeOffline.dispose();
  });

  it('classifies HTTP 408 timeout as offline instead of fatal error during sync', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    const user = makeAuthUser({ handle: 'timeout_user' });
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_timeout_408');
    await db.setPreference(CACHED_USER_PREF_KEY, user);

    const matchStore = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await matchStore.ensureSeeded();

    const mockFetch: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse(makeCapabilitiesPayload(user, true));
      }
      if (url.includes('/api/sync/bootstrap')) {
        return jsonResponse({ error: '请求超时', code: 'REQUEST_TIMEOUT' }, 408);
      }
      return jsonResponse({ ok: true });
    });

    const store = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: mockFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });
    await store.initialize();

    const result = await store.syncNow(matchStore);
    expect(result).toBeNull();
    expect(store.getSnapshot().syncState).toBe('offline');
    expect(store.getSnapshot().authenticated).toBe(true);
    expect(await secureStore.getSecret(SESSION_TOKEN_SECRET_KEY)).toBe('tok_timeout_408');
    store.dispose();
  });

  it('prevents mid-sync delete resurrection and preserves mid-sync local edits as dirty for follow-up push', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    const user = makeAuthUser({ handle: 'race_user' });
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_race_001');

    const matchStore = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await matchStore.ensureSeeded();

    const doomedMatch = makeMatch({
      id: 'match-mid-delete',
      title: '同步中将被删局',
      updatedAt: '2026-12-28T12:00:00.000Z',
    });
    const editedMatchV1 = makeMatch({
      id: 'match-mid-edit',
      title: '同步中编辑 v1',
      updatedAt: '2026-12-28T12:01:00.000Z',
    });
    await matchStore.saveMatch(doomedMatch);
    await matchStore.saveMatch(editedMatchV1);

    const bootstrapGate = createDeferred<void>();
    const putGate = createDeferred<void>();
    const pushedTitles: string[] = [];
    const deletedIds: string[] = [];
    let firstBootstrap = true;
    let firstPut = true;

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();

      if (url.includes('/api/capabilities')) {
        return jsonResponse(makeCapabilitiesPayload(user, true));
      }
      if (url.includes('/api/sync/bootstrap')) {
        if (firstBootstrap) {
          firstBootstrap = false;
          await bootstrapGate.promise;
          return jsonResponse({
            incremental: false,
            hasCloudData: true,
            cursor: '2026-12-28T12:05:00.000Z',
            serverTime: '2026-12-28T12:05:00.000Z',
            trashCount: 0,
            usage: EMPTY_USAGE,
            matches: [
              {
                clientId: doomedMatch.id,
                version: 2,
                serverUpdatedAt: '2026-12-28T12:04:00.000Z',
                deletedAt: null,
                match: { ...doomedMatch, updatedAt: '2026-12-28T12:04:00.000Z' },
              },
            ],
            scripts: [],
            preferences: null,
          });
        }
        return jsonResponse({
          incremental: true,
          hasCloudData: true,
          cursor: '2026-12-28T12:10:00.000Z',
          serverTime: '2026-12-28T12:10:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [],
          scripts: [],
          preferences: null,
        });
      }
      if (url.includes('/api/sync/matches/match-mid-edit') && method === 'PUT') {
        const body = JSON.parse(String(init?.body)) as { match: Match };
        pushedTitles.push(body.match.title ?? '');
        if (firstPut) {
          firstPut = false;
          await putGate.promise;
        }
        return jsonResponse({
          ok: true,
          clientId: body.match.id,
          version: pushedTitles.length,
          serverUpdatedAt: '2026-12-28T12:06:00.000Z',
          created: pushedTitles.length === 1,
          deduped: false,
          usage: EMPTY_USAGE,
        });
      }
      if (url.includes('/api/sync/matches/') && method === 'DELETE') {
        const id = decodeURIComponent(url.split('/api/sync/matches/')[1] ?? '');
        deletedIds.push(id);
        return jsonResponse({
          ok: true,
          version: 3,
          serverUpdatedAt: '2026-12-28T12:07:00.000Z',
          deleted: true,
          usage: EMPTY_USAGE,
        });
      }
      return jsonResponse({ ok: true });
    });

    const store = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: mockFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });
    await store.initialize();

    // Start sync #1 -> paused inside fetchSyncBootstrap
    const sync1 = store.syncNow(matchStore);
    await vi.waitFor(() => expect(firstBootstrap).toBe(false));

    // Delete `match-mid-delete` locally while bootstrap is in-flight!
    await matchStore.deleteMatch(doomedMatch.id);

    // Release bootstrap -> it will proceed to PUT `match-mid-edit` v1 and pause at putGate
    bootstrapGate.resolve();
    await vi.waitFor(() => expect(firstPut).toBe(false));

    // Edit `match-mid-edit` to v2 while v1 PUT is in-flight!
    await matchStore.saveMatch({
      ...editedMatchV1,
      title: '同步中编辑 v2',
      updatedAt: '2026-12-28T12:08:00.000Z',
    });

    // Release PUT gate & await sync #1
    putGate.resolve();
    await sync1;

    // 1) Deleted match MUST NOT be resurrected locally by bootstrap
    expect(await matchStore.getMatch(doomedMatch.id)).toBeNull();
    expect(
      matchStore.getSnapshot().summaries.some((s) => s.id === doomedMatch.id),
    ).toBe(false);

    // 2) Mid-sync edited match MUST stay dirty so sync #2 pushes v2
    expect(store.getSnapshot().pendingChangesCount).toBeGreaterThan(0);

    await store.syncNow(matchStore);
    expect(pushedTitles).toEqual(['同步中编辑 v1', '同步中编辑 v2']);
    expect(deletedIds).toContain(doomedMatch.id);
    expect(store.getSnapshot().pendingChangesCount).toBe(0);
    store.dispose();
  });

  it('aborts in-flight sync on mid-sync logout via epoch guard and wipes all state cleanly on HTTP 401', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    const userA = makeAuthUser({ id: 'u-a', handle: 'epoch_a' });
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_epoch_a');
    await db.setPreference(CACHED_USER_PREF_KEY, userA);

    const matchStore = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await matchStore.ensureSeeded();

    const cloudLeakMatch = makeMatch({
      id: 'match-post-logout-leak',
      title: '登出后不得落盘对局',
      updatedAt: '2026-12-28T15:00:00.000Z',
    });
    const bootstrapGate = createDeferred<void>();
    let bootstrapEntered = false;

    const mockFetchA: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse(makeCapabilitiesPayload(userA, true));
      }
      if (url.includes('/api/sync/bootstrap')) {
        bootstrapEntered = true;
        await bootstrapGate.promise;
        return jsonResponse({
          incremental: false,
          hasCloudData: true,
          cursor: '2026-12-28T15:01:00.000Z',
          serverTime: '2026-12-28T15:01:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [
            {
              clientId: cloudLeakMatch.id,
              version: 9,
              serverUpdatedAt: cloudLeakMatch.updatedAt,
              deletedAt: null,
              match: cloudLeakMatch,
            },
          ],
          scripts: [],
          preferences: null,
        });
      }
      if (url.includes('/api/auth/logout')) {
        return jsonResponse({ authenticated: false });
      }
      return jsonResponse({ ok: true });
    });

    const storeA = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: mockFetchA,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });
    await storeA.initialize();

    const inflightSync = storeA.syncNow(matchStore);
    await vi.waitFor(() => expect(bootstrapEntered).toBe(true));

    // Logout while bootstrap is in-flight!
    await storeA.logout();
    bootstrapGate.resolve();
    await inflightSync;

    expect(storeA.getSnapshot().authenticated).toBe(false);
    expect(storeA.getSnapshot().user).toBeNull();
    expect(storeA.getSnapshot().versionMap).toEqual({ matches: {}, scripts: {} });
    expect(await db.getPreference(CACHED_USER_PREF_KEY)).toBeNull();
    expect(await matchStore.getMatch(cloudLeakMatch.id)).toBeNull();
    storeA.dispose();

    // Part 2: HTTP 401 mid-sync wipes versionMap, pendingQueue, dirtyLocalKeys, and cached user
    const db401 = createWebMobileDatabase(createMemoryStorage());
    const secure401 = createMemorySecureStore();
    const user401 = makeAuthUser({ id: 'u-401', handle: 'expired_user' });
    await secure401.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_will_401');
    await db401.setPreference(CACHED_USER_PREF_KEY, user401);
    await db401.setPreference('authSync.versionMap.v1', {
      matches: { 'stale-m-1': 4 },
      scripts: { 'stale-s-1': 2 },
    });
    await db401.setPreference('authSync.pendingQueue.v1', {
      deletedMatchIds: ['stale-del-1'],
      deletedScriptIds: [],
    });

    const ms401 = createMobileMatchStore({ adapter: db401, seedMatches: [] });
    await ms401.ensureSeeded();
    const dirtyMatch = makeMatch({
      id: 'dirty-before-401',
      title: '401前脏数据',
      updatedAt: '2026-12-28T16:00:00.000Z',
    });
    await ms401.saveMatch(dirtyMatch);

    const mockFetch401: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse(makeCapabilitiesPayload(user401, true));
      }
      if (url.includes('/api/sync/bootstrap')) {
        return jsonResponse({ error: 'Token expired' }, 401);
      }
      return jsonResponse({ ok: true });
    });

    const store401 = createAuthSyncStore({
      database: db401,
      secureStore: secure401,
      matchStore: ms401,
      fetchImpl: mockFetch401,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });
    await store401.initialize();

    await expect(store401.syncNow(ms401)).rejects.toMatchObject({
      status: 401,
    });
    const snap401 = store401.getSnapshot();
    expect(snap401.authenticated).toBe(false);
    expect(snap401.user).toBeNull();
    expect(snap401.sessionToken).toBeNull();
    expect(snap401.versionMap).toEqual({ matches: {}, scripts: {} });
    expect(snap401.pendingChangesCount).toBe(0);
    expect(await secure401.getSecret(SESSION_TOKEN_SECRET_KEY)).toBeNull();
    expect(await db401.getPreference(CACHED_USER_PREF_KEY)).toBeNull();
    store401.dispose();
  });

  it('deletes local copy and clears dirty flag on 409 conflict with deletedAt when serverMs > localMs', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    const user = makeAuthUser({ handle: 'conflict_del_user' });
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_409_del');

    const matchStore = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await matchStore.ensureSeeded();

    const staleLocal = makeMatch({
      id: 'match-409-deleted',
      title: '本地旧副本已被云端删除',
      updatedAt: '2026-12-28T08:00:00.000Z',
    });
    await matchStore.saveMatch(staleLocal);

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse(makeCapabilitiesPayload(user, true));
      }
      if (url.includes('/api/sync/bootstrap')) {
        return jsonResponse({
          incremental: false,
          hasCloudData: false,
          cursor: '2026-12-28T15:00:00.000Z',
          serverTime: '2026-12-28T15:00:00.000Z',
          trashCount: 1,
          usage: EMPTY_USAGE,
          matches: [],
          scripts: [],
          preferences: null,
        });
      }
      if (url.includes('/api/sync/matches/match-409-deleted') && init?.method === 'PUT') {
        return jsonResponse(
          {
            ok: false,
            status: 409,
            code: 'VERSION_CONFLICT',
            error: '云端记录已移入回收站',
            serverVersion: 5,
            serverUpdatedAt: '2026-12-28T14:00:00.000Z',
            deletedAt: '2026-12-28T14:00:00.000Z',
            serverMatch: null,
          },
          409,
        );
      }
      return jsonResponse({ ok: true });
    });

    const store = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: mockFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });
    await store.initialize();

    await store.syncNow(matchStore);
    expect(await matchStore.getMatch(staleLocal.id)).toBeNull();
    expect(
      matchStore.getSnapshot().summaries.some((s) => s.id === staleLocal.id),
    ).toBe(false);
    expect(store.getSnapshot().pendingChangesCount).toBe(0);
    expect(store.getSnapshot().syncState).toBe('synced');
    store.dispose();
  });
});

describe('realUserChaos: 120-match local stats cancellation, cache isolation & parity', () => {
  it('handles 5 rapid overlapping cancellations across 120 matches and matches computeMatchStats parity (58% / 42%, sample-only, custom outcome)', async () => {
    const nowMs = Date.parse('2026-12-30T10:00:00.000Z');
    const baseMs = Date.parse('2026-12-29T12:00:00.000Z');

    // Build 120 matches: 100 recent decided (58 good, 42 evil) + 10 older ongoing + 5 custom outcome + 5 sample
    const matches: Match[] = [];
    for (let i = 0; i < 100; i += 1) {
      const ts = new Date(baseMs - i * 3600_000).toISOString();
      matches.push(
        makeMatch({
          id: `chaos-120-decided-${i}`,
          title: `统计压测 #${i + 1}`,
          updatedAt: ts,
          createdAt: ts,
          winner: i < 58 ? 'good' : 'evil',
          editionId: i % 3 === 0 ? 'bmr' : 'tb',
        }),
      );
    }
    for (let i = 0; i < 10; i += 1) {
      const ts = new Date(baseMs - (60 + i) * 24 * 3600_000).toISOString();
      matches.push(
        makeMatch({
          id: `chaos-120-ongoing-${i}`,
          title: `进行中局 #${i + 1}`,
          updatedAt: ts,
          createdAt: ts,
          winner: null,
        }),
      );
    }
    for (let i = 0; i < 5; i += 1) {
      const ts = new Date(baseMs - (i + 1) * 7200_000).toISOString();
      matches.push(
        makeMatch({
          id: `chaos-120-custom-${i}`,
          title: `教派自定义胜局 #${i + 1}`,
          updatedAt: ts,
          createdAt: ts,
          winner: 'other',
          outcomeNote: '教派阵营获胜',
        }),
      );
    }
    for (let i = 0; i < 5; i += 1) {
      matches.push(
        createSampleMatch({
          id: `chaos-120-sample-${i}`,
          now: '2026-12-29T00:00:00.000Z',
        }),
      );
    }
    expect(matches).toHaveLength(120);

    const byId = new Map(matches.map((m) => [m.id, m]));
    const summaryIds = matches.map((m) => m.id);

    // Fire 5 overlapping scans where each new token cancels the previous one
    let activeToken = 0;
    const promises = Array.from({ length: 5 }, (_, idx) => {
      const myToken = idx + 1;
      activeToken = myToken;
      return aggregateLocalMatchStatsAsync({
        summaryIds,
        loadMatch: async (id) => {
          await Promise.resolve();
          return byId.get(id) ?? null;
        },
        timeRange: 'all',
        isCancelled: () => activeToken !== myToken,
        nowMs,
        yieldFn: async () => {
          await Promise.resolve();
        },
      });
    });

    const settled = await Promise.all(promises);
    expect(settled.slice(0, 4)).toEqual([null, null, null, null]);

    const finalStats = settled[4];
    expect(finalStats).not.toBeNull();

    const expectedAll = computeMatchStats(matches, {
      timeRange: 'all',
      minGames: 1,
      nowMs,
    });
    expect(finalStats!.totalMatches).toBe(expectedAll.totalMatches);
    expect(finalStats!.goodWins).toBe(58);
    expect(finalStats!.evilWins).toBe(42);
    expect(finalStats!.goodWinRatePct).toBeCloseTo(58, 1);
    expect(finalStats!.evilWinRatePct).toBeCloseTo(42, 1);
    expect(finalStats!.ongoingMatches).toBe(expectedAll.ongoingMatches);
    expect(
      finalStats!.roles.slice(0, 6).map((r) => [r.groupKey, r.games, r.decidedGames, r.wins]),
    ).toEqual(
      expectedAll.roles.slice(0, 6).map((r) => [r.groupKey, r.games, r.decidedGames, r.wins]),
    );

    // Disjoint 30d window & sample-only dataset isolation
    const range30d = await aggregateLocalMatchStatsAsync({
      summaryIds,
      loadMatch: async (id) => byId.get(id) ?? null,
      timeRange: '30d',
      isCancelled: () => false,
      nowMs,
      yieldFn: async () => {},
    });
    const expected30d = computeMatchStats(matches, {
      timeRange: '30d',
      minGames: 1,
      nowMs,
    });
    expect(range30d?.totalMatches).toBe(expected30d.totalMatches);
    expect(range30d?.ongoingMatches).toBe(0);

    const sampleOnly = matches.filter((m) => m.id.includes('sample'));
    const sampleById = new Map(sampleOnly.map((m) => [m.id, m]));
    const sampleResult = await aggregateLocalMatchStatsAsync({
      summaryIds: sampleOnly.map((m) => m.id),
      loadMatch: async (id) => sampleById.get(id) ?? null,
      timeRange: 'all',
      isCancelled: () => false,
      nowMs,
      yieldFn: async () => {},
    });
    expect(sampleResult).toBeNull();
    expect(
      computeMatchStats(sampleOnly, { timeRange: 'all', minGames: 1, nowMs }).totalMatches,
    ).toBe(0);
  });
});

describe('realUserChaos: 100-match async backup export/parse roundtrip', () => {
  it('round-trips 100 matches and 10 custom scripts via buildMobileBackupBundleAsync/parseMobileBackupBundleAsync while stripping credentials', async () => {
    const baseMs = Date.parse('2026-12-29T12:00:00.000Z');
    const matches: Match[] = Array.from({ length: 100 }, (_, i) => {
      const ts = new Date(baseMs - i * 3600_000).toISOString();
      const m = makeMatch({
        id: `backup-100-m-${String(i + 1).padStart(3, '0')}`,
        title: `备份压测局 #${i + 1}`,
        updatedAt: ts,
        createdAt: ts,
        winner: i % 2 === 0 ? 'good' : 'evil',
      });
      if (i === 0) {
        return {
          ...m,
          meta: {
            ...(m.meta ?? {}),
            sessionToken: 'leaked-token-must-strip',
            apiKey: 'leaked-key-must-strip',
            safeTag: 'keep-backup-tag',
          },
        };
      }
      return m;
    });

    const customScripts: SavedCustomScript[] = Array.from({ length: 10 }, (_, i) =>
      makeCustomScript(
        `backup-script-${i + 1}`,
        `备份自制剧本 #${i + 1}`,
        new Date(baseMs - i * 60_000).toISOString(),
      ),
    );

    const exportedAt = '2026-12-30T03:00:00.000Z';
    const jsonText = await buildMobileBackupBundleAsync(
      matches,
      customScripts,
      exportedAt,
      { chunkSize: 10 },
    );

    expect(jsonText).toContain(MOBILE_BACKUP_SCHEMA);
    expect(jsonText).not.toContain('leaked-token-must-strip');
    expect(jsonText).not.toContain('leaked-key-must-strip');
    expect(jsonText).toContain('keep-backup-tag');

    const parsed = await parseMobileBackupBundleAsync(jsonText, { chunkSize: 10 });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;

    expect(parsed.exportedAt).toBe(exportedAt);
    expect(parsed.matches).toHaveLength(100);
    expect(parsed.customScripts).toHaveLength(10);
    expect(parsed.matches[0]?.id).toBe('backup-100-m-001');
    expect(parsed.matches[99]?.id).toBe('backup-100-m-100');
    expect((parsed.matches[0]?.meta as Record<string, unknown>)?.safeTag).toBe(
      'keep-backup-tag',
    );
    expect('sessionToken' in ((parsed.matches[0]?.meta as Record<string, unknown>) ?? {})).toBe(
      false,
    );
    expect('apiKey' in ((parsed.matches[0]?.meta as Record<string, unknown>) ?? {})).toBe(
      false,
    );
  });
});
