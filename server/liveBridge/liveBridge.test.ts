import express from 'express'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { hashSessionToken, SESSION_COOKIE_NAME } from '../announcements/auth.ts'
import { createAnnouncementStore, openAnnouncementDb } from '../announcements/db.ts'
import { createBackupScheduler } from '../cos/backupScheduler.ts'
import { runServerMigrations } from '../db/migrations.ts'
import { createUserAccountStore, USER_SESSION_COOKIE_NAME } from '../accounts/db.ts'
import { createAccountRouter } from '../accounts/router.ts'
import { createLiveBridgeRouter } from './router.ts'
import {
  createLiveBridgeStore,
  DEFAULT_IDLE_TTL_MS,
  DEFAULT_MAX_ROOM_AGE_MS,
  type GrimoireBridgeEvent,
  type LiveBridgeStore,
} from './store.ts'

interface SseFrame {
  id?: string
  event: string
  data: unknown
}

interface SseClient {
  status: number
  headers: http.IncomingHttpHeaders
  frames: SseFrame[]
  ended: Promise<void>
  waitForCount: (count: number, timeoutMs?: number) => Promise<SseFrame[]>
  close: () => void
}

function openSse(
  url: string,
  headers: Record<string, string> = {},
): Promise<SseClient> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { headers }, (res) => {
      const frames: SseFrame[] = []
      const waiters: Array<() => void> = []
      let buffer = ''

      const notify = () => {
        for (const fn of waiters.splice(0, waiters.length)) {
          fn()
        }
      }

      const ended = new Promise<void>((resolveEnd) => {
        res.on('end', () => {
          notify()
          resolveEnd()
        })
        res.on('close', () => {
          notify()
          resolveEnd()
        })
      })

      res.setEncoding('utf8')
      res.on('data', (chunk: string) => {
        buffer += chunk
        let idx = buffer.indexOf('\n\n')
        while (idx !== -1) {
          const rawFrame = buffer.slice(0, idx)
          buffer = buffer.slice(idx + 2)
          idx = buffer.indexOf('\n\n')

          const lines = rawFrame.split('\n').filter((line) => !line.startsWith(':'))
          if (lines.length === 0) continue
          let id: string | undefined
          let event = 'message'
          const dataLines: string[] = []
          for (const line of lines) {
            if (line.startsWith('id:')) {
              id = line.slice(3).trim()
            } else if (line.startsWith('event:')) {
              event = line.slice(6).trim()
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trim())
            }
          }
          if (dataLines.length > 0) {
            const rawData = dataLines.join('\n')
            let parsed: unknown = rawData
            try {
              parsed = JSON.parse(rawData)
            } catch {
              // keep raw string
            }
            frames.push({ id, event, data: parsed })
            notify()
          }
        }
      })

      resolve({
        status: res.statusCode ?? 0,
        headers: res.headers,
        frames,
        ended,
        waitForCount(count, timeoutMs = 2000) {
          if (frames.length >= count) {
            return Promise.resolve([...frames])
          }
          return new Promise<SseFrame[]>((resWait, rejWait) => {
            const timer = setTimeout(() => {
              rejWait(
                new Error(
                  `Timed out waiting for ${count} SSE frames; got ${frames.length}: ${JSON.stringify(frames)}`,
                ),
              )
            }, timeoutMs)
            const check = () => {
              if (frames.length >= count) {
                clearTimeout(timer)
                resWait([...frames])
              } else {
                waiters.push(check)
              }
            }
            waiters.push(check)
          })
        },
        close: () => {
          req.destroy()
        },
      })
    })
    req.on('error', reject)
  })
}

interface TestHarness {
  baseUrl: string
  adminCookie: string
  liveBridgeStore: LiveBridgeStore
  registerAndLogin: (handle: string, displayName: string, groupId?: string) => Promise<{
    userId: string
    cookie: string
  }>
  close: () => Promise<void>
}

const activeHarnesses: TestHarness[] = []

function extractCookie(res: Response, name: string): string {
  const setCookie = res.headers.get('set-cookie') ?? ''
  const match = new RegExp(`${name}=([^;]+)`).exec(setCookie)
  return match ? `${name}=${match[1]}` : ''
}

