import { describe, expect, it, vi } from 'vitest';
import {
  MobileApiError,
  addBookmark,
  changeAuthPassword,
  createShareLink,
  deleteShareLink,
  deleteUserAvatar,
  emptyCloudTrash,
  fetchCloudTrash,
  fetchMyMatchesVisibility,
  fetchSyncBootstrap,
  listBookmarks,
  listShareLinks,
  purgeCloudTrashItem,
  regenerateRecoveryCodes,
  removeBookmark,
  restoreCloudTrashItem,
  updateAuthProfile,
  updateGlobalStatsPreferences,
  updateItemVisibility,
  updateShareLink,
  type AuthUser,
  type GlobalStatsResponse,
} from '../api/mobileApiClient';
import { isHapticsEnabled, setHapticsEnabled } from '../motion/haptics';
import {
  CACHED_USER_PREF_KEY,
  SESSION_TOKEN_SECRET_KEY,
  SYNC_CURSOR_PREF_KEY,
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
import {
  DEFAULT_MOBILE_SETTINGS,
  MOBILE_SETTINGS_PREF_KEY,
  createMobileSettingsStore,
  formatDefaultPlayerName,
  mapCloudAppSettingsToMobilePatch,
} from '../storage/mobileSettingsStore';
import {
  base64ToUint8Array,
  resolveImageUri,
  uploadOrInlineEventImage,
  uploadUserAvatar,
  type EventImageAttachment,
  type PickedImage,
} from './mobileImagePicker';
import { aggregateLocalMatchStatsAsync } from './mobileLocalStats';
import {
  appendEvent,
  assignRole,
  computeMatchStats,
  createEmptyMatch,
  createSampleMatch,
  officialRoleLibrary,
  setMatchOutcome,
  updateEvent,
  type Match,
  type SavedCustomScript,
} from './sharedEngine';
import {
  buildGlobalStatsCacheKey,
  buildLocalStatsCacheKey,
  buildNonSampleIdsUpdatedAt,
  clearAllStatsCaches,
  getOrAggregateLocalStats,
  getOrFetchGlobalStats,
  peekGlobalStats,
  peekLocalStats,
  prewarmStatsInBackground,
} from './statsPreloadCache';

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

describe('realUserChaos (beta.9): 152-match incremental sync, stalled-body timeout, forceRestart & cancelSync', () => {
  it('uses ?since= cursor across 152 local matches and skips reading untouched SQLite rows', async () => {
    const baseDb = createWebMobileDatabase(createMemoryStorage());
    const readIds: string[] = [];
    const trackedDb: MobileDatabaseAdapter = {
      ...baseDb,
      async getMatch(id: string) {
        readIds.push(id);
        return baseDb.getMatch(id);
      },
    };
    const secureStore = createMemorySecureStore();
    const user = makeAuthUser({ id: 'u-152', handle: 'inc_152_keeper' });
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_inc_152');
    await trackedDb.setPreference(CACHED_USER_PREF_KEY, user);

    const matchStore = createMobileMatchStore({ adapter: trackedDb, seedMatches: [] });
    await matchStore.ensureSeeded();

    const baseMs = Date.parse('2026-12-29T12:00:00.000Z');
    const versionMatches: Record<string, number> = {};
    for (let i = 0; i < 152; i += 1) {
      const id = `m152-${String(i + 1).padStart(3, '0')}`;
      const ts = new Date(baseMs - i * 60_000).toISOString();
      const m = makeMatch({
        id,
        title: `增量压测局 #${i + 1}`,
        updatedAt: ts,
        createdAt: ts,
        winner: i % 2 === 0 ? 'good' : 'evil',
      });
      await matchStore.saveMatch(m);
      versionMatches[id] = 1;
    }

    const cursorTs = '2026-12-29T12:30:00.000Z';
    await trackedDb.setPreference('authSync.versionMap.v1', {
      matches: versionMatches,
      scripts: {},
    });
    await trackedDb.setPreference(SYNC_CURSOR_PREF_KEY, cursorTs);

    let capturedBootstrapUrl = '';
    const pushedIds: string[] = [];
    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.includes('/api/capabilities')) {
        return jsonResponse(makeCapabilitiesPayload(user, true));
      }
      if (url.includes('/api/sync/bootstrap')) {
        capturedBootstrapUrl = url;
        return jsonResponse({
          incremental: true,
          hasCloudData: true,
          cursor: '2026-12-29T12:35:00.000Z',
          serverTime: '2026-12-29T12:35:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [
            {
              clientId: 'm152-001',
              version: 2,
              serverUpdatedAt: '2026-12-29T12:34:00.000Z',
              deletedAt: null,
              match: makeMatch({
                id: 'm152-001',
                title: '云端更新的第 1 局',
                updatedAt: '2026-12-29T12:34:00.000Z',
              }),
            },
          ],
          scripts: [],
          preferences: null,
        });
      }
      if (url.includes('/api/sync/matches/') && method === 'PUT') {
        const body = JSON.parse(String(init?.body)) as { match: Match };
        pushedIds.push(body.match.id);
        return jsonResponse({
          ok: true,
          clientId: body.match.id,
          version: 2,
          serverUpdatedAt: '2026-12-29T12:36:00.000Z',
          created: false,
          deduped: false,
          usage: EMPTY_USAGE,
        });
      }
      return jsonResponse({ ok: true });
    });

    const store = createAuthSyncStore({
      database: trackedDb,
      secureStore,
      matchStore,
      fetchImpl: mockFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });
    await store.initialize();

    // Mutate only 1 local match (m152-002) after init so it is dirty
    const dirtyCopy = await baseDb.getMatch('m152-002');
    expect(dirtyCopy).not.toBeNull();
    await matchStore.saveMatch({
      ...dirtyCopy!,
      title: '本地仅修改的第 2 局',
      updatedAt: '2026-12-29T12:33:00.000Z',
    });

    // Clear read counter right before incremental sync
    readIds.length = 0;

    const summary = await store.syncNow(matchStore);
    expect(summary).not.toBeNull();
    expect(capturedBootstrapUrl).toContain('since=');
    expect(decodeURIComponent(capturedBootstrapUrl)).toContain(cursorTs);
    expect(pushedIds).toEqual(['m152-002']);

    // Out of 152 matches, only the returned cloud delta (m152-001) and dirty local match (m152-002)
    // should be read from SQLite — the other 150 untouched matches MUST be skipped!
    const uniqueReads = new Set(readIds);
    expect(uniqueReads.size).toBeLessThanOrEqual(2);
    expect(uniqueReads.has('m152-003')).toBe(false);
    expect(uniqueReads.has('m152-152')).toBe(false);
    expect(store.getSnapshot().syncState).toBe('synced');
    expect(await trackedDb.getPreference<string>(SYNC_CURSOR_PREF_KEY)).toBe(
      '2026-12-29T12:35:00.000Z',
    );
    store.dispose();
  });

  it('recovers from a stalled response body via active timeout timer without hanging', async () => {
    const stalledFetch: typeof fetch = vi.fn(async (_input, init) => {
      const signal = init?.signal;
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json; charset=utf-8' }),
        json: () =>
          new Promise((_resolve, reject) => {
            if (signal?.aborted) {
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
              return;
            }
            signal?.addEventListener(
              'abort',
              () => {
                const err = new Error('Aborted');
                err.name = 'AbortError';
                reject(err);
              },
              { once: true },
            );
          }),
      } as unknown as Response;
    });

    await expect(
      fetchSyncBootstrap('https://botc-replayer.top', 'tok_stalled_body', undefined, {
        fetchImpl: stalledFetch,
        timeoutMs: 40,
      }),
    ).rejects.toSatisfy(
      (err: unknown) => err instanceof MobileApiError && err.status === 408,
    );
  });

  it('recovers a hung sync via cancelSync() and forceRestart: true', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    const user = makeAuthUser({ id: 'u-hung', handle: 'hung_recover_user' });
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_hung_recover');
    await db.setPreference(CACHED_USER_PREF_KEY, user);

    const matchStore = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await matchStore.ensureSeeded();

    let bootstrapAttempt = 0;
    const abortedSignals: boolean[] = [];

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse(makeCapabilitiesPayload(user, true));
      }
      if (url.includes('/api/sync/bootstrap')) {
        bootstrapAttempt += 1;
        const attempt = bootstrapAttempt;
        if (attempt <= 2) {
          // Hang until aborted by cancelSync() or forceRestart: true
          return new Promise<Response>((_resolve, reject) => {
            const sig = init?.signal;
            const onAbort = () => {
              abortedSignals.push(true);
              const err = new Error('Aborted');
              err.name = 'AbortError';
              reject(err);
            };
            if (sig?.aborted) {
              onAbort();
              return;
            }
            sig?.addEventListener('abort', onAbort, { once: true });
          });
        }
        return jsonResponse({
          incremental: false,
          hasCloudData: false,
          cursor: '2026-12-30T01:00:00.000Z',
          serverTime: '2026-12-30T01:00:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [],
          scripts: [],
          preferences: null,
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

    // 1) Hung sync #1 -> recover cleanly via cancelSync()
    const hung1 = store.syncNow(matchStore);
    await vi.waitFor(() => expect(bootstrapAttempt).toBe(1));
    expect(store.getSnapshot().syncState).toBe('syncing');
    expect(store.getSnapshot().syncProgressText).toBeTruthy();

    store.cancelSync();
    await hung1;
    expect(abortedSignals).toHaveLength(1);
    expect(store.getSnapshot().syncState).not.toBe('syncing');
    expect(store.getSnapshot().syncProgressText).toBeNull();

    // 2) Hung sync #2 -> recover cleanly via syncNow(matchStore, { forceRestart: true })
    const hung2 = store.syncNow(matchStore);
    await vi.waitFor(() => expect(bootstrapAttempt).toBe(2));
    expect(store.getSnapshot().syncState).toBe('syncing');

    const restarted = await store.syncNow(matchStore, { forceRestart: true });
    await hung2;

    expect(abortedSignals).toHaveLength(2);
    expect(bootstrapAttempt).toBe(3);
    expect(restarted).not.toBeNull();
    expect(store.getSnapshot().syncState).toBe('synced');
    expect(store.getSnapshot().syncProgressText).toBeNull();
    store.dispose();
  });
});

