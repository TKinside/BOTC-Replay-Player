import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { afterEach, describe, expect, it } from 'vitest'
import { openAnnouncementDb } from '../announcements/db.ts'
import { runServerMigrations } from '../db/migrations.ts'
import { createBackupScheduler } from './backupScheduler.ts'

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'botc-backup-test-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
  }
})

describe('COS backupScheduler', () => {
  it('runs VACUUM INTO, compresses with gzip, uploads to COS, and records run metadata', async () => {
    const dir = makeTempDir()
    const dbPath = path.join(dir, 'botc.sqlite')
    const db = openAnnouncementDb(dbPath)
    runServerMigrations(db)
    let uploadedKey = ''
    let uploadedBytes: Uint8Array | null = null

    try {
      const scheduler = createBackupScheduler({
        db,
        dbPath,
        cosConfig: {
          region: 'ap-guangzhou',
          mediaBucket: 'botc-media-1',
          backupBucket: 'botc-backup-1',
          secretId: 'sid',
          secretKey: 'skey',
          backupConfigured: true,
          mediaConfigured: true,
        },
        fetchFn: async (input, init) => {
          const url = new URL(typeof input === 'string' ? input : input.toString())
          uploadedKey = url.pathname.slice(1)
          uploadedBytes = init?.body as Uint8Array
          return new Response('', { status: 200, headers: { ETag: '"ok-etag"' } })
        },
      })

      const res = await scheduler.runBackupNow('manual')
      expect(res.ok).toBe(true)
      expect(res.run.status).toBe('success')
      expect(uploadedKey).toMatch(/^sqlite\/botc-\d{8}T\d{6}Z\.sqlite\.gz$/)
      expect(uploadedBytes).not.toBeNull()

      const decompressed = zlib.gunzipSync(Buffer.from(uploadedBytes!))
      expect(decompressed.subarray(0, 15).toString('ascii')).toBe('SQLite format 3')

      const status = scheduler.getStatus()
      expect(status.configured).toBe(true)
      expect(status.lastSuccessAt).toBe(res.run.createdAt)
      expect(scheduler.listRuns(5)).toHaveLength(1)
    } finally {
      db.close()
    }
  })

  it('skips cleanly when COS backup bucket is not configured', async () => {
    const dir = makeTempDir()
    const dbPath = path.join(dir, 'botc.sqlite')
    const db = openAnnouncementDb(dbPath)
    runServerMigrations(db)
    try {
      const scheduler = createBackupScheduler({
        db,
        dbPath,
        cosConfig: {
          region: 'ap-guangzhou',
          mediaBucket: '',
          backupBucket: '',
          secretId: '',
          secretKey: '',
          backupConfigured: false,
          mediaConfigured: false,
        },
      })
      const res = await scheduler.runBackupNow('manual')
      expect(res.ok).toBe(false)
      expect(res.run.status).toBe('skipped')
      expect(scheduler.shouldRunScheduledBackup()).toBe(false)
    } finally {
      db.close()
    }
  })
})
