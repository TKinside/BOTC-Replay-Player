import { useCallback, useEffect, useSyncExternalStore } from 'react';
import {
  MobileApiError,
  MobileSyncConflictError,
  SYNC_BOOTSTRAP_TIMEOUT_MS,
  SYNC_REQUEST_TIMEOUT_MS,
  deleteCloudMatch,
  deleteCloudScript,
  fetchAuthMe,
  fetchCapabilities,
  fetchLatestAppRelease,
  fetchSyncBootstrap,
  loginAccount,
  logoutAccount,
  normalizeServerBaseUrl,
  registerAccount,
  resolveDefaultServerBaseUrl,
  upsertCloudMatch,
  upsertCloudScript,
  upsertSyncPreferences,
  type AuthUser,
  type CloudMatchEnvelope,
  type CloudPreferencesPayload,
  type CloudScriptEnvelope,
  type MobileAppLatestResponse,
  type MobileAppPlatform,
  type MobileCapabilitiesResponse,
  type RegisterAccountInput,
} from '../api/mobileApiClient';
import {
  isSampleMatch,
  type Match,
  type SavedCustomScript,
} from '../core/sharedEngine';
import { PREVIEW_SEED_MATCH_UPDATED_AT } from '../data/previewFixtures';
import {
  mobileMatchStore,
  type MobileMatchStore,
  type MobileMatchStoreMutation,
} from './matchStore';
import { mobileDatabase, type MobileDatabaseAdapter } from './mobileDatabase';
import {
  mobileSecureStore,
  type MobileSecureStoreAdapter,
} from './mobileSecureStore';
import {
  mapCloudAppSettingsToMobilePatch,
  mapMobileSettingsToCloudAppSettings,
  mobileSettingsStore,
  type MobileSettings,
  type MobileSettingsStore,
} from './mobileSettingsStore';

export const SESSION_TOKEN_SECRET_KEY = 'auth.sessionToken.v1';
export const CACHED_USER_PREF_KEY = 'authSync.cachedUser.v1';
export const SYNC_CURSOR_PREF_KEY = 'authSync.serverCursor.v1';
export const SYNC_STALL_WATCHDOG_MS = 65_000;
export const SYNC_UPLOAD_CONCURRENCY = 4;
const VERSION_MAP_PREF_KEY = 'authSync.versionMap.v1';
const LAST_SYNCED_AT_PREF_KEY = 'authSync.lastSyncedAt.v1';
const PENDING_SYNC_PREF_KEY = 'authSync.pendingQueue.v1';

const DEFAULT_AUTO_SYNC_DEBOUNCE_MS = 2500;
const DEFAULT_FOREGROUND_PULL_THROTTLE_MS = 30_000;
const SYNC_READ_CHUNK_SIZE = 4;
const SYNC_WRITE_CHUNK_SIZE = 40;

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 16);
  });
}

async function runWithConcurrency<T>(
  items: readonly T[],
  limit: number,
  isAborted: () => boolean,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  if (items.length === 0) return;
  let nextIndex = 0;
  let firstError: unknown = null;
  let hasError = false;

  const workerCount = Math.min(Math.max(1, limit), items.length);
  const runners = Array.from({ length: workerCount }, async () => {
    while (!hasError && !isAborted()) {
      const currentIndex = nextIndex;
      nextIndex += 1;
      if (currentIndex >= items.length) return;
      try {
        await worker(items[currentIndex]!);
      } catch (err) {
        if (!hasError) {
          hasError = true;
          firstError = err;
        }
        return;
      }
    }
  });

  await Promise.all(runners);
  if (hasError && !isAborted()) {
    throw firstError;
  }
}

export interface SyncNowOptions {
  forceRestart?: boolean;
  forceFull?: boolean;
}

export type AuthSyncState = 'idle' | 'syncing' | 'synced' | 'offline' | 'error';

export interface SyncVersionMap {
  matches: Record<string, number>;
  scripts: Record<string, number>;
}

interface PendingSyncQueue {
  deletedMatchIds: string[];
  deletedScriptIds: string[];
}

export interface SyncSummary {
  pulledMatches: number;
  pushedMatches: number;
  pulledScripts: number;
  pushedScripts: number;
  syncedAt: string;
}

export interface AuthSyncSnapshot {
  initialized: boolean;
  loading: boolean;
  authenticated: boolean;
  user: AuthUser | null;
  sessionToken: string | null;
  serverBaseUrl: string;
  capabilities: MobileCapabilitiesResponse | null;
  syncState: AuthSyncState;
  syncProgressText: string | null;
  pendingChangesCount: number;
  trashCount: number;
  lastSyncedAt: string | null;
  lastSyncSummary: SyncSummary | null;
  versionMap: SyncVersionMap;
  recoveryCodes: string[] | null;
  latestRelease: MobileAppLatestResponse | null;
  error: string | null;
  lastError: string | null;
}

export interface AuthSyncStoreOptions {
  database?: MobileDatabaseAdapter;
  secureStore?: MobileSecureStoreAdapter;
  matchStore?: MobileMatchStore;
  settingsStore?: MobileSettingsStore;
  fetchImpl?: typeof fetch;
  defaultServerBaseUrl?: string;
  appPlatform?: MobileAppPlatform;
  appChannel?: string;
  currentVersionCode?: number;
  autoSync?: boolean;
  autoSyncDebounceMs?: number;
  foregroundPullThrottleMs?: number;
  stallWatchdogMs?: number;
}

export interface CheckAppUpdateOptions {
  platform?: MobileAppPlatform;
  channel?: string;
  currentVersionCode?: number;
}

function createEmptyVersionMap(): SyncVersionMap {
  return { matches: {}, scripts: {} };
}

function createEmptyPendingQueue(): PendingSyncQueue {
  return { deletedMatchIds: [], deletedScriptIds: [] };
}

function sanitizeIdList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item === 'string' && item.trim().length > 0) {
      seen.add(item);
    }
  }
  return Array.from(seen);
}

function sanitizePendingQueue(raw: unknown): PendingSyncQueue {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyPendingQueue();
  }
  const obj = raw as { deletedMatchIds?: unknown; deletedScriptIds?: unknown };
  return {
    deletedMatchIds: sanitizeIdList(obj.deletedMatchIds),
    deletedScriptIds: sanitizeIdList(obj.deletedScriptIds),
  };
}

function clonePendingQueue(queue: PendingSyncQueue): PendingSyncQueue {
  return {
    deletedMatchIds: queue.deletedMatchIds.slice(),
    deletedScriptIds: queue.deletedScriptIds.slice(),
  };
}

function sanitizeVersionRecord(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  const out: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      out[key] = Math.floor(value);
    }
  }
  return out;
}

function sanitizeVersionMap(raw: unknown): SyncVersionMap {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return createEmptyVersionMap();
  }
  const obj = raw as { matches?: unknown; scripts?: unknown };
  return {
    matches: sanitizeVersionRecord(obj.matches),
    scripts: sanitizeVersionRecord(obj.scripts),
  };
}

function toTimestampMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function cloneVersionMap(map: SyncVersionMap): SyncVersionMap {
  return {
    matches: { ...map.matches },
    scripts: { ...map.scripts },
  };
}

function sanitizeCachedUser(raw: unknown): AuthUser | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.id !== 'string' ||
    obj.id.trim().length === 0 ||
    typeof obj.handle !== 'string' ||
    obj.handle.trim().length === 0
  ) {
    return null;
  }
  return obj as unknown as AuthUser;
}

function hasUserProfileChanged(
  prev: AuthUser | null,
  next: AuthUser | null,
): boolean {
  if (prev === next) return false;
  if (!prev || !next) return true;
  return (
    prev.id !== next.id ||
    prev.updatedAt !== next.updatedAt ||
    (prev.avatarUrl ?? null) !== (next.avatarUrl ?? null) ||
    (prev.avatarKey ?? null) !== (next.avatarKey ?? null) ||
    prev.displayName !== next.displayName ||
    (prev.folioTitle ?? '') !== (next.folioTitle ?? '') ||
    (prev.bio ?? '') !== (next.bio ?? '') ||
    (prev.email ?? null) !== (next.email ?? null) ||
    prev.profileVisibility !== next.profileVisibility ||
    Boolean(prev.showStatsOnProfile) !== Boolean(next.showStatsOnProfile) ||
    prev.statsOptIn !== next.statsOptIn ||
    prev.usedMediaBytes !== next.usedMediaBytes ||
    prev.recoveryCodesRemaining !== next.recoveryCodesRemaining ||
    prev.groupName !== next.groupName ||
    (prev.groupBadge?.label ?? null) !== (next.groupBadge?.label ?? null)
  );
}

function isTimeoutApiError(err: unknown): boolean {
  return (
    err instanceof MobileApiError &&
    (err.status === 408 || err.code === 'REQUEST_TIMEOUT')
  );
}

/**
 * Reactive mobile account authentication, automatic bidirectional cloud sync,
 * and app update store.
 * Persists `versionMap`, `lastSyncedAt`, and pending deletion queue in `mobileDatabase`,
 * while keeping `sessionToken` isolated in `mobileSecureStore`.
 */
export class AuthSyncStore {
  private readonly database: MobileDatabaseAdapter;
  private readonly secureStore: MobileSecureStoreAdapter;
  private readonly defaultMatchStore: MobileMatchStore;
  private readonly settingsStore: MobileSettingsStore;
  private readonly fetchImpl?: typeof fetch;
  private readonly defaultServerBaseUrl: string;
  private readonly appPlatform: MobileAppPlatform;
  private readonly appChannel: string;
  private readonly currentVersionCode?: number;
  private autoSync: boolean;
  private readonly autoSyncDebounceMs: number;
  private readonly foregroundPullThrottleMs: number;
  private readonly stallWatchdogMs: number;

