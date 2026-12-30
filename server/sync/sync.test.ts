import { afterEach, describe, expect, it } from 'vitest'
import express from 'express'
import type { Server } from 'node:http'
import { openAnnouncementDb } from '../announcements/db.ts'
import { runServerMigrations } from '../db/migrations.ts'
import {
  buildUserSessionCookie,
  createUserAccountStore,
} from '../accounts/db.ts'
import { createCloudSyncStore } from './db.ts'
import { createSyncRouter } from './router.ts'
import {
  computeSnapshotHash,
  TRASH_RETENTION_MS,
  validateMatchUpsertBody,
  validatePreferencesUpsertBody,
  validateScriptUpsertBody,
} from './schema.ts'

function makeSampleScript(name = '暗流涌动', version?: string) {
  return {
    origin: { kind: 'townsquare-json' },
    id: `script-${name}`,
    name,
    ...(version ? { version } : {}),
    roles: [
      { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
      { id: 'washerwoman', name: '洗衣妇', faction: 'townsfolk', source: 'official' },
    ],
  }
}

function makeSampleMatch(id: string, opts?: { title?: string; eventCount?: number; updatedAt?: string; scriptName?: string }) {
  const updatedAt = opts?.updatedAt ?? '2026-12-21T04:00:00.000Z'
  const eventCount = opts?.eventCount ?? 1
  return {
    schemaVersion: 1,
    id,
    createdAt: '2026-12-21T03:00:00.000Z',
    updatedAt,
    title: opts?.title ?? `对局 ${id}`,
    script: makeSampleScript(opts?.scriptName ?? '暗流涌动'),
    settings: { showPrepPhase: true, showSeatNumbers: true, allowAliases: false },
    players: [
      { id: 'p1', seatIndex: 0, name: '阿徒', roleId: 'washerwoman' },
      { id: 'p2', seatIndex: 1, name: '小果', roleId: 'imp' },
    ],
    phases: [{ id: 'ph1', kind: 'night', index: 1 }],
    events: Array.from({ length: eventCount }, (_, idx) => ({
      id: `evt-${idx + 1}`,
      typeId: 'custom',
      phaseId: 'ph1',
      at: updatedAt,
      payload: {},
      text: `事件 ${idx + 1}`,
    })),
    perspective: 'storyteller-omniscient',
  }
}

function makeSavedScript(id: string, name = '我的剧本', updatedAt = '2026-12-21T04:00:00.000Z') {
  return {
    id,
    name,
    version: 'v1.0',
    pinned: true,
    createdAt: '2026-12-21T03:00:00.000Z',
    updatedAt,
    snapshot: makeSampleScript(name, 'v1.0'),
    customRoleActions: {
      imp: [{ id: 'qa1', label: '杀人', template: '{actor} 击杀了 {target}' }],
    },
  }
}

function setupTestContext(overrides?: { quotaMatches?: number; quotaScripts?: number }) {
  const db = openAnnouncementDb(':memory:')
  runServerMigrations(db, '2026-12-21T00:00:00.000Z')
  const userStore = createUserAccountStore(db)
  const syncStore = createCloudSyncStore(db)

  const regA = userStore.registerUser({
    handle: 'alice',
    displayName: 'Alice',
    password: 'password-123',
    email: null,
    inviteCode: null,
    requireInvite: false,
  })
  const regB = userStore.registerUser({
    handle: 'bob',
    displayName: 'Bob',
    password: 'password-456',
    email: null,
    inviteCode: null,
    requireInvite: false,
  })
  if (!regA.ok || !regB.ok) throw new Error('failed to register test users')

  const userA =
    overrides?.quotaMatches || overrides?.quotaScripts
      ? {
          ...regA.user,
          quotaMatches: overrides.quotaMatches ?? regA.user.quotaMatches,
          quotaScripts: overrides.quotaScripts ?? regA.user.quotaScripts,
        }
      : regA.user
  if (overrides?.quotaMatches || overrides?.quotaScripts) {
    db.prepare('UPDATE users SET quota_matches = ?, quota_scripts = ? WHERE id = ?').run(
      userA.quotaMatches,
      userA.quotaScripts,
      userA.id,
    )
  }

  return { db, userStore, syncStore, userA, userB: regB.user }
}

describe('cloud sync store & schema', () => {
  it('deduplicates script_snapshots across matches and scripts and supports incremental since + tombstones', () => {
    const { db, syncStore, userA } = setupTestContext()
    try {
      const m1 = validateMatchUpsertBody('m1', {
        baseVersion: null,
        match: makeSampleMatch('m1', { scriptName: '共享剧本' }),
      })
      const m2 = validateMatchUpsertBody('m2', {
        baseVersion: null,
        match: makeSampleMatch('m2', { scriptName: '共享剧本' }),
      })
      const sc1 = validateScriptUpsertBody('sc1', {
        baseVersion: null,
        script: makeSavedScript('sc1', '共享剧本'),
      })
      expect(m1.ok && m2.ok && sc1.ok).toBe(true)
      if (!m1.ok || !m2.ok || !sc1.ok) return

      const r1 = syncStore.upsertMatch(userA, m1.value, '2026-12-21T04:00:01.000Z')
      const r2 = syncStore.upsertMatch(userA, m2.value, '2026-12-21T04:00:02.000Z')
      expect(r1.ok && r2.ok).toBe(true)
      const r3 = syncStore.upsertScript(userA, sc1.value, '2026-12-21T04:00:03.000Z')
      expect(r3.ok).toBe(true)

      const snapCount = Number(
        (db.prepare('SELECT COUNT(*) AS cnt FROM script_snapshots').get() as { cnt: number }).cnt,
      )
      expect(snapCount).toBe(2)

      const hashA = computeSnapshotHash(makeSampleScript('共享剧本')).hash
      expect(m1.value.snapshot.hash).toBe(hashA)
      expect(m2.value.snapshot.hash).toBe(hashA)

      const full = syncStore.getBootstrap(userA, null, '2026-12-21T04:00:05.000Z')
      expect(full.incremental).toBe(false)
      expect(full.hasCloudData).toBe(true)
      expect(full.matches).toHaveLength(2)
      expect(full.scripts).toHaveLength(1)
      expect((full.matches[0]!.match as { script: { name: string } }).script.name).toBe('共享剧本')

      const del = syncStore.softDeleteMatch(userA, 'm2', '2026-12-21T04:00:10.000Z')
      expect(del.deleted).toBe(true)

      const delta = syncStore.getBootstrap(
        userA,
        '2026-12-21T04:00:05.000Z',
        '2026-12-21T04:00:11.000Z',
      )
      expect(delta.incremental).toBe(true)
      expect(delta.matches).toHaveLength(1)
      expect(delta.matches[0]!.clientId).toBe('m2')
      expect(delta.matches[0]!.deletedAt).toBe('2026-12-21T04:00:10.000Z')
      expect(delta.matches[0]!.match).toBeNull()
      expect(delta.trashCount).toBe(1)
    } finally {
      db.close()
    }
  })

  it('handles idempotent retry, optimistic lock 409 conflicts, and force pre_overwrite snapshot', () => {
    const { db, syncStore, userA } = setupTestContext()
    try {
      const m1 = validateMatchUpsertBody('m1', {
        baseVersion: null,
        match: makeSampleMatch('m1', { title: 'V1' }),
      })
      if (!m1.ok) throw new Error(m1.error)

      const created = syncStore.upsertMatch(userA, m1.value, '2026-12-21T04:00:01.000Z')
      expect(created.ok).toBe(true)
      if (!created.ok) return
      expect(created.version).toBe(1)

      const retry = syncStore.upsertMatch(userA, m1.value, '2026-12-21T04:00:02.000Z')
      expect(retry.ok && retry.deduped && retry.version === 1).toBe(true)

      const m1v2 = validateMatchUpsertBody('m1', {
        baseVersion: 1,
        match: makeSampleMatch('m1', { title: 'V2', updatedAt: '2026-12-21T04:01:00.000Z' }),
      })
      if (!m1v2.ok) throw new Error(m1v2.error)
      const updated = syncStore.upsertMatch(userA, m1v2.value, '2026-12-21T04:01:01.000Z')
      expect(updated.ok && updated.version === 2).toBe(true)

      const stale = validateMatchUpsertBody('m1', {
        baseVersion: 1,
        match: makeSampleMatch('m1', { title: 'Stale', updatedAt: '2026-12-21T04:02:00.000Z' }),
      })
      if (!stale.ok) throw new Error(stale.error)
      const conflict = syncStore.upsertMatch(userA, stale.value, '2026-12-21T04:02:01.000Z')
      expect(conflict.ok).toBe(false)
      if (conflict.ok || conflict.code !== 'VERSION_CONFLICT') return
      expect(conflict.status).toBe(409)
      expect(conflict.serverVersion).toBe(2)
      expect((conflict.serverMatch as { title?: string }).title).toBe('V2')

      const forced = validateMatchUpsertBody('m1', {
        baseVersion: 1,
        force: true,
        match: makeSampleMatch('m1', { title: 'Forced', updatedAt: '2026-12-21T04:03:00.000Z' }),
      })
      if (!forced.ok) throw new Error(forced.error)
      const forcedRes = syncStore.upsertMatch(userA, forced.value, '2026-12-21T04:03:01.000Z')
      expect(forcedRes.ok && forcedRes.version === 3).toBe(true)

      const snaps = syncStore.listMatchSnapshots(userA.id, 'm1')
      expect(snaps?.[0]?.reason).toBe('pre_overwrite')
      expect(snaps?.[0]?.title).toBe('V2')
    } finally {
      db.close()
    }
  })

  it('prunes snapshots to 10 and creates pre_restore snapshot on restore', () => {
    const { db, syncStore, userA } = setupTestContext()
    try {
      const m1 = validateMatchUpsertBody('m1', {
        baseVersion: null,
        match: makeSampleMatch('m1', { title: 'Init', eventCount: 0 }),
      })
      if (!m1.ok) throw new Error(m1.error)
      syncStore.upsertMatch(userA, m1.value, '2026-12-21T04:00:00.000Z')

      let version = 1
      for (let i = 1; i <= 12; i++) {
        const up = validateMatchUpsertBody('m1', {
          baseVersion: version,
          snapshotReason: 'manual',
          match: makeSampleMatch('m1', {
            title: `Rev ${i}`,
            eventCount: i,
            updatedAt: `2026-12-21T04:${String(i).padStart(2, '0')}:00.000Z`,
          }),
        })
        if (!up.ok) throw new Error(up.error)
        const res = syncStore.upsertMatch(
          userA,
          up.value,
          `2026-12-21T04:${String(i).padStart(2, '0')}:00.000Z`,
        )
        if (!res.ok) throw new Error('upsert failed')
        version = res.version
      }

      const snaps = syncStore.listMatchSnapshots(userA.id, 'm1')!
      expect(snaps).toHaveLength(10)
      const oldestRetained = snaps[snaps.length - 1]!
      expect(oldestRetained.title).toBe('Rev 2')

      const restored = syncStore.restoreMatchSnapshot(
        userA.id,
        'm1',
        oldestRetained.id,
        '2026-12-21T05:00:00.000Z',
      )
      expect(restored.ok).toBe(true)
      if (!restored.ok) return
      expect((restored.match as { title?: string }).title).toBe('Rev 2')
      expect(restored.snapshots).toHaveLength(10)
      expect(restored.snapshots[0]?.reason).toBe('pre_restore')
      expect(restored.snapshots[0]?.title).toBe('Rev 12')
    } finally {
      db.close()
    }
  })

  it('enforces quotas, isolates users, manages 30-day trash, and cleans orphan snapshots', () => {
    const { db, syncStore, userA, userB } = setupTestContext({ quotaMatches: 1 })
    try {
      const m1 = validateMatchUpsertBody('m1', {
        baseVersion: null,
        match: makeSampleMatch('m1', { scriptName: '孤儿测试本' }),
      })
      const m2 = validateMatchUpsertBody('m2', {
        baseVersion: null,
        match: makeSampleMatch('m2', { scriptName: '超额测试本' }),
      })
      if (!m1.ok || !m2.ok) throw new Error('validation failed')

      expect(syncStore.upsertMatch(userA, m1.value, '2026-12-21T04:00:00.000Z').ok).toBe(true)
      const overQuota = syncStore.upsertMatch(userA, m2.value, '2026-12-21T04:00:01.000Z')
      expect(overQuota.ok).toBe(false)
      if (!overQuota.ok) expect(overQuota.status).toBe(403)

      // Bob cannot see Alice's match or trash
      expect(syncStore.getBootstrap(userB).matches).toHaveLength(0)
      expect(syncStore.listMatchSnapshots(userB.id, 'm1')).toBeNull()

      // Soft delete m1 -> free quota -> insert m2 -> restoring m1 hits quota
      syncStore.softDeleteMatch(userA, 'm1', '2026-12-21T04:00:02.000Z')
      expect(syncStore.upsertMatch(userA, m2.value, '2026-12-21T04:00:03.000Z').ok).toBe(true)
      const blockedRestore = syncStore.restoreTrashItem(userA, 'matches', 'm1')
      expect(blockedRestore.ok).toBe(false)
      if (!blockedRestore.ok) expect(blockedRestore.status).toBe(403)

      // Auto-purge after 30 days cleans expired match and orphan script_snapshot
      const futureIso = new Date(
        Date.parse('2026-12-21T04:00:02.000Z') + TRASH_RETENTION_MS + 1000,
      ).toISOString()
      const gc = syncStore.purgeExpiredTrashAndOrphans(futureIso)
      expect(gc.deletedMatches).toBe(1)
      expect(gc.deletedSnapshots).toBe(1)
      expect(syncStore.listTrash(userA.id)).toHaveLength(0)
    } finally {
      db.close()
    }
  })

  it('strips accidental API keys from preferences payload', () => {
    const checked = validatePreferencesUpsertBody({
      baseVersion: null,
      preferences: {
        appSettings: {
          motionLevel: 'immersive',
          apiKey: 'secret-should-be-stripped',
          visionConfig: { key: 'nope' },
        },
        playerAliases: { '1号': '阿徒' },
      },
    })
    expect(checked.ok).toBe(true)
    if (!checked.ok) return
    expect(checked.value.appSettingsJson).toBe('{"motionLevel":"immersive"}')
    expect(checked.value.playerAliasesJson).toBe('{"1号":"阿徒"}')
  })
})

describe('sync HTTP router', () => {
  let server: Server | null = null

  afterEach(async () => {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()))
      server = null
    }
  })

  it('protects endpoints with auth + Origin CSRF and executes full match sync lifecycle', async () => {
    const { db, userStore, syncStore, userA } = setupTestContext()
    try {
      const app = express()
      app.use(createSyncRouter({ syncStore, userStore }))
      server = await new Promise<Server>((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s))
      })
      const addr = server.address() as { port: number }
      const base = `http://127.0.0.1:${addr.port}`

      const unauth = await fetch(`${base}/api/sync/bootstrap`)
      expect(unauth.status).toBe(401)

      const rawToken = userStore.createUserSession(userA.id, 'Vitest')
      const cookie = buildUserSessionCookie(rawToken, false).split(';')[0]!

      const badOrigin = await fetch(`${base}/api/sync/matches/m1`, {
        method: 'PUT',
        headers: {
          Cookie: cookie,
          Origin: 'https://evil.example',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ baseVersion: null, match: makeSampleMatch('m1') }),
      })
      expect(badOrigin.status).toBe(403)

      const putRes = await fetch(`${base}/api/sync/matches/m1`, {
        method: 'PUT',
        headers: {
          Cookie: cookie,
          Origin: base,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ baseVersion: null, match: makeSampleMatch('m1') }),
      })
      expect(putRes.status).toBe(201)
      const putData = (await putRes.json()) as { version: number }
      expect(putData.version).toBe(1)

      const snapCreate = await fetch(`${base}/api/sync/matches/m1/snapshots`, {
        method: 'POST',
        headers: { Cookie: cookie, Origin: base },
      })
      expect(snapCreate.status).toBe(201)

      const delRes = await fetch(`${base}/api/sync/matches/m1`, {
        method: 'DELETE',
        headers: { Cookie: cookie, Origin: base },
      })
      expect(delRes.status).toBe(200)

      const trashRes = await fetch(`${base}/api/sync/trash`, {
        headers: { Cookie: cookie },
      })
      expect(trashRes.status).toBe(200)
      const trashData = (await trashRes.json()) as { items: Array<{ clientId: string }> }
      expect(trashData.items.map((i) => i.clientId)).toEqual(['m1'])

      const restoreRes = await fetch(`${base}/api/sync/trash/matches/m1/restore`, {
        method: 'POST',
        headers: { Cookie: cookie, Origin: base },
      })
      expect(restoreRes.status).toBe(200)

      const emptyRes = await fetch(`${base}/api/sync/trash`, {
        method: 'DELETE',
        headers: { Cookie: cookie, Origin: base },
      })
      expect(emptyRes.status).toBe(200)
    } finally {
      db.close()
    }
  })

  it('deduplicates match scripts in GET /api/sync/bootstrap?dedupeScripts=1 while preserving default hydrated format', async () => {
    const { db, userStore, syncStore, userA } = setupTestContext()
    try {
      const m1 = validateMatchUpsertBody('m-dedupe-1', {
        baseVersion: null,
        match: makeSampleMatch('m-dedupe-1', { scriptName: '暗流涌动' }),
      })
      const m2 = validateMatchUpsertBody('m-dedupe-2', {
        baseVersion: null,
        match: makeSampleMatch('m-dedupe-2', { scriptName: '暗流涌动' }),
      })
      if (!m1.ok || !m2.ok) throw new Error('validation failed')
      syncStore.upsertMatch(userA, m1.value, '2026-12-21T04:00:01.000Z')
      syncStore.upsertMatch(userA, m2.value, '2026-12-21T04:00:02.000Z')

      const app = express()
      app.use(createSyncRouter({ syncStore, userStore }))
      server = await new Promise<Server>((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s))
      })
      const addr = server.address() as { port: number }
      const base = `http://127.0.0.1:${addr.port}`
      const rawToken = userStore.createUserSession(userA.id, 'Vitest')
      const cookie = buildUserSessionCookie(rawToken, false).split(';')[0]!

      // Default bootstrap keeps inline match.script and omits scriptSnapshots
      const defaultRes = await fetch(`${base}/api/sync/bootstrap`, {
        headers: { Cookie: cookie },
      })
      expect(defaultRes.status).toBe(200)
      const defaultBody = (await defaultRes.json()) as {
        matches: Array<{ clientId: string; scriptHash?: string; match: Record<string, unknown> | null }>
        scriptSnapshots?: Record<string, unknown>
      }
      expect(defaultBody.scriptSnapshots).toBeUndefined()
      expect(defaultBody.matches).toHaveLength(2)
      expect((defaultBody.matches[0]!.match as { script?: { name?: string } }).script?.name).toBe('暗流涌动')

      // Deduped bootstrap returns scriptSnapshots map once and omits inline match.script
      const dedupedRes = await fetch(`${base}/api/sync/bootstrap?dedupeScripts=1`, {
        headers: { Cookie: cookie },
      })
      expect(dedupedRes.status).toBe(200)
      const dedupedBody = (await dedupedRes.json()) as {
        matches: Array<{ clientId: string; scriptHash?: string; match: Record<string, unknown> | null }>
        scriptSnapshots?: Record<string, { name?: string; roles?: unknown[] }>
      }
      expect(dedupedBody.scriptSnapshots).toBeDefined()
      const hashKeys = Object.keys(dedupedBody.scriptSnapshots!)
      expect(hashKeys).toHaveLength(1)
      const sharedHash = hashKeys[0]!
      expect(dedupedBody.scriptSnapshots![sharedHash]?.name).toBe('暗流涌动')
      for (const env of dedupedBody.matches) {
        expect(env.scriptHash).toBe(sharedHash)
        expect(env.match).not.toBeNull()
        expect('script' in env.match!).toBe(false)
      }
    } finally {
      db.close()
    }
  })

  it('invokes onPublicDataChanged hook on non-deduped mutations and computes merged getUsage counts', () => {
    const db = openAnnouncementDb(':memory:')
    try {
      runServerMigrations(db, '2026-12-21T00:00:00.000Z')
      const userStore = createUserAccountStore(db)
      let invalidations = 0
      const syncStore = createCloudSyncStore(db, {
        onPublicDataChanged: () => {
          invalidations += 1
        },
      })
      const reg = userStore.registerUser({
        handle: 'hook_user',
        displayName: 'Hook User',
        password: 'password-123',
        email: null,
        inviteCode: null,
        requireInvite: false,
      })
      if (!reg.ok) throw new Error('register failed')

      expect(syncStore.getUsage(reg.user)).toEqual({
        usedMatches: 0,
        quotaMatches: reg.user.quotaMatches,
        usedScripts: 0,
        quotaScripts: reg.user.quotaScripts,
        trashMatches: 0,
        trashScripts: 0,
      })

      const m1 = validateMatchUpsertBody('hm1', {
        baseVersion: null,
        match: makeSampleMatch('hm1'),
      })
      const sc1 = validateScriptUpsertBody('hs1', {
        baseVersion: null,
        script: makeSavedScript('hs1'),
      })
      if (!m1.ok || !sc1.ok) throw new Error('validation failed')

      syncStore.upsertMatch(reg.user, m1.value, '2026-12-21T04:00:01.000Z')
      expect(invalidations).toBe(1)
      // Deduped retry should NOT invalidate again
      syncStore.upsertMatch(reg.user, m1.value, '2026-12-21T04:00:02.000Z')
      expect(invalidations).toBe(1)

      syncStore.upsertScript(reg.user, sc1.value, '2026-12-21T04:00:03.000Z')
      expect(invalidations).toBe(2)

      syncStore.softDeleteMatch(reg.user, 'hm1', '2026-12-21T04:00:04.000Z')
      expect(invalidations).toBe(3)
      expect(syncStore.getUsage(reg.user)).toMatchObject({
        usedMatches: 0,
        trashMatches: 1,
        usedScripts: 1,
        trashScripts: 0,
      })

      syncStore.restoreTrashItem(reg.user, 'matches', 'hm1', '2026-12-21T04:00:05.000Z')
      expect(invalidations).toBe(4)
      expect(syncStore.getUsage(reg.user)).toMatchObject({
        usedMatches: 1,
        trashMatches: 0,
        usedScripts: 1,
        trashScripts: 0,
      })
    } finally {
      db.close()
    }
  })

  it('attaches fresh user profile (incl. avatarUrl, displayName, folioTitle, bio, statsOptIn) to GET /api/sync/bootstrap', async () => {
    const db = openAnnouncementDb(':memory:')
    try {
      runServerMigrations(db, '2026-12-21T00:00:00.000Z')
      const userStore = createUserAccountStore(db, {
        resolveAvatarUrl: (key) => (key ? `https://192.0.2.10/${key}` : null),
      })
      const syncStore = createCloudSyncStore(db)
      const reg = userStore.registerUser({
        handle: 'profile_sync_user',
        displayName: 'Initial Name',
        password: 'password-123',
        email: null,
        inviteCode: null,
        requireInvite: false,
      })
      if (!reg.ok) throw new Error('register failed')

      db.prepare(`
        UPDATE users
        SET display_name = ?, folio_title = ?, bio = ?, stats_opt_in = ?, avatar_key = ?
        WHERE id = ?
      `).run(
        'Synced Name',
        '首席说书人',
        '跨端同步简介',
        1,
        `avatars/${reg.user.id}/fresh.webp`,
        reg.user.id,
      )

      const app = express()
      app.use(createSyncRouter({ syncStore, userStore }))
      server = await new Promise<Server>((resolve) => {
        const s = app.listen(0, '127.0.0.1', () => resolve(s))
      })
      const addr = server.address() as { port: number }
      const base = `http://127.0.0.1:${addr.port}`
      const rawToken = userStore.createUserSession(reg.user.id, 'Vitest')
      const cookie = buildUserSessionCookie(rawToken, false).split(';')[0]!

      const res = await fetch(`${base}/api/sync/bootstrap?dedupeScripts=1`, {
        headers: { Cookie: cookie },
      })
      expect(res.status).toBe(200)
      const body = (await res.json()) as {
        user?: {
          id: string
          displayName: string
          folioTitle: string
          bio: string
          statsOptIn: boolean
          avatarUrl: string | null
          avatarKey: string | null
        }
      }
      expect(body.user).toMatchObject({
        id: reg.user.id,
        displayName: 'Synced Name',
        folioTitle: '首席说书人',
        bio: '跨端同步简介',
        statsOptIn: true,
        avatarKey: `avatars/${reg.user.id}/fresh.webp`,
        avatarUrl: `https://192.0.2.10/avatars/${reg.user.id}/fresh.webp`,
      })
    } finally {
      db.close()
    }
  })
})
