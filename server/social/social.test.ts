import express from 'express'
import type { Server } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { openAnnouncementDb } from '../announcements/db.ts'
import { runServerMigrations } from '../db/migrations.ts'
import { createLoginRateLimiter } from '../announcements/auth.ts'
import { buildUserSessionCookie, createUserAccountStore } from '../accounts/db.ts'
import { createCloudSyncStore } from '../sync/db.ts'
import { validateMatchUpsertBody, validateScriptUpsertBody } from '../sync/schema.ts'
import { createSocialStore } from './db.ts'
import { createSocialRouter } from './router.ts'
import { MAX_ACTIVE_SHARES_PER_USER } from './schema.ts'

function makeSampleScript(name = '暗流涌动', version = 'v1.0') {
  return {
    origin: { kind: 'townsquare-json' },
    id: `script-${name}`,
    name,
    version,
    roles: [
      { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
      { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official' },
    ],
  }
}

function makeSampleMatch(
  id: string,
  opts?: { title?: string; winner?: string; isSample?: boolean; scriptName?: string },
) {
  return {
    schemaVersion: 1,
    id,
    createdAt: '2026-12-21T03:00:00.000Z',
    updatedAt: '2026-12-21T04:00:00.000Z',
    title: opts?.title ?? `对局 ${id}`,
    script: makeSampleScript(opts?.scriptName ?? '暗流涌动'),
    settings: { showPrepPhase: true, showSeatNumbers: true, allowAliases: false },
    players: [
      { id: 'p1', seatIndex: 0, name: '阿徒', roleId: 'washerwoman' },
      { id: 'p2', seatIndex: 1, name: '小果', roleId: 'imp' },
    ],
    phases: [{ id: 'ph1', kind: 'night', index: 1 }],
    events: [
      { id: 'e1', typeId: 'custom', phaseId: 'ph1', at: '2026-12-21T04:00:00.000Z', payload: {}, text: '开始' },
    ],
    ...(opts?.winner ? { outcome: { winner: opts.winner } } : {}),
    ...(opts?.isSample ? { meta: { isSampleMatch: true } } : {}),
    perspective: 'storyteller-omniscient',
  }
}

function makeSavedScript(id: string, name = '我的剧本') {
  return {
    id,
    name,
    version: 'v2.0',
    pinned: false,
    createdAt: '2026-12-21T03:00:00.000Z',
    updatedAt: '2026-12-21T04:00:00.000Z',
    snapshot: makeSampleScript(name, 'v2.0'),
    customRoleActions: {
      imp: [
        { id: 'qa1', label: '击杀', template: '{actor} 击杀 {target}' },
        { id: 'qa2', label: '自杀', template: '{actor} 传刀' },
      ],
    },
  }
}

interface Harness {
  baseUrl: string
  db: ReturnType<typeof openAnnouncementDb>
  userStore: ReturnType<typeof createUserAccountStore>
  syncStore: ReturnType<typeof createCloudSyncStore>
  socialStore: ReturnType<typeof createSocialStore>
  cookieA: string
  cookieB: string
  userA: NonNullable<ReturnType<ReturnType<typeof createUserAccountStore>['findValidUserSession']>>
  userB: NonNullable<ReturnType<ReturnType<typeof createUserAccountStore>['findValidUserSession']>>
  close: () => Promise<void>
}

const activeHarnesses: Harness[] = []

async function createHarness(): Promise<Harness> {
  const db = openAnnouncementDb(':memory:')
  runServerMigrations(db, '2026-12-21T00:00:00.000Z')
  const resolveAvatarUrl = (key: string | null) =>
    key ? `https://media-bucket.cos.ap-guangzhou.myqcloud.com/${key}` : null
  const socialStore = createSocialStore(db, { resolveAvatarUrl })
  const userStore = createUserAccountStore(db, {
    resolveAvatarUrl,
    onPublicDataChanged: () => socialStore.invalidatePublicCache(),
  })
  const syncStore = createCloudSyncStore(db, {
    onPublicDataChanged: () => socialStore.invalidatePublicCache(),
  })

  const regA = userStore.registerUser({
    handle: 'alice',
    displayName: 'Alice说书人',
    password: 'password-123',
    email: null,
    inviteCode: null,
    requireInvite: false,
  })
  const regB = userStore.registerUser({
    handle: 'bob',
    displayName: 'Bob玩家',
    password: 'password-456',
    email: null,
    inviteCode: null,
    requireInvite: false,
  })
  if (!regA.ok || !regB.ok) throw new Error('failed to register test users')

  const tokenA = userStore.createUserSession(regA.user.id, 'vitest')
  const tokenB = userStore.createUserSession(regB.user.id, 'vitest')

  const app = express()
  app.use(
    createSocialRouter({
      socialStore,
      userStore,
      shareVerifyLimiter: createLoginRateLimiter({ windowMs: 15 * 60 * 1000, maxAttempts: 15 }),
    }),
  )
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s))
  })
  const addr = server.address() as { port: number }
  const baseUrl = `http://127.0.0.1:${addr.port}`

  const h: Harness = {
    baseUrl,
    db,
    userStore,
    syncStore,
    socialStore,
    cookieA: buildUserSessionCookie(tokenA, false).split(';')[0]!,
    cookieB: buildUserSessionCookie(tokenB, false).split(';')[0]!,
    userA: regA.user,
    userB: regB.user,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()))
      db.close()
    },
  }
  activeHarnesses.push(h)
  return h
}

