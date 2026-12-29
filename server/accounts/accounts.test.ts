import express from 'express'
import http from 'node:http'
import type { DatabaseSync } from 'node:sqlite'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hashSessionToken, SESSION_COOKIE_NAME } from '../announcements/auth.ts'
import { createAnnouncementStore, openAnnouncementDb } from '../announcements/db.ts'
import { createBackupScheduler } from '../cos/backupScheduler.ts'
import type { CosClient } from '../cos/client.ts'
import { runServerMigrations } from '../db/migrations.ts'
import { createUserAccountStore, USER_SESSION_COOKIE_NAME } from './db.ts'
import { createAccountRouter } from './router.ts'

interface TestHarness {
  baseUrl: string
  adminCookie: string
  db: DatabaseSync
  close: () => Promise<void>
}

const activeHarnesses: TestHarness[] = []

async function createHarness(options?: {
  getMaintenanceState?: (req: express.Request) => unknown
  cosClient?: CosClient
  cosMediaConfigured?: boolean
}): Promise<TestHarness> {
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
      cosClient: options?.cosClient,
      cosBackupConfigured: false,
      cosMediaConfigured: options?.cosMediaConfigured ?? false,
      cookieSecure: false,
      ...(options?.getMaintenanceState
        ? { getMaintenanceState: options.getMaintenanceState }
        : {}),
    }),
  )

  const server = http.createServer(app)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address() as { port: number }
  const baseUrl = `http://127.0.0.1:${addr.port}`
  const harness: TestHarness = {
    baseUrl,
    adminCookie: `${SESSION_COOKIE_NAME}=${adminRawToken}`,
    db,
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

    // Capabilities defaults to invite_only and includes cold-start auth state
    const capsRes = await fetch(`${h.baseUrl}/api/capabilities`)
    expect(capsRes.status).toBe(200)
    const caps = (await capsRes.json()) as {
      available: boolean
      auth: boolean
      registrationMode: string
      authenticated?: boolean
      user?: unknown
    }
    expect(caps.available).toBe(true)
    expect(caps.auth).toBe(true)
    expect(caps.registrationMode).toBe('invite_only')
    expect(caps.authenticated).toBe(false)
    expect(caps.user).toBeNull()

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

    // Admin creates 1 single-use invite code bound to 'core' group
    const inviteRes = await fetch(`${h.baseUrl}/api/admin/invites`, {
      method: 'POST',
      headers: { ...originHeaders, Cookie: h.adminCookie },
      body: JSON.stringify({ count: 1, maxUses: 1, expiresInDays: 7, note: '内测群', groupId: 'core' }),
    })
    expect(inviteRes.status).toBe(201)
    const inviteData = (await inviteRes.json()) as {
      created: Array<{ code: string; item: { id: string; groupId: string | null; groupName: string | null } }>
    }
    expect(inviteData.created[0]!.item.groupId).toBe('core')
    expect(inviteData.created[0]!.item.groupName).toBe('核心群友')
    const inviteCode = inviteData.created[0]!.code

    // Register succeeds and assigns core group (500 matches, crystal badge)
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
      user: {
        id: string
        handle: string
        profileVisibility: string
        showStatsOnProfile: boolean
        groupId: string
        groupName: string
        groupBadge: { label: string; tone: string } | null
        quotaMatches: number
      }
      recoveryCodes: string[]
    }
    expect(regData.user.handle).toBe('storyteller1')
    expect(regData.user.profileVisibility).toBe('public')
    expect(regData.user.showStatsOnProfile).toBe(true)
    expect(regData.user.groupId).toBe('core')
    expect(regData.user.groupName).toBe('核心群友')
    expect(regData.user.groupBadge).toEqual({ label: '核心群友', tone: 'crystal' })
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
    const openData = (await openReg.json()) as {
      user: { groupId: string; quotaMatches: number; groupBadge: unknown }
    }
    expect(openData.user.groupId).toBe('member')
    expect(openData.user.quotaMatches).toBe(100)
    expect(openData.user.groupBadge).toBeNull()

    // Admin switches user to vip group & suspends
    const suspendRes = await fetch(`${h.baseUrl}/api/admin/users/${regData.user.id}`, {
      method: 'PATCH',
      headers: { ...originHeaders, Cookie: h.adminCookie },
      body: JSON.stringify({ status: 'suspended', groupId: 'vip' }),
    })
    expect(suspendRes.status).toBe(200)
    const suspData = (await suspendRes.json()) as {
      user: { status: string; groupId: string; quotaMatches: number }
    }
    expect(suspData.user.status).toBe('suspended')
    expect(suspData.user.groupId).toBe('vip')
    expect(suspData.user.quotaMatches).toBe(2000)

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

  it('supports admin group CRUD, live quota updates, default guard, delete migration, and profile visibility policy', async () => {
    const h = await createHarness()
    const adminHeaders = { Origin: h.baseUrl, Cookie: h.adminCookie, 'Content-Type': 'application/json' }

    // List preset 3 groups
    const listRes = await fetch(`${h.baseUrl}/api/admin/groups`, { headers: { Cookie: h.adminCookie } })
    expect(listRes.status).toBe(200)
    const listData = (await listRes.json()) as { items: Array<{ id: string; isDefault: boolean }> }
    expect(listData.items.map((g) => g.id)).toEqual(['member', 'core', 'vip'])

    // Cannot delete default group
    const delDef = await fetch(`${h.baseUrl}/api/admin/groups/member`, {
      method: 'DELETE',
      headers: { Origin: h.baseUrl, Cookie: h.adminCookie },
    })
    expect(delDef.status).toBe(400)

    // Create custom restricted group
    const createRes = await fetch(`${h.baseUrl}/api/admin/groups`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: '观察员',
        description: '仅本地与私有主页',
        quotaMatches: 25,
        quotaScripts: 10,
        quotaMediaMb: 0,
        quotaShares: 0,
        allowPublicProfile: false,
        showBadge: true,
        badgeTone: 'sage',
        isDefault: false,
      }),
    })
    expect(createRes.status).toBe(201)
    const createdGroup = ((await createRes.json()) as { group: { id: string; name: string } }).group

    // Open registration -> create invite bound to custom group
    await fetch(`${h.baseUrl}/api/admin/settings/registration`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ registrationMode: 'invite_only' }),
    })
    const invRes = await fetch(`${h.baseUrl}/api/admin/invites`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ count: 1, maxUses: 1, groupId: createdGroup.id }),
    })
    const code = ((await invRes.json()) as { created: Array<{ code: string }> }).created[0]!.code

    const regRes = await fetch(`${h.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: 'watcher1', displayName: '观察者', password: 'password123', inviteCode: code }),
    })
    expect(regRes.status).toBe(201)
    const regUser = ((await regRes.json()) as {
      user: { id: string; groupId: string; quotaMatches: number; quotaMediaBytes: number; quotaShares: number; allowPublicProfile: boolean }
    }).user
    expect(regUser.groupId).toBe(createdGroup.id)
    expect(regUser.quotaMatches).toBe(25)
    expect(regUser.quotaMediaBytes).toBe(0)
    expect(regUser.quotaShares).toBe(0)
    expect(regUser.allowPublicProfile).toBe(false)
    const watcherCookie = extractCookie(regRes, USER_SESSION_COOKIE_NAME)

    // Restricted group cannot set profile to public via /api/auth/me
    const denyPublic = await fetch(`${h.baseUrl}/api/auth/me`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: watcherCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ profileVisibility: 'public' }),
    })
    expect(denyPublic.status).toBe(403)

    // Live propagation: updating group quota reflects immediately in /api/auth/me
    const patchGrp = await fetch(`${h.baseUrl}/api/admin/groups/${createdGroup.id}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ quotaMatches: 40, allowPublicProfile: true }),
    })
    expect(patchGrp.status).toBe(200)
    const meAfter = (await (await fetch(`${h.baseUrl}/api/auth/me`, { headers: { Cookie: watcherCookie } })).json()) as {
      user: { quotaMatches: number; allowPublicProfile: boolean }
    }
    expect(meAfter.user.quotaMatches).toBe(40)
    expect(meAfter.user.allowPublicProfile).toBe(true)

    // Filter users by group
    const filtered = (await (
      await fetch(`${h.baseUrl}/api/admin/users?groupId=${createdGroup.id}`, { headers: { Cookie: h.adminCookie } })
    ).json()) as { total: number; items: Array<{ handle: string }> }
    expect(filtered.total).toBe(1)
    expect(filtered.items[0]?.handle).toBe('watcher1')

    // Delete custom group migrates member back to default ('member')
    const delRes = await fetch(`${h.baseUrl}/api/admin/groups/${createdGroup.id}`, {
      method: 'DELETE',
      headers: { Origin: h.baseUrl, Cookie: h.adminCookie },
    })
    expect(delRes.status).toBe(200)
    expect(((await delRes.json()) as { migratedUsers: number }).migratedUsers).toBe(1)

    const meMigrated = (await (await fetch(`${h.baseUrl}/api/auth/me`, { headers: { Cookie: watcherCookie } })).json()) as {
      user: { groupId: string; quotaMatches: number }
    }
    expect(meMigrated.user.groupId).toBe('member')
    expect(meMigrated.user.quotaMatches).toBe(100)
  })

  it('supports self-service account deletion with password and handle confirmation', async () => {
    const h = await createHarness()
    await fetch(`${h.baseUrl}/api/admin/settings/registration`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ registrationMode: 'open' }),
    })
    const regRes = await fetch(`${h.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: 'bye_user', displayName: '离开用户', password: 'password123' }),
    })
    expect(regRes.status).toBe(201)
    const userCookie = extractCookie(regRes, USER_SESSION_COOKIE_NAME)

    // Wrong password rejected
    const badPwd = await fetch(`${h.baseUrl}/api/auth/me`, {
      method: 'DELETE',
      headers: { Origin: h.baseUrl, Cookie: userCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: 'wrongpassword', confirmHandle: 'bye_user' }),
    })
    expect(badPwd.status).toBe(401)

    // Wrong handle rejected
    const badHandle = await fetch(`${h.baseUrl}/api/auth/me`, {
      method: 'DELETE',
      headers: { Origin: h.baseUrl, Cookie: userCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: 'password123', confirmHandle: 'other_user' }),
    })
    expect(badHandle.status).toBe(400)

    // Correct credentials delete account and clear session
    const okDel = await fetch(`${h.baseUrl}/api/auth/me`, {
      method: 'DELETE',
      headers: { Origin: h.baseUrl, Cookie: userCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: 'password123', confirmHandle: '@bye_user' }),
    })
    expect(okDel.status).toBe(200)
    expect(okDel.headers.get('set-cookie')).toContain('Max-Age=0')

    const meAfter = (await (await fetch(`${h.baseUrl}/api/auth/me`, { headers: { Cookie: userCookie } })).json()) as {
      authenticated: boolean
    }
    expect(meAfter.authenticated).toBe(false)
    const usersAfter = (await (
      await fetch(`${h.baseUrl}/api/admin/users?q=bye_user`, { headers: { Cookie: h.adminCookie } })
    ).json()) as { total: number }
    expect(usersAfter.total).toBe(0)
  })

  it('merges authenticated/user into /api/capabilities when not in blocking maintenance and omits them during blocking maintenance', async () => {
    let maintenanceState: {
      message: string
      expectedEndAt: string | null
      startedAt: string
      bypass: boolean
    } | null = null

    const h = await createHarness({
      getMaintenanceState: () => maintenanceState,
    })

    // Switch registration mode to open -> verifies registrationMode cache updates immediately
    await fetch(`${h.baseUrl}/api/admin/settings/registration`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ registrationMode: 'open' }),
    })

    const regRes = await fetch(`${h.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: 'caps_user', displayName: '冷启动用户', password: 'password123' }),
    })
    expect(regRes.status).toBe(201)
    const userCookie = extractCookie(regRes, USER_SESSION_COOKIE_NAME)

    // Normal mode with user session: capabilities includes authenticated=true and user
    const capsAuthed = (await (
      await fetch(`${h.baseUrl}/api/capabilities`, { headers: { Cookie: userCookie } })
    ).json()) as {
      registrationMode: string
      authenticated?: boolean
      user?: { handle: string } | null
      maintenance: unknown
    }
    expect(capsAuthed.registrationMode).toBe('open')
    expect(capsAuthed.maintenance).toBeNull()
    expect(capsAuthed.authenticated).toBe(true)
    expect(capsAuthed.user?.handle).toBe('caps_user')

    // Blocking maintenance (bypass: false): omit authenticated and user
    maintenanceState = {
      message: '维护升级中',
      expectedEndAt: null,
      startedAt: '2026-12-28T00:00:00.000Z',
      bypass: false,
    }
    const capsBlocked = (await (
      await fetch(`${h.baseUrl}/api/capabilities`, { headers: { Cookie: userCookie } })
    ).json()) as Record<string, unknown>
    expect(capsBlocked.maintenance).toEqual(maintenanceState)
    expect('authenticated' in capsBlocked).toBe(false)
    expect('user' in capsBlocked).toBe(false)

    // Admin bypass maintenance (bypass: true): include authenticated and user
    maintenanceState = {
      ...maintenanceState,
      bypass: true,
    }
    const capsBypass = (await (
      await fetch(`${h.baseUrl}/api/capabilities`, { headers: { Cookie: userCookie } })
    ).json()) as { authenticated?: boolean; user?: { handle: string } | null }
    expect(capsBypass.authenticated).toBe(true)
    expect(capsBypass.user?.handle).toBe('caps_user')
  })

  it('deletes account cleanly while preserving another user match_snapshots and referenced script_snapshots', async () => {
    const h = await createHarness()
    const now = new Date().toISOString()
    await fetch(`${h.baseUrl}/api/admin/settings/registration`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ registrationMode: 'open' }),
    })

    const regA = await fetch(`${h.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: 'del_user_a', displayName: '用户A', password: 'password123' }),
    })
    expect(regA.status).toBe(201)
    const userA = ((await regA.json()) as { user: { id: string } }).user
    const cookieA = extractCookie(regA, USER_SESSION_COOKIE_NAME)

    const regB = await fetch(`${h.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: 'keep_user_b', displayName: '用户B', password: 'password123' }),
    })
    expect(regB.status).toBe(201)
    const userB = ((await regB.json()) as { user: { id: string } }).user

    const insertSnap = h.db.prepare(`
      INSERT INTO script_snapshots (content_hash, script_name, script_version, snapshot_json, byte_size, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    insertSnap.run('hash_old_snap', '旧剧本', '1.0', '{}', 2, now)
    insertSnap.run('hash_current_b', 'B当前剧本', '2.0', '{}', 2, now)
    insertSnap.run('hash_only_a', 'A独有剧本', '1.0', '{}', 2, now)

    const insertMatch = h.db.prepare(`
      INSERT INTO user_matches (
        id, user_id, client_id, version, title, script_name, script_version, script_hash,
        player_count, event_count, winner, is_sample, visibility, body_json,
        client_created_at, client_updated_at, server_updated_at, deleted_at
      ) VALUES (?, ?, ?, 1, ?, ?, '1.0', ?, 7, 10, NULL, 0, 'private', '{}', ?, ?, ?, NULL)
    `)
    insertMatch.run('match_a', userA.id, 'cli_a', 'A对局', 'A独有剧本', 'hash_only_a', now, now, now)
    insertMatch.run('match_b', userB.id, 'cli_b', 'B对局', 'B当前剧本', 'hash_current_b', now, now, now)

    // hash_old_snap is referenced ONLY by user B's match_snapshots (absent from user_matches/user_scripts/shares)
    h.db.prepare(`
      INSERT INTO match_snapshots (
        id, match_row_id, user_id, match_version, script_hash, title, script_name,
        player_count, event_count, body_json, reason, created_at
      ) VALUES (?, ?, ?, 1, ?, ?, ?, 7, 10, '{}', 'auto', ?)
    `).run('snap_b_1', 'match_b', userB.id, 'hash_old_snap', 'B历史快照', '旧剧本', now)

    const insertAsset = h.db.prepare(`
      INSERT INTO media_assets (id, user_id, cos_key, kind, mime_type, byte_size, status, created_at)
      VALUES (?, ?, ?, 'event_image', 'image/webp', 128, 'confirmed', ?)
    `)
    insertAsset.run('asset_a', userA.id, 'events/a-1.webp', now)
    insertAsset.run('asset_b', userB.id, 'events/b-1.webp', now)

    const delRes = await fetch(`${h.baseUrl}/api/auth/me`, {
      method: 'DELETE',
      headers: { Origin: h.baseUrl, Cookie: cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: 'password123', confirmHandle: 'del_user_a' }),
    })
    expect(delRes.status).toBe(200)

    expect(h.db.prepare('SELECT id FROM users WHERE id = ?').get(userA.id)).toBeUndefined()
    expect(h.db.prepare('SELECT id FROM media_assets WHERE user_id = ?').all(userA.id)).toHaveLength(0)
    expect(h.db.prepare('SELECT content_hash FROM script_snapshots WHERE content_hash = ?').get('hash_only_a')).toBeUndefined()

    expect(h.db.prepare('SELECT id FROM match_snapshots WHERE id = ?').get('snap_b_1')).toBeDefined()
    expect(h.db.prepare('SELECT content_hash FROM script_snapshots WHERE content_hash = ?').get('hash_old_snap')).toBeDefined()
    expect(h.db.prepare('SELECT content_hash FROM script_snapshots WHERE content_hash = ?').get('hash_current_b')).toBeDefined()
    expect(h.db.prepare('SELECT id FROM media_assets WHERE user_id = ?').all(userB.id)).toHaveLength(1)
  })

  it('passes config.mediaBucket instead of hardcoded media to cosClient.deleteObject', async () => {
    const mediaBucket = 'botc-media-test-1250000000'
    const deleteObject = vi.fn(async () => ({ ok: true as const }))
    const mockCosClient: CosClient = {
      config: {
        region: 'ap-guangzhou',
        mediaBucket,
        backupBucket: '',
        secretId: 'test-secret-id',
        secretKey: 'test-secret-key',
        backupConfigured: false,
        mediaConfigured: true,
      },
      putObject: vi.fn(async () => ({ ok: true as const, etag: null })),
      getObject: vi.fn(async () => ({ ok: false as const, status: 404, error: 'Not Found' })),
      headObject: vi.fn(async () => ({ ok: true as const, size: 0, contentType: null })),
      deleteObject,
      listObjects: vi.fn(async () => ({ ok: true as const, objects: [] })),
      presignPutUrl: vi.fn(() => 'https://example.invalid/upload'),
    }

    const h = await createHarness({ cosClient: mockCosClient, cosMediaConfigured: true })
    const now = new Date().toISOString()
    await fetch(`${h.baseUrl}/api/admin/settings/registration`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ registrationMode: 'open' }),
    })

    const regRes = await fetch(`${h.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: 'media_del_user', displayName: '媒体用户', password: 'password123' }),
    })
    expect(regRes.status).toBe(201)
    const user = ((await regRes.json()) as { user: { id: string } }).user
    const userCookie = extractCookie(regRes, USER_SESSION_COOKIE_NAME)

    h.db.prepare('UPDATE users SET avatar_key = ? WHERE id = ?').run('avatars/media-del-user.webp', user.id)
    h.db.prepare(`
      INSERT INTO media_assets (id, user_id, cos_key, kind, mime_type, byte_size, status, created_at)
      VALUES (?, ?, ?, 'event_image', 'image/webp', 256, 'confirmed', ?)
    `).run('asset_media_1', user.id, 'events/media-del-1.webp', now)

    const delRes = await fetch(`${h.baseUrl}/api/auth/me`, {
      method: 'DELETE',
      headers: { Origin: h.baseUrl, Cookie: userCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ currentPassword: 'password123', confirmHandle: 'media_del_user' }),
    })
    expect(delRes.status).toBe(200)
    expect(deleteObject).toHaveBeenCalledTimes(2)
    expect(deleteObject).toHaveBeenCalledWith(mediaBucket, 'events/media-del-1.webp')
    expect(deleteObject).toHaveBeenCalledWith(mediaBucket, 'avatars/media-del-user.webp')
  })

  it('supports mobile-app sessionToken issuance, Bearer auth across user routes, and keeps web/admin CSRF strict', async () => {
    const h = await createHarness()
    await fetch(`${h.baseUrl}/api/admin/settings/registration`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.adminCookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ registrationMode: 'open' }),
    })

    // Browser registration does NOT receive sessionToken
    const webReg = await fetch(`${h.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: 'web_only', displayName: '网页用户', password: 'password123' }),
    })
    expect(webReg.status).toBe(201)
    const webRegBody = (await webReg.json()) as Record<string, unknown>
    expect('sessionToken' in webRegBody).toBe(false)

    // Cross-origin request spoofing X-Botc-Client is blocked with 403
    const evilMobile = await fetch(`${h.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        Origin: 'https://evil.example',
        'X-Botc-Client': 'mobile-app',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ identifier: 'web_only', password: 'password123' }),
    })
    expect(evilMobile.status).toBe(403)

    // Native mobile register without Origin returns sessionToken
    const mobReg = await fetch(`${h.baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'X-Botc-Client': 'mobile-app', 'Content-Type': 'application/json' },
      body: JSON.stringify({ handle: 'mob_user', displayName: '移动端用户', password: 'password123' }),
    })
    expect(mobReg.status).toBe(201)
    const mobRegBody = (await mobReg.json()) as {
      sessionToken?: string
      recoveryCodes: string[]
      user: { handle: string }
    }
    expect(typeof mobRegBody.sessionToken).toBe('string')
    expect(mobRegBody.sessionToken!.length).toBeGreaterThan(20)
    const token1 = mobRegBody.sessionToken!

    // Bearer auth works on GET /api/auth/me and PATCH /api/auth/me without Origin
    const meRes = await fetch(`${h.baseUrl}/api/auth/me`, {
      headers: { Authorization: `Bearer ${token1}` },
    })
    expect(meRes.status).toBe(200)
    expect(((await meRes.json()) as { authenticated: boolean; user: { handle: string } }).user.handle).toBe('mob_user')

    const patchRes = await fetch(`${h.baseUrl}/api/auth/me`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${token1}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ bio: '通过 Bearer 更新' }),
    })
    expect(patchRes.status).toBe(200)
    expect(((await patchRes.json()) as { user: { bio: string } }).user.bio).toBe('通过 Bearer 更新')

    // Admin write routes still strictly reject Bearer + missing Origin
    const adminRejected = await fetch(`${h.baseUrl}/api/admin/settings/registration`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${token1}`,
        Cookie: h.adminCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ registrationMode: 'closed' }),
    })
    expect(adminRejected.status).toBe(403)

    // Logout revokes Bearer token
    const logoutRes = await fetch(`${h.baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token1}` },
    })
    expect(logoutRes.status).toBe(200)

    const meAfterLogout = (await (
      await fetch(`${h.baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token1}` },
      })
    ).json()) as { authenticated: boolean }
    expect(meAfterLogout.authenticated).toBe(false)

    // Mobile login returns fresh sessionToken; web login does not
    const mobLogin = await fetch(`${h.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'X-Botc-Client': 'mobile-app', 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'mob_user', password: 'password123' }),
    })
    expect(mobLogin.status).toBe(200)
    const mobLoginBody = (await mobLogin.json()) as { sessionToken?: string }
    expect(typeof mobLoginBody.sessionToken).toBe('string')

    const webLogin = await fetch(`${h.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'mob_user', password: 'password123' }),
    })
    expect(webLogin.status).toBe(200)
    expect('sessionToken' in ((await webLogin.json()) as Record<string, unknown>)).toBe(false)

    // Mobile recover returns sessionToken
    const mobRecover = await fetch(`${h.baseUrl}/api/auth/recover`, {
      method: 'POST',
      headers: { 'X-Botc-Client': 'mobile-app', 'Content-Type': 'application/json' },
      body: JSON.stringify({
        handle: 'mob_user',
        recoveryCode: mobRegBody.recoveryCodes[0]!,
        newPassword: 'newpassword789',
      }),
    })
    expect(mobRecover.status).toBe(200)
    const mobRecoverBody = (await mobRecover.json()) as { sessionToken?: string }
    expect(typeof mobRecoverBody.sessionToken).toBe('string')
  })
})