  private readonly listeners = new Set<() => void>();
  private readonly dirtyLocalKeys = new Set<string>();
  private readonly keyMutationSeq = new Map<string, number>();
  private readonly unsubscribeMutation: (() => void) | null = null;
  private mutationSeq = 0;
  private authEpoch = 0;
  private syncRunId = 0;
  private serverCursor: string | null = null;
  private preferencesVersion: number | null = null;
  private lastCloudAppSettings: Record<string, unknown> = {};
  private pendingQueue: PendingSyncQueue = createEmptyPendingQueue();
  private initPromise: Promise<AuthSyncSnapshot> | null = null;
  private syncPromise: Promise<SyncSummary | null> | null = null;
  private activeSyncAbortController: AbortController | null = null;
  private activeSyncCancelResolver: (() => void) | null = null;
  private syncLastProgressMs = 0;
  private stallWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private retriggerAfterSync = false;
  private lastAutoSyncCompletedMs = 0;

  private snapshot: AuthSyncSnapshot;

  constructor(options: AuthSyncStoreOptions = {}) {
    this.database = options.database ?? mobileDatabase;
    this.secureStore = options.secureStore ?? mobileSecureStore;
    this.defaultMatchStore = options.matchStore ?? mobileMatchStore;
    this.settingsStore = options.settingsStore ?? mobileSettingsStore;
    this.fetchImpl = options.fetchImpl;
    this.defaultServerBaseUrl =
      options.defaultServerBaseUrl !== undefined
        ? normalizeServerBaseUrl(options.defaultServerBaseUrl)
        : resolveDefaultServerBaseUrl();
    this.appPlatform = options.appPlatform ?? 'android';
    this.appChannel = options.appChannel ?? 'stable';
    this.currentVersionCode = options.currentVersionCode;
    this.autoSync = options.autoSync ?? true;
    this.autoSyncDebounceMs =
      options.autoSyncDebounceMs ?? DEFAULT_AUTO_SYNC_DEBOUNCE_MS;
    this.foregroundPullThrottleMs =
      options.foregroundPullThrottleMs ?? DEFAULT_FOREGROUND_PULL_THROTTLE_MS;
    this.stallWatchdogMs =
      options.stallWatchdogMs !== undefined && options.stallWatchdogMs > 0
        ? options.stallWatchdogMs
        : SYNC_STALL_WATCHDOG_MS;

    this.snapshot = {
      initialized: false,
      loading: false,
      authenticated: false,
      user: null,
      sessionToken: null,
      serverBaseUrl: this.defaultServerBaseUrl,
      capabilities: null,
      syncState: 'idle',
      syncProgressText: null,
      pendingChangesCount: 0,
      trashCount: 0,
      lastSyncedAt: null,
      lastSyncSummary: null,
      versionMap: createEmptyVersionMap(),
      recoveryCodes: null,
      latestRelease: null,
      error: null,
      lastError: null,
    };

    this.unsubscribeMutation = this.defaultMatchStore.onMutation(
      this.handleLocalMutation,
    );
  }

  private clearStallWatchdog(): void {
    if (this.stallWatchdogTimer !== null) {
      clearTimeout(this.stallWatchdogTimer);
      this.stallWatchdogTimer = null;
    }
  }

  private abortActiveSyncOnly(): void {
    this.syncRunId += 1;
    this.clearStallWatchdog();
    this.syncLastProgressMs = 0;
    const abortController = this.activeSyncAbortController;
    this.activeSyncAbortController = null;
    const cancelResolver = this.activeSyncCancelResolver;
    this.activeSyncCancelResolver = null;
    this.syncPromise = null;

    if (abortController) {
      try {
        abortController.abort();
      } catch {
        // Ignore abort errors on already-settled controllers.
      }
    }
    if (cancelResolver) {
      cancelResolver();
    }
  }

  private abortActiveSyncAndBumpEpoch(): number {
    this.authEpoch += 1;
    this.clearDebounceTimer();
    this.retriggerAfterSync = false;
    this.abortActiveSyncOnly();
    this.initPromise = null;
    return this.authEpoch;
  }

  private async clearSyncTrackingState(): Promise<SyncVersionMap> {
    this.clearDebounceTimer();
    this.retriggerAfterSync = false;
    this.dirtyLocalKeys.clear();
    this.keyMutationSeq.clear();
    this.pendingQueue = createEmptyPendingQueue();
    this.serverCursor = null;
    this.preferencesVersion = null;
    this.lastCloudAppSettings = {};
    this.lastAutoSyncCompletedMs = 0;

    const emptyVersions = createEmptyVersionMap();
    await Promise.all([
      this.database.setPreference(VERSION_MAP_PREF_KEY, emptyVersions),
      this.database.setPreference(LAST_SYNCED_AT_PREF_KEY, null),
      this.database.setPreference(SYNC_CURSOR_PREF_KEY, null),
      this.database.setPreference(
        PENDING_SYNC_PREF_KEY,
        createEmptyPendingQueue(),
      ),
    ]).catch(() => {
      // Keep reset intact even if secondary preference cleanup fails.
    });
    return emptyVersions;
  }

  private async clearSessionAndSyncState(): Promise<SyncVersionMap> {
    await this.secureStore.deleteSecret(SESSION_TOKEN_SECRET_KEY);
    await this.database
      .setPreference(CACHED_USER_PREF_KEY, null)
      .catch(() => {
        // Keep session reset intact even if cached user cleanup fails.
      });
    return this.clearSyncTrackingState();
  }

  private computePendingChangesCount(): number {
    return (
      this.pendingQueue.deletedMatchIds.length +
      this.pendingQueue.deletedScriptIds.length +
      this.dirtyLocalKeys.size
    );
  }

  private persistPendingQueue(): void {
    void this.database
      .setPreference(
        PENDING_SYNC_PREF_KEY,
        clonePendingQueue(this.pendingQueue),
      )
      .catch((err: unknown) => {
        const detail =
          err instanceof Error && err.message.trim().length > 0
            ? err.message.trim()
            : '本地存储写入异常';
        this.emit({
          lastError: `待同步记录保存失败：${detail}`,
        });
      });
  }