afterEach(async () => {
  while (activeHarnesses.length > 0) {
    const h = activeHarnesses.pop()
    if (h) await h.close()
  }
})

describe('Phase 3 social API: profiles, search, bookmarks, visibility & shares', () => {
  it('defaults profiles to public and enforces private / logged_in / public access rules', async () => {
    const h = await createHarness()

    // Seed matches & scripts for Alice
    const m1 = validateMatchUpsertBody('m-pub', {
      baseVersion: null,
      match: makeSampleMatch('m-pub', { title: '公开好人胜', winner: 'good' }),
    })
    const m2 = validateMatchUpsertBody('m-sample', {
      baseVersion: null,
      match: makeSampleMatch('m-sample', { title: '示例局', winner: 'evil', isSample: true }),
    })
    const m3 = validateMatchUpsertBody('m-priv', {
      baseVersion: null,
      match: makeSampleMatch('m-priv', { title: '私密局', winner: 'evil' }),
    })
    const sc1 = validateScriptUpsertBody('sc-pub', {
      baseVersion: null,
      script: makeSavedScript('sc-pub', '公开剧本'),
    })
    if (!m1.ok || !m2.ok || !m3.ok || !sc1.ok) throw new Error('validation failed')
    h.syncStore.upsertMatch(h.userA, m1.value)
    h.syncStore.upsertMatch(h.userA, m2.value)
    h.syncStore.upsertMatch(h.userA, m3.value)
    h.syncStore.upsertScript(h.userA, sc1.value)

    // Default public -> anon gets 200 and search includes Alice
    expect((await fetch(`${h.baseUrl}/api/profiles/alice`)).status).toBe(200)
    const searchDefault = (await (await fetch(`${h.baseUrl}/api/profiles/search?q=alice`)).json()) as {
      items: Array<{ handle: string }>
    }
    expect(searchDefault.items.map((x) => x.handle)).toEqual(['alice'])

    // Explicit private -> anon gets 403, other user gets 403, owner gets 200
    h.userStore.updateSelfProfile(h.userA.id, { profileVisibility: 'private' })
    expect((await fetch(`${h.baseUrl}/api/profiles/alice`)).status).toBe(403)
    const bobPriv = await fetch(`${h.baseUrl}/api/profiles/alice`, { headers: { Cookie: h.cookieB } })
    expect(bobPriv.status).toBe(403)
    expect(((await bobPriv.json()) as { code: string }).code).toBe('PROFILE_PRIVATE')

    const ownerPriv = await fetch(`${h.baseUrl}/api/profiles/alice`, { headers: { Cookie: h.cookieA } })
    expect(ownerPriv.status).toBe(200)

    // Search excludes private users
    const search0 = (await (await fetch(`${h.baseUrl}/api/profiles/search?q=alice`)).json()) as {
      items: unknown[]
    }
    expect(search0.items).toHaveLength(0)

    // Set logged_in visibility
    h.userStore.updateSelfProfile(h.userA.id, { profileVisibility: 'logged_in', showStatsOnProfile: false })
    const anonLogged = await fetch(`${h.baseUrl}/api/profiles/alice`)
    expect(anonLogged.status).toBe(401)
    expect(((await anonLogged.json()) as { code: string }).code).toBe('LOGIN_REQUIRED')

    const searchAnonLogged = (await (await fetch(`${h.baseUrl}/api/profiles/search?q=alice`)).json()) as {
      items: unknown[]
    }
    expect(searchAnonLogged.items).toHaveLength(0)

    const searchBobLogged = (
      await (await fetch(`${h.baseUrl}/api/profiles/search?q=alice`, { headers: { Cookie: h.cookieB } })).json()
    ) as { items: Array<{ handle: string }> }
    expect(searchBobLogged.items.map((x) => x.handle)).toEqual(['alice'])

    // Set item visibility via PATCH endpoint
    const visRes = await fetch(`${h.baseUrl}/api/social/visibility/match/m-pub`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility: 'public' }),
    })
    expect(visRes.status).toBe(200)
    await fetch(`${h.baseUrl}/api/social/visibility/match/m-sample`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility: 'public' }),
    })
    await fetch(`${h.baseUrl}/api/social/visibility/script/sc-pub`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility: 'public' }),
    })

    // Set public visibility + showStatsOnProfile=false -> non-owner gets stats=null
    h.userStore.updateSelfProfile(h.userA.id, { profileVisibility: 'public', showStatsOnProfile: false })
    const pubRes = await fetch(`${h.baseUrl}/api/profiles/alice`)
    expect(pubRes.status).toBe(200)
    const pubBody = (await pubRes.json()) as {
      stats: unknown
      matches: Array<{ clientId: string; shareSlug: string | null }>
      scripts: Array<{ clientId: string; roleCount: number; quickActionCount: number }>
    }
    expect(pubBody.stats).toBeNull()
    expect(pubBody.matches.map((m) => m.clientId).sort()).toEqual(['m-pub', 'm-sample'])
    expect(pubBody.scripts).toHaveLength(1)
    expect(pubBody.scripts[0]?.roleCount).toBe(2)
    expect(pubBody.scripts[0]?.quickActionCount).toBe(2)

    // Private match cannot be viewed by non-owner, public match can
    expect((await fetch(`${h.baseUrl}/api/profiles/alice/matches/m-priv`)).status).toBe(404)
    const mPubRes = await fetch(`${h.baseUrl}/api/profiles/alice/matches/m-pub`)
    expect(mPubRes.status).toBe(200)
    const mPubJson = (await mPubRes.json()) as { match: { id: string; script: { name: string } } }
    expect(mPubJson.match.id).toBe('m-pub')
    expect(mPubJson.match.script.name).toBe('暗流涌动')

    const scPubRes = await fetch(`${h.baseUrl}/api/profiles/alice/scripts/sc-pub`)
    expect(scPubRes.status).toBe(200)
    const scPubJson = (await scPubRes.json()) as { script: { id: string; snapshot: { name: string } } }
    expect(scPubJson.script.id).toBe('sc-pub')
    expect(scPubJson.script.snapshot.name).toBe('公开剧本')

    // Enable stats -> excludes sample matches from totals
    h.userStore.updateSelfProfile(h.userA.id, { showStatsOnProfile: true })
    const withStats = (await (await fetch(`${h.baseUrl}/api/profiles/alice`)).json()) as {
      stats: { totalMatches: number; goodWins: number; evilWins: number; totalPlayers: number }
    }
    expect(withStats.stats.totalMatches).toBe(1)
    expect(withStats.stats.goodWins).toBe(1)
    expect(withStats.stats.evilWins).toBe(0)
    expect(withStats.stats.totalPlayers).toBe(2)
  })

  it('supports bookmarks with auth, origin check, self-bookmark block, and private profile block', async () => {
    const h = await createHarness()

    // Unauthenticated rejected
    expect((await fetch(`${h.baseUrl}/api/bookmarks`)).status).toBe(401)

    // Self-bookmark rejected
    const selfRes = await fetch(`${h.baseUrl}/api/bookmarks/alice`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA },
    })
    expect(selfRes.status).toBe(400)

    // Private target rejected
    h.userStore.updateSelfProfile(h.userA.id, { profileVisibility: 'private' })
    const privRes = await fetch(`${h.baseUrl}/api/bookmarks/alice`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieB },
    })
    expect(privRes.status).toBe(403)

    // Public target succeeds
    h.userStore.updateSelfProfile(h.userA.id, { profileVisibility: 'public' })
    const okRes = await fetch(`${h.baseUrl}/api/bookmarks/alice`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieB },
    })
    expect(okRes.status).toBe(200)

    const listRes = (await (
      await fetch(`${h.baseUrl}/api/bookmarks`, { headers: { Cookie: h.cookieB } })
    ).json()) as { items: Array<{ handle: string; isBookmarked: boolean }> }
    expect(listRes.items).toHaveLength(1)
    expect(listRes.items[0]?.handle).toBe('alice')
    expect(listRes.items[0]?.isBookmarked).toBe(true)

    const delRes = await fetch(`${h.baseUrl}/api/bookmarks/alice`, {
      method: 'DELETE',
      headers: { Origin: h.baseUrl, Cookie: h.cookieB },
    })
    expect(delRes.status).toBe(200)
    const afterDel = (await (
      await fetch(`${h.baseUrl}/api/bookmarks`, { headers: { Cookie: h.cookieB } })
    ).json()) as { items: unknown[] }
    expect(afterDel.items).toHaveLength(0)
  })

  it('creates inline & cloud shares, gates passcode shares, revokes/expires, and preserves script_snapshots on GC', async () => {
    const h = await createHarness()
    h.userStore.updateSelfProfile(h.userA.id, { profileVisibility: 'public' })

    // Create inline match share without passcode
    const inlineMatch = makeSampleMatch('inline-m1', { title: '直传分享局', winner: 'evil', scriptName: '独享剧本' })
    const createRes = await fetch(`${h.baseUrl}/api/shares`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'match',
        clientId: 'inline-m1',
        defaultBlind: true,
        allowImport: false,
        match: inlineMatch,
      }),
    })
    expect(createRes.status).toBe(201)
    const created = (await createRes.json()) as {
      share: { slug: string; hasPasscode: boolean; defaultBlind: boolean; allowImport: boolean }
    }
    expect(created.share.slug).toHaveLength(10)
    expect(created.share.defaultBlind).toBe(true)
    expect(created.share.allowImport).toBe(false)

    // Ensure purgeExpiredTrashAndOrphans does NOT delete snapshot referenced by shares
    const gcResult = h.syncStore.purgeExpiredTrashAndOrphans()
    expect(gcResult.deletedSnapshots).toBe(0)
    const snapCount = (
      h.db.prepare('SELECT COUNT(*) AS cnt FROM script_snapshots').get() as { cnt: number }
    ).cnt
    expect(Number(snapCount)).toBe(1)

    // Public GET increments view_count and returns full match + author
    const getShare = await fetch(`${h.baseUrl}/api/s/${created.share.slug}`)
    expect(getShare.status).toBe(200)
    const shareBody = (await getShare.json()) as {
      locked: boolean
      share: { viewCount: number; author: { handle: string } }
      match: { id: string; script: { name: string } }
    }
    expect(shareBody.locked).toBe(false)
    expect(shareBody.share.viewCount).toBe(1)
    expect(shareBody.share.author.handle).toBe('alice')
    expect(shareBody.match.id).toBe('inline-m1')
    expect(shareBody.match.script.name).toBe('独享剧本')

    // Create passcode-protected script share
    const inlineScript = makeSavedScript('inline-sc1', '密码剧本')
    const passCreate = await fetch(`${h.baseUrl}/api/shares`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'script',
        clientId: 'inline-sc1',
        passcode: '6789',
        script: inlineScript,
      }),
    })
    expect(passCreate.status).toBe(201)
    const passSlug = ((await passCreate.json()) as { share: { slug: string } }).share.slug

    // Locked GET omits body
    const lockedRes = (await (await fetch(`${h.baseUrl}/api/s/${passSlug}`)).json()) as {
      locked: boolean
      script?: unknown
      share: { hasPasscode: boolean; viewCount: number }
    }
    expect(lockedRes.locked).toBe(true)
    expect(lockedRes.script).toBeUndefined()
    expect(lockedRes.share.hasPasscode).toBe(true)
    expect(lockedRes.share.viewCount).toBe(0)

    // Wrong passcode -> 403
    const badVerify = await fetch(`${h.baseUrl}/api/s/${passSlug}/verify`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: '0000' }),
    })
    expect(badVerify.status).toBe(403)

    // Correct passcode -> 200 with script
    const okVerify = await fetch(`${h.baseUrl}/api/s/${passSlug}/verify`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: '6789' }),
    })
    expect(okVerify.status).toBe(200)
    const okVerifyJson = (await okVerify.json()) as {
      locked: boolean
      share: { viewCount: number }
      script: { id: string; snapshot: { name: string } }
    }
    expect(okVerifyJson.locked).toBe(false)
    expect(okVerifyJson.share.viewCount).toBe(1)
    expect(okVerifyJson.script.id).toBe('inline-sc1')
    expect(okVerifyJson.script.snapshot.name).toBe('密码剧本')

    // Non-owner cannot PATCH or DELETE
    expect(
      (
        await fetch(`${h.baseUrl}/api/shares/${created.share.slug}`, {
          method: 'PATCH',
          headers: { Origin: h.baseUrl, Cookie: h.cookieB, 'Content-Type': 'application/json' },
          body: JSON.stringify({ revoked: true }),
        })
      ).status,
    ).toBe(404)

    // Owner revokes -> GET returns 410
    const revokeRes = await fetch(`${h.baseUrl}/api/shares/${created.share.slug}`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ revoked: true }),
    })
    expect(revokeRes.status).toBe(200)
    expect((await fetch(`${h.baseUrl}/api/s/${created.share.slug}`)).status).toBe(410)

    // Expired share returns 410
    h.db
      .prepare('UPDATE shares SET expires_at = ? WHERE slug = ?')
      .run('2020-01-01T00:00:00.000Z', passSlug)
    expect((await fetch(`${h.baseUrl}/api/s/${passSlug}`)).status).toBe(410)

    // Hard delete
    expect(
      (
        await fetch(`${h.baseUrl}/api/shares/${created.share.slug}`, {
          method: 'DELETE',
          headers: { Origin: h.baseUrl, Cookie: h.cookieA },
        })
      ).status,
    ).toBe(200)
    expect((await fetch(`${h.baseUrl}/api/s/${created.share.slug}`)).status).toBe(404)

    // Enforce active share limit from user group (200 for core, 20 for member)
    h.userStore.updateUserAdmin(h.userA.id, { groupId: 'core' })
    const nowIso = '2026-12-21T05:00:00.000Z'
    const hashRow = h.db.prepare('SELECT content_hash FROM script_snapshots LIMIT 1').get() as {
      content_hash: string
    }
    for (let i = 0; i < MAX_ACTIVE_SHARES_PER_USER; i++) {
      h.db
        .prepare(`
          INSERT INTO shares (
            id, slug, user_id, kind, client_id, script_name, script_hash, body_json, created_at, updated_at
          ) VALUES (?, ?, ?, 'match', ?, '暗流涌动', ?, '{}', ?, ?)
        `)
        .run(`lim-${i}`, `slug${String(i).padStart(6, '0')}`, h.userA.id, `m-${i}`, hashRow.content_hash, nowIso, nowIso)
    }
    const overLimit = h.socialStore.createShare(h.userA, {
      kind: 'match',
      clientId: 'inline-m1',
      title: null,
      passcode: null,
      defaultBlind: false,
      allowImport: true,
      expiresInDays: null,
      inlineMatch: validateMatchUpsertBody('inline-m1', { baseVersion: null, match: inlineMatch }).ok
        ? (validateMatchUpsertBody('inline-m1', { baseVersion: null, match: inlineMatch }) as { ok: true; value: Parameters<typeof h.socialStore.createShare>[1]['inlineMatch'] }).value
        : null,
      inlineScript: null,
    }, nowIso)
    expect(overLimit.ok).toBe(false)
    if (!overLimit.ok) expect(overLimit.status).toBe(403)
  })

  it('enforces group allow_public_profile and quota_shares soft downgrade without erasing settings or existing shares', async () => {
    const h = await createHarness()
    h.userStore.updateSelfProfile(h.userA.id, { profileVisibility: 'public' })

    const inlineMatch = makeSampleMatch('soft-m1', { title: '软降级对局', winner: 'good' })
    const createOk = await fetch(`${h.baseUrl}/api/shares`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'match', clientId: 'soft-m1', match: inlineMatch }),
    })
    expect(createOk.status).toBe(201)
    const slug = ((await createOk.json()) as { share: { slug: string } }).share.slug

    // Move Alice into a restricted group with allow_public_profile=0 and quota_shares=0
    const grp = h.userStore.createGroup({
      name: '受限测试组',
      description: '',
      quotaMatches: 10,
      quotaScripts: 10,
      quotaMediaBytes: 0,
      quotaShares: 0,
      allowPublicProfile: false,
      showBadge: true,
      badgeTone: 'sage',
      isDefault: false,
      sortOrder: 90,
    })
    if (!grp.ok) throw new Error('failed to create restricted group')
    h.userStore.updateUserAdmin(h.userA.id, { groupId: grp.group.id })

    // Existing share continues working (soft downgrade) and carries group badge
    const shareRes = await fetch(`${h.baseUrl}/api/s/${slug}`)
    expect(shareRes.status).toBe(200)
    const shareJson = (await shareRes.json()) as {
      share: { author: { profileVisibility: string; groupBadge: { label: string; tone: string } | null } }
    }
    expect(shareJson.share.author.profileVisibility).toBe('private')
    expect(shareJson.share.author.groupBadge).toEqual({ label: '受限测试组', tone: 'sage' })

    // Creating new share is blocked with 403
    const createBlocked = await fetch(`${h.baseUrl}/api/shares`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'match', clientId: 'soft-m1', match: inlineMatch }),
    })
    expect(createBlocked.status).toBe(403)

    // Profile is hidden (403) to others and omitted from search while owner still sees 200
    expect((await fetch(`${h.baseUrl}/api/profiles/alice`)).status).toBe(403)
    expect((await fetch(`${h.baseUrl}/api/profiles/alice`, { headers: { Cookie: h.cookieA } })).status).toBe(200)
    const searchHidden = (await (await fetch(`${h.baseUrl}/api/profiles/search?q=alice`)).json()) as { items: unknown[] }
    expect(searchHidden.items).toHaveLength(0)

    // Re-enabling allow_public_profile restores visibility automatically (original profile_visibility preserved)
    h.userStore.updateGroup(grp.group.id, { allowPublicProfile: true })
    expect((await fetch(`${h.baseUrl}/api/profiles/alice`)).status).toBe(200)
  })

  it('supports batch visibility toggling and keeps OG preview reads side-effect free', async () => {
    const h = await createHarness()

    h.userStore.updateSelfProfile(h.userA.id, { profileVisibility: 'public' })
    const m = makeSampleMatch('batch-m1', { title: '批量测试局', winner: 'good' })
    const mv = validateMatchUpsertBody('batch-m1', { baseVersion: null, match: m })
    if (!mv.ok) throw new Error(mv.error)
    h.syncStore.upsertMatch(h.userA, mv.value)

    // Batch publish matches
    const batchPub = await fetch(`${h.baseUrl}/api/social/visibility/match/batch`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility: 'public' }),
    })
    expect(batchPub.status).toBe(200)
    const batchPubJson = (await batchPub.json()) as { updatedCount: number }
    expect(batchPubJson.updatedCount).toBe(1)

    const profOwner = (await (
      await fetch(`${h.baseUrl}/api/profiles/alice`, { headers: { Cookie: h.cookieA } })
    ).json()) as { ownerTotals?: { totalMatches: number; publicMatches: number } }
    expect(profOwner.ownerTotals?.totalMatches).toBe(1)
    expect(profOwner.ownerTotals?.publicMatches).toBe(1)

    // Batch hide matches
    const batchPriv = await fetch(`${h.baseUrl}/api/social/visibility/match/batch`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility: 'private' }),
    })
    expect(batchPriv.status).toBe(200)
    const profGuest = (await (await fetch(`${h.baseUrl}/api/profiles/alice`)).json()) as { matches: unknown[] }
    expect(profGuest.matches).toHaveLength(0)

    // Share OG info read does NOT increment view_count
    const shRes = await fetch(`${h.baseUrl}/api/shares`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'match', clientId: 'batch-m1', match: m }),
    })
    const slug = ((await shRes.json()) as { share: { slug: string } }).share.slug
    const og1 = h.socialStore.getShareOgInfo(slug)
    const og2 = h.socialStore.getShareOgInfo(slug)
    expect(og1?.slug).toBe(slug)
    expect(og2?.slug).toBe(slug)
    const listAfter = (await (
      await fetch(`${h.baseUrl}/api/shares`, { headers: { Cookie: h.cookieA } })
    ).json()) as { items: Array<{ slug: string; viewCount: number }> }
    expect(listAfter.items.find((i) => i.slug === slug)?.viewCount).toBe(0)

    // Profile OG info returns null when profile is private
    h.userStore.updateSelfProfile(h.userA.id, { profileVisibility: 'private' })
    expect(h.socialStore.getProfileOgInfo('alice')).toBeNull()
  })

  it('serves authenticated public-matches plaza feed and my-matches visibility list', async () => {
    const h = await createHarness()

    expect((await fetch(`${h.baseUrl}/api/social/public-matches`)).status).toBe(401)
    expect((await fetch(`${h.baseUrl}/api/social/my-matches`)).status).toBe(401)

    const mGood = validateMatchUpsertBody('feed-good', {
      baseVersion: null,
      match: makeSampleMatch('feed-good', { title: '暗流好人胜', winner: 'good' }),
    })
    const mEvil = validateMatchUpsertBody('feed-evil', {
      baseVersion: null,
      match: makeSampleMatch('feed-evil', { title: '暗流邪恶胜', winner: 'evil' }),
    })
    const mSample = validateMatchUpsertBody('feed-sample', {
      baseVersion: null,
      match: makeSampleMatch('feed-sample', { title: '示例排除', winner: 'good', isSample: true }),
    })
    const mPriv = validateMatchUpsertBody('feed-priv', {
      baseVersion: null,
      match: makeSampleMatch('feed-priv', { title: '私密排除', winner: 'good' }),
    })
    if (!mGood.ok || !mEvil.ok || !mSample.ok || !mPriv.ok) throw new Error('validation failed')
    h.syncStore.upsertMatch(h.userA, mGood.value)
    h.syncStore.upsertMatch(h.userA, mSample.value)
    h.syncStore.upsertMatch(h.userA, mPriv.value)
    h.syncStore.upsertMatch(h.userB, mEvil.value)

    await fetch(`${h.baseUrl}/api/social/visibility/match/feed-good`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility: 'public' }),
    })
    await fetch(`${h.baseUrl}/api/social/visibility/match/feed-sample`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility: 'public' }),
    })
    await fetch(`${h.baseUrl}/api/social/visibility/match/feed-evil`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieB, 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility: 'public' }),
    })

    // Feed shows feed-good and feed-evil, excludes sample and private
    const feedRes = await fetch(`${h.baseUrl}/api/social/public-matches`, {
      headers: { Cookie: h.cookieA },
    })
    expect(feedRes.status).toBe(200)
    const feed = (await feedRes.json()) as {
      items: Array<{ clientId: string; author: { handle: string } }>
      total: number
      availableScripts: Array<{ scriptName: string; count: number }>
    }
    expect(feed.total).toBe(2)
    expect(feed.items.map((x) => x.clientId).sort()).toEqual(['feed-evil', 'feed-good'])
    expect(feed.availableScripts[0]).toEqual({ scriptName: '暗流涌动', count: 2 })

    // Filter by winner
    const goodOnly = (await (
      await fetch(`${h.baseUrl}/api/social/public-matches?winner=good`, {
        headers: { Cookie: h.cookieA },
      })
    ).json()) as { items: Array<{ clientId: string }> }
    expect(goodOnly.items.map((x) => x.clientId)).toEqual(['feed-good'])

    // Setting Alice private removes her matches from plaza
    h.userStore.updateSelfProfile(h.userA.id, { profileVisibility: 'private' })
    const afterPriv = (await (
      await fetch(`${h.baseUrl}/api/social/public-matches`, {
        headers: { Cookie: h.cookieB },
      })
    ).json()) as { items: Array<{ clientId: string }> }
    expect(afterPriv.items.map((x) => x.clientId)).toEqual(['feed-evil'])

    // My matches returns all 3 active matches for Alice with visibility flags
    const myRes = await fetch(`${h.baseUrl}/api/social/my-matches`, {
      headers: { Cookie: h.cookieA },
    })
    expect(myRes.status).toBe(200)
    const myBody = (await myRes.json()) as {
      items: Array<{ clientId: string; visibility: string; isSample: boolean }>
    }
    expect(myBody.items).toHaveLength(3)
    expect(myBody.items.find((x) => x.clientId === 'feed-priv')?.visibility).toBe('private')
    expect(myBody.items.find((x) => x.clientId === 'feed-good')?.visibility).toBe('public')
  })

  it('serves anonymous public-teaser without handles or private/sample records while keeping feeds 401', async () => {
    const h = await createHarness()

    const mGood = validateMatchUpsertBody('teaser-good', {
      baseVersion: null,
      match: makeSampleMatch('teaser-good', { title: '公开好人胜', winner: 'good' }),
    })
    const mSample = validateMatchUpsertBody('teaser-sample', {
      baseVersion: null,
      match: makeSampleMatch('teaser-sample', { title: '示例排除', winner: 'good', isSample: true }),
    })
    const mPriv = validateMatchUpsertBody('teaser-priv', {
      baseVersion: null,
      match: makeSampleMatch('teaser-priv', { title: '私密排除', winner: 'good' }),
    })
    const mEvil = validateMatchUpsertBody('teaser-evil', {
      baseVersion: null,
      match: makeSampleMatch('teaser-evil', { title: '公开邪恶胜', winner: 'evil' }),
    })
    if (!mGood.ok || !mSample.ok || !mPriv.ok || !mEvil.ok) throw new Error('validation failed')
    h.syncStore.upsertMatch(h.userA, mGood.value)
    h.syncStore.upsertMatch(h.userA, mSample.value)
    h.syncStore.upsertMatch(h.userA, mPriv.value)
    h.syncStore.upsertMatch(h.userB, mEvil.value)

    await fetch(`${h.baseUrl}/api/social/visibility/match/teaser-good`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility: 'public' }),
    })
    await fetch(`${h.baseUrl}/api/social/visibility/match/teaser-sample`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility: 'public' }),
    })
    await fetch(`${h.baseUrl}/api/social/visibility/match/teaser-evil`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieB, 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility: 'public' }),
    })
    // Set userB profile private -> excluded from anonymous teaser
    h.userStore.updateSelfProfile(h.userB.id, { profileVisibility: 'private' })

    // Protected feeds remain 401
    expect((await fetch(`${h.baseUrl}/api/social/public-matches`)).status).toBe(401)
    expect((await fetch(`${h.baseUrl}/api/social/public-storytellers`)).status).toBe(401)

    const teaserRes = await fetch(`${h.baseUrl}/api/social/public-teaser`)
    expect(teaserRes.status).toBe(200)
    const raw = await teaserRes.text()
    expect(raw).not.toContain('"handle"')
    expect(raw).not.toContain('"avatarUrl"')
    const teaser = JSON.parse(raw) as {
      totalStorytellers: number
      totalPublicMatches: number
      topScripts: Array<{ scriptName: string; count: number }>
      featuredFolios: Array<{
        folioTitle: string
        displayName: string
        publicMatchCount: number
        topScripts: string[]
        seedKey: string
      }>
    }
    expect(teaser.totalStorytellers).toBe(1)
    expect(teaser.totalPublicMatches).toBe(1)
    expect(teaser.topScripts).toEqual([{ scriptName: '暗流涌动', count: 1 }])
    expect(teaser.featuredFolios).toHaveLength(1)
    expect(teaser.featuredFolios[0]?.publicMatchCount).toBe(1)
    expect(teaser.featuredFolios[0]?.seedKey).toMatch(/^[0-9a-f]{12}$/)
  })

  it('buffers share view_count increments in memory, flushes on threshold or explicit flushViewCounts, and invalidates plaza TTL caches on writes', async () => {
    const h = await createHarness()

    const m1 = validateMatchUpsertBody('cache-m1', {
      baseVersion: null,
      match: makeSampleMatch('cache-m1', { title: '缓存对局1', winner: 'good' }),
    })
    if (!m1.ok) throw new Error('validation failed')
    h.syncStore.upsertMatch(h.userA, m1.value)

    await fetch(`${h.baseUrl}/api/social/visibility/match/cache-m1`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility: 'public' }),
    })

    // Warm public-matches and public-storytellers TTL caches
    const feed1 = (await (
      await fetch(`${h.baseUrl}/api/social/public-matches`, { headers: { Cookie: h.cookieB } })
    ).json()) as { total: number }
    const st1 = (await (
      await fetch(`${h.baseUrl}/api/social/public-storytellers`, { headers: { Cookie: h.cookieB } })
    ).json()) as { totalStorytellers: number }
    expect(feed1.total).toBe(1)
    expect(st1.totalStorytellers).toBe(1)

    // Unpublish invalidates caches immediately
    await fetch(`${h.baseUrl}/api/social/visibility/match/cache-m1`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ visibility: 'private' }),
    })
    const feed2 = (await (
      await fetch(`${h.baseUrl}/api/social/public-matches`, { headers: { Cookie: h.cookieB } })
    ).json()) as { total: number }
    const st2 = (await (
      await fetch(`${h.baseUrl}/api/social/public-storytellers`, { headers: { Cookie: h.cookieB } })
    ).json()) as { totalStorytellers: number }
    expect(feed2.total).toBe(0)
    expect(st2.totalStorytellers).toBe(0)

    // Create share and verify buffered view_count behavior
    const createRes = await fetch(`${h.baseUrl}/api/shares`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'match',
        clientId: 'cache-m1',
        match: makeSampleMatch('cache-m1', { title: '缓存对局1', winner: 'good' }),
      }),
    })
    expect(createRes.status).toBe(201)
    const slug = ((await createRes.json()) as { share: { slug: string } }).share.slug

    // 3 public views stay buffered in memory while API responses reflect live counts
    for (let i = 1; i <= 3; i++) {
      const res = await fetch(`${h.baseUrl}/api/s/${slug}`)
      expect(res.status).toBe(200)
      const body = (await res.json()) as { share: { viewCount: number } }
      expect(body.share.viewCount).toBe(i)
    }
    const dbBeforeFlush = h.db
      .prepare('SELECT view_count FROM shares WHERE slug = ?')
      .get(slug) as { view_count: number }
    expect(dbBeforeFlush.view_count).toBe(0)

    // listShares reflects buffered count and omits body_json
    const listBefore = (await (
      await fetch(`${h.baseUrl}/api/shares`, { headers: { Cookie: h.cookieA } })
    ).json()) as { items: Array<{ slug: string; viewCount: number; body_json?: unknown }> }
    expect(listBefore.items[0]?.viewCount).toBe(3)
    expect(listBefore.items[0]?.body_json).toBeUndefined()

    // Explicit flush persists to SQLite
    h.socialStore.flushViewCounts()
    const dbAfterFlush = h.db
      .prepare('SELECT view_count FROM shares WHERE slug = ?')
      .get(slug) as { view_count: number }
    expect(dbAfterFlush.view_count).toBe(3)

    // 20 more views trigger automatic threshold flush
    for (let i = 0; i < 20; i++) {
      await fetch(`${h.baseUrl}/api/s/${slug}`)
    }
    const dbAfterThreshold = h.db
      .prepare('SELECT view_count FROM shares WHERE slug = ?')
      .get(slug) as { view_count: number }
    expect(dbAfterThreshold.view_count).toBe(23)
  })
})
