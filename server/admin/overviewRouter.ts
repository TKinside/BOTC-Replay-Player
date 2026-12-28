import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import type { DatabaseSync } from 'node:sqlite'
import {
  hashSessionToken,
  isAllowedWriteOrigin,
  parseCookies,
  SESSION_COOKIE_NAME,
} from '../announcements/auth.ts'
import type { AnnouncementStore } from '../announcements/db.ts'
import type { BackupScheduler } from '../cos/backupScheduler.ts'
import type { MaintenanceStore } from '../maintenance/store.ts'
import { validateShareSlugParam } from '../social/schema.ts'

export const DEFAULT_COS_MEDIA_SOFT_CAP_BYTES = 50 * 1024 * 1024 * 1024 // 50 GB free tier

export interface AdminOverviewAlert {
  id: string
  level: 'warn' | 'danger'
  code:
    | 'DISK_HIGH'
    | 'DISK_CRITICAL'
    | 'COS_HIGH'
    | 'COS_CRITICAL'
    | 'BACKUP_FAILED'
    | 'BACKUP_STALE'
  message: string
}

export interface AdminOverviewRouterOptions {
  db: DatabaseSync
  dbPath: string
  dataDir: string
  uploadsDir?: string
  feedbackUploadsDir?: string
  maintenanceStore?: Pick<MaintenanceStore, 'get'>
  adminSessionStore: Pick<AnnouncementStore, 'findValidSession'>
  backupScheduler: BackupScheduler
  cosMediaSoftCapBytes?: number
  allowedOrigins?: readonly string[]
}

function safeFileSize(filePath: string): number {
  try {
    return fs.statSync(filePath).size
  } catch {
    return 0
  }
}

const MAX_DIR_SCAN_DEPTH = 4

function safeDirSize(dirPath: string, depth = 0): number {
  if (depth > MAX_DIR_SCAN_DEPTH) return 0
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true })
  } catch {
    return 0
  }
  let total = 0
  for (const entry of entries) {
    const fullPath = path.join(dirPath, entry.name)
    let st: fs.Stats
    try {
      st = fs.lstatSync(fullPath)
    } catch {
      continue
    }
    if (st.isSymbolicLink()) continue
    if (st.isFile()) {
      total += st.size
    } else if (st.isDirectory()) {
      total += safeDirSize(fullPath, depth + 1)
    }
  }
  return total
}

function readDiskStats(targetDir: string): {
  totalBytes: number | null
  freeBytes: number | null
  usedBytes: number | null
  usedRatio: number | null
} {
  try {
    const fn = (fs as unknown as { statfsSync?: (p: string) => { blocks: number; bavail: number; bsize: number } }).statfsSync
    if (typeof fn !== 'function') {
      return { totalBytes: null, freeBytes: null, usedBytes: null, usedRatio: null }
    }
    const st = fn(targetDir)
    const bsize = Number(st.bsize) || 0
    const totalBytes = (Number(st.blocks) || 0) * bsize
    const freeBytes = (Number(st.bavail) || 0) * bsize
    if (totalBytes <= 0) {
      return { totalBytes: null, freeBytes: null, usedBytes: null, usedRatio: null }
    }
    const usedBytes = Math.max(0, totalBytes - freeBytes)
    const usedRatio = Math.max(0, Math.min(1, usedBytes / totalBytes))
    return { totalBytes, freeBytes, usedBytes, usedRatio }
  } catch {
    return { totalBytes: null, freeBytes: null, usedBytes: null, usedRatio: null }
  }
}

