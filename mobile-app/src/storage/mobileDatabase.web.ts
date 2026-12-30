import {
  buildMatchSummary,
  type Match,
  type MatchSummary,
  type SavedCustomScript,
} from '../core/sharedEngine';
import type { MobileDatabaseAdapter } from './mobileDatabase';

export const MOBILE_DB_NAME = 'botc-folio-mobile.db';
export const MOBILE_DB_SCHEMA_VERSION = 1;

const STORAGE_PREFIX = 'botc-folio-mobile:v1:';
const SUMMARIES_KEY = `${STORAGE_PREFIX}matchSummaries`;
const SCRIPTS_KEY = `${STORAGE_PREFIX}customScripts`;
const PREFS_KEY = `${STORAGE_PREFIX}preferences`;
const MATCH_KEY_PREFIX = `${STORAGE_PREFIX}match:`;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function resolveDefaultStorage(): StorageLike {
  try {
    if (typeof window === 'undefined') {
      return createMemoryStorage();
    }
    const candidate = window.localStorage as StorageLike | undefined;
    if (
      candidate &&
      typeof candidate.getItem === 'function' &&
      typeof candidate.setItem === 'function' &&
      typeof candidate.removeItem === 'function'
    ) {
      const probeKey = `${STORAGE_PREFIX}__probe__`;
      candidate.setItem(probeKey, '1');
      candidate.removeItem(probeKey);
      return candidate;
    }
  } catch {
    // Fallback to in-memory Map when localStorage is unavailable or blocked.
  }
  return createMemoryStorage();
}

function safeParseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function cloneSerialized<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function sortByUpdatedDesc<T extends { updatedAt: string; id: string }>(
  items: readonly T[],
): T[] {
  return items
    .slice()
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id));
}

function sortCustomScripts(
  items: readonly SavedCustomScript[],
): SavedCustomScript[] {
  return items.slice().sort((a, b) => {
    const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
    if (pinDiff !== 0) return pinDiff;
    return b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id);
  });
}

function isQuotaExceededError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const candidate = err as { name?: unknown; code?: unknown; message?: unknown };
  const name = typeof candidate.name === 'string' ? candidate.name : '';
  const code = typeof candidate.code === 'number' ? candidate.code : 0;
  const message =
    typeof candidate.message === 'string' ? candidate.message : '';
  return (
    name === 'QuotaExceededError' ||
    name === 'NS_ERROR_DOM_QUOTA_REACHED' ||
    code === 22 ||
    code === 1014 ||
    /quota/i.test(message)
  );
}

function toStorageWriteError(err: unknown, fallback: string): Error {
  if (isQuotaExceededError(err)) {
    return new Error(
      '浏览器本地存储空间已满，请先导出备份并清理部分旧对局后重试',
    );
  }
  if (err instanceof Error && err.message.trim().length > 0) {
    return err;
  }
  return new Error(fallback);
}

/**
 * Create a Web / Node / Vitest `MobileDatabaseAdapter` backed by `localStorage`
 * (or an injected `StorageLike` / in-memory `Map` fallback).
 */
