import { useCallback, useEffect, useSyncExternalStore } from 'react';
import {
  isSampleMatch,
  type Match,
  type MatchSummary,
  type SavedCustomScript,
} from '../core/sharedEngine';
import { PREVIEW_SEED_MATCH_UPDATED_AT } from '../data/previewFixtures';
import {
  mobileDatabase,
  type MobileDatabaseAdapter,
} from './mobileDatabase';

const SEEDED_PREF_KEY = 'mobile.seeded.v1';
const CLEANED_PREVIEW_SEEDS_PREF_KEY = 'mobile.cleanedPreviewSeeds.v1';
const ACTIVE_MATCH_PREF_KEY = 'mobile.activeMatchId.v1';
const MAX_MATCH_CACHE_ENTRIES = 24;
const FALLBACK_BATCH_YIELD_CHUNK = 4;

function yieldStoreFrame(): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
}

export type MobileMatchStoreStatus = 'idle' | 'loading' | 'ready' | 'error';

export type MobileMatchMutationOrigin = 'local' | 'remote';

export interface MobileMatchMutationOptions {
  origin?: MobileMatchMutationOrigin;
}

export type MobileMatchStoreMutation =
  | {
      kind: 'match-saved';
      id: string;
      match: Match;
      origin: MobileMatchMutationOrigin;
    }
  | {
      kind: 'match-deleted';
      id: string;
      origin: MobileMatchMutationOrigin;
    }
  | {
      kind: 'script-saved';
      id: string;
      script: SavedCustomScript;
      origin: MobileMatchMutationOrigin;
    }
  | {
      kind: 'script-deleted';
      id: string;
      origin: MobileMatchMutationOrigin;
    };

export interface MobileMatchStoreSnapshot {
  status: MobileMatchStoreStatus;
  loading: boolean;
  initialized: boolean;
  error: string | null;
  summaries: MatchSummary[];
  customScripts: SavedCustomScript[];
  activeMatchId: string | null;
}

export interface MobileRemoteSyncBatch {
  saveMatches?: readonly Match[];
  deleteMatchIds?: readonly string[];
  saveScripts?: readonly SavedCustomScript[];
  deleteScriptIds?: readonly string[];
}

export interface MobileMatchStoreOptions {
  adapter?: MobileDatabaseAdapter;
  seedMatches?: readonly Match[];
}

function getDefaultSeedMatches(): Match[] {
  return [];
}

function sortSummariesDesc(summaries: readonly MatchSummary[]): MatchSummary[] {
  return summaries
    .slice()
    .sort(
      (a, b) =>
        b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id),
    );
}

function sortCustomScripts(
  scripts: readonly SavedCustomScript[],
): SavedCustomScript[] {
  return scripts.slice().sort((a, b) => {
    const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
    if (pinDiff !== 0) return pinDiff;
    return b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id);
  });
}

function resolveDefaultActiveMatchId(
  summaries: readonly MatchSummary[],
  preferredId: string | null,
): string | null {
  if (preferredId && summaries.some((item) => item.id === preferredId)) {
    return preferredId;
  }
  const ongoing = summaries.find((item) => !item.isFinished);
  return ongoing?.id ?? summaries[0]?.id ?? null;
}

/**
 * Offline-first reactive match & custom-script store backed by `MobileDatabaseAdapter`.
 * Starts completely empty by default and performs a one-time cleanup of untouched
 * legacy preview seed matches left behind by earlier beta builds.
 */
export class MobileMatchStore {
  private readonly adapter: MobileDatabaseAdapter;
  private readonly seedMatches: readonly Match[];
  private readonly autoCleanPreviewSeeds: boolean;
  private readonly listeners = new Set<() => void>();
  private readonly mutationListeners = new Set<
    (event: MobileMatchStoreMutation) => void
  >();
  private readonly matchCache = new Map<string, Match>();
  private seedPromise: Promise<MatchSummary[]> | null = null;
  private opChain: Promise<unknown> = Promise.resolve();
  private mutationVersion = 0;

  private snapshot: MobileMatchStoreSnapshot = {
    status: 'idle',
    loading: false,
    initialized: false,
    error: null,
    summaries: [],
    customScripts: [],
    activeMatchId: null,
  };

  constructor(options: MobileMatchStoreOptions = {}) {
    this.adapter = options.adapter ?? mobileDatabase;
    this.autoCleanPreviewSeeds = options.seedMatches === undefined;
    this.seedMatches = options.seedMatches ?? getDefaultSeedMatches();
  }

