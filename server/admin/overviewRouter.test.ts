import express from 'express'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createAnnouncementStore, openAnnouncementDb } from '../announcements/db.ts'
import { hashSessionToken, SESSION_COOKIE_NAME } from '../announcements/auth.ts'
import { runServerMigrations } from '../db/migrations.ts'
import { createUserAccountStore } from '../accounts/db.ts'
import { createSocialStore } from '../social/db.ts'
import { createAdminOverviewRouter } from './overviewRouter.ts'

async function startTestServer(app: express.Express) {
  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', resolve))
  const addr = server.address() as { port: number }
  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

describe('server/admin/overviewRouter', () => {
  const cleanups: Array<() => Promise<void> | void> = []

  afterEach(async () => {
    while (cleanups.length > 0) {
      const fn = cleanups.pop()!
      await fn()
    }
  })

  it('requires admin auth, aggregates metrics/alerts, searches shares, and force-revokes', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'botc-admin-overview-'))
    const dbPath = path.join(tmpDir, 'botc.sqlite')
    const db = openAnnouncementDb(dbPath)
    runServerMigrations(db)
    const announcementStore = createAnnouncementStore(db)
    const userStore = createUserAccountStore(db)
    const socialStore = createSocialStore(db)

    const token = 'admin-test-token'
    announcementStore.createSession(
      hashSessionToken(token),
      new Date(Date.now() + 60 * 60 * 1000).toISOString(),
    )
    const adminCookie = `${SESSION_COOKIE_NAME}=${token}`

    const reg = userStore.registerUser({
      handle: 'alice_ov',
      displayName: '爱丽丝',
      password: 'AlicePassword123!',
      email: null,
      inviteCode: null,
      requireInvite: false,
    })
    if (!reg.ok) throw new Error(reg.error)

    const shareRes = socialStore.createShare(reg.user, {
      kind: 'script',
      clientId: 'sc-ov-1',
      title: '测试剧本分享',
      passcode: null,
      defaultBlind: false,
      allowImport: true,
      expiresInDays: null,
      inlineMatch: null,
      inlineScript: {
        clientId: 'sc-ov-1',
        baseVersion: null,
        force: true,
        name: '自制剧本',
        scriptVersion: 'v1',
        contentHash: 'h1',
        pinned: false,
        customRoleActionsJson: '{}',
        rawJson: null,
        lastUsedAt: null,
        clientCreatedAt: new Date().toISOString(),
        clientUpdatedAt: new Date().toISOString(),
        snapshot: {
          hash: 'snap-h1',
          name: '自制剧本',
          version: 'v1',
          json: JSON.stringify({ id: 'sc-ov-1', name: '自制剧本', roles: [] }),
          byteSize: 45,
        },
      },
    })
    if (!shareRes.ok) throw new Error(shareRes.error)

    const mockBackup = {
      start: () => {},
      stop: () => {},
      shouldRunScheduledBackup: () => false,
      getStatus: () => ({
        configured: true,
        region: 'ap-guangzhou',
        bucket: 'botc-backup-test',
        enabled: true,
        targetHourUtc8: 4,
        running: false,
        lastSuccessAt: new Date(Date.now() - 72 * 60 * 60 * 1000).toISOString(),
        lastRun: {
          id: 'r1',
          trigger: 'auto' as const,
          status: 'failed' as const,
          cosKey: null,
          byteSize: null,
          durationMs: 120,
          errorMessage: '模拟超时',
          createdAt: new Date().toISOString(),
        },
      }),
      listRuns: () => [],
      runBackupNow: async () => {
        throw new Error('unused')
      },
    }

    const uploadsDir = path.join(tmpDir, 'uploads')
    const feedbackUploadsDir = path.join(tmpDir, 'feedback-uploads')
    const otherDir = path.join(tmpDir, 'misc')
    fs.mkdirSync(uploadsDir, { recursive: true })
    fs.mkdirSync(feedbackUploadsDir, { recursive: true })
    fs.mkdirSync(otherDir, { recursive: true })
    fs.writeFileSync(path.join(uploadsDir, 'notice.png'), Buffer.alloc(1200))
    fs.writeFileSync(path.join(feedbackUploadsDir, 'shot.png'), Buffer.alloc(2400))
    fs.writeFileSync(path.join(otherDir, 'temp.bin'), Buffer.alloc(500))

    const mockMaintenanceStore = {
      get: () => ({
        mode: 'cloud' as const,
        enabled: true,
        message: '维护测试',
        expectedEndAt: null,
        startedAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }),
    }

    const app = express()
    app.use(
      createAdminOverviewRouter({
        db,
        dbPath,
        dataDir: tmpDir,
        uploadsDir,
        feedbackUploadsDir,
        maintenanceStore: mockMaintenanceStore,
        adminSessionStore: announcementStore,
        backupScheduler: mockBackup,
      }),
    )
    const srv = await startTestServer(app)
    cleanups.push(async () => {
      await srv.close()
      db.close()
      fs.rmSync(tmpDir, { recursive: true, force: true })
    })

    // Unauthenticated rejected
    const unauth = await fetch(`${srv.baseUrl}/api/admin/overview`)
    expect(unauth.status).toBe(401)

    // Overview returns stats & backup alerts
    const ovRes = await fetch(`${srv.baseUrl}/api/admin/overview`, {
      headers: { Cookie: adminCookie },
    })
    expect(ovRes.status).toBe(200)
    const ov = (await ovRes.json()) as {
      users: { total: number }
      content: { activeShares: number; totalShares: number }
      storage: {
        sqliteBytes: number
        announcementUploadsBytes: number
        feedbackUploadsBytes: number
        dataDirOtherBytes: number
        hostNonAppBytes: number | null
      }
      runtime: {
        uptimeSec: number
        nodeVersion: string
        nodeEnv: string
        maintenanceEnabled: boolean
      }
      alerts: Array<{ code: string }>
    }
    expect(ov.users.total).toBe(1)
    expect(ov.content.activeShares).toBe(1)
    expect(ov.storage.sqliteBytes).toBeGreaterThan(0)
    expect(ov.storage.announcementUploadsBytes).toBe(1200)
    expect(ov.storage.feedbackUploadsBytes).toBe(2400)
    expect(ov.storage.dataDirOtherBytes).toBe(500)
    expect(ov.runtime.uptimeSec).toBeGreaterThanOrEqual(0)
    expect(ov.runtime.nodeVersion).toBe(process.version)
    expect(ov.runtime.maintenanceEnabled).toBe(true)
    expect(typeof ov.runtime.nodeEnv).toBe('string')
    expect(ov.alerts.some((a) => a.code === 'BACKUP_FAILED')).toBe(true)
    expect(ov.alerts.some((a) => a.code === 'BACKUP_STALE')).toBe(true)

    // Search shares & force-revoke
    const listRes = await fetch(`${srv.baseUrl}/api/admin/shares?q=alice_ov`, {
      headers: { Cookie: adminCookie },
    })
    expect(listRes.status).toBe(200)
    const list = (await listRes.json()) as {
      total: number
      items: Array<{ slug: string }>
    }
    expect(list.total).toBe(1)
    expect(list.items[0]?.slug).toBe(shareRes.share.slug)

    const revokeRes = await fetch(
      `${srv.baseUrl}/api/admin/shares/${shareRes.share.slug}/revoke`,
      {
        method: 'POST',
        headers: {
          Cookie: adminCookie,
          Origin: srv.baseUrl,
        },
      },
    )
    expect(revokeRes.status).toBe(200)

    // Active share count drops to 0
    const afterOv = (await fetch(`${srv.baseUrl}/api/admin/overview`, {
      headers: { Cookie: adminCookie },
    }).then((r) => r.json())) as {
      content: { activeShares: number; totalShares: number }
    }
    expect(afterOv.content.activeShares).toBe(0)
    expect(afterOv.content.totalShares).toBe(1)
  })
})