  private clearDebounceTimer(): void {
    if (this.debounceTimer !== null) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

  private scheduleDebouncedSync(): void {
    if (!this.autoSync) return;
    if (!this.snapshot.authenticated || !this.snapshot.sessionToken) return;
    this.clearDebounceTimer();
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.triggerBackgroundSync();
    }, this.autoSyncDebounceMs);
  }

  private handleLocalMutation = (mutation: MobileMatchStoreMutation): void => {
    if (mutation.origin === 'remote') return;
    const activeAuth =
      (this.snapshot.authenticated && Boolean(this.snapshot.sessionToken)) ||
      Boolean(this.syncPromise);

    switch (mutation.kind) {
      case 'match-saved': {
        if (isSampleMatch(mutation.match)) {
          return;
        }
        const key = `match:${mutation.id}`;
        this.mutationSeq += 1;
        this.keyMutationSeq.set(key, this.mutationSeq);
        if (!activeAuth) return;
        const hadDeleted = this.pendingQueue.deletedMatchIds.includes(
          mutation.id,
        );
        if (hadDeleted) {
          this.pendingQueue.deletedMatchIds =
            this.pendingQueue.deletedMatchIds.filter(
              (id) => id !== mutation.id,
            );
          this.persistPendingQueue();
        }
        this.dirtyLocalKeys.add(key);
        if (this.syncPromise) {
          this.retriggerAfterSync = true;
        }
        this.emit({ pendingChangesCount: this.computePendingChangesCount() });
        if (this.autoSync) {
          this.scheduleDebouncedSync();
        }
        return;
      }
      case 'match-deleted': {
        const key = `match:${mutation.id}`;
        this.mutationSeq += 1;
        this.keyMutationSeq.set(key, this.mutationSeq);
        if (!activeAuth) return;
        const isTrackedOnCloud = Object.prototype.hasOwnProperty.call(
          this.snapshot.versionMap.matches,
          mutation.id,
        );
        if (
          PREVIEW_SEED_MATCH_UPDATED_AT.has(mutation.id) &&
          !isTrackedOnCloud
        ) {
          return;
        }
        this.dirtyLocalKeys.delete(key);
        if (!this.pendingQueue.deletedMatchIds.includes(mutation.id)) {
          this.pendingQueue.deletedMatchIds = [
            ...this.pendingQueue.deletedMatchIds,
            mutation.id,
          ];
          this.persistPendingQueue();
        }
        if (this.syncPromise) {
          this.retriggerAfterSync = true;
        }
        this.emit({ pendingChangesCount: this.computePendingChangesCount() });
        if (this.autoSync) {
          this.scheduleDebouncedSync();
        }
        return;
      }
      case 'script-saved': {
        const key = `script:${mutation.id}`;
        this.mutationSeq += 1;
        this.keyMutationSeq.set(key, this.mutationSeq);
        if (!activeAuth) return;
        const hadDeleted = this.pendingQueue.deletedScriptIds.includes(
          mutation.id,
        );
        if (hadDeleted) {
          this.pendingQueue.deletedScriptIds =
            this.pendingQueue.deletedScriptIds.filter(
              (id) => id !== mutation.id,
            );
          this.persistPendingQueue();
        }
        this.dirtyLocalKeys.add(key);
        if (this.syncPromise) {
          this.retriggerAfterSync = true;
        }
        this.emit({ pendingChangesCount: this.computePendingChangesCount() });
        if (this.autoSync) {
          this.scheduleDebouncedSync();
        }
        return;
      }
      case 'script-deleted': {
        const key = `script:${mutation.id}`;
        this.mutationSeq += 1;
        this.keyMutationSeq.set(key, this.mutationSeq);
        if (!activeAuth) return;
        this.dirtyLocalKeys.delete(key);
        if (!this.pendingQueue.deletedScriptIds.includes(mutation.id)) {
          this.pendingQueue.deletedScriptIds = [
            ...this.pendingQueue.deletedScriptIds,
            mutation.id,
          ];
          this.persistPendingQueue();
        }
        if (this.syncPromise) {
          this.retriggerAfterSync = true;
        }
        this.emit({ pendingChangesCount: this.computePendingChangesCount() });
        if (this.autoSync) {
          this.scheduleDebouncedSync();
        }
        return;
      }
    }
  };

  /** Safe fire-and-forget wrapper around `syncNow()` that never throws unhandled rejections. */
  triggerBackgroundSync = (): Promise<SyncSummary | null> => {
    if (!this.snapshot.authenticated || !this.snapshot.sessionToken) {
      return Promise.resolve(null);
    }
    if (this.syncPromise) {
      this.retriggerAfterSync = true;
      return this.syncPromise;
    }
    return this.syncNow(this.defaultMatchStore).catch(() => null);
  };

  /** Pull/push on app foreground return with throttling. */
  syncOnForeground = (): Promise<SyncSummary | null> => {
    if (
      !this.autoSync ||
      !this.snapshot.authenticated ||
      !this.snapshot.sessionToken ||
      this.syncPromise
    ) {
      return Promise.resolve(null);
    }
    if (
      Date.now() - this.lastAutoSyncCompletedMs <
      this.foregroundPullThrottleMs
    ) {
      return Promise.resolve(null);
    }
    return this.triggerBackgroundSync();
  };

  /** Trigger immediate sync when network connectivity returns (bypasses foreground throttle). */
  syncOnReconnect = (): Promise<SyncSummary | null> => {
    if (
      !this.autoSync ||
      !this.snapshot.authenticated ||
      !this.snapshot.sessionToken ||
      this.syncPromise
    ) {
      return Promise.resolve(null);
    }
    return this.triggerBackgroundSync();
  };

  /** Toggle automatic background sync at runtime (synced with mobile settings). */
  setAutoSyncEnabled = (enabled: boolean): void => {
    this.autoSync = Boolean(enabled);
    if (!this.autoSync) {
      this.clearDebounceTimer();
      this.retriggerAfterSync = false;
    }
  };

  /** Abort any active or hung sync run cleanly and return to idle state. */
  cancelSync = (): void => {
    if (!this.syncPromise && this.snapshot.syncState !== 'syncing') {
      return;
    }
    this.retriggerAfterSync = false;
    this.abortActiveSyncOnly();
    this.emit({
      syncState: 'idle',
      syncProgressText: null,
      error: null,
      lastError: null,
    });
  };

  /** Clean up store listeners and pending debounce timers. */
  dispose = (): void => {
    this.clearDebounceTimer();
    this.clearStallWatchdog();
    this.unsubscribeMutation?.();
  };

  getSnapshot = (): AuthSyncSnapshot => {
    return this.snapshot;
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private emit(patch: Partial<AuthSyncSnapshot>): void {
    const nextPatch: Partial<AuthSyncSnapshot> = { ...patch };
    if ('lastError' in nextPatch && !('error' in nextPatch)) {
      nextPatch.error = nextPatch.lastError ?? null;
    } else if ('error' in nextPatch && !('lastError' in nextPatch)) {
      nextPatch.lastError = nextPatch.error ?? null;
    }
    this.snapshot = { ...this.snapshot, ...nextPatch };
    for (const listener of this.listeners) {
      listener();
    }
  }

  private getRequestOptions(signal?: AbortSignal): {
    fetchImpl?: typeof fetch;
    signal?: AbortSignal;
  } {
    return {
      ...(this.fetchImpl ? { fetchImpl: this.fetchImpl } : {}),
      ...(signal ? { signal } : {}),
    };
  }

  /**
   * Hydrate persisted configuration & secure Bearer token, then probe server capabilities
   * and validate the active session. Network / 5xx / 408 cold-start errors degrade gracefully
   * to `offline` while retaining cached authenticated identity when a session token exists.
   */
  initialize = async (): Promise<AuthSyncSnapshot> => {
    if (this.initPromise) {
      return this.initPromise;
    }

    const initEpoch = this.authEpoch;
    this.emit({ loading: true, error: null });

    let myInitPromise: Promise<AuthSyncSnapshot> | null = null;
    myInitPromise = (async () => {
      try {
        const [
          storedVersionMap,
          storedLastSyncedAt,
          storedServerCursor,
          storedPendingQueue,
          storedCachedUser,
          storedToken,
        ] = await Promise.all([
          this.database.getPreference<SyncVersionMap>(VERSION_MAP_PREF_KEY),
          this.database.getPreference<string>(LAST_SYNCED_AT_PREF_KEY),
          this.database.getPreference<string>(SYNC_CURSOR_PREF_KEY),
          this.database.getPreference<PendingSyncQueue>(PENDING_SYNC_PREF_KEY),
          this.database.getPreference<AuthUser>(CACHED_USER_PREF_KEY),
          this.secureStore.getSecret(SESSION_TOKEN_SECRET_KEY),
        ]);

        if (initEpoch !== this.authEpoch) {
          return this.snapshot;
        }

        const serverBaseUrl = this.defaultServerBaseUrl;
        const versionMap = sanitizeVersionMap(storedVersionMap);
        const lastSyncedAt =
          typeof storedLastSyncedAt === 'string' && storedLastSyncedAt.trim().length > 0
            ? storedLastSyncedAt
            : null;
        this.serverCursor =
          typeof storedServerCursor === 'string' && storedServerCursor.trim().length > 0
            ? storedServerCursor.trim()
            : null;
        this.pendingQueue = sanitizePendingQueue(storedPendingQueue);
        const token =
          typeof storedToken === 'string' && storedToken.trim().length > 0
            ? storedToken.trim()
            : null;
        const cachedUser = token ? sanitizeCachedUser(storedCachedUser) : null;

        this.emit({
          serverBaseUrl,
          versionMap,
          lastSyncedAt,
          pendingChangesCount: this.computePendingChangesCount(),
          sessionToken: token,
        });

        try {
          const capabilities = await fetchCapabilities(
            serverBaseUrl,
            token,
            this.getRequestOptions(),
          );
          if (initEpoch !== this.authEpoch) {
            return this.snapshot;
          }

          let authenticated = false;
          let user: AuthUser | null = null;
          let nextToken = token;

          if (typeof capabilities.authenticated === 'boolean') {
            authenticated = capabilities.authenticated && Boolean(capabilities.user);
            user = authenticated ? (capabilities.user ?? null) : null;
          } else if (token) {
            const me = await fetchAuthMe(
              serverBaseUrl,
              token,
              this.getRequestOptions(),
            );
            if (initEpoch !== this.authEpoch) {
              return this.snapshot;
            }
            authenticated = me.authenticated && Boolean(me.user);
            user = authenticated ? me.user : null;
          }

          let sessionExpiredError: string | null = null;
          let nextVersionMap = versionMap;
          let nextLastSyncedAt = lastSyncedAt;
          if (token && !authenticated) {
            nextVersionMap = await this.clearSessionAndSyncState();
            if (initEpoch !== this.authEpoch) {
              return this.snapshot;
            }
            nextToken = null;
            nextLastSyncedAt = null;
            sessionExpiredError = '登录状态已失效，请重新登录';
          } else if (authenticated && user) {
            await this.database
              .setPreference(CACHED_USER_PREF_KEY, user)
              .catch(() => {
                // Best-effort cached user persistence.
              });
            if (initEpoch !== this.authEpoch) {
              return this.snapshot;
            }
          }

          this.emit({
            initialized: true,
            loading: false,
            capabilities,
            authenticated,
            user,
            sessionToken: nextToken,
            versionMap: nextVersionMap,
            lastSyncedAt: nextLastSyncedAt,
            pendingChangesCount: this.computePendingChangesCount(),
            syncState: this.snapshot.syncState === 'offline' ? 'idle' : this.snapshot.syncState,
            error: sessionExpiredError,
            lastError: sessionExpiredError,
          });

          if (this.autoSync && authenticated && nextToken) {
            void this.triggerBackgroundSync();
          }
        } catch (err) {
          if (initEpoch !== this.authEpoch) {
            return this.snapshot;
          }
          if (err instanceof MobileApiError) {
            if (err.status === 401 && token) {
              const emptyVersions = await this.clearSessionAndSyncState();
              if (initEpoch !== this.authEpoch) {
                return this.snapshot;
              }
              const expiredMsg = '登录状态已失效，请重新登录';
              this.emit({
                initialized: true,
                loading: false,
                authenticated: false,
                user: null,
                sessionToken: null,
                recoveryCodes: null,
                versionMap: emptyVersions,
                lastSyncedAt: null,
                lastSyncSummary: null,
                pendingChangesCount: 0,
                syncState: 'idle',
                error: expiredMsg,
                lastError: expiredMsg,
              });
            } else if (
              isTimeoutApiError(err) ||
              (err.status >= 500 && Boolean(token && cachedUser))
            ) {
              const offlineMsg =
                err.message.trim().length > 0
                  ? `云端服务暂不可用，已切换为离线模式（${err.message.trim()}）`
                  : '云端服务暂不可用，已切换为离线模式';
              this.emit({
                initialized: true,
                loading: false,
                authenticated: Boolean(token && cachedUser),
                user: token ? cachedUser : null,
                sessionToken: token,
                syncState: 'offline',
                error: offlineMsg,
                lastError: offlineMsg,
              });
            } else {
              this.emit({
                initialized: true,
                loading: false,
                syncState: 'error',
                error: err.message,
                lastError: err.message,
              });
            }
          } else {
            const offlineMsg =
              err instanceof Error && err.message.trim().length > 0
                ? `网络连接不可用，已切换为离线模式（${err.message.trim()}）`
                : '网络连接不可用，已切换为离线模式';
            this.emit({
              initialized: true,
              loading: false,
              authenticated: Boolean(token && cachedUser),
              user: token ? cachedUser : null,
              sessionToken: token,
              syncState: 'offline',
              error: offlineMsg,
              lastError: offlineMsg,
            });
          }
        }

        return this.snapshot;
      } finally {
        if (this.initPromise === myInitPromise) {
          this.initPromise = null;
        }
      }
    })();

    this.initPromise = myInitPromise;
    return myInitPromise;
  };

  /** Sign in with handle/email + password and persist returned Bearer token in secure storage. */
  login = async (identifier: string, password: string): Promise<AuthUser> => {
    const previousUserId = this.snapshot.user?.id ?? null;
    const opEpoch = this.abortActiveSyncAndBumpEpoch();
    this.emit({ loading: true, syncProgressText: null, error: null });
    try {
      const res = await loginAccount(
        this.snapshot.serverBaseUrl,
        { identifier, password },
        this.getRequestOptions(),
      );
      if (opEpoch !== this.authEpoch) {
        return res.user;
      }
      const switchedAccount = previousUserId !== res.user.id;
      let nextVersionMap = this.snapshot.versionMap;
      let nextLastSyncedAt = this.snapshot.lastSyncedAt;
      let nextLastSyncSummary = this.snapshot.lastSyncSummary;
      if (switchedAccount) {
        nextVersionMap = await this.clearSyncTrackingState();
        if (opEpoch !== this.authEpoch) {
          return res.user;
        }
        nextLastSyncedAt = null;
        nextLastSyncSummary = null;
      }
      const token =
        typeof res.sessionToken === 'string' && res.sessionToken.trim().length > 0
          ? res.sessionToken.trim()
          : null;
      if (token) {
        await this.secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, token);
      }
      await this.database
        .setPreference(CACHED_USER_PREF_KEY, res.user)
        .catch(() => {
          // Best-effort cached user persistence.
        });
      if (opEpoch !== this.authEpoch) {
        return res.user;
      }
      this.emit({
        initialized: true,
        loading: false,
        authenticated: true,
        user: res.user,
        sessionToken: token,
        versionMap: nextVersionMap,
        lastSyncedAt: nextLastSyncedAt,
        lastSyncSummary: nextLastSyncSummary,
        pendingChangesCount: this.computePendingChangesCount(),
        ...(switchedAccount ? { trashCount: 0 } : {}),
        syncState: 'idle',
        syncProgressText: null,
        error: null,
      });
      if (this.autoSync && token) {
        void this.triggerBackgroundSync();
      }
      return res.user;
    } catch (err) {
      if (opEpoch !== this.authEpoch) {
        throw err;
      }
      const message =
        err instanceof Error ? err.message : '登录失败，请检查账号和密码';
      this.emit({ loading: false, syncProgressText: null, error: message });
      throw err;
    }
  };

  /** Register a new account, store returned Bearer token securely, and keep recovery codes in memory until cleared. */
  register = async (
    input: RegisterAccountInput,
  ): Promise<{ user: AuthUser; recoveryCodes: string[] }> => {
    const previousUserId = this.snapshot.user?.id ?? null;
    const opEpoch = this.abortActiveSyncAndBumpEpoch();
    this.emit({ loading: true, syncProgressText: null, error: null });
    try {
      const res = await registerAccount(
        this.snapshot.serverBaseUrl,
        input,
        this.getRequestOptions(),
      );
      const recoveryCodes = Array.isArray(res.recoveryCodes)
        ? res.recoveryCodes.slice()
        : [];
      if (opEpoch !== this.authEpoch) {
        return { user: res.user, recoveryCodes };
      }
      const switchedAccount = previousUserId !== res.user.id;
      let nextVersionMap = this.snapshot.versionMap;
      let nextLastSyncedAt = this.snapshot.lastSyncedAt;
      let nextLastSyncSummary = this.snapshot.lastSyncSummary;
      if (switchedAccount) {
        nextVersionMap = await this.clearSyncTrackingState();
        if (opEpoch !== this.authEpoch) {
          return { user: res.user, recoveryCodes };
        }
        nextLastSyncedAt = null;
        nextLastSyncSummary = null;
      }
      const token =
        typeof res.sessionToken === 'string' && res.sessionToken.trim().length > 0
          ? res.sessionToken.trim()
          : null;
      if (token) {
        await this.secureStore.setSecret(SESSION_TOKEN_SECRET_KEY, token);
      }
      await this.database
        .setPreference(CACHED_USER_PREF_KEY, res.user)
        .catch(() => {
          // Best-effort cached user persistence.
        });
      if (opEpoch !== this.authEpoch) {
        return { user: res.user, recoveryCodes };
      }
      this.emit({
        initialized: true,
        loading: false,
        authenticated: true,
        user: res.user,
        sessionToken: token,
        recoveryCodes,
        versionMap: nextVersionMap,
        lastSyncedAt: nextLastSyncedAt,
        lastSyncSummary: nextLastSyncSummary,
        pendingChangesCount: this.computePendingChangesCount(),
        ...(switchedAccount ? { trashCount: 0 } : {}),
        syncState: 'idle',
        syncProgressText: null,
        error: null,
      });
      if (this.autoSync && token) {
        void this.triggerBackgroundSync();
      }
      return { user: res.user, recoveryCodes };
    } catch (err) {
      if (opEpoch !== this.authEpoch) {
        throw err;
      }
      const message =
        err instanceof Error ? err.message : '注册失败，请稍后重试';
      this.emit({ loading: false, syncProgressText: null, error: message });
      throw err;
    }
  };

  /** Sign out on server (best-effort) and always clear local Bearer credentials and sync cursor state. */
  logout = async (): Promise<void> => {
    const token = this.snapshot.sessionToken;
    const baseUrl = this.snapshot.serverBaseUrl;
    const opEpoch = this.abortActiveSyncAndBumpEpoch();
    this.dirtyLocalKeys.clear();
    this.keyMutationSeq.clear();
    this.pendingQueue = createEmptyPendingQueue();
    this.serverCursor = null;
    this.preferencesVersion = null;
    this.lastCloudAppSettings = {};
    this.lastAutoSyncCompletedMs = 0;
    this.emit({ loading: true, syncProgressText: null, error: null });

    if (token) {
      try {
        await logoutAccount(baseUrl, token, this.getRequestOptions());
      } catch {
        // Always allow offline/local logout even if server is unreachable.
      }
    }

    if (opEpoch !== this.authEpoch) {
      return;
    }

    const emptyVersions = await this.clearSessionAndSyncState();
    if (opEpoch !== this.authEpoch) {
      return;
    }

    this.emit({
      loading: false,
      authenticated: false,
      user: null,
      sessionToken: null,
      recoveryCodes: null,
      versionMap: emptyVersions,
      lastSyncedAt: null,
      lastSyncSummary: null,
      pendingChangesCount: 0,
      trashCount: 0,
      syncState: 'idle',
      syncProgressText: null,
      error: null,
    });
  };

  /** Clear in-memory one-time recovery codes after the user has saved them. */
  clearRecoveryCodes = (): void => {
    if (this.snapshot.recoveryCodes !== null) {
      this.emit({ recoveryCodes: null });
    }
  };

  /**
   * Immediately update the cached authenticated `AuthUser` in memory and persist
   * it to local storage so profile/avatar/statsOptIn changes reflect across all screens.
   */
  updateCachedUser = async (user: AuthUser): Promise<void> => {
    this.emit({ user });
    await this.database
      .setPreference(CACHED_USER_PREF_KEY, user)
      .catch(() => {
        // Best-effort cached user persistence.
      });
  };

  /**
   * Refresh the authenticated user profile from `GET /api/auth/me`.
   * Updates snapshot and persists `CACHED_USER_PREF_KEY` whenever profile fields changed.
   * Clears local session state on `authenticated: false` or HTTP 401.
   */
  refreshProfile = async (): Promise<AuthUser | null> => {
    const token = this.snapshot.sessionToken;
    if (!token || !this.snapshot.authenticated) {
      return null;
    }

    const opEpoch = this.authEpoch;
    const baseUrl = this.snapshot.serverBaseUrl;
    try {
      const me = await fetchAuthMe(baseUrl, token, this.getRequestOptions());
      if (opEpoch !== this.authEpoch) {
        return this.snapshot.user;
      }

      if (!me.authenticated || !me.user) {
        const emptyVersions = await this.clearSessionAndSyncState();
        if (opEpoch !== this.authEpoch) {
          return null;
        }
        const expiredMsg = '登录状态已失效，请重新登录';
        this.emit({
          authenticated: false,
          user: null,
          sessionToken: null,
          recoveryCodes: null,
          versionMap: emptyVersions,
          lastSyncedAt: null,
          lastSyncSummary: null,
          pendingChangesCount: 0,
          trashCount: 0,
          syncState: 'idle',
          syncProgressText: null,
          error: expiredMsg,
          lastError: expiredMsg,
        });
        return null;
      }

      if (hasUserProfileChanged(this.snapshot.user, me.user)) {
        this.emit({ user: me.user });
        await this.database
          .setPreference(CACHED_USER_PREF_KEY, me.user)
          .catch(() => {
            // Best-effort cached user persistence.
          });
      }
      return me.user;
    } catch (err) {
      if (opEpoch !== this.authEpoch) {
        return this.snapshot.user;
      }
      if (err instanceof MobileApiError && err.status === 401) {
        const emptyVersions = await this.clearSessionAndSyncState();
        if (opEpoch !== this.authEpoch) {
          return null;
        }
        const expiredMsg = '登录状态已失效，请重新登录';
        this.emit({
          authenticated: false,
          user: null,
          sessionToken: null,
          recoveryCodes: null,
          versionMap: emptyVersions,
          lastSyncedAt: null,
          lastSyncSummary: null,
          pendingChangesCount: 0,
          trashCount: 0,
          syncState: 'idle',
          syncProgressText: null,
          error: expiredMsg,
          lastError: expiredMsg,
        });
        return null;
      }
      return this.snapshot.user;
    }
  };

  /** Update the surfaced 30-day cloud trash item count (e.g. after restore/purge/empty). */
  setTrashCount = (count: number): void => {
    const safe = Number.isFinite(count) ? Math.max(0, Math.floor(count)) : 0;
    if (this.snapshot.trashCount !== safe) {
      this.emit({ trashCount: safe });
    }
  };

  /**
   * Push a partial mobile settings update to `PUT /api/sync/preferences`.
   * Safely no-ops (returns `false`) when signed out, offline, or on network errors.
   */
  pushPreferences = async (
    appSettingsPatch: Partial<MobileSettings> | Record<string, unknown>,
  ): Promise<boolean> => {
    if (
      !this.snapshot.authenticated ||
      !this.snapshot.sessionToken ||
      this.snapshot.syncState === 'offline'
    ) {
      return false;
    }

    const mappedCurrent = mapMobileSettingsToCloudAppSettings(
      this.settingsStore.getSnapshot(),
    );
    const mappedPatch = mapMobileSettingsToCloudAppSettings(
      appSettingsPatch as Partial<MobileSettings>,
    );
    const extraSafePatch: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(appSettingsPatch)) {
      if (v === undefined) continue;
      if (!Object.prototype.hasOwnProperty.call(mappedPatch, k)) {
        extraSafePatch[k] = v;
      }
    }

    const mergedAppSettings: Record<string, unknown> = {
      ...this.lastCloudAppSettings,
      ...mappedCurrent,
      ...extraSafePatch,
      ...mappedPatch,
    };

    const payload: CloudPreferencesPayload = {
      appSettings: mergedAppSettings as CloudPreferencesPayload['appSettings'],
    };

    try {
      const res = await upsertSyncPreferences(
        this.snapshot.serverBaseUrl,
        this.snapshot.sessionToken,
        payload,
        this.preferencesVersion,
        true,
        this.getRequestOptions(),
      );
      this.preferencesVersion = res.version;
      this.lastCloudAppSettings = mergedAppSettings;
      return true;
    } catch {
      return false;
    }
  };

  /** Check for native APK / iOS release updates from `/api/app/latest`. */
  checkAppUpdate = async (
    options?: CheckAppUpdateOptions,
  ): Promise<MobileAppLatestResponse | null> => {
    const platform = options?.platform ?? this.appPlatform;
    const channel = options?.channel ?? this.appChannel;
    const currentVersionCode =
      options?.currentVersionCode ?? this.currentVersionCode;

    try {
      const latestRelease = await fetchLatestAppRelease(
        this.snapshot.serverBaseUrl,
        platform,
        channel,
        currentVersionCode,
        this.getRequestOptions(),
      );
      this.emit({ latestRelease, error: null });
      return latestRelease;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : '检查应用更新失败';
      this.emit({ error: message });
      return null;
    }
  };

  /**
   * Perform safe bidirectional cloud sync against `matchStore`:
   * 1. Pull non-deleted cloud matches/scripts (hydrating deduplicated `scriptSnapshots`),
   *    using incremental `?since=` cursor when already seeded locally so untouched SQLite
   *    matches are skipped on subsequent syncs.
   * 2. Push non-sample local matches and custom scripts with bounded concurrency (pool size 4),
   *    resolving HTTP 409 conflicts by timestamp.
   * 3. Never automatically deletes existing local matches. Supports `forceRestart`,
   *    `forceFull`, `cancelSync()`, and a stall watchdog to recover cleanly from hung runs.
   */
  syncNow = async (
    matchStore: MobileMatchStore = this.defaultMatchStore,
    options?: SyncNowOptions,
  ): Promise<SyncSummary | null> => {
    const watchdogElapsed =
      this.syncPromise !== null &&
      this.syncLastProgressMs > 0 &&
      Date.now() - this.syncLastProgressMs >= this.stallWatchdogMs;

    if (this.syncPromise) {
      if (options?.forceRestart || watchdogElapsed) {
        this.abortActiveSyncOnly();
      } else {
        return this.syncPromise;
      }
    }

    const token = this.snapshot.sessionToken;
    if (!token) {
      const err = new MobileApiError(401, '请先登录云端账号后再同步');
      this.emit({ error: err.message });
      throw err;
    }

    const baseUrl = this.snapshot.serverBaseUrl;
    const syncEpoch = this.authEpoch;
    const mySyncRunId = (this.syncRunId += 1);
    const isStaleRun = (): boolean =>
      syncEpoch !== this.authEpoch || mySyncRunId !== this.syncRunId;

    const syncAbortController = new AbortController();
    this.activeSyncAbortController = syncAbortController;
    const reqOpts = this.getRequestOptions(syncAbortController.signal);
    const nextVersionMap = cloneVersionMap(this.snapshot.versionMap);
    const syncStartSeq = this.mutationSeq;
    const dirtySnapshotSeqs = new Map<string, number>();
    for (const key of this.dirtyLocalKeys) {
      dirtySnapshotSeqs.set(key, this.keyMutationSeq.get(key) ?? 0);
    }

    const unsubscribeExtraMutation =
      matchStore !== this.defaultMatchStore
        ? matchStore.onMutation(this.handleLocalMutation)
        : null;

    let resolveCancelled: ((value: null) => void) | null = null;
    const cancelRacePromise = new Promise<null>((resolve) => {
      resolveCancelled = resolve;
    });
    this.activeSyncCancelResolver = () => {
      const fn = resolveCancelled;
      resolveCancelled = null;
      fn?.(null);
    };

    const armWatchdog = (): void => {
      this.clearStallWatchdog();
      this.syncLastProgressMs = Date.now();
      this.stallWatchdogTimer = setTimeout(() => {
        if (isStaleRun()) return;
        this.abortActiveSyncOnly();
        const stallMsg = '云端同步长时间无响应，已自动中断，请下拉刷新重试';
        this.emit({
          syncState: 'offline',
          syncProgressText: null,
          error: stallMsg,
          lastError: stallMsg,
        });
      }, this.stallWatchdogMs);
    };

    const reportProgress = (text: string): void => {
      if (isStaleRun()) return;
      armWatchdog();
      if (this.snapshot.syncProgressText !== text) {
        this.emit({ syncProgressText: text });
      }
    };

    this.clearDebounceTimer();
    armWatchdog();
    this.emit({
      syncState: 'syncing',
      syncProgressText: '准备同步…',
      error: null,
    });

    let mySyncPromise: Promise<SyncSummary | null> | null = null;
    const innerSyncPromise = (async (): Promise<SyncSummary | null> => {
      let pulledMatches = 0;
      let pushedMatches = 0;
      let pulledScripts = 0;
      let pushedScripts = 0;

      try {
        if (!matchStore.getSnapshot().initialized) {
          await matchStore.ensureSeeded();
          if (isStaleRun()) return null;
        }

        // Hydrate any persisted pending delete queue / cursor if syncNow was called before initialize().
        const [storedQueue, storedCursor] = await Promise.all([
          this.database.getPreference<PendingSyncQueue>(PENDING_SYNC_PREF_KEY),
          this.serverCursor === null
            ? this.database.getPreference<string>(SYNC_CURSOR_PREF_KEY)
            : Promise.resolve(this.serverCursor),
        ]);
        if (isStaleRun()) return null;
        if (
          this.serverCursor === null &&
          typeof storedCursor === 'string' &&
          storedCursor.trim().length > 0
        ) {
          this.serverCursor = storedCursor.trim();
        }
        if (storedQueue) {
          const hydrated = sanitizePendingQueue(storedQueue);
          this.pendingQueue = {
            deletedMatchIds: Array.from(
              new Set([
                ...hydrated.deletedMatchIds,
                ...this.pendingQueue.deletedMatchIds,
              ]),
            ),
            deletedScriptIds: Array.from(
              new Set([
                ...hydrated.deletedScriptIds,
                ...this.pendingQueue.deletedScriptIds,
              ]),
            ),
          };
        }

        // Step 0: Flush queued cloud deletions before pulling bootstrap.
        if (
          this.pendingQueue.deletedMatchIds.length > 0 ||
          this.pendingQueue.deletedScriptIds.length > 0
        ) {
          reportProgress('同步本地删除…');
        }
        for (const id of [...this.pendingQueue.deletedMatchIds]) {
          if (isStaleRun()) return null;
          try {
            await deleteCloudMatch(baseUrl, token, id, reqOpts);
          } catch (err) {
            if (isStaleRun()) return null;
            if (!(err instanceof MobileApiError && err.status === 404)) {
              throw err;
            }
          }
          if (isStaleRun()) return null;
          this.pendingQueue.deletedMatchIds =
            this.pendingQueue.deletedMatchIds.filter((item) => item !== id);
          delete nextVersionMap.matches[id];
        }

        for (const id of [...this.pendingQueue.deletedScriptIds]) {
          if (isStaleRun()) return null;
          try {
            await deleteCloudScript(baseUrl, token, id, reqOpts);
          } catch (err) {
            if (isStaleRun()) return null;
            if (!(err instanceof MobileApiError && err.status === 404)) {
              throw err;
            }
          }
          if (isStaleRun()) return null;
          this.pendingQueue.deletedScriptIds =
            this.pendingQueue.deletedScriptIds.filter((item) => item !== id);
          delete nextVersionMap.scripts[id];
        }

        await this.database.setPreference(
          PENDING_SYNC_PREF_KEY,
          clonePendingQueue(this.pendingQueue),
        );
        if (isStaleRun()) return null;

        const hasTrackedMatches =
          Object.keys(nextVersionMap.matches).length > 0;
        const useIncremental = Boolean(
          this.serverCursor && hasTrackedMatches && !options?.forceFull,
        );
        const sinceParam = useIncremental ? this.serverCursor : undefined;
        const bootstrapTimeoutMs = useIncremental
          ? SYNC_REQUEST_TIMEOUT_MS
          : SYNC_BOOTSTRAP_TIMEOUT_MS;

        reportProgress(useIncremental ? '拉取云端变更…' : '拉取云端数据…');
        const bootstrap = await fetchSyncBootstrap(
          baseUrl,
          token,
          sinceParam,
          {
            ...reqOpts,
            timeoutMs: bootstrapTimeoutMs,
          },
        );
        if (isStaleRun()) return null;
        armWatchdog();
        await yieldToEventLoop();
        if (isStaleRun()) return null;

        // Always refresh user profile on every sync via bootstrap.user or /api/auth/me fallback.
        if (bootstrap.user) {
          if (hasUserProfileChanged(this.snapshot.user, bootstrap.user)) {
            this.emit({ user: bootstrap.user });
            await this.database
              .setPreference(CACHED_USER_PREF_KEY, bootstrap.user)
              .catch(() => {
                // Best-effort cached user persistence.
              });
            if (isStaleRun()) return null;
          }
        } else {
          try {
            const me = await fetchAuthMe(baseUrl, token, reqOpts);
            if (isStaleRun()) return null;
            if (
              me.authenticated &&
              me.user &&
              hasUserProfileChanged(this.snapshot.user, me.user)
            ) {
              this.emit({ user: me.user });
              await this.database
                .setPreference(CACHED_USER_PREF_KEY, me.user)
                .catch(() => {
                  // Best-effort cached user persistence.
                });
              if (isStaleRun()) return null;
            }
          } catch {
            // Older server / transient profile fetch failure must never fail sync.
          }
        }

        const nextTrashCount =
          typeof bootstrap.trashCount === 'number' &&
          Number.isFinite(bootstrap.trashCount)
            ? Math.max(0, Math.floor(bootstrap.trashCount))
            : this.snapshot.trashCount;

        // Hydrate safe subset of cloud preferences.appSettings into mobileSettingsStore.
        const rawBootstrapPrefs = bootstrap.preferences as
          | {
              version?: unknown;
              preferences?: { appSettings?: unknown };
              appSettings?: unknown;
            }
          | null
          | undefined;
        if (
          typeof rawBootstrapPrefs?.version === 'number' &&
          Number.isFinite(rawBootstrapPrefs.version)
        ) {
          this.preferencesVersion = Math.floor(rawBootstrapPrefs.version);
        }
        const rawCloudAppSettings =
          rawBootstrapPrefs?.preferences?.appSettings ??
          rawBootstrapPrefs?.appSettings;
        if (
          rawCloudAppSettings &&
          typeof rawCloudAppSettings === 'object' &&
          !Array.isArray(rawCloudAppSettings)
        ) {
          this.lastCloudAppSettings = {
            ...(rawCloudAppSettings as Record<string, unknown>),
          };
          const mappedSettingsPatch =
            mapCloudAppSettingsToMobilePatch(rawCloudAppSettings);
          if (Object.keys(mappedSettingsPatch).length > 0) {
            await this.settingsStore.update(mappedSettingsPatch).catch(() => {
              // Best-effort preference hydration; never fail sync on settings write.
            });
            if (isStaleRun()) return null;
          }
        }

        const activeCloudMatches = new Map<string, CloudMatchEnvelope>();
        const deletedCloudMatches = new Map<string, CloudMatchEnvelope>();
        const bootstrapMatchIds = new Set<string>();
        for (const env of bootstrap.matches) {
          bootstrapMatchIds.add(env.clientId);
          if (env.deletedAt) {
            deletedCloudMatches.set(env.clientId, env);
            continue;
          }
          if (!env.match) continue;
          activeCloudMatches.set(env.clientId, env);
        }

        const activeCloudScripts = new Map<string, CloudScriptEnvelope>();
        const deletedCloudScripts = new Map<string, CloudScriptEnvelope>();
        const bootstrapScriptIds = new Set<string>();
        for (const env of bootstrap.scripts) {
          bootstrapScriptIds.add(env.clientId);
          if (env.deletedAt) {
            deletedCloudScripts.set(env.clientId, env);
            continue;
          }
          if (!env.script) continue;
          activeCloudScripts.set(env.clientId, env);
        }

        // Load only relevant local matches in incremental mode so 150+ untouched
        // SQLite records are not scanned on every sync.
        const localSummaries = matchStore.getSnapshot().summaries;
        const summariesToRead = useIncremental
          ? localSummaries.filter((summary) => {
              const key = `match:${summary.id}`;
              return (
                this.dirtyLocalKeys.has(key) ||
                dirtySnapshotSeqs.has(key) ||
                bootstrapMatchIds.has(summary.id) ||
                !Object.prototype.hasOwnProperty.call(
                  nextVersionMap.matches,
                  summary.id,
                )
              );
            })
          : localSummaries;

        const localMatchesById = new Map<string, Match>();
        const localMatchReadSeq = new Map<string, number>();
        for (let i = 0; i < summariesToRead.length; i += 1) {
          if (isStaleRun()) return null;
          const summary = summariesToRead[i]!;
          const readSeq = this.keyMutationSeq.get(`match:${summary.id}`) ?? 0;
          const full = await matchStore.readMatchTransient(summary.id);
          if (isStaleRun()) return null;
          if (full) {
            localMatchesById.set(full.id, full);
            localMatchReadSeq.set(full.id, readSeq);
          }
          if (
            (i + 1) % SYNC_READ_CHUNK_SIZE === 0 &&
            i + 1 < summariesToRead.length
          ) {
            if (summariesToRead.length > SYNC_READ_CHUNK_SIZE * 2) {
              reportProgress(`比对本地对局 ${i + 1}/${summariesToRead.length}…`);
            } else {
              armWatchdog();
            }
            await yieldToEventLoop();
          }
        }

        const localScriptsSource = useIncremental
          ? matchStore.getSnapshot().customScripts.filter((script) => {
              const key = `script:${script.id}`;
              return (
                this.dirtyLocalKeys.has(key) ||
                dirtySnapshotSeqs.has(key) ||
                bootstrapScriptIds.has(script.id) ||
                !Object.prototype.hasOwnProperty.call(
                  nextVersionMap.scripts,
                  script.id,
                )
              );
            })
          : await matchStore.listCustomScripts();
        if (isStaleRun()) return null;
        const localScriptsById = new Map<string, SavedCustomScript>();
        const localScriptReadSeq = new Map<string, number>();
        for (const script of localScriptsSource) {
          localScriptsById.set(script.id, script);
          localScriptReadSeq.set(
            script.id,
            this.keyMutationSeq.get(`script:${script.id}`) ?? 0,
          );
        }

        // Step 1: Collect cloud pulls & untouched preview seed deletions and apply in batches.
        const matchesToSave: Match[] = [];
        for (const [clientId, env] of activeCloudMatches) {
          if (this.pendingQueue.deletedMatchIds.includes(clientId)) {
            continue;
          }
          if ((this.keyMutationSeq.get(`match:${clientId}`) ?? 0) > syncStartSeq) {
            continue;
          }
          const cloudMatch = env.match!;
          const localMatch = localMatchesById.get(clientId);
          if (
            !localMatch ||
            toTimestampMs(cloudMatch.updatedAt) > toTimestampMs(localMatch.updatedAt)
          ) {
            matchesToSave.push(cloudMatch);
            localMatchesById.set(clientId, cloudMatch);
            nextVersionMap.matches[clientId] = env.version;
            pulledMatches += 1;
          } else if (
            toTimestampMs(cloudMatch.updatedAt) === toTimestampMs(localMatch.updatedAt)
          ) {
            nextVersionMap.matches[clientId] = env.version;
          }
        }

        // Always prune untouched built-in preview fixtures locally (even if cloud has 0 matches).
        const seedIdsToDelete: string[] = [];
        for (const localMatch of Array.from(localMatchesById.values())) {
          if (
            PREVIEW_SEED_MATCH_UPDATED_AT.get(localMatch.id) ===
              localMatch.updatedAt &&
            isSampleMatch(localMatch) &&
            !activeCloudMatches.has(localMatch.id)
          ) {
            seedIdsToDelete.push(localMatch.id);
            localMatchesById.delete(localMatch.id);
          }
        }

        const scriptsToSave: SavedCustomScript[] = [];
        for (const [clientId, env] of activeCloudScripts) {
          if (this.pendingQueue.deletedScriptIds.includes(clientId)) {
            continue;
          }
          if ((this.keyMutationSeq.get(`script:${clientId}`) ?? 0) > syncStartSeq) {
            continue;
          }
          const cloudScript = env.script!;
          const localScript = localScriptsById.get(clientId);
          if (
            !localScript ||
            toTimestampMs(cloudScript.updatedAt) > toTimestampMs(localScript.updatedAt)
          ) {
            scriptsToSave.push(cloudScript);
            localScriptsById.set(clientId, cloudScript);
            nextVersionMap.scripts[clientId] = env.version;
            pulledScripts += 1;
          } else if (
            toTimestampMs(cloudScript.updatedAt) === toTimestampMs(localScript.updatedAt)
          ) {
            nextVersionMap.scripts[clientId] = env.version;
          }
        }

        if (isStaleRun()) return null;

        const safeMatchesToSave = matchesToSave.filter(
          (m) =>
            !this.pendingQueue.deletedMatchIds.includes(m.id) &&
            (this.keyMutationSeq.get(`match:${m.id}`) ?? 0) <= syncStartSeq,
        );
        const safeScriptsToSave = scriptsToSave.filter(
          (s) =>
            !this.pendingQueue.deletedScriptIds.includes(s.id) &&
            (this.keyMutationSeq.get(`script:${s.id}`) ?? 0) <= syncStartSeq,
        );

        if (
          safeMatchesToSave.length > 0 ||
          seedIdsToDelete.length > 0 ||
          safeScriptsToSave.length > 0
        ) {
          if (safeMatchesToSave.length <= SYNC_WRITE_CHUNK_SIZE) {
            if (safeMatchesToSave.length > 0) {
              reportProgress(
                `写入本地 ${safeMatchesToSave.length}/${safeMatchesToSave.length}…`,
              );
            } else {
              reportProgress('写入本地变更…');
            }
            await matchStore.applyRemoteSyncBatch({
              saveMatches: safeMatchesToSave,
              deleteMatchIds: seedIdsToDelete,
              saveScripts: safeScriptsToSave,
            });
            if (isStaleRun()) return null;
            await yieldToEventLoop();
            if (isStaleRun()) return null;
          } else {
            const totalToWrite = safeMatchesToSave.length;
            for (let offset = 0; offset < totalToWrite; offset += SYNC_WRITE_CHUNK_SIZE) {
              if (isStaleRun()) return null;
              const chunk = safeMatchesToSave.slice(
                offset,
                offset + SYNC_WRITE_CHUNK_SIZE,
              );
              const writtenSoFar = Math.min(offset + chunk.length, totalToWrite);
              reportProgress(`写入本地 ${writtenSoFar}/${totalToWrite}…`);
              await matchStore.applyRemoteSyncBatch({
                saveMatches: chunk,
                ...(offset === 0
                  ? {
                      deleteMatchIds: seedIdsToDelete,
                      saveScripts: safeScriptsToSave,
                    }
                  : {}),
              });
              if (isStaleRun()) return null;
              await yieldToEventLoop();
              if (isStaleRun()) return null;
            }
          }
        }

        // Persist pull cursor & updated version map right after pull/apply succeeds.
        const nextServerCursor =
          typeof bootstrap.serverTime === 'string' &&
          bootstrap.serverTime.trim().length > 0
            ? bootstrap.serverTime.trim()
            : typeof bootstrap.cursor === 'string' &&
                bootstrap.cursor.trim().length > 0
              ? bootstrap.cursor.trim()
              : this.serverCursor;
        if (nextServerCursor) {
          this.serverCursor = nextServerCursor;
          await Promise.all([
            this.database.setPreference(SYNC_CURSOR_PREF_KEY, nextServerCursor),
            this.database.setPreference(VERSION_MAP_PREF_KEY, nextVersionMap),
          ]);
          if (isStaleRun()) return null;
        }

        // Step 2: Collect non-sample local matches & custom scripts to push and upload concurrently.
        const matchesToPush: Match[] = [];
        for (const localMatch of localMatchesById.values()) {
          if (isSampleMatch(localMatch)) continue;
          if (this.pendingQueue.deletedMatchIds.includes(localMatch.id)) continue;

          const cloudEnv = activeCloudMatches.get(localMatch.id);
          const deletedEnv = deletedCloudMatches.get(localMatch.id);

          if (
            !cloudEnv &&
            deletedEnv &&
            toTimestampMs(localMatch.updatedAt) <=
              toTimestampMs(deletedEnv.deletedAt)
          ) {
            continue;
          }

          const shouldPush =
            !cloudEnv ||
            toTimestampMs(localMatch.updatedAt) >
              toTimestampMs(cloudEnv.match?.updatedAt);
          if (shouldPush) {
            matchesToPush.push(localMatch);
          }
        }

        const scriptsToPush: SavedCustomScript[] = [];
        for (const localScript of localScriptsById.values()) {
          if (this.pendingQueue.deletedScriptIds.includes(localScript.id)) continue;

          const cloudEnv = activeCloudScripts.get(localScript.id);
          const deletedEnv = deletedCloudScripts.get(localScript.id);

          if (
            !cloudEnv &&
            deletedEnv &&
            toTimestampMs(localScript.updatedAt) <=
              toTimestampMs(deletedEnv.deletedAt)
          ) {
            continue;
          }

          const shouldPush =
            !cloudEnv ||
            toTimestampMs(localScript.updatedAt) >
              toTimestampMs(cloudEnv.script?.updatedAt);
          if (shouldPush) {
            scriptsToPush.push(localScript);
          }
        }

        type UploadTask =
          | { kind: 'match'; item: Match }
          | { kind: 'script'; item: SavedCustomScript };
        const uploadTasks: UploadTask[] = [
          ...matchesToPush.map((item) => ({ kind: 'match' as const, item })),
          ...scriptsToPush.map((item) => ({ kind: 'script' as const, item })),
        ];

        const totalUploads = uploadTasks.length;
        let completedUploads = 0;
        if (totalUploads > 0) {
          reportProgress(`上传变动 0/${totalUploads}…`);
        }

        await runWithConcurrency(
          uploadTasks,
          SYNC_UPLOAD_CONCURRENCY,
          isStaleRun,
          async (task) => {
            if (isStaleRun()) return;
            if (task.kind === 'match') {
              const localMatch = task.item;
              const cloudEnv = activeCloudMatches.get(localMatch.id);
              const deletedEnv = deletedCloudMatches.get(localMatch.id);
              const baseVersion =
                nextVersionMap.matches[localMatch.id] ??
                cloudEnv?.version ??
                deletedEnv?.version ??
                null;

              try {
                const pushed = await upsertCloudMatch(
                  baseUrl,
                  token,
                  localMatch,
                  baseVersion,
                  false,
                  reqOpts,
                );
                if (isStaleRun()) return;
                nextVersionMap.matches[localMatch.id] = pushed.version;
                pushedMatches += 1;
              } catch (err) {
                if (isStaleRun()) return;
                if (err instanceof MobileSyncConflictError) {
                  const localMs = toTimestampMs(localMatch.updatedAt);
                  const serverMs = err.deletedAt
                    ? Math.max(
                        toTimestampMs(err.deletedAt),
                        toTimestampMs(err.serverUpdatedAt),
                      )
                    : toTimestampMs(
                        err.serverMatch?.updatedAt ?? err.serverUpdatedAt,
                      );
                  const matchKey = `match:${localMatch.id}`;
                  const readSeq =
                    localMatchReadSeq.get(localMatch.id) ?? syncStartSeq;
                  const mutatedMidSync =
                    (this.keyMutationSeq.get(matchKey) ?? 0) > readSeq;

                  if (serverMs > localMs && err.deletedAt) {
                    if (!mutatedMidSync) {
                      await matchStore.deleteMatch(localMatch.id, {
                        origin: 'remote',
                      });
                      if (isStaleRun()) return;
                      localMatchesById.delete(localMatch.id);
                      this.dirtyLocalKeys.delete(matchKey);
                      delete nextVersionMap.matches[localMatch.id];
                    }
                  } else if (serverMs > localMs && err.serverMatch) {
                    if (!mutatedMidSync) {
                      await matchStore.saveMatch(err.serverMatch, {
                        origin: 'remote',
                      });
                      if (isStaleRun()) return;
                      localMatchesById.set(localMatch.id, err.serverMatch);
                      nextVersionMap.matches[localMatch.id] = err.serverVersion;
                      pulledMatches += 1;
                    }
                  } else if (localMs >= serverMs) {
                    const retry = await upsertCloudMatch(
                      baseUrl,
                      token,
                      localMatch,
                      err.serverVersion,
                      true,
                      reqOpts,
                    );
                    if (isStaleRun()) return;
                    nextVersionMap.matches[localMatch.id] = retry.version;
                    pushedMatches += 1;
                  } else {
                    nextVersionMap.matches[localMatch.id] = err.serverVersion;
                  }
                } else {
                  throw err;
                }
              }
            } else {
              const localScript = task.item;
              const cloudEnv = activeCloudScripts.get(localScript.id);
              const deletedEnv = deletedCloudScripts.get(localScript.id);
              const baseVersion =
                nextVersionMap.scripts[localScript.id] ??
                cloudEnv?.version ??
                deletedEnv?.version ??
                null;

              try {
                const pushed = await upsertCloudScript(
                  baseUrl,
                  token,
                  localScript,
                  baseVersion,
                  false,
                  reqOpts,
                );
                if (isStaleRun()) return;
                nextVersionMap.scripts[localScript.id] = pushed.version;
                pushedScripts += 1;
              } catch (err) {
                if (isStaleRun()) return;
                if (err instanceof MobileSyncConflictError) {
                  const localMs = toTimestampMs(localScript.updatedAt);
                  const serverMs = err.deletedAt
                    ? Math.max(
                        toTimestampMs(err.deletedAt),
                        toTimestampMs(err.serverUpdatedAt),
                      )
                    : toTimestampMs(
                        err.serverScript?.updatedAt ?? err.serverUpdatedAt,
                      );
                  const scriptKey = `script:${localScript.id}`;
                  const readSeq =
                    localScriptReadSeq.get(localScript.id) ?? syncStartSeq;
                  const mutatedMidSync =
                    (this.keyMutationSeq.get(scriptKey) ?? 0) > readSeq;

                  if (serverMs > localMs && err.deletedAt) {
                    if (!mutatedMidSync) {
                      await matchStore.deleteCustomScript(localScript.id, {
                        origin: 'remote',
                      });
                      if (isStaleRun()) return;
                      localScriptsById.delete(localScript.id);
                      this.dirtyLocalKeys.delete(scriptKey);
                      delete nextVersionMap.scripts[localScript.id];
                    }
                  } else if (serverMs > localMs && err.serverScript) {
                    if (!mutatedMidSync) {
                      await matchStore.saveCustomScript(err.serverScript, {
                        origin: 'remote',
                      });
                      if (isStaleRun()) return;
                      localScriptsById.set(localScript.id, err.serverScript);
                      nextVersionMap.scripts[localScript.id] = err.serverVersion;
                      pulledScripts += 1;
                    }
                  } else if (localMs >= serverMs) {
                    const retry = await upsertCloudScript(
                      baseUrl,
                      token,
                      localScript,
                      err.serverVersion,
                      true,
                      reqOpts,
                    );
                    if (isStaleRun()) return;
                    nextVersionMap.scripts[localScript.id] = retry.version;
                    pushedScripts += 1;
                  } else {
                    nextVersionMap.scripts[localScript.id] = err.serverVersion;
                  }
                } else {
                  throw err;
                }
              }
            }

            completedUploads += 1;
            reportProgress(`上传变动 ${completedUploads}/${totalUploads}…`);
          },
        );

        if (isStaleRun()) return null;

        // Step 3: Persist updated version map, cursor, pending queue, and sync summary.
        // Only clear dirty keys whose mutation sequence did not advance during upload.
        for (const [key, snapSeq] of dirtySnapshotSeqs) {
          const currentSeq = this.keyMutationSeq.get(key) ?? 0;
          if (currentSeq <= snapSeq) {
            this.dirtyLocalKeys.delete(key);
          }
        }
        this.lastAutoSyncCompletedMs = Date.now();
        const syncedAt = bootstrap.serverTime || new Date().toISOString();
        const summary: SyncSummary = {
          pulledMatches,
          pushedMatches,
          pulledScripts,
          pushedScripts,
          syncedAt,
        };

        await Promise.all([
          this.database.setPreference(VERSION_MAP_PREF_KEY, nextVersionMap),
          this.database.setPreference(LAST_SYNCED_AT_PREF_KEY, syncedAt),
          this.database.setPreference(
            SYNC_CURSOR_PREF_KEY,
            this.serverCursor ?? syncedAt,
          ),
          this.database.setPreference(
            PENDING_SYNC_PREF_KEY,
            clonePendingQueue(this.pendingQueue),
          ),
        ]);
        if (isStaleRun()) return null;

        this.emit({
          syncState: 'synced',
          syncProgressText: null,
          versionMap: nextVersionMap,
          pendingChangesCount: this.computePendingChangesCount(),
          trashCount: nextTrashCount,
          lastSyncedAt: syncedAt,
          lastSyncSummary: summary,
          error: null,
        });
        return summary;
      } catch (err) {
        if (isStaleRun()) {
          return null;
        }

        if (err instanceof MobileApiError && err.status === 401) {
          const emptyVersions = await this.clearSessionAndSyncState();
          if (isStaleRun()) return null;
          const expiredMsg = '登录状态已失效，请重新登录';
          this.emit({
            authenticated: false,
            user: null,
            sessionToken: null,
            recoveryCodes: null,
            versionMap: emptyVersions,
            lastSyncedAt: null,
            lastSyncSummary: null,
            pendingChangesCount: 0,
            trashCount: 0,
            syncState: 'error',
            syncProgressText: null,
            error: expiredMsg,
            lastError: expiredMsg,
          });
          throw err;
        }

        await Promise.all([
          this.database.setPreference(VERSION_MAP_PREF_KEY, nextVersionMap),
          this.database.setPreference(
            PENDING_SYNC_PREF_KEY,
            clonePendingQueue(this.pendingQueue),
          ),
        ]).catch(() => {
          // Keep original sync error intact if secondary queue persistence also fails.
        });
        if (isStaleRun()) return null;

        if (err instanceof MobileApiError && isTimeoutApiError(err)) {
          const timeoutMessage =
            err.message.trim().length > 0
              ? err.message.trim()
              : '云端请求超时，改动已暂存本地';
          this.emit({
            versionMap: nextVersionMap,
            pendingChangesCount: this.computePendingChangesCount(),
            syncState: 'offline',
            syncProgressText: null,
            error: timeoutMessage,
            lastError: timeoutMessage,
          });
          return null;
        }

        if (err instanceof MobileApiError) {
          this.emit({
            versionMap: nextVersionMap,
            pendingChangesCount: this.computePendingChangesCount(),
            syncState: 'error',
            syncProgressText: null,
            error: err.message,
            lastError: err.message,
          });
          throw err;
        }

        const offlineMessage =
          err instanceof Error && err.message.trim().length > 0
            ? `网络连接不可用，改动已暂存本地（${err.message.trim()}）`
            : '网络连接不可用，改动已暂存本地';
        this.emit({
          versionMap: nextVersionMap,
          pendingChangesCount: this.computePendingChangesCount(),
          syncState: 'offline',
          syncProgressText: null,
          error: offlineMessage,
          lastError: offlineMessage,
        });
        return null;
      } finally {
        unsubscribeExtraMutation?.();
        if (this.syncPromise === mySyncPromise) {
          this.syncPromise = null;
          this.clearStallWatchdog();
          this.syncLastProgressMs = 0;
        }
        if (this.activeSyncAbortController === syncAbortController) {
          this.activeSyncAbortController = null;
        }
        if (mySyncRunId === this.syncRunId) {
          this.activeSyncCancelResolver = null;
        }
        if (
          !isStaleRun() &&
          this.retriggerAfterSync &&
          this.autoSync &&
          this.snapshot.authenticated &&
          this.snapshot.sessionToken
        ) {
          this.retriggerAfterSync = false;
          this.scheduleDebouncedSync();
        }
      }
    })();

    mySyncPromise = Promise.race([innerSyncPromise, cancelRacePromise]);
    this.syncPromise = mySyncPromise;
    return mySyncPromise;
  };
}

