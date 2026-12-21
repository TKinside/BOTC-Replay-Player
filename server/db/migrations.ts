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
  {
    version: 2,
    name: 'phase2_cloud_sync_snapshots_trash',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS script_snapshots (
          content_hash TEXT PRIMARY KEY,
          script_name TEXT NOT NULL,
          script_version TEXT,
          snapshot_json TEXT NOT NULL,
          byte_size INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS user_matches (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          client_id TEXT NOT NULL,
          version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
          title TEXT,
          script_name TEXT NOT NULL,
          script_version TEXT,
          script_hash TEXT NOT NULL REFERENCES script_snapshots(content_hash),
          player_count INTEGER NOT NULL DEFAULT 0,
          event_count INTEGER NOT NULL DEFAULT 0,
          winner TEXT,
          is_sample INTEGER NOT NULL DEFAULT 0,
          visibility TEXT NOT NULL DEFAULT 'private'
            CHECK (visibility IN ('private', 'unlisted', 'public')),
          body_json TEXT NOT NULL,
          client_created_at TEXT NOT NULL,
          client_updated_at TEXT NOT NULL,
          server_updated_at TEXT NOT NULL,
          deleted_at TEXT,
          UNIQUE(user_id, client_id)
        );
        CREATE INDEX IF NOT EXISTS idx_user_matches_user_updated
          ON user_matches (user_id, deleted_at, server_updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_user_matches_user_deleted
          ON user_matches (user_id, deleted_at);
        CREATE INDEX IF NOT EXISTS idx_user_matches_script_hash
          ON user_matches (script_hash);

        CREATE TABLE IF NOT EXISTS match_snapshots (
          id TEXT PRIMARY KEY,
          match_row_id TEXT NOT NULL REFERENCES user_matches(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          match_version INTEGER NOT NULL,
          script_hash TEXT NOT NULL REFERENCES script_snapshots(content_hash),
          title TEXT,
          script_name TEXT NOT NULL,
          player_count INTEGER NOT NULL DEFAULT 0,
          event_count INTEGER NOT NULL DEFAULT 0,
          body_json TEXT NOT NULL,
          reason TEXT NOT NULL DEFAULT 'auto'
            CHECK (reason IN ('auto', 'pre_restore', 'pre_overwrite', 'manual')),
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_match_snapshots_match
          ON match_snapshots (match_row_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_match_snapshots_script_hash
          ON match_snapshots (script_hash);

        CREATE TABLE IF NOT EXISTS user_scripts (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          client_id TEXT NOT NULL,
          version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
          name TEXT NOT NULL,
          script_version TEXT,
          content_hash TEXT,
          snapshot_hash TEXT NOT NULL REFERENCES script_snapshots(content_hash),
          pinned INTEGER NOT NULL DEFAULT 0,
          visibility TEXT NOT NULL DEFAULT 'private'
            CHECK (visibility IN ('private', 'unlisted', 'public')),
          custom_role_actions_json TEXT,
          raw_json TEXT,
          last_used_at TEXT,
          client_created_at TEXT NOT NULL,
          client_updated_at TEXT NOT NULL,
          server_updated_at TEXT NOT NULL,
          deleted_at TEXT,
          UNIQUE(user_id, client_id)
        );
        CREATE INDEX IF NOT EXISTS idx_user_scripts_user_updated
          ON user_scripts (user_id, deleted_at, server_updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_user_scripts_snapshot_hash
          ON user_scripts (snapshot_hash);

        CREATE TABLE IF NOT EXISTS user_preferences (
          user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          version INTEGER NOT NULL DEFAULT 1 CHECK (version >= 1),
          app_settings_json TEXT,
          custom_awards_json TEXT,
          player_aliases_json TEXT,
          official_role_actions_json TEXT,
          updated_at TEXT NOT NULL
        );
      `)
    },
  },
  {
    version: 3,
    name: 'phase3_4_social_shares_media',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS shares (
          id TEXT PRIMARY KEY,
          slug TEXT NOT NULL UNIQUE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          kind TEXT NOT NULL CHECK (kind IN ('match', 'script')),
          client_id TEXT NOT NULL,
          title TEXT,
          script_name TEXT NOT NULL,
          script_version TEXT,
          script_hash TEXT NOT NULL REFERENCES script_snapshots(content_hash),
          body_json TEXT NOT NULL,
          passcode_hash TEXT,
          default_blind INTEGER NOT NULL DEFAULT 0,
          allow_import INTEGER NOT NULL DEFAULT 1,
          view_count INTEGER NOT NULL DEFAULT 0,
          expires_at TEXT,
          revoked_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_shares_user_created
          ON shares (user_id, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_shares_user_kind_client
          ON shares (user_id, kind, client_id);
        CREATE INDEX IF NOT EXISTS idx_shares_script_hash
          ON shares (script_hash);

        CREATE TABLE IF NOT EXISTS user_bookmarks (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          target_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at TEXT NOT NULL,
          PRIMARY KEY (user_id, target_user_id)
        );
        CREATE INDEX IF NOT EXISTS idx_user_bookmarks_user_created
          ON user_bookmarks (user_id, created_at DESC);

        CREATE TABLE IF NOT EXISTS media_assets (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          cos_key TEXT NOT NULL UNIQUE,
          kind TEXT NOT NULL CHECK (kind IN ('avatar', 'event_image')),
          mime_type TEXT NOT NULL,
          byte_size INTEGER NOT NULL DEFAULT 0 CHECK (byte_size >= 0),
          status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'confirmed', 'deleted')),
          created_at TEXT NOT NULL,
          confirmed_at TEXT,
          deleted_at TEXT
        );
        CREATE INDEX IF NOT EXISTS idx_media_assets_user_status
          ON media_assets (user_id, status);
        CREATE INDEX IF NOT EXISTS idx_media_assets_status_created
          ON media_assets (status, created_at);
      `)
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
