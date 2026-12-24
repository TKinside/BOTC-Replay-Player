import express from 'express'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Server } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildSessionCookie,
  generateSessionToken,
  hashSessionToken,
} from '../announcements/auth.ts'
import { createAnnouncementStore, openAnnouncementDb } from '../announcements/db.ts'
import { runServerMigrations } from '../db/migrations.ts'
import { createUserAccountStore } from '../accounts/db.ts'
import { createAccountRouter } from '../accounts/router.ts'
import { createBackupScheduler } from '../cos/backupScheduler.ts'
import {
  createMaintenanceGate,
  hasValidAdminSession,
  toPublicMaintenanceState,
} from './gate.ts'
import { createMaintenanceRouter } from './router.ts'
import { createMaintenanceStore, validateMaintenanceInput } from './store.ts'

const activeServers: Server[] = []
const activeDbs: Array<{ close: () => void }> = []
const tempDirs: string[] = []

afterEach(async () => {
  while (activeServers.length > 0) {
    const srv = activeServers.pop()!
    await new Promise<void>((res) => srv.close(() => res()))
  }
  while (activeDbs.length > 0) {
    activeDbs.pop()!.close()
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

async function createTestApp() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'botc-maint-test-'))
  tempDirs.push(dir)
  const dbPath = path.join(dir, 'botc.sqlite')
  const db = openAnnouncementDb(dbPath)
  activeDbs.push(db)
  runServerMigrations(db)
  const adminStore = createAnnouncementStore(db)
  const userStore = createUserAccountStore(db)
  const maintenanceStore = createMaintenanceStore(db)
  const backupScheduler = createBackupScheduler({
    db,
    dbPath,
    cosConfig: {
      region: '',
      secretId: '',
      secretKey: '',
      backupBucket: '',
      mediaBucket: '',
      backupConfigured: false,
      mediaConfigured: false,
    },
  })

  const app = express()
  app.get('/api/health', (_req, res) => res.json({ ok: true }))
  app.use(
    createMaintenanceGate({
      store: maintenanceStore,
      adminSessionStore: adminStore,
    }),
  )
  app.use(
    createAccountRouter({
      userStore,
      adminSessionStore: adminStore,
      backupScheduler,
      cosBackupConfigured: false,
      cosMediaConfigured: false,
      cookieSecure: false,
      getMaintenanceState: (req) =>
        toPublicMaintenanceState(
          maintenanceStore.get(),
          hasValidAdminSession(req, adminStore),
        ),
    }),
  )
  app.use(
    createMaintenanceRouter({
      store: maintenanceStore,
      adminSessionStore: adminStore,
    }),
  )
  app.get('/api/announcements', (_req, res) => res.json({ items: [] }))
  app.get('/api/image-proxy', (_req, res) => res.json({ ok: true }))
  app.get('/api/vision-proxy', (_req, res) => res.json({ ok: true }))
  app.get('/api/sync/bootstrap', (_req, res) => res.json({ ok: true }))
  app.get('/api/admin/custom-check', (_req, res) => res.json({ ok: true }))
  app.get('/matches/123', (_req, res) => res.send('ok'))

  const server = app.listen(0, '127.0.0.1')
  activeServers.push(server)
  await new Promise<void>((res) => server.once('listening', () => res()))
  const addr = server.address() as { port: number }
  const baseUrl = `http://127.0.0.1:${addr.port}`

  const adminToken = generateSessionToken()
  const expiresAt = new Date(Date.now() + 3_600_000).toISOString()
  adminStore.createSession(hashSessionToken(adminToken), expiresAt)
  const adminCookie = buildSessionCookie(adminToken, false).split(';')[0]!

  return { baseUrl, adminCookie, maintenanceStore }
}

