import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { setHapticsEnabled } from '../motion/haptics';
import { mobileDatabase, type MobileDatabaseAdapter } from './mobileDatabase';

export const MOBILE_SETTINGS_PREF_KEY = 'mobileSettings.v1';

export type IntroAnimationMode = 'auto' | 'quick' | 'off';
export type MobileDefaultSeatCount = 8 | 10 | 12 | 15;
export type MobileInitialPhaseMode = 'setup-only' | 'night-1';
export type MobilePlayerNameTemplate = 'seat-suffix' | 'player-prefix';
export type MobileLogDensity = 'comfortable' | 'compact';
export type MobileExportTheme = 'constructivist' | 'obsidian';
export type MobileWatermarkMode = 'default' | 'custom' | 'none';

export type DefaultSeatCount = MobileDefaultSeatCount;
export type InitialPhaseMode = MobileInitialPhaseMode;
export type DefaultPlayerNameTemplate = MobilePlayerNameTemplate;
export type LogDensity = MobileLogDensity;
export type ExportTheme = MobileExportTheme;
export type WatermarkMode = MobileWatermarkMode;

export interface MobileSettings {
  // Mobile-specific
  hapticsEnabled: boolean;
  preloadStatsInBackground: boolean;
  autoSyncEnabled: boolean;
  introAnimationMode: IntroAnimationMode;

  // Setup & recording (Web AppSettings parity)
  defaultSeatCount: MobileDefaultSeatCount;
  initialPhaseMode: MobileInitialPhaseMode;
  defaultPlayerNameTemplate: MobilePlayerNameTemplate;
  defaultPeriodEnding: boolean;
  logDensity: MobileLogDensity;
  showInlineRoleIcons: boolean;
  showPlayerStatusTags: boolean;

  // Export defaults (Web AppSettings parity)
  exportTheme: MobileExportTheme;
  storytellerName: string;
  watermarkMode: MobileWatermarkMode;
  watermarkText: string;
  showDemonBluffs: boolean;
  showMatchAwards: boolean;
}

export interface MobileSettingsSnapshot extends MobileSettings {
  initialized: boolean;
}

export const DEFAULT_MOBILE_SETTINGS: Readonly<MobileSettings> = {
  hapticsEnabled: false,
  preloadStatsInBackground: true,
  autoSyncEnabled: true,
  introAnimationMode: 'auto',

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
};

export interface MobileSettingsStoreOptions {
  database?: MobileDatabaseAdapter;
  syncGlobalHaptics?: boolean;
}

const VALID_SEAT_COUNTS: readonly MobileDefaultSeatCount[] = [8, 10, 12, 15];
const MAX_STORYTELLER_NAME_LEN = 32;
const MAX_WATERMARK_TEXT_LEN = 64;

function isIntroAnimationMode(value: unknown): value is IntroAnimationMode {
  return value === 'auto' || value === 'quick' || value === 'off';
}

function isDefaultSeatCount(value: unknown): value is MobileDefaultSeatCount {
  return value === 8 || value === 10 || value === 12 || value === 15;
}

function isInitialPhaseMode(value: unknown): value is MobileInitialPhaseMode {
  return value === 'setup-only' || value === 'night-1';
}

function isPlayerNameTemplate(
  value: unknown,
): value is MobilePlayerNameTemplate {
  return value === 'seat-suffix' || value === 'player-prefix';
}

function isLogDensity(value: unknown): value is MobileLogDensity {
  return value === 'comfortable' || value === 'compact';
}

function isExportTheme(value: unknown): value is MobileExportTheme {
  return value === 'constructivist' || value === 'obsidian';
}

function isWatermarkMode(value: unknown): value is MobileWatermarkMode {
  return value === 'default' || value === 'custom' || value === 'none';
}

function sanitizeTextSetting(value: unknown, maxLen: number): string | null {
  if (typeof value !== 'string') return null;
  return value.trim().slice(0, maxLen);
}

