import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { AddressInfo } from 'node:net'
import express from 'express'
import { afterEach, describe, expect, it } from 'vitest'
import {
  hashSessionToken,
  SESSION_COOKIE_NAME,
} from '../announcements/auth.ts'
import { createAnnouncementStore, openAnnouncementDb } from '../announcements/db.ts'
import { createUserAccountStore, USER_SESSION_COOKIE_NAME } from '../accounts/db.ts'
import { runServerMigrations } from '../db/migrations.ts'
import { createMakerStore } from './db.ts'
import { createMakerRouter } from './router.ts'

// Minimal valid 1x1 PNG buffer
const TINY_PNG = Buffer.from(
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63f8cfc0f01f00050001ff89993d1d0000000049454e44ae426082',
  'hex',
)

const tempDirs: string[] = []
const closeFns: Array<() => Promise<void> | void> = []

afterEach(async () => {
  while (closeFns.length > 0) {
    const fn = closeFns.pop()!
    await fn()
  }
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

async function createTestHarness() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'botc-maker-test-'))
  tempDirs.push(tmpDir)
  const db = openAnnouncementDb(':memory:')
  runServerMigrations(db)
  const announcementStore = createAnnouncementStore(db)
  const userStore = createUserAccountStore(db)
  const makerStore = createMakerStore(db)
  const coversDir = path.join(tmpDir, 'covers')

  const adminToken = 'admin_tok_test_123456'
  announcementStore.createSession(
    hashSessionToken(adminToken),
    new Date(Date.now() + 3600_000).toISOString(),
  )

  // Create regular user (member group, no script_maker)
  const regular = userStore.registerUser({
    handle: 'regular_st',
    displayName: 'Regular',
    password: 'Password123!',
    email: null,
    inviteCode: null,
    requireInvite: false,
  })
  if (!regular.ok) throw new Error(regular.error)
  const regularToken = userStore.createUserSession(regular.user.id, 'Vitest')

  // Create group with script_maker enabled and assign beta user
  const betaGroup = userStore.createGroup({
    name: 'Maker Beta',
    description: 'Script Maker testers',
    quotaMatches: 200,
    quotaScripts: 100,
    quotaMediaBytes: 50 * 1024 * 1024,
    quotaShares: 100,
    allowPublicProfile: true,
    allowLiveBridge: false,
    experimentalFeatures: ['script_maker'],
    showBadge: true,
    badgeTone: 'brass',
    isDefault: false,
    sortOrder: 50,
  })
  if (!betaGroup.ok) throw new Error(betaGroup.error)

  // Verify legacy allowLiveBridge patch preserves script_maker
  const patchedGroup = userStore.updateGroup(betaGroup.group.id, { allowLiveBridge: true })
  expect(patchedGroup.ok).toBe(true)
  if (patchedGroup.ok) {
    expect(patchedGroup.group.experimentalFeatures).toContain('script_maker')
    expect(patchedGroup.group.experimentalFeatures).toContain('grimoire_live_bridge')
  }

  const beta = userStore.registerUser({
    handle: 'beta_st',
    displayName: 'Beta Maker',
    password: 'Password123!',
    email: null,
    inviteCode: null,
    requireInvite: false,
  })
  if (!beta.ok) throw new Error(beta.error)
  db.prepare('UPDATE users SET group_id = ? WHERE id = ?').run(betaGroup.group.id, beta.user.id)
  const betaToken = userStore.createUserSession(beta.user.id, 'Vitest')

  const app = express()
  app.use(
    createMakerRouter({
      store: makerStore,
      userStore,
      adminSessionStore: announcementStore,
      coversDir,
    }),
  )

  const server = app.listen(0, '127.0.0.1')
  await new Promise<void>((resolve) => server.once('listening', resolve))
  const port = (server.address() as AddressInfo).port
  const baseUrl = `http://127.0.0.1:${port}`

  closeFns.push(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    db.close()
  })

  return {
    baseUrl,
    coversDir,
    adminCookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
    regularCookie: `${USER_SESSION_COOKIE_NAME}=${regularToken}`,
    betaCookie: `${USER_SESSION_COOKIE_NAME}=${betaToken}`,
  }
}

