import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Platform } from 'react-native';
import {
  isHapticsEnabled,
  setHapticsEnabled,
  triggerHaptic,
} from '../motion/haptics';
import {
  createWebMobileDatabase,
  type StorageLike,
} from './mobileDatabase.web';
import {
  DEFAULT_MOBILE_SETTINGS,
  MOBILE_SETTINGS_PREF_KEY,
  createMobileSettingsStore,
} from './mobileSettingsStore';

const selectionAsyncMock = vi.fn(async () => {});
const impactAsyncMock = vi.fn(async (_style: string) => {});
const notificationAsyncMock = vi.fn(async (_type: string) => {});

vi.mock('expo-haptics', () => ({
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium' },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning' },
  selectionAsync: () => selectionAsyncMock(),
  impactAsync: (style: string) => impactAsyncMock(style),
  notificationAsync: (type: string) => notificationAsyncMock(type),
}));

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

describe('mobileSettingsStore & default-OFF haptics gating', () => {
  beforeEach(() => {
    setHapticsEnabled(false);
    selectionAsyncMock.mockClear();
    impactAsyncMock.mockClear();
    notificationAsyncMock.mockClear();
  });

  it('starts with hapticsEnabled=false and expected defaults before and after initialize()', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    const store = createMobileSettingsStore({ database: db });

    expect(store.getSnapshot()).toEqual({
      ...DEFAULT_MOBILE_SETTINGS,
      hapticsEnabled: false,
      preloadStatsInBackground: true,
      defaultPeriodEnding: true,
      introAnimationMode: 'auto',
      autoSyncEnabled: true,
      initialized: false,
    });
    expect(isHapticsEnabled()).toBe(false);

    const hydrated = await store.initialize();
    expect(hydrated.initialized).toBe(true);
    expect(hydrated.hapticsEnabled).toBe(false);
    expect(hydrated.preloadStatsInBackground).toBe(true);
    expect(hydrated.defaultPeriodEnding).toBe(true);
    expect(hydrated.introAnimationMode).toBe('auto');
    expect(hydrated.autoSyncEnabled).toBe(true);
    expect(isHapticsEnabled()).toBe(false);
  });

  it('persists updates under mobileSettings.v1 and restores them on a fresh store instance', async () => {
    const sharedStorage = createMemoryStorage();
    const db1 = createWebMobileDatabase(sharedStorage);
    const store1 = createMobileSettingsStore({ database: db1 });
    await store1.initialize();

    const listener = vi.fn();
    const unsub = store1.subscribe(listener);

    await store1.update({
      hapticsEnabled: true,
      preloadStatsInBackground: false,
      defaultPeriodEnding: false,
      introAnimationMode: 'quick',
      autoSyncEnabled: false,
    });

    expect(listener).toHaveBeenCalledTimes(1);
    expect(isHapticsEnabled()).toBe(true);

    const persisted = await db1.getPreference(MOBILE_SETTINGS_PREF_KEY);
    expect(persisted).toEqual({
      hapticsEnabled: true,
      preloadStatsInBackground: false,
      defaultPeriodEnding: false,
      introAnimationMode: 'quick',
      autoSyncEnabled: false,
    });
    unsub();

    // Simulate cold reload with a brand-new store reading the same storage.
    setHapticsEnabled(false);
    const db2 = createWebMobileDatabase(sharedStorage);
    const store2 = createMobileSettingsStore({ database: db2 });
    expect(store2.getSnapshot().hapticsEnabled).toBe(false);
    expect(isHapticsEnabled()).toBe(false);

    const hydrated = await store2.initialize();
    expect(hydrated).toEqual({
      hapticsEnabled: true,
      preloadStatsInBackground: false,
      defaultPeriodEnding: false,
      introAnimationMode: 'quick',
      autoSyncEnabled: false,
      initialized: true,
    });
    expect(isHapticsEnabled()).toBe(true);
  });

  it('sanitizes corrupted stored preferences cleanly without crashing', async () => {
    const db = createWebMobileDatabase(createMemoryStorage());
    await db.setPreference(MOBILE_SETTINGS_PREF_KEY, {
      hapticsEnabled: 'yes',
      preloadStatsInBackground: 123,
      defaultPeriodEnding: false,
      introAnimationMode: 'invalid-mode',
      autoSyncEnabled: null,
    });

    const store = createMobileSettingsStore({ database: db });
    const hydrated = await store.initialize();
    expect(hydrated).toEqual({
      hapticsEnabled: false,
      preloadStatsInBackground: true,
      defaultPeriodEnding: false,
      introAnimationMode: 'auto',
      autoSyncEnabled: true,
      initialized: true,
    });
  });

  it('preserves early update() calls made before initialize() resolves', async () => {
    let resolveRead!: (value: unknown) => void;
    const baseDb = createWebMobileDatabase(createMemoryStorage());
    const slowDb: typeof baseDb = {
      ...baseDb,
      getPreference: async <T = unknown>(key: string): Promise<T | null> => {
        if (key === MOBILE_SETTINGS_PREF_KEY) {
          return (await new Promise<unknown>((resolve) => {
            resolveRead = resolve;
          })) as T | null;
        }
        return baseDb.getPreference<T>(key);
      },
    };

    const store = createMobileSettingsStore({ database: slowDb });
    const initPromise = store.initialize();
    await store.update({ introAnimationMode: 'off', hapticsEnabled: true });

    resolveRead({
      hapticsEnabled: false,
      preloadStatsInBackground: false,
      defaultPeriodEnding: true,
      introAnimationMode: 'auto',
      autoSyncEnabled: true,
    });

    const hydrated = await initPromise;
    expect(hydrated.introAnimationMode).toBe('off');
    expect(hydrated.hapticsEnabled).toBe(true);
    expect(hydrated.preloadStatsInBackground).toBe(false);
  });

  it('gates triggerHaptic centrally via synchronous module flag (OFF by default, active when enabled)', async () => {
    const originalOs = Platform.OS;
    Object.defineProperty(Platform, 'OS', {
      value: 'android',
      configurable: true,
    });

    try {
      const db = createWebMobileDatabase(createMemoryStorage());
      const store = createMobileSettingsStore({ database: db });

      // Default OFF before and after hydration: triggerHaptic must not invoke expo-haptics.
      triggerHaptic('selection');
      triggerHaptic('light');
      await new Promise((r) => setTimeout(r, 20));
      expect(selectionAsyncMock).not.toHaveBeenCalled();
      expect(impactAsyncMock).not.toHaveBeenCalled();

      // Enable via settings store: triggerHaptic immediately starts working.
      await store.update({ hapticsEnabled: true });
      triggerHaptic('selection');
      triggerHaptic('light');
      triggerHaptic('success');
      await vi.waitFor(() => {
        expect(selectionAsyncMock).toHaveBeenCalledTimes(1);
        expect(impactAsyncMock).toHaveBeenCalledTimes(1);
        expect(notificationAsyncMock).toHaveBeenCalledTimes(1);
      });

      // Disable again: triggerHaptic immediately stops firing.
      await store.update({ hapticsEnabled: false });
      triggerHaptic('selection');
      await new Promise((r) => setTimeout(r, 20));
      expect(selectionAsyncMock).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(Platform, 'OS', {
        value: originalOs,
        configurable: true,
      });
    }
  });
});
