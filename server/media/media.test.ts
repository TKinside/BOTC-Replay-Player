import express from 'express'
import type { Server } from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openAnnouncementDb } from '../announcements/db.ts'
import { runServerMigrations } from '../db/migrations.ts'
import type { CosClient, CosConfig } from '../cos/client.ts'
import { buildUserSessionCookie, createUserAccountStore } from '../accounts/db.ts'
import { cleanupOrphanMediaAssets, createMediaStore } from './db.ts'
import { createMediaRouter } from './router.ts'
import { buildCosPublicUrl } from './schema.ts'

function createMockCosClient(overrides?: { mediaConfigured?: boolean }): {
  client: CosClient
  objects: Map<string, { size: number; contentType: string }>
  deletedKeys: string[]
} {
  const mediaConfigured = overrides?.mediaConfigured ?? true
  const config: CosConfig = {
    region: 'ap-guangzhou',
    mediaBucket: mediaConfigured ? 'botc-media-123456' : '',
    backupBucket: '',
    secretId: mediaConfigured ? 'sid' : '',
    secretKey: mediaConfigured ? 'skey' : '',
    backupConfigured: false,
    mediaConfigured,
  }
  const objects = new Map<string, { size: number; contentType: string }>()
  const deletedKeys: string[] = []

  const client: CosClient = {
    config,
    putObject: vi.fn(async (_bucket, key, body, contentType) => {
      objects.set(key, { size: body.byteLength, contentType })
      return { ok: true as const, etag: 'etag-1' }
    }),
    getObject: vi.fn(async () => ({ ok: false as const, status: 404, error: 'Not Found' })),
    headObject: vi.fn(async (_bucket, key) => {
      const obj = objects.get(key)
      if (!obj) return { ok: false as const, status: 404, error: 'Not Found' }
      return { ok: true as const, size: obj.size, contentType: obj.contentType }
    }),
    deleteObject: vi.fn(async (_bucket, key) => {
      deletedKeys.push(key)
      objects.delete(key)
      return { ok: true as const }
    }),
    listObjects: vi.fn(async () => ({ ok: true as const, objects: [] })),
    presignPutUrl: vi.fn((bucket, key, contentType, expiresSec = 120) => {
      return `https://${bucket}.cos.${config.region}.myqcloud.com/${key}?ct=${encodeURIComponent(contentType)}&exp=${expiresSec}`
    }),
  }

  return { client, objects, deletedKeys }
}

interface Harness {
  baseUrl: string
  db: ReturnType<typeof openAnnouncementDb>
  userStore: ReturnType<typeof createUserAccountStore>
  mediaStore: ReturnType<typeof createMediaStore>
  mockCos: ReturnType<typeof createMockCosClient>
  cookieA: string
  cookieB: string
  userA: NonNullable<ReturnType<ReturnType<typeof createUserAccountStore>['findValidUserSession']>>
  close: () => Promise<void>
}

const activeHarnesses: Harness[] = []