function buildAlerts(params: {
  diskRatio: number | null
  cosRatio: number
  cosMediaConfigured: boolean
  backupStatus: ReturnType<BackupScheduler['getStatus']>
  nowMs: number
}): AdminOverviewAlert[] {
  const alerts: AdminOverviewAlert[] = []

  if (params.diskRatio !== null) {
    const pct = Math.round(params.diskRatio * 100)
    if (params.diskRatio >= 0.9) {
      alerts.push({
        id: 'disk-critical',
        level: 'danger',
        code: 'DISK_CRITICAL',
        message: `服务器磁盘已使用 ${pct}%，请立即清理或扩容。`,
      })
    } else if (params.diskRatio >= 0.8) {
      alerts.push({
        id: 'disk-high',
        level: 'warn',
        code: 'DISK_HIGH',
        message: `服务器磁盘已使用 ${pct}%，建议关注剩余空间。`,
      })
    }
  }

  if (params.cosMediaConfigured) {
    const cosPct = Math.round(params.cosRatio * 100)
    if (params.cosRatio >= 0.9) {
      alerts.push({
        id: 'cos-critical',
        level: 'danger',
        code: 'COS_CRITICAL',
        message: `COS 媒体占用已达免费额度的 ${cosPct}%，接近计费阈值。`,
      })
    } else if (params.cosRatio >= 0.8) {
      alerts.push({
        id: 'cos-high',
        level: 'warn',
        code: 'COS_HIGH',
        message: `COS 媒体占用已达免费额度的 ${cosPct}%。`,
      })
    }
  }

  if (params.backupStatus.configured) {
    if (params.backupStatus.lastRun?.status === 'failed') {
      alerts.push({
        id: 'backup-failed',
        level: 'danger',
        code: 'BACKUP_FAILED',
        message: `最近一次 COS 热备失败：${params.backupStatus.lastRun.errorMessage ?? '未知错误'}`,
      })
    }
    const lastSuccessMs = params.backupStatus.lastSuccessAt
      ? Date.parse(params.backupStatus.lastSuccessAt)
      : NaN
    const staleThresholdMs = 48 * 60 * 60 * 1000
    if (Number.isFinite(lastSuccessMs) && params.nowMs - lastSuccessMs > staleThresholdMs) {
      alerts.push({
        id: 'backup-stale',
        level: 'warn',
        code: 'BACKUP_STALE',
        message: '已超过 48 小时未产生新的 COS 成功备份记录。',
      })
    }
  }

  return alerts
}