function snapSeatCountFromCloud(raw: unknown): MobileDefaultSeatCount | null {
  if (isDefaultSeatCount(raw)) return raw;
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return null;
  const rounded = Math.round(raw);
  if (rounded < 5 || rounded > 20) return null;
  let nearest: MobileDefaultSeatCount = 12;
  let bestDist = Infinity;
  for (const candidate of VALID_SEAT_COUNTS) {
    const dist = Math.abs(candidate - rounded);
    if (dist < bestDist) {
      bestDist = dist;
      nearest = candidate;
    }
  }
  return nearest;
}

/** Format a 1-based seat number according to the configured default player name template. */
export function formatDefaultPlayerName(
  seatNumber: number,
  template: MobilePlayerNameTemplate,
): string {
  const n = Math.max(1, Math.floor(seatNumber));
  return template === 'seat-suffix' ? `${n}号玩家` : `玩家${n}`;
}

/**
 * Safely map cloud `preferences.appSettings` (Web `BackupAppSettings` or mobile-pushed keys)
 * into a partial `MobileSettings` patch without breaking on unknown keys or values.
 */
export function mapCloudAppSettingsToMobilePatch(
  raw: unknown,
): Partial<MobileSettings> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const obj = raw as Record<string, unknown>;
  const patch: Partial<MobileSettings> = {};

  if (isIntroAnimationMode(obj.introAnimationMode)) {
    patch.introAnimationMode = obj.introAnimationMode;
  }

  const mappedSeatCount = snapSeatCountFromCloud(obj.defaultSeatCount);
  if (mappedSeatCount !== null) {
    patch.defaultSeatCount = mappedSeatCount;
  }

  if (obj.initialPhaseMode === 'setup-only') {
    patch.initialPhaseMode = 'setup-only';
  } else if (
    obj.initialPhaseMode === 'night-1' ||
    obj.initialPhaseMode === 'setup-and-night1' ||
    obj.initialPhaseMode === 'night1-only'
  ) {
    patch.initialPhaseMode = 'night-1';
  }

  if (
    obj.defaultPlayerNameTemplate === 'seat-suffix' ||
    obj.defaultPlayerNameTemplate === 'x-hao-player' ||
    obj.defaultPlayerNameTemplate === 'x-hao'
  ) {
    patch.defaultPlayerNameTemplate = 'seat-suffix';
  } else if (
    obj.defaultPlayerNameTemplate === 'player-prefix' ||
    obj.defaultPlayerNameTemplate === 'player-x'
  ) {
    patch.defaultPlayerNameTemplate = 'player-prefix';
  }

  if (typeof obj.defaultPeriodEnding === 'boolean') {
    patch.defaultPeriodEnding = obj.defaultPeriodEnding;
  }

  if (obj.logDensity === 'compact') {
    patch.logDensity = 'compact';
  } else if (
    obj.logDensity === 'comfortable' ||
    obj.logDensity === 'standard' ||
    obj.logDensity === 'relaxed'
  ) {
    patch.logDensity = 'comfortable';
  }

  if (typeof obj.showInlineRoleIcons === 'boolean') {
    patch.showInlineRoleIcons = obj.showInlineRoleIcons;
  }
  if (typeof obj.showPlayerStatusTags === 'boolean') {
    patch.showPlayerStatusTags = obj.showPlayerStatusTags;
  }

  if (obj.exportTheme === 'constructivist' || obj.exportTheme === 'parchment') {
    patch.exportTheme = 'constructivist';
  } else if (obj.exportTheme === 'obsidian' || obj.exportTheme === 'classic') {
    patch.exportTheme = 'obsidian';
  }

  const storytellerName = sanitizeTextSetting(
    obj.storytellerName,
    MAX_STORYTELLER_NAME_LEN,
  );
  if (storytellerName !== null) {
    patch.storytellerName = storytellerName;
  }

  const watermarkText = sanitizeTextSetting(
    obj.watermarkText,
    MAX_WATERMARK_TEXT_LEN,
  );
  if (watermarkText !== null) {
    patch.watermarkText = watermarkText;
  }

  if (isWatermarkMode(obj.watermarkMode)) {
    patch.watermarkMode = obj.watermarkMode;
  } else if (
    obj.watermarkMode === 'footer' ||
    obj.watermarkMode === 'tiled' ||
    obj.watermarkMode === 'both'
  ) {
    patch.watermarkMode =
      watermarkText && watermarkText.length > 0 ? 'custom' : 'default';
  }

  if (typeof obj.showDemonBluffs === 'boolean') {
    patch.showDemonBluffs = obj.showDemonBluffs;
  }
  if (typeof obj.showMatchAwards === 'boolean') {
    patch.showMatchAwards = obj.showMatchAwards;
  }

  return patch;
}

