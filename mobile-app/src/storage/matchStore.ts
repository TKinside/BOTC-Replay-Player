import { useCallback, useEffect, useSyncExternalStore } from 'react';
import type {
  Match,
  MatchSummary,
  SavedCustomScript,
} from '../core/sharedEngine';
import {
  PREVIEW_ACTIVE_MATCH,
  PREVIEW_ARCHIVE_MATCHES,
} from '../data/previewFixtures';
import {
  mobileDatabase,
  type MobileDatabaseAdapter,
} from './mobileDatabase';

const SEEDED_PREF_KEY = 'mobile.seeded.v1';
const ACTIVE_MATCH_PREF_KEY = 'mobile.activeMatchId.v1';
const SEED_ARCHIVE_COUNT = 3;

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

export interface MobileMatchStoreOptions {
  adapter?: MobileDatabaseAdapter;
  seedMatches?: readonly Match[];
}

function getDefaultSeedMatches(): Match[] {
  return [
    PREVIEW_ACTIVE_MATCH,
    ...PREVIEW_ARCHIVE_MATCHES.slice(0, SEED_ARCHIVE_COUNT),
  ];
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
 * Seeds an empty first-run database once with `PREVIEW_ACTIVE_MATCH` + 3 representative archive matches.
 */
export class MobileMatchStore {
  private readonly adapter: MobileDatabaseAdapter;
  private readonly seedMatches: readonly Match[];
  private readonly listeners = new Set<() => void>();
  private readonly mutationListeners = new Set<
    (event: MobileMatchStoreMutation) => void
  >();
  private readonly matchCache = new Map<string, Match>();
  private seedPromise: Promise<MatchSummary[]> | null = null;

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
    this.seedMatches = options.seedMatches ?? getDefaultSeedMatches();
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
   * Ensure the local database has been initialized and seeded once if completely empty.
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

    this.seedPromise = (async () => {
      try {
        const [seededFlag, existingSummaries] = await Promise.all([
          this.adapter.getPreference<boolean>(SEEDED_PREF_KEY),
          this.adapter.listMatchSummaries(),
        ]);

        let summaries = existingSummaries;
        if (!seededFlag && existingSummaries.length === 0) {
          const seededSummaries: MatchSummary[] = [];
          for (const match of this.seedMatches) {
            const summary = await this.adapter.saveMatch(match);
            this.matchCache.set(match.id, match);
            seededSummaries.push(summary);
          }
          await this.adapter.setPreference(SEEDED_PREF_KEY, true);
          const defaultActive = this.seedMatches[0]?.id ?? null;
          if (defaultActive) {
            await this.adapter.setPreference(ACTIVE_MATCH_PREF_KEY, defaultActive);
          }
          summaries = sortSummariesDesc(seededSummaries);
        } else if (!seededFlag && existingSummaries.length > 0) {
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
    })();

    return this.seedPromise;
  };

  /** Reload match summaries, custom scripts, and active selection from storage. */
  refresh = async (): Promise<MatchSummary[]> => {
    this.emit({ status: 'loading', loading: true, error: null });
    try {
      const [summaries, customScripts, preferredActiveId] = await Promise.all([
        this.adapter.listMatchSummaries(),
        this.adapter.listCustomScripts(),
        this.adapter.getPreference<string>(ACTIVE_MATCH_PREF_KEY),
      ]);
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
  };

  listMatchSummaries = async (): Promise<MatchSummary[]> => {
    if (!this.snapshot.initialized) {
      return this.ensureSeeded();
    }
    return this.snapshot.summaries;
  };

  getMatch = async (id: string): Promise<Match | null> => {
    const cached = this.matchCache.get(id);
    if (cached) return cached;
    const loaded = await this.adapter.getMatch(id);
    if (loaded) {
      this.matchCache.set(id, loaded);
    }
    return loaded;
  };

  saveMatch = async (
    match: Match,
    options?: MobileMatchMutationOptions,
  ): Promise<MatchSummary> => {
    const origin: MobileMatchMutationOrigin = options?.origin ?? 'local';
    const summary = await this.adapter.saveMatch(match);
    this.matchCache.set(match.id, match);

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
  };

  deleteMatch = async (
    id: string,
    options?: MobileMatchMutationOptions,
  ): Promise<void> => {
    const origin: MobileMatchMutationOrigin = options?.origin ?? 'local';
    await this.adapter.deleteMatch(id);
    this.matchCache.delete(id);

    const nextSummaries = this.snapshot.summaries.filter(
      (item) => item.id !== id,
    );
    const nextActiveId =
      this.snapshot.activeMatchId === id
        ? resolveDefaultActiveMatchId(nextSummaries, null)
        : this.snapshot.activeMatchId;

    if (this.snapshot.activeMatchId === id) {
      await this.adapter.setPreference(ACTIVE_MATCH_PREF_KEY, nextActiveId);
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
  };

  setActiveMatchId = async (id: string | null): Promise<void> => {
    await this.adapter.setPreference(ACTIVE_MATCH_PREF_KEY, id);
    this.emit({ activeMatchId: id });
  };

  listCustomScripts = async (): Promise<SavedCustomScript[]> => {
    const scripts = sortCustomScripts(await this.adapter.listCustomScripts());
    this.emit({ customScripts: scripts });
    return scripts;
  };

  saveCustomScript = async (
    script: SavedCustomScript,
    options?: MobileMatchMutationOptions,
  ): Promise<void> => {
    const origin: MobileMatchMutationOrigin = options?.origin ?? 'local';
    await this.adapter.saveCustomScript(script);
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
  };

  deleteCustomScript = async (
    id: string,
    options?: MobileMatchMutationOptions,
  ): Promise<void> => {
    const origin: MobileMatchMutationOrigin = options?.origin ?? 'local';
    await this.adapter.deleteCustomScript(id);
    const nextScripts = this.snapshot.customScripts.filter(
      (item) => item.id !== id,
    );
    this.emit({ customScripts: nextScripts });
    this.emitMutation({
      kind: 'script-deleted',
      id,
      origin,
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
    saveMatch,
    deleteMatch,
    setActiveMatchId,
    saveCustomScript,
    deleteCustomScript,
  };
}
