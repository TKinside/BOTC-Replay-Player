import express from 'express'
import type { Server } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { openAnnouncementDb } from '../announcements/db.ts'
import { runServerMigrations } from '../db/migrations.ts'
import { createLoginRateLimiter } from '../announcements/auth.ts'
import { buildUserSessionCookie, createUserAccountStore } from '../accounts/db.ts'
import { createCloudSyncStore } from '../sync/db.ts'
import { validateMatchUpsertBody } from '../sync/schema.ts'
import { createSocialStore } from './db.ts'
import { createSocialRouter } from './router.ts'
import type { PublicMatchesFeedResult, PublicStorytellersFeedResponse } from './schema.ts'

function makeSampleScript(name = '暗流涌动', version = 'v1.0') {
  return {
    origin: { kind: 'townsquare-json' },
    id: `script-${name}-${version}`,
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
  opts?: {
    title?: string | null
    winner?: 'good' | 'evil' | 'other' | 'unset'
    isSample?: boolean
    scriptName?: string
    scriptVersion?: string
    createdAt?: string
    updatedAt?: string
  },
) {
  const createdAt = opts?.createdAt ?? '2026-12-21T03:00:00.000Z'
  const updatedAt = opts?.updatedAt ?? '2026-12-21T04:00:00.000Z'
  return {
    schemaVersion: 1,
    id,
    createdAt,
    updatedAt,
    title: opts?.title === undefined ? `对局 ${id}` : opts.title,
    script: makeSampleScript(opts?.scriptName ?? '暗流涌动', opts?.scriptVersion ?? 'v1.0'),
    settings: { showPrepPhase: true, showSeatNumbers: true, allowAliases: false },
    players: [
      { id: 'p1', seatIndex: 0, name: '阿徒', roleId: 'washerwoman' },
      { id: 'p2', seatIndex: 1, name: '小果', roleId: 'imp' },
    ],
    phases: [{ id: 'ph1', kind: 'night', index: 1 }],
    events: [
      { id: 'e1', typeId: 'custom', phaseId: 'ph1', at: updatedAt, payload: {}, text: '开始' },
    ],
    ...(opts?.winner ? { outcome: { winner: opts.winner } } : {}),
    ...(opts?.isSample ? { meta: { isSampleMatch: true } } : {}),
    perspective: 'storyteller-omniscient',
  }
}

type RegisteredUser = NonNullable<
  ReturnType<ReturnType<typeof createUserAccountStore>['findValidUserSession']>
>

interface Harness {
  baseUrl: string
  db: ReturnType<typeof openAnnouncementDb>
  userStore: ReturnType<typeof createUserAccountStore>
  syncStore: ReturnType<typeof createCloudSyncStore>
  socialStore: ReturnType<typeof createSocialStore>
  register: (handle: string, displayName: string) => { user: RegisteredUser; cookie: string }
  seedMatch: (
    user: RegisteredUser,
    id: string,
    opts?: Parameters<typeof makeSampleMatch>[1] & { visibility?: 'private' | 'unlisted' | 'public' },
  ) => void
  close: () => Promise<void>
}

const activeHarnesses: Harness[] = []

async function createHarness(): Promise<Harness> {
  const db = openAnnouncementDb(':memory:')
  runServerMigrations(db, '2026-12-21T00:00:00.000Z')
  const resolveAvatarUrl = (key: string | null) =>
    key ? `https://media-bucket.cos.ap-guangzhou.myqcloud.com/${key}` : null
  const userStore = createUserAccountStore(db, { resolveAvatarUrl })
  const syncStore = createCloudSyncStore(db)
  const socialStore = createSocialStore(db, { resolveAvatarUrl })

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
    register(handle, displayName) {
      const reg = userStore.registerUser({
        handle,
        displayName,
        password: 'password-1234',
        email: null,
        inviteCode: null,
        requireInvite: false,
      })
      if (!reg.ok) throw new Error(`failed to register ${handle}: ${reg.error}`)
      const token = userStore.createUserSession(reg.user.id, 'vitest')
      return {
        user: reg.user,
        cookie: buildUserSessionCookie(token, false).split(';')[0]!,
      }
    },
    seedMatch(user, id, opts) {
      const checked = validateMatchUpsertBody(id, {
        baseVersion: null,
        match: makeSampleMatch(id, opts),
      })
      if (!checked.ok) throw new Error(`invalid match ${id}: ${checked.error}`)
      const upserted = syncStore.upsertMatch(user, checked.value)
      if (!upserted.ok) throw new Error(`upsert match failed ${id}: ${upserted.error}`)
      if (opts?.visibility && opts.visibility !== 'private') {
        const vis = socialStore.updateItemVisibility(user.id, 'match', id, opts.visibility)
        if (!vis.ok) throw new Error(`visibility update failed ${id}: ${vis.error}`)
      }
    },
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

describe('GET /api/social/public-storytellers & handle-scoped public-matches', () => {
  it('requires authentication and sets Cache-Control: no-store', async () => {
    const h = await createHarness()
    const unauth = await fetch(`${h.baseUrl}/api/social/public-storytellers`)
    expect(unauth.status).toBe(401)

    const viewer = h.register('viewer', '观众')
    const authed = await fetch(`${h.baseUrl}/api/social/public-storytellers`, {
      headers: { Cookie: viewer.cookie },
    })
    expect(authed.status).toBe(200)
    expect(authed.headers.get('cache-control')).toBe('no-store')
    const body = (await authed.json()) as PublicStorytellersFeedResponse
    expect(body).toEqual({
      items: [],
      totalStorytellers: 0,
      totalMatchingMatches: 0,
      availableScripts: [],
    })
  })

  it('groups public non-sample matches by storyteller, excludes zero-public-match and private users, and computes stats', async () => {
    const h = await createHarness()
    const viewer = h.register('viewer', '观察者')
    const alice = h.register('alice', 'Alice说书人')
    const bob = h.register('bob', 'Bob说书人')
    const charlie = h.register('charlie', '无公开局说书人')
    const hidden = h.register('hidden', '隐藏主页说书人')

    h.userStore.updateSelfProfile(alice.user.id, { bio: '专注暗流与教派' })
    h.userStore.updateSelfProfile(hidden.user.id, { profileVisibility: 'private' })

    // Alice: 3 public real matches (good, evil, unset) + 1 sample + 1 private
    h.seedMatch(alice.user, 'a-1', {
      title: '暗流第一局',
      scriptName: '暗流涌动',
      winner: 'good',
      updatedAt: '2026-12-21T05:00:00.000Z',
      visibility: 'public',
    })
    h.seedMatch(alice.user, 'a-2', {
      title: '教派夜雨',
      scriptName: '黯月初升',
      winner: 'evil',
      updatedAt: '2026-12-21T06:00:00.000Z',
      visibility: 'public',
    })
    h.seedMatch(alice.user, 'a-3', {
      title: '未决残局',
      scriptName: '暗流涌动',
      winner: 'unset',
      updatedAt: '2026-12-21T07:00:00.000Z',
      visibility: 'public',
    })
    h.seedMatch(alice.user, 'a-sample', {
      title: '示例局',
      scriptName: '示例剧本',
      winner: 'good',
      isSample: true,
      updatedAt: '2026-12-21T09:00:00.000Z',
      visibility: 'public',
    })
    h.seedMatch(alice.user, 'a-priv', {
      title: '私密局',
      scriptName: '私密剧本',
      winner: 'good',
      updatedAt: '2026-12-21T10:00:00.000Z',
      visibility: 'private',
    })

    // Bob: 1 public real match
    h.seedMatch(bob.user, 'b-1', {
      title: '梦殒春宵首局',
      scriptName: '梦殒春宵',
      winner: 'good',
      updatedAt: '2026-12-21T08:00:00.000Z',
      visibility: 'public',
    })

    // Charlie: only a private match and a public sample match -> excluded
    h.seedMatch(charlie.user, 'c-priv', { visibility: 'private' })
    h.seedMatch(charlie.user, 'c-sample', { isSample: true, visibility: 'public' })

    // Hidden: public match on private profile -> excluded
    h.seedMatch(hidden.user, 'h-1', { visibility: 'public', scriptName: '隐藏剧本' })

    const res = await fetch(`${h.baseUrl}/api/social/public-storytellers`, {
      headers: { Cookie: viewer.cookie },
    })
    expect(res.status).toBe(200)
    const body = (await res.json()) as PublicStorytellersFeedResponse

    expect(body.totalStorytellers).toBe(2)
    expect(body.totalMatchingMatches).toBe(4)
    expect(body.items.map((x) => x.handle)).toEqual(['bob', 'alice'])

    const aliceFolio = body.items.find((x) => x.handle === 'alice')!
    expect(aliceFolio.displayName).toBe('Alice说书人')
    expect(aliceFolio.bio).toBe('专注暗流与教派')
    expect(aliceFolio.isBookmarked).toBe(false)
    expect(aliceFolio.publicMatchCount).toBe(3)
    expect(aliceFolio.matchingMatchCount).toBe(3)
    expect(aliceFolio.goodWins).toBe(1)
    expect(aliceFolio.evilWins).toBe(1)
    expect(aliceFolio.otherCount).toBe(1)
    expect(aliceFolio.latestUpdatedAt).toBe('2026-12-21T07:00:00.000Z')
    expect(aliceFolio.topScripts).toEqual([
      { scriptName: '暗流涌动', count: 2 },
      { scriptName: '黯月初升', count: 1 },
    ])
    expect(aliceFolio.previewMatches.map((m) => m.clientId)).toEqual(['a-3', 'a-2', 'a-1'])

    expect(body.availableScripts).toEqual([
      { scriptName: '暗流涌动', count: 2 },
      { scriptName: '梦殒春宵', count: 1 },
      { scriptName: '黯月初升', count: 1 },
    ])
  })

  it('sorts bookmarked storytellers first, then latestUpdatedAt DESC, then matchingMatchCount DESC, and supports bookmarkedOnly', async () => {
    const h = await createHarness()
    const viewer = h.register('viewer', '观众')
    const bookmarkedOld = h.register('oldmark', '老收藏说书人')
    const newest = h.register('newest', '最新说书人')
    const tieFew = h.register('tiefew', '同时间少局')
    const tieMany = h.register('tiemany', '同时间多局')

    h.seedMatch(bookmarkedOld.user, 'o-1', {
      updatedAt: '2026-12-20T01:00:00.000Z',
      visibility: 'public',
    })
    h.seedMatch(newest.user, 'n-1', {
      updatedAt: '2026-12-22T12:00:00.000Z',
      visibility: 'public',
    })
    h.seedMatch(tieFew.user, 'tf-1', {
      updatedAt: '2026-12-21T12:00:00.000Z',
      visibility: 'public',
    })
    h.seedMatch(tieMany.user, 'tm-1', {
      updatedAt: '2026-12-21T12:00:00.000Z',
      visibility: 'public',
    })
    h.seedMatch(tieMany.user, 'tm-2', {
      updatedAt: '2026-12-21T11:00:00.000Z',
      visibility: 'public',
    })

    // Viewer bookmarks oldmark
    const bm = h.socialStore.addBookmark(viewer.user.id, 'oldmark')
    expect(bm.ok).toBe(true)

    const allRes = (await (
      await fetch(`${h.baseUrl}/api/social/public-storytellers`, {
        headers: { Cookie: viewer.cookie },
      })
    ).json()) as PublicStorytellersFeedResponse

    expect(allRes.items.map((x) => x.handle)).toEqual([
      'oldmark',
      'newest',
      'tiemany',
      'tiefew',
    ])
    expect(allRes.items[0]?.isBookmarked).toBe(true)
    expect(allRes.items[1]?.isBookmarked).toBe(false)

    // bookmarkedOnly=1 returns only bookmarked storytellers while keeping full availableScripts
    const onlyBm = (await (
      await fetch(`${h.baseUrl}/api/social/public-storytellers?bookmarkedOnly=1`, {
        headers: { Cookie: viewer.cookie },
      })
    ).json()) as PublicStorytellersFeedResponse
    expect(onlyBm.totalStorytellers).toBe(1)
    expect(onlyBm.totalMatchingMatches).toBe(1)
    expect(onlyBm.items.map((x) => x.handle)).toEqual(['oldmark'])
    expect(onlyBm.availableScripts).toEqual([{ scriptName: '暗流涌动', count: 5 }])
  })

  it('filters folios by q, scriptName, and winner while preserving unfiltered publicMatchCount', async () => {
    const h = await createHarness()
    const viewer = h.register('viewer', '观众')
    const alice = h.register('alice_st', '星辰说书人')
    const bob = h.register('bob_st', '月影说书人')

    h.seedMatch(alice.user, 'a-good', {
      title: '午夜钟声',
      scriptName: '暗流涌动',
      winner: 'good',
      updatedAt: '2026-12-21T04:00:00.000Z',
      visibility: 'public',
    })
    h.seedMatch(alice.user, 'a-evil', {
      title: '血月降临',
      scriptName: '黯月初升',
      winner: 'evil',
      updatedAt: '2026-12-21T05:00:00.000Z',
      visibility: 'public',
    })
    h.seedMatch(alice.user, 'a-ongoing', {
      title: '未完待续',
      scriptName: '梦殒春宵',
      updatedAt: '2026-12-21T06:00:00.000Z',
      visibility: 'public',
    })
    h.seedMatch(bob.user, 'b-evil', {
      title: '暗流对决',
      scriptName: '暗流涌动',
      winner: 'evil',
      updatedAt: '2026-12-21T07:00:00.000Z',
      visibility: 'public',
    })

    // Filter by scriptName
    const byScript = (await (
      await fetch(
        `${h.baseUrl}/api/social/public-storytellers?scriptName=${encodeURIComponent('暗流涌动')}`,
        { headers: { Cookie: viewer.cookie } },
      )
    ).json()) as PublicStorytellersFeedResponse
    expect(byScript.totalStorytellers).toBe(2)
    expect(byScript.totalMatchingMatches).toBe(2)
    const aliceByScript = byScript.items.find((x) => x.handle === 'alice_st')!
    expect(aliceByScript.publicMatchCount).toBe(3)
    expect(aliceByScript.matchingMatchCount).toBe(1)
    expect(aliceByScript.goodWins).toBe(1)
    expect(aliceByScript.evilWins).toBe(0)

    // Filter by winner=evil
    const byEvil = (await (
      await fetch(`${h.baseUrl}/api/social/public-storytellers?winner=evil`, {
        headers: { Cookie: viewer.cookie },
      })
    ).json()) as PublicStorytellersFeedResponse
    expect(byEvil.totalStorytellers).toBe(2)
    expect(byEvil.totalMatchingMatches).toBe(2)
    expect(byEvil.items.every((x) => x.evilWins === 1 && x.goodWins === 0)).toBe(true)

    // Filter by winner=ongoing
    const byOngoing = (await (
      await fetch(`${h.baseUrl}/api/social/public-storytellers?winner=ongoing`, {
        headers: { Cookie: viewer.cookie },
      })
    ).json()) as PublicStorytellersFeedResponse
    expect(byOngoing.items.map((x) => x.handle)).toEqual(['alice_st'])
    expect(byOngoing.items[0]?.otherCount).toBe(1)
    expect(byOngoing.items[0]?.previewMatches[0]?.winner).toBeNull()

    // Filter by q matching displayName
    const byDisplayName = (await (
      await fetch(`${h.baseUrl}/api/social/public-storytellers?q=${encodeURIComponent('星辰')}`, {
        headers: { Cookie: viewer.cookie },
      })
    ).json()) as PublicStorytellersFeedResponse
    expect(byDisplayName.items.map((x) => x.handle)).toEqual(['alice_st'])
    expect(byDisplayName.items[0]?.matchingMatchCount).toBe(3)

    // Filter by q matching match title
    const byTitle = (await (
      await fetch(`${h.baseUrl}/api/social/public-storytellers?q=${encodeURIComponent('血月')}`, {
        headers: { Cookie: viewer.cookie },
      })
    ).json()) as PublicStorytellersFeedResponse
    expect(byTitle.items.map((x) => x.handle)).toEqual(['alice_st'])
    expect(byTitle.items[0]?.matchingMatchCount).toBe(1)
    expect(byTitle.items[0]?.publicMatchCount).toBe(3)
  })

  it('caps previewMatches at 3 (newest first) and topScripts at 3 (count DESC, name ASC)', async () => {
    const h = await createHarness()
    const viewer = h.register('viewer', '观众')
    const prolific = h.register('prolific', '高产说书人')

    const entries: Array<{ id: string; scriptName: string; updatedAt: string }> = [
      { id: 'm1', scriptName: 'Script-Z', updatedAt: '2026-12-21T01:00:00.000Z' },
      { id: 'm2', scriptName: 'Script-B', updatedAt: '2026-12-21T02:00:00.000Z' },
      { id: 'm3', scriptName: 'Script-B', updatedAt: '2026-12-21T03:00:00.000Z' },
      { id: 'm4', scriptName: 'Script-A', updatedAt: '2026-12-21T04:00:00.000Z' },
      { id: 'm5', scriptName: 'Script-A', updatedAt: '2026-12-21T05:00:00.000Z' },
      { id: 'm6', scriptName: 'Script-C', updatedAt: '2026-12-21T06:00:00.000Z' },
      { id: 'm7', scriptName: 'Script-C', updatedAt: '2026-12-21T07:00:00.000Z' },
      { id: 'm8', scriptName: 'Script-C', updatedAt: '2026-12-21T08:00:00.000Z' },
      { id: 'm9', scriptName: 'Script-D', updatedAt: '2026-12-21T09:00:00.000Z' },
    ]
    for (const e of entries) {
      h.seedMatch(prolific.user, e.id, {
        scriptName: e.scriptName,
        winner: 'good',
        updatedAt: e.updatedAt,
        visibility: 'public',
      })
    }

    const res = (await (
      await fetch(`${h.baseUrl}/api/social/public-storytellers`, {
        headers: { Cookie: viewer.cookie },
      })
    ).json()) as PublicStorytellersFeedResponse

    expect(res.items).toHaveLength(1)
    const folio = res.items[0]!
    expect(folio.publicMatchCount).toBe(9)
    expect(folio.matchingMatchCount).toBe(9)

    // previewMatches capped at 3, newest first
    expect(folio.previewMatches).toHaveLength(3)
    expect(folio.previewMatches.map((m) => m.clientId)).toEqual(['m9', 'm8', 'm7'])

    // topScripts capped at 3: Script-C (3), Script-A (2), Script-B (2) (A before B alphabetically; D & Z dropped)
    expect(folio.topScripts).toEqual([
      { scriptName: 'Script-C', count: 3 },
      { scriptName: 'Script-A', count: 2 },
      { scriptName: 'Script-B', count: 2 },
    ])
  })

  it('filters GET /api/social/public-matches by normalized handle and scopes availableScripts to that storyteller', async () => {
    const h = await createHarness()
    const viewer = h.register('viewer', '观众')
    const alice = h.register('alice', 'Alice')
    const bob = h.register('bob', 'Bob')

    h.seedMatch(alice.user, 'a-1', {
      title: 'Alice暗流',
      scriptName: '暗流涌动',
      winner: 'good',
      updatedAt: '2026-12-21T04:00:00.000Z',
      visibility: 'public',
    })
    h.seedMatch(alice.user, 'a-2', {
      title: 'Alice教派',
      scriptName: '黯月初升',
      winner: 'evil',
      updatedAt: '2026-12-21T05:00:00.000Z',
      visibility: 'public',
    })
    h.seedMatch(bob.user, 'b-1', {
      title: 'Bob梦殒',
      scriptName: '梦殒春宵',
      winner: 'good',
      updatedAt: '2026-12-21T06:00:00.000Z',
      visibility: 'public',
    })

    // Without handle: all 3 matches and all 3 scripts
    const unscoped = (await (
      await fetch(`${h.baseUrl}/api/social/public-matches`, {
        headers: { Cookie: viewer.cookie },
      })
    ).json()) as PublicMatchesFeedResult
    expect(unscoped.total).toBe(3)
    expect(unscoped.availableScripts.map((s) => s.scriptName).sort()).toEqual(
      ['暗流涌动', '梦殒春宵', '黯月初升'].sort(),
    )

    // With handle=@Alice (uppercase + leading @ + spaces): only Alice's matches and Alice's scripts
    const scopedAlice = (await (
      await fetch(
        `${h.baseUrl}/api/social/public-matches?handle=${encodeURIComponent(' @Alice ')}`,
        { headers: { Cookie: viewer.cookie } },
      )
    ).json()) as PublicMatchesFeedResult
    expect(scopedAlice.total).toBe(2)
    expect(scopedAlice.items.map((m) => m.clientId)).toEqual(['a-2', 'a-1'])
    expect(scopedAlice.availableScripts).toEqual([
      { scriptName: '暗流涌动', count: 1 },
      { scriptName: '黯月初升', count: 1 },
    ])

    // Scoped handle + scriptName filter still returns Alice's full availableScripts (not Bob's)
    const scopedFiltered = (await (
      await fetch(
        `${h.baseUrl}/api/social/public-matches?handle=alice&scriptName=${encodeURIComponent('暗流涌动')}`,
        { headers: { Cookie: viewer.cookie } },
      )
    ).json()) as PublicMatchesFeedResult
    expect(scopedFiltered.total).toBe(1)
    expect(scopedFiltered.items.map((m) => m.clientId)).toEqual(['a-1'])
    expect(scopedFiltered.availableScripts).toEqual([
      { scriptName: '暗流涌动', count: 1 },
      { scriptName: '黯月初升', count: 1 },
    ])
  })

  it('exposes custom folioTitle and matches it in public-storytellers search query', async () => {
    const h = await createHarness()
    const viewer = h.register('viewer', '观众')
    const alice = h.register('alice_folio', 'Alice说书人')

    h.userStore.updateSelfProfile(alice.user.id, {
      folioTitle: '暗流手札典藏',
    })
    h.seedMatch(alice.user, 'af-1', {
      title: '首夜开局',
      scriptName: '暗流涌动',
      winner: 'good',
      updatedAt: '2026-12-21T07:00:00.000Z',
      visibility: 'public',
    })

    const res = (await (
      await fetch(
        `${h.baseUrl}/api/social/public-storytellers?q=${encodeURIComponent('典藏')}`,
        { headers: { Cookie: viewer.cookie } },
      )
    ).json()) as PublicStorytellersFeedResponse
    expect(res.items).toHaveLength(1)
    expect(res.items[0]?.handle).toBe('alice_folio')
    expect(res.items[0]?.folioTitle).toBe('暗流手札典藏')
  })

  it('returns daily timelineBuckets with outcome counts, filters items/total by date while preserving buckets, and ignores invalid date', async () => {
    const h = await createHarness()
    const viewer = h.register('viewer', '观众')
    const alice = h.register('alice_tl', 'Alice')
    const bob = h.register('bob_tl', 'Bob')

    h.seedMatch(alice.user, 'd1-good', {
      title: 'Dec 20 Good',
      scriptName: '暗流涌动',
      winner: 'good',
      updatedAt: '2026-12-20T09:00:00.000Z',
      visibility: 'public',
    })
    h.seedMatch(alice.user, 'd1-evil', {
      title: 'Dec 20 Evil',
      scriptName: '黯月初升',
      winner: 'evil',
      updatedAt: '2026-12-20T15:30:00.000Z',
      visibility: 'public',
    })
    h.seedMatch(bob.user, 'd1-other', {
      title: 'Dec 20 Other',
      scriptName: '暗流涌动',
      winner: 'unset',
      updatedAt: '2026-12-20T21:00:00.000Z',
      visibility: 'public',
    })
    h.seedMatch(bob.user, 'd2-good', {
      title: 'Dec 22 Good',
      scriptName: '暗流涌动',
      winner: 'good',
      updatedAt: '2026-12-22T11:00:00.000Z',
      visibility: 'public',
    })
    h.seedMatch(alice.user, 'd3-evil', {
      title: 'Dec 23 Evil',
      scriptName: '梦殒春宵',
      winner: 'evil',
      updatedAt: '2026-12-23T08:00:00.000Z',
      visibility: 'public',
    })

    const full = (await (
      await fetch(`${h.baseUrl}/api/social/public-matches`, {
        headers: { Cookie: viewer.cookie },
      })
    ).json()) as PublicMatchesFeedResult

    expect(full.total).toBe(5)
    expect(full.timelineBuckets).toEqual([
      { date: '2026-12-23', count: 1, goodWins: 0, evilWins: 1, otherCount: 0 },
      { date: '2026-12-22', count: 1, goodWins: 1, evilWins: 0, otherCount: 0 },
      { date: '2026-12-20', count: 3, goodWins: 1, evilWins: 1, otherCount: 1 },
    ])

    // Filtering by date narrows items & total while preserving full timelineBuckets
    const filtered = (await (
      await fetch(`${h.baseUrl}/api/social/public-matches?date=2026-12-20`, {
        headers: { Cookie: viewer.cookie },
      })
    ).json()) as PublicMatchesFeedResult

    expect(filtered.total).toBe(3)
    expect(filtered.items.map((m) => m.clientId)).toEqual(['d1-other', 'd1-evil', 'd1-good'])
    expect(filtered.timelineBuckets).toEqual(full.timelineBuckets)

    // Combining date + scriptName filters both buckets (by scriptName) and items (by scriptName + date)
    const combined = (await (
      await fetch(
        `${h.baseUrl}/api/social/public-matches?scriptName=${encodeURIComponent('暗流涌动')}&date=2026-12-22`,
        { headers: { Cookie: viewer.cookie } },
      )
    ).json()) as PublicMatchesFeedResult

    expect(combined.total).toBe(1)
    expect(combined.items.map((m) => m.clientId)).toEqual(['d2-good'])
    expect(combined.timelineBuckets).toEqual([
      { date: '2026-12-22', count: 1, goodWins: 1, evilWins: 0, otherCount: 0 },
      { date: '2026-12-20', count: 2, goodWins: 1, evilWins: 0, otherCount: 1 },
    ])

    // Invalid date parameter is ignored
    for (const badDate of ['2026-12', '2026/12/20', 'not-a-date', '2026-12-20T00:00:00Z']) {
      const ignored = (await (
        await fetch(
          `${h.baseUrl}/api/social/public-matches?date=${encodeURIComponent(badDate)}`,
          { headers: { Cookie: viewer.cookie } },
        )
      ).json()) as PublicMatchesFeedResult
      expect(ignored.total).toBe(5)
      expect(ignored.timelineBuckets).toEqual(full.timelineBuckets)
    }
  })
})
