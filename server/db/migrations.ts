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
  {
    version: 4,
    name: 'phase4_5_user_groups',
    up(db, nowIso) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS user_groups (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL UNIQUE,
          description TEXT NOT NULL DEFAULT '',
          is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0, 1)),
          quota_matches INTEGER NOT NULL DEFAULT 100 CHECK (quota_matches >= 1),
          quota_scripts INTEGER NOT NULL DEFAULT 50 CHECK (quota_scripts >= 1),
          quota_media_bytes INTEGER NOT NULL DEFAULT 10485760 CHECK (quota_media_bytes >= 0),
          quota_shares INTEGER NOT NULL DEFAULT 20 CHECK (quota_shares >= 0),
          allow_public_profile INTEGER NOT NULL DEFAULT 1 CHECK (allow_public_profile IN (0, 1)),
          show_badge INTEGER NOT NULL DEFAULT 0 CHECK (show_badge IN (0, 1)),
          badge_tone TEXT NOT NULL DEFAULT 'neutral'
            CHECK (badge_tone IN ('neutral', 'crystal', 'brass', 'crimson', 'sage')),
          sort_order INTEGER NOT NULL DEFAULT 100,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_user_groups_single_default
          ON user_groups (is_default) WHERE is_default = 1;
      `)

      const seedGroupStmt = db.prepare(`
        INSERT OR IGNORE INTO user_groups (
          id, name, description, is_default,
          quota_matches, quota_scripts, quota_media_bytes, quota_shares,
          allow_public_profile, show_badge, badge_tone, sort_order,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      seedGroupStmt.run(
        'member',
        '普通用户',
        '开放注册用户的默认分组',
        1,
        100,
        50,
        10 * 1024 * 1024,
        20,
        1,
        0,
        'neutral',
        10,
        nowIso,
        nowIso,
      )
      seedGroupStmt.run(
        'core',
        '核心群友',
        '内测群友与活跃说书人',
        0,
        500,
        200,
        50 * 1024 * 1024,
        200,
        1,
        1,
        'crystal',
        20,
        nowIso,
        nowIso,
      )
      seedGroupStmt.run(
        'vip',
        '特邀说书人',
        '高配额特邀与合作说书人',
        0,
        2000,
        500,
        200 * 1024 * 1024,
        500,
        1,
        1,
        'brass',
        30,
        nowIso,
        nowIso,
      )

      db.exec(`
        ALTER TABLE users ADD COLUMN group_id TEXT NOT NULL DEFAULT 'member';
        UPDATE users SET group_id = 'core';
        CREATE INDEX IF NOT EXISTS idx_users_group ON users (group_id);

        ALTER TABLE invite_codes ADD COLUMN group_id TEXT REFERENCES user_groups(id) ON DELETE SET NULL;
        CREATE INDEX IF NOT EXISTS idx_invite_codes_group ON invite_codes (group_id);
      `)
    },
  },
  {
    version: 5,
    name: 'phase5_global_stats_facts',
    up(db) {
      db.exec(`
        ALTER TABLE users ADD COLUMN stats_opt_in INTEGER NOT NULL DEFAULT 0 CHECK (stats_opt_in IN (0, 1));
        ALTER TABLE users ADD COLUMN stats_excluded INTEGER NOT NULL DEFAULT 0 CHECK (stats_excluded IN (0, 1));
        ALTER TABLE user_matches ADD COLUMN include_in_global_stats INTEGER NOT NULL DEFAULT 0 CHECK (include_in_global_stats IN (0, 1));
        CREATE INDEX IF NOT EXISTS idx_user_matches_global_stats
          ON user_matches (include_in_global_stats, deleted_at, user_id);

        CREATE TABLE IF NOT EXISTS match_stats_facts (
          match_row_id TEXT PRIMARY KEY REFERENCES user_matches(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          played_at TEXT NOT NULL,
          played_month TEXT NOT NULL,
          player_count INTEGER NOT NULL DEFAULT 0,
          player_bucket TEXT NOT NULL
            CHECK (player_bucket IN ('lt5', '5-6', '7-9', '10-12', '13+')),
          assigned_role_count INTEGER NOT NULL DEFAULT 0,
          effective_winner TEXT NOT NULL
            CHECK (effective_winner IN ('good', 'evil', 'draw', 'custom', 'ended', 'ongoing')),
          script_key TEXT NOT NULL,
          script_name_zh TEXT NOT NULL,
          script_name_en TEXT NOT NULL,
          script_origin TEXT NOT NULL CHECK (script_origin IN ('official', 'custom')),
          script_fingerprint TEXT NOT NULL,
          script_version TEXT,
          is_official_script INTEGER NOT NULL DEFAULT 0 CHECK (is_official_script IN (0, 1)),
          is_eligible INTEGER NOT NULL DEFAULT 0 CHECK (is_eligible IN (0, 1)),
          dedupe_signature TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_match_stats_facts_eligible_played
          ON match_stats_facts (is_eligible, played_at DESC, user_id);
        CREATE INDEX IF NOT EXISTS idx_match_stats_facts_script
          ON match_stats_facts (is_eligible, script_key, player_bucket, played_at);
        CREATE INDEX IF NOT EXISTS idx_match_stats_facts_user
          ON match_stats_facts (user_id, is_eligible);

        CREATE TABLE IF NOT EXISTS match_role_facts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          match_row_id TEXT NOT NULL REFERENCES user_matches(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          script_key TEXT NOT NULL,
          role_key TEXT NOT NULL,
          role_name_zh TEXT NOT NULL,
          role_name_en TEXT NOT NULL,
          role_faction TEXT NOT NULL,
          is_official_role INTEGER NOT NULL DEFAULT 0 CHECK (is_official_role IN (0, 1)),
          final_alignment TEXT NOT NULL
            CHECK (final_alignment IN ('good', 'evil', 'custom', 'unknown')),
          won INTEGER,
          survived INTEGER NOT NULL DEFAULT 0 CHECK (survived IN (0, 1))
        );
        CREATE INDEX IF NOT EXISTS idx_match_role_facts_match
          ON match_role_facts (match_row_id);
        CREATE INDEX IF NOT EXISTS idx_match_role_facts_role
          ON match_role_facts (role_key, script_key, user_id);
        CREATE INDEX IF NOT EXISTS idx_match_role_facts_faction
          ON match_role_facts (role_faction, is_official_role, role_key);
      `)
    },
  },
  {
    version: 6,
    name: 'phase6_default_public_profiles',
    up(db) {
      db.exec(`
        UPDATE users
        SET profile_visibility = 'public', show_stats_on_profile = 1
        WHERE profile_visibility = 'private';
        CREATE INDEX IF NOT EXISTS idx_user_matches_public_feed
          ON user_matches (visibility, deleted_at, is_sample, client_updated_at DESC);
      `)
    },
  },
  {
    version: 7,
    name: 'phase7_user_folio_title',
    up(db) {
      const cols = db
        .prepare('PRAGMA table_info(users)')
        .all() as unknown as Array<{ name: string }>
      if (!cols.some((c) => c.name === 'folio_title')) {
        db.exec("ALTER TABLE users ADD COLUMN folio_title TEXT NOT NULL DEFAULT '';")
      }
    },
  },
  {
    version: 8,
    name: 'phase8_sync_and_social_perf_indexes',
    up(db) {
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_user_matches_user_server_updated
          ON user_matches (user_id, server_updated_at);
        CREATE INDEX IF NOT EXISTS idx_user_scripts_user_server_updated
          ON user_scripts (user_id, server_updated_at);
      `)
    },
  },
  {
    version: 9,
    name: 'phase9_user_group_experimental_features',
    up(db) {
      const cols = db
        .prepare('PRAGMA table_info(user_groups)')
        .all() as unknown as Array<{ name: string }>
      const hasExperimental = cols.some((c) => c.name === 'experimental_features')
      if (!hasExperimental) {
        db.exec(
          "ALTER TABLE user_groups ADD COLUMN experimental_features TEXT NOT NULL DEFAULT '[]';",
        )
      }
      if (cols.some((c) => c.name === 'allow_live_bridge')) {
        db.exec(`
          UPDATE user_groups
          SET experimental_features = '["grimoire_live_bridge"]'
          WHERE allow_live_bridge = 1 AND experimental_features = '[]';
        `)
      }
    },
  },
  {
    version: 10,
    name: 'phase10_script_maker_community_and_packs',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS maker_community_scripts (
          id TEXT PRIMARY KEY,
          slug TEXT NOT NULL UNIQUE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          title TEXT NOT NULL,
          subtitle TEXT NOT NULL DEFAULT '',
          author_name TEXT NOT NULL DEFAULT '',
          summary TEXT NOT NULL DEFAULT '',
          role_set TEXT NOT NULL DEFAULT 'official' CHECK (
            role_set IN ('official', 'huadeng', 'shanyu', 'experimental', 'homebrew', 'mixed')
          ),
          player_count_label TEXT NOT NULL DEFAULT '7-15人',
          difficulty TEXT NOT NULL DEFAULT 'normal' CHECK (
            difficulty IN ('beginner', 'normal', 'advanced')
          ),
          tags_json TEXT NOT NULL DEFAULT '[]',
          role_count INTEGER NOT NULL DEFAULT 0,
          script_json TEXT NOT NULL,
          design_json TEXT NOT NULL DEFAULT '{}',
          cover_filename TEXT,
          view_count INTEGER NOT NULL DEFAULT 0,
          like_count INTEGER NOT NULL DEFAULT 0,
          bookmark_count INTEGER NOT NULL DEFAULT 0,
          is_pinned INTEGER NOT NULL DEFAULT 0 CHECK (is_pinned IN (0, 1)),
          status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'hidden')),
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE INDEX IF NOT EXISTS idx_maker_community_feed
          ON maker_community_scripts (status, is_pinned DESC, updated_at DESC);

        CREATE INDEX IF NOT EXISTS idx_maker_community_user
          ON maker_community_scripts (user_id, updated_at DESC);

        CREATE TABLE IF NOT EXISTS maker_script_interactions (
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          script_id TEXT NOT NULL REFERENCES maker_community_scripts(id) ON DELETE CASCADE,
          kind TEXT NOT NULL CHECK (kind IN ('like', 'bookmark')),
          created_at TEXT NOT NULL,
          PRIMARY KEY (user_id, script_id, kind)
        );

        CREATE TABLE IF NOT EXISTS maker_role_packs (
          id TEXT PRIMARY KEY,
          slug TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          roles_json TEXT NOT NULL,
          role_count INTEGER NOT NULL DEFAULT 0,
          enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1)),
          sort_order INTEGER NOT NULL DEFAULT 100,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
      `)
    },
  },
  {
    version: 11,
    name: 'phase11_mobile_app_releases',
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS app_releases (
          id TEXT PRIMARY KEY,
          platform TEXT NOT NULL CHECK (platform IN ('android', 'ios')),
          channel TEXT NOT NULL DEFAULT 'stable',
          version_name TEXT NOT NULL,
          version_code INTEGER NOT NULL CHECK (version_code >= 1),
          min_supported_code INTEGER NOT NULL DEFAULT 1 CHECK (min_supported_code >= 1),
          force_update INTEGER NOT NULL DEFAULT 0 CHECK (force_update IN (0, 1)),
          release_notes TEXT NOT NULL DEFAULT '',
          cos_key TEXT NOT NULL,
          sha256 TEXT NOT NULL,
          file_size INTEGER NOT NULL DEFAULT 0 CHECK (file_size >= 0),
          status TEXT NOT NULL DEFAULT 'draft'
            CHECK (status IN ('draft', 'published', 'archived')),
          published_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_app_releases_lookup
          ON app_releases (platform, channel, status, version_code DESC);

        CREATE TABLE IF NOT EXISTS app_ota_bundles (
          id TEXT PRIMARY KEY,
          platform TEXT NOT NULL CHECK (platform IN ('android', 'ios')),
          channel TEXT NOT NULL DEFAULT 'stable',
          runtime_version TEXT NOT NULL,
          bundle_version TEXT NOT NULL,
          release_notes TEXT NOT NULL DEFAULT '',
          manifest_json TEXT NOT NULL,
          cos_prefix TEXT NOT NULL,
          sha256 TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'draft'
            CHECK (status IN ('draft', 'published', 'archived')),
          published_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_app_ota_bundles_lookup
          ON app_ota_bundles (platform, channel, runtime_version, status, published_at DESC);
      `)
    },
  },
  {
    version: 12,
    name: 'phase12_community_comments_claims_notifications',
    up(db) {
      const matchCols = db
        .prepare('PRAGMA table_info(user_matches)')
        .all() as unknown as Array<{ name: string }>
      if (!matchCols.some((c) => c.name === 'comments_enabled')) {
        db.exec(
          'ALTER TABLE user_matches ADD COLUMN comments_enabled INTEGER NOT NULL DEFAULT 1 CHECK (comments_enabled IN (0, 1));',
        )
      }
      if (!matchCols.some((c) => c.name === 'claim_mode')) {
        db.exec(
          "ALTER TABLE user_matches ADD COLUMN claim_mode TEXT NOT NULL DEFAULT 'approval' CHECK (claim_mode IN ('approval', 'instant', 'closed'));",
        )
      }

      db.exec(`
        CREATE TABLE IF NOT EXISTS match_comments (
          id TEXT PRIMARY KEY,
          match_row_id TEXT NOT NULL REFERENCES user_matches(id) ON DELETE CASCADE,
          owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          match_client_id TEXT NOT NULL,
          author_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          parent_comment_id TEXT REFERENCES match_comments(id) ON DELETE CASCADE,
          reply_to_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          body TEXT NOT NULL,
          is_pinned INTEGER NOT NULL DEFAULT 0 CHECK (is_pinned IN (0, 1)),
          like_count INTEGER NOT NULL DEFAULT 0 CHECK (like_count >= 0),
          deleted_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_match_comments_match
          ON match_comments (match_row_id, deleted_at, is_pinned DESC, created_at ASC);
        CREATE INDEX IF NOT EXISTS idx_match_comments_parent
          ON match_comments (parent_comment_id, deleted_at, created_at ASC);
        CREATE INDEX IF NOT EXISTS idx_match_comments_created
          ON match_comments (created_at DESC);

        CREATE TABLE IF NOT EXISTS match_comment_likes (
          comment_id TEXT NOT NULL REFERENCES match_comments(id) ON DELETE CASCADE,
          user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          created_at TEXT NOT NULL,
          PRIMARY KEY (comment_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS match_seat_claims (
          id TEXT PRIMARY KEY,
          match_row_id TEXT NOT NULL REFERENCES user_matches(id) ON DELETE CASCADE,
          owner_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          match_client_id TEXT NOT NULL,
          seat_player_id TEXT NOT NULL,
          seat_index INTEGER NOT NULL DEFAULT 0,
          seat_name_snapshot TEXT NOT NULL DEFAULT '',
          role_id_snapshot TEXT,
          role_name_snapshot TEXT,
          faction_snapshot TEXT,
          alignment_snapshot TEXT,
          won_snapshot INTEGER,
          claimer_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          status TEXT NOT NULL DEFAULT 'pending'
            CHECK (status IN ('pending', 'approved', 'rejected', 'revoked')),
          note TEXT NOT NULL DEFAULT '',
          assigned_by_owner INTEGER NOT NULL DEFAULT 0 CHECK (assigned_by_owner IN (0, 1)),
          reviewed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          reviewed_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_seat_claims_approved_seat
          ON match_seat_claims (match_row_id, seat_player_id) WHERE status = 'approved';
        CREATE UNIQUE INDEX IF NOT EXISTS idx_seat_claims_approved_user
          ON match_seat_claims (match_row_id, claimer_user_id) WHERE status = 'approved';
        CREATE INDEX IF NOT EXISTS idx_seat_claims_owner_status
          ON match_seat_claims (owner_user_id, status, created_at DESC);
        CREATE INDEX IF NOT EXISTS idx_seat_claims_claimer_status
          ON match_seat_claims (claimer_user_id, status, updated_at DESC);
        CREATE INDEX IF NOT EXISTS idx_seat_claims_match
          ON match_seat_claims (match_row_id, status, seat_index ASC);

        CREATE TABLE IF NOT EXISTS user_notifications (
          id TEXT PRIMARY KEY,
          recipient_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
          kind TEXT NOT NULL CHECK (
            kind IN (
              'comment', 'reply',
              'claim_request', 'claim_approved', 'claim_rejected',
              'claim_assigned', 'claim_revoked'
            )
          ),
          owner_handle TEXT NOT NULL DEFAULT '',
          match_client_id TEXT NOT NULL DEFAULT '',
          match_title TEXT,
          seat_name TEXT,
          comment_id TEXT REFERENCES match_comments(id) ON DELETE SET NULL,
          claim_id TEXT REFERENCES match_seat_claims(id) ON DELETE SET NULL,
          excerpt TEXT NOT NULL DEFAULT '',
          read_at TEXT,
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_user_notifications_recipient
          ON user_notifications (recipient_user_id, read_at, created_at DESC);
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
