import { describe, expect, it, vi } from 'vitest';
import {
  MOBILE_CLIENT_HEADER_NAME,
  MOBILE_CLIENT_HEADER_VALUE,
  MobileSyncConflictError,
  SYNC_BOOTSTRAP_TIMEOUT_MS,
  SYNC_REQUEST_TIMEOUT_MS,
  addBookmark,
  changeAuthPassword,
  confirmMediaUpload,
  createShareLink,
  deleteShareLink,
  deleteUserAvatar,
  emptyCloudTrash,
  fetchCloudTrash,
  fetchGlobalStats,
  fetchLatestAppRelease,
  fetchMyMatchesVisibility,
  fetchPublicAnnouncements,
  fetchPublicMatches,
  fetchPublicStorytellers,
  fetchSyncBootstrap,
  hydrateDedupedBootstrap,
  listBookmarks,
  listShareLinks,
  presignMediaUpload,
  purgeCloudTrashItem,
  regenerateRecoveryCodes,
  removeBookmark,
  resolveDefaultServerBaseUrl,
  restoreCloudTrashItem,
  updateAuthProfile,
  updateGlobalStatsPreferences,
  updateItemVisibility,
  updateShareLink,
  uploadMediaViaPresign,
  upsertCloudMatch,
  upsertSyncPreferences,
} from './mobileApiClient';
import { createEmptyMatch, officialRoleLibrary } from '../core/sharedEngine';

function createJsonResponse(payload: unknown): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
}

