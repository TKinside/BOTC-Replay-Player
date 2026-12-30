import { describe, expect, it, vi } from 'vitest';
import {
  appendEvent,
  createEmptyMatch,
  isSampleMatch,
  officialRoleLibrary,
  type SavedCustomScript,
} from '../core/sharedEngine';
import {
  PREVIEW_ACTIVE_MATCH,
  PREVIEW_ARCHIVE_MATCHES,
} from '../data/previewFixtures';
import { createMobileMatchStore } from './matchStore';
import {
  createWebMobileDatabase,
  type StorageLike,
} from './mobileDatabase.web';

function createPersistentMockStorage(): StorageLike {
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

describe('mobile-app offline storage & matchStore', () => {
  it('starts completely empty by default with no built-in seed matches', async () => {
    const storage = createPersistentMockStorage();
    const adapter = createWebMobileDatabase(storage);
    const store = createMobileMatchStore({ adapter });

    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    const summaries = await store.ensureSeeded();
    expect(summaries).toHaveLength(0);

    const snap = store.getSnapshot();
    expect(snap.status).toBe('ready');
    expect(snap.initialized).toBe(true);
    expect(snap.loading).toBe(false);
    expect(snap.activeMatchId).toBeNull();
    expect(listener).toHaveBeenCalled();

    // Second ensureSeeded call must remain empty & idempotent.
    const secondCall = await store.ensureSeeded();
    expect(secondCall).toHaveLength(0);

    unsubscribe();
  });

  it('cleans up untouched legacy beta.4 preview seeds once while preserving real and edited matches', async () => {
    const sharedStorage = createPersistentMockStorage();
    const adapter = createWebMobileDatabase(sharedStorage);
    const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');

    // Simulate an existing beta.4 install with mobile.seeded.v1 = true and 4 preview seeds.
    await adapter.setPreference('mobile.seeded.v1', true);
    await adapter.setPreference('mobile.activeMatchId.v1', PREVIEW_ACTIVE_MATCH.id);
    await adapter.saveMatch(PREVIEW_ACTIVE_MATCH);
    await adapter.saveMatch(PREVIEW_ARCHIVE_MATCHES[1]!);
    await adapter.saveMatch(PREVIEW_ARCHIVE_MATCHES[2]!);

    // One preview seed edited by the user must be preserved.
    const editedSeed = {
      ...PREVIEW_ARCHIVE_MATCHES[0]!,
      title: '用户改过的示例局',
      updatedAt: '2026-04-08T10:00:00.000Z',
    };
    await adapter.saveMatch(editedSeed);

    // One real user match must be preserved.
    const realMatch = createEmptyMatch({
      title: '真实本地对局',
      script: tb,
      initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
      initialPhaseMode: 'setup-only',
    });
    await adapter.saveMatch(realMatch);

    const store = createMobileMatchStore({ adapter });
    const summaries = await store.ensureSeeded();

    expect(summaries.map((s) => s.id).sort()).toEqual(
      [editedSeed.id, realMatch.id].sort(),
    );
    expect(await store.getMatch(PREVIEW_ACTIVE_MATCH.id)).toBeNull();
    expect(await store.getMatch(PREVIEW_ARCHIVE_MATCHES[1]!.id)).toBeNull();
    expect(await store.getMatch(PREVIEW_ARCHIVE_MATCHES[2]!.id)).toBeNull();
    expect((await store.getMatch(editedSeed.id))?.title).toBe('用户改过的示例局');
    expect(await store.getMatch(realMatch.id)).not.toBeNull();
    expect(store.getSnapshot().activeMatchId).not.toBe(PREVIEW_ACTIVE_MATCH.id);
    expect(await adapter.getPreference<boolean>('mobile.cleanedPreviewSeeds.v1')).toBe(true);
    expect(isSampleMatch(PREVIEW_ACTIVE_MATCH)).toBe(true);

    // Reloading again stays consistent.
    const reloaded = createMobileMatchStore({
      adapter: createWebMobileDatabase(sharedStorage),
    });
    const reloadedSummaries = await reloaded.ensureSeeded();
    expect(reloadedSummaries.map((s) => s.id).sort()).toEqual(
      [editedSeed.id, realMatch.id].sort(),
    );
  });

  it('applies remote sync batch with exactly one store notification', async () => {
    const adapter = createWebMobileDatabase(createPersistentMockStorage());
    const store = createMobileMatchStore({ adapter });
    await store.ensureSeeded();

    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
    const batchMatches = Array.from({ length: 12 }, (_, idx) =>
      createEmptyMatch({
        title: `批量同步局 ${idx + 1}`,
        script: tb,
        initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
        initialPhaseMode: 'setup-only',
      }),
    );

    await store.applyRemoteSyncBatch({ saveMatches: batchMatches });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().summaries).toHaveLength(12);
    expect(store.getSnapshot().activeMatchId).not.toBeNull();

    unsubscribe();
  });

  it('dual-writes match + summary on saveMatch, updates summary on mutation, and deletes both cleanly', async () => {
    const storage = createPersistentMockStorage();
    const adapter = createWebMobileDatabase(storage);
    const store = createMobileMatchStore({ adapter });
    await store.ensureSeeded();

    const script = officialRoleLibrary.buildEditionSnapshot('snv', 'zh-CN');
    const created = createEmptyMatch({
      title: '梦殒春宵 10 人测试局',
      script,
      initialSeatNames: ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'],
      initialPhaseMode: 'night1-only',
    });

    const summary = await store.saveMatch(created);
    expect(summary.id).toBe(created.id);
    expect(summary.playerCount).toBe(10);
    expect(summary.eventCount).toBe(0);
    expect(summary.scriptId).toBe('snv');
    expect(summary.isFinished).toBe(false);

    // Append an event and re-save: both full match and summary should reflect eventCount = 1.
    const updated = appendEvent(created, {
      id: 'ev-test-1',
      typeId: 'custom',
      phaseId: created.phases[0]!.id,
      at: '2026-04-01T14:00:00.000Z',
      payload: {},
      text: '第 1 夜钟表匠得知距离为 2。',
    });
    const updatedSummary = await store.saveMatch(updated);
    expect(updatedSummary.eventCount).toBe(1);
    expect(updatedSummary.latestLogPreview).toContain('钟表匠');

    const storedMatch = await adapter.getMatch(created.id);
    expect(storedMatch?.events).toHaveLength(1);
    const storedSummaries = await adapter.listMatchSummaries();
    expect(storedSummaries.find((s) => s.id === created.id)?.eventCount).toBe(1);

    // Delete removes both match payload and match summary.
    await store.deleteMatch(created.id);
    expect(await adapter.getMatch(created.id)).toBeNull();
    expect(
      (await adapter.listMatchSummaries()).find((s) => s.id === created.id),
    ).toBeUndefined();
    expect(
      store.getSnapshot().summaries.find((s) => s.id === created.id),
    ).toBeUndefined();
  });

  it('persists matches, custom scripts, preferences, and deletion across simulated app reload', async () => {
    const sharedStorage = createPersistentMockStorage();

    // Session 1: seed explicitly, create a match, delete one seeded archive match, save custom script.
    const store1 = createMobileMatchStore({
      adapter: createWebMobileDatabase(sharedStorage),
      seedMatches: [PREVIEW_ACTIVE_MATCH, ...PREVIEW_ARCHIVE_MATCHES.slice(0, 3)],
    });
    await store1.ensureSeeded();

    const tbScript = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
    const customMatch = createEmptyMatch({
      title: '持久化重载验证局',
      script: tbScript,
      initialSeatNames: ['林深', '沈雾', '顾清', '白鸦', '周礼'],
      initialPhaseMode: 'setup-only',
    });
    await store1.saveMatch(customMatch);
    await store1.setActiveMatchId(customMatch.id);
    await store1.deleteMatch(PREVIEW_ARCHIVE_MATCHES[0]!.id);

    const customScript: SavedCustomScript = {
      id: 'custom-script-lantern',
      name: '自制华灯夜话',
      version: 'v1.2',
      pinned: true,
      createdAt: '2026-04-01T10:00:00.000Z',
      updatedAt: '2026-04-01T10:00:00.000Z',
      snapshot: {
        ...tbScript,
        id: 'custom-script-lantern',
        name: '自制华灯夜话',
        origin: { kind: 'townsquare-json' },
      },
    };
    await store1.saveCustomScript(customScript);
    await store1.setPreference('replay.defaultSpeed', 2);

    // Session 2: brand new adapter + store reading the same persisted storage (app reload).
    const store2 = createMobileMatchStore({
      adapter: createWebMobileDatabase(sharedStorage),
    });
    const reloadedSummaries = await store2.ensureSeeded();

    // 4 seeded - 1 deleted + 1 created = 4 summaries (deleted seed must NOT reappear).
    expect(reloadedSummaries).toHaveLength(4);
    expect(reloadedSummaries.some((s) => s.id === customMatch.id)).toBe(true);
    expect(
      reloadedSummaries.some((s) => s.id === PREVIEW_ARCHIVE_MATCHES[0]!.id),
    ).toBe(false);
    expect(store2.getSnapshot().activeMatchId).toBe(customMatch.id);

    const reloadedMatch = await store2.getMatch(customMatch.id);
    expect(reloadedMatch?.title).toBe('持久化重载验证局');
    expect(reloadedMatch?.players).toHaveLength(5);

    expect(store2.getSnapshot().customScripts).toHaveLength(1);
    expect(store2.getSnapshot().customScripts[0]?.id).toBe(
      'custom-script-lantern',
    );
    expect(await store2.getPreference<number>('replay.defaultSpeed')).toBe(2);

    // Deleting ALL matches must stay empty on a subsequent reload (no re-seeding).
    for (const item of reloadedSummaries) {
      await store2.deleteMatch(item.id);
    }
    const store3 = createMobileMatchStore({
      adapter: createWebMobileDatabase(sharedStorage),
    });
    const emptyReload = await store3.ensureSeeded();
    expect(emptyReload).toHaveLength(0);
    expect(store3.getSnapshot().activeMatchId).toBeNull();
  });

  it('emits origin-tagged mutation events for local and remote writes/deletes', async () => {
    const adapter = createWebMobileDatabase(createPersistentMockStorage());
    const store = createMobileMatchStore({ adapter, seedMatches: [] });
    await store.ensureSeeded();

    const events: Array<{ kind: string; id: string; origin: string }> = [];
    const unsubscribe = store.onMutation((evt) => {
      events.push({ kind: evt.kind, id: evt.id, origin: evt.origin });
    });

    const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
    const match = createEmptyMatch({
      title: '来源标记验证局',
      script: tb,
      initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
      initialPhaseMode: 'setup-only',
    });
    const script: SavedCustomScript = {
      id: 'script-origin-1',
      name: '来源标记剧本',
      version: 'v1.0',
      pinned: false,
      createdAt: '2026-04-06T00:00:00.000Z',
      updatedAt: '2026-04-06T00:00:00.000Z',
      snapshot: { ...tb, id: 'script-origin-1', name: '来源标记剧本', origin: { kind: 'townsquare-json' } },
    };

    await store.saveMatch(match);
    await store.saveMatch(match, { origin: 'remote' });
    await store.saveCustomScript(script);
    await store.deleteCustomScript(script.id, { origin: 'remote' });
    await store.deleteMatch(match.id);

    expect(events).toEqual([
      { kind: 'match-saved', id: match.id, origin: 'local' },
      { kind: 'match-saved', id: match.id, origin: 'remote' },
      { kind: 'script-saved', id: script.id, origin: 'local' },
      { kind: 'script-deleted', id: script.id, origin: 'remote' },
      { kind: 'match-deleted', id: match.id, origin: 'local' },
    ]);

    unsubscribe();
  });

  it('bounds matchCache via LRU (<= 24) and keeps readMatchTransient out of cache', async () => {
    const adapter = createWebMobileDatabase(createPersistentMockStorage());
    const getMatchSpy = vi.spyOn(adapter, 'getMatch');
    const store = createMobileMatchStore({ adapter, seedMatches: [] });
    await store.ensureSeeded();

    const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
    const ids: string[] = [];
    for (let i = 0; i < 30; i += 1) {
      const m = createEmptyMatch({
        title: `缓存测试-${i}`,
        script: tb,
        initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
        initialPhaseMode: 'setup-only',
      });
      ids.push(m.id);
      await store.saveMatch(m);
    }

    // Oldest entry (0) must have been evicted once cache exceeded 24 items.
    const callsBeforeOldest = getMatchSpy.mock.calls.length;
    await store.readMatchTransient(ids[0]!);
    expect(getMatchSpy.mock.calls.length).toBe(callsBeforeOldest + 1);

    // Calling readMatchTransient again on evicted id must hit adapter again (not inserted).
    await store.readMatchTransient(ids[0]!);
    expect(getMatchSpy.mock.calls.length).toBe(callsBeforeOldest + 2);

    // Most recent entry (29) must remain cached (0 extra adapter reads).
    await store.getMatch(ids[29]!);
    expect(getMatchSpy.mock.calls.length).toBe(callsBeforeOldest + 2);
  });

  it('serializes refresh() with concurrent saveMatch/deleteMatch so stale refresh never clobbers edits', async () => {
    const baseAdapter = createWebMobileDatabase(createPersistentMockStorage());
    let releaseSlowList!: () => void;
    let slowListEntered!: () => void;
    const slowListEnteredPromise = new Promise<void>((r) => {
      slowListEntered = r;
    });
    let delayNextList = false;

    const slowAdapter: typeof baseAdapter = {
      ...baseAdapter,
      listMatchSummaries: async () => {
        if (delayNextList) {
          delayNextList = false;
          slowListEntered();
          await new Promise<void>((resolve) => {
            releaseSlowList = resolve;
          });
        }
        return baseAdapter.listMatchSummaries();
      },
    };

    const store = createMobileMatchStore({ adapter: slowAdapter, seedMatches: [] });
    await store.ensureSeeded();

    const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
    const m1 = createEmptyMatch({
      title: '原始局',
      script: tb,
      initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
      initialPhaseMode: 'setup-only',
    });
    const m2 = createEmptyMatch({
      title: '并发新局',
      script: tb,
      initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
      initialPhaseMode: 'setup-only',
    });
    await store.saveMatch(m1);

    delayNextList = true;
    const refreshPromise = store.refresh();
    await slowListEnteredPromise;

    // Concurrent saveMatch & deleteMatch while refresh is in-flight.
    const savePromise = store.saveMatch(m2);
    const deletePromise = store.deleteMatch(m1.id);

    releaseSlowList();
    await Promise.all([refreshPromise, savePromise, deletePromise]);

    expect(store.getSnapshot().summaries.map((s) => s.id)).toEqual([m2.id]);
    expect(await slowAdapter.getMatch(m2.id)).not.toBeNull();
    expect(await slowAdapter.getMatch(m1.id)).toBeNull();
  });

  it('keeps deleteMatch UI snapshot consistent even if setPreference throws', async () => {
    const baseAdapter = createWebMobileDatabase(createPersistentMockStorage());
    let failPref = false;
    const flakyAdapter: typeof baseAdapter = {
      ...baseAdapter,
      setPreference: async (key, value) => {
        if (failPref && key === 'mobile.activeMatchId.v1') {
          throw new Error('Preference write failed');
        }
        return baseAdapter.setPreference(key, value);
      },
    };
    const store = createMobileMatchStore({ adapter: flakyAdapter, seedMatches: [] });
    await store.ensureSeeded();

    const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
    const m1 = createEmptyMatch({
      title: '激活对局',
      script: tb,
      initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
      initialPhaseMode: 'setup-only',
    });
    const m2 = createEmptyMatch({
      title: '备选对局',
      script: tb,
      initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
      initialPhaseMode: 'setup-only',
    });
    await store.saveMatch(m1);
    await store.saveMatch(m2);
    await store.setActiveMatchId(m1.id);

    failPref = true;
    await expect(store.deleteMatch(m1.id)).resolves.toBeUndefined();
    expect(store.getSnapshot().summaries.map((s) => s.id)).toEqual([m2.id]);
    expect(store.getSnapshot().activeMatchId).toBe(m2.id);
  });

  it('rolls back web storage writes on QuotaExceededError so match and matchSummaries never desync', async () => {
    const backing = new Map<string, string>();
    let failKeyPredicate: ((key: string) => boolean) | null = null;
    const quotaStorage: StorageLike = {
      getItem: (key) => backing.get(key) ?? null,
      setItem: (key, value) => {
        if (failKeyPredicate?.(key)) {
          const err = new Error('Storage quota exceeded');
          err.name = 'QuotaExceededError';
          throw err;
        }
        backing.set(key, value);
      },
      removeItem: (key) => {
        backing.delete(key);
      },
    };

    const adapter = createWebMobileDatabase(quotaStorage);
    const tb = officialRoleLibrary.buildEditionSnapshot('tb', 'zh-CN');
    const existing = createEmptyMatch({
      title: '已有局',
      script: tb,
      initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
      initialPhaseMode: 'setup-only',
    });
    await adapter.saveMatch(existing);

    // Case 1: summary write fails after match write -> match key rolled back.
    const nextMatch = createEmptyMatch({
      title: '配额满新局',
      script: tb,
      initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
      initialPhaseMode: 'setup-only',
    });
    failKeyPredicate = (key) => key.endsWith('matchSummaries');
    await expect(adapter.saveMatch(nextMatch)).rejects.toThrow(/本地存储空间已满/);
    expect(await adapter.getMatch(nextMatch.id)).toBeNull();
    expect((await adapter.listMatchSummaries()).map((s) => s.id)).toEqual([existing.id]);

    // Case 2: batch write fails on second match -> first match rolled back, summaries unchanged.
    const batch1 = createEmptyMatch({
      title: '批量1',
      script: tb,
      initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
      initialPhaseMode: 'setup-only',
    });
    const batch2 = createEmptyMatch({
      title: '批量2',
      script: tb,
      initialSeatNames: ['甲', '乙', '丙', '丁', '戊'],
      initialPhaseMode: 'setup-only',
    });
    failKeyPredicate = (key) => key.includes(batch2.id);
    await expect(adapter.saveMatchesBatch!([batch1, batch2])).rejects.toThrow(
      /本地存储空间已满/,
    );
    expect(await adapter.getMatch(batch1.id)).toBeNull();
    expect(await adapter.getMatch(batch2.id)).toBeNull();
    expect((await adapter.listMatchSummaries()).map((s) => s.id)).toEqual([existing.id]);
  });
});
