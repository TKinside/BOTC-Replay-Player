import { describe, expect, it } from 'vitest'
import { openAnnouncementDb } from '../announcements/db.ts'
import { runServerMigrations } from './migrations.ts'

describe('server SQLite migrations', () => {
  it('applies phase 1 and phase 2 schemas idempotently and seeds invite_only mode', () => {
    const db = openAnnouncementDb(':memory:')
    try {
      const first = runServerMigrations(db, '2026-12-21T00:00:00.000Z')
      expect(first.appliedVersions).toEqual([1, 2])
      expect(first.currentVersion).toBe(2)

      const second = runServerMigrations(db, '2026-12-21T01:00:00.000Z')
      expect(second.appliedVersions).toEqual([])
      expect(second.currentVersion).toBe(2)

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
      expect(Number(remainingSessions.cnt)).toBe(0)
      expect(Number(remainingMatches.cnt)).toBe(0)
      expect(Number(remainingSnaps.cnt)).toBe(0)
    } finally {
      db.close()
    }
  })
})
