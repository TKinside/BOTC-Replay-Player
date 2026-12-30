import { describe, expect, it, vi } from 'vitest';
import {
  MOBILE_CLIENT_HEADER_NAME,
  MOBILE_CLIENT_HEADER_VALUE,
  resolveDefaultServerBaseUrl,
  type AuthUser,
} from '../api/mobileApiClient';
import {
  createEmptyMatch,
  createSampleMatch,
  isSampleMatch,
  officialRoleLibrary,
  type Match,
  type SavedCustomScript,
} from '../core/sharedEngine';
import {
  PREVIEW_ACTIVE_MATCH,
  PREVIEW_ARCHIVE_MATCHES,
} from '../data/previewFixtures';
import {
  CACHED_USER_PREF_KEY,
  SESSION_TOKEN_SECRET_KEY,
  SYNC_CURSOR_PREF_KEY,
  SYNC_UPLOAD_CONCURRENCY,
  createAuthSyncStore,
} from './authSyncStore';
import { createMobileMatchStore } from './matchStore';
import {
  createWebMobileDatabase,
  type StorageLike,
} from './mobileDatabase.web';
import { createMemorySecureStore } from './mobileSecureStore';
import { createMobileSettingsStore } from './mobileSettingsStore';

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

function makeAuthUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: 'user-1',
    handle: 'storyteller_a',
    displayName: '说书人甲',
    folioTitle: '暗影手札',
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
    createdAt: '2026-04-01T00:00:00.000Z',
    updatedAt: '2026-04-01T00:00:00.000Z',
    ...overrides,
  };
}

function makeTestMatch(params: {
  id: string;
  title: string;
  updatedAt: string;
}): Match {
  const script = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
  const base = createEmptyMatch({
    title: params.title,
    script,
    initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
    initialPhaseMode: 'setup-only',
  });
  return {
    ...base,
    id: params.id,
    createdAt: params.updatedAt,
    updatedAt: params.updatedAt,
  };
}

