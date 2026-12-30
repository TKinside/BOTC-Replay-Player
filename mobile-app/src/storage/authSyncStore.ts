import { useCallback, useEffect, useSyncExternalStore } from 'react';
import {
  MobileApiError,
  MobileSyncConflictError,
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
  type AuthUser,
  type CloudMatchEnvelope,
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

export const SESSION_TOKEN_SECRET_KEY = 'auth.sessionToken.v1';
export const CACHED_USER_PREF_KEY = 'authSync.cachedUser.v1';
const VERSION_MAP_PREF_KEY = 'authSync.versionMap.v1';
const LAST_SYNCED_AT_PREF_KEY = 'authSync.lastSyncedAt.v1';
const PENDING_SYNC_PREF_KEY = 'authSync.pendingQueue.v1';

const DEFAULT_AUTO_SYNC_DEBOUNCE_MS = 2500;
const DEFAULT_FOREGROUND_PULL_THROTTLE_MS = 30_000;
const SYNC_READ_CHUNK_SIZE = 4;

function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 16);
  });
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
  pendingChangesCount: number;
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
  fetchImpl?: typeof fetch;
  defaultServerBaseUrl?: string;
  appPlatform?: MobileAppPlatform;
  appChannel?: string;
  currentVersionCode?: number;
  autoSync?: boolean;
  autoSyncDebounceMs?: number;
  foregroundPullThrottleMs?: number;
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
  private readonly fetchImpl?: typeof fetch;
  private readonly defaultServerBaseUrl: string;
  private readonly appPlatform: MobileAppPlatform;
  private readonly appChannel: string;
  private readonly currentVersionCode?: number;
  private readonly autoSync: boolean;
  private readonly autoSyncDebounceMs: number;
  private readonly foregroundPullThrottleMs: number;

  private readonly listeners = new Set<() => void>();
  private readonly dirtyLocalKeys = new Set<string>();
  private readonly keyMutationSeq = new Map<string, number>();
  private readonly unsubscribeMutation: (() => void) | null = null;
  private mutationSeq = 0;
  private authEpoch = 0;
  private pendingQueue: PendingSyncQueue = createEmptyPendingQueue();
  private initPromise: Promise<AuthSyncSnapshot> | null = null;
  private syncPromise: Promise<SyncSummary | null> | null = null;
  private activeSyncAbortController: AbortController | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private retriggerAfterSync = false;
  private lastAutoSyncCompletedMs = 0;

  private snapshot: AuthSyncSnapshot;

  constructor(options: AuthSyncStoreOptions = {}) {
    this.database = options.database ?? mobileDatabase;
    this.secureStore = options.secureStore ?? mobileSecureStore;
    this.defaultMatchStore = options.matchStore ?? mobileMatchStore;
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

    this.snapshot = {
      initialized: false,
      loading: false,
      authenticated: false,
      user: null,
      sessionToken: null,
      serverBaseUrl: this.defaultServerBaseUrl,
      capabilities: null,
      syncState: 'idle',
      pendingChangesCount: 0,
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

  private abortActiveSyncAndBumpEpoch(): number {
    this.authEpoch += 1;
    this.clearDebounceTimer();
    this.retriggerAfterSync = false;
    if (this.activeSyncAbortController) {
      try {
        this.activeSyncAbortController.abort();
      } catch {
        // Ignore abort errors on already-settled controllers.
      }
      this.activeSyncAbortController = null;
    }
    this.syncPromise = null;
    this.initPromise = null;
    return this.authEpoch;
  }

  private async clearSessionAndSyncState(): Promise<SyncVersionMap> {
    this.clearDebounceTimer();
    this.retriggerAfterSync = false;
    this.dirtyLocalKeys.clear();
    this.keyMutationSeq.clear();
    this.pendingQueue = createEmptyPendingQueue();
    this.lastAutoSyncCompletedMs = 0;

    const emptyVersions = createEmptyVersionMap();
    await this.secureStore.deleteSecret(SESSION_TOKEN_SECRET_KEY);
    await Promise.all([
      this.database.setPreference(CACHED_USER_PREF_KEY, null),
      this.database.setPreference(VERSION_MAP_PREF_KEY, emptyVersions),
      this.database.setPreference(LAST_SYNCED_AT_PREF_KEY, null),
      this.database.setPreference(
        PENDING_SYNC_PREF_KEY,
        createEmptyPendingQueue(),
      ),
    ]).catch(() => {
      // Keep session reset intact even if secondary preference cleanup fails.
    });
    return emptyVersions;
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

  /** Clean up store listeners and pending debounce timers. */
  dispose = (): void => {
    this.clearDebounceTimer();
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
          storedPendingQueue,
          storedCachedUser,
          storedToken,
        ] = await Promise.all([
          this.database.getPreference<SyncVersionMap>(VERSION_MAP_PREF_KEY),
          this.database.getPreference<string>(LAST_SYNCED_AT_PREF_KEY),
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
    const opEpoch = this.abortActiveSyncAndBumpEpoch();
    this.emit({ loading: true, error: null });
    try {
      const res = await loginAccount(
        this.snapshot.serverBaseUrl,
        { identifier, password },
        this.getRequestOptions(),
      );
      if (opEpoch !== this.authEpoch) {
        return res.user;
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
        syncState: 'idle',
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
      this.emit({ loading: false, error: message });
      throw err;
    }
  };

  /** Register a new account, store returned Bearer token securely, and keep recovery codes in memory until cleared. */
  register = async (
    input: RegisterAccountInput,
  ): Promise<{ user: AuthUser; recoveryCodes: string[] }> => {
    const opEpoch = this.abortActiveSyncAndBumpEpoch();
    this.emit({ loading: true, error: null });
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
        syncState: 'idle',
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
      this.emit({ loading: false, error: message });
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
    this.lastAutoSyncCompletedMs = 0;
    this.emit({ loading: true, error: null });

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
      syncState: 'idle',
      error: null,
    });
  };

  /** Clear in-memory one-time recovery codes after the user has saved them. */
  clearRecoveryCodes = (): void => {
    if (this.snapshot.recoveryCodes !== null) {
      this.emit({ recoveryCodes: null });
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
   * 1. Pull non-deleted cloud matches/scripts (hydrating deduplicated `scriptSnapshots`)
   *    when missing locally or newer than local, recording server versions.
   * 2. Push non-sample local matches and custom scripts when missing on cloud or newer
   *    than cloud, resolving HTTP 409 conflicts by timestamp (cloud newer -> pull cloud copy;
   *    local newer -> retry once with `force: true` and `serverVersion`).
   * 3. Never automatically deletes existing local matches. Network failures degrade
   *    gracefully to `syncState: 'offline'`.
   */
  syncNow = async (
    matchStore: MobileMatchStore = this.defaultMatchStore,
  ): Promise<SyncSummary | null> => {
    if (this.syncPromise) {
      return this.syncPromise;
    }

    const token = this.snapshot.sessionToken;
    if (!token) {
      const err = new MobileApiError(401, '请先登录云端账号后再同步');
      this.emit({ error: err.message });
      throw err;
    }

    const baseUrl = this.snapshot.serverBaseUrl;
    const syncEpoch = this.authEpoch;
    const isStaleEpoch = (): boolean => syncEpoch !== this.authEpoch;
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

    this.clearDebounceTimer();
    this.emit({ syncState: 'syncing', error: null });

    let mySyncPromise: Promise<SyncSummary | null> | null = null;
    mySyncPromise = (async (): Promise<SyncSummary | null> => {
      let pulledMatches = 0;
      let pushedMatches = 0;
      let pulledScripts = 0;
      let pushedScripts = 0;

      try {
        if (!matchStore.getSnapshot().initialized) {
          await matchStore.ensureSeeded();
          if (isStaleEpoch()) return null;
        }

        // Hydrate any persisted pending delete queue if syncNow was called before initialize().
        const storedQueue = await this.database.getPreference<PendingSyncQueue>(
          PENDING_SYNC_PREF_KEY,
        );
        if (isStaleEpoch()) return null;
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
        for (const id of [...this.pendingQueue.deletedMatchIds]) {
          if (isStaleEpoch()) return null;
          try {
            await deleteCloudMatch(baseUrl, token, id, reqOpts);
          } catch (err) {
            if (isStaleEpoch()) return null;
            if (!(err instanceof MobileApiError && err.status === 404)) {
              throw err;
            }
          }
          if (isStaleEpoch()) return null;
          this.pendingQueue.deletedMatchIds =
            this.pendingQueue.deletedMatchIds.filter((item) => item !== id);
          delete nextVersionMap.matches[id];
        }

        for (const id of [...this.pendingQueue.deletedScriptIds]) {
          if (isStaleEpoch()) return null;
          try {
            await deleteCloudScript(baseUrl, token, id, reqOpts);
          } catch (err) {
            if (isStaleEpoch()) return null;
            if (!(err instanceof MobileApiError && err.status === 404)) {
              throw err;
            }
          }
          if (isStaleEpoch()) return null;
          this.pendingQueue.deletedScriptIds =
            this.pendingQueue.deletedScriptIds.filter((item) => item !== id);
          delete nextVersionMap.scripts[id];
        }

        await this.database.setPreference(
          PENDING_SYNC_PREF_KEY,
          clonePendingQueue(this.pendingQueue),
        );
        if (isStaleEpoch()) return null;

        const bootstrap = await fetchSyncBootstrap(
          baseUrl,
          token,
          undefined,
          reqOpts,
        );
        if (isStaleEpoch()) return null;
        await yieldToEventLoop();
        if (isStaleEpoch()) return null;

        // Load current local matches transiently in chunks so JS thread stays responsive and LRU cache is not thrashed.
        const localSummaries = matchStore.getSnapshot().summaries;
        const localMatchesById = new Map<string, Match>();
        const localMatchReadSeq = new Map<string, number>();
        for (let i = 0; i < localSummaries.length; i += 1) {
          if (isStaleEpoch()) return null;
          const summary = localSummaries[i]!;
          const readSeq = this.keyMutationSeq.get(`match:${summary.id}`) ?? 0;
          const full = await matchStore.readMatchTransient(summary.id);
          if (isStaleEpoch()) return null;
          if (full) {
            localMatchesById.set(full.id, full);
            localMatchReadSeq.set(full.id, readSeq);
          }
          if ((i + 1) % SYNC_READ_CHUNK_SIZE === 0 && i + 1 < localSummaries.length) {
            await yieldToEventLoop();
          }
        }

        const localScripts = await matchStore.listCustomScripts();
        if (isStaleEpoch()) return null;
        const localScriptsById = new Map<string, SavedCustomScript>();
        const localScriptReadSeq = new Map<string, number>();
        for (const script of localScripts) {
          localScriptsById.set(script.id, script);
          localScriptReadSeq.set(
            script.id,
            this.keyMutationSeq.get(`script:${script.id}`) ?? 0,
          );
        }

        const activeCloudMatches = new Map<string, CloudMatchEnvelope>();
        const deletedCloudMatches = new Map<string, CloudMatchEnvelope>();
        for (const env of bootstrap.matches) {
          if (env.deletedAt) {
            deletedCloudMatches.set(env.clientId, env);
            continue;
          }
          if (!env.match) continue;
          activeCloudMatches.set(env.clientId, env);
        }

        const activeCloudScripts = new Map<string, CloudScriptEnvelope>();
        const deletedCloudScripts = new Map<string, CloudScriptEnvelope>();
        for (const env of bootstrap.scripts) {
          if (env.deletedAt) {
            deletedCloudScripts.set(env.clientId, env);
            continue;
          }
          if (!env.script) continue;
          activeCloudScripts.set(env.clientId, env);
        }

        // Step 1: Collect cloud pulls & untouched preview seed deletions and apply in ONE batch.
        const matchesToSave: Match[] = [];
        for (const [clientId, env] of activeCloudMatches) {
          // Never resurrect a match deleted locally while bootstrap was in-flight,
          // and never clobber a match edited locally mid-sync.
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

        if (isStaleEpoch()) return null;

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
          await matchStore.applyRemoteSyncBatch({
            saveMatches: safeMatchesToSave,
            deleteMatchIds: seedIdsToDelete,
            saveScripts: safeScriptsToSave,
          });
          if (isStaleEpoch()) return null;
          await yieldToEventLoop();
          if (isStaleEpoch()) return null;
        }

        // Step 2: Push non-sample local matches & custom scripts missing or newer locally.
        for (const localMatch of localMatchesById.values()) {
          if (isStaleEpoch()) return null;
          if (isSampleMatch(localMatch)) {
            continue;
          }
          if (this.pendingQueue.deletedMatchIds.includes(localMatch.id)) {
            continue;
          }

          const cloudEnv = activeCloudMatches.get(localMatch.id);
          const deletedEnv = deletedCloudMatches.get(localMatch.id);

          if (
            !cloudEnv &&
            deletedEnv &&
            toTimestampMs(localMatch.updatedAt) <= toTimestampMs(deletedEnv.deletedAt)
          ) {
            // Never auto-delete local copy, and do not resurrect untouched trashed cloud entry.
            continue;
          }

          const shouldPush =
            !cloudEnv ||
            toTimestampMs(localMatch.updatedAt) >
              toTimestampMs(cloudEnv.match?.updatedAt);

          if (!shouldPush) {
            continue;
          }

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
            if (isStaleEpoch()) return null;
            nextVersionMap.matches[localMatch.id] = pushed.version;
            pushedMatches += 1;
          } catch (err) {
            if (isStaleEpoch()) return null;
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
                  if (isStaleEpoch()) return null;
                  localMatchesById.delete(localMatch.id);
                  this.dirtyLocalKeys.delete(matchKey);
                  delete nextVersionMap.matches[localMatch.id];
                }
              } else if (serverMs > localMs && err.serverMatch) {
                if (!mutatedMidSync) {
                  await matchStore.saveMatch(err.serverMatch, {
                    origin: 'remote',
                  });
                  if (isStaleEpoch()) return null;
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
                if (isStaleEpoch()) return null;
                nextVersionMap.matches[localMatch.id] = retry.version;
                pushedMatches += 1;
              } else {
                nextVersionMap.matches[localMatch.id] = err.serverVersion;
              }
            } else {
              throw err;
            }
          }
          await yieldToEventLoop();
        }

        for (const localScript of localScriptsById.values()) {
          if (isStaleEpoch()) return null;
          if (this.pendingQueue.deletedScriptIds.includes(localScript.id)) {
            continue;
          }

          const cloudEnv = activeCloudScripts.get(localScript.id);
          const deletedEnv = deletedCloudScripts.get(localScript.id);

          if (
            !cloudEnv &&
            deletedEnv &&
            toTimestampMs(localScript.updatedAt) <= toTimestampMs(deletedEnv.deletedAt)
          ) {
            continue;
          }

          const shouldPush =
            !cloudEnv ||
            toTimestampMs(localScript.updatedAt) >
              toTimestampMs(cloudEnv.script?.updatedAt);

          if (!shouldPush) {
            continue;
          }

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
            if (isStaleEpoch()) return null;
            nextVersionMap.scripts[localScript.id] = pushed.version;
            pushedScripts += 1;
          } catch (err) {
            if (isStaleEpoch()) return null;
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
                  if (isStaleEpoch()) return null;
                  localScriptsById.delete(localScript.id);
                  this.dirtyLocalKeys.delete(scriptKey);
                  delete nextVersionMap.scripts[localScript.id];
                }
              } else if (serverMs > localMs && err.serverScript) {
                if (!mutatedMidSync) {
                  await matchStore.saveCustomScript(err.serverScript, {
                    origin: 'remote',
                  });
                  if (isStaleEpoch()) return null;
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
                if (isStaleEpoch()) return null;
                nextVersionMap.scripts[localScript.id] = retry.version;
                pushedScripts += 1;
              } else {
                nextVersionMap.scripts[localScript.id] = err.serverVersion;
              }
            } else {
              throw err;
            }
          }
          await yieldToEventLoop();
        }

        if (isStaleEpoch()) return null;

        // Step 3: Persist updated version map, pending queue, and sync summary.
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
            PENDING_SYNC_PREF_KEY,
            clonePendingQueue(this.pendingQueue),
          ),
        ]);
        if (isStaleEpoch()) return null;

        this.emit({
          syncState: 'synced',
          versionMap: nextVersionMap,
          pendingChangesCount: this.computePendingChangesCount(),
          lastSyncedAt: syncedAt,
          lastSyncSummary: summary,
          error: null,
        });
        return summary;
      } catch (err) {
        if (isStaleEpoch()) {
          return null;
        }

        if (err instanceof MobileApiError && err.status === 401) {
          const emptyVersions = await this.clearSessionAndSyncState();
          if (isStaleEpoch()) return null;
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
            syncState: 'error',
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
        if (isStaleEpoch()) return null;

        if (err instanceof MobileApiError && isTimeoutApiError(err)) {
          const timeoutMessage =
            err.message.trim().length > 0
              ? err.message.trim()
              : '云端请求超时，改动已暂存本地';
          this.emit({
            versionMap: nextVersionMap,
            pendingChangesCount: this.computePendingChangesCount(),
            syncState: 'offline',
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
          error: offlineMessage,
          lastError: offlineMessage,
        });
        return null;
      } finally {
        unsubscribeExtraMutation?.();
        if (this.syncPromise === mySyncPromise) {
          this.syncPromise = null;
        }
        if (this.activeSyncAbortController === syncAbortController) {
          this.activeSyncAbortController = null;
        }
        if (
          !isStaleEpoch() &&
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
  syncNow: (matchStore?: MobileMatchStore) => Promise<SyncSummary | null>;
  syncOnForeground: () => Promise<SyncSummary | null>;
  syncOnReconnect: () => Promise<SyncSummary | null>;
  checkAppUpdate: (
    options?: CheckAppUpdateOptions,
  ) => Promise<MobileAppLatestResponse | null>;
  clearRecoveryCodes: () => void;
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
    (targetMatchStore?: MobileMatchStore) => store.syncNow(targetMatchStore),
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

  return {
    ...snapshot,
    initialize,
    login,
    register,
    logout,
    syncNow,
    syncOnForeground,
    syncOnReconnect,
    checkAppUpdate,
    clearRecoveryCodes,
  };
}
