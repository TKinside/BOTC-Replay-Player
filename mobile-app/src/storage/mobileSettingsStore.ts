import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { setHapticsEnabled } from '../motion/haptics';
import { mobileDatabase, type MobileDatabaseAdapter } from './mobileDatabase';

export const MOBILE_SETTINGS_PREF_KEY = 'mobileSettings.v1';

export type IntroAnimationMode = 'auto' | 'quick' | 'off';

export interface MobileSettings {
  hapticsEnabled: boolean;
  preloadStatsInBackground: boolean;
  defaultPeriodEnding: boolean;
  introAnimationMode: IntroAnimationMode;
  autoSyncEnabled: boolean;
}

export interface MobileSettingsSnapshot extends MobileSettings {
  initialized: boolean;
}

export const DEFAULT_MOBILE_SETTINGS: Readonly<MobileSettings> = {
  hapticsEnabled: false,
  preloadStatsInBackground: true,
  defaultPeriodEnding: true,
  introAnimationMode: 'auto',
  autoSyncEnabled: true,
};

export interface MobileSettingsStoreOptions {
  database?: MobileDatabaseAdapter;
  syncGlobalHaptics?: boolean;
}

function isIntroAnimationMode(value: unknown): value is IntroAnimationMode {
  return value === 'auto' || value === 'quick' || value === 'off';
}

function sanitizeMobileSettings(raw: unknown): MobileSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_MOBILE_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  return {
    hapticsEnabled:
      typeof obj.hapticsEnabled === 'boolean'
        ? obj.hapticsEnabled
        : DEFAULT_MOBILE_SETTINGS.hapticsEnabled,
    preloadStatsInBackground:
      typeof obj.preloadStatsInBackground === 'boolean'
        ? obj.preloadStatsInBackground
        : DEFAULT_MOBILE_SETTINGS.preloadStatsInBackground,
    defaultPeriodEnding:
      typeof obj.defaultPeriodEnding === 'boolean'
        ? obj.defaultPeriodEnding
        : DEFAULT_MOBILE_SETTINGS.defaultPeriodEnding,
    introAnimationMode: isIntroAnimationMode(obj.introAnimationMode)
      ? obj.introAnimationMode
      : DEFAULT_MOBILE_SETTINGS.introAnimationMode,
    autoSyncEnabled:
      typeof obj.autoSyncEnabled === 'boolean'
        ? obj.autoSyncEnabled
        : DEFAULT_MOBILE_SETTINGS.autoSyncEnabled,
  };
}

function extractPersistedSettings(
  snapshot: MobileSettingsSnapshot,
): MobileSettings {
  return {
    hapticsEnabled: snapshot.hapticsEnabled,
    preloadStatsInBackground: snapshot.preloadStatsInBackground,
    defaultPeriodEnding: snapshot.defaultPeriodEnding,
    introAnimationMode: snapshot.introAnimationMode,
    autoSyncEnabled: snapshot.autoSyncEnabled,
  };
}

/**
 * Reactive local preferences store persisted under `mobileSettings.v1`.
 * Keeps the synchronous haptic gate in `src/motion/haptics.ts` aligned with
 * `hapticsEnabled` (defaulting to `false` before async hydration).
 */
export class MobileSettingsStore {
  private readonly database: MobileDatabaseAdapter;
  private readonly syncGlobalHaptics: boolean;
  private readonly listeners = new Set<() => void>();
  private readonly dirtyBeforeHydration = new Set<keyof MobileSettings>();
  private initPromise: Promise<MobileSettingsSnapshot> | null = null;
  private writeChain: Promise<void> = Promise.resolve();

  private snapshot: MobileSettingsSnapshot = {
    ...DEFAULT_MOBILE_SETTINGS,
    initialized: false,
  };

  constructor(options: MobileSettingsStoreOptions = {}) {
    this.database = options.database ?? mobileDatabase;
    this.syncGlobalHaptics = options.syncGlobalHaptics ?? true;
    if (this.syncGlobalHaptics) {
      setHapticsEnabled(this.snapshot.hapticsEnabled);
    }
  }