  private enqueueOp<T>(task: () => Promise<T>): Promise<T> {
    const next = this.opChain.then(task, task);
    this.opChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  getSnapshot = (): MobileMatchStoreSnapshot => {
    return this.snapshot;
  };

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  onMutation = (
    listener: (event: MobileMatchStoreMutation) => void,
  ): (() => void) => {
    this.mutationListeners.add(listener);
    return () => {
      this.mutationListeners.delete(listener);
    };
  };

  private emitMutation(event: MobileMatchStoreMutation): void {
    for (const listener of this.mutationListeners) {
      listener(event);
    }
  }

  private emit(patch: Partial<MobileMatchStoreSnapshot>): void {
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) {
      listener();
    }
  }

  /**
   * Ensure the local database has been initialized, run the one-time cleanup
   * for untouched legacy preview seeds, and optionally seed custom test fixtures.
   * Safe to call concurrently or repeatedly.
   */
  ensureSeeded = async (): Promise<MatchSummary[]> => {
    if (this.snapshot.initialized && this.snapshot.status === 'ready') {
      return this.snapshot.summaries;
    }
    if (this.seedPromise) {
      return this.seedPromise;
    }

    this.emit({ status: 'loading', loading: true, error: null });

    this.seedPromise = this.enqueueOp(async () => {
      try {
        if (this.snapshot.initialized && this.snapshot.status === 'ready') {
          return this.snapshot.summaries;
        }
        const [seededFlag, cleanedSeedsFlag, existingSummaries] =
          await Promise.all([
            this.adapter.getPreference<boolean>(SEEDED_PREF_KEY),
            this.adapter.getPreference<boolean>(CLEANED_PREVIEW_SEEDS_PREF_KEY),
            this.adapter.listMatchSummaries(),
          ]);

        let summaries = existingSummaries;

        if (
          this.autoCleanPreviewSeeds &&
          !cleanedSeedsFlag &&
          summaries.length > 0
        ) {
          const candidateSummaries = summaries.filter((item) =>
            PREVIEW_SEED_MATCH_UPDATED_AT.has(item.id),
          );
          const staleSeedIds: string[] = [];
          for (const candidate of candidateSummaries) {
            const full = await this.adapter.getMatch(candidate.id);
            if (
              full &&
              isSampleMatch(full) &&
              PREVIEW_SEED_MATCH_UPDATED_AT.get(full.id) === full.updatedAt
            ) {
              staleSeedIds.push(full.id);
            }
          }
          if (staleSeedIds.length > 0) {
            if (this.adapter.deleteMatchesBatch) {
              await this.adapter.deleteMatchesBatch(staleSeedIds);
            } else {
              for (const id of staleSeedIds) {
                await this.adapter.deleteMatch(id);
              }
            }
            const deletedSet = new Set(staleSeedIds);
            for (const id of staleSeedIds) {
              this.matchCache.delete(id);
            }
            summaries = summaries.filter((item) => !deletedSet.has(item.id));
          }
          await this.adapter.setPreference(
            CLEANED_PREVIEW_SEEDS_PREF_KEY,
            true,
          );
        } else if (!cleanedSeedsFlag) {
          await this.adapter.setPreference(
            CLEANED_PREVIEW_SEEDS_PREF_KEY,
            true,
          );
        }

        if (
          !seededFlag &&
          summaries.length === 0 &&
          this.seedMatches.length > 0
        ) {
          const seededSummaries = this.adapter.saveMatchesBatch
            ? await this.adapter.saveMatchesBatch(this.seedMatches)
            : await (async () => {
                const list: MatchSummary[] = [];
                for (const match of this.seedMatches) {
                  list.push(await this.adapter.saveMatch(match));
                }
                return list;
              })();
          for (const match of this.seedMatches) {
            this.matchCache.set(match.id, match);
          }
          await this.adapter.setPreference(SEEDED_PREF_KEY, true);
          const defaultActive = this.seedMatches[0]?.id ?? null;
          if (defaultActive) {
            await this.adapter.setPreference(
              ACTIVE_MATCH_PREF_KEY,
              defaultActive,
            );
          }
          summaries = sortSummariesDesc(seededSummaries);
        } else if (!seededFlag) {
          await this.adapter.setPreference(SEEDED_PREF_KEY, true);
        }

        const [customScripts, preferredActiveId] = await Promise.all([
          this.adapter.listCustomScripts(),
          this.adapter.getPreference<string>(ACTIVE_MATCH_PREF_KEY),
        ]);

        const sortedSummaries = sortSummariesDesc(summaries);
        const activeMatchId = resolveDefaultActiveMatchId(
          sortedSummaries,
          preferredActiveId,
        );
        if (activeMatchId !== preferredActiveId) {
          try {
            await this.adapter.setPreference(
              ACTIVE_MATCH_PREF_KEY,
              activeMatchId,
            );
          } catch {
            // Non-fatal: keep initialized store state consistent.
          }
        }

        this.emit({
          status: 'ready',
          loading: false,
          initialized: true,
          error: null,
          summaries: sortedSummaries,
          customScripts: sortCustomScripts(customScripts),
          activeMatchId,
        });
        return sortedSummaries;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : '加载本地手札失败';
        this.emit({
          status: 'error',
          loading: false,
          error: message,
        });
        throw err;
      } finally {
        this.seedPromise = null;
      }
    });

    return this.seedPromise;
  };