describe('mobileApiClient Hermes query string safety', () => {
  it('builds encoded query strings without calling URLSearchParams.set', async () => {
    const seenUrls: string[] = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      seenUrls.push(String(input));
      if (String(input).includes('/api/sync/bootstrap')) {
        return createJsonResponse({
          incremental: false,
          hasCloudData: false,
          cursor: 'c1',
          serverTime: '2026-12-29T00:00:00.000Z',
          trashCount: 0,
          usage: {
            matchCount: 0,
            scriptCount: 0,
            storageBytes: 0,
            quotaBytes: 1024,
          },
          matches: [],
          scripts: [],
          preferences: {},
        });
      }
      return createJsonResponse({});
    }) as unknown as typeof fetch;

    const OriginalURLSearchParams = globalThis.URLSearchParams;
    class BrokenURLSearchParams {
      constructor(_init?: string) {
        throw new Error('URLSearchParams is not implemented');
      }
    }
    vi.stubGlobal('URLSearchParams', BrokenURLSearchParams);

    try {
      expect(
        resolveDefaultServerBaseUrl({
          hostname: 'localhost',
          search: '?apiBase=https%3A%2F%2Fexample.com%2F',
        }),
      ).toBe('https://example.com');

      await fetchSyncBootstrap('https://botc-replayer.top', 'tok', '2026-12-28T00:00:00Z', {
        fetchImpl: mockFetch,
      });
      await fetchPublicStorytellers(
        'https://botc-replayer.top',
        'tok',
        { q: '老林', scriptName: '暗流涌动', winner: 'good', bookmarkedOnly: true },
        { fetchImpl: mockFetch },
      );
      await fetchPublicMatches(
        'https://botc-replayer.top',
        'tok',
        { q: '酒鬼', handle: '@User_1', date: '2026-12-28', page: 2, pageSize: 20 },
        { fetchImpl: mockFetch },
      );
      await fetchGlobalStats(
        'https://botc-replayer.top',
        'tok',
        { timeRange: '30d', playerBucket: '10-12', scope: 'official', minMatches: 3 },
        { fetchImpl: mockFetch },
      );
      await fetchLatestAppRelease('https://botc-replayer.top', 'android', 'beta', 4, {
        fetchImpl: mockFetch,
      });

      expect(seenUrls).toEqual([
        'https://botc-replayer.top/api/sync/bootstrap?since=2026-12-28T00%3A00%3A00Z&dedupeScripts=1',
        'https://botc-replayer.top/api/social/public-storytellers?q=%E8%80%81%E6%9E%97&scriptName=%E6%9A%97%E6%B5%81%E6%B6%8C%E5%8A%A8&winner=good&bookmarkedOnly=1',
        'https://botc-replayer.top/api/social/public-matches?q=%E9%85%92%E9%AC%BC&handle=user_1&date=2026-12-28&page=2&pageSize=20',
        'https://botc-replayer.top/api/stats/global?timeRange=30d&playerBucket=10-12&scope=official&minMatches=3',
        'https://botc-replayer.top/api/app/latest?platform=android&channel=beta&currentVersionCode=4',
      ]);
    } finally {
      vi.stubGlobal('URLSearchParams', OriginalURLSearchParams);
    }
  });

  it('aborts hung requests after timeoutMs and throws MobileApiError 408 REQUEST_TIMEOUT', async () => {
    const mockFetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      return new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        signal?.addEventListener('abort', () => {
          const abortErr = new Error('Aborted');
          abortErr.name = 'AbortError';
          reject(abortErr);
        });
      });
    }) as unknown as typeof fetch;

    await expect(
      fetchGlobalStats(
        'https://botc-replayer.top',
        'tok',
        undefined,
        { fetchImpl: mockFetch, timeoutMs: 40 },
      ),
    ).rejects.toMatchObject({
      status: 408,
      code: 'REQUEST_TIMEOUT',
    });
  });

  it('fetches public announcements from /api/announcements and parses records', async () => {
    let seenUrl = '';
    let seenMethod = '';
    let seenClientHeader: string | null = null;
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      seenUrl = String(input);
      seenMethod = init?.method ?? 'GET';
      seenClientHeader = new Headers(init?.headers).get(MOBILE_CLIENT_HEADER_NAME);
      return createJsonResponse({
        available: true,
        announcements: [
          {
            id: 'ann-1',
            title: '移动端更新说明',
            body: {
              type: 'doc',
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: '优化广场与统计体验。' }],
                },
              ],
            },
            kind: 'changelog',
            version: 'v1.0.6',
            showBanner: true,
            pinned: true,
            status: 'published',
            startsAt: null,
            endsAt: null,
            createdAt: '2026-12-29T08:00:00.000Z',
            updatedAt: '2026-12-29T08:00:00.000Z',
          },
        ],
      });
    }) as unknown as typeof fetch;

    const res = await fetchPublicAnnouncements('https://botc-replayer.top/', {
      fetchImpl: mockFetch,
    });

    expect(seenUrl).toBe('https://botc-replayer.top/api/announcements');
    expect(seenMethod).toBe('GET');
    expect(seenClientHeader).toBe(MOBILE_CLIENT_HEADER_VALUE);
    expect(res.available).toBe(true);
    expect(res.announcements).toHaveLength(1);
    expect(res.announcements[0]?.id).toBe('ann-1');
    expect(res.announcements[0]?.title).toBe('移动端更新说明');
    expect(res.announcements[0]?.body?.content?.[0]?.content?.[0]?.text).toBe(
      '优化广场与统计体验。',
    );
  });

  it('uses deletedAt as serverUpdatedAt fallback on 409 MobileSyncConflictError', async () => {
    const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
    const match = createEmptyMatch({
      title: '冲突时间回退局',
      script: tb,
      initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
      initialPhaseMode: 'setup-only',
    });

    const mockFetch = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          error: '版本冲突',
          serverVersion: 3,
          deletedAt: '2026-04-01T12:00:00.000Z',
        }),
        {
          status: 409,
          headers: { 'content-type': 'application/json' },
        },
      );
    }) as unknown as typeof fetch;

    await expect(
      upsertCloudMatch('https://botc-replayer.top', 'tok', match, 1, false, {
        fetchImpl: mockFetch,
      }),
    ).rejects.toSatisfy((err: unknown) => {
      return (
        err instanceof MobileSyncConflictError &&
        err.deletedAt === '2026-04-01T12:00:00.000Z' &&
        err.serverUpdatedAt === '2026-04-01T12:00:00.000Z'
      );
    });
  });

  it('keeps AbortController timeout active through response JSON body read and throws 408 REQUEST_TIMEOUT', async () => {
    let observedAbort = false;
    const mockFetch = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      init?.signal?.addEventListener('abort', () => {
        observedAbort = true;
      });
      // Return HTTP 200 headers immediately, then stall forever while streaming JSON body.
      return {
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: () => new Promise<unknown>(() => {}),
      } as unknown as Response;
    }) as unknown as typeof fetch;

    await expect(
      fetchSyncBootstrap('https://botc-replayer.top', 'tok', undefined, {
        fetchImpl: mockFetch,
        timeoutMs: 40,
      }),
    ).rejects.toMatchObject({
      status: 408,
      code: 'REQUEST_TIMEOUT',
    });
    expect(observedAbort).toBe(true);
  });

  it('uses SYNC_BOOTSTRAP_TIMEOUT_MS (45s) for full bootstrap and SYNC_REQUEST_TIMEOUT_MS (25s) for incremental bootstrap', async () => {
    expect(SYNC_BOOTSTRAP_TIMEOUT_MS).toBe(45_000);
    expect(SYNC_REQUEST_TIMEOUT_MS).toBe(25_000);

    vi.useFakeTimers();
    try {
      const hungFetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('Aborted');
            err.name = 'AbortError';
            reject(err);
          });
        });
      }) as unknown as typeof fetch;

      // Incremental bootstrap aborts at 25_000ms.
      const incPromise = fetchSyncBootstrap(
        'https://botc-replayer.top',
        'tok',
        '2026-12-28T00:00:00.000Z',
        { fetchImpl: hungFetch },
      );
      const incCheck = expect(incPromise).rejects.toMatchObject({
        status: 408,
        code: 'REQUEST_TIMEOUT',
      });
      await vi.advanceTimersByTimeAsync(25_000);
      await incCheck;

      // Full bootstrap stays alive past 25_000ms and aborts at 45_000ms.
      let fullSettled = false;
      const fullPromise = fetchSyncBootstrap(
        'https://botc-replayer.top',
        'tok',
        undefined,
        { fetchImpl: hungFetch },
      );
      fullPromise.catch(() => {
        fullSettled = true;
      });
      await vi.advanceTimersByTimeAsync(30_000);
      expect(fullSettled).toBe(false);

      const fullCheck = expect(fullPromise).rejects.toMatchObject({
        status: 408,
        code: 'REQUEST_TIMEOUT',
      });
      await vi.advanceTimersByTimeAsync(15_000);
      await fullCheck;
    } finally {
      vi.useRealTimers();
    }
  });

  it('calls profile, security, stats preferences, media, trash, visibility, shares, and bookmarks endpoints with exact paths and methods', async () => {
    const calls: Array<{ method: string; url: string; body: unknown; auth: string | null }> = [];
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const headers = new Headers(init?.headers);
      let parsedBody: unknown = undefined;
      if (typeof init?.body === 'string') {
        parsedBody = JSON.parse(init.body);
      }
      calls.push({ method, url, body: parsedBody, auth: headers.get('Authorization') });

      if (url.endsWith('/api/media/presign')) {
        return createJsonResponse({
          assetId: 'asset-1',
          cosKey: 'u1/a.jpg',
          putUrl: 'https://cos.example.com/u1/a.jpg',
          publicUrl: 'https://cdn.example.com/u1/a.jpg',
          contentType: 'image/jpeg',
          expiresSec: 120,
        });
      }
      if (url.startsWith('https://cos.example.com/')) {
        return new Response(null, { status: 200 });
      }
      return createJsonResponse({ ok: true, items: [], recoveryCodes: ['AAAA-1111'] });
    }) as unknown as typeof fetch;

    const base = 'https://botc-replayer.top';
    const tok = 'tok-123';
    const opts = { fetchImpl: mockFetch };

    await updateAuthProfile(base, tok, { displayName: '新昵称', profileVisibility: 'public' }, opts);
    await changeAuthPassword(base, tok, { currentPassword: 'old', newPassword: 'newpassword1' }, opts);
    await regenerateRecoveryCodes(base, tok, 'old', opts);
    await updateGlobalStatsPreferences(base, tok, false, opts);
    await presignMediaUpload(base, tok, { kind: 'avatar', contentType: 'image/jpeg', byteSize: 512 }, opts);
    await confirmMediaUpload(base, tok, 'asset-1', opts);
    await deleteUserAvatar(base, tok, opts);
    await uploadMediaViaPresign(
      base,
      tok,
      { kind: 'event_image', contentType: 'image/jpeg', data: new Uint8Array([1, 2, 3]) },
      opts,
    );
    await upsertSyncPreferences(base, tok, { appSettings: { defaultSeatCount: 10 } }, 2, true, opts);
    await fetchCloudTrash(base, tok, opts);
    await restoreCloudTrashItem(base, tok, 'matches', 'm-1', opts);
    await purgeCloudTrashItem(base, tok, 'scripts', 's-1', opts);
    await emptyCloudTrash(base, tok, opts);
    await fetchMyMatchesVisibility(base, tok, opts);
    await updateItemVisibility(base, tok, 'match', 'm-1', 'public', opts);
    await listShareLinks(base, tok, { kind: 'match', clientId: 'm-1' }, opts);
    await createShareLink(base, tok, { kind: 'match', clientId: 'm-1', passcode: '1234' }, opts);
    await updateShareLink(base, tok, 'slug123456', { revoked: true }, opts);
    await deleteShareLink(base, tok, 'slug123456', opts);
    await listBookmarks(base, tok, opts);
    await addBookmark(base, tok, '@Alice_01', opts);
    await removeBookmark(base, tok, '@Alice_01', opts);

    expect(calls.map((c) => `${c.method} ${c.url}`)).toEqual([
      'PATCH https://botc-replayer.top/api/auth/me',
      'POST https://botc-replayer.top/api/auth/change-password',
      'POST https://botc-replayer.top/api/auth/regenerate-recovery-codes',
      'PATCH https://botc-replayer.top/api/stats/global/preferences',
      'POST https://botc-replayer.top/api/media/presign',
      'POST https://botc-replayer.top/api/media/asset-1/confirm',
      'DELETE https://botc-replayer.top/api/media/avatar',
      'POST https://botc-replayer.top/api/media/presign',
      'PUT https://cos.example.com/u1/a.jpg',
      'POST https://botc-replayer.top/api/media/asset-1/confirm',
      'PUT https://botc-replayer.top/api/sync/preferences',
      'GET https://botc-replayer.top/api/sync/trash',
      'POST https://botc-replayer.top/api/sync/trash/matches/m-1/restore',
      'DELETE https://botc-replayer.top/api/sync/trash/scripts/s-1',
      'DELETE https://botc-replayer.top/api/sync/trash',
      'GET https://botc-replayer.top/api/social/my-matches',
      'PATCH https://botc-replayer.top/api/social/visibility/match/m-1',
      'GET https://botc-replayer.top/api/shares?kind=match&clientId=m-1',
      'POST https://botc-replayer.top/api/shares',
      'PATCH https://botc-replayer.top/api/shares/slug123456',
      'DELETE https://botc-replayer.top/api/shares/slug123456',
      'GET https://botc-replayer.top/api/bookmarks',
      'POST https://botc-replayer.top/api/bookmarks/alice_01',
      'DELETE https://botc-replayer.top/api/bookmarks/alice_01',
    ]);
    // COS presigned PUT must NOT carry Bearer Authorization header.
    expect(calls[8]?.auth).toBeNull();
    // API endpoints carry Bearer Authorization header.
    expect(calls[0]?.auth).toBe('Bearer tok-123');
    expect(calls[3]?.body).toEqual({ statsOptIn: false });
    expect(calls[10]?.body).toEqual({
      preferences: { appSettings: { defaultSeatCount: 10 } },
      baseVersion: 2,
      force: true,
    });
  });

  it('preserves optional bootstrap.user through hydrateDedupedBootstrap and fetchSyncBootstrap', async () => {
    const sampleUser = {
      id: 'u-boot-1',
      handle: 'boot_keeper',
      displayName: '云端更新昵称',
      folioTitle: '新卷宗',
      bio: '新简介',
      avatarKey: 'u-boot-1/avatar/a.jpg',
      avatarUrl: 'https://cdn.example.com/u-boot-1/avatar/a.jpg',
      email: null,
      emailVerified: false,
      profileVisibility: 'public' as const,
      showStatsOnProfile: true,
      statsOptIn: true,
      status: 'active' as const,
      groupId: 'default',
      groupName: '说书人',
      groupBadge: null,
      quotaMatches: 500,
      quotaScripts: 200,
      quotaMediaBytes: 52428800,
      quotaShares: 50,
      allowPublicProfile: true,
      allowLiveBridge: false,
      experimentalFeatures: [],
      usedMediaBytes: 12345,
      recoveryCodesRemaining: 6,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-12-30T08:00:00.000Z',
    };

    const hydrated = hydrateDedupedBootstrap({
      incremental: false,
      hasCloudData: false,
      cursor: 'c-user',
      serverTime: '2026-12-30T08:00:00.000Z',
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
      user: sampleUser,
    });
    expect(hydrated.user).toEqual(sampleUser);

    const mockFetch = vi.fn(async () =>
      createJsonResponse({
        incremental: true,
        hasCloudData: false,
        cursor: 'c-user-2',
        serverTime: '2026-12-30T08:01:00.000Z',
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
        user: sampleUser,
      }),
    ) as unknown as typeof fetch;

    const fetched = await fetchSyncBootstrap('https://botc-replayer.top', 'tok', '2026-12-30T00:00:00.000Z', {
      fetchImpl: mockFetch,
    });
    expect(fetched.user?.avatarUrl).toBe('https://cdn.example.com/u-boot-1/avatar/a.jpg');
    expect(fetched.user?.folioTitle).toBe('新卷宗');
  });

  it('normalizes Uint8Array subarray views into exact ArrayBuffer slices for COS presign PUT', async () => {
    let seenByteSize = 0;
    let seenPutBody: unknown = null;

    const backing = new Uint8Array([99, 10, 20, 30, 40, 88]);
    const sliceView = backing.subarray(1, 5); // [10, 20, 30, 40]

    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/media/presign')) {
        const body = JSON.parse(String(init?.body)) as { byteSize: number };
        seenByteSize = body.byteSize;
        return createJsonResponse({
          assetId: 'asset-slice-1',
          cosKey: 'u1/avatar/slice.jpg',
          putUrl: 'https://cos.example.com/u1/avatar/slice.jpg',
          publicUrl: 'https://cdn.example.com/u1/avatar/slice.jpg',
          contentType: 'image/jpeg',
          expiresSec: 120,
        });
      }
      if (url.startsWith('https://cos.example.com/')) {
        seenPutBody = init?.body;
        return new Response(null, { status: 200 });
      }
      return createJsonResponse({
        asset: { id: 'asset-slice-1' },
        publicUrl: 'https://cdn.example.com/u1/avatar/slice.jpg',
        usedMediaBytes: 4,
        quotaMediaBytes: 52428800,
        avatarUrl: 'https://cdn.example.com/u1/avatar/slice.jpg',
      });
    }) as unknown as typeof fetch;

    await uploadMediaViaPresign(
      'https://botc-replayer.top',
      'tok-slice',
      {
        kind: 'avatar',
        contentType: 'image/jpeg',
        data: sliceView,
      },
      { fetchImpl: mockFetch },
    );

    expect(seenByteSize).toBe(4);
    expect(seenPutBody).toBeInstanceOf(ArrayBuffer);
    expect(Array.from(new Uint8Array(seenPutBody as ArrayBuffer))).toEqual([10, 20, 30, 40]);
  });
});