describe('realUserChaos (beta.9): mobileSettingsStore defaults, persistence & haptics gate', () => {
  it('defaults hapticsEnabled to false and persists settings across re-hydration', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const store1 = createMobileSettingsStore({ database: db, syncGlobalHaptics: true });

    // Before hydration: defaults must keep haptics OFF
    expect(store1.getSnapshot().hapticsEnabled).toBe(false);
    expect(store1.getSnapshot().preloadStatsInBackground).toBe(true);
    expect(store1.getSnapshot().defaultPeriodEnding).toBe(true);
    expect(store1.getSnapshot().introAnimationMode).toBe('auto');
    expect(store1.getSnapshot().autoSyncEnabled).toBe(true);
    expect(isHapticsEnabled()).toBe(false);

    await store1.initialize();
    expect(store1.getSnapshot()).toMatchObject({
      ...DEFAULT_MOBILE_SETTINGS,
      initialized: true,
    });

    await store1.update({
      hapticsEnabled: true,
      preloadStatsInBackground: false,
      introAnimationMode: 'quick',
      defaultPeriodEnding: false,
      autoSyncEnabled: false,
    });
    expect(isHapticsEnabled()).toBe(true);

    const persisted = await db.getPreference(MOBILE_SETTINGS_PREF_KEY);
    expect(persisted).toEqual({
      ...DEFAULT_MOBILE_SETTINGS,
      hapticsEnabled: true,
      preloadStatsInBackground: false,
      defaultPeriodEnding: false,
      introAnimationMode: 'quick',
      autoSyncEnabled: false,
    });

    // Fresh store instance re-hydrates persisted values from the same DB
    setHapticsEnabled(false);
    const store2 = createMobileSettingsStore({ database: db, syncGlobalHaptics: true });
    await store2.initialize();
    expect(store2.getSnapshot().hapticsEnabled).toBe(true);
    expect(store2.getSnapshot().preloadStatsInBackground).toBe(false);
    expect(store2.getSnapshot().introAnimationMode).toBe('quick');
    expect(store2.getSnapshot().defaultPeriodEnding).toBe(false);
    expect(store2.getSnapshot().autoSyncEnabled).toBe(false);
    expect(isHapticsEnabled()).toBe(true);

    // Restore global haptic gate default for subsequent tests
    setHapticsEnabled(false);
  });
});