  /** Reload match summaries, custom scripts, and active selection from storage. */
  refresh = async (): Promise<MatchSummary[]> => {
    return this.enqueueOp(async () => {
      const startVersion = this.mutationVersion;
      this.emit({ status: 'loading', loading: true, error: null });
      try {
        const [summaries, customScripts, preferredActiveId] = await Promise.all([
          this.adapter.listMatchSummaries(),
          this.adapter.listCustomScripts(),
          this.adapter.getPreference<string>(ACTIVE_MATCH_PREF_KEY),
        ]);
        if (startVersion !== this.mutationVersion) {
          return this.snapshot.summaries;
        }
        this.matchCache.clear();
        const sortedSummaries = sortSummariesDesc(summaries);
        const activeMatchId = resolveDefaultActiveMatchId(
          sortedSummaries,
          preferredActiveId,
        );
        this.emit({
          status: 'ready',
          loading: false,
          initialized: true,
          error: null,
          summaries: sortedSummaries,
          customScripts: sortCustomScripts(customScripts),
          activeMatchId,
        });
        return sortedSummaries;
      } catch (err) {
        const message =
          err instanceof Error ? err.message : '刷新本地手札失败';
        this.emit({ status: 'error', loading: false, error: message });
        throw err;
      }
    });
  };

  listMatchSummaries = async (): Promise<MatchSummary[]> => {
    if (!this.snapshot.initialized) {
      return this.ensureSeeded();
    }
    return this.snapshot.summaries;
  };

  private setCachedMatch(id: string, match: Match): void {
    if (this.matchCache.has(id)) {
      this.matchCache.delete(id);
    }
    this.matchCache.set(id, match);
    while (this.matchCache.size > MAX_MATCH_CACHE_ENTRIES) {
      const oldestKey = this.matchCache.keys().next().value;
      if (oldestKey === undefined) break;
      this.matchCache.delete(oldestKey);
    }
  }

  getMatch = async (id: string): Promise<Match | null> => {
    const cached = this.matchCache.get(id);
    if (cached) {
      this.setCachedMatch(id, cached);
      return cached;
    }
    const loaded = await this.adapter.getMatch(id);
    if (loaded) {
      this.setCachedMatch(id, loaded);
    }
    return loaded;
  };

  /**
   * Read a match for streaming scans (e.g. local stats) without inserting it
   * into the in-memory LRU cache, preventing heap bloat across 100+ matches.
   */
  readMatchTransient = async (id: string): Promise<Match | null> => {
    const cached = this.matchCache.get(id);
    if (cached) return cached;
    return this.adapter.getMatch(id);
  };

  saveMatch = async (
    match: Match,
    options?: MobileMatchMutationOptions,
  ): Promise<MatchSummary> => {
    return this.enqueueOp(async () => {
      const origin: MobileMatchMutationOrigin = options?.origin ?? 'local';
      const summary = await this.adapter.saveMatch(match);
      this.mutationVersion += 1;
      this.setCachedMatch(match.id, match);

      const nextSummaries = sortSummariesDesc([
        summary,
        ...this.snapshot.summaries.filter((item) => item.id !== summary.id),
      ]);
      const nextActiveId =
        this.snapshot.activeMatchId ??
        resolveDefaultActiveMatchId(nextSummaries, summary.id);

      this.emit({
        status: 'ready',
        loading: false,
        initialized: true,
        error: null,
        summaries: nextSummaries,
        activeMatchId: nextActiveId,
      });
      this.emitMutation({
        kind: 'match-saved',
        id: match.id,
        match,
        origin,
      });
      return summary;
    });
  };