async function createHarness(options?: {
  heartbeatIntervalMs?: number
  userscriptPath?: string
  extensionZipPath?: string
  store?: LiveBridgeStore
}): Promise<TestHarness> {
  const db = openAnnouncementDb(':memory:')
  runServerMigrations(db)
  const adminStore = createAnnouncementStore(db)
  const userStore = createUserAccountStore(db)
  const liveBridgeStore = options?.store ?? createLiveBridgeStore()
  const adminRawToken = 'admin-live-bridge-token'
  adminStore.createSession(
    hashSessionToken(adminRawToken),
    new Date(Date.now() + 3600_000).toISOString(),
  )
  userStore.setRegistrationMode('open')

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
  app.use(
    createLiveBridgeRouter({
      store: liveBridgeStore,
      userStore,
      heartbeatIntervalMs: options?.heartbeatIntervalMs ?? 25_000,
      userscriptPath: options?.userscriptPath,
      extensionZipPath: options?.extensionZipPath,
    }),
  )

  const server = http.createServer(app)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address() as { port: number }
  const baseUrl = `http://127.0.0.1:${addr.port}`
  const adminCookie = `${SESSION_COOKIE_NAME}=${adminRawToken}`

  const harness: TestHarness = {
    baseUrl,
    adminCookie,
    liveBridgeStore,
    async registerAndLogin(handle, displayName, groupId) {
      const regRes = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { Origin: baseUrl, 'Content-Type': 'application/json' },
        body: JSON.stringify({ handle, displayName, password: 'password123' }),
      })
      expect(regRes.status).toBe(201)
      const regData = (await regRes.json()) as { user: { id: string } }
      const cookie = extractCookie(regRes, USER_SESSION_COOKIE_NAME)
      if (groupId && groupId !== 'member') {
        const moveRes = await fetch(`${baseUrl}/api/admin/users/${regData.user.id}`, {
          method: 'PATCH',
          headers: {
            Origin: baseUrl,
            Cookie: adminCookie,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ groupId }),
        })
        expect(moveRes.status).toBe(200)
      }
      return { userId: regData.user.id, cookie }
    },
    close: async () => {
      liveBridgeStore.shutdown()
      backupScheduler.stop()
      await new Promise<void>((resolve) => server.close(() => resolve()))
      db.close()
    },
  }
  activeHarnesses.push(harness)
  return harness
}

function makeEvent(seq: number, kind: GrimoireBridgeEvent['kind'] = 'phase_toggle'): GrimoireBridgeEvent {
  return {
    seq,
    sessionNonce: 'sess-nonce-1',
    occurredAt: `2026-12-25T08:00:0${seq % 10}.000Z`,
    kind,
    isNight: seq % 2 === 1,
  }
}

afterEach(async () => {
  while (activeHarnesses.length > 0) {
    const h = activeHarnesses.pop()
    if (h) await h.close()
  }
})

describe('migration v9, group experimentalFeatures CRUD, gated assets, and capabilities', () => {
  it('defaults experimental_features to [] for all groups, gates /api/capabilities & bridge assets, and validates feature keys', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'botc-bridge-exp-'))
    const userscriptPath = path.join(tmpDir, 'botc-grimoire-bridge.user.js')
    const extensionZipPath = path.join(tmpDir, 'botc-grimoire-bridge-extension.zip')
    try {
      const h = await createHarness({ userscriptPath, extensionZipPath })
      const adminHeaders = {
        Origin: h.baseUrl,
        Cookie: h.adminCookie,
        'Content-Type': 'application/json',
      }

    // Anonymous sees liveBridge: false
    const anonCapsRes = await fetch(`${h.baseUrl}/api/capabilities`)
    expect(anonCapsRes.status).toBe(200)
    const anonCaps = (await anonCapsRes.json()) as { liveBridge: boolean }
    expect(anonCaps.liveBridge).toBe(false)

    // Anonymous blocked on userscript & extension zip
    expect((await fetch(`${h.baseUrl}/bridge/botc-grimoire-bridge.user.js`)).status).toBe(401)
    expect((await fetch(`${h.baseUrl}/bridge/botc-grimoire-bridge-extension.zip`)).status).toBe(401)

    const listRes = await fetch(`${h.baseUrl}/api/admin/groups`, {
      headers: { Cookie: h.adminCookie },
    })
    expect(listRes.status).toBe(200)
    const listData = (await listRes.json()) as {
      items: Array<{ id: string; allowLiveBridge: boolean; experimentalFeatures: string[] }>
    }
    expect(listData.items.every((g) => g.allowLiveBridge === false)).toBe(true)
    expect(listData.items.every((g) => g.experimentalFeatures.length === 0)).toBe(true)

    // Reject unknown feature key with 400
    const badCreateRes = await fetch(`${h.baseUrl}/api/admin/groups`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: '非法实验组',
        quotaMatches: 100,
        quotaScripts: 50,
        quotaMediaMb: 10,
        quotaShares: 20,
        allowPublicProfile: true,
        experimentalFeatures: ['unknown_feature_key'],
        showBadge: false,
        badgeTone: 'neutral',
      }),
    })
    expect(badCreateRes.status).toBe(400)

    // Create a group with experimentalFeatures: ['grimoire_live_bridge']
    const createRes = await fetch(`${h.baseUrl}/api/admin/groups`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: '联动说书人',
        description: '允许魔典实时联动',
        quotaMatches: 200,
        quotaScripts: 100,
        quotaMediaMb: 20,
        quotaShares: 50,
        allowPublicProfile: true,
        experimentalFeatures: ['grimoire_live_bridge'],
        showBadge: true,
        badgeTone: 'brass',
        isDefault: false,
      }),
    })
    expect(createRes.status).toBe(201)
    const createdGroup = (
      (await createRes.json()) as {
        group: { id: string; allowLiveBridge: boolean; experimentalFeatures: string[] }
      }
    ).group
    expect(createdGroup.allowLiveBridge).toBe(true)
    expect(createdGroup.experimentalFeatures).toEqual(['grimoire_live_bridge'])

    // Assign user to core (initially empty experimentalFeatures)
    const user = await h.registerAndLogin('bridge_user', '联动测试', 'core')
    const deniedCaps = (await (
      await fetch(`${h.baseUrl}/api/capabilities`, { headers: { Cookie: user.cookie } })
    ).json()) as { liveBridge: boolean }
    expect(deniedCaps.liveBridge).toBe(false)
    expect(
      (
        await fetch(`${h.baseUrl}/bridge/botc-grimoire-bridge.user.js`, {
          headers: { Cookie: user.cookie },
        })
      ).status,
    ).toBe(403)
    expect(
      (
        await fetch(`${h.baseUrl}/bridge/botc-grimoire-bridge-extension.zip`, {
          headers: { Cookie: user.cookie },
        })
      ).status,
    ).toBe(403)

    const meBefore = (await (
      await fetch(`${h.baseUrl}/api/auth/me`, { headers: { Cookie: user.cookie } })
    ).json()) as { user: { allowLiveBridge: boolean; experimentalFeatures: string[] } }
    expect(meBefore.user.allowLiveBridge).toBe(false)
    expect(meBefore.user.experimentalFeatures).toEqual([])

    // Enable experimentalFeatures on core via PATCH -> propagates live to /api/auth/me & /api/capabilities & downloads
    const patchRes = await fetch(`${h.baseUrl}/api/admin/groups/core`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ experimentalFeatures: ['grimoire_live_bridge'] }),
    })
    expect(patchRes.status).toBe(200)
    const patchedGroup = (
      (await patchRes.json()) as {
        group: { allowLiveBridge: boolean; experimentalFeatures: string[] }
      }
    ).group
    expect(patchedGroup.allowLiveBridge).toBe(true)
    expect(patchedGroup.experimentalFeatures).toEqual(['grimoire_live_bridge'])

    const meAfter = (await (
      await fetch(`${h.baseUrl}/api/auth/me`, { headers: { Cookie: user.cookie } })
    ).json()) as { user: { allowLiveBridge: boolean; experimentalFeatures: string[] } }
    expect(meAfter.user.allowLiveBridge).toBe(true)
    expect(meAfter.user.experimentalFeatures).toEqual(['grimoire_live_bridge'])

    const okCaps = (await (
      await fetch(`${h.baseUrl}/api/capabilities`, { headers: { Cookie: user.cookie } })
    ).json()) as { liveBridge: boolean }
    expect(okCaps.liveBridge).toBe(true)

    // Missing ZIP returns 404 for authorized user when artifacts are not yet built
    expect(
      (
        await fetch(`${h.baseUrl}/bridge/botc-grimoire-bridge-extension.zip`, {
          headers: { Cookie: user.cookie },
        })
      ).status,
    ).toBe(404)

    // Write isolated temp fixtures so tests pass on fresh CI checkouts without browser-bridge/dist
    fs.writeFileSync(
      extensionZipPath,
      Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]),
    )
    const sampleScript = '// ==UserScript==\n// @name Test\n// ==/UserScript==\n'
    fs.writeFileSync(userscriptPath, sampleScript, 'utf8')

    const zipRes = await fetch(`${h.baseUrl}/bridge/botc-grimoire-bridge-extension.zip`, {
      headers: { Cookie: user.cookie },
    })
    expect(zipRes.status).toBe(200)
    expect(zipRes.headers.get('content-type')).toContain('application/zip')
    const zipBytes = new Uint8Array(await zipRes.arrayBuffer())
    expect(zipBytes[0]).toBe(0x50) // 'P'
    expect(zipBytes[1]).toBe(0x4b) // 'K'
    expect(zipBytes[2]).toBe(0x03)
    expect(zipBytes[3]).toBe(0x04)

    const usRes = await fetch(`${h.baseUrl}/bridge/botc-grimoire-bridge.user.js`, {
      headers: { Cookie: user.cookie },
    })
    expect(usRes.status).toBe(200)
    expect(await usRes.text()).toBe(sampleScript)
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })
})