describe('realUserChaos (beta.9): statsPreloadCache background prewarm deduplication', () => {
  it('deduplicates concurrent background prewarm + foreground screen open for both cloud & local stats', async () => {
    clearAllStatsCaches();
    const nowMs = Date.parse('2026-12-30T10:00:00.000Z');
    const serverBaseUrl = 'https://botc-replayer.top';
    const userId = 'u-prewarm-1';
    const token = 'tok_prewarm_1';

    const cloudDeferred = createDeferred<GlobalStatsResponse>();
    const cloudFetchSpy = vi.fn(() => cloudDeferred.promise);

    const sampleMatch = makeMatch({
      id: 'prewarm-local-1',
      title: '预热本地统计局 #1',
      updatedAt: '2026-12-29T10:00:00.000Z',
      winner: 'good',
    });
    const localLoadGate = createDeferred<void>();
    const loadMatchSpy = vi.fn(async (id: string) => {
      await localLoadGate.promise;
      return id === sampleMatch.id ? sampleMatch : null;
    });

    const nonSampleFingerprint = buildNonSampleIdsUpdatedAt([
      { id: sampleMatch.id, updatedAt: sampleMatch.updatedAt, isSample: false },
    ]);
    const localCacheKey = buildLocalStatsCacheKey(
      userId,
      0,
      nonSampleFingerprint,
      'all',
    );
    const globalCacheKey = buildGlobalStatsCacheKey(serverBaseUrl, userId, 'all');

    // 1) Kick off background prewarm
    const handle = prewarmStatsInBackground({
      serverBaseUrl,
      userId,
      token,
      timeRange: 'all',
      nowMs,
      fetchGlobalStatsImpl: cloudFetchSpy as unknown as Parameters<
        typeof prewarmStatsInBackground
      >[0]['fetchGlobalStatsImpl'],
      local: {
        authScopeKey: userId,
        localReloadNonce: 0,
        nonSampleIdsUpdatedAt: nonSampleFingerprint,
        summaryIds: [sampleMatch.id],
        loadMatch: loadMatchSpy,
        yieldFn: async () => {},
        nowMs,
      },
    });

    // 2) Immediately open Stats screen in foreground -> MUST attach to existing inflight promises
    const fgCloudPromise = getOrFetchGlobalStats({
      serverBaseUrl,
      userId,
      token,
      timeRange: 'all',
      nowMs,
      fetchImpl: cloudFetchSpy as unknown as Parameters<
        typeof getOrFetchGlobalStats
      >[0]['fetchImpl'],
    });
    const fgLocalPromise = getOrAggregateLocalStats({
      cacheKey: localCacheKey,
      summaryIds: [sampleMatch.id],
      loadMatch: loadMatchSpy,
      timeRange: 'all',
      nowMs,
      yieldFn: async () => {},
    });

    // Resolve underlying deferreds
    const fakeGlobal: GlobalStatsResponse = {
      cachedAt: '2026-12-30T10:00:00.000Z',
      cacheTtlSeconds: 60,
      overview: {
        eligibleMatches: 12,
        storytellerCount: 3,
        goodWins: 7,
        evilWins: 5,
        goodRate: 7 / 12,
        evilRate: 5 / 12,
        avgPlayers: 9.5,
        qualifiedScriptsCount: 1,
        playerBuckets: [],
        monthlyTrend: [],
      },
      scripts: [],
      roles: [],
      contributors: [],
      availableScripts: [],
    };
    cloudDeferred.resolve(fakeGlobal);
    localLoadGate.resolve();

    const [bgCloud, fgCloud, bgLocal, fgLocal] = await Promise.all([
      handle.cloudPromise,
      fgCloudPromise,
      handle.localPromise,
      fgLocalPromise,
    ]);

    expect(cloudFetchSpy).toHaveBeenCalledTimes(1);
    expect(loadMatchSpy).toHaveBeenCalledTimes(1);
    expect(bgCloud).toEqual(fakeGlobal);
    expect(fgCloud).toEqual(fakeGlobal);
    expect(bgLocal?.totalMatches).toBe(1);
    expect(fgLocal?.totalMatches).toBe(1);

    // 3) Subsequent peek hits immediately in 0ms
    expect(peekGlobalStats(globalCacheKey, nowMs)).toEqual(fakeGlobal);
    expect(peekLocalStats(localCacheKey)?.totalMatches).toBe(1);

    clearAllStatsCaches();
    expect(peekGlobalStats(globalCacheKey, nowMs)).toBeNull();
    expect(peekLocalStats(localCacheKey)).toBeUndefined();
  });
});