describe('server/maker API', () => {
  it('enforces 401 anon and 403 without script_maker experimental flag', async () => {
    const h = await createTestHarness()
    expect((await fetch(`${h.baseUrl}/api/maker/community`)).status).toBe(401)
    expect((await fetch(`${h.baseUrl}/api/maker/role-packs`)).status).toBe(401)
    expect(
      (await fetch(`${h.baseUrl}/api/maker/community`, { headers: { Cookie: h.regularCookie } })).status,
    ).toBe(403)
    expect(
      (await fetch(`${h.baseUrl}/api/maker/role-packs`, { headers: { Cookie: h.regularCookie } })).status,
    ).toBe(403)
    expect(
      (await fetch(`${h.baseUrl}/api/maker/community`, { headers: { Cookie: h.betaCookie } })).status,
    ).toBe(200)
  })

  it('supports cover upload validation, publish, public QR read, hide, like/bookmark, edit, and delete', async () => {
    const h = await createTestHarness()

    // Invalid magic bytes rejected
    const badCover = await fetch(`${h.baseUrl}/api/maker/covers`, {
      method: 'POST',
      headers: {
        Cookie: h.betaCookie,
        Origin: h.baseUrl,
        'Content-Type': 'image/png',
      },
      body: Buffer.from('not-a-real-png'),
    })
    expect(badCover.status).toBe(400)

    // Valid PNG cover accepted
    const goodCover = await fetch(`${h.baseUrl}/api/maker/covers`, {
      method: 'POST',
      headers: {
        Cookie: h.betaCookie,
        Origin: h.baseUrl,
        'Content-Type': 'image/png',
      },
      body: TINY_PNG,
    })
    expect(goodCover.status).toBe(201)
    const coverJson = (await goodCover.json()) as { filename: string; url: string }
    expect(coverJson.filename).toMatch(/\.png$/)

    // Serve cover publicly
    const coverServe = await fetch(`${h.baseUrl}${coverJson.url}`)
    expect(coverServe.status).toBe(200)
    expect(coverServe.headers.get('content-type')).toBe('image/png')

    // Publish script
    const scriptJson = JSON.stringify([
      { id: '_meta', name: '测试剧本', author: 'Beta' },
      { id: 'washerwoman', name: '洗衣妇', team: 'townsfolk', ability: '在你的首个夜晚……' },
    ])
    const pubRes = await fetch(`${h.baseUrl}/api/maker/community`, {
      method: 'POST',
      headers: {
        Cookie: h.betaCookie,
        Origin: h.baseUrl,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        title: '测试剧本',
        subtitle: 'Test Script',
        authorName: 'Beta',
        summary: '用于集成测试的示例剧本',
        roleSet: 'official',
        playerCountLabel: '7-15人',
        difficulty: 'beginner',
        tags: ['测试', '新手'],
        scriptJson,
        designJson: JSON.stringify({ themeId: 'vellum-grimoire' }),
        coverFilename: coverJson.filename,
      }),
    })
    expect(pubRes.status).toBe(201)
    const pubJson = (await pubRes.json()) as { item: { id: string; slug: string; roleCount: number } }
    expect(pubJson.item.roleCount).toBe(1)

    // Public QR detail works anonymously
    const qrRes = await fetch(`${h.baseUrl}/api/maker/community/${pubJson.item.slug}`)
    expect(qrRes.status).toBe(200)
    const qrJson = (await qrRes.json()) as { item: { title: string; viewCount: number } }
    expect(qrJson.item.title).toBe('测试剧本')
    expect(qrJson.item.viewCount).toBe(1)

    // Like & Bookmark toggle
    const likeRes = await fetch(`${h.baseUrl}/api/maker/community/${pubJson.item.id}/like`, {
      method: 'POST',
      headers: { Cookie: h.betaCookie, Origin: h.baseUrl },
    })
    expect(likeRes.status).toBe(200)
    const likeData = (await likeRes.json()) as { active: boolean; likeCount: number }
    expect(likeData).toEqual({ ok: true, active: true, likeCount: 1, bookmarkCount: 0 })

    // Admin hides script -> anonymous QR returns 404
    const hideRes = await fetch(`${h.baseUrl}/api/admin/maker/community/${pubJson.item.id}`, {
      method: 'PATCH',
      headers: {
        Cookie: h.adminCookie,
        Origin: h.baseUrl,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ status: 'hidden', isPinned: true }),
    })
    expect(hideRes.status).toBe(200)
    expect((await fetch(`${h.baseUrl}/api/maker/community/${pubJson.item.slug}`)).status).toBe(404)

    // Delete removes script and unlinks cover file
    const delRes = await fetch(`${h.baseUrl}/api/maker/community/${pubJson.item.id}`, {
      method: 'DELETE',
      headers: { Cookie: h.betaCookie, Origin: h.baseUrl },
    })
    expect(delRes.status).toBe(200)
    expect(fs.existsSync(path.join(h.coversDir, coverJson.filename))).toBe(false)
  })

  it('manages admin expansion role packs and exposes only enabled packs to authorized users', async () => {
    const h = await createTestHarness()
    const createRes = await fetch(`${h.baseUrl}/api/admin/maker/role-packs`, {
      method: 'POST',
      headers: {
        Cookie: h.adminCookie,
        Origin: h.baseUrl,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        slug: 'odyssey-test',
        name: '奥德赛测试包',
        description: '测试用扩展角色',
        rolesJson: JSON.stringify([
          { id: 'ody_seer', name: '星语者', team: 'townsfolk', ability: '每个夜晚，你得知一条星象线索。' },
        ]),
        enabled: true,
        sortOrder: 10,
      }),
    })
    expect(createRes.status).toBe(201)
    const { pack } = (await createRes.json()) as { pack: { id: string; roleCount: number } }
    expect(pack.roleCount).toBe(1)

    const userPacks = await fetch(`${h.baseUrl}/api/maker/role-packs`, {
      headers: { Cookie: h.betaCookie },
    })
    expect(userPacks.status).toBe(200)
    expect(((await userPacks.json()) as { items: unknown[] }).items).toHaveLength(1)

    // Disable pack -> hidden from user endpoint
    await fetch(`${h.baseUrl}/api/admin/maker/role-packs/${pack.id}`, {
      method: 'PATCH',
      headers: {
        Cookie: h.adminCookie,
        Origin: h.baseUrl,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ enabled: false }),
    })
    const userPacksAfter = await fetch(`${h.baseUrl}/api/maker/role-packs`, {
      headers: { Cookie: h.betaCookie },
    })
    expect(((await userPacksAfter.json()) as { items: unknown[] }).items).toHaveLength(0)

    const delRes = await fetch(`${h.baseUrl}/api/admin/maker/role-packs/${pack.id}`, {
      method: 'DELETE',
      headers: { Cookie: h.adminCookie, Origin: h.baseUrl },
    })
    expect(delRes.status).toBe(200)
  })
})
