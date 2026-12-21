import crypto from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { CosClient } from '../cos/client.ts'
import {
  PENDING_ORPHAN_MAX_AGE_MS,
  type MediaAssetKind,
  type MediaAssetRecord,
  type MediaAssetStatus,
} from './schema.ts'

interface MediaAssetRow {
  id: string
  user_id: string
  cos_key: string
  kind: string
  mime_type: string
  byte_size: number
  status: string
  created_at: string
  confirmed_at: string | null
  deleted_at: string | null
}

function mapMediaAsset(row: MediaAssetRow): MediaAssetRecord {
  return {
    id: row.id,
    userId: row.user_id,
    cosKey: row.cos_key,
    kind: row.kind as MediaAssetKind,
    mimeType: row.mime_type,
    byteSize: Number(row.byte_size) || 0,
    status: row.status as MediaAssetStatus,
    createdAt: row.created_at,
    confirmedAt: row.confirmed_at,
    deletedAt: row.deleted_at,
  }
}

function runInImmediateTx<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (err) {
    try {
      db.exec('ROLLBACK')
    } catch {
      // Ignore rollback failure when transaction is already closed
    }
    throw err
  }
}

export interface MediaQuotaSnapshot {
  usedMediaBytes: number
  quotaMediaBytes: number
  avatarKey: string | null
}

export type CreatePendingAssetResult =
  | { ok: true; asset: MediaAssetRecord }
  | { ok: false; status: number; error: string }

export type ConfirmAssetResult =
  | {
      ok: true
      asset: MediaAssetRecord
      usedMediaBytes: number
      quotaMediaBytes: number
      avatarKey: string | null
    }
  | { ok: false; status: number; error: string }

export interface MediaStore {
  getAssetById: (assetId: string) => MediaAssetRecord | null
  getUserQuota: (userId: string) => MediaQuotaSnapshot | null
  createPendingAsset: (
    params: {
      userId: string
      kind: MediaAssetKind
      contentType: string
      ext: string
      byteSize: number
    },
    nowIso?: string,
  ) => CreatePendingAssetResult
  confirmPendingAsset: (
    params: {
      userId: string
      assetId: string
      actualSize: number
    },
    nowIso?: string,
  ) => ConfirmAssetResult
  markAssetDeleted: (assetId: string, nowIso?: string) => void
  clearAvatar: (
    userId: string,
    nowIso?: string,
  ) => { deletedKeys: string[]; usedMediaBytes: number; quotaMediaBytes: number }
  deleteUserAsset: (
    userId: string,
    assetId: string,
    nowIso?: string,
  ) => { asset: MediaAssetRecord; usedMediaBytes: number; quotaMediaBytes: number } | null
  listOrphanAssetsForCleanup: (nowIso?: string) => MediaAssetRecord[]
  hardDeleteAssets: (ids: readonly string[]) => number
}

