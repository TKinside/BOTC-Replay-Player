import crypto from 'node:crypto'
import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { isSafeUploadFilename } from '../announcements/uploads.ts'
import type {
  AdminFeedbackPatch,
  FeedbackAttachment,
  FeedbackCategory,
  FeedbackContext,
  FeedbackCounts,
  FeedbackRecord,
  FeedbackStatus,
} from './schema.ts'

interface FeedbackRow {
  id: string
  category: string
  content: string
  contact: string | null
  attachments_json: string
  context_json: string | null
  status: string
  admin_note: string | null
  client_ip_hash: string | null
  created_at: string
  updated_at: string
}

export interface CreateFeedbackInput {
  category: FeedbackCategory
  content: string
  contact: string | null
  attachments: FeedbackAttachment[]
  context: FeedbackContext | null
  clientIpHash: string | null
}

export interface FeedbackListFilter {
  status?: FeedbackStatus
  category?: FeedbackCategory
  q?: string
}

export interface FeedbackStore {
  create: (input: CreateFeedbackInput, nowIso?: string) => FeedbackRecord
  listAll: (filter?: FeedbackListFilter) => FeedbackRecord[]
  counts: () => FeedbackCounts
  getById: (id: string) => FeedbackRecord | null
  update: (
    id: string,
    patch: AdminFeedbackPatch,
    nowIso?: string,
  ) => FeedbackRecord | null
  remove: (id: string) => FeedbackRecord | null
}

function parseAttachments(raw: string): FeedbackAttachment[] {
  try {
    const parsed = JSON.parse(raw) as unknown
    if (!Array.isArray(parsed)) return []
    const items: FeedbackAttachment[] = []
    for (const item of parsed) {
      if (typeof item !== 'object' || item === null) continue
      const obj = item as Record<string, unknown>
      if (
        typeof obj.filename === 'string' &&
        isSafeUploadFilename(obj.filename) &&
        typeof obj.mime === 'string' &&
        typeof obj.size === 'number'
      ) {
        items.push({
          filename: obj.filename,
          mime: obj.mime,
          size: obj.size,
        })
      }
    }
    return items
  } catch {
    return []
  }
}

function parseContext(raw: string | null): FeedbackContext | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as unknown
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null
    }
    return parsed as FeedbackContext
  } catch {
    return null
  }
}

function mapFeedbackRow(row: FeedbackRow): FeedbackRecord {
  return {
    id: row.id,
    category: row.category as FeedbackCategory,
    content: row.content,
    contact: row.contact,
    attachments: parseAttachments(row.attachments_json),
    context: parseContext(row.context_json),
    status: row.status as FeedbackStatus,
    adminNote: row.admin_note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

/** Ensure the `feedback_items` table and status/time index exist in SQLite. */
export function initFeedbackSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS feedback_items (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL CHECK (category IN ('bug', 'suggestion', 'role_rule', 'other')),
      content TEXT NOT NULL,
      contact TEXT,
      attachments_json TEXT NOT NULL DEFAULT '[]',
      context_json TEXT,
      status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewing', 'planned', 'resolved', 'closed')),
      admin_note TEXT,
      client_ip_hash TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_feedback_status_created
      ON feedback_items (status, created_at DESC);
  `)
}

/** Create a SQLite repository facade for user feedback triage. */
export function createFeedbackStore(db: DatabaseSync): FeedbackStore {
  const selectAllStmt = db.prepare(`
    SELECT id, category, content, contact, attachments_json, context_json,
           status, admin_note, client_ip_hash, created_at, updated_at
    FROM feedback_items
    ORDER BY created_at DESC
  `)

  const selectByIdStmt = db.prepare(`
    SELECT id, category, content, contact, attachments_json, context_json,
           status, admin_note, client_ip_hash, created_at, updated_at
    FROM feedback_items
    WHERE id = ?
  `)

  const countsStmt = db.prepare(`
    SELECT status, COUNT(*) AS cnt
    FROM feedback_items
    GROUP BY status
  `)

  const insertStmt = db.prepare(`
    INSERT INTO feedback_items (
      id, category, content, contact, attachments_json, context_json,
      status, admin_note, client_ip_hash, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'new', NULL, ?, ?, ?)
  `)

  const deleteStmt = db.prepare('DELETE FROM feedback_items WHERE id = ?')

  return {
    create(input, nowIso = new Date().toISOString()) {
      const id = crypto.randomUUID()
      insertStmt.run(
        id,
        input.category,
        input.content,
        input.contact,
        JSON.stringify(input.attachments),
        input.context ? JSON.stringify(input.context) : null,
        input.clientIpHash,
        nowIso,
        nowIso,
      )
      const row = selectByIdStmt.get(id) as FeedbackRow | undefined
      if (!row) {
        throw new Error('Failed to load inserted feedback record')
      }
      return mapFeedbackRow(row)
    },

    listAll(filter) {
      const rows = selectAllStmt.all() as unknown as FeedbackRow[]
      const mapped = rows.map(mapFeedbackRow)
      if (!filter) return mapped
      const qLower = filter.q?.trim().toLowerCase() ?? ''
      return mapped.filter((item) => {
        if (filter.status && item.status !== filter.status) return false
        if (filter.category && item.category !== filter.category) return false
        if (qLower) {
          const haystack = [
            item.id,
            item.content,
            item.contact ?? '',
            item.adminNote ?? '',
          ]
            .join('\n')
            .toLowerCase()
          if (!haystack.includes(qLower)) return false
        }
        return true
      })
    },

    counts() {
      const out: FeedbackCounts = {
        total: 0,
        new: 0,
        reviewing: 0,
        planned: 0,
        resolved: 0,
        closed: 0,
      }
      const rows = countsStmt.all() as unknown as Array<{
        status: FeedbackStatus
        cnt: number
      }>
      for (const row of rows) {
        const count = Number(row.cnt) || 0
        if (row.status in out) {
          out[row.status] = count
          out.total += count
        }
      }
      return out
    },

    getById(id) {
      const row = selectByIdStmt.get(id) as FeedbackRow | undefined
      return row ? mapFeedbackRow(row) : null
    },

    update(id, patch, nowIso = new Date().toISOString()) {
      const existing = selectByIdStmt.get(id) as FeedbackRow | undefined
      if (!existing) return null
      const sets: string[] = []
      const params: SQLInputValue[] = []
      if (patch.status !== undefined) {
        sets.push('status = ?')
        params.push(patch.status)
      }
      if (patch.adminNote !== undefined) {
        sets.push('admin_note = ?')
        params.push(patch.adminNote)
      }
      sets.push('updated_at = ?')
      params.push(nowIso)
      params.push(id)

      db.prepare(`UPDATE feedback_items SET ${sets.join(', ')} WHERE id = ?`).run(
        ...params,
      )
      const updated = selectByIdStmt.get(id) as FeedbackRow | undefined
      return updated ? mapFeedbackRow(updated) : null
    },

    remove(id) {
      const existing = selectByIdStmt.get(id) as FeedbackRow | undefined
      if (!existing) return null
      const result = deleteStmt.run(id)
      return Number(result.changes) > 0 ? mapFeedbackRow(existing) : null
    },
  }
}