export function createAuthSyncStore(
  options: AuthSyncStoreOptions = {},
): AuthSyncStore {
  return new AuthSyncStore(options);
}

export const authSyncStore: AuthSyncStore = createAuthSyncStore();

export interface UseAuthSyncResult extends AuthSyncSnapshot {
  initialize: () => Promise<AuthSyncSnapshot>;
  login: (identifier: string, password: string) => Promise<AuthUser>;
  register: (
    input: RegisterAccountInput,
  ) => Promise<{ user: AuthUser; recoveryCodes: string[] }>;
  logout: () => Promise<void>;
  syncNow: (
    matchStore?: MobileMatchStore,
    options?: SyncNowOptions,
  ) => Promise<SyncSummary | null>;
  cancelSync: () => void;
  setAutoSyncEnabled: (enabled: boolean) => void;
  syncOnForeground: () => Promise<SyncSummary | null>;
  syncOnReconnect: () => Promise<SyncSummary | null>;
  checkAppUpdate: (
    options?: CheckAppUpdateOptions,
  ) => Promise<MobileAppLatestResponse | null>;
  clearRecoveryCodes: () => void;
  updateCachedUser: (user: AuthUser) => Promise<void>;
  refreshProfile: () => Promise<AuthUser | null>;
  setTrashCount: (count: number) => void;
  pushPreferences: (
    appSettingsPatch: Partial<MobileSettings> | Record<string, unknown>,
  ) => Promise<boolean>;
}