/**
 * Convert a mobile settings patch into a clean cloud `appSettings` object safe for
 * `PUT /api/sync/preferences`. Local device-only flags (`hapticsEnabled`, `preloadStatsInBackground`,
 * `autoSyncEnabled`) are omitted unless explicitly shared.
 */
export function mapMobileSettingsToCloudAppSettings(
  patch: Partial<MobileSettings>,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (isDefaultSeatCount(patch.defaultSeatCount)) {
    out.defaultSeatCount = patch.defaultSeatCount;
  }
  if (isInitialPhaseMode(patch.initialPhaseMode)) {
    out.initialPhaseMode = patch.initialPhaseMode;
  }
  if (isPlayerNameTemplate(patch.defaultPlayerNameTemplate)) {
    out.defaultPlayerNameTemplate = patch.defaultPlayerNameTemplate;
  }
  if (typeof patch.defaultPeriodEnding === 'boolean') {
    out.defaultPeriodEnding = patch.defaultPeriodEnding;
  }
  if (isLogDensity(patch.logDensity)) {
    out.logDensity = patch.logDensity;
  }
  if (typeof patch.showInlineRoleIcons === 'boolean') {
    out.showInlineRoleIcons = patch.showInlineRoleIcons;
  }
  if (typeof patch.showPlayerStatusTags === 'boolean') {
    out.showPlayerStatusTags = patch.showPlayerStatusTags;
  }
  if (isExportTheme(patch.exportTheme)) {
    out.exportTheme = patch.exportTheme;
  }
  if (typeof patch.storytellerName === 'string') {
    out.storytellerName = patch.storytellerName
      .trim()
      .slice(0, MAX_STORYTELLER_NAME_LEN);
  }
  if (isWatermarkMode(patch.watermarkMode)) {
    out.watermarkMode = patch.watermarkMode;
  }
  if (typeof patch.watermarkText === 'string') {
    out.watermarkText = patch.watermarkText
      .trim()
      .slice(0, MAX_WATERMARK_TEXT_LEN);
  }
  if (typeof patch.showDemonBluffs === 'boolean') {
    out.showDemonBluffs = patch.showDemonBluffs;
  }
  if (typeof patch.showMatchAwards === 'boolean') {
    out.showMatchAwards = patch.showMatchAwards;
  }
  if (isIntroAnimationMode(patch.introAnimationMode)) {
    out.introAnimationMode = patch.introAnimationMode;
  }
  return out;
}