  getSnapshot = (): MobileSettingsSnapshot => {
    return this.snapshot;
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private emit(next: MobileSettingsSnapshot): void {
    this.snapshot = next;
    if (this.syncGlobalHaptics) {
      setHapticsEnabled(next.hapticsEnabled);
    }
    for (const listener of this.listeners) {
      listener();
    }
  }

  private persist(settings: MobileSettings): Promise<void> {
    const nextWrite = this.writeChain
      .then(() =>
        this.database.setPreference(MOBILE_SETTINGS_PREF_KEY, settings),
      )
      .catch(() => {
        // Best-effort local preference persistence; in-memory state remains authoritative.
      });
    this.writeChain = nextWrite;
    return nextWrite;
  }

  initialize = async (): Promise<MobileSettingsSnapshot> => {
    if (this.snapshot.initialized) {
      return this.snapshot;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    const promise = (async (): Promise<MobileSettingsSnapshot> => {
      try {
        const stored = await this.database.getPreference<MobileSettings>(
          MOBILE_SETTINGS_PREF_KEY,
        );
        const hydrated = sanitizeMobileSettings(stored);
        const merged: MobileSettingsSnapshot = {
          hapticsEnabled: this.dirtyBeforeHydration.has('hapticsEnabled')
            ? this.snapshot.hapticsEnabled
            : hydrated.hapticsEnabled,
          preloadStatsInBackground: this.dirtyBeforeHydration.has(
            'preloadStatsInBackground',
          )
            ? this.snapshot.preloadStatsInBackground
            : hydrated.preloadStatsInBackground,
          defaultPeriodEnding: this.dirtyBeforeHydration.has(
            'defaultPeriodEnding',
          )
            ? this.snapshot.defaultPeriodEnding
            : hydrated.defaultPeriodEnding,
          introAnimationMode: this.dirtyBeforeHydration.has(
            'introAnimationMode',
          )
            ? this.snapshot.introAnimationMode
            : hydrated.introAnimationMode,
          autoSyncEnabled: this.dirtyBeforeHydration.has('autoSyncEnabled')
            ? this.snapshot.autoSyncEnabled
            : hydrated.autoSyncEnabled,
          initialized: true,
        };
        this.dirtyBeforeHydration.clear();
        this.emit(merged);
        return this.snapshot;
      } catch {
        this.emit({
          ...this.snapshot,
          initialized: true,
        });
        return this.snapshot;
      } finally {
        this.initPromise = null;
      }
    })();

    this.initPromise = promise;
    return promise;
  };

  update = async (
    patch: Partial<MobileSettings>,
  ): Promise<MobileSettingsSnapshot> => {
    const next: MobileSettingsSnapshot = { ...this.snapshot };
    if (typeof patch.hapticsEnabled === 'boolean') {
      next.hapticsEnabled = patch.hapticsEnabled;
      if (!this.snapshot.initialized) {
        this.dirtyBeforeHydration.add('hapticsEnabled');
      }
    }
    if (typeof patch.preloadStatsInBackground === 'boolean') {
      next.preloadStatsInBackground = patch.preloadStatsInBackground;
      if (!this.snapshot.initialized) {
        this.dirtyBeforeHydration.add('preloadStatsInBackground');
      }
    }
    if (typeof patch.defaultPeriodEnding === 'boolean') {
      next.defaultPeriodEnding = patch.defaultPeriodEnding;
      if (!this.snapshot.initialized) {
        this.dirtyBeforeHydration.add('defaultPeriodEnding');
      }
    }
    if (isIntroAnimationMode(patch.introAnimationMode)) {
      next.introAnimationMode = patch.introAnimationMode;
      if (!this.snapshot.initialized) {
        this.dirtyBeforeHydration.add('introAnimationMode');
      }
    }
    if (typeof patch.autoSyncEnabled === 'boolean') {
      next.autoSyncEnabled = patch.autoSyncEnabled;
      if (!this.snapshot.initialized) {
        this.dirtyBeforeHydration.add('autoSyncEnabled');
      }
    }

    this.emit(next);
    await this.persist(extractPersistedSettings(next));
    return this.snapshot;
  };

  reset = async (): Promise<MobileSettingsSnapshot> => {
    this.dirtyBeforeHydration.clear();
    const next: MobileSettingsSnapshot = {
      ...DEFAULT_MOBILE_SETTINGS,
      initialized: true,
    };
    this.emit(next);
    await this.persist(extractPersistedSettings(next));
    return this.snapshot;
  };
}

export function createMobileSettingsStore(
  options: MobileSettingsStoreOptions = {},
): MobileSettingsStore {
  return new MobileSettingsStore(options);
}

export const mobileSettingsStore: MobileSettingsStore =
  createMobileSettingsStore();

export interface UseMobileSettingsResult extends MobileSettingsSnapshot {
  initialize: () => Promise<MobileSettingsSnapshot>;
  update: (patch: Partial<MobileSettings>) => Promise<MobileSettingsSnapshot>;
  reset: () => Promise<MobileSettingsSnapshot>;
}

/**
 * Subscribe a screen/component to persistent mobile preferences.
 * Auto-initializes once on mount if not yet hydrated.
 */
export function useMobileSettings(
  store: MobileSettingsStore = mobileSettingsStore,
): UseMobileSettingsResult {
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );

  useEffect(() => {
    if (!snapshot.initialized) {
      void store.initialize();
    }
  }, [store, snapshot.initialized]);

  const initialize = useCallback(() => store.initialize(), [store]);
  const update = useCallback(
    (patch: Partial<MobileSettings>) => store.update(patch),
    [store],
  );
  const reset = useCallback(() => store.reset(), [store]);

  return {
    ...snapshot,
    initialize,
    update,
    reset,
  };
}