describe('live-bridge HTTP + SSE relay lifecycle and security guards', () => {
  it('blocks unauthorized users (allowLiveBridge: false) with 403 on room creation and stream', async () => {
    const h = await createHarness()
    const deniedUser = await h.registerAndLogin('no_bridge', '普通玩家', 'member')
    const allowedUser = await h.registerAndLogin('ok_bridge', '核心说书人', 'core')

    await fetch(`${h.baseUrl}/api/admin/groups/core`, {
      method: 'PATCH',
      headers: {
        Origin: h.baseUrl,
        Cookie: h.adminCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ allowLiveBridge: true }),
    })

    // Unauthenticated rejected with 401
    const unauthRoom = await fetch(`${h.baseUrl}/api/live-bridge/rooms`, {
      method: 'POST',
      headers: { Origin: h.baseUrl, 'Content-Type': 'application/json' },
      body: JSON.stringify({ matchId: 'm-1' }),
    })
    expect(unauthRoom.status).toBe(401)

    // Bad Origin rejected with 403
    const badOrigin = await fetch(`${h.baseUrl}/api/live-bridge/rooms`, {
      method: 'POST',
      headers: {
        Origin: 'https://evil.example',
        Cookie: allowedUser.cookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ matchId: 'm-1' }),
    })
    expect(badOrigin.status).toBe(403)

    // Unauthorized group gets 403 on room creation
    const deniedCreate = await fetch(`${h.baseUrl}/api/live-bridge/rooms`, {
      method: 'POST',
      headers: {
        Origin: h.baseUrl,
        Cookie: deniedUser.cookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ matchId: 'm-1' }),
    })
    expect(deniedCreate.status).toBe(403)

    // Allowed user creates a room
    const okCreate = await fetch(`${h.baseUrl}/api/live-bridge/rooms`, {
      method: 'POST',
      headers: {
        Origin: h.baseUrl,
        Cookie: allowedUser.cookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ matchId: 'm-1' }),
    })
    expect(okCreate.status).toBe(201)
    const { roomId } = (await okCreate.json()) as { roomId: string }

    // Unauthorized user gets 403 on stream
    const deniedStream = await fetch(`${h.baseUrl}/api/live-bridge/rooms/${roomId}/stream`, {
      headers: { Cookie: deniedUser.cookie },
    })
    expect(deniedStream.status).toBe(403)

    // Revoking group permission also blocks owner from opening stream
    await fetch(`${h.baseUrl}/api/admin/groups/core`, {
      method: 'PATCH',
      headers: {
        Origin: h.baseUrl,
        Cookie: h.adminCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ allowLiveBridge: false }),
    })
    const revokedStream = await fetch(`${h.baseUrl}/api/live-bridge/rooms/${roomId}/stream`, {
      headers: { Cookie: allowedUser.cookie },
    })
    expect(revokedStream.status).toBe(403)
  })

  it('runs full lifecycle: create -> CORS & pair -> push & dedupe & 64kb bound -> SSE live & replay -> replace -> delete', async () => {
    const h = await createHarness()
    await fetch(`${h.baseUrl}/api/admin/groups/core`, {
      method: 'PATCH',
      headers: {
        Origin: h.baseUrl,
        Cookie: h.adminCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ allowLiveBridge: true }),
    })

    const owner = await h.registerAndLogin('st_main', '主说书人', 'core')
    const other = await h.registerAndLogin('st_other', '其他说书人', 'core')

    // 1. Create room
    const createRes = await fetch(`${h.baseUrl}/api/live-bridge/rooms`, {
      method: 'POST',
      headers: {
        Origin: h.baseUrl,
        Cookie: owner.cookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ matchId: 'match-42' }),
    })
    expect(createRes.status).toBe(201)
    const room1 = (await createRes.json()) as {
      roomId: string
      pairCode: string
      pairCodeExpiresAt: string
      matchId: string | null
    }
    expect(room1.roomId).toBeTruthy()
    expect(room1.pairCode).toMatch(/^\d{6}$/)
    expect(Date.parse(room1.pairCodeExpiresAt)).toBeGreaterThan(Date.now())
    expect(room1.matchId).toBe('match-42')

    // 2. Open SSE stream before pairing
    const sse1 = await openSse(`${h.baseUrl}/api/live-bridge/rooms/${room1.roomId}/stream`, {
      Cookie: owner.cookie,
    })
    expect(sse1.status).toBe(200)
    expect(sse1.headers['content-type']).toBe('text/event-stream')
    expect(sse1.headers['cache-control']).toBe('no-cache, no-transform')
    expect(sse1.headers['connection']).toBe('keep-alive')
    expect(sse1.headers['x-accel-buffering']).toBe('no')

    const initialFrames = await sse1.waitForCount(1)
    expect(initialFrames[0]).toEqual({
      id: undefined,
      event: 'connected',
      data: { roomId: room1.roomId, paired: false, lastSeq: 0 },
    })

    // 3. CORS preflight checks
    const okPreflight = await fetch(`${h.baseUrl}/api/live-bridge/pair`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://botcgrimoire.top' },
    })
    expect(okPreflight.status).toBe(204)
    expect(okPreflight.headers.get('access-control-allow-origin')).toBe('https://botcgrimoire.top')

    const localPreflight = await fetch(
      `${h.baseUrl}/api/live-bridge/rooms/${room1.roomId}/events`,
      {
        method: 'OPTIONS',
        headers: { Origin: 'http://localhost:5173' },
      },
    )
    expect(localPreflight.status).toBe(204)
    expect(localPreflight.headers.get('access-control-allow-origin')).toBe('http://localhost:5173')

    const badPreflight = await fetch(`${h.baseUrl}/api/live-bridge/pair`, {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.example' },
    })
    expect(badPreflight.status).toBe(403)
    expect(badPreflight.headers.get('access-control-allow-origin')).toBeNull()

    // 4. Pair room & single-use invalidation
    const pairRes = await fetch(`${h.baseUrl}/api/live-bridge/pair`, {
      method: 'POST',
      headers: {
        Origin: 'https://botcgrimoire.top',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        pairCode: room1.pairCode,
        sourceOrigin: 'https://botcgrimoire.top',
        grimoireVersion: '1.2.3',
      }),
    })
    expect(pairRes.status).toBe(200)
    expect(pairRes.headers.get('access-control-allow-origin')).toBe('https://botcgrimoire.top')
    const pairData = (await pairRes.json()) as {
      roomId: string
      publisherToken: string
      hostDisplayName: string
    }
    expect(pairData.roomId).toBe(room1.roomId)
    expect(pairData.publisherToken.length).toBeGreaterThanOrEqual(32)
    expect(pairData.hostDisplayName).toBe('主说书人')

    const afterPairFrames = await sse1.waitForCount(2)
    expect(afterPairFrames[1]!.event).toBe('paired')
    expect((afterPairFrames[1]!.data as { roomId: string; sourceOrigin: string }).roomId).toBe(
      room1.roomId,
    )
    expect(
      (afterPairFrames[1]!.data as { roomId: string; sourceOrigin: string }).sourceOrigin,
    ).toBe('https://botcgrimoire.top')

    // Reusing the same pairCode fails immediately (single-use)
    const replayPair = await fetch(`${h.baseUrl}/api/live-bridge/pair`, {
      method: 'POST',
      headers: {
        Origin: 'https://botcgrimoire.top',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ pairCode: room1.pairCode }),
    })
    expect(replayPair.status).toBe(401)

    // 5. Push events: auth check, validation, dedupe, 64kb bound
    const badToken = await fetch(`${h.baseUrl}/api/live-bridge/rooms/${room1.roomId}/events`, {
      method: 'POST',
      headers: {
        Origin: 'https://botcgrimoire.top',
        Authorization: 'Bearer wrong-token',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ events: [makeEvent(1)] }),
    })
    expect(badToken.status).toBe(401)

    const badShape = await fetch(`${h.baseUrl}/api/live-bridge/rooms/${room1.roomId}/events`, {
      method: 'POST',
      headers: {
        Origin: 'https://botcgrimoire.top',
        Authorization: `Bearer ${pairData.publisherToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        events: [{ seq: 1, sessionNonce: 'n', occurredAt: '2026-12-25T00:00:00Z', kind: 'unknown' }],
      }),
    })
    expect(badShape.status).toBe(400)

    const oversized = await fetch(`${h.baseUrl}/api/live-bridge/rooms/${room1.roomId}/events`, {
      method: 'POST',
      headers: {
        Origin: 'https://botcgrimoire.top',
        Authorization: `Bearer ${pairData.publisherToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        events: [
          {
            ...makeEvent(99, 'snapshot'),
            grimoireJson: 'x'.repeat(70 * 1024),
          },
        ],
      }),
    })
    expect(oversized.status).toBe(413)

    // Push seq 1, 2
    const push1 = await fetch(`${h.baseUrl}/api/live-bridge/rooms/${room1.roomId}/events`, {
      method: 'POST',
      headers: {
        Origin: 'https://botcgrimoire.top',
        Authorization: `Bearer ${pairData.publisherToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ events: [makeEvent(1), makeEvent(2)] }),
    })
    expect(push1.status).toBe(200)
    expect(await push1.json()).toEqual({ accepted: 2, lastSeq: 2 })

    // Push seq 2 (dup) and 3 (new)
    const push2 = await fetch(`${h.baseUrl}/api/live-bridge/rooms/${room1.roomId}/events`, {
      method: 'POST',
      headers: {
        Origin: 'https://botcgrimoire.top',
        Authorization: `Bearer ${pairData.publisherToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ events: [makeEvent(2), makeEvent(3)] }),
    })
    expect(push2.status).toBe(200)
    expect(await push2.json()).toEqual({ accepted: 1, lastSeq: 3 })

    // Live SSE received connected + paired + 3 unique bridge_events
    const liveFrames = await sse1.waitForCount(5)
    expect(liveFrames.slice(2).map((f) => ({ id: f.id, event: f.event, seq: (f.data as { seq: number }).seq }))).toEqual([
      { id: '1', event: 'bridge_event', seq: 1 },
      { id: '2', event: 'bridge_event', seq: 2 },
      { id: '3', event: 'bridge_event', seq: 3 },
    ])

    // 6. Replay with ?afterSeq=1
    const sseReplayQuery = await openSse(
      `${h.baseUrl}/api/live-bridge/rooms/${room1.roomId}/stream?afterSeq=1`,
      { Cookie: owner.cookie },
    )
    const qFrames = await sseReplayQuery.waitForCount(3)
    expect(qFrames[0]).toEqual({
      id: undefined,
      event: 'connected',
      data: { roomId: room1.roomId, paired: true, lastSeq: 3 },
    })
    expect(qFrames.slice(1).map((f) => f.id)).toEqual(['2', '3'])
    sseReplayQuery.close()

    // 7. Replay with Last-Event-ID: 2 (even if query has ?afterSeq=0)
    const sseReplayHeader = await openSse(
      `${h.baseUrl}/api/live-bridge/rooms/${room1.roomId}/stream?afterSeq=0`,
      { Cookie: owner.cookie, 'Last-Event-ID': '2' },
    )
    const hFrames = await sseReplayHeader.waitForCount(2)
    expect(hFrames[0]!.event).toBe('connected')
    expect(hFrames[1]!.id).toBe('3')
    sseReplayHeader.close()

    // 8. Creating a second room for the same user closes the first room with event: closed
    const createRes2 = await fetch(`${h.baseUrl}/api/live-bridge/rooms`, {
      method: 'POST',
      headers: {
        Origin: h.baseUrl,
        Cookie: owner.cookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ matchId: 'match-43' }),
    })
    expect(createRes2.status).toBe(201)
    const room2 = (await createRes2.json()) as { roomId: string }
    expect(room2.roomId).not.toBe(room1.roomId)

    const closedFrames1 = await sse1.waitForCount(6)
    expect(closedFrames1[5]).toEqual({
      id: undefined,
      event: 'closed',
      data: { reason: 'replaced_by_new_room' },
    })
    await sse1.ended

    // 9. Non-owner cannot delete room2; owner delete sends event: closed
    const sse2 = await openSse(`${h.baseUrl}/api/live-bridge/rooms/${room2.roomId}/stream`, {
      Cookie: owner.cookie,
    })
    await sse2.waitForCount(1)

    const otherDel = await fetch(`${h.baseUrl}/api/live-bridge/rooms/${room2.roomId}`, {
      method: 'DELETE',
      headers: { Origin: h.baseUrl, Cookie: other.cookie },
    })
    expect(otherDel.status).toBe(403)

    const ownerDel = await fetch(`${h.baseUrl}/api/live-bridge/rooms/${room2.roomId}`, {
      method: 'DELETE',
      headers: { Origin: h.baseUrl, Cookie: owner.cookie },
    })
    expect(ownerDel.status).toBe(200)
    expect(await ownerDel.json()).toEqual({ ok: true })

    const closedFrames2 = await sse2.waitForCount(2)
    expect(closedFrames2[1]).toEqual({
      id: undefined,
      event: 'closed',
      data: { reason: 'deleted_by_owner' },
    })
    await sse2.ended
  })

  it('rate-limits wrong pair codes at 15 attempts per 15 minutes', async () => {
    const h = await createHarness()

    for (let i = 0; i < 15; i++) {
      const res = await fetch(`${h.baseUrl}/api/live-bridge/pair`, {
        method: 'POST',
        headers: {
          Origin: 'https://botcgrimoire.top',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ pairCode: '999999' }),
      })
      expect(res.status).toBe(401)
    }

    const blocked = await fetch(`${h.baseUrl}/api/live-bridge/pair`, {
      method: 'POST',
      headers: {
        Origin: 'https://botcgrimoire.top',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ pairCode: '999999' }),
    })
    expect(blocked.status).toBe(429)
    expect(Number(blocked.headers.get('retry-after'))).toBeGreaterThan(0)
  })

  it('sets Access-Control-Allow-Private-Network on allowed PNA preflight and serves userscript route', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'botc-bridge-us-'))
    const userscriptPath = path.join(tmpDir, 'botc-grimoire-bridge.user.js')

    try {
      const h = await createHarness({ userscriptPath })

      // Allowed origin with PNA preflight header receives Access-Control-Allow-Private-Network: true
      const pnaPairRes = await fetch(`${h.baseUrl}/api/live-bridge/pair`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://botcgrimoire.top',
          'Access-Control-Request-Private-Network': 'true',
        },
      })
      expect(pnaPairRes.status).toBe(204)
      expect(pnaPairRes.headers.get('access-control-allow-origin')).toBe(
        'https://botcgrimoire.top',
      )
      expect(pnaPairRes.headers.get('access-control-allow-private-network')).toBe('true')

      const pnaEventsRes = await fetch(`${h.baseUrl}/api/live-bridge/rooms/lbr_test/events`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://botcgrimoire.top',
          'Access-Control-Request-Private-Network': 'true',
        },
      })
      expect(pnaEventsRes.status).toBe(204)
      expect(pnaEventsRes.headers.get('access-control-allow-private-network')).toBe('true')

      // Disallowed origin with PNA header is rejected with 403 and no PNA header
      const badPnaRes = await fetch(`${h.baseUrl}/api/live-bridge/pair`, {
        method: 'OPTIONS',
        headers: {
          Origin: 'https://evil.example',
          'Access-Control-Request-Private-Network': 'true',
        },
      })
      expect(badPnaRes.status).toBe(403)
      expect(badPnaRes.headers.get('access-control-allow-private-network')).toBeNull()

      // Anonymous userscript request is rejected with 401
      const anonMissingRes = await fetch(`${h.baseUrl}/bridge/botc-grimoire-bridge.user.js`)
      expect(anonMissingRes.status).toBe(401)

      // Enable experimental feature on core and register an authorized user
      await fetch(`${h.baseUrl}/api/admin/groups/core`, {
        method: 'PATCH',
        headers: {
          Origin: h.baseUrl,
          Cookie: h.adminCookie,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ experimentalFeatures: ['grimoire_live_bridge'] }),
      })
      const okUser = await h.registerAndLogin('us_dl_user', '脚本测试', 'core')

      // Missing userscript returns 404 JSON for authorized user
      const missingRes = await fetch(`${h.baseUrl}/bridge/botc-grimoire-bridge.user.js`, {
        headers: { Cookie: okUser.cookie },
      })
      expect(missingRes.status).toBe(404)
      expect(missingRes.headers.get('x-content-type-options')).toBe('nosniff')
      expect(await missingRes.json()).toEqual({ error: 'Userscript not built yet' })

      // Present userscript returns 200 JS with private, no-store headers
      const sampleScript = '// ==UserScript==\n// @name Test\n// ==/UserScript==\nconsole.log(1);\n'
      fs.writeFileSync(userscriptPath, sampleScript, 'utf8')
      const okRes = await fetch(`${h.baseUrl}/bridge/botc-grimoire-bridge.user.js`, {
        headers: { Cookie: okUser.cookie },
      })
      expect(okRes.status).toBe(200)
      expect(okRes.headers.get('content-type')).toBe('application/javascript; charset=utf-8')
      expect(okRes.headers.get('cache-control')).toBe('private, no-store')
      expect(okRes.headers.get('x-content-type-options')).toBe('nosniff')
      expect(await okRes.text()).toBe(sampleScript)
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })
})