describe('realUserChaos (beta.10): expanded mobileSettingsStore & cloud preference hydration', () => {
  it('exposes Web-aligned defaults, hydrates cloud appSettings safely, and pushes preference patches', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    const settingsStore = createMobileSettingsStore({
      database: db,
      syncGlobalHaptics: false,
    });
    await settingsStore.initialize();

    expect(settingsStore.getSnapshot()).toMatchObject({
      defaultSeatCount: 12,
      initialPhaseMode: 'setup-only',
      defaultPlayerNameTemplate: 'player-prefix',
      defaultPeriodEnding: true,
      logDensity: 'comfortable',
      showInlineRoleIcons: true,
      showPlayerStatusTags: true,
      exportTheme: 'constructivist',
      storytellerName: '',
      watermarkMode: 'default',
      watermarkText: '',
      showDemonBluffs: true,
      showMatchAwards: true,
    });
    expect(formatDefaultPlayerName(3, 'player-prefix')).toBe('玩家3');
    expect(formatDefaultPlayerName(3, 'seat-suffix')).toBe('3号玩家');

    // Unknown cloud keys & legacy Web values map cleanly without crashing
    const mapped = mapCloudAppSettingsToMobilePatch({
      defaultSeatCount: 9, // snaps to nearest valid bucket (8 or 10)
      initialPhaseMode: 'setup-and-night1',
      defaultPlayerNameTemplate: 'x-hao-player',
      logDensity: 'compact',
      exportTheme: 'classic',
      watermarkMode: 'footer',
      watermarkText: '钟楼夜话',
      unknownFutureFlag: { nested: [1, 2, 3] },
    });
    expect(mapped).toMatchObject({
      initialPhaseMode: 'night-1',
      defaultPlayerNameTemplate: 'seat-suffix',
      logDensity: 'compact',
      exportTheme: 'obsidian',
      watermarkMode: 'custom',
      watermarkText: '钟楼夜话',
    });
    expect([8, 10]).toContain(mapped.defaultSeatCount);

    // Cloud bootstrap hydration into mobileSettingsStore + pushPreferences + updateCachedUser
    const user = makeAuthUser({ id: 'u-prefs-10', handle: 'prefs_keeper' });
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_prefs_10');
    await db.setPreference(CACHED_USER_PREF_KEY, user);

    const matchStore = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await matchStore.ensureSeeded();

    let pushedPrefBody: Record<string, unknown> | null = null;
    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.includes('/api/capabilities')) {
        return jsonResponse(makeCapabilitiesPayload(user, true));
      }
      if (url.includes('/api/sync/bootstrap')) {
        return jsonResponse({
          incremental: false,
          hasCloudData: true,
          cursor: '2026-12-30T08:00:00.000Z',
          serverTime: '2026-12-30T08:00:00.000Z',
          trashCount: 3,
          usage: { ...EMPTY_USAGE, trashMatches: 3 },
          matches: [],
          scripts: [],
          preferences: {
            version: 2,
            serverUpdatedAt: '2026-12-30T07:59:00.000Z',
            preferences: {
              appSettings: {
                defaultSeatCount: 15,
                logDensity: 'compact',
                storytellerName: '云端说书人',
                showDemonBluffs: false,
                bogusKey: 'ignored',
              },
            },
          },
        });
      }
      if (url.includes('/api/sync/preferences') && method === 'PUT') {
        pushedPrefBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return jsonResponse({
          ok: true,
          version: 3,
          serverUpdatedAt: '2026-12-30T08:01:00.000Z',
        });
      }
      return jsonResponse({ ok: true });
    });

    const authStore = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      settingsStore,
      fetchImpl: mockFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });
    await authStore.initialize();
    await authStore.syncNow(matchStore);

    expect(authStore.getSnapshot().trashCount).toBe(3);
    expect(settingsStore.getSnapshot()).toMatchObject({
      defaultSeatCount: 15,
      logDensity: 'compact',
      storytellerName: '云端说书人',
      showDemonBluffs: false,
    });

    const pushed = await authStore.pushPreferences({
      defaultSeatCount: 10,
      exportTheme: 'obsidian',
    });
    expect(pushed).toBe(true);
    expect(pushedPrefBody).toMatchObject({
      preferences: {
        appSettings: expect.objectContaining({
          defaultSeatCount: 10,
          exportTheme: 'obsidian',
        }),
      },
    });

    const updatedUser = makeAuthUser({
      ...user,
      displayName: '已更新昵称',
      avatarUrl: '/media/avatars/u-prefs-10.jpg',
    });
    await authStore.updateCachedUser(updatedUser);
    expect(authStore.getSnapshot().user?.displayName).toBe('已更新昵称');
    expect(authStore.getSnapshot().user?.avatarUrl).toBe('/media/avatars/u-prefs-10.jpg');
    expect(await db.getPreference<AuthUser>(CACHED_USER_PREF_KEY)).toMatchObject({
      displayName: '已更新昵称',
    });

    authStore.dispose();

    // Guest pushPreferences safely no-ops
    const guestDb = createWebMobileDatabase(createMemoryStorage());
    const guestStore = createAuthSyncStore({
      database: guestDb,
      secureStore: createMemorySecureStore(),
      matchStore: createMobileMatchStore({ adapter: guestDb, seedMatches: [] }),
      settingsStore,
      fetchImpl: vi.fn(),
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });
    await guestStore.initialize();
    expect(await guestStore.pushPreferences({ defaultSeatCount: 8 })).toBe(false);
    guestStore.dispose();
  });
});

