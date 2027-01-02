import express from 'express'
import type { Server } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import {
  buildSessionCookie,
  createLoginRateLimiter,
  hashSessionToken,
} from '../announcements/auth.ts'
import { createAnnouncementStore, openAnnouncementDb } from '../announcements/db.ts'
import { buildUserSessionCookie, createUserAccountStore } from '../accounts/db.ts'
import { runServerMigrations } from '../db/migrations.ts'
import { createSocialStore } from '../social/db.ts'
import { validateCreateShareInput } from '../social/schema.ts'
import { createCloudSyncStore } from '../sync/db.ts'
import { validateMatchUpsertBody, validatePreferencesUpsertBody } from '../sync/schema.ts'
import { createCommunityStore } from './db.ts'
import { createCommunityRouter } from './router.ts'
import type {
  AdminCommentsResponse,
  ClaimedMatchesResponse,
  CommunityCommentItem,
  CommunityPendingClaim,
  IncomingClaimsResponse,
  MatchClaimsResponse,
  MatchCommentsResponse,
  NotificationsResponse,
} from './schema.ts'

async function readJson<T>(res: Response): Promise<T> {
  return (await res.json()) as T
}

function makeSampleScript(name = '暗流涌动', version = 'v1.0') {
  return {
    origin: { kind: 'townsquare-json' },
    id: `script-${name}`,
    name,
    version,
    roles: [
      { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official' },
      { id: 'drunk', name: '酒鬼', faction: 'outsider', source: 'official' },
      { id: 'poisoner', name: '投毒者', faction: 'minion', source: 'official' },
      { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
    ],
  }
}

function makeSampleMatch(
  id: string,
  opts?: {
    title?: string
    winner?: string
    scriptName?: string
    players?: Array<{
      id: string
      seatIndex: number
      name: string
      alias?: string
      roleId?: string
      cognitiveOverrideRoleId?: string
    }>
    events?: Array<{ id: string; phaseId: string; text: string; targetPlayerIds?: string[] }>
  },
) {
  return {
    schemaVersion: 1,
    id,
    createdAt: '2026-12-21T03:00:00.000Z',
    updatedAt: '2026-12-21T04:00:00.000Z',
    title: opts?.title ?? `对局 ${id}`,
    script: makeSampleScript(opts?.scriptName ?? '暗流涌动'),
    settings: { showPrepPhase: true, showSeatNumbers: true, allowAliases: false },
    players: opts?.players ?? [
      { id: 'p1', seatIndex: 0, name: 'Bob玩家', roleId: 'washerwoman' },
      { id: 'p2', seatIndex: 1, name: '小陈', roleId: 'washerwoman', cognitiveOverrideRoleId: 'drunk' },
      { id: 'p3', seatIndex: 2, name: '阿德', roleId: 'imp' },
    ],
    phases: [{ id: 'ph1', kind: 'night', index: 1 }],
    events: opts?.events ?? [
      { id: 'e1', typeId: 'custom', phaseId: 'ph1', at: '2026-12-21T04:00:00.000Z', payload: {}, text: '开始' },
    ],
    ...(opts?.winner ? { outcome: { winner: opts.winner } } : {}),
    perspective: 'storyteller-omniscient',
  }
}

interface Harness {
  baseUrl: string
  db: ReturnType<typeof openAnnouncementDb>
  userStore: ReturnType<typeof createUserAccountStore>
  syncStore: ReturnType<typeof createCloudSyncStore>
  socialStore: ReturnType<typeof createSocialStore>
  communityStore: ReturnType<typeof createCommunityStore>
  cookieA: string
  cookieB: string
  cookieC: string
  adminCookie: string
  userA: NonNullable<ReturnType<ReturnType<typeof createUserAccountStore>['findValidUserSession']>>
  userB: NonNullable<ReturnType<ReturnType<typeof createUserAccountStore>['findValidUserSession']>>
  userC: NonNullable<ReturnType<ReturnType<typeof createUserAccountStore>['findValidUserSession']>>
  close: () => Promise<void>
}

const activeHarnesses: Harness[] = []

async function createHarness(opts?: { maxWriteAttempts?: number }): Promise<Harness> {
  const db = openAnnouncementDb(':memory:')
  runServerMigrations(db, '2026-12-21T00:00:00.000Z')
  const resolveAvatarUrl = (key: string | null) =>
    key ? `https://media.example.com/${key}` : null
  const announcementStore = createAnnouncementStore(db)
  const socialStore = createSocialStore(db, { resolveAvatarUrl })
  const userStore = createUserAccountStore(db, {
    resolveAvatarUrl,
    onPublicDataChanged: () => socialStore.invalidatePublicCache(),
  })
  const syncStore = createCloudSyncStore(db, {
    onPublicDataChanged: () => socialStore.invalidatePublicCache(),
  })
  const communityStore = createCommunityStore(db, { resolveAvatarUrl })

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
  const regC = userStore.registerUser({
    handle: 'charlie',
    displayName: 'Charlie',
    password: 'password-789',
    email: null,
    inviteCode: null,
    requireInvite: false,
  })
  if (!regA.ok || !regB.ok || !regC.ok) throw new Error('failed to register test users')

  const tokenA = userStore.createUserSession(regA.user.id, 'vitest')
  const tokenB = userStore.createUserSession(regB.user.id, 'vitest')
  const tokenC = userStore.createUserSession(regC.user.id, 'vitest')
  const adminToken = 'admin-session-token-for-test'
  announcementStore.createSession(
    hashSessionToken(adminToken),
    new Date(Date.now() + 3600_000).toISOString(),
  )

  const app = express()
  app.use(
    createCommunityRouter({
      communityStore,
      userStore,
      adminSessionStore: announcementStore,
      writeRateLimiter: createLoginRateLimiter({
        windowMs: 60_000,
        maxAttempts: opts?.maxWriteAttempts ?? 200,
      }),
    }),
  )

  const server = await new Promise<Server>((resolve) => {
    const srv = app.listen(0, '127.0.0.1', () => resolve(srv))
  })
  const addr = server.address()
  if (!addr || typeof addr === 'string') throw new Error('invalid server address')
  const baseUrl = `http://127.0.0.1:${addr.port}`

  const harness: Harness = {
    baseUrl,
    db,
    userStore,
    syncStore,
    socialStore,
    communityStore,
    cookieA: buildUserSessionCookie(tokenA, false).split(';')[0]!,
    cookieB: buildUserSessionCookie(tokenB, false).split(';')[0]!,
    cookieC: buildUserSessionCookie(tokenC, false).split(';')[0]!,
    adminCookie: buildSessionCookie(adminToken, false).split(';')[0]!,
    userA: regA.user,
    userB: regB.user,
    userC: regC.user,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()))
      db.close()
    },
  }
  activeHarnesses.push(harness)
  return harness
}

