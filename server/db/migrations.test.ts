import { describe, expect, it } from 'vitest'
import { openAnnouncementDb } from '../announcements/db.ts'
import { runServerMigrations } from './migrations.ts'

describe('server SQLite migrations', () => {
  it('applies phase 1–4.5 schemas idempotently, seeds invite_only and 3 user groups', () => {
    const db = openAnnouncementDb(':memory:')
    try {
      const first = runServerMigrations(db, '2026-12-21T00:00:00.000Z')
      expect(first.appliedVersions).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
      expect(first.currentVersion).toBe(12)

      const second = runServerMigrations(db, '2026-12-21T01:00:00.000Z')
      expect(second.appliedVersions).toEqual([])
      expect(second.currentVersion).toBe(12)

      const userCols = (
        db.prepare('PRAGMA table_info(users)').all() as Array<{ name: string }>
      ).map((c) => c.name)
      expect(userCols).toContain('folio_title')

      const matchCols = (
        db.prepare('PRAGMA table_info(user_matches)').all() as Array<{ name: string }>
      ).map((c) => c.name)
      expect(matchCols).toContain('comments_enabled')
      expect(matchCols).toContain('claim_mode')

      const modeRow = db
        .prepare("SELECT value_json FROM site_settings WHERE key = 'registration_mode'")
        .get() as { value_json: string } | undefined
      expect(modeRow?.value_json).toBe('"invite_only"')

      const tables = (
        db
          .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
          .all() as Array<{ name: string }>
      ).map((r) => r.name)
      expect(tables).toContain('schema_migrations')
      expect(tables).toContain('site_settings')
      expect(tables).toContain('invite_codes')
      expect(tables).toContain('users')
      expect(tables).toContain('user_sessions')
      expect(tables).toContain('backup_runs')
      expect(tables).toContain('script_snapshots')
      expect(tables).toContain('user_matches')
      expect(tables).toContain('match_snapshots')
      expect(tables).toContain('user_scripts')
      expect(tables).toContain('user_preferences')
      expect(tables).toContain('shares')
      expect(tables).toContain('user_bookmarks')
      expect(tables).toContain('media_assets')
      expect(tables).toContain('user_groups')
      expect(tables).toContain('match_stats_facts')
      expect(tables).toContain('match_role_facts')
      expect(tables).toContain('maker_community_scripts')
      expect(tables).toContain('maker_script_interactions')
      expect(tables).toContain('maker_role_packs')
      expect(tables).toContain('app_releases')
      expect(tables).toContain('app_ota_bundles')
      expect(tables).toContain('match_comments')
      expect(tables).toContain('match_comment_likes')
      expect(tables).toContain('match_seat_claims')
      expect(tables).toContain('user_notifications')

      const indexes = (
        db
          .prepare("SELECT name FROM sqlite_master WHERE type = 'index' ORDER BY name")
          .all() as Array<{ name: string }>
      ).map((r) => r.name)
      expect(indexes).toContain('idx_user_matches_public_feed')
      expect(indexes).toContain('idx_user_matches_user_server_updated')
      expect(indexes).toContain('idx_user_scripts_user_server_updated')
      expect(indexes).toContain('idx_app_releases_lookup')
      expect(indexes).toContain('idx_app_ota_bundles_lookup')
      expect(indexes).toContain('idx_match_comments_match')
      expect(indexes).toContain('idx_match_comments_parent')
      expect(indexes).toContain('idx_match_comments_created')
      expect(indexes).toContain('idx_seat_claims_approved_seat')
      expect(indexes).toContain('idx_seat_claims_approved_user')
      expect(indexes).toContain('idx_seat_claims_owner_status')
      expect(indexes).toContain('idx_seat_claims_claimer_status')
      expect(indexes).toContain('idx_seat_claims_match')
      expect(indexes).toContain('idx_user_notifications_recipient')

      const groups = db
        .prepare('SELECT id, is_default, quota_matches, quota_shares, experimental_features FROM user_groups ORDER BY sort_order')
        .all() as Array<{ id: string; is_default: number; quota_matches: number; quota_shares: number; experimental_features: string }>
      expect(groups.map((g) => g.id)).toEqual(['member', 'core', 'vip'])
      expect(groups.filter((g) => g.is_default === 1).map((g) => g.id)).toEqual(['member'])
      expect(groups[0]?.quota_matches).toBe(100)
      expect(groups[1]?.quota_shares).toBe(200)
      expect(groups.every((g) => g.experimental_features === '[]')).toBe(true)
    } finally {
      db.close()
    }
  })

  it('migrates existing v3 users into core group and enforces unique default + invite ON DELETE SET NULL', () => {
    const db = openAnnouncementDb(':memory:')
    try {
      const now = '2026-12-21T00:00:00.000Z'
      // Simulate upgrading from v3 with an existing user
      db.exec(`
        PRAGMA foreign_keys = ON;
        CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL);
        CREATE TABLE users (
          id TEXT PRIMARY KEY,
          handle TEXT NOT NULL UNIQUE,
          display_name TEXT NOT NULL,
          bio TEXT NOT NULL DEFAULT '',
          avatar_key TEXT,
          email TEXT UNIQUE,
          email_verified INTEGER NOT NULL DEFAULT 0,
          password_hash TEXT NOT NULL,
          recovery_hashes_json TEXT NOT NULL DEFAULT '[]',
          profile_visibility TEXT NOT NULL DEFAULT 'private',
          show_stats_on_profile INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'active',
          quota_matches INTEGER NOT NULL DEFAULT 500,
          quota_scripts INTEGER NOT NULL DEFAULT 200,
          quota_media_bytes INTEGER NOT NULL DEFAULT 52428800,
          used_media_bytes INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );
        CREATE TABLE invite_codes (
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
        CREATE TABLE user_matches (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          client_id TEXT NOT NULL,
          visibility TEXT NOT NULL DEFAULT 'private',
          is_sample INTEGER NOT NULL DEFAULT 0,
          client_updated_at TEXT NOT NULL DEFAULT '',
          server_updated_at TEXT NOT NULL DEFAULT '',
          deleted_at TEXT
        );
        CREATE TABLE user_scripts (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          client_id TEXT NOT NULL,
          server_updated_at TEXT NOT NULL DEFAULT '',
          deleted_at TEXT
        );
      `)
      db.prepare("INSERT INTO schema_migrations VALUES (1, 'v1', ?), (2, 'v2', ?), (3, 'v3', ?)").run(now, now, now)
      db.prepare("INSERT INTO users (id, handle, display_name, password_hash, created_at, updated_at) VALUES ('legacy1', 'legacy_user', 'Legacy', 'h', ?, ?)").run(now, now)

      const res = runServerMigrations(db, now)
      expect(res.appliedVersions).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12])
      expect(res.currentVersion).toBe(12)

      const legacy = db
        .prepare("SELECT group_id, profile_visibility, show_stats_on_profile, folio_title FROM users WHERE id = 'legacy1'")
        .get() as { group_id: string; profile_visibility: string; show_stats_on_profile: number; folio_title: string }
      expect(legacy.group_id).toBe('core')
      expect(legacy.profile_visibility).toBe('public')
      expect(legacy.show_stats_on_profile).toBe(1)
      expect(legacy.folio_title).toBe('')

      // Unique default group constraint
      expect(() =>
        db.prepare(`
          INSERT INTO user_groups (id, name, is_default, created_at, updated_at)
          VALUES ('dup_def', '重复默认', 1, ?, ?)
        `).run(now, now),
      ).toThrow()

      // Invite code group_id ON DELETE SET NULL
      db.prepare(`
        INSERT INTO invite_codes (id, code_prefix, code_hash, group_id, max_uses, created_at)
        VALUES ('inv_g', 'BOTC', 'hash_g', 'vip', 1, ?)
      `).run(now)
      db.prepare("DELETE FROM user_groups WHERE id = 'vip'").run()
      const invAfter = db.prepare("SELECT group_id FROM invite_codes WHERE id = 'inv_g'").get() as { group_id: string | null }
      expect(invAfter.group_id).toBeNull()
    } finally {
      db.close()
    }
  })

  it('enforces constraints and cascades user_sessions, user_matches, and match_snapshots deletion', () => {
    const db = openAnnouncementDb(':memory:')
    try {
      runServerMigrations(db)
      const now = '2026-12-21T00:00:00.000Z'

      db.prepare(`
        INSERT INTO users (id, handle, display_name, password_hash, created_at, updated_at)
        VALUES ('u1', 'alice', 'Alice', 'hash', ?, ?)
      `).run(now, now)

      db.prepare(`
        INSERT INTO user_sessions (token_hash, user_id, user_agent, expires_at, created_at)
        VALUES ('tok1', 'u1', 'Vitest', '2027-01-21T00:00:00.000Z', ?)
      `).run(now)

      db.prepare(`
        INSERT INTO script_snapshots (content_hash, script_name, snapshot_json, byte_size, created_at)
        VALUES ('sh1', '暗流涌动', '{"name":"暗流涌动","roles":[]}', 30, ?)
      `).run(now)

      db.prepare(`
        INSERT INTO user_matches (
          id, user_id, client_id, version, script_name, script_hash,
          body_json, client_created_at, client_updated_at, server_updated_at
        ) VALUES ('m1', 'u1', 'match-1', 1, '暗流涌动', 'sh1', '{}', ?, ?, ?)
      `).run(now, now, now)

      db.prepare(`
        INSERT INTO match_snapshots (
          id, match_row_id, user_id, match_version, script_hash, script_name,
          body_json, reason, created_at
        ) VALUES ('snap1', 'm1', 'u1', 1, 'sh1', '暗流涌动', '{}', 'auto', ?)
      `).run(now)

      db.prepare(`
        INSERT INTO users (id, handle, display_name, password_hash, created_at, updated_at)
        VALUES ('u2_ok', 'bob_ok', 'Bob', 'hash', ?, ?)
      `).run(now, now)

      db.prepare(`
        INSERT INTO shares (
          id, slug, user_id, kind, client_id, script_name, script_hash, body_json, created_at, updated_at
        ) VALUES ('s1', 'AbCdEf1234', 'u1', 'match', 'match-1', '暗流涌动', 'sh1', '{}', ?, ?)
      `).run(now, now)

      db.prepare(`
        INSERT INTO user_bookmarks (user_id, target_user_id, created_at)
        VALUES ('u1', 'u2_ok', ?)
      `).run(now)

      db.prepare(`
        INSERT INTO media_assets (
          id, user_id, cos_key, kind, mime_type, byte_size, status, created_at
        ) VALUES ('ma1', 'u1', 'avatars/u1/ma1.webp', 'avatar', 'image/webp', 1024, 'pending', ?)
      `).run(now)

      expect(() =>
        db
          .prepare(`
            INSERT INTO shares (
              id, slug, user_id, kind, client_id, script_name, script_hash, body_json, created_at, updated_at
            ) VALUES ('s2', 'AbCdEf1234', 'u1', 'invalid', 'match-1', '暗流涌动', 'sh1', '{}', ?, ?)
          `)
          .run(now, now),
      ).toThrow()

      expect(() =>
        db
          .prepare(`
            INSERT INTO media_assets (
              id, user_id, cos_key, kind, mime_type, byte_size, status, created_at
            ) VALUES ('ma2', 'u1', 'avatars/u1/ma2.webp', 'avatar', 'image/webp', -1, 'pending', ?)
          `)
          .run(now),
      ).toThrow()

      expect(() =>
        db
          .prepare(`
            INSERT INTO user_matches (
              id, user_id, client_id, version, script_name, script_hash,
              body_json, client_created_at, client_updated_at, server_updated_at
            ) VALUES ('m1-dup', 'u1', 'match-1', 1, '暗流涌动', 'sh1', '{}', ?, ?, ?)
          `)
          .run(now, now, now),
      ).toThrow()

      expect(() =>
        db
          .prepare(`
            INSERT INTO users (id, handle, display_name, password_hash, profile_visibility, created_at, updated_at)
            VALUES ('u2', 'bob', 'Bob', 'hash', 'invalid', ?, ?)
          `)
          .run(now, now),
      ).toThrow()

      expect(() =>
        db
          .prepare(`
            INSERT INTO invite_codes (id, code_prefix, code_hash, max_uses, created_at)
            VALUES ('i1', 'ABCD', 'h1', 0, ?)
          `)
          .run(now),
      ).toThrow()

      db.prepare("DELETE FROM users WHERE id = 'u1'").run()
      const remainingSessions = db
        .prepare("SELECT COUNT(*) AS cnt FROM user_sessions WHERE user_id = 'u1'")
        .get() as { cnt: number }
      const remainingMatches = db
        .prepare("SELECT COUNT(*) AS cnt FROM user_matches WHERE user_id = 'u1'")
        .get() as { cnt: number }
      const remainingSnaps = db
        .prepare("SELECT COUNT(*) AS cnt FROM match_snapshots WHERE user_id = 'u1'")
        .get() as { cnt: number }
      const remainingShares = db
        .prepare("SELECT COUNT(*) AS cnt FROM shares WHERE user_id = 'u1'")
        .get() as { cnt: number }
      const remainingBookmarks = db
        .prepare("SELECT COUNT(*) AS cnt FROM user_bookmarks WHERE user_id = 'u1'")
        .get() as { cnt: number }
      const remainingMedia = db
        .prepare("SELECT COUNT(*) AS cnt FROM media_assets WHERE user_id = 'u1'")
        .get() as { cnt: number }
      expect(Number(remainingSessions.cnt)).toBe(0)
      expect(Number(remainingMatches.cnt)).toBe(0)
      expect(Number(remainingSnaps.cnt)).toBe(0)
      expect(Number(remainingShares.cnt)).toBe(0)
      expect(Number(remainingBookmarks.cnt)).toBe(0)
      expect(Number(remainingMedia.cnt)).toBe(0)

      // v11 app_releases and app_ota_bundles constraints
      db.prepare(`
        INSERT INTO app_releases (
          id, platform, channel, version_name, version_code, min_supported_code,
          force_update, release_notes, cos_key, sha256, file_size, status, created_at, updated_at
        ) VALUES ('rel-1', 'android', 'stable', '1.0.0', 1, 1, 0, 'init', 'releases/v1.apk', 'sha', 1024, 'published', ?, ?)
      `).run(now, now)
      db.prepare(`
        INSERT INTO app_ota_bundles (
          id, platform, channel, runtime_version, bundle_version, release_notes,
          manifest_json, cos_prefix, sha256, status, created_at, updated_at
        ) VALUES ('ota-1', 'android', 'stable', '1.0.0', '1.0.0+1', 'fix', '{}', 'ota/b1', 'sha', 'draft', ?, ?)
      `).run(now, now)

      expect(() =>
        db.prepare(`
          INSERT INTO app_releases (
            id, platform, version_name, version_code, cos_key, sha256, created_at, updated_at
          ) VALUES ('rel-bad', 'windows', '1.0.0', 1, 'k', 's', ?, ?)
        `).run(now, now),
      ).toThrow()

      expect(() =>
        db.prepare(`
          INSERT INTO app_ota_bundles (
            id, platform, runtime_version, bundle_version, manifest_json, cos_prefix, sha256, status, created_at, updated_at
          ) VALUES ('ota-bad', 'android', '1.0.0', '1', '{}', 'p', 's', 'invalid', ?, ?)
        `).run(now, now),
      ).toThrow()

      // v12 constraints: 1-to-1 approved seat claim partial unique indexes & cascades
      db.prepare(`
        INSERT INTO users (id, handle, display_name, password_hash, created_at, updated_at)
        VALUES ('owner1', 'owner1', 'Owner', 'h', ?, ?),
               ('puser1', 'puser1', 'Player1', 'h', ?, ?),
               ('puser2', 'puser2', 'Player2', 'h', ?, ?)
      `).run(now, now, now, now, now, now)

      db.prepare(`
        INSERT INTO user_matches (
          id, user_id, client_id, version, script_name, script_hash,
          body_json, client_created_at, client_updated_at, server_updated_at
        ) VALUES ('m_v12', 'owner1', 'match-v12', 1, '暗流涌动', 'sh1', '{}', ?, ?, ?)
      `).run(now, now, now)

      db.prepare(`
        INSERT INTO match_seat_claims (
          id, match_row_id, owner_user_id, match_client_id, seat_player_id, seat_index,
          claimer_user_id, status, created_at, updated_at
        ) VALUES ('c1', 'm_v12', 'owner1', 'match-v12', 'seat-1', 0, 'puser1', 'approved', ?, ?)
      `).run(now, now)

      // Duplicate approved claim on same seat fails
      expect(() =>
        db.prepare(`
          INSERT INTO match_seat_claims (
            id, match_row_id, owner_user_id, match_client_id, seat_player_id, seat_index,
            claimer_user_id, status, created_at, updated_at
          ) VALUES ('c2', 'm_v12', 'owner1', 'match-v12', 'seat-1', 0, 'puser2', 'approved', ?, ?)
        `).run(now, now),
      ).toThrow()

      // Duplicate approved claim by same user on another seat in same match fails
      expect(() =>
        db.prepare(`
          INSERT INTO match_seat_claims (
            id, match_row_id, owner_user_id, match_client_id, seat_player_id, seat_index,
            claimer_user_id, status, created_at, updated_at
          ) VALUES ('c3', 'm_v12', 'owner1', 'match-v12', 'seat-2', 1, 'puser1', 'approved', ?, ?)
        `).run(now, now),
      ).toThrow()

      // Rejected/revoked claims do NOT block partial unique index
      db.prepare(`
        INSERT INTO match_seat_claims (
          id, match_row_id, owner_user_id, match_client_id, seat_player_id, seat_index,
          claimer_user_id, status, created_at, updated_at
        ) VALUES ('c4', 'm_v12', 'owner1', 'match-v12', 'seat-1', 0, 'puser2', 'rejected', ?, ?)
      `).run(now, now)

      // Comments, likes, notifications cascade when match is deleted
      db.prepare(`
        INSERT INTO match_comments (
          id, match_row_id, owner_user_id, match_client_id, author_user_id,
          body, created_at, updated_at
        ) VALUES ('cm1', 'm_v12', 'owner1', 'match-v12', 'puser1', 'hello', ?, ?)
      `).run(now, now)
      db.prepare(`
        INSERT INTO match_comment_likes (comment_id, user_id, created_at)
        VALUES ('cm1', 'owner1', ?)
      `).run(now)
      db.prepare(`
        INSERT INTO user_notifications (
          id, recipient_user_id, actor_user_id, kind, owner_handle, match_client_id,
          comment_id, claim_id, excerpt, created_at
        ) VALUES ('n1', 'owner1', 'puser1', 'comment', 'owner1', 'match-v12', 'cm1', 'c1', 'hello', ?)
      `).run(now)

      db.prepare("DELETE FROM user_matches WHERE id = 'm_v12'").run()
      const remComments = db
        .prepare("SELECT COUNT(*) AS cnt FROM match_comments WHERE match_row_id = 'm_v12'")
        .get() as { cnt: number }
      const remLikes = db
        .prepare("SELECT COUNT(*) AS cnt FROM match_comment_likes WHERE comment_id = 'cm1'")
        .get() as { cnt: number }
      const remClaims = db
        .prepare("SELECT COUNT(*) AS cnt FROM match_seat_claims WHERE match_row_id = 'm_v12'")
        .get() as { cnt: number }
      const notifAfter = db
        .prepare("SELECT comment_id, claim_id FROM user_notifications WHERE id = 'n1'")
        .get() as { comment_id: string | null; claim_id: string | null }
      expect(Number(remComments.cnt)).toBe(0)
      expect(Number(remLikes.cnt)).toBe(0)
      expect(Number(remClaims.cnt)).toBe(0)
      expect(notifAfter.comment_id).toBeNull()
      expect(notifAfter.claim_id).toBeNull()
    } finally {
      db.close()
    }
  })
})