describe('realUserChaos (beta.10): mobileImagePicker & uploadOrInlineEventImage fallback', () => {
  const sampleBase64 =
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
  const samplePicked: PickedImage = {
    uri: `data:image/png;base64,${sampleBase64}`,
    mimeType: 'image/png',
    width: 640,
    height: 480,
    byteSize: 68,
    base64: sampleBase64,
    dataUrl: `data:image/png;base64,${sampleBase64}`,
    fileName: 'grimoire-note.png',
  };

  it('uploads event image via COS presign -> PUT -> confirm when online & configured, and falls back to inline dataUrl offline', async () => {
    expect(base64ToUint8Array(sampleBase64).byteLength).toBeGreaterThan(0);
    expect(resolveImageUri('/media/a.jpg', 'https://botc-replayer.top/')).toBe(
      'https://botc-replayer.top/media/a.jpg',
    );
    expect(resolveImageUri('data:image/png;base64,AAA', 'https://botc-replayer.top')).toBe(
      'data:image/png;base64,AAA',
    );

    const calls: Array<{ url: string; method: string }> = [];
    const presignFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      calls.push({ url, method });
      if (url.includes('/api/media/presign')) {
        return jsonResponse(
          {
            assetId: 'asset-event-1',
            cosKey: 'users/u1/event/asset-event-1.png',
            putUrl: 'https://cos.example.local/upload/asset-event-1',
            publicUrl: 'https://cdn.example.local/users/u1/event/asset-event-1.png',
            contentType: 'image/png',
            expiresSec: 300,
          },
          201,
        );
      }
      if (url.startsWith('https://cos.example.local/upload/')) {
        return new Response('', { status: 200 });
      }
      if (url.includes('/api/media/asset-event-1/confirm')) {
        return jsonResponse({
          asset: {
            id: 'asset-event-1',
            kind: 'event_image',
            cosKey: 'users/u1/event/asset-event-1.png',
            contentType: 'image/png',
            byteSize: 68,
            status: 'confirmed',
            createdAt: '2026-12-30T08:00:00.000Z',
          },
          publicUrl: 'https://cdn.example.local/users/u1/event/asset-event-1.png',
          usedMediaBytes: 68,
          quotaMediaBytes: 50_000_000,
          avatarUrl: null,
        });
      }
      return jsonResponse({ error: 'unexpected' }, 404);
    });

    const uploaded = await uploadOrInlineEventImage(
      samplePicked,
      {
        authenticated: true,
        sessionToken: 'tok_media_1',
        serverBaseUrl: 'https://botc-replayer.top',
        cosMediaConfigured: true,
        fetchImpl: presignFetch,
      },
      '首夜板子留档',
    );
    expect(calls.map((c) => c.method)).toEqual(['POST', 'PUT', 'POST']);
    expect(uploaded).toEqual({
      id: 'asset-event-1',
      dataUrl: 'https://cdn.example.local/users/u1/event/asset-event-1.png',
      width: 640,
      height: 480,
      caption: '首夜板子留档',
    });

    // Offline network failure gracefully falls back to inline compressed dataUrl
    const offlineFetch: typeof fetch = vi.fn(async () => {
      throw new TypeError('Network request failed');
    });
    const inlined = await uploadOrInlineEventImage(
      samplePicked,
      {
        authenticated: true,
        sessionToken: 'tok_media_1',
        serverBaseUrl: 'https://botc-replayer.top',
        cosMediaConfigured: true,
        fetchImpl: offlineFetch,
      },
      '离线留档',
    );
    expect(inlined.dataUrl).toBe(samplePicked.dataUrl);
    expect(inlined.caption).toBe('离线留档');
    expect(inlined.width).toBe(640);
    expect(inlined.height).toBe(480);

    // Avatar upload: guest rejected, authenticated presign succeeds
    const guestAvatar = await uploadUserAvatar(samplePicked, {
      authenticated: false,
      sessionToken: null,
      serverBaseUrl: 'https://botc-replayer.top',
      fetchImpl: presignFetch,
    });
    expect(guestAvatar.ok).toBe(false);

    const avatarFetch: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.includes('/api/media/presign')) {
        return jsonResponse(
          {
            assetId: 'asset-av-1',
            cosKey: 'users/u1/avatar.png',
            putUrl: 'https://cos.example.local/upload/avatar',
            publicUrl: 'https://cdn.example.local/users/u1/avatar.png',
            contentType: 'image/png',
            expiresSec: 300,
          },
          201,
        );
      }
      if (url.startsWith('https://cos.example.local/upload/')) {
        return new Response('', { status: 200 });
      }
      return jsonResponse({
        asset: { id: 'asset-av-1', kind: 'avatar', cosKey: 'users/u1/avatar.png', contentType: 'image/png', byteSize: 68, status: 'confirmed', createdAt: '2026-12-30T08:00:00.000Z' },
        publicUrl: 'https://cdn.example.local/users/u1/avatar.png',
        avatarUrl: 'https://cdn.example.local/users/u1/avatar.png',
        usedMediaBytes: 68,
        quotaMediaBytes: 50_000_000,
      });
    });
    const uploadedAvatar = await uploadUserAvatar(samplePicked, {
      authenticated: true,
      sessionToken: 'tok_media_1',
      serverBaseUrl: 'https://botc-replayer.top',
      cosMediaConfigured: true,
      fetchImpl: avatarFetch,
    });
    expect(uploadedAvatar.ok).toBe(true);
    expect(uploadedAvatar.avatarUrl).toBe('https://cdn.example.local/users/u1/avatar.png');
  });
});