  saveMatchesBatch = async (
    matches: readonly Match[],
    options?: MobileMatchMutationOptions,
  ): Promise<MatchSummary[]> => {
    if (matches.length === 0) return [];
    return this.enqueueOp(async () => {
      const origin: MobileMatchMutationOrigin = options?.origin ?? 'local';
      let savedSummaries: MatchSummary[];
      if (this.adapter.saveMatchesBatch) {
        savedSummaries = await this.adapter.saveMatchesBatch(matches);
      } else {
        savedSummaries = [];
        for (let i = 0; i < matches.length; i += 1) {
          savedSummaries.push(await this.adapter.saveMatch(matches[i]!));
          if (
            (i + 1) % FALLBACK_BATCH_YIELD_CHUNK === 0 &&
            i + 1 < matches.length
          ) {
            await yieldStoreFrame();
          }
        }
      }

      this.mutationVersion += 1;
      const cacheAll = matches.length <= MAX_MATCH_CACHE_ENTRIES;
      for (const match of matches) {
        if (cacheAll || this.matchCache.has(match.id)) {
          this.setCachedMatch(match.id, match);
        }
      }

      const savedIdSet = new Set(savedSummaries.map((s) => s.id));
      const nextSummaries = sortSummariesDesc([
        ...savedSummaries,
        ...this.snapshot.summaries.filter((item) => !savedIdSet.has(item.id)),
      ]);
      const nextActiveId =
        this.snapshot.activeMatchId ??
        resolveDefaultActiveMatchId(nextSummaries, savedSummaries[0]?.id ?? null);

      this.emit({
        status: 'ready',
        loading: false,
        initialized: true,
        error: null,
        summaries: nextSummaries,
        activeMatchId: nextActiveId,
      });

      for (const match of matches) {
        this.emitMutation({
          kind: 'match-saved',
          id: match.id,
          match,
          origin,
        });
      }
      return savedSummaries;
    });
  };

  deleteMatch = async (
    id: string,
    options?: MobileMatchMutationOptions,
  ): Promise<void> => {
    return this.enqueueOp(async () => {
      const origin: MobileMatchMutationOrigin = options?.origin ?? 'local';
      await this.adapter.deleteMatch(id);
      this.mutationVersion += 1;
      this.matchCache.delete(id);

      const nextSummaries = this.snapshot.summaries.filter(
        (item) => item.id !== id,
      );
      const nextActiveId =
        this.snapshot.activeMatchId === id
          ? resolveDefaultActiveMatchId(nextSummaries, null)
          : this.snapshot.activeMatchId;

      if (this.snapshot.activeMatchId === id) {
        try {
          await this.adapter.setPreference(ACTIVE_MATCH_PREF_KEY, nextActiveId);
        } catch {
          // Match deletion already succeeded; keep UI snapshot consistent even if pref persistence throws.
        }
      }

      this.emit({
        summaries: nextSummaries,
        activeMatchId: nextActiveId,
      });
      this.emitMutation({
        kind: 'match-deleted',
        id,
        origin,
      });
    });
  };