function sanitizeMobileSettings(raw: unknown): MobileSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_MOBILE_SETTINGS };
  }
  const obj = raw as Record<string, unknown>;
  const storytellerName = sanitizeTextSetting(
    obj.storytellerName,
    MAX_STORYTELLER_NAME_LEN,
  );
  const watermarkText = sanitizeTextSetting(
    obj.watermarkText,
    MAX_WATERMARK_TEXT_LEN,
  );

  return {
    hapticsEnabled:
      typeof obj.hapticsEnabled === 'boolean'
        ? obj.hapticsEnabled
        : DEFAULT_MOBILE_SETTINGS.hapticsEnabled,
    preloadStatsInBackground:
      typeof obj.preloadStatsInBackground === 'boolean'
        ? obj.preloadStatsInBackground
        : DEFAULT_MOBILE_SETTINGS.preloadStatsInBackground,
    autoSyncEnabled:
      typeof obj.autoSyncEnabled === 'boolean'
        ? obj.autoSyncEnabled
        : DEFAULT_MOBILE_SETTINGS.autoSyncEnabled,
    introAnimationMode: isIntroAnimationMode(obj.introAnimationMode)
      ? obj.introAnimationMode
      : DEFAULT_MOBILE_SETTINGS.introAnimationMode,

    defaultSeatCount: isDefaultSeatCount(obj.defaultSeatCount)
      ? obj.defaultSeatCount
      : DEFAULT_MOBILE_SETTINGS.defaultSeatCount,
    initialPhaseMode: isInitialPhaseMode(obj.initialPhaseMode)
      ? obj.initialPhaseMode
      : DEFAULT_MOBILE_SETTINGS.initialPhaseMode,
    defaultPlayerNameTemplate: isPlayerNameTemplate(
      obj.defaultPlayerNameTemplate,
    )
      ? obj.defaultPlayerNameTemplate
      : DEFAULT_MOBILE_SETTINGS.defaultPlayerNameTemplate,
    defaultPeriodEnding:
      typeof obj.defaultPeriodEnding === 'boolean'
        ? obj.defaultPeriodEnding
        : DEFAULT_MOBILE_SETTINGS.defaultPeriodEnding,
    logDensity: isLogDensity(obj.logDensity)
      ? obj.logDensity
      : DEFAULT_MOBILE_SETTINGS.logDensity,
    showInlineRoleIcons:
      typeof obj.showInlineRoleIcons === 'boolean'
        ? obj.showInlineRoleIcons
        : DEFAULT_MOBILE_SETTINGS.showInlineRoleIcons,
    showPlayerStatusTags:
      typeof obj.showPlayerStatusTags === 'boolean'
        ? obj.showPlayerStatusTags
        : DEFAULT_MOBILE_SETTINGS.showPlayerStatusTags,

    exportTheme: isExportTheme(obj.exportTheme)
      ? obj.exportTheme
      : DEFAULT_MOBILE_SETTINGS.exportTheme,
    storytellerName:
      storytellerName !== null
        ? storytellerName
        : DEFAULT_MOBILE_SETTINGS.storytellerName,
    watermarkMode: isWatermarkMode(obj.watermarkMode)
      ? obj.watermarkMode
      : DEFAULT_MOBILE_SETTINGS.watermarkMode,
    watermarkText:
      watermarkText !== null
        ? watermarkText
        : DEFAULT_MOBILE_SETTINGS.watermarkText,
    showDemonBluffs:
      typeof obj.showDemonBluffs === 'boolean'
        ? obj.showDemonBluffs
        : DEFAULT_MOBILE_SETTINGS.showDemonBluffs,
    showMatchAwards:
      typeof obj.showMatchAwards === 'boolean'
        ? obj.showMatchAwards
        : DEFAULT_MOBILE_SETTINGS.showMatchAwards,
  };
}

