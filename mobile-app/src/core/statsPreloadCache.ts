import {
  fetchGlobalStats,
  fetchGlobalStatsTeaser,
  type GlobalStatsResponse,
  type GlobalStatsTeaserResponse,
  type MobileGlobalStatsTimeRange,
} from '../api/mobileApiClient';
import {
  aggregateLocalMatchStatsAsync,
  type MobileLocalStatsModel,
} from './mobileLocalStats';
import type { Match, StatsTimeRange } from './sharedEngine';

export const GLOBAL_STATS_CACHE_TTL_MS = 60_000;
export const GLOBAL_STATS_CACHE_MAX_ENTRIES = 8;
export const GLOBAL_TEASER_CACHE_TTL_MS = 60_000;
export const GLOBAL_TEASER_CACHE_MAX_ENTRIES = 4;
export const LOCAL_STATS_CACHE_MAX_ENTRIES = 6;

interface TimedCacheEntry<T> {
  data: T;
  fetchedAt: number;
}

interface GlobalInflightEntry {
  promise: Promise<GlobalStatsResponse>;
  controller: AbortController;
  epoch: number;
}

interface TeaserInflightEntry {
  promise: Promise<GlobalStatsTeaserResponse>;
  controller: AbortController;
  epoch: number;
}

interface LocalInflightEntry {
  promise: Promise<MobileLocalStatsModel | null>;
  cancel: () => void;
  listeners: Set<(done: number, total: number) => void>;
  lastProgress: { done: number; total: number } | null;
  epoch: number;
  isBackground: boolean;
}

export interface GetOrFetchGlobalStatsParams {
  serverBaseUrl: string;
  userId: string;
  token: string;
  timeRange: MobileGlobalStatsTimeRange;
  forceRefresh?: boolean;
  signal?: AbortSignal;
  fetchImpl?: typeof fetchGlobalStats;
  nowMs?: number;
}

export interface GetOrFetchGlobalTeaserParams {
  serverBaseUrl: string;
  forceRefresh?: boolean;
  signal?: AbortSignal;
  fetchImpl?: typeof fetchGlobalStatsTeaser;
  nowMs?: number;
}

export interface GetOrAggregateLocalStatsParams {
  cacheKey: string;
  summaryIds: readonly string[];
  loadMatch: (id: string) => Promise<Match | null>;
  timeRange: StatsTimeRange;
  forceRefresh?: boolean;
  onProgress?: (done: number, total: number) => void;
  isCancelled?: () => boolean;
  nowMs?: number;
  yieldFn?: () => Promise<void>;
  aggregateImpl?: typeof aggregateLocalMatchStatsAsync;
  isBackground?: boolean;
}

export interface PrewarmLocalStatsTarget {
  authScopeKey: string;
  localReloadNonce?: number;
  nonSampleIdsUpdatedAt: string;
  summaryIds: readonly string[];
  loadMatch: (id: string) => Promise<Match | null>;
  yieldFn?: () => Promise<void>;
  nowMs?: number;
}

export interface PrewarmStatsOptions {
  serverBaseUrl: string;
  userId?: string | null;
  token?: string | null;
  timeRange?: MobileGlobalStatsTimeRange;
  local?: PrewarmLocalStatsTarget | null;
  fetchGlobalStatsImpl?: typeof fetchGlobalStats;
  fetchGlobalTeaserImpl?: typeof fetchGlobalStatsTeaser;
  aggregateLocalImpl?: typeof aggregateLocalMatchStatsAsync;
  nowMs?: number;
}

export interface PrewarmStatsHandle {
  cloudPromise: Promise<GlobalStatsResponse | GlobalStatsTeaserResponse | null>;
  localPromise: Promise<MobileLocalStatsModel | null>;
}

let cacheEpoch = 0;

const globalStatsCache = new Map<string, TimedCacheEntry<GlobalStatsResponse>>();
const globalInflight = new Map<string, GlobalInflightEntry>();

const globalTeaserCache = new Map<
  string,
  TimedCacheEntry<GlobalStatsTeaserResponse>
>();
const teaserInflight = new Map<string, TeaserInflightEntry>();

const localStatsCache = new Map<string, MobileLocalStatsModel | null>();
const localInflight = new Map<string, LocalInflightEntry>();

function normalizeTeaserKey(serverBaseUrl: string): string {
  const trimmed = serverBaseUrl.trim().replace(/\/+$/, '');
  return trimmed || 'default';
}