/** SQLite repository for COS media upload reservations, quotas, avatars, and orphan cleanup. */
export function createMediaStore(db: DatabaseSync): MediaStore {
  const findAssetByIdStmt = db.prepare('SELECT * FROM media_assets WHERE id = ?')
  const findUserQuotaStmt = db.prepare(`
    SELECT u.used_media_bytes, g.quota_media_bytes, u.avatar_key
    FROM users u
    JOIN user_groups g ON g.id = u.group_id
    WHERE u.id = ?
  `)
  const sumActivePendingStmt = db.prepare(`
    SELECT COALESCE(SUM(byte_size), 0) AS total
    FROM media_assets
    WHERE user_id = ? AND status = 'pending' AND created_at > ?
  `)
  const sumConfirmedStmt = db.prepare(`
    SELECT COALESCE(SUM(byte_size), 0) AS total
    FROM media_assets
    WHERE user_id = ? AND status = 'confirmed'
  `)
  const sumConfirmedNonAvatarStmt = db.prepare(`
    SELECT COALESCE(SUM(byte_size), 0) AS total
    FROM media_assets
    WHERE user_id = ? AND status = 'confirmed' AND kind != 'avatar'
  `)
  const recalcUserMediaBytesStmt = db.prepare(`
    UPDATE users
    SET used_media_bytes = COALESCE(
      (SELECT SUM(byte_size) FROM media_assets WHERE user_id = ? AND status = 'confirmed'),
      0
    )
    WHERE id = ?
  `)
  const insertPendingStmt = db.prepare(`
    INSERT INTO media_assets (
      id, user_id, cos_key, kind, mime_type, byte_size, status, created_at, confirmed_at, deleted_at
    ) VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, NULL, NULL)
  `)
  const markDeletedStmt = db.prepare(`
    UPDATE media_assets
    SET status = 'deleted', deleted_at = COALESCE(deleted_at, ?)
    WHERE id = ?
  `)

  return {
    getAssetById(assetId) {
      const row = findAssetByIdStmt.get(assetId) as MediaAssetRow | undefined
      return row ? mapMediaAsset(row) : null
    },

    getUserQuota(userId) {
      const row = findUserQuotaStmt.get(userId) as
        | { used_media_bytes: number; quota_media_bytes: number; avatar_key: string | null }
        | undefined
      if (!row) return null
      return {
        usedMediaBytes: Number(row.used_media_bytes) || 0,
        quotaMediaBytes: Number(row.quota_media_bytes) || 0,
        avatarKey: row.avatar_key,
      }
    },

    createPendingAsset(params, nowIso = new Date().toISOString()) {
      return runInImmediateTx(db, () => {
        const quotaRow = findUserQuotaStmt.get(params.userId) as
          | { used_media_bytes: number; quota_media_bytes: number; avatar_key: string | null }
          | undefined
        if (!quotaRow) {
          return { ok: false, status: 404, error: '账号不存在' }
        }
        const cutoffIso = new Date(Date.parse(nowIso) - PENDING_ORPHAN_MAX_AGE_MS).toISOString()
        const activePendingBytes = Number(
          (sumActivePendingStmt.get(params.userId, cutoffIso) as { total: number }).total,
        )
        const usedBytes = Number(quotaRow.used_media_bytes) || 0
        const quotaBytes = Math.max(0, Number(quotaRow.quota_media_bytes) || 0)
        if (quotaBytes <= 0) {
          return { ok: false, status: 403, error: '当前用户分组未开放云端图片上传' }
        }
        if (usedBytes + activePendingBytes + params.byteSize > quotaBytes) {
          return { ok: false, status: 413, error: '云端图片配额不足' }
        }

        const id = crypto.randomUUID()
        const prefix = params.kind === 'avatar' ? 'avatars' : 'events'
        const cosKey = `${prefix}/${params.userId}/${id}.${params.ext}`
        insertPendingStmt.run(
          id,
          params.userId,
          cosKey,
          params.kind,
          params.contentType,
          params.byteSize,
          nowIso,
        )
        const created = findAssetByIdStmt.get(id) as MediaAssetRow | undefined
        if (!created) {
          return { ok: false, status: 500, error: '创建上传记录失败' }
        }
        return { ok: true, asset: mapMediaAsset(created) }
      })
    },

    confirmPendingAsset(params, nowIso = new Date().toISOString()) {
      return runInImmediateTx(db, () => {
        const row = findAssetByIdStmt.get(params.assetId) as MediaAssetRow | undefined
        if (!row || row.user_id !== params.userId) {
          return { ok: false, status: 404, error: '找不到对应的上传记录' }
        }
        if (row.status !== 'pending') {
          return { ok: false, status: 409, error: '该图片记录已确认或已删除' }
        }

        const quotaRow = findUserQuotaStmt.get(params.userId) as
          | { used_media_bytes: number; quota_media_bytes: number; avatar_key: string | null }
          | undefined
        if (!quotaRow) {
          return { ok: false, status: 404, error: '账号不存在' }
        }

        const existingUsedBytes = Number(
          (
            (row.kind === 'avatar'
              ? sumConfirmedNonAvatarStmt.get(params.userId)
              : sumConfirmedStmt.get(params.userId)) as { total: number }
          ).total,
        )
        const quotaBytes = Math.max(0, Number(quotaRow.quota_media_bytes) || 0)
        if (quotaBytes <= 0) {
          markDeletedStmt.run(nowIso, row.id)
          recalcUserMediaBytesStmt.run(params.userId, params.userId)
          return { ok: false, status: 403, error: '当前用户分组未开放云端图片上传' }
        }
        if (existingUsedBytes + params.actualSize > quotaBytes) {
          markDeletedStmt.run(nowIso, row.id)
          recalcUserMediaBytesStmt.run(params.userId, params.userId)
          return { ok: false, status: 413, error: '云端图片配额不足' }
        }

        db.prepare(`
          UPDATE media_assets
          SET status = 'confirmed', byte_size = ?, confirmed_at = ?
          WHERE id = ?
        `).run(params.actualSize, nowIso, row.id)

        let nextAvatarKey = quotaRow.avatar_key
        if (row.kind === 'avatar') {
          db.prepare(`
            UPDATE media_assets
            SET status = 'deleted', deleted_at = COALESCE(deleted_at, ?)
            WHERE user_id = ? AND kind = 'avatar' AND status = 'confirmed' AND id != ?
          `).run(nowIso, params.userId, row.id)
          db.prepare('UPDATE users SET avatar_key = ?, updated_at = ? WHERE id = ?').run(
            row.cos_key,
            nowIso,
            params.userId,
          )
          nextAvatarKey = row.cos_key
        }

        recalcUserMediaBytesStmt.run(params.userId, params.userId)
        const updatedQuota = findUserQuotaStmt.get(params.userId) as {
          used_media_bytes: number
          quota_media_bytes: number
        }
        const updatedAsset = findAssetByIdStmt.get(row.id) as unknown as MediaAssetRow

        return {
          ok: true,
          asset: mapMediaAsset(updatedAsset),
          usedMediaBytes: Number(updatedQuota.used_media_bytes) || 0,
          quotaMediaBytes: Number(updatedQuota.quota_media_bytes) || 0,
          avatarKey: nextAvatarKey,
        }
      })
    },

    markAssetDeleted(assetId, nowIso = new Date().toISOString()) {
      markDeletedStmt.run(nowIso, assetId)
    },

    clearAvatar(userId, nowIso = new Date().toISOString()) {
      return runInImmediateTx(db, () => {
        const avatarRows = db
          .prepare(`
            SELECT id, cos_key
            FROM media_assets
            WHERE user_id = ? AND kind = 'avatar' AND status != 'deleted'
          `)
          .all(userId) as unknown as Array<{ id: string; cos_key: string }>
        const deletedKeys = avatarRows.map((r) => r.cos_key)
        db.prepare(`
          UPDATE media_assets
          SET status = 'deleted', deleted_at = COALESCE(deleted_at, ?)
          WHERE user_id = ? AND kind = 'avatar' AND status != 'deleted'
        `).run(nowIso, userId)
        db.prepare('UPDATE users SET avatar_key = NULL, updated_at = ? WHERE id = ?').run(
          nowIso,
          userId,
        )
        recalcUserMediaBytesStmt.run(userId, userId)
        const quotaRow = findUserQuotaStmt.get(userId) as
          | { used_media_bytes: number; quota_media_bytes: number }
          | undefined
        return {
          deletedKeys,
          usedMediaBytes: Number(quotaRow?.used_media_bytes) || 0,
          quotaMediaBytes: Number(quotaRow?.quota_media_bytes) || 0,
        }
      })
    },

    deleteUserAsset(userId, assetId, nowIso = new Date().toISOString()) {
      return runInImmediateTx(db, () => {
        const row = db
          .prepare(
            "SELECT * FROM media_assets WHERE id = ? AND user_id = ? AND status != 'deleted'",
          )
          .get(assetId, userId) as MediaAssetRow | undefined
        if (!row) return null
        markDeletedStmt.run(nowIso, row.id)
        db.prepare(
          'UPDATE users SET avatar_key = NULL, updated_at = ? WHERE id = ? AND avatar_key = ?',
        ).run(nowIso, userId, row.cos_key)
        recalcUserMediaBytesStmt.run(userId, userId)
        const quotaRow = findUserQuotaStmt.get(userId) as
          | { used_media_bytes: number; quota_media_bytes: number }
          | undefined
        const updatedAsset = findAssetByIdStmt.get(row.id) as unknown as MediaAssetRow
        return {
          asset: mapMediaAsset(updatedAsset),
          usedMediaBytes: Number(quotaRow?.used_media_bytes) || 0,
          quotaMediaBytes: Number(quotaRow?.quota_media_bytes) || 0,
        }
      })
    },

    listOrphanAssetsForCleanup(nowIso = new Date().toISOString()) {
      const cutoffIso = new Date(Date.parse(nowIso) - PENDING_ORPHAN_MAX_AGE_MS).toISOString()
      const rows = db
        .prepare(`
          SELECT * FROM media_assets
          WHERE status = 'deleted' OR (status = 'pending' AND created_at <= ?)
          ORDER BY created_at ASC
          LIMIT 200
        `)
        .all(cutoffIso) as unknown as MediaAssetRow[]
      return rows.map(mapMediaAsset)
    },

    hardDeleteAssets(ids) {
      if (ids.length === 0) return 0
      const placeholders = ids.map(() => '?').join(', ')
      const info = db
        .prepare(`DELETE FROM media_assets WHERE id IN (${placeholders})`)
        .run(...ids)
      return Number(info.changes) || 0
    },
  }
}

/** Delete stale pending (>24h) and soft-deleted media objects from Tencent COS and SQLite. */
export async function cleanupOrphanMediaAssets(
  mediaStore: MediaStore,
  cosClient: CosClient,
  nowIso = new Date().toISOString(),
): Promise<{ checked: number; deleted: number }> {
  if (!cosClient.config.mediaConfigured) {
    return { checked: 0, deleted: 0 }
  }
  const orphans = mediaStore.listOrphanAssetsForCleanup(nowIso)
  const deletedIds: string[] = []
  for (const asset of orphans) {
    const res = await cosClient.deleteObject(cosClient.config.mediaBucket, asset.cosKey)
    if (res.ok) {
      deletedIds.push(asset.id)
    }
  }
  const deleted = mediaStore.hardDeleteAssets(deletedIds)
  return { checked: orphans.length, deleted }
}