function extractPersistedSettings(
  snapshot: MobileSettingsSnapshot,
): MobileSettings {
  return {
    hapticsEnabled: snapshot.hapticsEnabled,
    preloadStatsInBackground: snapshot.preloadStatsInBackground,
    autoSyncEnabled: snapshot.autoSyncEnabled,
    introAnimationMode: snapshot.introAnimationMode,

    defaultSeatCount: snapshot.defaultSeatCount,
    initialPhaseMode: snapshot.initialPhaseMode,
    defaultPlayerNameTemplate: snapshot.defaultPlayerNameTemplate,
    defaultPeriodEnding: snapshot.defaultPeriodEnding,
    logDensity: snapshot.logDensity,
    showInlineRoleIcons: snapshot.showInlineRoleIcons,
    showPlayerStatusTags: snapshot.showPlayerStatusTags,

    exportTheme: snapshot.exportTheme,
    storytellerName: snapshot.storytellerName,
    watermarkMode: snapshot.watermarkMode,
    watermarkText: snapshot.watermarkText,
    showDemonBluffs: snapshot.showDemonBluffs,
    showMatchAwards: snapshot.showMatchAwards,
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
        const pick = <K extends keyof MobileSettings>(
          key: K,
        ): MobileSettings[K] =>
          this.dirtyBeforeHydration.has(key) ? this.snapshot[key] : hydrated[key];

        const merged: MobileSettingsSnapshot = {
          hapticsEnabled: pick('hapticsEnabled'),
          preloadStatsInBackground: pick('preloadStatsInBackground'),
          autoSyncEnabled: pick('autoSyncEnabled'),
          introAnimationMode: pick('introAnimationMode'),

          defaultSeatCount: pick('defaultSeatCount'),
          initialPhaseMode: pick('initialPhaseMode'),
          defaultPlayerNameTemplate: pick('defaultPlayerNameTemplate'),
          defaultPeriodEnding: pick('defaultPeriodEnding'),
          logDensity: pick('logDensity'),
          showInlineRoleIcons: pick('showInlineRoleIcons'),
          showPlayerStatusTags: pick('showPlayerStatusTags'),

          exportTheme: pick('exportTheme'),
          storytellerName: pick('storytellerName'),
          watermarkMode: pick('watermarkMode'),
          watermarkText: pick('watermarkText'),
          showDemonBluffs: pick('showDemonBluffs'),
          showMatchAwards: pick('showMatchAwards'),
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
    const markDirty = (key: keyof MobileSettings) => {
      if (!this.snapshot.initialized) {
        this.dirtyBeforeHydration.add(key);
      }
    };

    if (typeof patch.hapticsEnabled === 'boolean') {
      next.hapticsEnabled = patch.hapticsEnabled;
      markDirty('hapticsEnabled');
    }
    if (typeof patch.preloadStatsInBackground === 'boolean') {
      next.preloadStatsInBackground = patch.preloadStatsInBackground;
      markDirty('preloadStatsInBackground');
    }
    if (typeof patch.autoSyncEnabled === 'boolean') {
      next.autoSyncEnabled = patch.autoSyncEnabled;
      markDirty('autoSyncEnabled');
    }
    if (isIntroAnimationMode(patch.introAnimationMode)) {
      next.introAnimationMode = patch.introAnimationMode;
      markDirty('introAnimationMode');
    }

    if (isDefaultSeatCount(patch.defaultSeatCount)) {
      next.defaultSeatCount = patch.defaultSeatCount;
      markDirty('defaultSeatCount');
    }
    if (isInitialPhaseMode(patch.initialPhaseMode)) {
      next.initialPhaseMode = patch.initialPhaseMode;
      markDirty('initialPhaseMode');
    }
    if (isPlayerNameTemplate(patch.defaultPlayerNameTemplate)) {
      next.defaultPlayerNameTemplate = patch.defaultPlayerNameTemplate;
      markDirty('defaultPlayerNameTemplate');
    }
    if (typeof patch.defaultPeriodEnding === 'boolean') {
      next.defaultPeriodEnding = patch.defaultPeriodEnding;
      markDirty('defaultPeriodEnding');
    }
    if (isLogDensity(patch.logDensity)) {
      next.logDensity = patch.logDensity;
      markDirty('logDensity');
    }
    if (typeof patch.showInlineRoleIcons === 'boolean') {
      next.showInlineRoleIcons = patch.showInlineRoleIcons;
      markDirty('showInlineRoleIcons');
    }
    if (typeof patch.showPlayerStatusTags === 'boolean') {
      next.showPlayerStatusTags = patch.showPlayerStatusTags;
      markDirty('showPlayerStatusTags');
    }

    if (isExportTheme(patch.exportTheme)) {
      next.exportTheme = patch.exportTheme;
      markDirty('exportTheme');
    }
    if (typeof patch.storytellerName === 'string') {
      next.storytellerName = patch.storytellerName
        .trim()
        .slice(0, MAX_STORYTELLER_NAME_LEN);
      markDirty('storytellerName');
    }
    if (isWatermarkMode(patch.watermarkMode)) {
      next.watermarkMode = patch.watermarkMode;
      markDirty('watermarkMode');
    }
    if (typeof patch.watermarkText === 'string') {
      next.watermarkText = patch.watermarkText
        .trim()
        .slice(0, MAX_WATERMARK_TEXT_LEN);
      markDirty('watermarkText');
    }
    if (typeof patch.showDemonBluffs === 'boolean') {
      next.showDemonBluffs = patch.showDemonBluffs;
      markDirty('showDemonBluffs');
    }
    if (typeof patch.showMatchAwards === 'boolean') {
      next.showMatchAwards = patch.showMatchAwards;
      markDirty('showMatchAwards');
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
