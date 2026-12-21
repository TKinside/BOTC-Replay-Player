import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import type { DatabaseSync } from 'node:sqlite'
import { createCosClient, type CosConfig } from './client.ts'

export type BackupTrigger = 'auto' | 'manual'
export type BackupStatus = 'success' | 'failed' | 'skipped'

export interface BackupRunRecord {
  id: string
  trigger: BackupTrigger
  status: BackupStatus
  cosKey: string | null
  byteSize: number | null
  durationMs: number
  errorMessage: string | null
  createdAt: string
}

export interface BackupStatusSummary {
  configured: boolean
  region: string
  bucket: string | null
  enabled: boolean
  targetHourUtc8: number
  running: boolean
  lastSuccessAt: string | null
  lastRun: BackupRunRecord | null
}

interface BackupRunRow {
  id: string
  trigger: string
  status: string
  cos_key: string | null
  byte_size: number | null
  duration_ms: number
  error_message: string | null
  created_at: string
}

function mapBackupRow(row: BackupRunRow): BackupRunRecord {
  return {
    id: row.id,
    trigger: row.trigger as BackupTrigger,
    status: row.status as BackupStatus,
    cosKey: row.cos_key,
    byteSize: row.byte_size === null ? null : Number(row.byte_size),
    durationMs: Number(row.duration_ms) || 0,
    errorMessage: row.error_message,
    createdAt: row.created_at,
  }
}

function formatCompactTimestamp(iso: string): string {
  return iso.replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z')
}

function getUtc8Hour(nowMs: number): number {
  const shifted = new Date(nowMs + 8 * 60 * 60 * 1000)
  return shifted.getUTCHours()
}

export interface BackupSchedulerOptions {
  db: DatabaseSync
  dbPath: string
  cosConfig: CosConfig
  beforeBackup?: () => void | Promise<void>
  fetchFn?: typeof fetch
  enabled?: boolean
  targetHourUtc8?: number
  checkIntervalMs?: number
}

export interface BackupScheduler {
  runBackupNow: (
    trigger?: BackupTrigger,
  ) => Promise<{ ok: boolean; run: BackupRunRecord; error?: string }>
  listRuns: (limit?: number) => BackupRunRecord[]
  getStatus: () => BackupStatusSummary
  shouldRunScheduledBackup: (nowMs?: number) => boolean
  start: () => void
  stop: () => void
}

const DEFAULT_TARGET_HOUR_UTC8 = 4
const DEFAULT_CHECK_INTERVAL_MS = 15 * 60 * 1000
const MIN_AUTO_BACKUP_GAP_MS = 20 * 60 * 60 * 1000

/**
 * Manage atomic SQLite snapshots (`VACUUM INTO`), gzip compression,
 * and scheduled uploads to the private Tencent COS backup bucket.
 */