function makeTestScript(params: {
  id: string;
  name: string;
  updatedAt: string;
}): SavedCustomScript {
  const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
  return {
    id: params.id,
    name: params.name,
    version: 'v1.0',
    pinned: false,
    createdAt: params.updatedAt,
    updatedAt: params.updatedAt,
    snapshot: {
      ...tb,
      id: params.id,
      name: params.name,
      origin: { kind: 'townsquare-json' },
    },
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

describe('resolveDefaultServerBaseUrl', () => {
  it('resolves ?apiBase=, same-origin production hosts, and fallback domain correctly', () => {
    expect(
      resolveDefaultServerBaseUrl({
        hostname: 'localhost',
        search: '?apiBase=http://127.0.0.1:8787///',
      }),
    ).toBe('http://127.0.0.1:8787');
    expect(
      resolveDefaultServerBaseUrl({
        hostname: 'botc-replayer.top',
        search: '',
      }),
    ).toBe('');
    expect(
      resolveDefaultServerBaseUrl({
        hostname: 'botc-replay-player.vercel.app',
        search: '',
      }),
    ).toBe('');
    expect(
      resolveDefaultServerBaseUrl({
        hostname: 'localhost',
        search: '',
      }),
    ).toBe('https://botc-replayer.top');
    expect(resolveDefaultServerBaseUrl(null)).toBe('https://botc-replayer.top');
  });
});

describe('authSyncStore', () => {
  it('registers account, stores Bearer token securely, keeps recovery codes until cleared, and clears credentials on logout', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    const user = makeAuthUser({ handle: 'clockmaker', displayName: '钟表匠' });
    const receivedHeaders: Array<{ url: string; headers: Headers }> = [];

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      receivedHeaders.push({ url, headers });

      if (url.endsWith('/api/auth/register')) {
        return jsonResponse(
          {
            user,
            recoveryCodes: ['ABCD-1234', 'EFGH-5678'],
            sessionToken: 'tok_register_001',
          },
          201,
        );
      }
      if (url.endsWith('/api/auth/login')) {
        return jsonResponse({
          user,
          sessionToken: 'tok_login_002',
        });
      }
      if (url.endsWith('/api/auth/logout')) {
        return jsonResponse({ authenticated: false });
      }
      return jsonResponse({ error: 'Not found' }, 404);
    });

    const store = createAuthSyncStore({
      database: db,
      secureStore,
      fetchImpl: mockFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top/',
      autoSync: false,
    });

    const regResult = await store.register({
      handle: 'clockmaker',
      password: 'Password123',
      displayName: '钟表匠',
      inviteCode: 'BOTC-TEST-0001',
    });

    expect(regResult.user.handle).toBe('clockmaker');
    expect(regResult.recoveryCodes).toEqual(['ABCD-1234', 'EFGH-5678']);
    expect(store.getSnapshot().authenticated).toBe(true);
    expect(store.getSnapshot().recoveryCodes).toEqual(['ABCD-1234', 'EFGH-5678']);
    expect(await secureStore.getSecret(SESSION_TOKEN_SECRET_KEY)).toBe(
      'tok_register_001',
    );
    expect(
      receivedHeaders[0]?.headers.get(MOBILE_CLIENT_HEADER_NAME),
    ).toBe(MOBILE_CLIENT_HEADER_VALUE);

    store.clearRecoveryCodes();
    expect(store.getSnapshot().recoveryCodes).toBeNull();

    // Logout sends Bearer token and clears secure storage.
    await store.logout();
    expect(store.getSnapshot().authenticated).toBe(false);
    expect(store.getSnapshot().user).toBeNull();
    expect(store.getSnapshot().sessionToken).toBeNull();
    expect(await secureStore.getSecret(SESSION_TOKEN_SECRET_KEY)).toBeNull();
    expect(receivedHeaders[1]?.headers.get('Authorization')).toBe(
      'Bearer tok_register_001',
    );

    // Login stores the new Bearer token.
    await store.login('clockmaker', 'Password123');
    expect(store.getSnapshot().authenticated).toBe(true);
    expect(await secureStore.getSecret(SESSION_TOKEN_SECRET_KEY)).toBe(
      'tok_login_002',
    );
  });

  it('performs bidirectional syncNow: hydrates deduped scriptSnapshots, pushes local non-sample matches, skips sample matches, and never deletes local matches', async () => {
    const sharedStorage = createMemoryStorage();
    const db = createWebMobileDatabase(sharedStorage);
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_sync_100');

    const matchStore = createMobileMatchStore({
      adapter: db,
      seedMatches: [],
    });
    await matchStore.ensureSeeded();

    // Local matches: 1 real new match, 1 sample match (must NOT be pushed), 1 locally-only match whose cloud record is trashed (must NOT be deleted).
    const localNewMatch = makeTestMatch({
      id: 'match-local-new',
      title: '本地新对局',
      updatedAt: '2026-04-02T12:00:00.000Z',
    });
    const sampleMatch = createSampleMatch({
      id: 'match-sample-demo',
      now: '2026-04-02T13:00:00.000Z',
    });
    const localKeptWhenCloudDeleted = makeTestMatch({
      id: 'match-cloud-trashed',
      title: '本地保留不被删',
      updatedAt: '2026-04-01T08:00:00.000Z',
    });
    await matchStore.saveMatch(localNewMatch);
    await matchStore.saveMatch(sampleMatch);
    await matchStore.saveMatch(localKeptWhenCloudDeleted);

    const localScript = makeTestScript({
      id: 'script-local-1',
      name: '本地自制剧本',
      updatedAt: '2026-04-02T11:00:00.000Z',
    });
    await matchStore.saveCustomScript(localScript);

    // Cloud match & script delivered with deduplicated `scriptSnapshots`.
    const cloudMatchFull = makeTestMatch({
      id: 'match-cloud-1',
      title: '云端去重剧本对局',
      updatedAt: '2026-04-02T14:00:00.000Z',
    });
    const { script: cloudMatchScript, ...cloudMatchWithoutScript } = cloudMatchFull;

    const cloudScriptFull = makeTestScript({
      id: 'script-cloud-1',
      name: '云端去重自制剧本',
      updatedAt: '2026-04-02T14:10:00.000Z',
    });
    const { snapshot: cloudScriptSnapshot, ...cloudScriptWithoutSnapshot } =
      cloudScriptFull;

    const pushedMatchIds: string[] = [];
    const pushedScriptIds: string[] = [];

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      expect(headers.get(MOBILE_CLIENT_HEADER_NAME)).toBe(
        MOBILE_CLIENT_HEADER_VALUE,
      );
      expect(headers.get('Authorization')).toBe('Bearer tok_sync_100');

      if (url.includes('/api/capabilities')) {
        return jsonResponse({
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
          authenticated: true,
          user: makeAuthUser(),
        });
      }

      if (url.includes('/api/sync/bootstrap')) {
        expect(url).toContain('dedupeScripts=1');
        return jsonResponse({
          incremental: false,
          hasCloudData: true,
          cursor: '2026-04-02T15:00:00.000Z',
          serverTime: '2026-04-02T15:00:00.000Z',
          trashCount: 1,
          usage: EMPTY_USAGE,
          scriptSnapshots: {
            'hash-tb-1': cloudMatchScript,
            'hash-custom-1': cloudScriptSnapshot,
          },
          matches: [
            {
              clientId: cloudMatchFull.id,
              version: 3,
              serverUpdatedAt: '2026-04-02T14:00:00.000Z',
              deletedAt: null,
              scriptHash: 'hash-tb-1',
              match: { ...cloudMatchWithoutScript, scriptHash: 'hash-tb-1' },
            },
            {
              clientId: localKeptWhenCloudDeleted.id,
              version: 2,
              serverUpdatedAt: '2026-04-02T09:00:00.000Z',
              deletedAt: '2026-04-02T09:00:00.000Z',
              match: null,
            },
          ],
          scripts: [
            {
              clientId: cloudScriptFull.id,
              version: 5,
              serverUpdatedAt: '2026-04-02T14:10:00.000Z',
              deletedAt: null,
              snapshotHash: 'hash-custom-1',
              script: {
                ...cloudScriptWithoutSnapshot,
                snapshotHash: 'hash-custom-1',
              },
            },
          ],
          preferences: null,
        });
      }

      if (url.includes('/api/sync/matches/') && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as { match: Match };
        pushedMatchIds.push(body.match.id);
        return jsonResponse({
          ok: true,
          clientId: body.match.id,
          version: 1,
          serverUpdatedAt: '2026-04-02T15:00:01.000Z',
          created: true,
          deduped: false,
          usage: EMPTY_USAGE,
        });
      }

      if (url.includes('/api/sync/scripts/') && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as {
          script: SavedCustomScript;
        };
        pushedScriptIds.push(body.script.id);
        return jsonResponse({
          ok: true,
          clientId: body.script.id,
          version: 1,
          serverUpdatedAt: '2026-04-02T15:00:02.000Z',
          created: true,
          deduped: false,
          usage: EMPTY_USAGE,
        });
      }

      return jsonResponse({ error: 'Unexpected request' }, 404);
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

    const summary = await store.syncNow(matchStore);
    expect(summary).toEqual({
      pulledMatches: 1,
      pushedMatches: 1,
      pulledScripts: 1,
      pushedScripts: 1,
      syncedAt: '2026-04-02T15:00:00.000Z',
    });

    // Hydrated cloud match & script persisted locally with full inline script/snapshot.
    const pulledMatch = await matchStore.getMatch('match-cloud-1');
    expect(pulledMatch?.title).toBe('云端去重剧本对局');
    expect(pulledMatch?.script.id).toBe('tb');
    expect(pulledMatch?.script.roles.length).toBeGreaterThan(0);

    const localScriptsAfter = await matchStore.listCustomScripts();
    const pulledScript = localScriptsAfter.find((s) => s.id === 'script-cloud-1');
    expect(pulledScript?.snapshot.roles.length).toBeGreaterThan(0);

    // Only non-sample match pushed; sample match skipped; cloud-trashed match kept locally.
    expect(pushedMatchIds).toEqual(['match-local-new']);
    expect(pushedScriptIds).toEqual(['script-local-1']);
    expect(await matchStore.getMatch('match-cloud-trashed')).not.toBeNull();
    expect(await matchStore.getMatch('match-sample-demo')).not.toBeNull();

    // Version map and lastSyncedAt persisted.
    const snap = store.getSnapshot();
    expect(snap.syncState).toBe('synced');
    expect(snap.versionMap.matches['match-cloud-1']).toBe(3);
    expect(snap.versionMap.matches['match-local-new']).toBe(1);
    expect(snap.versionMap.scripts['script-cloud-1']).toBe(5);
    expect(snap.versionMap.scripts['script-local-1']).toBe(1);
    expect(snap.lastSyncedAt).toBe('2026-04-02T15:00:00.000Z');
  });

  it('resolves 409 MobileSyncConflictError: pulls newer cloud copy and force-retries when local is newer', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_conflict_200');

    const matchStore = createMobileMatchStore({
      adapter: db,
      seedMatches: [],
    });
    await matchStore.ensureSeeded();

    const localWinsMatch = makeTestMatch({
      id: 'match-local-newer',
      title: '本地更新版本',
      updatedAt: '2026-04-03T16:00:00.000Z',
    });
    const cloudWinsLocalCopy = makeTestMatch({
      id: 'match-cloud-newer',
      title: '本地旧版本',
      updatedAt: '2026-04-03T10:00:00.000Z',
    });
    const cloudWinsServerCopy = makeTestMatch({
      id: 'match-cloud-newer',
      title: '云端并发更新版本',
      updatedAt: '2026-04-03T18:00:00.000Z',
    });
    const staleServerCopy = makeTestMatch({
      id: 'match-local-newer',
      title: '云端较旧并发版本',
      updatedAt: '2026-04-03T12:00:00.000Z',
    });

    await matchStore.saveMatch(localWinsMatch);
    await matchStore.saveMatch(cloudWinsLocalCopy);

    const forceRetryCalls: Array<{ id: string; baseVersion: number | null; force: boolean }> = [];

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse({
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
          authenticated: true,
          user: makeAuthUser(),
        });
      }
      if (url.includes('/api/sync/bootstrap')) {
        // Bootstrap shows neither match yet (or older) so both local matches attempt PUT,
        // simulating concurrent updates arriving on server right before PUT.
        return jsonResponse({
          incremental: false,
          hasCloudData: false,
          cursor: '2026-04-03T16:05:00.000Z',
          serverTime: '2026-04-03T16:05:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [],
          scripts: [],
          preferences: null,
        });
      }

      if (url.includes('/api/sync/matches/match-local-newer') && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as {
          baseVersion: number | null;
          force: boolean;
        };
        forceRetryCalls.push({
          id: 'match-local-newer',
          baseVersion: body.baseVersion,
          force: body.force,
        });
        if (!body.force) {
          return jsonResponse(
            {
              ok: false,
              status: 409,
              code: 'VERSION_CONFLICT',
              error: '云端版本已变更',
              serverVersion: 4,
              serverUpdatedAt: staleServerCopy.updatedAt,
              deletedAt: null,
              serverMatch: staleServerCopy,
            },
            409,
          );
        }
        return jsonResponse({
          ok: true,
          clientId: 'match-local-newer',
          version: 5,
          serverUpdatedAt: '2026-04-03T16:05:01.000Z',
          created: false,
          deduped: false,
          usage: EMPTY_USAGE,
        });
      }

      if (url.includes('/api/sync/matches/match-cloud-newer') && init?.method === 'PUT') {
        return jsonResponse(
          {
            ok: false,
            status: 409,
            code: 'VERSION_CONFLICT',
            error: '云端版本更新',
            serverVersion: 7,
            serverUpdatedAt: cloudWinsServerCopy.updatedAt,
            deletedAt: null,
            serverMatch: cloudWinsServerCopy,
          },
          409,
        );
      }

      return jsonResponse({ error: 'Not found' }, 404);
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

    const summary = await store.syncNow(matchStore);
    expect(summary).toEqual({
      pulledMatches: 1,
      pushedMatches: 1,
      pulledScripts: 0,
      pushedScripts: 0,
      syncedAt: '2026-04-03T16:05:00.000Z',
    });

    // Local-newer conflict retried once with force=true & serverVersion=4.
    expect(forceRetryCalls).toEqual([
      { id: 'match-local-newer', baseVersion: null, force: false },
      { id: 'match-local-newer', baseVersion: 4, force: true },
    ]);
    expect(store.getSnapshot().versionMap.matches['match-local-newer']).toBe(5);

    // Cloud-newer conflict overwrote local copy with cloud copy & recorded version=7.
    const resolvedCloudMatch = await matchStore.getMatch('match-cloud-newer');
    expect(resolvedCloudMatch?.title).toBe('云端并发更新版本');
    expect(store.getSnapshot().versionMap.matches['match-cloud-newer']).toBe(7);
  });

  it('degrades gracefully to offline syncState on network failure without throwing', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_offline_300');

    const matchStore = createMobileMatchStore({
      adapter: db,
      seedMatches: [],
    });
    await matchStore.ensureSeeded();

    const offlineFetch: typeof fetch = vi.fn(async () => {
      throw new TypeError('Network request failed');
    });

    const store = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: offlineFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });

    await store.initialize();
    expect(store.getSnapshot().syncState).toBe('offline');
    // Offline probe must preserve stored token for later reconnection.
    expect(await secureStore.getSecret(SESSION_TOKEN_SECRET_KEY)).toBe(
      'tok_offline_300',
    );

    const summary = await store.syncNow(matchStore);
    expect(summary).toBeNull();
    expect(store.getSnapshot().syncState).toBe('offline');
    expect(store.getSnapshot().error).toContain('Network request failed');
    expect(store.getSnapshot().lastError).toContain('Network request failed');
  });

  it('sets calm lastError when initialize() detects an expired 401 or invalidated token', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_expired_401');

    // Case 1: /api/capabilities returns HTTP 401
    const fetch401: typeof fetch = vi.fn(async () =>
      jsonResponse({ error: 'Unauthorized' }, 401),
    );
    const store1 = createAuthSyncStore({
      database: db,
      secureStore,
      fetchImpl: fetch401,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });

    await store1.initialize();
    expect(store1.getSnapshot().authenticated).toBe(false);
    expect(store1.getSnapshot().sessionToken).toBeNull();
    expect(store1.getSnapshot().lastError).toBe('登录状态已失效，请重新登录');
    expect(store1.getSnapshot().error).toBe('登录状态已失效，请重新登录');
    expect(await secureStore.getSecret(SESSION_TOKEN_SECRET_KEY)).toBeNull();
    store1.dispose();

    // Case 2: /api/capabilities returns authenticated: false for a stored token
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_invalidated_200');
    const fetchUnauth: typeof fetch = vi.fn(async () =>
      jsonResponse({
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
        authenticated: false,
        user: null,
      }),
    );
    const store2 = createAuthSyncStore({
      database: db,
      secureStore,
      fetchImpl: fetchUnauth,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });

    await store2.initialize();
    expect(store2.getSnapshot().authenticated).toBe(false);
    expect(store2.getSnapshot().lastError).toBe('登录状态已失效，请重新登录');
    expect(await secureStore.getSecret(SESSION_TOKEN_SECRET_KEY)).toBeNull();
    store2.dispose();
  });

  it('catches persistPendingQueue storage failures cleanly and surfaces lastError', async () => {
    const baseDb = createWebMobileDatabase(createMemoryStorage());
    let failPendingWrite = false;
    const flakyDb: typeof baseDb = {
      ...baseDb,
      setPreference: async (key, value) => {
        if (failPendingWrite && key === 'authSync.pendingQueue.v1') {
          throw new Error('SQLite disk full');
        }
        return baseDb.setPreference(key, value);
      },
    };
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_flaky_queue');
    const matchStore = createMobileMatchStore({
      adapter: baseDb,
      seedMatches: [],
    });
    await matchStore.ensureSeeded();

    const m = makeTestMatch({
      id: 'match-flaky-del',
      title: '待删测试',
      updatedAt: '2026-04-06T12:00:00.000Z',
    });
    await matchStore.saveMatch(m);

    const mockFetch: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse({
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
          authenticated: true,
          user: makeAuthUser(),
        });
      }
      if (url.includes('/api/sync/bootstrap')) {
        return jsonResponse({
          incremental: false,
          hasCloudData: false,
          cursor: '2026-04-06T12:00:00.000Z',
          serverTime: '2026-04-06T12:00:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [],
          scripts: [],
          preferences: null,
        });
      }
      return jsonResponse({ ok: true, version: 1, serverUpdatedAt: '2026-04-06T12:00:00.000Z', created: true, deduped: false, usage: EMPTY_USAGE });
    });

    const store = createAuthSyncStore({
      database: flakyDb,
      secureStore,
      matchStore,
      fetchImpl: mockFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: true,
      autoSyncDebounceMs: 5000,
    });
    await store.initialize();
    await vi.waitFor(() => expect(store.getSnapshot().authenticated).toBe(true));

    failPendingWrite = true;
    await matchStore.deleteMatch(m.id);

    await vi.waitFor(() => {
      expect(store.getSnapshot().lastError).toContain('SQLite disk full');
    });
    store.dispose();
  });

  it('checks latest native app release via checkAppUpdate and updates snapshot', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();

    const mockFetch: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      expect(url).toBe(
        'https://botc-replayer.top/api/app/latest?platform=android&channel=stable&currentVersionCode=1',
      );
      return jsonResponse({
        hasUpdate: true,
        forceUpdate: false,
        downloadUrl: '/api/app/download/rel-102',
        sha256: 'a'.repeat(64),
        fileSize: 28_456_000,
        releaseNotes: '新增云端同步与公开广场浏览。',
        latest: {
          id: 'rel-102',
          platform: 'android',
          channel: 'stable',
          versionName: '1.1.0',
          versionCode: 2,
          minSupportedCode: 1,
          forceUpdate: false,
          releaseNotes: '新增云端同步与公开广场浏览。',
          sha256: 'a'.repeat(64),
          fileSize: 28_456_000,
          downloadUrl: '/api/app/download/rel-102',
          publishedAt: '2026-04-04T08:00:00.000Z',
        },
      });
    });

    const store = createAuthSyncStore({
      database: db,
      secureStore,
      fetchImpl: mockFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      currentVersionCode: 1,
      autoSync: false,
    });

    const release = await store.checkAppUpdate();
    expect(release?.hasUpdate).toBe(true);
    expect(release?.latest?.versionName).toBe('1.1.0');
    expect(release?.downloadUrl).toBe('/api/app/download/rel-102');
    expect(store.getSnapshot().latestRelease?.latest?.versionCode).toBe(2);
  });

  it('auto-syncs on login, skips sample fixtures, removes untouched preview seeds when cloud has real matches, and preserves edited fixtures', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    const matchStore = createMobileMatchStore({
      adapter: db,
      seedMatches: [PREVIEW_ACTIVE_MATCH, ...PREVIEW_ARCHIVE_MATCHES.slice(0, 3)],
    });
    await matchStore.ensureSeeded();

    // Edit one seeded archive match locally so it should be preserved and pushed.
    const editedSeed: Match = {
      ...PREVIEW_ARCHIVE_MATCHES[0]!,
      title: '我改过的归档局',
      updatedAt: '2026-04-05T12:00:00.000Z',
    };
    await matchStore.saveMatch(editedSeed);

    const cloudMatch = makeTestMatch({
      id: 'match-web-real-1',
      title: '网页端真实对局',
      updatedAt: '2026-04-05T11:00:00.000Z',
    });

    const pushedIds: string[] = [];
    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.endsWith('/api/auth/login')) {
        return jsonResponse({
          user: makeAuthUser(),
          sessionToken: 'tok_auto_login',
        });
      }
      if (url.includes('/api/sync/bootstrap')) {
        return jsonResponse({
          incremental: false,
          hasCloudData: true,
          cursor: '2026-04-05T12:05:00.000Z',
          serverTime: '2026-04-05T12:05:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [
            {
              clientId: cloudMatch.id,
              version: 2,
              serverUpdatedAt: cloudMatch.updatedAt,
              deletedAt: null,
              match: cloudMatch,
            },
          ],
          scripts: [],
          preferences: null,
        });
      }
      if (url.includes('/api/sync/matches/') && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as { match: Match };
        pushedIds.push(body.match.id);
        return jsonResponse({
          ok: true,
          clientId: body.match.id,
          version: 1,
          serverUpdatedAt: '2026-04-05T12:05:01.000Z',
          created: true,
          deduped: false,
          usage: EMPTY_USAGE,
        });
      }
      return jsonResponse({ error: 'Not found' }, 404);
    });

    const store = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: mockFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: true,
      autoSyncDebounceMs: 30,
    });

    await store.login('storyteller_a', 'Password123');
    // Wait for background sync triggered by login() to settle.
    await vi.waitFor(() => {
      expect(store.getSnapshot().syncState).toBe('synced');
    });

    // Untouched preview seeds removed locally; cloud match pulled; edited seed kept.
    expect(isSampleMatch(PREVIEW_ACTIVE_MATCH)).toBe(true);
    expect(await matchStore.getMatch('match-web-real-1')).not.toBeNull();
    expect(await matchStore.getMatch(PREVIEW_ACTIVE_MATCH.id)).toBeNull();
    expect(await matchStore.getMatch(PREVIEW_ARCHIVE_MATCHES[1]!.id)).toBeNull();
    expect(await matchStore.getMatch(PREVIEW_ARCHIVE_MATCHES[2]!.id)).toBeNull();
    expect((await matchStore.getMatch(editedSeed.id))?.title).toBe(
      '我改过的归档局',
    );
    // Untouched sample fixtures must never be pushed; edited seed also carries isSampleMatch so skipped.
    expect(pushedIds).toEqual([]);
    store.dispose();
  });

  it('prunes untouched preview seeds even when cloud has 0 matches and batches large pulls into <=2 store notifications', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_batch_pull');
    const matchStore = createMobileMatchStore({
      adapter: db,
      seedMatches: [PREVIEW_ACTIVE_MATCH, ...PREVIEW_ARCHIVE_MATCHES.slice(0, 3)],
    });
    await matchStore.ensureSeeded();

    // Case A: Cloud has 0 matches -> untouched preview seeds must still be pruned.
    const emptyFetch: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.includes('/api/sync/bootstrap')) {
        return jsonResponse({
          incremental: false,
          hasCloudData: false,
          cursor: '2026-04-08T00:00:00.000Z',
          serverTime: '2026-04-08T00:00:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [],
          scripts: [],
          preferences: null,
        });
      }
      return jsonResponse({ error: 'Not found' }, 404);
    });

    const storeA = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: emptyFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });
    await storeA.initialize();
    // Force token back for manual syncNow call (initialize mock returned 404 on capabilities)
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_batch_pull');
    const storeA2 = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: vi.fn(async (input) => {
        const url = String(input);
        if (url.includes('/api/capabilities')) {
          return jsonResponse({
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
            authenticated: true,
            user: makeAuthUser(),
          });
        }
        return emptyFetch(input);
      }) as typeof fetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });
    await storeA2.initialize();
    await storeA2.syncNow(matchStore);
    expect(matchStore.getSnapshot().summaries).toHaveLength(0);
    expect(await matchStore.getMatch(PREVIEW_ACTIVE_MATCH.id)).toBeNull();
    storeA.dispose();
    storeA2.dispose();

    // Case B: Pulling 25 cloud matches emits <= 2 notifications on matchStore.
    const cloudMatches = Array.from({ length: 25 }, (_, idx) =>
      makeTestMatch({
        id: `cloud-batch-${idx + 1}`,
        title: `云端批量对局 ${idx + 1}`,
        updatedAt: `2026-04-08T12:${String(idx).padStart(2, '0')}:00.000Z`,
      }),
    );
    const batchFetch: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse({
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
          authenticated: true,
          user: makeAuthUser(),
        });
      }
      if (url.includes('/api/sync/bootstrap')) {
        return jsonResponse({
          incremental: false,
          hasCloudData: true,
          cursor: '2026-04-08T13:00:00.000Z',
          serverTime: '2026-04-08T13:00:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: cloudMatches.map((match) => ({
            clientId: match.id,
            version: 1,
            serverUpdatedAt: match.updatedAt,
            deletedAt: null,
            match,
          })),
          scripts: [],
          preferences: null,
        });
      }
      return jsonResponse({ error: 'Not found' }, 404);
    });

    const listener = vi.fn();
    const unsubscribe = matchStore.subscribe(listener);
    const storeB = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: batchFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });
    await storeB.initialize();
    await storeB.syncNow(matchStore);

    expect(matchStore.getSnapshot().summaries).toHaveLength(25);
    expect(listener.mock.calls.length).toBeLessThanOrEqual(2);
    unsubscribe();
    storeB.dispose();
  });

  it('auto-syncs on cold-start initialize() when Bearer token is stored', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_cold_start');
    const matchStore = createMobileMatchStore({
      adapter: db,
      seedMatches: [],
    });
    await matchStore.ensureSeeded();

    let bootstrapCalls = 0;
    const mockFetch: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse({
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
          authenticated: true,
          user: makeAuthUser(),
        });
      }
      if (url.includes('/api/sync/bootstrap')) {
        bootstrapCalls += 1;
        return jsonResponse({
          incremental: false,
          hasCloudData: false,
          cursor: '2026-04-06T09:00:00.000Z',
          serverTime: '2026-04-06T09:00:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [],
          scripts: [],
          preferences: null,
        });
      }
      return jsonResponse({ error: 'Not found' }, 404);
    });

    const store = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: mockFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: true,
      autoSyncDebounceMs: 30,
    });

    await store.initialize();
    await vi.waitFor(() => {
      expect(bootstrapCalls).toBe(1);
      expect(store.getSnapshot().syncState).toBe('synced');
    });
    store.dispose();
  });

  it('debounces local saveMatch/saveCustomScript auto-push without looping on remote-origin writes', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_debounce');
    const matchStore = createMobileMatchStore({
      adapter: db,
      seedMatches: [],
    });
    await matchStore.ensureSeeded();

    let bootstrapCalls = 0;
    const putUrls: string[] = [];
    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse({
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
          authenticated: true,
          user: makeAuthUser(),
        });
      }
      if (url.includes('/api/sync/bootstrap')) {
        bootstrapCalls += 1;
        return jsonResponse({
          incremental: false,
          hasCloudData: true,
          cursor: '2026-04-06T10:00:00.000Z',
          serverTime: '2026-04-06T10:00:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [
            {
              clientId: 'match-remote-pull',
              version: 1,
              serverUpdatedAt: '2026-04-06T09:50:00.000Z',
              deletedAt: null,
              match: makeTestMatch({
                id: 'match-remote-pull',
                title: '远端拉取对局',
                updatedAt: '2026-04-06T09:50:00.000Z',
              }),
            },
          ],
          scripts: [],
          preferences: null,
        });
      }
      if (init?.method === 'PUT') {
        putUrls.push(url);
        const body = JSON.parse(String(init.body)) as {
          match?: Match;
          script?: SavedCustomScript;
        };
        const clientId = body.match?.id ?? body.script?.id ?? 'unknown';
        return jsonResponse({
          ok: true,
          clientId,
          version: 2,
          serverUpdatedAt: '2026-04-06T10:05:00.000Z',
          created: true,
          deduped: false,
          usage: EMPTY_USAGE,
        });
      }
      return jsonResponse({ error: 'Not found' }, 404);
    });

    const store = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: mockFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: true,
      autoSyncDebounceMs: 30,
    });

    await store.initialize();
    await vi.waitFor(() => {
      expect(store.getSnapshot().syncState).toBe('synced');
    });

    // Wait past debounce window to ensure remote-origin pull caused zero loop.
    await new Promise((r) => setTimeout(r, 80));
    expect(bootstrapCalls).toBe(1);
    expect(putUrls).toEqual([]);

    // Now make local edits to a match and custom script.
    const localMatch = makeTestMatch({
      id: 'match-auto-push',
      title: '手机新建自动上传',
      updatedAt: '2026-04-06T10:01:00.000Z',
    });
    const localScript = makeTestScript({
      id: 'script-auto-push',
      name: '手机新建剧本',
      updatedAt: '2026-04-06T10:01:05.000Z',
    });
    await matchStore.saveMatch(localMatch);
    await matchStore.saveCustomScript(localScript);

    await vi.waitFor(() => {
      expect(bootstrapCalls).toBe(2);
      expect(putUrls.some((u) => u.endsWith('/api/sync/matches/match-auto-push'))).toBe(true);
      expect(putUrls.some((u) => u.endsWith('/api/sync/scripts/script-auto-push'))).toBe(true);
      expect(store.getSnapshot().pendingChangesCount).toBe(0);
    });

    store.dispose();
  });

  it('persists offline delete queue, tolerates 404 on DELETE, and flushes on syncOnReconnect()', async () => {
    const sharedStorage = createMemoryStorage();
    const db = createWebMobileDatabase(sharedStorage);
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_delete_queue');
    const matchStore = createMobileMatchStore({
      adapter: db,
      seedMatches: [],
    });
    await matchStore.ensureSeeded();

    const m = makeTestMatch({
      id: 'match-to-delete',
      title: '待删除对局',
      updatedAt: '2026-04-06T11:00:00.000Z',
    });
    const s = makeTestScript({
      id: 'script-to-delete',
      name: '待删除剧本',
      updatedAt: '2026-04-06T11:00:00.000Z',
    });
    await matchStore.saveMatch(m);
    await matchStore.saveCustomScript(s);

    let online = true;
    const deletedPaths: string[] = [];
    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      if (!online) {
        throw new TypeError('Offline');
      }
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse({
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
          authenticated: true,
          user: makeAuthUser(),
        });
      }
      if (init?.method === 'DELETE') {
        deletedPaths.push(new URL(url).pathname);
        if (url.includes('script-to-delete')) {
          return jsonResponse({ error: 'Not found' }, 404);
        }
        return jsonResponse({
          ok: true,
          version: 2,
          serverUpdatedAt: '2026-04-06T11:10:00.000Z',
          deleted: true,
          usage: EMPTY_USAGE,
        });
      }
      if (url.includes('/api/sync/bootstrap')) {
        return jsonResponse({
          incremental: false,
          hasCloudData: false,
          cursor: '2026-04-06T11:10:00.000Z',
          serverTime: '2026-04-06T11:10:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [],
          scripts: [],
          preferences: null,
        });
      }
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as {
          match?: Match;
          script?: SavedCustomScript;
        };
        return jsonResponse({
          ok: true,
          clientId: body.match?.id ?? body.script?.id ?? 'id',
          version: 1,
          serverUpdatedAt: '2026-04-06T11:01:00.000Z',
          created: true,
          deduped: false,
          usage: EMPTY_USAGE,
        });
      }
      return jsonResponse({ error: 'Not found' }, 404);
    });

    const store = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: mockFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: true,
      autoSyncDebounceMs: 30,
      foregroundPullThrottleMs: 60_000,
    });

    await store.initialize();
    await vi.waitFor(() => {
      expect(store.getSnapshot().syncState).toBe('synced');
    });

    // Go offline and delete both match and script.
    online = false;
    await matchStore.deleteMatch(m.id);
    await matchStore.deleteCustomScript(s.id);
    await vi.waitFor(() => {
      expect(store.getSnapshot().syncState).toBe('offline');
      expect(store.getSnapshot().pendingChangesCount).toBe(2);
    });

    // Reconnect and flush queued deletions immediately (bypassing 60s foreground throttle).
    online = true;
    await store.syncOnForeground();
    expect(deletedPaths).toEqual([]); // Throttled on foreground within 60s.

    await store.syncOnReconnect();
    await vi.waitFor(() => {
      expect(store.getSnapshot().syncState).toBe('synced');
      expect(store.getSnapshot().pendingChangesCount).toBe(0);
    });
    expect(deletedPaths).toContain('/api/sync/matches/match-to-delete');
    expect(deletedPaths).toContain('/api/sync/scripts/script-to-delete');
    store.dispose();
  });

  it('respects foregroundPullThrottleMs in syncOnForeground()', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_throttle');
    const matchStore = createMobileMatchStore({
      adapter: db,
      seedMatches: [],
    });
    await matchStore.ensureSeeded();

    let bootstrapCalls = 0;
    const mockFetch: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse({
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
          authenticated: true,
          user: makeAuthUser(),
        });
      }
      if (url.includes('/api/sync/bootstrap')) {
        bootstrapCalls += 1;
        return jsonResponse({
          incremental: false,
          hasCloudData: false,
          cursor: '2026-04-06T12:00:00.000Z',
          serverTime: '2026-04-06T12:00:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [],
          scripts: [],
          preferences: null,
        });
      }
      return jsonResponse({ error: 'Not found' }, 404);
    });

    const store = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: mockFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: true,
      foregroundPullThrottleMs: 120,
    });

    await store.initialize();
    await vi.waitFor(() => expect(bootstrapCalls).toBe(1));

    await store.syncOnForeground();
    expect(bootstrapCalls).toBe(1);

    await new Promise((r) => setTimeout(r, 150));
    await store.syncOnForeground();
    expect(bootstrapCalls).toBe(2);
    store.dispose();
  });

  it('persists cached AuthUser and retains authenticated offline state across offline/500 cold-start with auto-sync active', async () => {
    const sharedStorage = createMemoryStorage();
    const db = createWebMobileDatabase(sharedStorage);
    const secureStore = createMemorySecureStore();
    const user = makeAuthUser({ id: 'u-cached', handle: 'offline_st', displayName: '离线说书人' });

    // Step 1: Online login persists cached user.
    const onlineFetch: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.endsWith('/api/auth/login')) {
        return jsonResponse({ user, sessionToken: 'tok_cached_1' });
      }
      return jsonResponse({ error: 'Not found' }, 404);
    });
    const store1 = createAuthSyncStore({
      database: db,
      secureStore,
      fetchImpl: onlineFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });
    await store1.login('offline_st', 'Password123');
    expect(await db.getPreference<AuthUser>(CACHED_USER_PREF_KEY)).toMatchObject({
      id: 'u-cached',
      handle: 'offline_st',
    });
    store1.dispose();

    // Step 2: Cold-start under HTTP 500 retains authenticated=true, user=cachedUser, syncState='offline'.
    const matchStore = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await matchStore.ensureSeeded();
    let serverMode: '500' | 'network' | 'online' = '500';
    let bootstrapCalls = 0;

    const flakyFetch: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      if (serverMode === 'network') {
        throw new TypeError('Offline');
      }
      if (serverMode === '500') {
        return jsonResponse({ error: 'Internal Server Error' }, 500);
      }
      if (url.includes('/api/sync/bootstrap')) {
        bootstrapCalls += 1;
        return jsonResponse({
          incremental: false,
          hasCloudData: false,
          cursor: '2026-04-10T00:00:00.000Z',
          serverTime: '2026-04-10T00:00:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [],
          scripts: [],
          preferences: null,
        });
      }
      return jsonResponse({ error: 'Not found' }, 404);
    });

    const store500 = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: flakyFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: true,
      autoSyncDebounceMs: 5000,
    });
    await store500.initialize();
    expect(store500.getSnapshot().authenticated).toBe(true);
    expect(store500.getSnapshot().user?.handle).toBe('offline_st');
    expect(store500.getSnapshot().syncState).toBe('offline');

    // Reconnect recovers and syncs immediately because authenticated remained true.
    serverMode = 'online';
    await store500.syncOnReconnect();
    expect(bootstrapCalls).toBe(1);
    expect(store500.getSnapshot().syncState).toBe('synced');
    store500.dispose();

    // Step 3: Cold-start under network failure also retains cached user & offline state.
    serverMode = 'network';
    const storeOffline = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: flakyFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });
    await storeOffline.initialize();
    expect(storeOffline.getSnapshot().authenticated).toBe(true);
    expect(storeOffline.getSnapshot().user?.id).toBe('u-cached');
    expect(storeOffline.getSnapshot().syncState).toBe('offline');

    // Logout clears cached user.
    await storeOffline.logout();
    expect(await db.getPreference(CACHED_USER_PREF_KEY)).toBeNull();
    storeOffline.dispose();
  });

  it('classifies 408 request timeout as offline without throwing fatal sync error', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_timeout_408');
    await db.setPreference(CACHED_USER_PREF_KEY, makeAuthUser());
    const matchStore = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await matchStore.ensureSeeded();

    const timeoutFetch: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse({ error: 'Request Timeout', code: 'REQUEST_TIMEOUT' }, 408);
      }
      if (url.includes('/api/sync/bootstrap')) {
        return jsonResponse({ error: 'Request Timeout', code: 'REQUEST_TIMEOUT' }, 408);
      }
      return jsonResponse({ error: 'Not found' }, 404);
    });

    const store = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: timeoutFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });

    await store.initialize();
    expect(store.getSnapshot().authenticated).toBe(true);
    expect(store.getSnapshot().syncState).toBe('offline');

    const result = await store.syncNow(matchStore);
    expect(result).toBeNull();
    expect(store.getSnapshot().syncState).toBe('offline');
    store.dispose();
  });

  it('deletes local copy and clears dirty flag on 409 conflict with deletedAt when serverMs > localMs', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_409_del');
    const matchStore = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await matchStore.ensureSeeded();

    const staleLocal = makeTestMatch({
      id: 'match-server-deleted',
      title: '本地旧副本',
      updatedAt: '2026-04-03T10:00:00.000Z',
    });
    const staleScript = makeTestScript({
      id: 'script-server-deleted',
      name: '本地旧剧本',
      updatedAt: '2026-04-03T10:00:00.000Z',
    });
    await matchStore.saveMatch(staleLocal);
    await matchStore.saveCustomScript(staleScript);

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse({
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
          authenticated: true,
          user: makeAuthUser(),
        });
      }
      if (url.includes('/api/sync/bootstrap')) {
        return jsonResponse({
          incremental: false,
          hasCloudData: false,
          cursor: '2026-04-03T18:00:00.000Z',
          serverTime: '2026-04-03T18:00:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [],
          scripts: [],
          preferences: null,
        });
      }
      if (init?.method === 'PUT') {
        return jsonResponse(
          {
            ok: false,
            code: 'VERSION_CONFLICT',
            error: '云端已删除该条目',
            serverVersion: 6,
            serverUpdatedAt: '2026-04-03T18:00:00.000Z',
            deletedAt: '2026-04-03T18:00:00.000Z',
          },
          409,
        );
      }
      return jsonResponse({ error: 'Not found' }, 404);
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

    expect(await matchStore.getMatch('match-server-deleted')).toBeNull();
    expect(matchStore.getSnapshot().customScripts.find((s) => s.id === 'script-server-deleted')).toBeUndefined();
    expect(store.getSnapshot().pendingChangesCount).toBe(0);
    expect(store.getSnapshot().versionMap.matches['match-server-deleted']).toBeUndefined();
    expect(store.getSnapshot().versionMap.scripts['script-server-deleted']).toBeUndefined();
    store.dispose();
  });

  it('tracks mid-sync delete (no resurrection) and mid-sync edit (keeps dirty for follow-up push)', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_midsync');
    const matchStore = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await matchStore.ensureSeeded();

    const toDeleteMidBootstrap = makeTestMatch({
      id: 'match-del-inflight',
      title: '同步中将被删',
      updatedAt: '2026-04-07T08:00:00.000Z',
    });
    const toEditMidUpload = makeTestMatch({
      id: 'match-edit-inflight',
      title: '第一版',
      updatedAt: '2026-04-07T09:00:00.000Z',
    });
    await matchStore.saveMatch(toDeleteMidBootstrap);

    let resolveBootstrap!: (res: Response) => void;
    let resolveUpload!: (res: Response) => void;
    let bootstrapStarted!: () => void;
    let uploadStarted!: () => void;
    const bootstrapStartedPromise = new Promise<void>((r) => {
      bootstrapStarted = r;
    });
    const uploadStartedPromise = new Promise<void>((r) => {
      uploadStarted = r;
    });

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse({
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
          authenticated: true,
          user: makeAuthUser(),
        });
      }
      if (url.includes('/api/sync/bootstrap')) {
        bootstrapStarted();
        return new Promise<Response>((resolve) => {
          resolveBootstrap = resolve;
        });
      }
      if (url.includes('/api/sync/matches/match-edit-inflight') && init?.method === 'PUT') {
        uploadStarted();
        return new Promise<Response>((resolve) => {
          resolveUpload = resolve;
        });
      }
      return jsonResponse({ error: 'Not found' }, 404);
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

    // Mark match-edit-inflight dirty before sync starts.
    await matchStore.saveMatch(toEditMidUpload);
    expect(store.getSnapshot().pendingChangesCount).toBe(1);

    const syncPromise = store.syncNow(matchStore);
    await bootstrapStartedPromise;

    // Delete match-del-inflight while fetchSyncBootstrap is in-flight!
    await matchStore.deleteMatch(toDeleteMidBootstrap.id);

    // Bootstrap responds with a newer cloud copy of match-del-inflight — must NOT resurrect it!
    resolveBootstrap(
      jsonResponse({
        incremental: false,
        hasCloudData: true,
        cursor: '2026-04-07T10:00:00.000Z',
        serverTime: '2026-04-07T10:00:00.000Z',
        trashCount: 0,
        usage: EMPTY_USAGE,
        matches: [
          {
            clientId: toDeleteMidBootstrap.id,
            version: 2,
            serverUpdatedAt: '2026-04-07T09:30:00.000Z',
            deletedAt: null,
            match: {
              ...toDeleteMidBootstrap,
              title: '云端较新版-不应复活',
              updatedAt: '2026-04-07T09:30:00.000Z',
            },
          },
        ],
        scripts: [],
        preferences: null,
      }),
    );

    await uploadStartedPromise;

    // Edit pre-dirty match-edit-inflight while its PUT is in-flight!
    await matchStore.saveMatch({
      ...toEditMidUpload,
      title: '第二版-上传途中修改',
      updatedAt: '2026-04-07T09:05:00.000Z',
    });

    resolveUpload(
      jsonResponse({
        ok: true,
        clientId: toEditMidUpload.id,
        version: 1,
        serverUpdatedAt: '2026-04-07T10:00:01.000Z',
        created: true,
        deduped: false,
        usage: EMPTY_USAGE,
      }),
    );

    await syncPromise;

    // Deleted match was NEVER resurrected, and pending delete + edited dirty key remain tracked!
    expect(await matchStore.getMatch(toDeleteMidBootstrap.id)).toBeNull();
    expect((await matchStore.getMatch(toEditMidUpload.id))?.title).toBe('第二版-上传途中修改');
    expect(store.getSnapshot().pendingChangesCount).toBe(2);
    store.dispose();
  });

  it('aborts in-flight sync on logout() via epoch guard and wipes full state on 401 expiry', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_epoch_1');
    await db.setPreference(CACHED_USER_PREF_KEY, makeAuthUser());
    const matchStore = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await matchStore.ensureSeeded();

    let resolveBootstrap!: (res: Response) => void;
    let bootstrapStarted!: () => void;
    const bootstrapStartedPromise = new Promise<void>((r) => {
      bootstrapStarted = r;
    });
    let observedAbort = false;

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse({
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
          authenticated: true,
          user: makeAuthUser(),
        });
      }
      if (url.includes('/api/sync/bootstrap')) {
        init?.signal?.addEventListener('abort', () => {
          observedAbort = true;
        });
        bootstrapStarted();
        // Deliberately resolve even after abort to verify epoch guard ignores stale payload.
        return new Promise<Response>((resolve) => {
          resolveBootstrap = resolve;
        });
      }
      if (url.endsWith('/api/auth/logout')) {
        return jsonResponse({ authenticated: false });
      }
      return jsonResponse({ error: 'Not found' }, 404);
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

    const inflight = store.syncNow(matchStore);
    await bootstrapStartedPromise;

    await store.logout();
    expect(observedAbort).toBe(true);

    const postLogoutEmissions = vi.fn();
    const unsub = store.subscribe(postLogoutEmissions);

    resolveBootstrap(
      jsonResponse({
        incremental: false,
        hasCloudData: true,
        cursor: '2026-04-08T00:00:00.000Z',
        serverTime: '2026-04-08T00:00:00.000Z',
        trashCount: 0,
        usage: EMPTY_USAGE,
        matches: [
          {
            clientId: 'stale-cloud-match',
            version: 9,
            serverUpdatedAt: '2026-04-08T00:00:00.000Z',
            deletedAt: null,
            match: makeTestMatch({
              id: 'stale-cloud-match',
              title: '登出后滞后响应',
              updatedAt: '2026-04-08T00:00:00.000Z',
            }),
          },
        ],
        scripts: [],
        preferences: null,
      }),
    );

    expect(await inflight).toBeNull();
    expect(postLogoutEmissions).not.toHaveBeenCalled();
    expect(await matchStore.getMatch('stale-cloud-match')).toBeNull();
    expect(store.getSnapshot().versionMap.matches).toEqual({});
    expect(await db.getPreference(CACHED_USER_PREF_KEY)).toBeNull();
    unsub();
    store.dispose();

    // Verify 401 expiry during syncNow wipes versionMap, pendingQueue, dirtyLocalKeys, and cachedUser.
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_expire_sync');
    await db.setPreference(CACHED_USER_PREF_KEY, makeAuthUser({ id: 'u-old' }));
    await db.setPreference('authSync.versionMap.v1', {
      matches: { 'old-m': 3 },
      scripts: { 'old-s': 2 },
    });
    await db.setPreference('authSync.pendingQueue.v1', {
      deletedMatchIds: ['old-del'],
      deletedScriptIds: [],
    });

    const fetch401: typeof fetch = vi.fn(async (input) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse({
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
          authenticated: true,
          user: makeAuthUser({ id: 'u-old' }),
        });
      }
      return jsonResponse({ error: 'Token expired' }, 401);
    });

    const store401 = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: fetch401,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });
    await store401.initialize();
    await matchStore.saveMatch(
      makeTestMatch({
        id: 'dirty-before-401',
        title: '401前脏数据',
        updatedAt: '2026-04-08T01:00:00.000Z',
      }),
    );
    expect(store401.getSnapshot().pendingChangesCount).toBeGreaterThan(0);

    await expect(store401.syncNow(matchStore)).rejects.toMatchObject({ status: 401 });
    expect(store401.getSnapshot().authenticated).toBe(false);
    expect(store401.getSnapshot().user).toBeNull();
    expect(store401.getSnapshot().versionMap).toEqual({ matches: {}, scripts: {} });
    expect(store401.getSnapshot().pendingChangesCount).toBe(0);
    expect(await db.getPreference(CACHED_USER_PREF_KEY)).toBeNull();
    expect(await db.getPreference('authSync.versionMap.v1')).toEqual({
      matches: {},
      scripts: {},
    });
    expect(await db.getPreference('authSync.pendingQueue.v1')).toEqual({
      deletedMatchIds: [],
      deletedScriptIds: [],
    });
    store401.dispose();
  });

  it('uses readMatchTransient instead of getMatch during syncNow so matchCache is not thrashed', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_transient');
    const matchStore = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await matchStore.ensureSeeded();

    for (let i = 0; i < 6; i += 1) {
      await matchStore.saveMatch(
        makeTestMatch({
          id: `transient-m-${i}`,
          title: `局 ${i}`,
          updatedAt: `2026-04-09T0${i}:00:00.000Z`,
        }),
      );
    }

    const getMatchSpy = vi.spyOn(matchStore, 'getMatch');
    const transientSpy = vi.spyOn(matchStore, 'readMatchTransient');

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse({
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
          authenticated: true,
          user: makeAuthUser(),
        });
      }
      if (url.includes('/api/sync/bootstrap')) {
        return jsonResponse({
          incremental: false,
          hasCloudData: false,
          cursor: '2026-04-09T12:00:00.000Z',
          serverTime: '2026-04-09T12:00:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [],
          scripts: [],
          preferences: null,
        });
      }
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as { match: Match };
        return jsonResponse({
          ok: true,
          clientId: body.match.id,
          version: 1,
          serverUpdatedAt: '2026-04-09T12:00:01.000Z',
          created: true,
          deduped: false,
          usage: EMPTY_USAGE,
        });
      }
      return jsonResponse({ error: 'Not found' }, 404);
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

    expect(getMatchSpy).not.toHaveBeenCalled();
    expect(transientSpy).toHaveBeenCalledTimes(6);
    store.dispose();
  });

  it('persists incremental ?since= cursor and skips readMatchTransient for untouched matches on subsequent syncs', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_inc_152');
    const matchStore = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await matchStore.ensureSeeded();

    // Seed 24 synced cloud matches on first full bootstrap.
    const initialCloudMatches = Array.from({ length: 24 }, (_, idx) =>
      makeTestMatch({
        id: `inc-m-${idx + 1}`,
        title: `增量测试局 ${idx + 1}`,
        updatedAt: `2026-04-10T00:${String(idx).padStart(2, '0')}:00.000Z`,
      }),
    );

    const seenBootstrapUrls: string[] = [];
    const pushedIds: string[] = [];
    let syncPhase: 'initial' | 'noop' | 'dirty-one' = 'initial';

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse({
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
          authenticated: true,
          user: makeAuthUser(),
        });
      }
      if (url.includes('/api/sync/bootstrap')) {
        seenBootstrapUrls.push(url);
        if (syncPhase === 'initial') {
          return jsonResponse({
            incremental: false,
            hasCloudData: true,
            cursor: '2026-04-10T10:00:00.000Z',
            serverTime: '2026-04-10T10:00:00.000Z',
            trashCount: 0,
            usage: EMPTY_USAGE,
            matches: initialCloudMatches.map((m) => ({
              clientId: m.id,
              version: 1,
              serverUpdatedAt: m.updatedAt,
              deletedAt: null,
              match: m,
            })),
            scripts: [],
            preferences: null,
          });
        }
        return jsonResponse({
          incremental: true,
          hasCloudData: true,
          cursor:
            syncPhase === 'noop'
              ? '2026-04-10T10:05:00.000Z'
              : '2026-04-10T10:10:00.000Z',
          serverTime:
            syncPhase === 'noop'
              ? '2026-04-10T10:05:00.000Z'
              : '2026-04-10T10:10:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [],
          scripts: [],
          preferences: null,
        });
      }
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as { match: Match };
        pushedIds.push(body.match.id);
        return jsonResponse({
          ok: true,
          clientId: body.match.id,
          version: 2,
          serverUpdatedAt: '2026-04-10T10:10:05.000Z',
          created: false,
          deduped: false,
          usage: EMPTY_USAGE,
        });
      }
      if (url.endsWith('/api/auth/logout')) {
        return jsonResponse({ authenticated: false });
      }
      return jsonResponse({ error: 'Not found' }, 404);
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

    // 1. Initial full bootstrap (no since).
    await store.syncNow(matchStore);
    expect(seenBootstrapUrls[0]).not.toContain('since=');
    expect(await db.getPreference(SYNC_CURSOR_PREF_KEY)).toBe(
      '2026-04-10T10:00:00.000Z',
    );

    // 2. Incremental no-op sync: sends ?since= and reads ZERO local matches from SQLite!
    const transientSpy = vi.spyOn(matchStore, 'readMatchTransient');
    syncPhase = 'noop';
    await store.syncNow(matchStore);
    expect(seenBootstrapUrls[1]).toContain(
      'since=2026-04-10T10%3A00%3A00.000Z',
    );
    expect(transientSpy).not.toHaveBeenCalled();
    expect(pushedIds).toEqual([]);
    expect(await db.getPreference(SYNC_CURSOR_PREF_KEY)).toBe(
      '2026-04-10T10:05:00.000Z',
    );

    // 3. Edit just 1 match -> incremental sync reads ONLY that 1 match and pushes ONLY it.
    syncPhase = 'dirty-one';
    const edited = {
      ...initialCloudMatches[7]!,
      title: '单局增量修改',
      updatedAt: '2026-04-10T10:08:00.000Z',
    };
    await matchStore.saveMatch(edited);
    transientSpy.mockClear();
    await store.syncNow(matchStore);
    expect(seenBootstrapUrls[2]).toContain(
      'since=2026-04-10T10%3A05%3A00.000Z',
    );
    expect(transientSpy).toHaveBeenCalledTimes(1);
    expect(transientSpy).toHaveBeenCalledWith('inc-m-8');
    expect(pushedIds).toEqual(['inc-m-8']);

    // 4. forceFull: true omits ?since= and scans all local matches.
    transientSpy.mockClear();
    await store.syncNow(matchStore, { forceFull: true });
    expect(seenBootstrapUrls[3]).not.toContain('since=');
    expect(transientSpy).toHaveBeenCalledTimes(24);

    // 5. Logout clears persisted cursor.
    await store.logout();
    expect(await db.getPreference(SYNC_CURSOR_PREF_KEY)).toBeNull();
    store.dispose();
  });

  it('uploads dirty matches with bounded concurrency (pool size 4) and reports syncProgressText', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_pool_4');
    const matchStore = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await matchStore.ensureSeeded();

    for (let i = 0; i < 10; i += 1) {
      await matchStore.saveMatch(
        makeTestMatch({
          id: `pool-m-${i + 1}`,
          title: `并发上传局 ${i + 1}`,
          updatedAt: `2026-04-11T00:${String(i).padStart(2, '0')}:00.000Z`,
        }),
      );
    }

    let inFlight = 0;
    let maxInFlight = 0;
    const observedProgress: string[] = [];

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse({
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
          authenticated: true,
          user: makeAuthUser(),
        });
      }
      if (url.includes('/api/sync/bootstrap')) {
        return jsonResponse({
          incremental: false,
          hasCloudData: false,
          cursor: '2026-04-11T01:00:00.000Z',
          serverTime: '2026-04-11T01:00:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [],
          scripts: [],
          preferences: null,
        });
      }
      if (init?.method === 'PUT') {
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        const body = JSON.parse(String(init.body)) as { match: Match };
        await new Promise((r) => setTimeout(r, 20));
        inFlight -= 1;
        return jsonResponse({
          ok: true,
          clientId: body.match.id,
          version: 1,
          serverUpdatedAt: '2026-04-11T01:00:01.000Z',
          created: true,
          deduped: false,
          usage: EMPTY_USAGE,
        });
      }
      return jsonResponse({ error: 'Not found' }, 404);
    });

    const store = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: mockFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });
    const unsub = store.subscribe(() => {
      const text = store.getSnapshot().syncProgressText;
      if (text) observedProgress.push(text);
    });

    await store.initialize();
    const summary = await store.syncNow(matchStore);

    expect(summary?.pushedMatches).toBe(10);
    expect(maxInFlight).toBeLessThanOrEqual(SYNC_UPLOAD_CONCURRENCY);
    expect(maxInFlight).toBeGreaterThan(1);
    expect(observedProgress.some((t) => t.includes('上传变动'))).toBe(true);
    expect(store.getSnapshot().syncProgressText).toBeNull();
    unsub();
    store.dispose();
  });

  it('recovers from a hung sync via forceRestart: true, cancelSync(), and stall watchdog', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_recover');
    const matchStore = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await matchStore.ensureSeeded();

    let bootstrapAttempt = 0;
    let firstAborted = false;
    let secondAborted = false;
    let firstStarted!: () => void;
    let secondStarted!: () => void;
    const firstStartedPromise = new Promise<void>((r) => {
      firstStarted = r;
    });
    const secondStartedPromise = new Promise<void>((r) => {
      secondStarted = r;
    });

    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse({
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
          authenticated: true,
          user: makeAuthUser(),
        });
      }
      if (url.includes('/api/sync/bootstrap')) {
        bootstrapAttempt += 1;
        if (bootstrapAttempt === 1) {
          init?.signal?.addEventListener('abort', () => {
            firstAborted = true;
          });
          firstStarted();
          // Intentionally hang forever without rejecting even after abort!
          return new Promise<Response>(() => {});
        }
        if (bootstrapAttempt === 2) {
          init?.signal?.addEventListener('abort', () => {
            secondAborted = true;
          });
          secondStarted();
          return new Promise<Response>(() => {});
        }
        return jsonResponse({
          incremental: false,
          hasCloudData: false,
          cursor: '2026-04-12T00:00:00.000Z',
          serverTime: '2026-04-12T00:00:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [],
          scripts: [],
          preferences: null,
        });
      }
      return jsonResponse({ error: 'Not found' }, 404);
    });

    const store = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: mockFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
      stallWatchdogMs: 120,
    });
    await store.initialize();

    // Case A: cancelSync() interrupts hung sync #1 and returns to idle cleanly.
    const hung1 = store.syncNow(matchStore);
    await firstStartedPromise;
    expect(store.getSnapshot().syncState).toBe('syncing');
    store.cancelSync();
    expect(await hung1).toBeNull();
    expect(firstAborted).toBe(true);
    expect(store.getSnapshot().syncState).toBe('idle');
    expect(store.getSnapshot().syncProgressText).toBeNull();

    // Case B: forceRestart: true aborts hung sync #2 and completes sync #3 cleanly.
    const hung2 = store.syncNow(matchStore);
    await secondStartedPromise;
    expect(store.getSnapshot().syncState).toBe('syncing');

    const recoveredSummary = await store.syncNow(matchStore, {
      forceRestart: true,
    });
    expect(await hung2).toBeNull();
    expect(secondAborted).toBe(true);
    expect(recoveredSummary).not.toBeNull();
    expect(store.getSnapshot().syncState).toBe('synced');
    expect(store.getSnapshot().syncProgressText).toBeNull();
    store.dispose();

    // Case C: Stall watchdog automatically aborts a hung sync after stallWatchdogMs.
    let thirdAborted = false;
    const stallFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse({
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
          authenticated: true,
          user: makeAuthUser(),
        });
      }
      init?.signal?.addEventListener('abort', () => {
        thirdAborted = true;
      });
      return new Promise<Response>(() => {});
    });

    const watchdogStore = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: stallFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
      stallWatchdogMs: 50,
    });
    await watchdogStore.initialize();

    const stalledResult = await watchdogStore.syncNow(matchStore);
    expect(stalledResult).toBeNull();
    expect(thirdAborted).toBe(true);
    expect(watchdogStore.getSnapshot().syncState).toBe('offline');
    expect(watchdogStore.getSnapshot().syncProgressText).toBeNull();
    watchdogStore.dispose();
  });

  it('respects setAutoSyncEnabled(false) and re-enables with setAutoSyncEnabled(true)', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_autosync_toggle');
    const matchStore = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await matchStore.ensureSeeded();

    let bootstrapCalls = 0;
    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input);
      if (url.includes('/api/capabilities')) {
        return jsonResponse({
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
          authenticated: true,
          user: makeAuthUser(),
        });
      }
      if (url.includes('/api/sync/bootstrap')) {
        bootstrapCalls += 1;
        return jsonResponse({
          incremental: false,
          hasCloudData: false,
          cursor: '2026-04-12T02:00:00.000Z',
          serverTime: '2026-04-12T02:00:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [],
          scripts: [],
          preferences: null,
        });
      }
      if (init?.method === 'PUT') {
        const body = JSON.parse(String(init.body)) as { match: Match };
        return jsonResponse({
          ok: true,
          clientId: body.match.id,
          version: 1,
          serverUpdatedAt: '2026-04-12T02:00:01.000Z',
          created: true,
          deduped: false,
          usage: EMPTY_USAGE,
        });
      }
      return jsonResponse({ error: 'Not found' }, 404);
    });

    const store = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      fetchImpl: mockFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: true,
      autoSyncDebounceMs: 25,
    });
    await store.initialize();
    await vi.waitFor(() => expect(bootstrapCalls).toBe(1));

    // Turn autoSync OFF -> saving a match must NOT trigger background sync.
    store.setAutoSyncEnabled(false);
    await matchStore.saveMatch(
      makeTestMatch({
        id: 'autosync-off-m1',
        title: '关闭自动同步后修改',
        updatedAt: '2026-04-12T02:01:00.000Z',
      }),
    );
    await new Promise((r) => setTimeout(r, 80));
    expect(bootstrapCalls).toBe(1);
    await store.syncOnReconnect();
    expect(bootstrapCalls).toBe(1);

    // Turn autoSync back ON -> reconnect triggers sync.
    store.setAutoSyncEnabled(true);
    await store.syncOnReconnect();
    expect(bootstrapCalls).toBe(2);
    store.dispose();
  });

  it('supports updateCachedUser, hydrates bootstrap preferences + trashCount, and safely pushes preferences', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_prefs_001');
    const matchStore = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await matchStore.ensureSeeded();
    const settingsStore = createMobileSettingsStore({
      database: db,
      syncGlobalHaptics: false,
    });
    await settingsStore.initialize();

    const pushedBodies: unknown[] = [];
    const mockFetch: typeof fetch = vi.fn(async (input, init) => {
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
          user: makeAuthUser({ displayName: '旧昵称' }),
        });
      }
      if (url.includes('/api/sync/bootstrap')) {
        return jsonResponse({
          incremental: false,
          hasCloudData: true,
          cursor: '2026-12-30T00:00:00.000Z',
          serverTime: '2026-12-30T00:00:00.000Z',
          trashCount: 3,
          usage: EMPTY_USAGE,
          matches: [],
          scripts: [],
          preferences: {
            version: 4,
            serverUpdatedAt: '2026-12-30T00:00:00.000Z',
            preferences: {
              appSettings: {
                defaultSeatCount: 15,
                logDensity: 'compact',
                storytellerName: '云端阿林',
                exportTheme: 'classic',
                unknownWebKey: 'keep-me',
              },
            },
          },
        });
      }
      if (url.endsWith('/api/sync/preferences') && init?.method === 'PUT') {
        pushedBodies.push(JSON.parse(String(init.body)));
        return jsonResponse({
          ok: true,
          version: 5,
          serverUpdatedAt: '2026-12-30T00:01:00.000Z',
          deduped: false,
        });
      }
      return jsonResponse({ error: 'Not found' }, 404);
    });

    const store = createAuthSyncStore({
      database: db,
      secureStore,
      matchStore,
      settingsStore,
      fetchImpl: mockFetch,
      defaultServerBaseUrl: 'https://botc-replayer.top',
      autoSync: false,
    });

    // Guest before init -> pushPreferences safely no-ops
    expect(await store.pushPreferences({ defaultSeatCount: 10 })).toBe(false);

    await store.initialize();
    await store.syncNow(matchStore);

    // Bootstrap hydrated safe settings & surfaced trashCount
    expect(store.getSnapshot().trashCount).toBe(3);
    expect(settingsStore.getSnapshot()).toMatchObject({
      defaultSeatCount: 15,
      logDensity: 'compact',
      storytellerName: '云端阿林',
      exportTheme: 'obsidian',
    });

    // updateCachedUser emits immediately and persists to DB
    const updatedUser = makeAuthUser({
      displayName: '新昵称',
      avatarUrl: 'https://cdn.example.com/avatar.jpg',
    });
    await store.updateCachedUser(updatedUser);
    expect(store.getSnapshot().user?.displayName).toBe('新昵称');
    expect(store.getSnapshot().user?.avatarUrl).toBe(
      'https://cdn.example.com/avatar.jpg',
    );
    const cached = await db.getPreference<AuthUser>(CACHED_USER_PREF_KEY);
    expect(cached?.displayName).toBe('新昵称');

    // pushPreferences sends PUT /api/sync/preferences preserving unknownWebKey
    const pushed = await store.pushPreferences({ defaultSeatCount: 10 });
    expect(pushed).toBe(true);
    expect(pushedBodies).toHaveLength(1);
    const sent = pushedBodies[0] as {
      baseVersion: number;
      force: boolean;
      preferences: { appSettings: Record<string, unknown> };
    };
    expect(sent.baseVersion).toBe(4);
    expect(sent.force).toBe(true);
    expect(sent.preferences.appSettings.defaultSeatCount).toBe(10);
    expect(sent.preferences.appSettings.unknownWebKey).toBe('keep-me');

    store.setTrashCount(1);
    expect(store.getSnapshot().trashCount).toBe(1);
    store.dispose();
  });

  it('syncs updated profile fields via bootstrap.user and /api/auth/me fallback, and handles refreshProfile 401 cleanly', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const secureStore = createMemorySecureStore();
    await secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, 'tok_profile_sync_1');
    const matchStore = createMobileMatchStore({ adapter: db, seedMatches: [] });
    await matchStore.ensureSeeded();

    let mode: 'bootstrap-user' | 'me-fallback' | 'me-fail' | 'me-401' = 'bootstrap-user';
    let meCalls = 0;

    const webEditedUser = makeAuthUser({
      displayName: '网页端改名',
      folioTitle: '网页端新卷宗',
      bio: '网页端简介更新',
      avatarUrl: 'https://cdn.example.com/avatar-v2.png',
      usedMediaBytes: 40960,
      updatedAt: '2026-12-30T10:00:00.000Z',
    });

    const fallbackUser = makeAuthUser({
      displayName: '兜底拉取昵称',
      folioTitle: '兜底卷宗',
      bio: '来自 /api/auth/me',
      avatarUrl: 'https://cdn.example.com/avatar-v3.png',
      usedMediaBytes: 81920,
      updatedAt: '2026-12-30T10:05:00.000Z',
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
          user: makeAuthUser({
            displayName: '本地旧昵称',
            folioTitle: '旧卷宗',
            bio: '旧简介',
            avatarUrl: null,
          }),
        });
      }
      if (url.includes('/api/sync/bootstrap')) {
        return jsonResponse({
          incremental: false,
          hasCloudData: false,
          cursor: '2026-12-30T10:00:00.000Z',
          serverTime: '2026-12-30T10:00:00.000Z',
          trashCount: 0,
          usage: EMPTY_USAGE,
          matches: [],
          scripts: [],
          preferences: null,
          ...(mode === 'bootstrap-user' ? { user: webEditedUser } : {}),
        });
      }
      if (url.includes('/api/auth/me')) {
        meCalls += 1;
        if (mode === 'me-fail') {
          throw new Error('network down');
        }
        if (mode === 'me-401') {
          return jsonResponse({ error: '登录已过期' }, 401);
        }
        return jsonResponse({
          authenticated: true,
          user: fallbackUser,
        });
      }
      return jsonResponse({ error: 'Not found' }, 404);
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
    expect(store.getSnapshot().user?.displayName).toBe('本地旧昵称');

    // 1. bootstrap.user updates snapshot & persists without extra /api/auth/me call
    await store.syncNow(matchStore);
    expect(meCalls).toBe(0);
    expect(store.getSnapshot().user?.displayName).toBe('网页端改名');
    expect(store.getSnapshot().user?.folioTitle).toBe('网页端新卷宗');
    expect(store.getSnapshot().user?.bio).toBe('网页端简介更新');
    expect(store.getSnapshot().user?.avatarUrl).toBe('https://cdn.example.com/avatar-v2.png');
    expect((await db.getPreference<AuthUser>(CACHED_USER_PREF_KEY))?.avatarUrl).toBe(
      'https://cdn.example.com/avatar-v2.png',
    );

    // 2. Missing bootstrap.user falls back to GET /api/auth/me
    mode = 'me-fallback';
    await store.syncNow(matchStore, { forceFull: true });
    expect(meCalls).toBe(1);
    expect(store.getSnapshot().user?.displayName).toBe('兜底拉取昵称');
    expect(store.getSnapshot().user?.folioTitle).toBe('兜底卷宗');
    expect(store.getSnapshot().user?.avatarUrl).toBe('https://cdn.example.com/avatar-v3.png');

    // 3. Fallback failure is non-fatal during syncNow
    mode = 'me-fail';
    const summary = await store.syncNow(matchStore, { forceFull: true });
    expect(summary).not.toBeNull();
    expect(store.getSnapshot().syncState).toBe('synced');
    expect(store.getSnapshot().user?.displayName).toBe('兜底拉取昵称');

    // 4. refreshProfile() handles 401 by clearing session and cached user
    mode = 'me-401';
    const refreshed = await store.refreshProfile();
    expect(refreshed).toBeNull();
    expect(store.getSnapshot().authenticated).toBe(false);
    expect(store.getSnapshot().user).toBeNull();
    expect(await secureStore.getSecret(SESSION_TOKEN_SECRET_KEY)).toBeNull();
    expect(await db.getPreference<AuthUser>(CACHED_USER_PREF_KEY)).toBeNull();
    store.dispose();
  });
});