async function createHarness(opts?: {
  mediaConfigured?: boolean
  quotaMediaBytes?: number
  onPublicDataChanged?: () => void
}): Promise<Harness> {
  const db = openAnnouncementDb(':memory:')
  runServerMigrations(db, '2026-12-21T00:00:00.000Z')
  const mockCos = createMockCosClient({ mediaConfigured: opts?.mediaConfigured })
  const resolveAvatarUrl = (key: string | null) => buildCosPublicUrl(mockCos.client.config, key)
  const userStore = createUserAccountStore(db, { resolveAvatarUrl })
  const mediaStore = createMediaStore(db)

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
  if (!regA.ok || !regB.ok) throw new Error('failed to register users')

  if (opts?.quotaMediaBytes !== undefined) {
    db.prepare('UPDATE user_groups SET quota_media_bytes = ? WHERE id = ?').run(
      opts.quotaMediaBytes,
      regA.user.groupId,
    )
  }

  const tokenA = userStore.createUserSession(regA.user.id, 'vitest')
  const tokenB = userStore.createUserSession(regB.user.id, 'vitest')

  const app = express()
  app.use(
    createMediaRouter({
      mediaStore,
      userStore,
      cosClient: mockCos.client,
      onPublicDataChanged: opts?.onPublicDataChanged,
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
    mediaStore,
    mockCos,
    cookieA: buildUserSessionCookie(tokenA, false).split(';')[0]!,
    cookieB: buildUserSessionCookie(tokenB, false).split(';')[0]!,
    userA: regA.user,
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

describe('Phase 4 COS media API', () => {
  it('returns 503 when COS media bucket is not configured', async () => {
    const h = await createHarness({ mediaConfigured: false })
    const res = await fetch(`${h.baseUrl}/api/media/presign`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'avatar', contentType: 'image/webp', byteSize: 1024 }),
    })
    expect(res.status).toBe(503)
    expect(buildCosPublicUrl(h.mockCos.client.config, 'avatars/u1/a.webp')).toBeNull()
  })

  it('handles full avatar presign -> confirm -> replace -> clear flow and updates quota', async () => {
    const h = await createHarness({ quotaMediaBytes: 3 * 1024 * 1024 })

    // Invalid content type rejected
    const badType = await fetch(`${h.baseUrl}/api/media/presign`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'avatar', contentType: 'image/gif', byteSize: 1024 }),
    })
    expect(badType.status).toBe(400)

    // Avatar > 2MB rejected
    const tooBig = await fetch(`${h.baseUrl}/api/media/presign`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'avatar', contentType: 'image/webp', byteSize: 2 * 1024 * 1024 + 1 }),
    })
    expect(tooBig.status).toBe(413)

    // Presign first avatar
    const p1Res = await fetch(`${h.baseUrl}/api/media/presign`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'avatar', contentType: 'image/webp', byteSize: 100_000 }),
    })
    expect(p1Res.status).toBe(201)
    const p1 = (await p1Res.json()) as {
      assetId: string
      cosKey: string
      putUrl: string
      publicUrl: string
      expiresSec: number
    }
    expect(p1.cosKey.startsWith(`avatars/${h.userA.id}/`)).toBe(true)
    expect(p1.expiresSec).toBe(120)
    expect(p1.publicUrl).toBe(
      `https://botc-media-123456.cos.ap-guangzhou.myqcloud.com/${p1.cosKey}`,
    )

    // Confirm before upload -> 400
    const missingHead = await fetch(`${h.baseUrl}/api/media/${p1.assetId}/confirm`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA },
    })
    expect(missingHead.status).toBe(400)

    // Simulate direct COS upload
    h.mockCos.objects.set(p1.cosKey, { size: 80_000, contentType: 'image/webp' })
    const c1Res = await fetch(`${h.baseUrl}/api/media/${p1.assetId}/confirm`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA },
    })
    expect(c1Res.status).toBe(200)
    const c1 = (await c1Res.json()) as {
      usedMediaBytes: number
      avatarUrl: string
    }
    expect(c1.usedMediaBytes).toBe(80_000)
    expect(c1.avatarUrl).toBe(p1.publicUrl)

    // Confirm second avatar replaces first and recalculates usedMediaBytes
    const p2 = (await (
      await fetch(`${h.baseUrl}/api/media/presign`, {
        method: 'POST',
        headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'avatar', contentType: 'image/png', byteSize: 50_000 }),
      })
    ).json()) as { assetId: string; cosKey: string; publicUrl: string }
    h.mockCos.objects.set(p2.cosKey, { size: 42_000, contentType: 'image/png' })
    const c2 = (await (
      await fetch(`${h.baseUrl}/api/media/${p2.assetId}/confirm`, {
        method: 'POST',
        headers: { Origin: h.baseUrl, Cookie: h.cookieA },
      })
    ).json()) as { usedMediaBytes: number; avatarUrl: string }
    expect(c2.usedMediaBytes).toBe(42_000)
    expect(c2.avatarUrl).toBe(p2.publicUrl)
    expect(h.mediaStore.getAssetById(p1.assetId)?.status).toBe('deleted')

    // Clear avatar
    const clearRes = await fetch(`${h.baseUrl}/api/media/avatar`, {
      method: 'DELETE',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA },
    })
    expect(clearRes.status).toBe(200)
    const cleared = (await clearRes.json()) as { avatarUrl: null; usedMediaBytes: number }
    expect(cleared.avatarUrl).toBeNull()
    expect(cleared.usedMediaBytes).toBe(0)
    expect(h.mockCos.deletedKeys).toContain(p2.cosKey)
  })

  it('rejects oversized uploads on confirm, enforces quota, deletes event images, and cleans orphans', async () => {
    const h = await createHarness({ quotaMediaBytes: 200_000 })

    // Presign event image within quota
    const p1 = (await (
      await fetch(`${h.baseUrl}/api/media/presign`, {
        method: 'POST',
        headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'event_image', contentType: 'image/jpeg', byteSize: 120_000 }),
      })
    ).json()) as { assetId: string; cosKey: string }

    // Second presign exceeds quota considering active pending bytes (120k + 100k > 200k)
    const overQuota = await fetch(`${h.baseUrl}/api/media/presign`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'event_image', contentType: 'image/jpeg', byteSize: 100_000 }),
    })
    expect(overQuota.status).toBe(413)

    // Upload actual bytes exceeding 4MB -> confirm deletes from COS & marks deleted
    h.mockCos.objects.set(p1.cosKey, { size: 5 * 1024 * 1024, contentType: 'image/jpeg' })
    const badConfirm = await fetch(`${h.baseUrl}/api/media/${p1.assetId}/confirm`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA },
    })
    expect(badConfirm.status).toBe(413)
    expect(h.mockCos.deletedKeys).toContain(p1.cosKey)
    expect(h.mediaStore.getAssetById(p1.assetId)?.status).toBe('deleted')

    // Valid event image confirm + owner delete
    const p2 = (await (
      await fetch(`${h.baseUrl}/api/media/presign`, {
        method: 'POST',
        headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'event_image', contentType: 'image/webp', byteSize: 100_000 }),
      })
    ).json()) as { assetId: string; cosKey: string }
    h.mockCos.objects.set(p2.cosKey, { size: 95_000, contentType: 'image/webp' })
    expect(
      (
        await fetch(`${h.baseUrl}/api/media/${p2.assetId}/confirm`, {
          method: 'POST',
          headers: { Origin: h.baseUrl, Cookie: h.cookieA },
        })
      ).status,
    ).toBe(200)

    // Non-owner cannot delete
    expect(
      (
        await fetch(`${h.baseUrl}/api/media/${p2.assetId}`, {
          method: 'DELETE',
          headers: { Origin: h.baseUrl, Cookie: h.cookieB },
        })
      ).status,
    ).toBe(404)

    // Owner deletes
    const delRes = await fetch(`${h.baseUrl}/api/media/${p2.assetId}`, {
      method: 'DELETE',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA },
    })
    expect(delRes.status).toBe(200)
    expect(((await delRes.json()) as { usedMediaBytes: number }).usedMediaBytes).toBe(0)

    // Insert stale pending (>24h) asset and run cleanupOrphanMediaAssets
    h.db
      .prepare(`
        INSERT INTO media_assets (
          id, user_id, cos_key, kind, mime_type, byte_size, status, created_at
        ) VALUES ('stale-1', ?, 'events/u/stale-1.webp', 'event_image', 'image/webp', 1234, 'pending', '2026-12-19T00:00:00.000Z')
      `)
      .run(h.userA.id)

    const cleanup = await cleanupOrphanMediaAssets(
      h.mediaStore,
      h.mockCos.client,
      '2026-12-21T00:00:00.000Z',
    )
    expect(cleanup.checked).toBe(3)
    expect(cleanup.deleted).toBe(3)
    const remaining = (
      h.db.prepare('SELECT COUNT(*) AS cnt FROM media_assets').get() as { cnt: number }
    ).cnt
    expect(Number(remaining)).toBe(0)
  })

  it('returns 403 when user group sets quota_media_bytes to 0', async () => {
    const h = await createHarness({ quotaMediaBytes: 0 })
    const res = await fetch(`${h.baseUrl}/api/media/presign`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: 'avatar', contentType: 'image/webp', byteSize: 1024 }),
    })
    expect(res.status).toBe(403)
  })

  it('invokes onPublicDataChanged on avatar confirm and DELETE /api/media/avatar only', async () => {
    const onPublicDataChanged = vi.fn()
    const h = await createHarness({
      quotaMediaBytes: 5 * 1024 * 1024,
      onPublicDataChanged,
    })

    // Confirm event_image should NOT trigger public cache invalidation
    const eventPresign = (await (
      await fetch(`${h.baseUrl}/api/media/presign`, {
        method: 'POST',
        headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'event_image', contentType: 'image/webp', byteSize: 20_000 }),
      })
    ).json()) as { assetId: string; cosKey: string }
    h.mockCos.objects.set(eventPresign.cosKey, { size: 18_000, contentType: 'image/webp' })
    const eventConfirm = await fetch(`${h.baseUrl}/api/media/${eventPresign.assetId}/confirm`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA },
    })
    expect(eventConfirm.status).toBe(200)
    expect(onPublicDataChanged).toHaveBeenCalledTimes(0)

    // Confirm avatar SHOULD trigger public cache invalidation
    const avatarPresign = (await (
      await fetch(`${h.baseUrl}/api/media/presign`, {
        method: 'POST',
        headers: { Origin: h.baseUrl, Cookie: h.cookieA, 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'avatar', contentType: 'image/webp', byteSize: 20_000 }),
      })
    ).json()) as { assetId: string; cosKey: string }
    h.mockCos.objects.set(avatarPresign.cosKey, { size: 19_000, contentType: 'image/webp' })
    const avatarConfirm = await fetch(`${h.baseUrl}/api/media/${avatarPresign.assetId}/confirm`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA },
    })
    expect(avatarConfirm.status).toBe(200)
    expect(onPublicDataChanged).toHaveBeenCalledTimes(1)

    // DELETE /api/media/avatar SHOULD trigger public cache invalidation
    const deleteRes = await fetch(`${h.baseUrl}/api/media/avatar`, {
      method: 'DELETE',
      headers: { Origin: h.baseUrl, Cookie: h.cookieA },
    })
    expect(deleteRes.status).toBe(200)
    expect(onPublicDataChanged).toHaveBeenCalledTimes(2)
  })
})