describe('server maintenance store & validation', () => {
  it('enforces startedAt transition rules', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'botc-maint-store-'))
    tempDirs.push(dir)
    const db = openAnnouncementDb(path.join(dir, 'botc.sqlite'))
    activeDbs.push(db)
    runServerMigrations(db)
    const store = createMaintenanceStore(db)

    expect(store.get().enabled).toBe(false)
    expect(store.get().startedAt).toBeNull()

    const s1 = store.set(
      { enabled: true, message: '升级中', expectedEndAt: null },
      '2026-12-24T01:00:00.000Z',
    )
    expect(s1.startedAt).toBe('2026-12-24T01:00:00.000Z')

    const s2 = store.set(
      {
        enabled: true,
        message: '预计延长',
        expectedEndAt: '2026-12-24T03:00:00.000Z',
      },
      '2026-12-24T01:30:00.000Z',
    )
    expect(s2.startedAt).toBe('2026-12-24T01:00:00.000Z')
    expect(s2.message).toBe('预计延长')

    const s3 = store.set(
      { enabled: false, message: '', expectedEndAt: null },
      '2026-12-24T02:00:00.000Z',
    )
    expect(s3.enabled).toBe(false)
    expect(s3.startedAt).toBeNull()
  })

  it('validates enabled, message length, and expectedEndAt range', () => {
    const now = Date.parse('2026-12-24T01:00:00.000Z')
    expect(validateMaintenanceInput(null, now).ok).toBe(false)
    expect(validateMaintenanceInput({ enabled: 'yes' }, now).ok).toBe(false)
    expect(
      validateMaintenanceInput({ enabled: true, message: 'a'.repeat(201) }, now)
        .ok,
    ).toBe(false)
    expect(
      validateMaintenanceInput(
        { enabled: true, expectedEndAt: 'not-a-date' },
        now,
      ).ok,
    ).toBe(false)
    expect(
      validateMaintenanceInput(
        { enabled: true, expectedEndAt: '2027-03-01T00:00:00.000Z' },
        now,
      ).ok,
    ).toBe(false)

    const ok = validateMaintenanceInput(
      {
        enabled: true,
        message: '  数据库升级  ',
        expectedEndAt: '2026-12-24T04:00:00+08:00',
      },
      now,
    )
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.value.message).toBe('数据库升级')
      expect(ok.value.expectedEndAt).toBe('2026-12-23T20:00:00.000Z')
    }
  })
})

describe('server maintenance gate & router', () => {
  it('blocks non-exempt /api routes with 503 + Retry-After, bypasses admin and passthroughs', async () => {
    const { baseUrl, adminCookie } = await createTestApp()

    // Disabled -> sync & capabilities work normally
    expect((await fetch(`${baseUrl}/api/sync/bootstrap`)).status).toBe(200)
    const capOff = (await (await fetch(`${baseUrl}/api/capabilities`)).json()) as {
      maintenance: unknown
    }
    expect(capOff.maintenance).toBeNull()

    // Admin PUT requires session and Origin
    expect(
      (
        await fetch(`${baseUrl}/api/admin/settings/maintenance`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', Origin: baseUrl },
          body: JSON.stringify({ enabled: true, message: '升级中', expectedEndAt: null }),
        })
      ).status,
    ).toBe(401)
    expect(
      (
        await fetch(`${baseUrl}/api/admin/settings/maintenance`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Cookie: adminCookie,
            Origin: 'https://evil.example',
          },
          body: JSON.stringify({ enabled: true, message: '升级中', expectedEndAt: null }),
        })
      ).status,
    ).toBe(403)

    // Enable maintenance via admin API
    const eta = new Date(Date.now() + 10 * 60_000).toISOString()
    const putRes = await fetch(`${baseUrl}/api/admin/settings/maintenance`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        Origin: baseUrl,
      },
      body: JSON.stringify({ enabled: true, message: '数据库迁移', expectedEndAt: eta }),
    })
    expect(putRes.status).toBe(200)

    // Non-exempt /api route returns 503 with Retry-After
    const blocked = await fetch(`${baseUrl}/api/sync/bootstrap`)
    expect(blocked.status).toBe(503)
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThanOrEqual(30)
    const body = (await blocked.json()) as {
      code: string
      maintenance: { message: string; bypass: boolean }
    }
    expect(body.code).toBe('maintenance')
    expect(body.maintenance.message).toBe('数据库迁移')
    expect(body.maintenance.bypass).toBe(false)

    // Passthrough routes & non-API route pass
    for (const p of [
      '/api/health',
      '/api/capabilities',
      '/api/announcements',
      '/api/image-proxy',
      '/api/vision-proxy',
      '/api/admin/custom-check',
      '/matches/123',
    ]) {
      expect((await fetch(`${baseUrl}${p}`)).status, p).toBe(200)
    }

    // Valid admin cookie bypasses gate and reports bypass: true in capabilities
    expect(
      (
        await fetch(`${baseUrl}/api/sync/bootstrap`, {
          headers: { Cookie: adminCookie },
        })
      ).status,
    ).toBe(200)
    const capAnon = (await (await fetch(`${baseUrl}/api/capabilities`)).json()) as {
      maintenance: { bypass: boolean }
    }
    const capAdmin = (
      await (
        await fetch(`${baseUrl}/api/capabilities`, {
          headers: { Cookie: adminCookie },
        })
      ).json()
    ) as { maintenance: { bypass: boolean } }
    expect(capAnon.maintenance.bypass).toBe(false)
    expect(capAdmin.maintenance.bypass).toBe(true)
  })
})