describe('live-bridge store bounds and TTLs', () => {
  it('enforces max rooms, ring buffer size with evicted-seq dedupe, pair/idle/max-age TTLs, and shutdown', () => {
    let nowMs = Date.parse('2026-12-25T08:00:00.000Z')
    const store = createLiveBridgeStore({
      maxRooms: 2,
      maxEventsPerRoom: 3,
      pairCodeTtlMs: 10 * 60 * 1000,
      idleTtlMs: 30 * 60 * 1000,
      maxRoomAgeMs: 8 * 60 * 60 * 1000,
      cleanupIntervalMs: 0,
      now: () => nowMs,
    })

    const r1 = store.createRoom({ ownerUserId: 'u1', hostDisplayName: 'U1', matchId: null })
    const r2 = store.createRoom({ ownerUserId: 'u2', hostDisplayName: 'U2', matchId: null })
    expect(r1.ok).toBe(true)
    expect(r2.ok).toBe(true)

    // Max 2 rooms globally -> 3rd user rejected
    const r3 = store.createRoom({ ownerUserId: 'u3', hostDisplayName: 'U3', matchId: null })
    expect(r3.ok).toBe(false)
    if (!r3.ok) expect(r3.status).toBe(503)

    // Pair r1 and test ring buffer (max 3 events) + evicted seq dedupe
    if (!r1.ok || !r2.ok) throw new Error('unreachable')
    const paired = store.pairRoom({
      pairCode: r1.pairCode,
      sourceOrigin: 'https://botcgrimoire.top',
      grimoireVersion: null,
    })
    expect(paired.ok).toBe(true)
    if (!paired.ok) throw new Error('unreachable')

    const push1 = store.pushEvents({
      roomId: r1.roomId,
      publisherToken: paired.publisherToken,
      events: [makeEvent(1), makeEvent(2), makeEvent(3), makeEvent(4)],
    })
    expect(push1).toEqual({ ok: true, accepted: 4, lastSeq: 4 })

    // Re-pushing evicted seq 1 is still deduplicated
    const pushDup = store.pushEvents({
      roomId: r1.roomId,
      publisherToken: paired.publisherToken,
      events: [makeEvent(1), makeEvent(4)],
    })
    expect(pushDup).toEqual({ ok: true, accepted: 0, lastSeq: 4 })

    const sub = store.subscribe({
      roomId: r1.roomId,
      ownerUserId: 'u1',
      afterSeq: 0,
      listener: () => {},
    })
    expect(sub.ok).toBe(true)
    if (sub.ok) {
      expect(sub.replayEvents.map((e) => e.seq)).toEqual([2, 3, 4])
      sub.unsubscribe()
    }

    // Pair code expires after 10m for r2
    nowMs += 10 * 60 * 1000
    const expiredPair = store.pairRoom({
      pairCode: r2.pairCode,
      sourceOrigin: 'https://botcgrimoire.top',
      grimoireVersion: null,
    })
    expect(expiredPair.ok).toBe(false)

    // Idle timeout closes r2 at 30m, while pushing on r1 keeps r1 alive
    nowMs += 15 * 60 * 1000 // +25m total
    expect(
      store.pushEvents({
        roomId: r1.roomId,
        publisherToken: paired.publisherToken,
        events: [makeEvent(5)],
      }),
    ).toEqual({ ok: true, accepted: 1, lastSeq: 5 })

    nowMs += 10 * 60 * 1000 // +35m total (r2 idle for 35m -> closed; r1 idle for 10m -> alive)
    expect(store.cleanupExpired()).toBe(1)
    expect(store.getActiveRoomCount()).toBe(1)

    // Shutdown closes remaining room and notifies listener
    const closedReasons: string[] = []
    const sub2 = store.subscribe({
      roomId: r1.roomId,
      ownerUserId: 'u1',
      afterSeq: 5,
      listener: (msg) => {
        if (msg.event === 'closed') closedReasons.push(msg.data.reason)
      },
    })
    expect(sub2.ok).toBe(true)

    store.shutdown()
    expect(closedReasons).toEqual(['server_shutdown'])
    expect(store.getActiveRoomCount()).toBe(0)
  })

  it('accepts roster_sync events in store validation and pushEvents', () => {
    const store = createLiveBridgeStore({ cleanupIntervalMs: 0 })
    const created = store.createRoom({
      ownerUserId: 'u-roster',
      hostDisplayName: 'ST',
      matchId: null,
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const paired = store.pairRoom({
      pairCode: created.pairCode,
      sourceOrigin: 'https://botcgrimoire.top',
      grimoireVersion: '0.3.0',
    })
    expect(paired.ok).toBe(true)
    if (!paired.ok) return

    const rosterEvent: GrimoireBridgeEvent = {
      seq: 1,
      sessionNonce: 'sess-roster',
      occurredAt: '2026-12-26T00:00:00.000Z',
      kind: 'roster_sync',
      reason: 'seat_swap',
      swapIndices: [0, 1],
      seats: [
        {
          seatIndex: 0,
          grimoirePlayerId: 'gp-2',
          playerName: 'Bob',
          roleId: 'empath',
          isDead: false,
          isSeated: true,
        },
        {
          seatIndex: 1,
          grimoirePlayerId: 'gp-1',
          playerName: 'Alice',
          roleId: 'chef',
          isDead: false,
          isSeated: true,
        },
      ],
    }

    const pushed = store.pushEvents({
      roomId: created.roomId,
      publisherToken: paired.publisherToken,
      events: [rosterEvent],
    })
    expect(pushed).toEqual({ ok: true, accepted: 1, lastSeq: 1 })
    store.shutdown()
  })

  it('defaults idle TTL to 3 hours and supports touchRoom while enforcing the 8-hour maxRoomAgeMs cap', () => {
    expect(DEFAULT_IDLE_TTL_MS).toBe(3 * 60 * 60 * 1000)
    expect(DEFAULT_MAX_ROOM_AGE_MS).toBe(8 * 60 * 60 * 1000)

    let nowMs = Date.parse('2026-12-28T08:00:00.000Z')
    const store = createLiveBridgeStore({
      cleanupIntervalMs: 0,
      now: () => nowMs,
    })

    const rIdle = store.createRoom({
      ownerUserId: 'u-idle',
      hostDisplayName: 'Idle ST',
      matchId: null,
    })
    const rTouched = store.createRoom({
      ownerUserId: 'u-touch',
      hostDisplayName: 'Active ST',
      matchId: null,
    })
    expect(rIdle.ok).toBe(true)
    expect(rTouched.ok).toBe(true)
    if (!rIdle.ok || !rTouched.ok) throw new Error('unreachable')

    expect(store.touchRoom('lbr_nonexistent')).toBe(false)

    // Still alive well past old 30m idle limit (at 2h59m)
    nowMs += 2 * 60 * 60 * 1000 + 59 * 60 * 1000
    expect(store.cleanupExpired()).toBe(0)
    expect(store.getActiveRoomCount()).toBe(2)

    // Touch active room before 3h mark
    expect(store.touchRoom(rTouched.roomId)).toBe(true)

    // At 3h01m, untouched room expires from idle_timeout while touched room remains alive
    nowMs += 2 * 60 * 1000
    expect(store.cleanupExpired()).toBe(1)
    expect(store.getActiveRoomCount()).toBe(1)

    // Periodic touches keep room alive past 5h and 7h (well over 3h idle TTL)
    nowMs += 2 * 60 * 60 * 1000 // ~5h01m
    expect(store.touchRoom(rTouched.roomId)).toBe(true)
    expect(store.cleanupExpired()).toBe(0)

    nowMs += 2 * 60 * 60 * 1000 // ~7h01m
    expect(store.touchRoom(rTouched.roomId)).toBe(true)
    expect(store.cleanupExpired()).toBe(0)

    // Subscribe to observe max_age_exceeded closure at 8h hard cap
    const closedReasons: string[] = []
    const sub = store.subscribe({
      roomId: rTouched.roomId,
      ownerUserId: 'u-touch',
      afterSeq: 0,
      listener: (msg) => {
        if (msg.event === 'closed') closedReasons.push(msg.data.reason)
      },
    })
    expect(sub.ok).toBe(true)

    nowMs += 60 * 60 * 1000 // ~8h01m >= 8h hard cap
    expect(store.touchRoom(rTouched.roomId)).toBe(false)
    expect(closedReasons).toEqual(['max_age_exceeded'])
    expect(store.getActiveRoomCount()).toBe(0)

    store.shutdown()
  })

  it('invokes touchRoom on SSE heartbeat frames while connected and still closes on maxRoomAgeMs', async () => {
    let nowMs = Date.parse('2026-12-28T09:00:00.000Z')
    const store = createLiveBridgeStore({
      idleTtlMs: 60_000,
      maxRoomAgeMs: 180_000,
      cleanupIntervalMs: 0,
      now: () => nowMs,
    })
    const h = await createHarness({
      store,
      heartbeatIntervalMs: 25,
    })

    await fetch(`${h.baseUrl}/api/admin/groups/core`, {
      method: 'PATCH',
      headers: {
        Origin: h.baseUrl,
        Cookie: h.adminCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ allowLiveBridge: true }),
    })
    const owner = await h.registerAndLogin('st_hb', '心跳说书人', 'core')

    const createRes = await fetch(`${h.baseUrl}/api/live-bridge/rooms`, {
      method: 'POST',
      headers: {
        Origin: h.baseUrl,
        Cookie: owner.cookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ matchId: 'match-hb' }),
    })
    expect(createRes.status).toBe(201)
    const { roomId } = (await createRes.json()) as { roomId: string }

    const sse = await openSse(`${h.baseUrl}/api/live-bridge/rooms/${roomId}/stream`, {
      Cookie: owner.cookie,
    })
    await sse.waitForCount(1)

    // Advance 40s (under 60s idle TTL) and let heartbeat touch the room
    nowMs += 40_000
    await new Promise((resolve) => setTimeout(resolve, 75))

    // Advance another 40s (80s total > 60s idle TTL, but only 40s since heartbeat touch)
    nowMs += 40_000
    expect(store.cleanupExpired()).toBe(0)
    expect(store.getActiveRoomCount()).toBe(1)

    // Advance past 180s maxRoomAgeMs -> next heartbeat enforces hard cap and emits closed frame
    nowMs += 110_000
    const frames = await sse.waitForCount(2)
    expect(frames[1]).toEqual({
      id: undefined,
      event: 'closed',
      data: { reason: 'max_age_exceeded' },
    })
    await sse.ended
    expect(store.getActiveRoomCount()).toBe(0)
  })
})