/** Mount admin site overview metrics, threshold alerts, and share moderation endpoints. */
export function createAdminOverviewRouter(
  options: AdminOverviewRouterOptions,
): express.Router {
  const router = express.Router()

  const requireAdminAuth: express.RequestHandler = (req, res, next) => {
    const cookies = parseCookies(req.headers.cookie)
    const token = cookies[SESSION_COOKIE_NAME]
    if (!token) {
      res.status(401).json({ error: '请先登录管理后台' })
      return
    }
    const session = options.adminSessionStore.findValidSession(hashSessionToken(token))
    if (!session) {
      res.status(401).json({ error: '登录已过期，请重新登录' })
      return
    }
    next()
  }

  const requireWriteOrigin: express.RequestHandler = (req, res, next) => {
    const hostHeader =
      typeof req.headers['x-forwarded-host'] === 'string' &&
      req.app.get('trust proxy')
        ? req.headers['x-forwarded-host']
        : req.headers.host
    if (!isAllowedWriteOrigin(req.headers.origin, hostHeader, options.allowedOrigins)) {
      res.status(403).json({ error: '非法的请求来源' })
      return
    }
    next()
  }

  router.get('/api/admin/overview', requireAdminAuth, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const nowIso = new Date().toISOString()
    const nowMs = Date.parse(nowIso)

    const userCounts = options.db
      .prepare(`
        SELECT
          COUNT(*) AS total,
          SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active,
          SUM(CASE WHEN status = 'suspended' THEN 1 ELSE 0 END) AS suspended,
          COALESCE(SUM(used_media_bytes), 0) AS used_media_bytes
        FROM users
      `)
      .get() as {
      total: number
      active: number | null
      suspended: number | null
      used_media_bytes: number
    }

    const groupDistribution = options.db
      .prepare(`
        SELECT g.id, g.name, g.badge_tone, COUNT(u.id) AS count
        FROM user_groups g
        LEFT JOIN users u ON u.group_id = g.id
        GROUP BY g.id
        ORDER BY g.sort_order ASC, g.created_at ASC
      `)
      .all() as Array<{ id: string; name: string; badge_tone: string; count: number }>

    const contentCounts = options.db
      .prepare(`
        SELECT
          (SELECT COUNT(*) FROM user_matches WHERE deleted_at IS NULL) AS matches,
          (SELECT COUNT(*) FROM user_matches WHERE deleted_at IS NOT NULL) AS trash_matches,
          (SELECT COUNT(*) FROM user_scripts WHERE deleted_at IS NULL) AS scripts,
          (SELECT COUNT(*) FROM user_scripts WHERE deleted_at IS NOT NULL) AS trash_scripts,
          (SELECT COUNT(*) FROM match_snapshots) AS snapshots,
          (SELECT COUNT(*) FROM script_snapshots) AS script_snapshots,
          (SELECT COUNT(*) FROM shares) AS total_shares,
          (SELECT COUNT(*) FROM shares WHERE revoked_at IS NULL AND (expires_at IS NULL OR expires_at > ?)) AS active_shares,
          (SELECT COALESCE(SUM(view_count), 0) FROM shares) AS total_share_views
      `)
      .get(nowIso) as {
      matches: number
      trash_matches: number
      scripts: number
      trash_scripts: number
      snapshots: number
      script_snapshots: number
      total_shares: number
      active_shares: number
      total_share_views: number
    }

    const resolvedDataDir = path.resolve(options.dataDir)
    const sqliteBytes =
      safeFileSize(options.dbPath) +
      safeFileSize(`${options.dbPath}-wal`) +
      safeFileSize(`${options.dbPath}-shm`)
    const announcementUploadsBytes = options.uploadsDir
      ? safeDirSize(path.resolve(options.uploadsDir))
      : 0
    const feedbackUploadsBytes = options.feedbackUploadsDir
      ? safeDirSize(path.resolve(options.feedbackUploadsDir))
      : 0
    const dataDirTotalBytes = safeDirSize(resolvedDataDir)
    const dataDirOtherBytes = Math.max(
      0,
      dataDirTotalBytes - sqliteBytes - announcementUploadsBytes - feedbackUploadsBytes,
    )
    const disk = readDiskStats(resolvedDataDir)
    const hostNonAppBytes =
      disk.usedBytes !== null
        ? Math.max(0, disk.usedBytes - dataDirTotalBytes)
        : null
    const backupStatus = options.backupScheduler.getStatus()
    const softCapBytes =
      options.cosMediaSoftCapBytes && options.cosMediaSoftCapBytes > 0
        ? options.cosMediaSoftCapBytes
        : Number(process.env.COS_MEDIA_SOFT_CAP_BYTES) || DEFAULT_COS_MEDIA_SOFT_CAP_BYTES
    const usedMediaBytes = Math.max(0, Number(userCounts.used_media_bytes) || 0)
    const cosRatio = Math.max(0, Math.min(1, usedMediaBytes / softCapBytes))
    const maintenanceState = options.maintenanceStore
      ? options.maintenanceStore.get()
      : null
    const maintenanceEnabled = maintenanceState ? maintenanceState.enabled : false
    const maintenanceMode = maintenanceState ? maintenanceState.mode : 'off'

    const alerts = buildAlerts({
      diskRatio: disk.usedRatio,
      cosRatio,
      cosMediaConfigured: Boolean(process.env.COS_MEDIA_BUCKET),
      backupStatus,
      nowMs,
    })

    res.status(200).json({
      generatedAt: nowIso,
      users: {
        total: Number(userCounts.total) || 0,
        active: Number(userCounts.active) || 0,
        suspended: Number(userCounts.suspended) || 0,
        groups: groupDistribution.map((g) => ({
          id: g.id,
          name: g.name,
          badgeTone: g.badge_tone,
          count: Number(g.count) || 0,
        })),
      },
      content: {
        matches: Number(contentCounts.matches) || 0,
        trashMatches: Number(contentCounts.trash_matches) || 0,
        scripts: Number(contentCounts.scripts) || 0,
        trashScripts: Number(contentCounts.trash_scripts) || 0,
        snapshots: Number(contentCounts.snapshots) || 0,
        scriptSnapshots: Number(contentCounts.script_snapshots) || 0,
        totalShares: Number(contentCounts.total_shares) || 0,
        activeShares: Number(contentCounts.active_shares) || 0,
        totalShareViews: Number(contentCounts.total_share_views) || 0,
      },
      storage: {
        sqliteBytes,
        announcementUploadsBytes,
        feedbackUploadsBytes,
        dataDirOtherBytes,
        hostNonAppBytes,
        diskTotalBytes: disk.totalBytes,
        diskFreeBytes: disk.freeBytes,
        diskUsedBytes: disk.usedBytes,
        diskUsedRatio: disk.usedRatio,
        cosMediaUsedBytes: usedMediaBytes,
        cosMediaSoftCapBytes: softCapBytes,
        cosMediaRatio: cosRatio,
      },
      runtime: {
        uptimeSec: Math.max(0, Math.floor(process.uptime())),
        nodeVersion: process.version,
        nodeEnv: process.env.NODE_ENV || 'development',
        maintenanceEnabled,
        maintenanceMode,
      },
      backup: backupStatus,
      alerts,
    })
  })

  router.get('/api/admin/shares', requireAdminAuth, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const nowIso = new Date().toISOString()
    const rawQ = typeof req.query.q === 'string' ? req.query.q.trim().toLowerCase() : ''
    const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : 'active'
    const page = Math.max(1, Number.parseInt(String(req.query.page ?? '1'), 10) || 1)
    const pageSize = Math.max(
      1,
      Math.min(50, Number.parseInt(String(req.query.pageSize ?? '20'), 10) || 20),
    )

    const whereParts: string[] = []
    const params: Array<string | number> = []

    if (rawStatus !== 'all') {
      whereParts.push('s.revoked_at IS NULL AND (s.expires_at IS NULL OR s.expires_at > ?)')
      params.push(nowIso)
    }
    if (rawQ) {
      const like = `%${rawQ}%`
      whereParts.push(
        '(LOWER(s.slug) LIKE ? OR LOWER(COALESCE(s.title, \'\')) LIKE ? OR LOWER(s.script_name) LIKE ? OR LOWER(u.handle) LIKE ? OR LOWER(u.display_name) LIKE ?)',
      )
      params.push(like, like, like, like, like)
    }

    const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : ''
    const countRow = options.db
      .prepare(`
        SELECT COUNT(*) AS cnt
        FROM shares s
        JOIN users u ON u.id = s.user_id
        ${whereSql}
      `)
      .get(...params) as { cnt: number }
    const total = Number(countRow.cnt) || 0
    const offset = (page - 1) * pageSize

    const rows = options.db
      .prepare(`
        SELECT
          s.id, s.slug, s.kind, s.client_id, s.title, s.script_name, s.script_version,
          s.passcode_hash, s.default_blind, s.allow_import, s.view_count,
          s.expires_at, s.revoked_at, s.created_at,
          u.handle AS author_handle, u.display_name AS author_display_name
        FROM shares s
        JOIN users u ON u.id = s.user_id
        ${whereSql}
        ORDER BY s.created_at DESC
        LIMIT ? OFFSET ?
      `)
      .all(...params, pageSize, offset) as Array<{
      id: string
      slug: string
      kind: 'match' | 'script'
      client_id: string
      title: string | null
      script_name: string
      script_version: string | null
      passcode_hash: string | null
      default_blind: number
      allow_import: number
      view_count: number
      expires_at: string | null
      revoked_at: string | null
      created_at: string
      author_handle: string
      author_display_name: string
    }>

    res.status(200).json({
      items: rows.map((row) => ({
        id: row.id,
        slug: row.slug,
        kind: row.kind,
        clientId: row.client_id,
        title: row.title,
        scriptName: row.script_name,
        scriptVersion: row.script_version,
        hasPasscode: Boolean(row.passcode_hash),
        defaultBlind: row.default_blind === 1,
        allowImport: row.allow_import === 1,
        viewCount: Number(row.view_count) || 0,
        expiresAt: row.expires_at,
        revokedAt: row.revoked_at,
        createdAt: row.created_at,
        authorHandle: row.author_handle,
        authorDisplayName: row.author_display_name,
      })),
      total,
      page,
      pageSize,
    })
  })

  router.post(
    '/api/admin/shares/:slug/revoke',
    requireWriteOrigin,
    requireAdminAuth,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const slugCheck = validateShareSlugParam(req.params.slug)
      if (!slugCheck.ok) {
        res.status(slugCheck.status).json({ error: slugCheck.error })
        return
      }
      const nowIso = new Date().toISOString()
      const info = options.db
        .prepare('UPDATE shares SET revoked_at = ?, updated_at = ? WHERE slug = ? AND revoked_at IS NULL')
        .run(nowIso, nowIso, slugCheck.value)
      if (Number(info.changes) === 0) {
        const exists = options.db
          .prepare('SELECT id FROM shares WHERE slug = ?')
          .get(slugCheck.value)
        if (!exists) {
          res.status(404).json({ error: '分享链接不存在' })
          return
        }
      }
      res.status(200).json({ ok: true, slug: slugCheck.value, revokedAt: nowIso })
    },
  )

  return router
}
