import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import {
  buildMatchSummary,
  type Match,
  type MatchSummary,
  type SavedCustomScript,
} from '../core/sharedEngine';
import type { MobileDatabaseAdapter } from './mobileDatabase';

export const MOBILE_DB_NAME = 'botc-folio-mobile.db';
export const MOBILE_DB_SCHEMA_VERSION = 1;

interface PayloadRow {
  payload: string;
}

interface PrefRow {
  value: string;
}

interface UserVersionRow {
  user_version: number;
}

function initializeDatabase(db: SQLiteDatabase): void {
  const versionRow = db.getFirstSync<UserVersionRow>('PRAGMA user_version');
  const currentVersion = versionRow?.user_version ?? 0;

  if (currentVersion < MOBILE_DB_SCHEMA_VERSION) {
    db.execSync(`
      PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS matches (
        id TEXT PRIMARY KEY NOT NULL,
        updated_at TEXT NOT NULL,
        payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS match_summaries (
        id TEXT PRIMARY KEY NOT NULL,
        updated_at TEXT NOT NULL,
        payload TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_match_summaries_updated_at
        ON match_summaries(updated_at DESC);
      CREATE TABLE IF NOT EXISTS custom_scripts (
        id TEXT PRIMARY KEY NOT NULL,
        updated_at TEXT NOT NULL,
        payload TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS preferences (
        key TEXT PRIMARY KEY NOT NULL,
        value TEXT NOT NULL
      );
      PRAGMA user_version = ${MOBILE_DB_SCHEMA_VERSION};
    `);
  }
}

function parseRows<T>(rows: readonly PayloadRow[]): T[] {
  const out: T[] = [];
  for (const row of rows) {
    try {
      out.push(JSON.parse(row.payload) as T);
    } catch {
      // Skip malformed legacy rows without blocking the folio list.
    }
  }
  return out;
}

/**
 * Create a native SQLite `MobileDatabaseAdapter` backed by `expo-sqlite`
 * (`botc-folio-mobile.db`, `PRAGMA user_version = 1`).
 */
export function createNativeMobileDatabase(
  dbName: string = MOBILE_DB_NAME,
): MobileDatabaseAdapter {
  let dbInstance: SQLiteDatabase | null = null;

  const getDb = (): SQLiteDatabase => {
    if (!dbInstance) {
      dbInstance = openDatabaseSync(dbName);
      initializeDatabase(dbInstance);
    }
    return dbInstance;
  };

  return {
    async listMatchSummaries(): Promise<MatchSummary[]> {
      const db = getDb();
      const rows = db.getAllSync<PayloadRow>(
        'SELECT payload FROM match_summaries ORDER BY updated_at DESC, id DESC',
      );
      return parseRows<MatchSummary>(rows);
    },

    async getMatch(id: string): Promise<Match | null> {
      const db = getDb();
      const row = db.getFirstSync<PayloadRow>(
        'SELECT payload FROM matches WHERE id = ?',
        [id],
      );
      if (!row) return null;
      try {
        return JSON.parse(row.payload) as Match;
      } catch {
        return null;
      }
    },

    async saveMatch(match: Match): Promise<MatchSummary> {
      const db = getDb();
      const summary = buildMatchSummary(match);
      const matchPayload = JSON.stringify(match);
      const summaryPayload = JSON.stringify(summary);

      db.withTransactionSync(() => {
        db.runSync(
          'INSERT OR REPLACE INTO matches (id, updated_at, payload) VALUES (?, ?, ?)',
          [match.id, match.updatedAt, matchPayload],
        );
        db.runSync(
          'INSERT OR REPLACE INTO match_summaries (id, updated_at, payload) VALUES (?, ?, ?)',
          [summary.id, summary.updatedAt, summaryPayload],
        );
      });

      return summary;
    },

    async deleteMatch(id: string): Promise<void> {
      const db = getDb();
      db.withTransactionSync(() => {
        db.runSync('DELETE FROM matches WHERE id = ?', [id]);
        db.runSync('DELETE FROM match_summaries WHERE id = ?', [id]);
      });
    },

    async listCustomScripts(): Promise<SavedCustomScript[]> {
      const db = getDb();
      const rows = db.getAllSync<PayloadRow>(
        'SELECT payload FROM custom_scripts ORDER BY updated_at DESC, id DESC',
      );
      const scripts = parseRows<SavedCustomScript>(rows);
      return scripts.sort((a, b) => {
        const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
        if (pinDiff !== 0) return pinDiff;
        return b.updatedAt.localeCompare(a.updatedAt) || b.id.localeCompare(a.id);
      });
    },

    async saveCustomScript(script: SavedCustomScript): Promise<void> {
      const db = getDb();
      db.runSync(
        'INSERT OR REPLACE INTO custom_scripts (id, updated_at, payload) VALUES (?, ?, ?)',
        [script.id, script.updatedAt, JSON.stringify(script)],
      );
    },

    async deleteCustomScript(id: string): Promise<void> {
      const db = getDb();
      db.runSync('DELETE FROM custom_scripts WHERE id = ?', [id]);
    },

    async getPreference<T = unknown>(key: string): Promise<T | null> {
      const db = getDb();
      const row = db.getFirstSync<PrefRow>(
        'SELECT value FROM preferences WHERE key = ?',
        [key],
      );
      if (!row) return null;
      try {
        return JSON.parse(row.value) as T;
      } catch {
        return null;
      }
    },

    async setPreference<T = unknown>(
      key: string,
      value: T | null,
    ): Promise<void> {
      const db = getDb();
      if (value === null || value === undefined) {
        db.runSync('DELETE FROM preferences WHERE key = ?', [key]);
        return;
      }
      db.runSync(
        'INSERT OR REPLACE INTO preferences (key, value) VALUES (?, ?)',
        [key, JSON.stringify(value)],
      );
    },
  };
}

let cachedAdapter: MobileDatabaseAdapter | null = null;

export function getMobileDatabase(): MobileDatabaseAdapter {
  if (!cachedAdapter) {
    cachedAdapter = createNativeMobileDatabase();
  }
  return cachedAdapter;
}

export const mobileDatabase: MobileDatabaseAdapter = getMobileDatabase();