function seedMatch(
  h: Harness,
  user: Harness['userA'],
  match: ReturnType<typeof makeSampleMatch>,
  visibility: 'public' | 'unlisted' | 'private' = 'public',
) {
  const checked = validateMatchUpsertBody(match.id, { baseVersion: null, match })
  if (!checked.ok) throw new Error(checked.error)
  const upserted = h.syncStore.upsertMatch(user, checked.value)
  if (!upserted.ok) throw new Error(upserted.error)
  if (visibility !== 'private') {
    const vis = h.socialStore.updateItemVisibility(user.id, 'match', match.id, visibility)
    if (!vis.ok) throw new Error(vis.error)
  }
}

afterEach(async () => {
  while (activeHarnesses.length > 0) {
    const h = activeHarnesses.pop()!
    await h.close()
  }
})

describe('community comments, claims, stats, notifications, and admin moderation', () => {
  it('supports comments, single-level replies, likes, pinning, 3-party deletion, settings, and seat badges', async () => {
    const h = await createHarness()
    seedMatch(h, h.userA, makeSampleMatch('m1', { title: '周五血染', winner: 'good' }), 'public')

    // Assign Bob to seat p1 so his comments show a player seat badge
    const assignRes = await fetch(`${h.baseUrl}/api/community/matches/m1/claims/assign`, {
      method: 'POST',
      headers: {
        Origin: h.baseUrl,
        Cookie: h.cookieA,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ seatPlayerId: 'p1', handle: '@bob', note: '本场1号' }),
    })
    expect(assignRes.status).toBe(201)

    // Bob posts a top-level comment
    const post1 = await fetch(`${h.baseUrl}/api/community/matches/alice/m1/comments`, {
      method: 'POST',
      headers: {
        Origin: h.baseUrl,
        Cookie: h.cookieB,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ body: '第一天洗衣妇信息很关键' }),
    })
    expect(post1.status).toBe(201)
    const c1 = (await readJson<{ comment: CommunityCommentItem }>(post1)).comment
    expect(c1.seatBadge).toMatchObject({
      isStoryteller: false,
      seatIndex: 0,
      seatName: 'Bob玩家',
      roleId: 'washerwoman',
      roleName: '洗衣妇',
    })

    // Alice replies to Bob's comment (shows storyteller badge)
    const reply1 = await fetch(`${h.baseUrl}/api/community/matches/alice/m1/comments`, {
      method: 'POST',
      headers: {
        Origin: h.baseUrl,
        Cookie: h.cookieA,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        body: '确实，保住了关键信息',
        parentCommentId: c1.id,
        replyToUserId: h.userB.id,
      }),
    })
    expect(reply1.status).toBe(201)
    const r1 = (await readJson<{ comment: CommunityCommentItem }>(reply1)).comment
    expect(r1.parentCommentId).toBe(c1.id)
    expect(r1.seatBadge).toEqual({ isStoryteller: true })
    expect(r1.replyToUser?.handle).toBe('bob')

    // Depth-2 reply is rejected with 400
    const deepReply = await fetch(`${h.baseUrl}/api/community/matches/alice/m1/comments`, {
      method: 'POST',
      headers: {
        Origin: h.baseUrl,
        Cookie: h.cookieC,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ body: '二级嵌套', parentCommentId: r1.id }),
    })
    expect(deepReply.status).toBe(400)

    // Like toggle
    const likeOn = await fetch(`${h.baseUrl}/api/community/comments/${c1.id}/like`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieC },
    })
    expect(likeOn.status).toBe(200)
    expect(await readJson<{ liked: boolean; likeCount: number }>(likeOn)).toEqual({
      liked: true,
      likeCount: 1,
    })

    const likeOff = await fetch(`${h.baseUrl}/api/community/comments/${c1.id}/like`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieC },
    })
    expect(likeOff.status).toBe(200)
    expect(await readJson<{ liked: boolean; likeCount: number }>(likeOff)).toEqual({
      liked: false,
      likeCount: 0,
    })

    // Pinning: non-owner forbidden, reply forbidden, owner on top-level succeeds
    const nonOwnerPin = await fetch(`${h.baseUrl}/api/community/comments/${c1.id}/pin`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieB, 'Content-Type': 'application/json' },
      body: JSON.stringify({ pinned: true }),
    })
    expect(nonOwnerPin.status).toBe(403)

    const replyPin = await fetch(`${h.baseUrl}/api/community/comments/${r1.id}/pin`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ pinned: true }),
    })
    expect(replyPin.status).toBe(400)

    const ownerPin = await fetch(`${h.baseUrl}/api/community/comments/${c1.id}/pin`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ pinned: true }),
    })
    expect(ownerPin.status).toBe(200)
    expect(await readJson<{ pinned: boolean }>(ownerPin)).toEqual({ pinned: true })

    // Guest GET comments works and returns pinned top-level with nested reply
    const listGuest = await fetch(`${h.baseUrl}/api/community/matches/alice/m1/comments`)
    expect(listGuest.status).toBe(200)
    const listBody = await readJson<MatchCommentsResponse>(listGuest)
    expect(listBody.commentsEnabled).toBe(true)
    expect(listBody.totalCount).toBe(2)
    expect(listBody.canModerate).toBe(false)
    expect(listBody.items).toHaveLength(1)
    expect(listBody.items[0]!.isPinned).toBe(true)
    expect(listBody.items[0]!.replies).toHaveLength(1)

    // Charlie posts another comment, cannot delete Bob's comment
    const postC = await fetch(`${h.baseUrl}/api/community/matches/alice/m1/comments`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieC, 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: '路过围观' }),
    })
    const c2 = (await readJson<{ comment: CommunityCommentItem }>(postC)).comment

    const forbiddenDel = await fetch(`${h.baseUrl}/api/community/comments/${c1.id}`, {
      method: 'DELETE',
      headers: { Origin: h.baseUrl, Cookie: h.cookieC },
    })
    expect(forbiddenDel.status).toBe(403)

    // Comment author Charlie deletes own comment
    const authorDel = await fetch(`${h.baseUrl}/api/community/comments/${c2.id}`, {
      method: 'DELETE',
      headers: { Origin: h.baseUrl, Cookie: h.cookieC },
    })
    expect(authorDel.status).toBe(200)

    // Match owner Alice deletes Bob's comment
    const ownerDel = await fetch(`${h.baseUrl}/api/community/comments/${c1.id}`, {
      method: 'DELETE',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA },
    })
    expect(ownerDel.status).toBe(200)

    // Disable comments on match
    const settingsRes = await fetch(`${h.baseUrl}/api/community/matches/m1/settings`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ commentsEnabled: false, claimMode: 'closed' }),
    })
    expect(settingsRes.status).toBe(200)
    expect(
      await readJson<{ clientId: string; commentsEnabled: boolean; claimMode: string }>(settingsRes),
    ).toEqual({
      clientId: 'm1',
      commentsEnabled: false,
      claimMode: 'closed',
    })

    // Posting while disabled returns 403
    const blockedPost = await fetch(`${h.baseUrl}/api/community/matches/alice/m1/comments`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieB, 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: '关评后再发' }),
    })
    expect(blockedPost.status).toBe(403)
  })

  it('enforces 1-to-1 seat claims, approval/instant/closed modes, suggested seat matching, and role guards', async () => {
    const h = await createHarness()
    seedMatch(
      h,
      h.userA,
      makeSampleMatch('m-claim', {
        title: '认领测试局',
        winner: 'good',
        players: [
          { id: 's1', seatIndex: 0, name: 'Bob玩家', roleId: 'washerwoman' },
          { id: 's2', seatIndex: 1, name: '查理小号', roleId: 'washerwoman', cognitiveOverrideRoleId: 'drunk' },
          { id: 's3', seatIndex: 2, name: '阿德', roleId: 'imp' },
        ],
      }),
      'public',
    )

    // Save alias preference for Charlie: "查理小号" -> "Charlie", and unrelated "路人" -> "老王"
    const prefCheck = validatePreferencesUpsertBody({
      baseVersion: null,
      preferences: {
        playerAliases: { '查理小号': 'Charlie', '路人': '老王' },
      },
    })
    expect(prefCheck.ok).toBe(true)
    if (prefCheck.ok) {
      h.syncStore.upsertPreferences(h.userC.id, prefCheck.value)
    }

    // Suggested seats for Bob matches displayName ("Bob玩家" -> s1)
    const bobClaims = await fetch(`${h.baseUrl}/api/community/matches/alice/m-claim/claims`, {
      headers: { Cookie: h.cookieB },
    })
    expect(bobClaims.status).toBe(200)
    const bobData = await readJson<MatchClaimsResponse>(bobClaims)
    expect(bobData.claimMode).toBe('approval')
    expect(bobData.suggestedSeatPlayerIds).toEqual(['s1'])
    // Seat s2 uses cognitiveOverrideRoleId ("drunk") as actual role
    expect(bobData.seats[1]).toMatchObject({
      seatPlayerId: 's2',
      roleId: 'drunk',
      roleName: '酒鬼',
      faction: 'outsider',
      alignment: 'good',
      won: true,
    })

    // Suggested seats for Charlie matches alias ("查理小号" -> s2)
    const charlieClaims = await fetch(`${h.baseUrl}/api/community/matches/alice/m-claim/claims`, {
      headers: { Cookie: h.cookieC },
    })
    expect((await readJson<MatchClaimsResponse>(charlieClaims)).suggestedSeatPlayerIds).toEqual([
      's2',
    ])

    // Both Bob and Charlie apply for seat s1 in approval mode
    const reqB = await fetch(`${h.baseUrl}/api/community/matches/alice/m-claim/claims`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieB, 'Content-Type': 'application/json' },
      body: JSON.stringify({ seatPlayerId: 's1', note: '我是1号' }),
    })
    expect(reqB.status).toBe(201)
    const claimB = (await readJson<{ claim: CommunityPendingClaim }>(reqB)).claim
    expect(claimB.status).toBe('pending')

    const reqC = await fetch(`${h.baseUrl}/api/community/matches/alice/m-claim/claims`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieC, 'Content-Type': 'application/json' },
      body: JSON.stringify({ seatPlayerId: 's1', note: '竞争1号' }),
    })
    expect(reqC.status).toBe(201)

    // Non-owner Bob cannot approve his own claim
    const illegalApprove = await fetch(`${h.baseUrl}/api/community/claims/${claimB.id}`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieB, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'approve' }),
    })
    expect(illegalApprove.status).toBe(403)

    // Incoming claims for Alice shows 2 pending
    const incomingRes = await fetch(`${h.baseUrl}/api/community/claims/incoming`, {
      headers: { Cookie: h.cookieA },
    })
    expect(incomingRes.status).toBe(200)
    const incoming = await readJson<IncomingClaimsResponse>(incomingRes)
    expect(incoming.pendingCount).toBe(2)

    // Alice approves Bob -> Charlie's competing pending claim on s1 is auto-rejected
    const approveB = await fetch(`${h.baseUrl}/api/community/claims/${claimB.id}`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'approve' }),
    })
    expect(approveB.status).toBe(200)
    expect((await readJson<{ claim: CommunityPendingClaim }>(approveB)).claim.status).toBe(
      'approved',
    )

    // Bob cannot claim a second seat s2 (1-to-1 user conflict -> 409)
    const dupUserClaim = await fetch(`${h.baseUrl}/api/community/matches/alice/m-claim/claims`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieB, 'Content-Type': 'application/json' },
      body: JSON.stringify({ seatPlayerId: 's2' }),
    })
    expect(dupUserClaim.status).toBe(409)

    // Charlie cannot claim already-approved seat s1 (1-to-1 seat conflict -> 409)
    const dupSeatClaim = await fetch(`${h.baseUrl}/api/community/matches/alice/m-claim/claims`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieC, 'Content-Type': 'application/json' },
      body: JSON.stringify({ seatPlayerId: 's1' }),
    })
    expect(dupSeatClaim.status).toBe(409)

    // Switch to instant mode -> Charlie claims s2 immediately
    await fetch(`${h.baseUrl}/api/community/matches/m-claim/settings`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ claimMode: 'instant' }),
    })

    const instantC = await fetch(`${h.baseUrl}/api/community/matches/alice/m-claim/claims`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieC, 'Content-Type': 'application/json' },
      body: JSON.stringify({ seatPlayerId: 's2' }),
    })
    expect(instantC.status).toBe(201)
    const instantBody = await readJson<{ claim: CommunityPendingClaim; autoApproved: boolean }>(
      instantC,
    )
    expect(instantBody.autoApproved).toBe(true)
    expect(instantBody.claim.status).toBe('approved')

    // Charlie unclaims himself, then Alice revokes Bob
    const unclaimC = await fetch(`${h.baseUrl}/api/community/claims/${instantBody.claim.id}`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieC, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'unclaim' }),
    })
    expect(unclaimC.status).toBe(200)
    expect((await readJson<{ claim: CommunityPendingClaim }>(unclaimC)).claim.status).toBe(
      'revoked',
    )

    const revokeB = await fetch(`${h.baseUrl}/api/community/claims/${claimB.id}`, {
      method: 'PATCH',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'revoke' }),
    })
    expect(revokeB.status).toBe(200)
    expect((await readJson<{ claim: CommunityPendingClaim }>(revokeB)).claim.status).toBe(
      'revoked',
    )

    // Notifications: Bob received claim_approved and claim_revoked; Charlie received claim_rejected; Alice received claim_request
    const bobNotifs = await readJson<NotificationsResponse>(
      await fetch(`${h.baseUrl}/api/community/notifications`, { headers: { Cookie: h.cookieB } }),
    )
    expect(bobNotifs.unreadCount).toBe(2)
    expect(bobNotifs.items.map((n) => n.kind).sort()).toEqual([
      'claim_approved',
      'claim_revoked',
    ])

    // Mark single read & read-all
    const singleRead = await fetch(
      `${h.baseUrl}/api/community/notifications/${bobNotifs.items[0]!.id}/read`,
      { method: 'POST', headers: { Origin: h.baseUrl, Cookie: h.cookieB } },
    )
    expect(singleRead.status).toBe(200)

    const readAll = await fetch(`${h.baseUrl}/api/community/notifications/read-all`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieB },
    })
    expect(readAll.status).toBe(200)
    expect((await readJson<{ ok: boolean; updatedCount: number }>(readAll)).updatedCount).toBe(1)
  })

  it('aggregates claimed player stats and hides matches immediately when source becomes private', async () => {
    const h = await createHarness()
    seedMatch(h, h.userA, makeSampleMatch('g1', { title: '好人胜局', winner: 'good' }), 'public')
    seedMatch(h, h.userA, makeSampleMatch('g2', { title: '邪恶胜局', winner: 'evil' }), 'public')
    seedMatch(h, h.userA, makeSampleMatch('g3', { title: '未决局' }), 'public')

    // Assign Bob: g1 seat p1 (washerwoman, good, win), g2 seat p3 (imp, evil, win), g3 seat p1 (washerwoman, good, null)
    for (const [clientId, seatPlayerId] of [
      ['g1', 'p1'],
      ['g2', 'p3'],
      ['g3', 'p1'],
    ] as const) {
      const res = await fetch(`${h.baseUrl}/api/community/matches/${clientId}/claims/assign`, {
        method: 'POST',
        headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
        body: JSON.stringify({ seatPlayerId, handle: 'bob' }),
      })
      expect(res.status).toBe(201)
    }

    const statsRes = await fetch(`${h.baseUrl}/api/community/profiles/bob/claimed-matches`)
    expect(statsRes.status).toBe(200)
    const body = await readJson<ClaimedMatchesResponse>(statsRes)
    expect(body.total).toBe(3)
    expect(body.stats).toMatchObject({
      totalGames: 3,
      decidedGames: 2,
      wins: 2,
      losses: 0,
      winRate: 100,
      goodGames: 2,
      goodWins: 1,
      goodWinRate: 100,
      evilGames: 1,
      evilWins: 1,
      evilWinRate: 100,
    })
    expect(body.stats.topRoles[0]).toMatchObject({
      roleId: 'washerwoman',
      roleName: '洗衣妇',
      games: 2,
      decidedGames: 1,
      wins: 1,
      winRate: 100,
    })

    // Alice turns g2 private -> immediately hidden from both public profile and /me/claimed-matches
    h.socialStore.updateItemVisibility(h.userA.id, 'match', 'g2', 'private')
    const meAfterPrivate = await readJson<ClaimedMatchesResponse>(
      await fetch(`${h.baseUrl}/api/community/me/claimed-matches`, {
        headers: { Cookie: h.cookieB },
      }),
    )
    expect(meAfterPrivate.total).toBe(2)
    expect(meAfterPrivate.items.map((i) => i.matchClientId)).not.toContain('g2')
    expect(meAfterPrivate.stats.evilGames).toBe(0)
  })

  it('supports share link guest read-only, passcode enforcement, logged-in posting, and admin comment moderation', async () => {
    const h = await createHarness()
    // Keep match unlisted so it is only accessible through share link
    seedMatch(h, h.userA, makeSampleMatch('share-m1', { title: '私密分享局', winner: 'good' }), 'unlisted')

    const shareInput = validateCreateShareInput({
      kind: 'match',
      clientId: 'share-m1',
      passcode: 'secret123',
      defaultBlind: false,
      allowImport: true,
    })
    expect(shareInput.ok).toBe(true)
    if (!shareInput.ok) throw new Error('invalid share input')
    const createdShare = h.socialStore.createShare(h.userA, shareInput.value)
    expect(createdShare.ok).toBe(true)
    if (!createdShare.ok) throw new Error('failed share')
    const slug = createdShare.share.slug

    // Missing or wrong passcode rejected with 403
    const noPass = await fetch(`${h.baseUrl}/api/community/shares/${slug}/comments`)
    expect(noPass.status).toBe(403)
    const badPass = await fetch(`${h.baseUrl}/api/community/shares/${slug}/comments`, {
      headers: { 'x-share-passcode': 'wrong-pass' },
    })
    expect(badPass.status).toBe(403)

    // Correct passcode allows guest GET
    const okGuest = await fetch(`${h.baseUrl}/api/community/shares/${slug}/comments`, {
      headers: { 'x-share-passcode': 'secret123' },
    })
    expect(okGuest.status).toBe(200)

    // Guest POST rejected with 401
    const guestPost = await fetch(`${h.baseUrl}/api/community/shares/${slug}/comments`, {
      method: 'POST',
      headers: {
        Origin: h.baseUrl,
        'x-share-passcode': 'secret123',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ body: '游客评论' }),
    })
    expect(guestPost.status).toBe(401)

    // Logged-in Bob posts comment & claim via share link
    const bobShareComment = await fetch(`${h.baseUrl}/api/community/shares/${slug}/comments`, {
      method: 'POST',
      headers: {
        Origin: h.baseUrl,
        Cookie: h.cookieB,
        'x-share-passcode': 'secret123',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ body: '通过分享页发表的评论，含违规关键词测试' }),
    })
    expect(bobShareComment.status).toBe(201)
    const shareCommentId = (await readJson<{ comment: CommunityCommentItem }>(bobShareComment))
      .comment.id

    const bobShareClaim = await fetch(`${h.baseUrl}/api/community/shares/${slug}/claims`, {
      method: 'POST',
      headers: {
        Origin: h.baseUrl,
        Cookie: h.cookieB,
        'x-share-passcode': 'secret123',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ seatPlayerId: 'p1', note: '分享页认领' }),
    })
    expect(bobShareClaim.status).toBe(201)

    // Admin comments moderation requires admin cookie
    const unauthAdmin = await fetch(`${h.baseUrl}/api/admin/comments`)
    expect(unauthAdmin.status).toBe(401)

    const adminList = await fetch(
      `${h.baseUrl}/api/admin/comments?q=${encodeURIComponent('违规关键词')}&handle=bob&limit=10&offset=0`,
      { headers: { Cookie: h.adminCookie } },
    )
    expect(adminList.status).toBe(200)
    const adminBody = await readJson<AdminCommentsResponse>(adminList)
    expect(adminBody.total).toBe(1)
    expect(adminBody.items[0]!.id).toBe(shareCommentId)
    expect(adminBody.items[0]!.authorHandle).toBe('bob')

    // Admin deletes comment
    const adminDel = await fetch(`${h.baseUrl}/api/admin/comments/${shareCommentId}`, {
      method: 'DELETE',
      headers: { Origin: h.baseUrl, Cookie: h.adminCookie },
    })
    expect(adminDel.status).toBe(200)

    const afterAdminDel = await readJson<AdminCommentsResponse>(
      await fetch(`${h.baseUrl}/api/admin/comments`, { headers: { Cookie: h.adminCookie } }),
    )
    expect(afterAdminDel.total).toBe(0)

    // Revoking share link returns 410 on share community endpoints
    h.socialStore.updateShare(h.userA.id, slug, { revoked: true })
    const revokedRes = await fetch(`${h.baseUrl}/api/community/shares/${slug}/claims`, {
      headers: { 'x-share-passcode': 'secret123' },
    })
    expect(revokedRes.status).toBe(410)
  })

  it('enforces write origin guard and write rate limits', async () => {
    const h = await createHarness({ maxWriteAttempts: 2 })
    seedMatch(h, h.userA, makeSampleMatch('m-rate', { title: '频控测试局', winner: 'good' }), 'public')

    // Missing Origin header on cookie-authenticated POST returns 403
    const missingOrigin = await fetch(`${h.baseUrl}/api/community/matches/alice/m-rate/comments`, {
      method: 'POST',
      headers: { Cookie: h.cookieB, 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: '无 Origin 请求' }),
    })
    expect(missingOrigin.status).toBe(403)

    // First two requests succeed, third hits 429
    for (let i = 1; i <= 2; i += 1) {
      const okRes = await fetch(`${h.baseUrl}/api/community/matches/alice/m-rate/comments`, {
        method: 'POST',
        headers: { Origin: h.baseUrl, Cookie: h.cookieB, 'Content-Type': 'application/json' },
        body: JSON.stringify({ body: `评论 ${i}` }),
      })
      expect(okRes.status).toBe(201)
    }

    const limitedRes = await fetch(`${h.baseUrl}/api/community/matches/alice/m-rate/comments`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieB, 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: '第 3 条触发频控' }),
    })
    expect(limitedRes.status).toBe(429)
  })
})
