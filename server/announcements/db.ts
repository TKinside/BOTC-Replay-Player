import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import type {
  AnnouncementInput,
  AnnouncementKind,
  AnnouncementRecord,
  AnnouncementStatus,
  TiptapDoc,
} from './schema.ts'

interface AnnouncementRow {
  id: string
  title: string
  body_json: string
  kind: string
  version: string | null
  show_banner: number
  pinned: number
  status: string
  starts_at: string | null
  ends_at: string | null
  created_at: string
  updated_at: string
}

interface SessionRow {
  token_hash: string
  expires_at: string
  created_at: string
}

function mapAnnouncementRow(row: AnnouncementRow): AnnouncementRecord {
  let body: TiptapDoc = { type: 'doc', content: [] }
  try {
    const parsed = JSON.parse(row.body_json) as unknown
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      (parsed as { type?: unknown }).type === 'doc'
    ) {
      body = parsed as TiptapDoc
    }
  } catch {
    // Fallback to empty doc if corrupted manually
  }
  return {
    id: row.id,
    title: row.title,
    body,
    kind: row.kind as AnnouncementKind,
    version: row.version,
    showBanner: row.show_banner === 1,
    pinned: row.pinned === 1,
    status: row.status as AnnouncementStatus,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** Open or initialize the SQLite database for announcements and admin sessions. */
export function openAnnouncementDb(dbPath: string): DatabaseSync {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  }
  const db = new DatabaseSync(dbPath)
  if (dbPath !== ':memory:') {
    db.exec('PRAGMA journal_mode = WAL;')
    db.exec('PRAGMA synchronous = NORMAL;')
    db.exec('PRAGMA busy_timeout = 5000;')
    db.exec('PRAGMA cache_size = -32000;')
    db.exec('PRAGMA temp_store = MEMORY;')
    db.exec('PRAGMA mmap_size = 268435456;')
  }
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      body_json TEXT NOT NULL,
      kind TEXT NOT NULL CHECK (kind IN ('changelog', 'maintenance', 'notice')),
      version TEXT,
      show_banner INTEGER NOT NULL DEFAULT 0,
      pinned INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
      starts_at TEXT,
      ends_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_announcements_public
      ON announcements (status, starts_at, ends_at);
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_expires
      ON sessions (expires_at);
  `)
  return db
}

export interface AnnouncementStore {
  listPublic: (nowIso?: string) => AnnouncementRecord[]
  listAll: () => AnnouncementRecord[]
  getById: (id: string) => AnnouncementRecord | null
  create: (input: AnnouncementInput, nowIso?: string) => AnnouncementRecord
  update: (
    id: string,
    input: AnnouncementInput,
    nowIso?: string,
  ) => AnnouncementRecord | null
  remove: (id: string) => boolean
  createSession: (tokenHash: string, expiresAtIso: string, nowIso?: string) => void
  findValidSession: (tokenHash: string, nowIso?: string) => boolean
  deleteSession: (tokenHash: string) => void
  purgeExpiredSessions: (nowIso?: string) => number
  close: () => void
}

/** Create a repository facade bound to an initialized `DatabaseSync` instance. */
export function createAnnouncementStore(db: DatabaseSync): AnnouncementStore {
  const selectPublicStmt = db.prepare(`
    SELECT id, title, body_json, kind, version, show_banner, pinned, status, starts_at, ends_at, created_at, updated_at
    FROM announcements
    WHERE status = 'published'
      AND (starts_at IS NULL OR starts_at <= ?)
      AND (ends_at IS NULL OR ends_at > ?)
    ORDER BY pinned DESC, COALESCE(starts_at, created_at) DESC, created_at DESC
  `)

  const selectAllStmt = db.prepare(`
    SELECT id, title, body_json, kind, version, show_banner, pinned, status, starts_at, ends_at, created_at, updated_at
    FROM announcements
    ORDER BY pinned DESC, updated_at DESC, created_at DESC
  `)

  const selectByIdStmt = db.prepare(`
    SELECT id, title, body_json, kind, version, show_banner, pinned, status, starts_at, ends_at, created_at, updated_at
    FROM announcements
    WHERE id = ?
  `)

  const insertStmt = db.prepare(`
    INSERT INTO announcements (
      id, title, body_json, kind, version, show_banner, pinned, status, starts_at, ends_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `)

  const updateStmt = db.prepare(`
    UPDATE announcements
    SET title = ?,
        body_json = ?,
        kind = ?,
        version = ?,
        show_banner = ?,
        pinned = ?,
        status = ?,
        starts_at = ?,
        ends_at = ?,
        updated_at = ?
    WHERE id = ?
  `)

  const deleteStmt = db.prepare(`DELETE FROM announcements WHERE id = ?`)

  const insertSessionStmt = db.prepare(`
    INSERT OR REPLACE INTO sessions (token_hash, expires_at, created_at)
    VALUES (?, ?, ?)
  `)

  const selectSessionStmt = db.prepare(`
    SELECT token_hash, expires_at, created_at
    FROM sessions
    WHERE token_hash = ?
  `)

  const deleteSessionStmt = db.prepare(`
    DELETE FROM sessions WHERE token_hash = ?
  `)

  const purgeSessionsStmt = db.prepare(`
    DELETE FROM sessions WHERE expires_at <= ?
  `)

  return {
    listPublic(nowIso = new Date().toISOString()) {
      const rows = selectPublicStmt.all(nowIso, nowIso) as unknown as AnnouncementRow[]
      return rows.map(mapAnnouncementRow)
    },

    listAll() {
      const rows = selectAllStmt.all() as unknown as AnnouncementRow[]
      return rows.map(mapAnnouncementRow)
    },

    getById(id) {
      const row = selectByIdStmt.get(id) as unknown as AnnouncementRow | undefined
      return row ? mapAnnouncementRow(row) : null
    },

    create(input, nowIso = new Date().toISOString()) {
      const id = crypto.randomUUID()
      const bodyJson = JSON.stringify(input.body)
      insertStmt.run(
        id,
        input.title,
        bodyJson,
        input.kind,
        input.version,
        input.showBanner ? 1 : 0,
        input.pinned ? 1 : 0,
        input.status,
        input.startsAt,
        input.endsAt,
        nowIso,
        nowIso,
      )
      return {
        id,
        ...input,
        createdAt: nowIso,
        updatedAt: nowIso,
      }
    },

    update(id, input, nowIso = new Date().toISOString()) {
      const existing = selectByIdStmt.get(id) as unknown as AnnouncementRow | undefined
      if (!existing) return null
      const bodyJson = JSON.stringify(input.body)
      updateStmt.run(
        input.title,
        bodyJson,
        input.kind,
        input.version,
        input.showBanner ? 1 : 0,
        input.pinned ? 1 : 0,
        input.status,
        input.startsAt,
        input.endsAt,
        nowIso,
        id,
      )
      return {
        id,
        ...input,
        createdAt: existing.created_at,
        updatedAt: nowIso,
      }
    },

    remove(id) {
      const info = deleteStmt.run(id)
      return Number(info.changes) > 0
    },

    createSession(tokenHash, expiresAtIso, nowIso = new Date().toISOString()) {
      insertSessionStmt.run(tokenHash, expiresAtIso, nowIso)
    },

    findValidSession(tokenHash, nowIso = new Date().toISOString()) {
      const row = selectSessionStmt.get(tokenHash) as unknown as SessionRow | undefined
      if (!row) return false
      if (row.expires_at <= nowIso) {
        deleteSessionStmt.run(tokenHash)
        return false
      }
      return true
    },

    deleteSession(tokenHash) {
      deleteSessionStmt.run(tokenHash)
    },

    purgeExpiredSessions(nowIso = new Date().toISOString()) {
      const info = purgeSessionsStmt.run(nowIso)
      return Number(info.changes)
    },

    close() {
      db.close()
    },
  }
}