describe('realUserChaos (beta.10): profile, avatar, trash, visibility, share & bookmark API contracts', () => {
  it('dispatches exact HTTP methods, paths, and payloads across all new beta.10 API helpers', async () => {
    const base = 'https://botc-replayer.top';
    const tok = 'tok_beta10_api';
    const requests: Array<{ method: string; path: string; body: unknown }> = [];

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const parsed = new URL(String(input));
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      requests.push({ method, path: `${parsed.pathname}${parsed.search}`, body });

      if (parsed.pathname === '/api/auth/me' && method === 'PATCH') {
        return jsonResponse({ user: makeAuthUser({ displayName: '新说书人' }) });
      }
      if (parsed.pathname === '/api/auth/change-password') {
        return jsonResponse({ ok: true });
      }
      if (parsed.pathname === '/api/auth/regenerate-recovery-codes') {
        return jsonResponse({ recoveryCodes: ['AAAA-1111', 'BBBB-2222'] });
      }
      if (parsed.pathname === '/api/stats/global/preferences') {
        return jsonResponse({ statsOptIn: false, eligibleMatches: 12, excludedMatches: 0, totalCloudMatches: 12 });
      }
      if (parsed.pathname === '/api/media/avatar' && method === 'DELETE') {
        return jsonResponse({ ok: true, avatarUrl: null, usedMediaBytes: 0, quotaMediaBytes: 50_000_000 });
      }
      if (parsed.pathname === '/api/sync/trash' && method === 'GET') {
        return jsonResponse({
          items: [
            {
              kind: 'matches',
              clientId: 'trash-m-1',
              title: '被删对局',
              deletedAt: '2026-12-29T10:00:00.000Z',
              expiresAt: '2027-01-28T10:00:00.000Z',
              scriptName: '暗流涌动',
              playerCount: 10,
            },
          ],
          usage: { ...EMPTY_USAGE, trashMatches: 1 },
        });
      }
      if (parsed.pathname.endsWith('/restore') && method === 'POST') {
        return jsonResponse({ ok: true, version: 4, serverUpdatedAt: '2026-12-30T08:00:00.000Z', usage: EMPTY_USAGE });
      }
      if (parsed.pathname === '/api/sync/trash/matches/trash-m-2' && method === 'DELETE') {
        return jsonResponse({ ok: true, usage: EMPTY_USAGE });
      }
      if (parsed.pathname === '/api/sync/trash' && method === 'DELETE') {
        return jsonResponse({ ok: true, purgedMatches: 1, purgedScripts: 0, usage: EMPTY_USAGE });
      }
      if (parsed.pathname === '/api/social/my-matches') {
        return jsonResponse({ items: [{ clientId: 'm-1', visibility: 'public', updatedAt: '2026-12-30T08:00:00.000Z' }] });
      }
      if (parsed.pathname === '/api/social/visibility/match/m-1' && method === 'PATCH') {
        return jsonResponse({ ok: true, visibility: 'public', serverUpdatedAt: '2026-12-30T08:00:00.000Z' });
      }
      if (parsed.pathname === '/api/shares' && method === 'GET') {
        return jsonResponse({ items: [] });
      }
      if (parsed.pathname === '/api/shares' && method === 'POST') {
        return jsonResponse(
          {
            share: {
              slug: 'share-abc123',
              kind: 'match',
              clientId: 'm-1',
              title: '分享标题',
              hasPasscode: true,
              defaultBlind: false,
              allowImport: true,
              viewCount: 0,
              expiresAt: null,
              createdAt: '2026-12-30T08:00:00.000Z',
              updatedAt: '2026-12-30T08:00:00.000Z',
            },
          },
          201,
        );
      }
      if (parsed.pathname === '/api/shares/share-abc123' && method === 'PATCH') {
        return jsonResponse({
          share: {
            slug: 'share-abc123',
            kind: 'match',
            clientId: 'm-1',
            title: '更新后标题',
            hasPasscode: false,
            defaultBlind: false,
            allowImport: true,
            viewCount: 0,
            expiresAt: null,
            createdAt: '2026-12-30T08:00:00.000Z',
            updatedAt: '2026-12-30T08:01:00.000Z',
          },
        });
      }
      if (parsed.pathname === '/api/shares/share-abc123' && method === 'DELETE') {
        return jsonResponse({ ok: true });
      }
      if (parsed.pathname === '/api/bookmarks' && method === 'GET') {
        return jsonResponse({ items: [] });
      }
      if (parsed.pathname === '/api/bookmarks/st_astro' && method === 'POST') {
        return jsonResponse({ ok: true, handle: 'st_astro', isBookmarked: true });
      }
      if (parsed.pathname === '/api/bookmarks/st_astro' && method === 'DELETE') {
        return jsonResponse({ ok: true, handle: 'st_astro', isBookmarked: false });
      }
      return jsonResponse({ error: `Unhandled ${method} ${parsed.pathname}` }, 404);
    });

    const opts = { fetchImpl: mockFetch };
    expect((await updateAuthProfile(base, tok, { displayName: '新说书人' }, opts)).user.displayName).toBe('新说书人');
    expect((await changeAuthPassword(base, tok, { currentPassword: 'old', newPassword: 'newPassword123' }, opts)).ok).toBe(true);
    expect((await regenerateRecoveryCodes(base, tok, 'newPassword123', opts)).recoveryCodes).toHaveLength(2);
    expect((await updateGlobalStatsPreferences(base, tok, false, opts)).statsOptIn).toBe(false);
    expect((await deleteUserAvatar(base, tok, opts)).avatarUrl).toBeNull();
    expect((await fetchCloudTrash(base, tok, opts)).items).toHaveLength(1);
    expect((await restoreCloudTrashItem(base, tok, 'matches', 'trash-m-1', opts)).ok).toBe(true);
    expect((await purgeCloudTrashItem(base, tok, 'matches', 'trash-m-2', opts)).ok).toBe(true);
    expect((await emptyCloudTrash(base, tok, opts)).ok).toBe(true);
    expect((await fetchMyMatchesVisibility(base, tok, opts)).items[0]?.visibility).toBe('public');
    expect((await updateItemVisibility(base, tok, 'match', 'm-1', 'public', opts)).visibility).toBe('public');
    expect((await listShareLinks(base, tok, { kind: 'match', clientId: 'm-1' }, opts)).items).toEqual([]);
    expect((await createShareLink(base, tok, { kind: 'match', clientId: 'm-1', passcode: '2026' }, opts)).share.slug).toBe('share-abc123');
    expect((await updateShareLink(base, tok, 'share-abc123', { defaultBlind: true, passcode: null }, opts)).share.hasPasscode).toBe(false);
    expect((await deleteShareLink(base, tok, 'share-abc123', opts)).ok).toBe(true);
    expect((await listBookmarks(base, tok, opts)).items).toEqual([]);
    expect((await addBookmark(base, tok, '@st_astro', opts)).isBookmarked).toBe(true);
    expect((await removeBookmark(base, tok, '@st_astro', opts)).isBookmarked).toBe(false);

    expect(requests.map((r) => `${r.method} ${r.path}`)).toEqual([
      'PATCH /api/auth/me',
      'POST /api/auth/change-password',
      'POST /api/auth/regenerate-recovery-codes',
      'PATCH /api/stats/global/preferences',
      'DELETE /api/media/avatar',
      'GET /api/sync/trash',
      'POST /api/sync/trash/matches/trash-m-1/restore',
      'DELETE /api/sync/trash/matches/trash-m-2',
      'DELETE /api/sync/trash',
      'GET /api/social/my-matches',
      'PATCH /api/social/visibility/match/m-1',
      'GET /api/shares?kind=match&clientId=m-1',
      'POST /api/shares',
      'PATCH /api/shares/share-abc123',
      'DELETE /api/shares/share-abc123',
      'GET /api/bookmarks',
      'POST /api/bookmarks/st_astro',
      'DELETE /api/bookmarks/st_astro',
    ]);
  });
});