export function createBackupScheduler(
  options: BackupSchedulerOptions,
): BackupScheduler {
  const cosClient = createCosClient(options.cosConfig, options.fetchFn)
  const targetHourUtc8 = options.targetHourUtc8 ?? DEFAULT_TARGET_HOUR_UTC8
  const checkIntervalMs = options.checkIntervalMs ?? DEFAULT_CHECK_INTERVAL_MS
  const enabled =
    (options.enabled ?? true) &&
    options.cosConfig.backupConfigured &&
    options.dbPath !== ':memory:'

  let timer: NodeJS.Timeout | null = null
  let running = false

  const insertRunStmt = options.db.prepare(`
    INSERT INTO backup_runs (
      id, trigger, status, cos_key, byte_size, duration_ms, error_message, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `)

  const listRunsStmt = options.db.prepare(`
    SELECT id, trigger, status, cos_key, byte_size, duration_ms, error_message, created_at
    FROM backup_runs
    ORDER BY created_at DESC
    LIMIT ?
  `)

  const lastSuccessStmt = options.db.prepare(`
    SELECT created_at
    FROM backup_runs
    WHERE status = 'success'
    ORDER BY created_at DESC
    LIMIT 1
  `)

  function recordRun(params: Omit<BackupRunRecord, 'id'>): BackupRunRecord {
    const id = crypto.randomUUID()
    insertRunStmt.run(
      id,
      params.trigger,
      params.status,
      params.cosKey,
      params.byteSize,
      params.durationMs,
      params.errorMessage,
      params.createdAt,
    )
    return { id, ...params }
  }

  function listRuns(limit = 20): BackupRunRecord[] {
    const safeLimit = Math.max(1, Math.min(100, Math.floor(limit)))
    const rows = listRunsStmt.all(safeLimit) as unknown as BackupRunRow[]
    return rows.map(mapBackupRow)
  }

  function getLastSuccessAt(): string | null {
    const row = lastSuccessStmt.get() as { created_at: string } | undefined
    return row?.created_at ?? null
  }

  async function runBackupNow(
    trigger: BackupTrigger = 'manual',
  ): Promise<{ ok: boolean; run: BackupRunRecord; error?: string }> {
    const startedMs = Date.now()
    const createdAt = new Date(startedMs).toISOString()

    if (!options.cosConfig.backupConfigured) {
      const msg = 'COS backup bucket credentials are not configured'
      const run = recordRun({
        trigger,
        status: 'skipped',
        cosKey: null,
        byteSize: null,
        durationMs: 0,
        errorMessage: msg,
        createdAt,
      })
      return { ok: false, run, error: msg }
    }

    if (running) {
      const msg = 'A backup task is already running'
      return {
        ok: false,
        run: {
          id: 'in-flight',
          trigger,
          status: 'skipped',
          cosKey: null,
          byteSize: null,
          durationMs: 0,
          errorMessage: msg,
          createdAt,
        },
        error: msg,
      }
    }

    running = true
    const tempSnapshotPath = path.join(
      os.tmpdir(),
      `botc-backup-${crypto.randomUUID()}.sqlite`,
    )
    try {
      if (options.beforeBackup) {
        try {
          await options.beforeBackup()
        } catch (err) {
          console.warn(
            '[backup-scheduler] beforeBackup cleanup failed:',
            err instanceof Error ? err.message : 'unknown error',
          )
        }
      }
      const escapedTemp = tempSnapshotPath.replace(/'/g, "''")
      options.db.exec(`VACUUM INTO '${escapedTemp}'`)
      const rawBytes = fs.readFileSync(tempSnapshotPath)
      const gzBytes = zlib.gzipSync(rawBytes, { level: 6 })
      const cosKey = `sqlite/botc-${formatCompactTimestamp(createdAt)}.sqlite.gz`

      const upload = await cosClient.putObject(
        options.cosConfig.backupBucket,
        cosKey,
        gzBytes,
        'application/gzip',
      )
      const durationMs = Math.max(0, Date.now() - startedMs)
      if (!upload.ok) {
        const errMsg = upload.error.slice(0, 300)
        const run = recordRun({
          trigger,
          status: 'failed',
          cosKey,
          byteSize: gzBytes.byteLength,
          durationMs,
          errorMessage: errMsg,
          createdAt,
        })
        return { ok: false, run, error: errMsg }
      }

      const run = recordRun({
        trigger,
        status: 'success',
        cosKey,
        byteSize: gzBytes.byteLength,
        durationMs,
        errorMessage: null,
        createdAt,
      })
      return { ok: true, run }
    } catch (err) {
      const durationMs = Math.max(0, Date.now() - startedMs)
      const errMsg = (err instanceof Error ? err.message : 'Backup failed').slice(0, 300)
      const run = recordRun({
        trigger,
        status: 'failed',
        cosKey: null,
        byteSize: null,
        durationMs,
        errorMessage: errMsg,
        createdAt,
      })
      return { ok: false, run, error: errMsg }
    } finally {
      running = false
      try {
        if (fs.existsSync(tempSnapshotPath)) {
          fs.unlinkSync(tempSnapshotPath)
        }
      } catch {
        // Ignore temp file cleanup failures
      }
    }
  }

  function shouldRunScheduledBackup(nowMs = Date.now()): boolean {
    if (!enabled || running) return false
    if (getUtc8Hour(nowMs) < targetHourUtc8) return false
    const lastSuccessAt = getLastSuccessAt()
    if (!lastSuccessAt) return true
    const lastMs = Date.parse(lastSuccessAt)
    if (!Number.isFinite(lastMs)) return true
    return nowMs - lastMs >= MIN_AUTO_BACKUP_GAP_MS
  }

  function start(): void {
    if (!enabled || timer) return
    timer = setInterval(() => {
      if (shouldRunScheduledBackup()) {
        void runBackupNow('auto').catch(() => {
          // Recorded in backup_runs
        })
      }
    }, checkIntervalMs)
    timer.unref()
  }

  function stop(): void {
    if (timer) {
      clearInterval(timer)
      timer = null
    }
  }

  function getStatus(): BackupStatusSummary {
    const runs = listRuns(1)
    return {
      configured: options.cosConfig.backupConfigured,
      region: options.cosConfig.region,
      bucket: options.cosConfig.backupBucket || null,
      enabled,
      targetHourUtc8,
      running,
      lastSuccessAt: getLastSuccessAt(),
      lastRun: runs[0] ?? null,
    }
  }

  return {
    runBackupNow,
    listRuns,
    getStatus,
    shouldRunScheduledBackup,
    start,
    stop,
  }
}