export function createWebMobileDatabase(
  storage: StorageLike = resolveDefaultStorage(),
): MobileDatabaseAdapter {
  const safeSetItem = (key: string, value: string, fallback: string): void => {
    try {
      storage.setItem(key, value);
    } catch (err) {
      throw toStorageWriteError(err, fallback);
    }
  };

  const readSummaryMap = (): Record<string, MatchSummary> =>
    safeParseJson<Record<string, MatchSummary>>(
      storage.getItem(SUMMARIES_KEY),
      {},
    );

  const writeSummaryMap = (map: Record<string, MatchSummary>) => {
    safeSetItem(SUMMARIES_KEY, JSON.stringify(map), '更新对局索引到本地存储失败');
  };

  const readScriptsMap = (): Record<string, SavedCustomScript> =>
    safeParseJson<Record<string, SavedCustomScript>>(
      storage.getItem(SCRIPTS_KEY),
      {},
    );

  const writeScriptsMap = (map: Record<string, SavedCustomScript>) => {
    safeSetItem(SCRIPTS_KEY, JSON.stringify(map), '保存自定义剧本到本地存储失败');
  };

  const readPrefsMap = (): Record<string, unknown> =>
    safeParseJson<Record<string, unknown>>(storage.getItem(PREFS_KEY), {});

  const writePrefsMap = (map: Record<string, unknown>) => {
    safeSetItem(PREFS_KEY, JSON.stringify(map), '保存本地偏好设置失败');
  };

  return {
    async listMatchSummaries(): Promise<MatchSummary[]> {
      const map = readSummaryMap();
      return sortByUpdatedDesc(Object.values(map)).map(cloneSerialized);
    },

    async getMatch(id: string): Promise<Match | null> {
      const raw = storage.getItem(`${MATCH_KEY_PREFIX}${id}`);
      const parsed = safeParseJson<Match | null>(raw, null);
      return parsed ? cloneSerialized(parsed) : null;
    },

    async saveMatch(match: Match): Promise<MatchSummary> {
      const summary = buildMatchSummary(match);
      const serializedMatch = JSON.stringify(match);
      const matchKey = `${MATCH_KEY_PREFIX}${match.id}`;
      const previousRawMatch = storage.getItem(matchKey);
      const summaryMap = readSummaryMap();
      summaryMap[match.id] = summary;

      safeSetItem(matchKey, serializedMatch, '保存对局到本地存储失败');

      try {
        writeSummaryMap(summaryMap);
      } catch (err) {
        try {
          if (previousRawMatch === null) {
            storage.removeItem(matchKey);
          } else {
            storage.setItem(matchKey, previousRawMatch);
          }
        } catch {
          // Best-effort rollback when storage is already saturated.
        }
        throw toStorageWriteError(err, '更新对局索引到本地存储失败');
      }

      return cloneSerialized(summary);
    },

    async saveMatchesBatch(matches: readonly Match[]): Promise<MatchSummary[]> {
      if (matches.length === 0) return [];
      const summaryMap = readSummaryMap();
      const saved: MatchSummary[] = [];
      const previousEntries: Array<{ key: string; prev: string | null }> = [];
      const seenKeys = new Set<string>();

      const rollbackMatches = () => {
        for (let i = previousEntries.length - 1; i >= 0; i -= 1) {
          const entry = previousEntries[i]!;
          try {
            if (entry.prev === null) {
              storage.removeItem(entry.key);
            } else {
              storage.setItem(entry.key, entry.prev);
            }
          } catch {
            // Best-effort rollback when storage is already saturated.
          }
        }
      };

      try {
        for (const match of matches) {
          const summary = buildMatchSummary(match);
          const matchKey = `${MATCH_KEY_PREFIX}${match.id}`;
          if (!seenKeys.has(matchKey)) {
            seenKeys.add(matchKey);
            previousEntries.push({
              key: matchKey,
              prev: storage.getItem(matchKey),
            });
          }
          safeSetItem(matchKey, JSON.stringify(match), '批量保存对局到本地存储失败');
          summaryMap[match.id] = summary;
          saved.push(cloneSerialized(summary));
        }
        writeSummaryMap(summaryMap);
        return saved;
      } catch (err) {
        rollbackMatches();
        throw toStorageWriteError(err, '批量保存对局到本地存储失败');
      }
    },

    async deleteMatch(id: string): Promise<void> {
      storage.removeItem(`${MATCH_KEY_PREFIX}${id}`);
      const summaryMap = readSummaryMap();
      if (id in summaryMap) {
        delete summaryMap[id];
        writeSummaryMap(summaryMap);
      }
    },

    async deleteMatchesBatch(ids: readonly string[]): Promise<void> {
      if (ids.length === 0) return;
      const summaryMap = readSummaryMap();
      let changed = false;
      for (const id of ids) {
        storage.removeItem(`${MATCH_KEY_PREFIX}${id}`);
        if (id in summaryMap) {
          delete summaryMap[id];
          changed = true;
        }
      }
      if (changed) {
        writeSummaryMap(summaryMap);
      }
    },

    async listCustomScripts(): Promise<SavedCustomScript[]> {
      const map = readScriptsMap();
      return sortCustomScripts(Object.values(map)).map(cloneSerialized);
    },

    async saveCustomScript(script: SavedCustomScript): Promise<void> {
      const map = readScriptsMap();
      map[script.id] = cloneSerialized(script);
      writeScriptsMap(map);
    },

    async saveCustomScriptsBatch(
      scripts: readonly SavedCustomScript[],
    ): Promise<void> {
      if (scripts.length === 0) return;
      const map = readScriptsMap();
      for (const script of scripts) {
        map[script.id] = cloneSerialized(script);
      }
      writeScriptsMap(map);
    },

    async deleteCustomScript(id: string): Promise<void> {
      const map = readScriptsMap();
      if (id in map) {
        delete map[id];
        writeScriptsMap(map);
      }
    },

    async getPreference<T = unknown>(key: string): Promise<T | null> {
      const map = readPrefsMap();
      if (!(key in map) || map[key] === undefined || map[key] === null) {
        return null;
      }
      return cloneSerialized(map[key] as T);
    },

    async setPreference<T = unknown>(
      key: string,
      value: T | null,
    ): Promise<void> {
      const map = readPrefsMap();
      if (value === null || value === undefined) {
        delete map[key];
      } else {
        map[key] = cloneSerialized(value);
      }
      writePrefsMap(map);
    },
  };
}

let cachedAdapter: MobileDatabaseAdapter | null = null;

export function getMobileDatabase(): MobileDatabaseAdapter {
  if (!cachedAdapter) {
    cachedAdapter = createWebMobileDatabase();
  }
  return cachedAdapter;
}

export const mobileDatabase: MobileDatabaseAdapter = getMobileDatabase();