function createAbortError(): Error {
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

function wrapWithAbortSignal<T>(
  promise: Promise<T>,
  signal?: AbortSignal,
): Promise<T> {
  if (!signal) {
    return promise;
  }
  if (signal.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(createAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

function setGlobalStatsCacheEntry(
  key: string,
  data: GlobalStatsResponse,
  nowMs: number,
): void {
  if (globalStatsCache.has(key)) {
    globalStatsCache.delete(key);
  }
  globalStatsCache.set(key, { data, fetchedAt: nowMs });
  while (globalStatsCache.size > GLOBAL_STATS_CACHE_MAX_ENTRIES) {
    const oldest = globalStatsCache.keys().next().value;
    if (oldest === undefined) break;
    globalStatsCache.delete(oldest);
  }
}

function setGlobalTeaserCacheEntry(
  key: string,
  data: GlobalStatsTeaserResponse,
  nowMs: number,
): void {
  if (globalTeaserCache.has(key)) {
    globalTeaserCache.delete(key);
  }
  globalTeaserCache.set(key, { data, fetchedAt: nowMs });
  while (globalTeaserCache.size > GLOBAL_TEASER_CACHE_MAX_ENTRIES) {
    const oldest = globalTeaserCache.keys().next().value;
    if (oldest === undefined) break;
    globalTeaserCache.delete(oldest);
  }
}

function setLocalStatsCacheEntry(
  key: string,
  value: MobileLocalStatsModel | null,
): void {
  if (localStatsCache.has(key)) {
    localStatsCache.delete(key);
  }
  localStatsCache.set(key, value);
  while (localStatsCache.size > LOCAL_STATS_CACHE_MAX_ENTRIES) {
    const oldest = localStatsCache.keys().next().value;
    if (oldest === undefined) break;
    localStatsCache.delete(oldest);
  }
}

function safeAbortController(controller: AbortController): void {
  try {
    controller.abort();
  } catch {
    // Ignore abort errors on Hermes/RN.
  }
}

export function buildGlobalStatsCacheKey(
  serverBaseUrl: string,
  userId: string,
  timeRange: MobileGlobalStatsTimeRange,
): string {
  return `${serverBaseUrl}::${userId}::${timeRange}`;
}

export function buildNonSampleIdsUpdatedAt(
  summaries: ReadonlyArray<{
    id: string;
    updatedAt: string;
    isSample?: boolean;
  }>,
): string {
  return summaries
    .filter((s) => !s.isSample)
    .map((s) => `${s.id}:${s.updatedAt}`)
    .join('|');
}

export function buildLocalStatsCacheKey(
  authScopeKey: string,
  localReloadNonce: number,
  nonSampleIdsUpdatedAt: string,
  timeRange: StatsTimeRange,
): string {
  return `${authScopeKey}::${localReloadNonce}::${nonSampleIdsUpdatedAt}::${timeRange}`;
}

export function peekGlobalStats(
  key: string,
  nowMs: number = Date.now(),
): GlobalStatsResponse | null {
  const entry = globalStatsCache.get(key);
  if (!entry) return null;
  if (nowMs - entry.fetchedAt >= GLOBAL_STATS_CACHE_TTL_MS) {
    globalStatsCache.delete(key);
    return null;
  }
  return entry.data;
}

export function peekGlobalTeaser(
  serverBaseUrl: string,
  nowMs: number = Date.now(),
): GlobalStatsTeaserResponse | null {
  const key = normalizeTeaserKey(serverBaseUrl);
  const entry = globalTeaserCache.get(key);
  if (!entry) return null;
  if (nowMs - entry.fetchedAt >= GLOBAL_TEASER_CACHE_TTL_MS) {
    globalTeaserCache.delete(key);
    return null;
  }
  return entry.data;
}

/**
 * Returns cached local stats model (`null` when cached empty for a time range),
 * or `undefined` on cache miss.
 */
export function peekLocalStats(
  key: string,
): MobileLocalStatsModel | null | undefined {
  if (!localStatsCache.has(key)) {
    return undefined;
  }
  return localStatsCache.get(key) ?? null;
}

export function invalidateGlobalStatsCache(key?: string): void {
  if (key !== undefined) {
    globalStatsCache.delete(key);
    const inflight = globalInflight.get(key);
    if (inflight) {
      safeAbortController(inflight.controller);
      globalInflight.delete(key);
    }
    return;
  }
  globalStatsCache.clear();
  for (const entry of globalInflight.values()) {
    safeAbortController(entry.controller);
  }
  globalInflight.clear();
}

export function invalidateGlobalTeaserCache(serverBaseUrl?: string): void {
  if (serverBaseUrl !== undefined) {
    const key = normalizeTeaserKey(serverBaseUrl);
    globalTeaserCache.delete(key);
    const inflight = teaserInflight.get(key);
    if (inflight) {
      safeAbortController(inflight.controller);
      teaserInflight.delete(key);
    }
    return;
  }
  globalTeaserCache.clear();
  for (const entry of teaserInflight.values()) {
    safeAbortController(entry.controller);
  }
  teaserInflight.clear();
}

export function cancelLocalPrewarm(): void {
  for (const entry of localInflight.values()) {
    entry.cancel();
    entry.listeners.clear();
  }
  localInflight.clear();
}

export function invalidateLocalStatsCache(): void {
  localStatsCache.clear();
  cancelLocalPrewarm();
}

export function clearAllStatsCaches(): void {
  cacheEpoch += 1;
  globalStatsCache.clear();
  for (const entry of globalInflight.values()) {
    safeAbortController(entry.controller);
  }
  globalInflight.clear();

  globalTeaserCache.clear();
  for (const entry of teaserInflight.values()) {
    safeAbortController(entry.controller);
  }
  teaserInflight.clear();

  localStatsCache.clear();
  cancelLocalPrewarm();
}

export function getOrFetchGlobalStats(
  params: GetOrFetchGlobalStatsParams,
): Promise<GlobalStatsResponse> {
  const {
    serverBaseUrl,
    userId,
    token,
    timeRange,
    forceRefresh = false,
    signal,
    fetchImpl = fetchGlobalStats,
    nowMs = Date.now(),
  } = params;

  const key = buildGlobalStatsCacheKey(serverBaseUrl, userId, timeRange);

  if (forceRefresh) {
    invalidateGlobalStatsCache(key);
  } else {
    const cached = peekGlobalStats(key, nowMs);
    if (cached) {
      return wrapWithAbortSignal(Promise.resolve(cached), signal);
    }
    const existing = globalInflight.get(key);
    if (existing) {
      return wrapWithAbortSignal(existing.promise, signal);
    }
  }

  const controller = new AbortController();
  const requestEpoch = cacheEpoch;
  const promise = fetchImpl(
    serverBaseUrl,
    token,
    { timeRange, scope: 'all' },
    { signal: controller.signal },
  )
    .then((res) => {
      if (globalInflight.get(key)?.controller === controller) {
        globalInflight.delete(key);
      }
      if (cacheEpoch === requestEpoch && !controller.signal.aborted) {
        setGlobalStatsCacheEntry(key, res, params.nowMs ?? Date.now());
      }
      return res;
    })
    .catch((err: unknown) => {
      if (globalInflight.get(key)?.controller === controller) {
        globalInflight.delete(key);
      }
      throw err;
    });

  // Prevent unhandled rejection when all attached callers detach/abort early.
  promise.catch(() => {});

  globalInflight.set(key, { promise, controller, epoch: requestEpoch });
  return wrapWithAbortSignal(promise, signal);
}

export function getOrFetchGlobalTeaser(
  params: GetOrFetchGlobalTeaserParams,
): Promise<GlobalStatsTeaserResponse> {
  const {
    serverBaseUrl,
    forceRefresh = false,
    signal,
    fetchImpl = fetchGlobalStatsTeaser,
    nowMs = Date.now(),
  } = params;

  const key = normalizeTeaserKey(serverBaseUrl);

  if (forceRefresh) {
    invalidateGlobalTeaserCache(serverBaseUrl);
  } else {
    const cached = peekGlobalTeaser(serverBaseUrl, nowMs);
    if (cached) {
      return wrapWithAbortSignal(Promise.resolve(cached), signal);
    }
    const existing = teaserInflight.get(key);
    if (existing) {
      return wrapWithAbortSignal(existing.promise, signal);
    }
  }

  const controller = new AbortController();
  const requestEpoch = cacheEpoch;
  const promise = fetchImpl(serverBaseUrl, { signal: controller.signal })
    .then((res) => {
      if (teaserInflight.get(key)?.controller === controller) {
        teaserInflight.delete(key);
      }
      if (cacheEpoch === requestEpoch && !controller.signal.aborted) {
        setGlobalTeaserCacheEntry(key, res, params.nowMs ?? Date.now());
      }
      return res;
    })
    .catch((err: unknown) => {
      if (teaserInflight.get(key)?.controller === controller) {
        teaserInflight.delete(key);
      }
      throw err;
    });

  promise.catch(() => {});

  teaserInflight.set(key, { promise, controller, epoch: requestEpoch });
  return wrapWithAbortSignal(promise, signal);
}

export function getOrAggregateLocalStats(
  params: GetOrAggregateLocalStatsParams,
): Promise<MobileLocalStatsModel | null> {
  const {
    cacheKey,
    summaryIds,
    loadMatch,
    timeRange,
    forceRefresh = false,
    onProgress,
    isCancelled,
    nowMs,
    yieldFn,
    aggregateImpl = aggregateLocalMatchStatsAsync,
    isBackground = false,
  } = params;

  if (summaryIds.length === 0) {
    return Promise.resolve(null);
  }

  if (forceRefresh) {
    localStatsCache.delete(cacheKey);
    const existing = localInflight.get(cacheKey);
    if (existing) {
      existing.cancel();
      existing.listeners.clear();
      localInflight.delete(cacheKey);
    }
  } else {
    const cached = peekLocalStats(cacheKey);
    if (cached !== undefined) {
      return Promise.resolve(cached);
    }
    const existing = localInflight.get(cacheKey);
    if (existing) {
      if (onProgress) {
        existing.listeners.add(onProgress);
        if (existing.lastProgress) {
          onProgress(existing.lastProgress.done, existing.lastProgress.total);
        }
      }
      return existing.promise
        .then((model) => (isCancelled?.() ? null : model))
        .finally(() => {
          if (onProgress) {
            existing.listeners.delete(onProgress);
          }
        });
    }
  }

  let jobCancelled = false;
  const requestEpoch = cacheEpoch;
  const listeners = new Set<(done: number, total: number) => void>();
  if (onProgress) {
    listeners.add(onProgress);
  }

  const entry: LocalInflightEntry = {
    promise: Promise.resolve(null),
    cancel: () => {
      jobCancelled = true;
    },
    listeners,
    lastProgress: null,
    epoch: requestEpoch,
    isBackground,
  };

  const jobPromise = aggregateImpl({
    summaryIds,
    loadMatch,
    timeRange,
    isCancelled: () => jobCancelled || cacheEpoch !== requestEpoch,
    onProgress: (done, total) => {
      if (jobCancelled || cacheEpoch !== requestEpoch) return;
      entry.lastProgress = { done, total };
      for (const listener of entry.listeners) {
        listener(done, total);
      }
    },
    nowMs,
    yieldFn,
  })
    .then((model) => {
      if (localInflight.get(cacheKey) === entry) {
        localInflight.delete(cacheKey);
      }
      if (jobCancelled || cacheEpoch !== requestEpoch) {
        return null;
      }
      setLocalStatsCacheEntry(cacheKey, model);
      return model;
    })
    .catch((err: unknown) => {
      if (localInflight.get(cacheKey) === entry) {
        localInflight.delete(cacheKey);
      }
      throw err;
    });

  jobPromise.catch(() => {});
  entry.promise = jobPromise;
  localInflight.set(cacheKey, entry);

  return jobPromise
    .then((model) => (isCancelled?.() ? null : model))
    .finally(() => {
      if (onProgress) {
        entry.listeners.delete(onProgress);
      }
    });
}

export function prewarmStatsInBackground(
  options: PrewarmStatsOptions,
): PrewarmStatsHandle {
  const timeRange = options.timeRange ?? 'all';

  const cloudPromise: Promise<
    GlobalStatsResponse | GlobalStatsTeaserResponse | null
  > =
    options.userId && options.token
      ? getOrFetchGlobalStats({
          serverBaseUrl: options.serverBaseUrl,
          userId: options.userId,
          token: options.token,
          timeRange,
          fetchImpl: options.fetchGlobalStatsImpl,
          nowMs: options.nowMs,
        }).catch(() => null)
      : getOrFetchGlobalTeaser({
          serverBaseUrl: options.serverBaseUrl,
          fetchImpl: options.fetchGlobalTeaserImpl,
          nowMs: options.nowMs,
        }).catch(() => null);

  let localPromise: Promise<MobileLocalStatsModel | null> =
    Promise.resolve(null);

  if (options.local) {
    const {
      authScopeKey,
      localReloadNonce = 0,
      nonSampleIdsUpdatedAt,
      summaryIds,
      loadMatch,
      yieldFn,
      nowMs,
    } = options.local;

    if (summaryIds.length === 0) {
      for (const [key, entry] of localInflight.entries()) {
        if (entry.isBackground) {
          entry.cancel();
          entry.listeners.clear();
          localInflight.delete(key);
        }
      }
    } else {
      const localCacheKey = buildLocalStatsCacheKey(
        authScopeKey,
        localReloadNonce,
        nonSampleIdsUpdatedAt,
        timeRange,
      );

      // Cancel stale background local prewarms targeting an older fingerprint.
      for (const [key, entry] of localInflight.entries()) {
        if (entry.isBackground && key !== localCacheKey) {
          entry.cancel();
          entry.listeners.clear();
          localInflight.delete(key);
        }
      }

      localPromise = getOrAggregateLocalStats({
        cacheKey: localCacheKey,
        summaryIds,
        loadMatch,
        timeRange,
        yieldFn,
        nowMs: nowMs ?? options.nowMs,
        aggregateImpl: options.aggregateLocalImpl,
        isBackground: true,
      }).catch(() => null);
    }
  }

  return { cloudPromise, localPromise };
}
