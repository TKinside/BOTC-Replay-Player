import express from 'express'
import http from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { hashSessionToken, SESSION_COOKIE_NAME } from '../announcements/auth.ts'
import { createAnnouncementStore, openAnnouncementDb } from '../announcements/db.ts'
import { createBackupScheduler } from '../cos/backupScheduler.ts'
import { runServerMigrations } from '../db/migrations.ts'
import { createUserAccountStore, USER_SESSION_COOKIE_NAME } from './db.ts'
import { createAccountRouter } from './router.ts'

interface TestHarness {
  baseUrl: string
  adminCookie: string
  close: () => Promise<void>
}

const activeHarnesses: TestHarness[] = []

async function createHarness(): Promise<TestHarness> {
  const db = openAnnouncementDb(':memory:')
  runServerMigrations(db)
  const adminStore = createAnnouncementStore(db)
  const userStore = createUserAccountStore(db)
  const adminRawToken = 'admin-test-token'
  adminStore.createSession(
    hashSessionToken(adminRawToken),
    new Date(Date.now() + 3600_000).toISOString(),
  )
  const backupScheduler = createBackupScheduler({
    db,
    dbPath: ':memory:',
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

  const app = express()
  app.use(
    createAccountRouter({
      userStore,
      adminSessionStore: adminStore,
      backupScheduler,
      cosBackupConfigured: false,
      cosMediaConfigured: false,
      cookieSecure: false,
    }),
  )

  const server = http.createServer(app)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address() as { port: number }
  const baseUrl = `http://127.0.0.1:${addr.port}`
  const harness: TestHarness = {
    baseUrl,
    adminCookie: `${SESSION_COOKIE_NAME}=${adminRawToken}`,
    close: async () => {
      backupScheduler.stop()
      await new Promise<void>((resolve) => server.close(() => resolve()))
      db.close()
    },
  }
  activeHarnesses.push(harness)
  return harness
}

function extractCookie(res: Response, name: string): string {
  const setCookie = res.headers.get('set-cookie') ?? ''
  const match = new RegExp(`${name}=([^;]+)`).exec(setCookie)
  return match ? `${name}=${match[1]}` : ''
}

afterEach(async () => {
  while (activeHarnesses.length > 0) {
    const h = activeHarnesses.pop()
    if (h) await h.close()
  }
})

describe('accounts, invites, recovery codes & capabilities router', () => {
  it('enforces invite_only by default, consumes invite codes, supports recovery & admin governance', async () => {
    const h = await createHarness()
    const originHeaders = { Origin: h.baseUrl, 'Content-Type': 'application/json' }

    // Capabilities defaults to invite_only
    const capsRes = await fetch(`${h.baseUrl}/api/capabilities`)
    expect(capsRes.status).toBe(200)
    const caps = (await capsRes.json()) as {
      available: boolean
      auth: boolean
      registrationMode: string
    }
    expect(caps.available).toBe(true)
    expect(caps.auth).toBe(true)
    expect(caps.registrationMode).toBe('invite_only')

    // Register without invite code fails
    const noInvite = await fetch(`${h.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: originHeaders,
      body: JSON.stringify({
        handle: 'storyteller1',
        displayName: '说书人一号',
        password: 'password123',
      }),
    })
    expect(noInvite.status).toBe(400)

    // Origin CSRF protection
    const badOrigin = await fetch(`${h.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: 'x12', password: 'password123' }),
    })
    expect(badOrigin.status).toBe(403)

    // Admin creates 1 single-use invite code
    const inviteRes = await fetch(`${h.baseUrl}/api/admin/invites`, {
      method: 'POST',
      headers: { ...originHeaders, Cookie: h.adminCookie },
      body: JSON.stringify({ count: 1, maxUses: 1, expiresInDays: 7, note: '内测群' }),
    })
    expect(inviteRes.status).toBe(201)
    const inviteData = (await inviteRes.json()) as {
      created: Array<{ code: string; item: { id: string } }>
    }
    const inviteCode = inviteData.created[0]!.code

    // Register succeeds and returns 8 recovery codes + cookie
    const regRes = await fetch(`${h.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: originHeaders,
      body: JSON.stringify({
        handle: 'storyteller1',
        displayName: '说书人一号',
        password: 'password123',
        email: 'st1@example.com',
        inviteCode,
      }),
    })
    expect(regRes.status).toBe(201)
    const regData = (await regRes.json()) as {
      user: { id: string; handle: string; profileVisibility: string; quotaMatches: number }
      recoveryCodes: string[]
    }
    expect(regData.user.handle).toBe('storyteller1')
    expect(regData.user.profileVisibility).toBe('private')
    expect(regData.user.quotaMatches).toBe(500)
    expect(regData.recoveryCodes).toHaveLength(8)
    const userCookie = extractCookie(regRes, USER_SESSION_COOKIE_NAME)
    expect(userCookie).toBeTruthy()

    // Re-using exhausted invite code fails
    const reused = await fetch(`${h.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: originHeaders,
      body: JSON.stringify({
        handle: 'storyteller2',
        displayName: '说书人二号',
        password: 'password123',
        inviteCode,
      }),
    })
    expect(reused.status).toBe(400)

    // Update profile visibility & bio
    const patchRes = await fetch(`${h.baseUrl}/api/auth/me`, {
      method: 'PATCH',
      headers: { ...originHeaders, Cookie: userCookie },
      body: JSON.stringify({ bio: '喜欢暗流涌动', profileVisibility: 'public' }),
    })
    expect(patchRes.status).toBe(200)
    const patched = (await patchRes.json()) as { user: { bio: string; profileVisibility: string } }
    expect(patched.user.bio).toBe('喜欢暗流涌动')
    expect(patched.user.profileVisibility).toBe('public')

    // Recover password using first recovery code
    const recCode = regData.recoveryCodes[0]!
    const recoverRes = await fetch(`${h.baseUrl}/api/auth/recover`, {
      method: 'POST',
      headers: originHeaders,
      body: JSON.stringify({
        handle: 'storyteller1',
        recoveryCode: recCode,
        newPassword: 'newpassword456',
      }),
    })
    expect(recoverRes.status).toBe(200)
    const recoverData = (await recoverRes.json()) as { recoveryCodesRemaining: number }
    expect(recoverData.recoveryCodesRemaining).toBe(7)

    // Old session revoked
    const oldMe = await fetch(`${h.baseUrl}/api/auth/me`, { headers: { Cookie: userCookie } })
    expect(((await oldMe.json()) as { authenticated: boolean }).authenticated).toBe(false)

    // Re-using consumed recovery code fails
    const reuseRec = await fetch(`${h.baseUrl}/api/auth/recover`, {
      method: 'POST',
      headers: originHeaders,
      body: JSON.stringify({
        handle: 'storyteller1',
        recoveryCode: recCode,
        newPassword: 'anotherpassword',
      }),
    })
    expect(reuseRec.status).toBe(401)

    // Login with new password works via email
    const loginRes = await fetch(`${h.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: originHeaders,
      body: JSON.stringify({ identifier: 'st1@example.com', password: 'newpassword456' }),
    })
    expect(loginRes.status).toBe(200)

    // Admin switches to open mode, suspends user, checks backup endpoint
    const modeRes = await fetch(`${h.baseUrl}/api/admin/settings/registration`, {
      method: 'PATCH',
      headers: { ...originHeaders, Cookie: h.adminCookie },
      body: JSON.stringify({ registrationMode: 'open' }),
    })
    expect(modeRes.status).toBe(200)
    expect(((await modeRes.json()) as { registrationMode: string }).registrationMode).toBe('open')

    const openReg = await fetch(`${h.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: originHeaders,
      body: JSON.stringify({
        handle: 'openuser',
        displayName: '开放注册用户',
        password: 'password123',
      }),
    })
    expect(openReg.status).toBe(201)

    const suspendRes = await fetch(`${h.baseUrl}/api/admin/users/${regData.user.id}`, {
      method: 'PATCH',
      headers: { ...originHeaders, Cookie: h.adminCookie },
      body: JSON.stringify({ status: 'suspended', quotaMatches: 800, quotaMediaMb: 100 }),
    })
    expect(suspendRes.status).toBe(200)
    const suspData = (await suspendRes.json()) as { user: { status: string; quotaMatches: number } }
    expect(suspData.user.status).toBe('suspended')
    expect(suspData.user.quotaMatches).toBe(800)

    const blockedLogin = await fetch(`${h.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: originHeaders,
      body: JSON.stringify({ identifier: 'storyteller1', password: 'newpassword456' }),
    })
    expect(blockedLogin.status).toBe(403)

    const backupRun = await fetch(`${h.baseUrl}/api/admin/backups/run`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.adminCookie },
    })
    expect(backupRun.status).toBe(400)
    const backupData = (await backupRun.json()) as { run: { status: string } }
    expect(backupData.run.status).toBe('skipped')
  })
})
