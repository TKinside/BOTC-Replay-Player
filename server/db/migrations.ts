import type { DatabaseSync } from 'node:sqlite'

export interface MigrationDefinition {
  version: number
  name: string
  up: (db: DatabaseSync, nowIso: string) => void
}

export interface MigrationRunResult {
  appliedVersions: number[]
  currentVersion: number
}

const DEFAULT_MATCH_QUOTA = 500
const DEFAULT_SCRIPT_QUOTA = 200
const DEFAULT_MEDIA_QUOTA_BYTES = 50 * 1024 * 1024

export const SERVER_MIGRATIONS: readonly MigrationDefinition[] = [
  {
    version: 1,
    name: 'phase1_accounts_invites_backups',
    up(db, nowIso) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS site_settings (
          key TEXT PRIMARY KEY,
          value_json TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS invite_codes (
          id TEXT PRIMARY KEY,
          code_prefix TEXT NOT NULL,
          code_hash TEXT NOT NULL UNIQUE,
          note TEXT,
          max_uses INTEGER NOT NULL CHECK (max_uses >= 1),
          used_count INTEGER NOT NULL DEFAULT 0 CHECK (used_count >= 0),
          expires_at TEXT,
          revoked_at TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_invite_codes_created
          ON invite_codes (created_at DESC);

        CREATE TABLE IF NOT EXISTS users (
          id TEXT PRIMARY KEY,
          handle TEXT NOT NULL UNIQUE,
          display_name TEXT NOT NULL,
          bio TEXT NOT NULL DEFAULT '',
          avatar_key TEXT,
          email TEXT UNIQUE,
          email_verified INTEGER NOT NULL DEFAULT 0,
          password_hash TEXT NOT NULL,
          recovery_hashes_json TEXT NOT NULL DEFAULT '[]',
          profile_visibility TEXT NOT NULL DEFAULT 'private'
            CHECK (profile_visibility IN ('private', 'logged_in', 'public')),
          show_stats_on_profile INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'active'
            CHECK (status IN ('active', 'suspended')),
          quota_matches INTEGER NOT NULL DEFAULT ${DEFAULT_MATCH_QUOTA},
          quota_scripts INTEGER NOT NULL DEFAULT ${DEFAULT_SCRIPT_QUOTA},
          quota_media_bytes INTEGER NOT NULL DEFAULT ${DEFAULT_MEDIA_QUOTA_BYTES},
          used_media_bytes INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_users_created
          ON users (created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_users_public_lookup
          ON users (profile_visibility, status, handle, display_name);

        CREATE TABLE IF NOT EXISTS user_sessions (
          token_hash TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          user_agent TEXT,
          expires_at TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_user_sessions_user
          ON user_sessions (user_id);
        CREATE INDEX IF NOT EXISTS idx_user_sessions_expires
          ON user_sessions (expires_at);

        CREATE TABLE IF NOT EXISTS backup_runs (
          id TEXT PRIMARY KEY,
          trigger TEXT NOT NULL CHECK (trigger IN ('auto', 'manual')),
          status TEXT NOT NULL CHECK (status IN ('success', 'failed', 'skipped')),
          cos_key TEXT,
          byte_size INTEGER,
          duration_ms INTEGER NOT NULL DEFAULT 0,
          error_message TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_backup_runs_created
          ON backup_runs (created_at DESC);
      `)

      db.prepare(`
        INSERT OR IGNORE INTO site_settings (key, value_json, updated_at)
        VALUES ('registration_mode', '"invite_only"', ?)
      `).run(nowIso)
    },
  },
]

/** Apply pending SQLite schema migrations sequentially inside atomic transactions. */
export function runServerMigrations(
  db: DatabaseSync,
  nowIso = new Date().toISOString(),
): MigrationRunResult {
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL
    );
  `)

  const existingRows = db
    .prepare('SELECT version FROM schema_migrations ORDER BY version ASC')
    .all() as unknown as Array<{ version: number }>
  const appliedSet = new Set(existingRows.map((row) => Number(row.version)))
  const appliedVersions: number[] = []
  let currentVersion =
    existingRows.length > 0
      ? Number(existingRows[existingRows.length - 1]!.version)
      : 0

  const recordStmt = db.prepare(`
    INSERT INTO schema_migrations (version, name, applied_at)
    VALUES (?, ?, ?)
  `)

  for (const migration of SERVER_MIGRATIONS) {
    if (appliedSet.has(migration.version)) continue
    db.exec('BEGIN IMMEDIATE')
    try {
      migration.up(db, nowIso)
      recordStmt.run(migration.version, migration.name, nowIso)
      db.exec('COMMIT')
      appliedVersions.push(migration.version)
      currentVersion = Math.max(currentVersion, migration.version)
    } catch (err) {
      try {
        db.exec('ROLLBACK')
      } catch {
        // Ignore rollback failure when transaction is already closed
      }
      throw err
    }
  }

  return { appliedVersions, currentVersion }
}