/**
 * Subscribe a React Native / Web screen to mobile cloud auth, sync state, and app update info.
 * Auto-initializes once on mount if not yet initialized.
 */
export function useAuthSync(
  store: AuthSyncStore = authSyncStore,
): UseAuthSyncResult {
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );

  useEffect(() => {
    if (!snapshot.initialized && !snapshot.loading) {
      void store.initialize();
    }
  }, [store, snapshot.initialized, snapshot.loading]);

  const initialize = useCallback(() => store.initialize(), [store]);
  const login = useCallback(
    (identifier: string, password: string) => store.login(identifier, password),
    [store],
  );
  const register = useCallback(
    (input: RegisterAccountInput) => store.register(input),
    [store],
  );
  const logout = useCallback(() => store.logout(), [store]);
  const syncNow = useCallback(
    (targetMatchStore?: MobileMatchStore, options?: SyncNowOptions) =>
      store.syncNow(targetMatchStore, options),
    [store],
  );
  const cancelSync = useCallback(() => store.cancelSync(), [store]);
  const setAutoSyncEnabled = useCallback(
    (enabled: boolean) => store.setAutoSyncEnabled(enabled),
    [store],
  );
  const syncOnForeground = useCallback(() => store.syncOnForeground(), [store]);
  const syncOnReconnect = useCallback(() => store.syncOnReconnect(), [store]);
  const checkAppUpdate = useCallback(
    (options?: CheckAppUpdateOptions) => store.checkAppUpdate(options),
    [store],
  );
  const clearRecoveryCodes = useCallback(
    () => store.clearRecoveryCodes(),
    [store],
  );
  const updateCachedUser = useCallback(
    (user: AuthUser) => store.updateCachedUser(user),
    [store],
  );
  const refreshProfile = useCallback(() => store.refreshProfile(), [store]);
  const setTrashCount = useCallback(
    (count: number) => store.setTrashCount(count),
    [store],
  );
  const pushPreferences = useCallback(
    (appSettingsPatch: Partial<MobileSettings> | Record<string, unknown>) =>
      store.pushPreferences(appSettingsPatch),
    [store],
  );

  return {
    ...snapshot,
    initialize,
    login,
    register,
    logout,
    syncNow,
    cancelSync,
    setAutoSyncEnabled,
    syncOnForeground,
    syncOnReconnect,
    checkAppUpdate,
    clearRecoveryCodes,
    updateCachedUser,
    refreshProfile,
    setTrashCount,
    pushPreferences,
  };
}