  /**
   * Apply a remote sync batch in a single batched adapter transaction and emit
   * exactly one React store snapshot notification to avoid UI re-render storms.
   */
  applyRemoteSyncBatch = async (
    batch: MobileRemoteSyncBatch,
  ): Promise<void> => {
    const saveMatches = batch.saveMatches ?? [];
    const deleteMatchIds = batch.deleteMatchIds ?? [];
    const saveScripts = batch.saveScripts ?? [];
    const deleteScriptIds = batch.deleteScriptIds ?? [];

    if (
      saveMatches.length === 0 &&
      deleteMatchIds.length === 0 &&
      saveScripts.length === 0 &&
      deleteScriptIds.length === 0
    ) {
      return;
    }

    return this.enqueueOp(async () => {
      let savedSummaries: MatchSummary[] = [];
      if (saveMatches.length > 0) {
        if (this.adapter.saveMatchesBatch) {
          savedSummaries = await this.adapter.saveMatchesBatch(saveMatches);
        } else {
          savedSummaries = [];
          for (const match of saveMatches) {
            savedSummaries.push(await this.adapter.saveMatch(match));
          }
        }
        for (const match of saveMatches) {
          this.setCachedMatch(match.id, match);
        }
      }

      if (deleteMatchIds.length > 0) {
        if (this.adapter.deleteMatchesBatch) {
          await this.adapter.deleteMatchesBatch(deleteMatchIds);
        } else {
          for (const id of deleteMatchIds) {
            await this.adapter.deleteMatch(id);
          }
        }
        for (const id of deleteMatchIds) {
          this.matchCache.delete(id);
        }
      }

      if (saveScripts.length > 0) {
        if (this.adapter.saveCustomScriptsBatch) {
          await this.adapter.saveCustomScriptsBatch(saveScripts);
        } else {
          for (const script of saveScripts) {
            await this.adapter.saveCustomScript(script);
          }
        }
      }

      for (const id of deleteScriptIds) {
        await this.adapter.deleteCustomScript(id);
      }

      this.mutationVersion += 1;

      const deletedMatchSet = new Set(deleteMatchIds);
      const savedMatchIdSet = new Set(savedSummaries.map((s) => s.id));
      const nextSummaries = sortSummariesDesc([
        ...savedSummaries,
        ...this.snapshot.summaries.filter(
          (item) => !deletedMatchSet.has(item.id) && !savedMatchIdSet.has(item.id),
        ),
      ]);

      const deletedScriptSet = new Set(deleteScriptIds);
      const savedScriptIdSet = new Set(saveScripts.map((s) => s.id));
      const nextScripts = sortCustomScripts([
        ...saveScripts,
        ...this.snapshot.customScripts.filter(
          (item) =>
            !deletedScriptSet.has(item.id) && !savedScriptIdSet.has(item.id),
        ),
      ]);

      const nextActiveId = resolveDefaultActiveMatchId(
        nextSummaries,
        this.snapshot.activeMatchId,
      );
      if (nextActiveId !== this.snapshot.activeMatchId) {
        try {
          await this.adapter.setPreference(ACTIVE_MATCH_PREF_KEY, nextActiveId);
        } catch {
          // Keep store snapshot consistent even if preference persistence throws.
        }
      }

      this.emit({
        status: 'ready',
        loading: false,
        initialized: true,
        error: null,
        summaries: nextSummaries,
        customScripts: nextScripts,
        activeMatchId: nextActiveId,
      });

      for (const match of saveMatches) {
        this.emitMutation({
          kind: 'match-saved',
          id: match.id,
          match,
          origin: 'remote',
        });
      }
      for (const id of deleteMatchIds) {
        this.emitMutation({
          kind: 'match-deleted',
          id,
          origin: 'remote',
        });
      }
      for (const script of saveScripts) {
        this.emitMutation({
          kind: 'script-saved',
          id: script.id,
          script,
          origin: 'remote',
        });
      }
      for (const id of deleteScriptIds) {
        this.emitMutation({
          kind: 'script-deleted',
          id,
          origin: 'remote',
        });
      }
    });
  };

  setActiveMatchId = async (id: string | null): Promise<void> => {
    return this.enqueueOp(async () => {
      await this.adapter.setPreference(ACTIVE_MATCH_PREF_KEY, id);
      this.emit({ activeMatchId: id });
    });
  };

  listCustomScripts = async (): Promise<SavedCustomScript[]> => {
    return this.enqueueOp(async () => {
      const scripts = sortCustomScripts(await this.adapter.listCustomScripts());
      this.emit({ customScripts: scripts });
      return scripts;
    });
  };

  saveCustomScript = async (
    script: SavedCustomScript,
    options?: MobileMatchMutationOptions,
  ): Promise<void> => {
    return this.enqueueOp(async () => {
      const origin: MobileMatchMutationOrigin = options?.origin ?? 'local';
      await this.adapter.saveCustomScript(script);
      this.mutationVersion += 1;
      const nextScripts = sortCustomScripts([
        script,
        ...this.snapshot.customScripts.filter((item) => item.id !== script.id),
      ]);
      this.emit({ customScripts: nextScripts });
      this.emitMutation({
        kind: 'script-saved',
        id: script.id,
        script,
        origin,
      });
    });
  };

  saveCustomScriptsBatch = async (
    scripts: readonly SavedCustomScript[],
    options?: MobileMatchMutationOptions,
  ): Promise<void> => {
    if (scripts.length === 0) return;
    return this.enqueueOp(async () => {
      const origin: MobileMatchMutationOrigin = options?.origin ?? 'local';
      if (this.adapter.saveCustomScriptsBatch) {
        await this.adapter.saveCustomScriptsBatch(scripts);
      } else {
        for (let i = 0; i < scripts.length; i += 1) {
          await this.adapter.saveCustomScript(scripts[i]!);
          if (
            (i + 1) % FALLBACK_BATCH_YIELD_CHUNK === 0 &&
            i + 1 < scripts.length
          ) {
            await yieldStoreFrame();
          }
        }
      }
      this.mutationVersion += 1;
      const savedIdSet = new Set(scripts.map((s) => s.id));
      const nextScripts = sortCustomScripts([
        ...scripts,
        ...this.snapshot.customScripts.filter(
          (item) => !savedIdSet.has(item.id),
        ),
      ]);
      this.emit({ customScripts: nextScripts });
      for (const script of scripts) {
        this.emitMutation({
          kind: 'script-saved',
          id: script.id,
          script,
          origin,
        });
      }
    });
  };