describe('realUserChaos (beta.10): event.images persistence & backup roundtrip', () => {
  it('persists event.images through matchStore save/reload, updateEvent edits, and mobileBackup roundtrip', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const store = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await store.ensureSeeded();

    const baseMatch = makeMatch({
      id: 'match-images-roundtrip',
      title: '插图持久化测试局',
      updatedAt: '2026-12-30T08:00:00.000Z',
    });
    const phaseId = baseMatch.phases[0]!.id;
    const img1: EventImageAttachment = {
      id: 'ev-img-1',
      dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==',
      width: 800,
      height: 600,
      caption: '首夜魔典拍照',
    };
    const img2: EventImageAttachment = {
      id: 'ev-img-2',
      dataUrl: 'https://cdn.example.local/users/u1/event/ev-img-2.jpg',
      width: 1024,
      height: 768,
      caption: '白昼投票记录',
    };

    const withImage = appendEvent(baseMatch, {
      id: 'ev-img-roundtrip-1',
      phaseId,
      typeId: 'custom',
      at: '2026-12-30T08:00:01.000Z',
      payload: {},
      text: '首夜插图备注',
      images: [img1],
    });
    await store.saveMatch(withImage);

    const reloaded1 = await store.getMatch(baseMatch.id);
    expect(reloaded1?.events).toHaveLength(1);
    expect(reloaded1?.events[0]?.images).toEqual([img1]);

    // Update event to add a 2nd image and remove the 1st
    const eventId = reloaded1!.events[0]!.id;
    const updated = updateEvent(reloaded1!, eventId, {
      text: '更新后的插图备注',
      images: [img1, img2],
    });
    await store.saveMatch(updated);

    const reloaded2 = await store.getMatch(baseMatch.id);
    expect(reloaded2?.events[0]?.images).toEqual([img1, img2]);

    // Roundtrip through mobileBackup JSON
    const backupJson = await buildMobileBackupBundleAsync(
      [reloaded2!],
      [],
      '2026-12-30T08:05:00.000Z',
    );
    const parsed = await parseMobileBackupBundleAsync(backupJson);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.matches[0]?.events[0]?.images).toEqual([img1, img2]);
  });
});

