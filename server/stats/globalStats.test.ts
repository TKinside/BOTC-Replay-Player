import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import express from 'express'
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { openAnnouncementDb } from '../announcements/db'
import { hashSessionToken } from '../announcements/auth'
import { runServerMigrations } from '../db/migrations'
import { createUserAccountStore, buildUserSessionCookie } from '../accounts/db'
import { createCloudSyncStore } from '../sync/db'
import { computeSnapshotHash, splitMatchForStorage } from '../sync/schema'
import { createGlobalStatsStore } from './db'
import { resolveOfficialRole } from './officialCatalog'
import { createGlobalStatsRouter } from './router'

const TB_SCRIPT = {
  origin: { kind: 'official-library', editionId: 'tb' },
  id: 'tb',
  name: '暗流涌动',
  roles: [
    { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official' },
    { id: 'librarian', name: '图书管理员', faction: 'townsfolk', source: 'official' },
    { id: 'empath', name: '共情者', faction: 'townsfolk', source: 'official' },
    { id: 'poisoner', name: '投毒者', faction: 'minion', source: 'official' },
    { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
  ],
}

const CUSTOM_SCRIPT = {
  origin: { kind: 'townsquare-json' },
  id: 'my-custom',
  name: '群友原创本',
  roles: [
    { id: 'c_a', name: '原创甲', faction: 'townsfolk', source: 'script-json', ability: '甲能力' },
    { id: 'c_b', name: '原创乙', faction: 'townsfolk', source: 'script-json', ability: '乙能力' },
    { id: 'c_c', name: '原创丙', faction: 'outsider', source: 'script-json', ability: '丙能力' },
    { id: 'c_d', name: '原创丁', faction: 'minion', source: 'script-json', ability: '丁能力' },
    { id: 'c_e', name: '原创戊', faction: 'demon', source: 'script-json', ability: '戊能力' },
  ],
}

function makeMatch(
  id: string,
  script: Record<string, unknown> & { roles: Array<{ id: string }> },
  winner: 'good' | 'evil',
  createdAt = '2026-12-10T12:00:00.000Z',
) {
  const roleIds = script.roles.map((r) => r.id)
  return {
    schemaVersion: 1,
    id,
    createdAt,
    updatedAt: createdAt,
    title: `局-${id}`,
    script,
    settings: { showPrepPhase: true, showSeatNumbers: true, allowAliases: true },
    players: roleIds.map((roleId, seatIndex) => ({
      id: `p${seatIndex}`,
      seatIndex,
      name: `玩家${seatIndex + 1}`,
      roleId,
    })),
    phases: [{ id: 'd1', kind: 'day', index: 1 }],
    events: [],
    outcome: { winner },
    perspective: 'storyteller-omniscient',
  }
}

describe('globalStats store & router', () => {
  let db: ReturnType<typeof openAnnouncementDb>
  let userStore: ReturnType<typeof createUserAccountStore>
  let statsStore: ReturnType<typeof createGlobalStatsStore>
  let syncStore: ReturnType<typeof createCloudSyncStore>
  let server: Server
  let baseUrl: string

  beforeEach(async () => {
    db = openAnnouncementDb(':memory:')
    runServerMigrations(db)
    userStore = createUserAccountStore(db)
    userStore.setRegistrationMode('open')
    statsStore = createGlobalStatsStore(db)
    syncStore = createCloudSyncStore(db, {
      onMatchFactsChanged: (rowId, nowIso) => statsStore.upsertFactsForMatchRow(rowId, nowIso),
    })

    const app = express()
    app.use(createGlobalStatsRouter({ statsStore, userStore }))
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s))
    })
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterEach(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
    db.close()
  })

  function createUserAndSession(handle: string, visibility: 'private' | 'public' = 'private') {
    const reg = userStore.registerUser({
      handle,
      displayName: `ST-${handle}`,
      password: 'Password123!',
      email: null,
      inviteCode: null,
      requireInvite: false,
    })
    if (!reg.ok) throw new Error(reg.error)
    userStore.updateSelfProfile(reg.user.id, { profileVisibility: visibility })
    const token = userStore.createUserSession(reg.user.id, 'vitest')
    const user = userStore.findValidUserSession(hashSessionToken(token))!
    const cookie = buildUserSessionCookie(token, false).split(';')[0]!
    return { user, cookie }
  }

  function pushMatch(user: ReturnType<typeof createUserAndSession>['user'], match: ReturnType<typeof makeMatch>) {
    const snapshot = computeSnapshotHash(match.script as Record<string, unknown>)
    const split = splitMatchForStorage(match as Record<string, unknown>, snapshot)
    const res = syncStore.upsertMatch(user, {
      clientId: match.id,
      baseVersion: null,
      force: true,
      snapshotReason: 'auto',
      snapshot,
      ...split,
    })
    if (!res.ok) throw new Error(res.error)
  }

  it('requires login for global stats endpoints', async () => {
    const res = await fetch(`${baseUrl}/api/stats/global`)
    expect(res.status).toBe(401)
  })

  it('supports double-layer opt-in, batch include, single exclude, and immediate opt-out', async () => {
    const { user: u1, cookie: c1 } = createUserAndSession('st_one', 'public')

    // Pre-existing match synced while opt-in is OFF
    pushMatch(u1, makeMatch('m-old', TB_SCRIPT, 'good'))

    // Enable opt-in -> old match still excluded until batch include
    let res = await fetch(`${baseUrl}/api/stats/global/preferences`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: c1, Origin: baseUrl },
      body: JSON.stringify({ statsOptIn: true }),
    })
    expect(res.status).toBe(200)
    let me = (await res.json()) as { statsOptIn: boolean; includedMatches: number; unincludedEligibleMatches: number }
    expect(me.statsOptIn).toBe(true)
    expect(me.includedMatches).toBe(0)
    expect(me.unincludedEligibleMatches).toBe(1)

    // New match synced while opt-in is ON is automatically included
    pushMatch(u1, makeMatch('m-new', TB_SCRIPT, 'evil'))
    statsStore.invalidateCache()

    res = await fetch(`${baseUrl}/api/stats/global?minMatches=1`, { headers: { Cookie: c1 } })
    let data = (await res.json()) as { overview: { eligibleMatches: number }; scripts: Array<{ scriptKey: string; lowDiversity: boolean }> }
    expect(data.overview.eligibleMatches).toBe(1)
    expect(data.scripts[0]?.scriptKey).toBe('official:tb')
    expect(data.scripts[0]?.lowDiversity).toBe(true)

    // Batch include existing match
    res = await fetch(`${baseUrl}/api/stats/global/matches/batch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: c1, Origin: baseUrl },
      body: JSON.stringify({ include: true }),
    })
    expect(res.status).toBe(200)
    res = await fetch(`${baseUrl}/api/stats/global?minMatches=1`, { headers: { Cookie: c1 } })
    data = (await res.json()) as typeof data
    expect(data.overview.eligibleMatches).toBe(2)

    // Exclude single match
    res = await fetch(`${baseUrl}/api/stats/global/matches/m-old`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: c1, Origin: baseUrl },
      body: JSON.stringify({ include: false }),
    })
    expect(res.status).toBe(200)
    res = await fetch(`${baseUrl}/api/stats/global?minMatches=1`, { headers: { Cookie: c1 } })
    data = (await res.json()) as typeof data
    expect(data.overview.eligibleMatches).toBe(1)

    // Disable account-level opt-in -> immediately drops to 0
    await fetch(`${baseUrl}/api/stats/global/preferences`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: c1, Origin: baseUrl },
      body: JSON.stringify({ statsOptIn: false }),
    })
    res = await fetch(`${baseUrl}/api/stats/global?minMatches=1`, { headers: { Cookie: c1 } })
    data = (await res.json()) as typeof data
    expect(data.overview.eligibleMatches).toBe(0)
  })

  it('enforces >= 2 distinct storytellers for custom scripts/roles and hides private contributors', async () => {
    const { user: u1, cookie: c1 } = createUserAndSession('public_st', 'public')
    const { user: u2 } = createUserAndSession('private_st', 'private')

    statsStore.setUserStatsOptIn(u1.id, true)
    statsStore.setUserStatsOptIn(u2.id, true)
    pushMatch(u1, makeMatch('cm-1', CUSTOM_SCRIPT, 'good'))

    // Only 1 storyteller -> custom script MUST NOT appear on leaderboard or detail
    let res = await fetch(`${baseUrl}/api/stats/global?minMatches=1`, { headers: { Cookie: c1 } })
    let data = (await res.json()) as {
      overview: { eligibleMatches: number; storytellerCount: number }
      scripts: Array<{ scriptKey: string; matches: number }>
      roles: Array<{ roleKey: string }>
      contributors: Array<{ handle: string }>
    }
    expect(data.overview.eligibleMatches).toBe(1)
    expect(data.scripts).toHaveLength(0)
    expect(data.roles).toHaveLength(0)

    // 2nd distinct storyteller (private profile) contributes same custom script
    pushMatch(u2, makeMatch('cm-2', CUSTOM_SCRIPT, 'evil'))
    statsStore.invalidateCache()

    res = await fetch(`${baseUrl}/api/stats/global?minMatches=1`, { headers: { Cookie: c1 } })
    data = (await res.json()) as typeof data
    expect(data.overview.eligibleMatches).toBe(2)
    expect(data.overview.storytellerCount).toBe(2)
    expect(data.scripts).toHaveLength(1)
    expect(data.scripts[0]?.matches).toBe(2)
    expect(data.roles.length).toBe(5)

    // Only public_st appears in contributors; private_st stays anonymous
    expect(data.contributors.map((c) => c.handle)).toEqual(['public_st'])

    // Drill-down works for qualified custom script
    const key = data.scripts[0]!.scriptKey
    const detailRes = await fetch(`${baseUrl}/api/stats/global/scripts/${encodeURIComponent(key)}?minMatches=1`, {
      headers: { Cookie: c1 },
    })
    expect(detailRes.status).toBe(200)
    const detail = (await detailRes.json()) as { script: { matches: number }; roles: Array<{ roleKey: string }> }
    expect(detail.script.matches).toBe(2)
    expect(detail.roles).toHaveLength(5)

    // Admin silent exclusion removes u2 and immediately drops custom script below 2 storytellers
    userStore.updateUserAdmin(u2.id, { statsExcluded: true })
    statsStore.invalidateCache()
    res = await fetch(`${baseUrl}/api/stats/global?minMatches=1`, { headers: { Cookie: c1 } })
    data = (await res.json()) as typeof data
    expect(data.overview.storytellerCount).toBe(1)
    expect(data.scripts).toHaveLength(0)
  })

  it('keeps aggregate TTL cache warm across routine upsertMatch syncs', async () => {
    const { user: u1, cookie: c1 } = createUserAndSession('cache_st', 'private')
    statsStore.setUserStatsOptIn(u1.id, true)
    pushMatch(u1, makeMatch('cache-1', TB_SCRIPT, 'good'))

    // First read populates cache with 1 match
    let res = await fetch(`${baseUrl}/api/stats/global?minMatches=1`, { headers: { Cookie: c1 } })
    let data = (await res.json()) as { overview: { eligibleMatches: number }; cacheTtlSeconds: number }
    expect(data.overview.eligibleMatches).toBe(1)
    expect(data.cacheTtlSeconds).toBe(180)

    // Routine sync inserts match #2 WITHOUT calling invalidateCache()
    pushMatch(u1, makeMatch('cache-2', TB_SCRIPT, 'evil'))
    res = await fetch(`${baseUrl}/api/stats/global?minMatches=1`, { headers: { Cookie: c1 } })
    data = (await res.json()) as typeof data
    // Cache stays warm (still 1) until TTL expires or explicit governance change
    expect(data.overview.eligibleMatches).toBe(1)

    // Explicit invalidate surfaces match #2 immediately
    statsStore.invalidateCache()
    res = await fetch(`${baseUrl}/api/stats/global?minMatches=1`, { headers: { Cookie: c1 } })
    data = (await res.json()) as typeof data
    expect(data.overview.eligibleMatches).toBe(2)
  })

  it('backfills match_stats_facts and match_role_facts for pre-existing user_matches rows', () => {
    const { user: u1 } = createUserAndSession('backfill_st', 'private')
    const match = makeMatch('bf-1', TB_SCRIPT, 'good')
    const snapshot = computeSnapshotHash(match.script as Record<string, unknown>)
    const split = splitMatchForStorage(match as Record<string, unknown>, snapshot)

    db.prepare(`
      INSERT OR IGNORE INTO script_snapshots (
        content_hash, script_name, script_version, snapshot_json, byte_size, created_at
      ) VALUES (?, ?, ?, ?, ?, ?)
    `).run(snapshot.hash, snapshot.name, snapshot.version, snapshot.json, snapshot.byteSize, split.clientCreatedAt)

    db.prepare(`
      INSERT INTO user_matches (
        id, user_id, client_id, version, title, script_name, script_version,
        script_hash, player_count, event_count, winner, is_sample, visibility,
        include_in_global_stats, body_json, client_created_at, client_updated_at,
        server_updated_at, deleted_at
      ) VALUES ('bf-row-1', ?, 'bf-1', 1, ?, ?, ?, ?, ?, ?, ?, 0, 'private', 1, ?, ?, ?, ?, NULL)
    `).run(
      u1.id,
      split.title,
      split.scriptName,
      split.scriptVersion,
      snapshot.hash,
      split.playerCount,
      split.eventCount,
      split.winner,
      split.bodyJson,
      split.clientCreatedAt,
      split.clientUpdatedAt,
      split.clientUpdatedAt,
    )

    const backfilled = statsStore.backfillMissingFacts()
    expect(backfilled).toBe(1)

    const factRow = db
      .prepare("SELECT is_eligible, script_key, effective_winner FROM match_stats_facts WHERE match_row_id = 'bf-row-1'")
      .get() as { is_eligible: number; script_key: string; effective_winner: string } | undefined
    expect(factRow).toEqual({ is_eligible: 1, script_key: 'official:tb', effective_winner: 'good' })

    const roleCount = db
      .prepare("SELECT COUNT(*) AS cnt FROM match_role_facts WHERE match_row_id = 'bf-row-1'")
      .get() as { cnt: number }
    expect(roleCount.cnt).toBe(5)
  })

  it('serves anonymous global teaser with >=3 match and >=2 custom storyteller gates while keeping /api/stats/global 401', async () => {
    const { user: u1 } = createUserAndSession('teaser_u1', 'public')
    const { user: u2 } = createUserAndSession('teaser_u2', 'private')
    statsStore.setUserStatsOptIn(u1.id, true)
    statsStore.setUserStatsOptIn(u2.id, true)

    // Official TB: 3 matches from u1 -> qualifies
    pushMatch(u1, makeMatch('t-tb-1', TB_SCRIPT, 'good'))
    pushMatch(u1, makeMatch('t-tb-2', TB_SCRIPT, 'good'))
    pushMatch(u1, makeMatch('t-tb-3', TB_SCRIPT, 'evil'))
    // Custom script: 3 matches from u1 only -> must NOT appear in topScripts
    pushMatch(u1, makeMatch('t-cs-1', CUSTOM_SCRIPT, 'good'))
    pushMatch(u1, makeMatch('t-cs-2', CUSTOM_SCRIPT, 'evil'))
    pushMatch(u1, makeMatch('t-cs-3', CUSTOM_SCRIPT, 'evil'))
    statsStore.invalidateCache()

    expect((await fetch(`${baseUrl}/api/stats/global`)).status).toBe(401)

    const teaserRes = await fetch(`${baseUrl}/api/stats/global/teaser`)
    expect(teaserRes.status).toBe(200)
    const raw = await teaserRes.text()
    expect(raw).not.toContain('teaser_u1')
    expect(raw).not.toContain('teaser_u2')
    const teaser = JSON.parse(raw) as {
      totalMatches: number
      decidedMatches: number
      storytellerCount: number
      scriptCount: number
      goodRate: number | null
      evilRate: number | null
      topScripts: Array<{ scriptKey: string; matches: number }>
    }
    expect(teaser.totalMatches).toBe(6)
    expect(teaser.decidedMatches).toBe(6)
    expect(teaser.storytellerCount).toBe(1)
    expect(teaser.topScripts.map((s) => s.scriptKey)).toEqual(['official:tb'])
    expect(teaser.scriptCount).toBe(1)

    // Adding a 2nd storyteller makes custom script qualify
    pushMatch(u2, makeMatch('t-cs-4', CUSTOM_SCRIPT, 'good'))
    statsStore.invalidateCache()
    const teaser2 = (await (await fetch(`${baseUrl}/api/stats/global/teaser`)).json()) as typeof teaser
    expect(teaser2.storytellerCount).toBe(2)
    expect(teaser2.scriptCount).toBe(2)
    expect(teaser2.topScripts).toHaveLength(2)
  })

  it('decouples script scope=custom from role origin so official roles inside custom scripts remain listed', async () => {
    const MIXED_CUSTOM_SCRIPT = {
      origin: { kind: 'townsquare-json' },
      id: 'mixed-custom',
      name: '混编原创本',
      roles: [
        { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official' },
        { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
        { id: 'mx_a', name: '混编甲', faction: 'townsfolk', source: 'script-json', ability: '甲能力' },
        { id: 'mx_b', name: '混编乙', faction: 'outsider', source: 'script-json', ability: '乙能力' },
        { id: 'mx_c', name: '混编丙', faction: 'minion', source: 'script-json', ability: '丙能力' },
      ],
    }

    const { user: u1, cookie: c1 } = createUserAndSession('mix_st1', 'public')
    const { user: u2 } = createUserAndSession('mix_st2', 'public')
    statsStore.setUserStatsOptIn(u1.id, true)
    statsStore.setUserStatsOptIn(u2.id, true)

    // Official TB match contains librarian (NOT in mixed custom script)
    pushMatch(u1, makeMatch('mx-tb-1', TB_SCRIPT, 'good'))
    // Mixed custom script matches across 2 storytellers
    pushMatch(u1, makeMatch('mx-c-1', MIXED_CUSTOM_SCRIPT, 'good'))
    pushMatch(u2, makeMatch('mx-c-2', MIXED_CUSTOM_SCRIPT, 'evil'))
    statsStore.invalidateCache()

    const res = await fetch(`${baseUrl}/api/stats/global?scope=custom&minMatches=1`, {
      headers: { Cookie: c1 },
    })
    expect(res.status).toBe(200)
    const data = (await res.json()) as {
      overview: { eligibleMatches: number }
      scripts: Array<{ scriptKey: string; isOfficial: boolean }>
      roles: Array<{ roleKey: string; isOfficial: boolean }>
    }
    expect(data.overview.eligibleMatches).toBe(2)
    expect(data.scripts).toHaveLength(1)
    expect(data.scripts[0]?.isOfficial).toBe(false)

    const roleKeys = data.roles.map((r) => r.roleKey)
    expect(roleKeys).toContain('official:washerwoman')
    expect(roleKeys).toContain('official:imp')
    expect(roleKeys.some((k) => k.startsWith('custom:'))).toBe(true)
    expect(roleKeys).not.toContain('official:librarian')
    expect(roleKeys).not.toContain('official:empath')
    expect(roleKeys).not.toContain('official:poisoner')
  })

  it('returns more than 20 public contributors up to the expanded limit of 200', async () => {
    let lastCookie = ''
    for (let i = 1; i <= 22; i += 1) {
      const { user, cookie } = createUserAndSession(`contrib_u${i}`, 'public')
      statsStore.setUserStatsOptIn(user.id, true)
      pushMatch(user, makeMatch(`cb-${i}`, TB_SCRIPT, i % 2 === 0 ? 'good' : 'evil'))
      lastCookie = cookie
    }
    statsStore.invalidateCache()

    const res = await fetch(`${baseUrl}/api/stats/global?minMatches=1`, {
      headers: { Cookie: lastCookie },
    })
    expect(res.status).toBe(200)
    const data = (await res.json()) as { contributors: Array<{ handle: string }> }
    expect(data.contributors).toHaveLength(22)
  }, 15000)

  it('resolves custom-ID 食人魔 to ogre (outsider) and 食人族 to cannibal (townsfolk)', () => {
    const ogre = resolveOfficialRole({
      id: 'shirenmo',
      name: '食人魔',
      source: 'script-json',
      ability:
        '在你的首个夜晚，你要选择除你以外的一名玩家：你转变为他的阵营，即使你已醉酒或中毒，但你不知道你转变后的阵营。',
    })
    expect(ogre?.canonicalId).toBe('ogre')
    expect(ogre?.faction).toBe('outsider')

    const cannibal = resolveOfficialRole({
      id: 'shirenzu',
      name: '食人族',
      source: 'script-json',
      ability:
        '你拥有上个死于处决的玩家的能力。如果该玩家属于邪恶阵营，你中毒直到下个善良玩家死于处决。',
    })
    expect(cannibal?.canonicalId).toBe('cannibal')
    expect(cannibal?.faction).toBe('townsfolk')
  })

  it('resolves revised/variant official roles, guards ID spoofing, and keeps homebrew custom', () => {
    // 戏法师 (custom ID + variant translation)
    expect(
      resolveOfficialRole({
        id: 'xifashi_v2',
        name: '戏法师',
        faction: 'townsfolk',
        source: 'script-json',
        ability: '白天公开猜测谁是邪恶方，猜对则善良直接获胜。',
      })?.canonicalId,
    ).toBe('alsaahir')

    // 杂技演员 (official ID / old suffix / historical outsider faction)
    expect(
      resolveOfficialRole({
        id: 'acrobat',
        name: '杂技演员',
        faction: 'outsider',
        source: 'script-json',
        ability: '每个夜晚*，你要选择一名玩家：如果他醉酒或中毒且是善良玩家，你死亡。',
      })?.canonicalId,
    ).toBe('acrobat')
    expect(
      resolveOfficialRole({
        id: 'acrobat_old1',
        name: '杂技演员（旧）',
        faction: 'outsider',
        source: 'script-json',
        ability: '旧版能力描述',
      })?.canonicalId,
    ).toBe('acrobat')

    // 逆臣 / 蛊雕 (revision tags & old ability wording)
    expect(
      resolveOfficialRole({
        id: 'nichen_old',
        name: '逆臣',
        faction: 'outsider',
        source: 'script-json',
        ability: '首夜选一人，先死于处决者让对方转邪恶。',
      })?.canonicalId,
    ).toBe('nichen')
    expect(
      resolveOfficialRole({
        id: 'gudiao_1',
        name: '蛊雕',
        faction: 'minion',
        source: 'script-json',
        ability: '每个夜晚，你要选择左或右：得知该方向下一名存活镇民的角色。',
      })?.canonicalId,
    ).toBe('gudiao')

    // ID aliases & punctuation normalization
    expect(resolveOfficialRole({ id: 'baojun', name: '暴君', faction: 'demon' })?.canonicalId).toBe(
      'baojunnew',
    )
    expect(
      resolveOfficialRole({ id: 'xizigai', name: '戏子（改）', faction: 'townsfolk' })?.canonicalId,
    ).toBe('xizi')
    expect(
      resolveOfficialRole({ id: 'jinweijungai', name: '禁卫军（改）', faction: 'minion' })
        ?.canonicalId,
    ).toBe('jinweijun')
    expect(
      resolveOfficialRole({ id: 'nd', name: '诺达鲺', faction: 'demon' })?.canonicalId,
    ).toBe('nodashii')

    // 牧师 soft alias: matches preacher only when ability targets minions losing ability
    expect(
      resolveOfficialRole({
        id: 'mushi',
        name: '牧师',
        faction: 'townsfolk',
        source: 'script-json',
        ability: '每个夜晚，选择一名玩家：如果他是爪牙，他得知被选中且失去能力。',
      })?.canonicalId,
    ).toBe('preacher')
    expect(
      resolveOfficialRole({
        id: 'mushi_custom',
        name: '牧师',
        faction: 'townsfolk',
        source: 'script-json',
        ability: '每个夜晚，选择一名玩家，他今晚不会死亡。',
      }),
    ).toBeNull()

    // Homebrew reusing an official icon ID with a renamed role must stay custom
    expect(
      resolveOfficialRole({
        id: 'washerwoman',
        name: '守墓人',
        faction: 'townsfolk',
        source: 'script-json',
        ability: '',
      }),
    ).toBeNull()

    // Homebrew colliding with an official name under a different faction must stay custom
    expect(
      resolveOfficialRole({
        id: 'hb_witch',
        name: '女巫',
        faction: 'townsfolk',
        source: 'script-json',
        ability: '每晚查验一人。',
      }),
    ).toBeNull()

    // Homebrew colliding with an official name and faction but unrelated ability must stay custom
    expect(
      resolveOfficialRole({
        id: 'my_chef',
        name: '厨师',
        faction: 'townsfolk',
        source: 'script-json',
        ability: '每个夜晚，选择一名玩家做一道毒汤使他死亡。',
      }),
    ).toBeNull()

    // Unofficial folk expansion roles must stay custom
    for (const [id, name, faction] of [
      ['daoke', '刀客', 'townsfolk'],
      ['shiguan', '史官', 'townsfolk'],
      ['shutong', '书童', 'outsider'],
      ['catlegion', '猫猫军团', 'townsfolk'],
      ['dubao', '毒爆', 'minion'],
    ] as const) {
      expect(
        resolveOfficialRole({ id, name, faction, source: 'script-json', ability: '自定义能力' }),
      ).toBeNull()
    }
  })

  it('rebuilds stale match_role_facts automatically when catalog version advances', async () => {
    const MIXED_SCRIPT = {
      origin: { kind: 'townsquare-json' },
      id: 'mixed-legacy-official',
      name: '混编旧版官方测试本',
      roles: [
        {
          id: 'acrobat_old1',
          name: '杂技演员（旧）',
          faction: 'outsider',
          source: 'script-json',
          ability: '每个夜晚*，选择一名玩家：如果他醉酒或中毒且你猜对了，你死亡。',
        },
        {
          id: 'alsaahir_custom',
          name: '戏法师',
          faction: 'townsfolk',
          source: 'script-json',
          ability: '白天公开猜测邪恶玩家名单，猜对则善良阵营直接获胜。',
        },
        {
          id: 'nichen_old',
          name: '逆臣',
          faction: 'outsider',
          source: 'script-json',
          ability: '首夜选一人，先被处决者让另一方转邪恶。',
        },
        {
          id: 'gudiao_1',
          name: '蛊雕',
          faction: 'minion',
          source: 'script-json',
          ability: '每晚选左或右，得知该方向下一名存活镇民。',
        },
        {
          id: 'daoke',
          name: '刀客',
          faction: 'townsfolk',
          source: 'script-json',
          ability: '首夜得知一个在场爪牙，白天可公开刀杀他。',
        },
      ],
    }

    const { user: u1, cookie: c1 } = createUserAndSession('rebuild_st1', 'public')
    const { user: u2 } = createUserAndSession('rebuild_st2', 'public')
    statsStore.setUserStatsOptIn(u1.id, true)
    statsStore.setUserStatsOptIn(u2.id, true)
    pushMatch(u1, makeMatch('rb-1', MIXED_SCRIPT, 'good'))
    pushMatch(u2, makeMatch('rb-2', MIXED_SCRIPT, 'evil'))

    // Simulate pre-upgrade stale rows classified as custom and missing version marker
    db.prepare('DELETE FROM site_settings WHERE key = ?').run('stats_facts_catalog_version')
    db.prepare(`
      UPDATE match_role_facts
      SET role_key = 'custom:' || substr(hex(role_key), 1, 16),
          is_official_role = 0
      WHERE role_name_zh IN ('杂技演员', '戏法师', '逆臣', '蛊雕')
    `).run()

    const rebuilt = statsStore.ensureCatalogFactsUpToDate()
    expect(rebuilt).toBe(2)

    const upgradedRows = db
      .prepare(`
        SELECT DISTINCT role_key, role_name_zh, is_official_role
        FROM match_role_facts
        ORDER BY role_name_zh
      `)
      .all() as unknown as Array<{
      role_key: string
      role_name_zh: string
      is_official_role: number
    }>
    expect(upgradedRows.find((r) => r.role_name_zh === '杂技演员')).toEqual({
      role_key: 'official:acrobat',
      role_name_zh: '杂技演员',
      is_official_role: 1,
    })
    expect(upgradedRows.find((r) => r.role_name_zh === '戏法师')).toEqual({
      role_key: 'official:alsaahir',
      role_name_zh: '戏法师',
      is_official_role: 1,
    })
    expect(upgradedRows.find((r) => r.role_name_zh === '逆臣')).toEqual({
      role_key: 'official:nichen',
      role_name_zh: '逆臣',
      is_official_role: 1,
    })
    expect(upgradedRows.find((r) => r.role_name_zh === '蛊雕')).toEqual({
      role_key: 'official:gudiao',
      role_name_zh: '蛊雕',
      is_official_role: 1,
    })
    expect(upgradedRows.find((r) => r.role_name_zh === '刀客')?.is_official_role).toBe(0)

    const res = await fetch(`${baseUrl}/api/stats/global?minMatches=1`, { headers: { Cookie: c1 } })
    expect(res.status).toBe(200)
    const data = (await res.json()) as {
      roles: Array<{ roleKey: string; nameZh: string; isOfficial: boolean }>
    }
    expect(data.roles.filter((r) => r.isOfficial).map((r) => r.nameZh).sort()).toEqual([
      '戏法师',
      '杂技演员',
      '蛊雕',
      '逆臣',
    ])
    expect(data.roles.filter((r) => !r.isOfficial).map((r) => r.nameZh)).toEqual(['刀客'])

    // Second check is a no-op once catalog version matches
    expect(statsStore.ensureCatalogFactsUpToDate()).toBe(0)
  })
})
