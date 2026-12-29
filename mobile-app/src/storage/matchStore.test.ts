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
  it('seeds an empty store once with PREVIEW_ACTIVE_MATCH + 3 representative archive matches', async () => {
    const storage = createPersistentMockStorage();
    const adapter = createWebMobileDatabase(storage);
    const store = createMobileMatchStore({ adapter });

    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);

    const summaries = await store.ensureSeeded();
    expect(summaries).toHaveLength(4);
    expect(summaries.map((s) => s.id)).toContain(PREVIEW_ACTIVE_MATCH.id);
    for (const archive of PREVIEW_ARCHIVE_MATCHES.slice(0, 3)) {
      expect(summaries.map((s) => s.id)).toContain(archive.id);
    }

    const snap = store.getSnapshot();
    expect(snap.status).toBe('ready');
    expect(snap.initialized).toBe(true);
    expect(snap.loading).toBe(false);
    expect(snap.activeMatchId).toBe(PREVIEW_ACTIVE_MATCH.id);
    expect(listener).toHaveBeenCalled();

    const loadedActive = await store.getMatch(PREVIEW_ACTIVE_MATCH.id);
    expect(loadedActive?.id).toBe(PREVIEW_ACTIVE_MATCH.id);
    expect(loadedActive?.events.length).toBe(PREVIEW_ACTIVE_MATCH.events.length);
    expect(loadedActive ? isSampleMatch(loadedActive) : false).toBe(true);
    for (const archive of PREVIEW_ARCHIVE_MATCHES.slice(0, 3)) {
      const loadedArchive = await store.getMatch(archive.id);
      expect(loadedArchive ? isSampleMatch(loadedArchive) : false).toBe(true);
    }

    // Second ensureSeeded call must be idempotent.
    const secondCall = await store.ensureSeeded();
    expect(secondCall).toHaveLength(4);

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

    // Session 1: seed, create a match, delete one seeded archive match, save custom script.
    const store1 = createMobileMatchStore({
      adapter: createWebMobileDatabase(sharedStorage),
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
});