describe('realUserChaos (beta.11): profile/avatar sync parity & image proxy fallback', () => {
  it('syncs updated profile & avatar URL via bootstrap.user and constructs /api/image-proxy fallback URIs', async () => {
    const { buildProxiedImageUri, buildImageSource } = await import('./mobileImagePicker');
    const cosUrl = 'https://botc-media.cos.ap-guangzhou.myqcloud.com/u1/avatar/new.webp';
    expect(buildProxiedImageUri(cosUrl, 'https://botc-replayer.top')).toBe(
      `https://botc-replayer.top/api/image-proxy?url=${encodeURIComponent(cosUrl)}`,
    );
    expect(buildImageSource(cosUrl, 'https://botc-replayer.top').uri).toBe(cosUrl);

    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_chaos_profile');
    const matchStore = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await matchStore.ensureSeeded();

    const updatedUser = makeAuthUser({
      id: 'user-chaos-profile',
      handle: 'chaos_keeper',
      displayName: '同步后说书人',
      folioTitle: '新同步卷宗',
      bio: '跨端同步简介',
      avatarUrl: cosUrl,
      usedMediaBytes: 20480,
      quotaMediaBytes: 52428800,
      recoveryCodesRemaining: 7,
      updatedAt: '2026-12-30T11:00:00.000Z',
    });

    const mockFetch: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse({
          available: true,
          auth: true,
          sync: true,
          social: true,
          liveBridge: false,
          media: true,
          registrationMode: 'open',
          cosBackupConfigured: false,
          cosMediaConfigured: true,
          maintenance: null,
          authenticated: true,
          user: makeAuthUser({ id: 'user-chaos-profile', handle: 'chaos_keeper' }),
        });
      }
      if (url.includes('/api/sync/bootstrap')) {
        return jsonResponse({
          incremental: false,
          hasCloudData: false,
          cursor: '2026-12-30T11:00:00.000Z',
          serverTime: '2026-12-30T11:00:00.000Z',
          trashCount: 0,
          usage: {
            usedMatches: 0,
            quotaMatches: 500,
            usedScripts: 0,
            quotaScripts: 200,
            trashMatches: 0,
            trashScripts: 0,
          },
          matches: [],
          scripts: [],
          preferences: null,
          user: updatedUser,
        });
      }
      return jsonResponse({ error: 'unexpected' }, 404);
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

    expect(store.getSnapshot().user).toMatchObject({
      displayName: '同步后说书人',
      folioTitle: '新同步卷宗',
      bio: '跨端同步简介',
      avatarUrl: cosUrl,
      usedMediaBytes: 20480,
      recoveryCodesRemaining: 7,
    });
    store.dispose();
  });
});
