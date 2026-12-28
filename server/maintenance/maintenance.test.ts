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
  createFullSiteShutdownMiddleware,
  createMaintenanceGate,
  hasValidAdminSession,
  toPublicMaintenanceState,
} from './gate.ts'
import {
  escapeMaintenanceHtml,
  formatMaintenanceEtaShanghai,
  renderFullShutdownPageHtml,
} from './pageHtml.ts'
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
  const templateHtml = fs.readFileSync(
    path.resolve(process.cwd(), 'deploy', 'maintenance.html'),
    'utf8',
  )
  app.use(
    createMaintenanceRouter({
      store: maintenanceStore,
      adminSessionStore: adminStore,
      templateHtml,
    }),
  )
  app.get('/api/announcements', (_req, res) => res.json({ items: [] }))
  app.get('/api/image-proxy', (_req, res) => res.json({ ok: true }))
  app.get('/api/vision-proxy', (_req, res) => res.json({ ok: true }))
  app.get('/api/sync/bootstrap', (_req, res) => res.json({ ok: true }))
  app.get('/api/admin/custom-check', (_req, res) => res.json({ ok: true }))
  app.use(
    createFullSiteShutdownMiddleware({
      store: maintenanceStore,
      adminSessionStore: adminStore,
      templateHtml,
      isProd: true,
    }),
  )
  app.get('/', (_req, res) => res.send('home-ok'))
  app.get('/admin', (_req, res) => res.send('admin-ok'))
  app.get('/admin/maintenance', (_req, res) => res.send('admin-maint-ok'))
  app.get('/assets/app.js', (_req, res) => res.send('asset-ok'))
  app.get('/s/demo', (_req, res) => res.send('share-ok'))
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
      { mode: 'cloud', enabled: true, message: '升级中', expectedEndAt: null },
      '2026-12-24T01:00:00.000Z',
    )
    expect(s1.mode).toBe('cloud')
    expect(s1.startedAt).toBe('2026-12-24T01:00:00.000Z')

    const s2 = store.set(
      {
        mode: 'full',
        enabled: true,
        message: '预计延长',
        expectedEndAt: '2026-12-24T03:00:00.000Z',
      },
      '2026-12-24T01:30:00.000Z',
    )
    expect(s2.mode).toBe('full')
    expect(s2.startedAt).toBe('2026-12-24T01:00:00.000Z')
    expect(s2.message).toBe('预计延长')

    const s3 = store.set(
      { mode: 'off', enabled: false, message: '', expectedEndAt: null },
      '2026-12-24T02:00:00.000Z',
    )
    expect(s3.mode).toBe('off')
    expect(s3.enabled).toBe(false)
    expect(s3.startedAt).toBeNull()
  })

  it('normalizes legacy enabled-only stored records to cloud/off seamlessly', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'botc-maint-legacy-'))
    tempDirs.push(dir)
    const db = openAnnouncementDb(path.join(dir, 'botc.sqlite'))
    activeDbs.push(db)
    runServerMigrations(db)
    db.prepare(
      'INSERT INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)',
    ).run(
      'maintenance_mode',
      JSON.stringify({
        enabled: true,
        message: '旧格式维护',
        expectedEndAt: null,
        startedAt: '2026-12-20T00:00:00.000Z',
      }),
      '2026-12-20T00:00:00.000Z',
    )
    const store = createMaintenanceStore(db)
    expect(store.get().mode).toBe('cloud')
    expect(store.get().enabled).toBe(true)
    expect(store.get().message).toBe('旧格式维护')
  })

  it('validates mode/enabled, message length, and expectedEndAt range', () => {
    const now = Date.parse('2026-12-24T01:00:00.000Z')
    expect(validateMaintenanceInput(null, now).ok).toBe(false)
    expect(validateMaintenanceInput({ enabled: 'yes' }, now).ok).toBe(false)
    expect(validateMaintenanceInput({ mode: 'invalid' }, now).ok).toBe(false)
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
      expect(ok.value.mode).toBe('cloud')
      expect(ok.value.message).toBe('数据库升级')
      expect(ok.value.expectedEndAt).toBe('2026-12-23T20:00:00.000Z')
    }

    const okFull = validateMaintenanceInput(
      { mode: 'full', message: '全站升级中' },
      now,
    )
    expect(okFull.ok).toBe(true)
    if (okFull.ok) {
      expect(okFull.value.mode).toBe('full')
      expect(okFull.value.enabled).toBe(true)
    }
  })

  it('escapes HTML, formats Shanghai ETA, and strips probe script in preview mode', () => {
    const templateHtml = fs.readFileSync(
      path.resolve(process.cwd(), 'deploy', 'maintenance.html'),
      'utf8',
    )
    expect(templateHtml).toContain('/api/capabilities')
    expect(templateHtml).toContain("m.mode === 'full'")
    expect(escapeMaintenanceHtml('<script>"a&b\'</script>')).toBe(
      '&lt;script&gt;&quot;a&amp;b&#39;&lt;/script&gt;',
    )

    const nowMs = Date.parse('2026-12-28T06:00:00.000Z')
    const future = formatMaintenanceEtaShanghai('2026-12-28T08:30:00.000Z', nowMs)
    expect(future?.overdue).toBe(false)
    expect(future?.text).toContain('16:30')

    const overdue = formatMaintenanceEtaShanghai('2026-12-28T05:00:00.000Z', nowMs)
    expect(overdue?.overdue).toBe(true)

    const liveHtml = renderFullShutdownPageHtml(
      templateHtml,
      {
        message: '系统升级 <img src=x onerror=alert(1)> $&',
        expectedEndAt: '2026-12-28T08:30:00.000Z',
      },
      { nowMs },
    )
    expect(liveHtml).toContain('&lt;img src=x onerror=alert(1)&gt; $&amp;')
    expect(liveHtml).not.toContain('<img src=x')
    expect(liveHtml).toContain('16:30')
    expect(liveHtml).toContain('<script>')

    const previewHtml = renderFullShutdownPageHtml(
      templateHtml,
      { message: '草稿说明', expectedEndAt: null },
      { preview: true, nowMs },
    )
    expect(previewHtml).toContain('草稿说明')
    expect(previewHtml).toContain('预览模式')
    expect(previewHtml).not.toContain('<script>')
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

    // Switch to full shutdown mode
    const fullEta = new Date(Date.now() + 25 * 60_000).toISOString()
    const fullRes = await fetch(`${baseUrl}/api/admin/settings/maintenance`, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
        Cookie: adminCookie,
        Origin: baseUrl,
      },
      body: JSON.stringify({
        mode: 'full',
        message: '全站停机维护测试',
        expectedEndAt: fullEta,
      }),
    })
    expect(fullRes.status).toBe(200)

    // Anonymous visitors receive 503 dynamic maintenance HTML on all public pages
    for (const p of ['/', '/matches/123', '/s/demo']) {
      const r = await fetch(`${baseUrl}${p}`)
      expect(r.status, p).toBe(503)
      expect(r.headers.get('cache-control')).toBe('no-store')
      expect(Number(r.headers.get('retry-after'))).toBeGreaterThanOrEqual(30)
      const html = await r.text()
      expect(html).toContain('全站停机维护测试')
      expect(html).toContain('预计恢复时间')
    }

    // Tightened full-mode API allowlist blocks announcements & proxies
    for (const p of ['/api/announcements', '/api/image-proxy', '/api/vision-proxy', '/api/sync/bootstrap']) {
      expect((await fetch(`${baseUrl}${p}`)).status, p).toBe(503)
    }

    // Health, capabilities, admin pages, admin assets, and admin APIs remain open
    for (const p of ['/api/health', '/api/capabilities', '/api/admin/custom-check', '/admin', '/admin/maintenance', '/assets/app.js']) {
      expect((await fetch(`${baseUrl}${p}`)).status, p).toBe(200)
    }

    // Admin cookie bypasses public pages and reports mode: 'full', bypass: true
    expect((await fetch(`${baseUrl}/`, { headers: { Cookie: adminCookie } })).status).toBe(200)
    const capFullAnon = (await (await fetch(`${baseUrl}/api/capabilities`)).json()) as {
      maintenance: { mode: string; bypass: boolean }
    }
    const capFullAdmin = (
      await (await fetch(`${baseUrl}/api/capabilities`, { headers: { Cookie: adminCookie } })).json()
    ) as { maintenance: { mode: string; bypass: boolean } }
    expect(capFullAnon.maintenance.mode).toBe('full')
    expect(capFullAnon.maintenance.bypass).toBe(false)
    expect(capFullAdmin.maintenance.mode).toBe('full')
    expect(capFullAdmin.maintenance.bypass).toBe(true)

    // Preview endpoint requires admin auth and renders draft text without probe script
    expect((await fetch(`${baseUrl}/api/admin/settings/maintenance/preview`)).status).toBe(401)
    const previewRes = await fetch(
      `${baseUrl}/api/admin/settings/maintenance/preview?message=${encodeURIComponent('草稿预览<b>测试</b>')}`,
      { headers: { Cookie: adminCookie } },
    )
    expect(previewRes.status).toBe(200)
    const previewHtml = await previewRes.text()
    expect(previewHtml).toContain('草稿预览&lt;b&gt;测试&lt;/b&gt;')
    expect(previewHtml).toContain('预览模式')
    expect(previewHtml).not.toContain('<script>')
  })
})