  deleteCustomScript = async (
    id: string,
    options?: MobileMatchMutationOptions,
  ): Promise<void> => {
    return this.enqueueOp(async () => {
      const origin: MobileMatchMutationOrigin = options?.origin ?? 'local';
      await this.adapter.deleteCustomScript(id);
      this.mutationVersion += 1;
      const nextScripts = this.snapshot.customScripts.filter(
        (item) => item.id !== id,
      );
      this.emit({ customScripts: nextScripts });
      this.emitMutation({
        kind: 'script-deleted',
        id,
        origin,
      });
    });
  };

  getPreference = async <T = unknown>(key: string): Promise<T | null> => {
    return this.adapter.getPreference<T>(key);
  };

  setPreference = async <T = unknown>(
    key: string,
    value: T | null,
  ): Promise<void> => {
    await this.adapter.setPreference<T>(key, value);
  };
}

export function createMobileMatchStore(
  options: MobileMatchStoreOptions = {},
): MobileMatchStore {
  return new MobileMatchStore(options);
}

export const mobileMatchStore: MobileMatchStore = createMobileMatchStore();

export interface UseMobileMatchesResult extends MobileMatchStoreSnapshot {
  ensureSeeded: () => Promise<MatchSummary[]>;
  refresh: () => Promise<MatchSummary[]>;
  getMatch: (id: string) => Promise<Match | null>;
  readMatchTransient: (id: string) => Promise<Match | null>;
  saveMatch: (
    match: Match,
    options?: MobileMatchMutationOptions,
  ) => Promise<MatchSummary>;
  deleteMatch: (
    id: string,
    options?: MobileMatchMutationOptions,
  ) => Promise<void>;
  setActiveMatchId: (id: string | null) => Promise<void>;
  saveCustomScript: (
    script: SavedCustomScript,
    options?: MobileMatchMutationOptions,
  ) => Promise<void>;
  deleteCustomScript: (
    id: string,
    options?: MobileMatchMutationOptions,
  ) => Promise<void>;
}

/**
 * Subscribe a React Native / Web screen to local offline match summaries,
 * custom scripts, and active match state. Auto-seeds an empty store once on mount.
 */
export function useMobileMatches(
  store: MobileMatchStore = mobileMatchStore,
): UseMobileMatchesResult {
  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );

  useEffect(() => {
    if (snapshot.status === 'idle' && !snapshot.initialized) {
      void store.ensureSeeded();
    }
  }, [store, snapshot.initialized, snapshot.status]);

  const ensureSeeded = useCallback(() => store.ensureSeeded(), [store]);
  const refresh = useCallback(() => store.refresh(), [store]);
  const getMatch = useCallback((id: string) => store.getMatch(id), [store]);
  const readMatchTransient = useCallback(
    (id: string) => store.readMatchTransient(id),
    [store],
  );
  const saveMatch = useCallback(
    (match: Match, options?: MobileMatchMutationOptions) =>
      store.saveMatch(match, options),
    [store],
  );
  const deleteMatch = useCallback(
    (id: string, options?: MobileMatchMutationOptions) =>
      store.deleteMatch(id, options),
    [store],
  );
  const setActiveMatchId = useCallback(
    (id: string | null) => store.setActiveMatchId(id),
    [store],
  );
  const saveCustomScript = useCallback(
    (script: SavedCustomScript, options?: MobileMatchMutationOptions) =>
      store.saveCustomScript(script, options),
    [store],
  );
  const deleteCustomScript = useCallback(
    (id: string, options?: MobileMatchMutationOptions) =>
      store.deleteCustomScript(id, options),
    [store],
  );

  return {
    ...snapshot,
    ensureSeeded,
    refresh,
    getMatch,
    readMatchTransient,
    saveMatch,
    deleteMatch,
    setActiveMatchId,
    saveCustomScript,
    deleteCustomScript,
  };
}
