import express from 'express'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createLoginRateLimiter,
  hashAdminPassword,
  hashSessionToken,
  isAllowedWriteOrigin,
  resolveCookieSecure,
  SESSION_COOKIE_NAME,
  verifyAdminPassword,
} from './auth.ts'
import { createAnnouncementStore, openAnnouncementDb } from './db.ts'
import { createAnnouncementRouter } from './router.ts'
import {
  validateAnnouncementInput,
  validateTiptapDoc,
  type AnnouncementInput,
} from './schema.ts'
import {
  isSafeUploadFilename,
  MAX_UPLOAD_BYTES,
  saveUploadedImage,
  validateAndDetectUpload,
} from './uploads.ts'

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
])
const JPEG_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
const WEBP_BYTES = Buffer.from('RIFF1234WEBP', 'ascii')
const GIF_BYTES = Buffer.from('GIF89a\x01\x00', 'binary')

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

function makeInput(overrides?: Partial<AnnouncementInput>): AnnouncementInput {
  return {
    title: '版本更新 v1.4.0',
    kind: 'changelog',
    version: 'v1.4.0',
    showBanner: false,
    pinned: false,
    status: 'published',
    startsAt: null,
    endsAt: null,
    body: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [{ type: 'text', text: '新增公告系统支持。' }],
        },
      ],
    },
    ...overrides,
  }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  }
})

describe('announcements schema & Tiptap JSON allowlist validation', () => {
  it('accepts valid doc with headings, bold, http(s) link, lists, and /uploads image', () => {
    const doc = {
      type: 'doc',
      content: [
        {
          type: 'heading',
          attrs: { level: 2 },
          content: [{ type: 'text', text: '重点更新' }],
        },
        {
          type: 'bulletList',
          content: [
            {
              type: 'listItem',
              content: [
                {
                  type: 'paragraph',
                  content: [
                    { type: 'text', text: '加粗内容', marks: [{ type: 'bold' }] },
                    { type: 'hardBreak' },
                    {
                      type: 'text',
                      text: '文档链接',
                      marks: [
                        {
                          type: 'link',
                          attrs: {
                            href: 'https://example.com/docs',
                            target: '_blank',
                          },
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: 'image',
          attrs: {
            src: '/uploads/11111111-2222-3333-4444-555555555555.png',
            alt: '演示截图',
            title: null,
          },
        },
      ],
    }

    const res = validateTiptapDoc(doc)
    expect(res.ok).toBe(true)
    if (res.ok) {
      const linkParagraph = res.value.content?.[1]?.content?.[0]?.content?.[0]
      const linkMark = linkParagraph?.content?.[2]?.marks?.[0]
      expect(linkMark).toEqual({
        type: 'link',
        attrs: { href: 'https://example.com/docs' },
      })
      const imgNode = res.value.content?.[2]
      expect(imgNode?.attrs).toEqual({
        src: '/uploads/11111111-2222-3333-4444-555555555555.png',
        alt: '演示截图',
      })
    }
  })

  it('rejects unknown nodes, marks, javascript links, external images, and oversized body', () => {
    expect(
      validateTiptapDoc({
        type: 'doc',
        content: [{ type: 'rawHtml', content: [] }],
      }).ok,
    ).toBe(false)

    expect(
      validateTiptapDoc({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'x', marks: [{ type: 'italic' }] }],
          },
        ],
      }).ok,
    ).toBe(false)

    expect(
      validateTiptapDoc({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [
              {
                type: 'text',
                text: 'xss',
                marks: [
                  { type: 'link', attrs: { href: 'javascript:alert(1)' } },
                ],
              },
            ],
          },
        ],
      }).ok,
    ).toBe(false)

    expect(
      validateTiptapDoc({
        type: 'doc',
        content: [
          {
            type: 'image',
            attrs: { src: 'https://evil.example/a.png' },
          },
        ],
      }).ok,
    ).toBe(false)

    expect(
      validateTiptapDoc({
        type: 'doc',
        content: [
          {
            type: 'image',
            attrs: { src: 'data:image/png;base64,AAAA' },
          },
        ],
      }).ok,
    ).toBe(false)

    expect(
      validateTiptapDoc({
        type: 'doc',
        content: [
          {
            type: 'paragraph',
            content: [{ type: 'text', text: 'a'.repeat(210 * 1024) }],
          },
        ],
      }).ok,
    ).toBe(false)
  })

  it('validates title length and time window ordering', () => {
    expect(
      validateAnnouncementInput(
        makeInput({ title: 'a'.repeat(121) }),
      ).ok,
    ).toBe(false)

    expect(
      validateAnnouncementInput(
        makeInput({
          startsAt: '2026-12-08T10:00:00.000Z',
          endsAt: '2026-12-08T09:00:00.000Z',
        }),
      ).ok,
    ).toBe(false)

    expect(
      validateAnnouncementInput(
        makeInput({
          startsAt: '2026-12-08T09:00:00.000Z',
          endsAt: '2026-12-08T10:00:00.000Z',
        }),
      ).ok,
    ).toBe(true)
  })
})

describe('node:sqlite announcement store & public time-window filtering', () => {
  it('supports CRUD, pinned ordering, and filters draft/scheduled/expired records from public list', () => {
    const db = openAnnouncementDb(':memory:')
    const store = createAnnouncementStore(db)
    try {
      const now = '2026-12-07T12:00:00.000Z'

      const draftItem = store.create(
        makeInput({ title: '草稿公告', status: 'draft' }),
        '2026-12-07T10:00:00.000Z',
      )
      const scheduledItem = store.create(
        makeInput({
          title: '未生效公告',
          startsAt: '2026-12-07T13:00:00.000Z',
        }),
        '2026-12-07T10:01:00.000Z',
      )
      const expiredItem = store.create(
        makeInput({
          title: '已过期公告',
          endsAt: '2026-12-07T11:59:59.000Z',
        }),
        '2026-12-07T10:02:00.000Z',
      )
      const activeNormal = store.create(
        makeInput({
          title: '普通更新',
          startsAt: '2026-12-07T11:00:00.000Z',
          endsAt: '2026-12-07T15:00:00.000Z',
        }),
        '2026-12-07T10:03:00.000Z',
      )
      const activePinned = store.create(
        makeInput({
          title: '置顶维护',
          kind: 'maintenance',
          pinned: true,
          showBanner: true,
        }),
        '2026-12-07T09:00:00.000Z',
      )

      expect(store.listAll().map((a) => a.id)).toContain(draftItem.id)
      expect(store.listAll()).toHaveLength(5)

      const publicList = store.listPublic(now)
      expect(publicList.map((a) => a.title)).toEqual(['置顶维护', '普通更新'])
      expect(publicList.find((a) => a.id === scheduledItem.id)).toBeUndefined()
      expect(publicList.find((a) => a.id === expiredItem.id)).toBeUndefined()

      const updated = store.update(
        activeNormal.id,
        makeInput({ title: '普通更新（已修订）', pinned: false }),
        '2026-12-07T12:05:00.000Z',
      )
      expect(updated?.title).toBe('普通更新（已修订）')
      expect(store.getById(activePinned.id)?.showBanner).toBe(true)

      expect(store.remove(draftItem.id)).toBe(true)
      expect(store.remove('missing-id')).toBe(false)
      expect(store.listAll()).toHaveLength(4)
    } finally {
      store.close()
    }
  })

  it('expires sessions deterministically based on timestamp', () => {
    const db = openAnnouncementDb(':memory:')
    const store = createAnnouncementStore(db)
    try {
      const tokenHash = hashSessionToken('secret-token')
      store.createSession(
        tokenHash,
        '2026-12-07T12:00:00.000Z',
        '2026-12-07T10:00:00.000Z',
      )
      expect(
        store.findValidSession(tokenHash, '2026-12-07T11:59:59.000Z'),
      ).toBe(true)
      expect(
        store.findValidSession(tokenHash, '2026-12-07T12:00:00.000Z'),
      ).toBe(false)
    } finally {
      store.close()
    }
  })
})

describe('auth security primitives (scrypt, rate limit, origin CSRF)', () => {
  it('hashes and verifies passwords with scrypt timingSafeEqual', () => {
    const hash = hashAdminPassword('StrongPass!2026')
    expect(hash.startsWith('scrypt$16384$8$1$')).toBe(true)
    expect(verifyAdminPassword('StrongPass!2026', hash)).toBe(true)
    expect(verifyAdminPassword('WrongPass!2026', hash)).toBe(false)
    expect(verifyAdminPassword('StrongPass!2026', 'malformed-hash')).toBe(false)
    expect(verifyAdminPassword('', hash)).toBe(false)
  })

  it('enforces sliding-window login rate limits and resets on success', () => {
    const limiter = createLoginRateLimiter({
      windowMs: 60_000,
      maxAttempts: 5,
    })
    const ip = '203.0.113.10'
    const base = 1_700_000_000_000

    for (let i = 0; i < 5; i += 1) {
      expect(limiter.check(ip, base + i * 1000).allowed).toBe(true)
      limiter.recordFailure(ip, base + i * 1000)
    }

    const blocked = limiter.check(ip, base + 10_000)
    expect(blocked.allowed).toBe(false)
    expect(blocked.retryAfterSec).toBeGreaterThan(0)

    // Window elapsed
    expect(limiter.check(ip, base + 61_000).allowed).toBe(true)

    limiter.recordFailure(ip, base + 70_000)
    limiter.reset(ip)
    expect(limiter.check(ip, base + 71_000).allowed).toBe(true)
  })

  it('validates write Origins against Host header or configured allowlist', () => {
    expect(
      isAllowedWriteOrigin('https://botc.example.com', 'botc.example.com'),
    ).toBe(true)
    expect(
      isAllowedWriteOrigin('http://localhost:3000', 'localhost:3000'),
    ).toBe(true)
    expect(
      isAllowedWriteOrigin('https://evil.example', 'botc.example.com'),
    ).toBe(false)
    expect(isAllowedWriteOrigin(undefined, 'botc.example.com')).toBe(false)
    expect(
      isAllowedWriteOrigin('https://admin.example.com', 'internal:3000', [
        'https://admin.example.com',
      ]),
    ).toBe(true)
  })
})

describe('upload magic-byte & filename validation', () => {
  it('accepts raster image formats and rejects SVG, HTML, oversized payloads, and traversal names', () => {
    expect(validateAndDetectUpload(PNG_BYTES)).toEqual({
      ok: true,
      mime: 'image/png',
      ext: '.png',
    })
    expect(validateAndDetectUpload(JPEG_BYTES)).toEqual({
      ok: true,
      mime: 'image/jpeg',
      ext: '.jpg',
    })
    expect(validateAndDetectUpload(WEBP_BYTES)).toEqual({
      ok: true,
      mime: 'image/webp',
      ext: '.webp',
    })
    expect(validateAndDetectUpload(GIF_BYTES)).toEqual({
      ok: true,
      mime: 'image/gif',
      ext: '.gif',
    })

    const svgBytes = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      'utf8',
    )
    expect(validateAndDetectUpload(svgBytes).ok).toBe(false)

    const htmlBytes = Buffer.from('<!DOCTYPE html><html></html>', 'utf8')
    expect(validateAndDetectUpload(htmlBytes).ok).toBe(false)

    const oversized = new Uint8Array(MAX_UPLOAD_BYTES + 1)
    expect(validateAndDetectUpload(oversized).ok).toBe(false)

    expect(
      isSafeUploadFilename('11111111-2222-3333-4444-555555555555.png'),
    ).toBe(true)
    expect(isSafeUploadFilename('../secret.png')).toBe(false)
    expect(isSafeUploadFilename('a/b.png')).toBe(false)
    expect(isSafeUploadFilename('bad.svg')).toBe(false)

    const uploadDir = makeTempDir('botc-upload-test-')
    const saved = saveUploadedImage(uploadDir, PNG_BYTES)
    expect(saved.ok).toBe(true)
    if (saved.ok) {
      expect(saved.value.url.startsWith('/uploads/')).toBe(true)
      expect(fs.existsSync(path.join(uploadDir, saved.value.filename))).toBe(true)
    }
  })
})

describe('announcement HTTP router end-to-end', () => {
  it('handles auth cookies, CSRF origin guard, CRUD, uploads, and logout session invalidation', async () => {
    const dataDir = makeTempDir('botc-router-test-')
    const uploadsDir = path.join(dataDir, 'uploads')
    const db = openAnnouncementDb(path.join(dataDir, 'test.sqlite'))
    const store = createAnnouncementStore(db)
    const password = 'RouterSecret!2026'
    const app = express()
    app.use(
      createAnnouncementRouter({
        store,
        uploadsDir,
        adminPasswordHash: hashAdminPassword(password),
        isProd: false,
        siteInfo: {
          icpBeian: '粤ICP备2026000001号',
          mpsBeian: '粤公网安备44010002000001号',
          mpsBeianCode: '44010002000001',
        },
      }),
    )

    const server = http.createServer(app)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const addr = server.address()
    if (!addr || typeof addr === 'string') {
      throw new Error('Unexpected server address')
    }
    const baseUrl = `http://127.0.0.1:${addr.port}`

    try {
      const publicInit = await fetch(`${baseUrl}/api/announcements`)
      expect(publicInit.status).toBe(200)
      expect(await publicInit.json()).toEqual({
        available: true,
        announcements: [],
        siteInfo: {
          icpBeian: '粤ICP备2026000001号',
          mpsBeian: '粤公网安备44010002000001号',
          mpsBeianCode: '44010002000001',
        },
      })

      // Missing Origin rejected on login
      const noOriginRes = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      })
      expect(noOriginRes.status).toBe(403)

      // Wrong password rejected with 401
      const wrongRes = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
        },
        body: JSON.stringify({ password: 'wrong-password' }),
      })
      expect(wrongRes.status).toBe(401)

      // Successful login returns HttpOnly + SameSite=Strict cookie
      const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
        },
        body: JSON.stringify({ password }),
      })
      expect(loginRes.status).toBe(200)
      const setCookie = loginRes.headers.get('set-cookie') ?? ''
      expect(setCookie).toContain(`${SESSION_COOKIE_NAME}=`)
      expect(setCookie).toContain('HttpOnly')
      expect(setCookie).toContain('SameSite=Strict')
      const cookiePair = setCookie.split(';')[0] ?? ''

      // Session probe authenticated
      const sessionRes = await fetch(`${baseUrl}/api/admin/session`, {
        headers: { Cookie: cookiePair },
      })
      expect(await sessionRes.json()).toEqual({
        available: true,
        configured: true,
        authenticated: true,
      })

      // Upload image
      const uploadRes = await fetch(`${baseUrl}/api/admin/uploads`, {
        method: 'POST',
        headers: {
          Origin: baseUrl,
          Cookie: cookiePair,
          'Content-Type': 'image/png',
        },
        body: PNG_BYTES,
      })
      expect(uploadRes.status).toBe(201)
      const uploaded = (await uploadRes.json()) as { url: string }
      expect(uploaded.url).toMatch(/^\/uploads\/[a-f0-9-]+\.png$/)

      // Fetch uploaded image with security headers
      const imgFetch = await fetch(`${baseUrl}${uploaded.url}`)
      expect(imgFetch.status).toBe(200)
      expect(imgFetch.headers.get('x-content-type-options')).toBe('nosniff')
      expect(imgFetch.headers.get('content-security-policy')).toContain('sandbox')

      // Create published announcement referencing uploaded image
      const createRes = await fetch(`${baseUrl}/api/admin/announcements`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Cookie: cookiePair,
        },
        body: JSON.stringify(
          makeInput({
            title: '服务器维护通知',
            kind: 'maintenance',
            showBanner: true,
            pinned: true,
            body: {
              type: 'doc',
              content: [
                {
                  type: 'paragraph',
                  content: [{ type: 'text', text: '今晚 23:00 进行例行维护。' }],
                },
                {
                  type: 'image',
                  attrs: { src: uploaded.url },
                },
              ],
            },
          }),
        ),
      })
      expect(createRes.status).toBe(201)
      const created = (await createRes.json()) as {
        announcement: { id: string }
      }

      // Public feed sees created announcement
      const publicAfter = await fetch(`${baseUrl}/api/announcements`)
      const publicData = (await publicAfter.json()) as {
        available: boolean
        announcements: { id: string; title: string }[]
      }
      expect(publicData.announcements).toHaveLength(1)
      expect(publicData.announcements[0]?.id).toBe(created.announcement.id)

      // Logout invalidates session
      const logoutRes = await fetch(`${baseUrl}/api/admin/logout`, {
        method: 'POST',
        headers: { Origin: baseUrl, Cookie: cookiePair },
      })
      expect(logoutRes.status).toBe(200)

      // Old cookie rejected with 401
      const postAfterLogout = await fetch(`${baseUrl}/api/admin/announcements`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
          Cookie: cookiePair,
        },
        body: JSON.stringify(makeInput({ title: '未授权写入' })),
      })
      expect(postAfterLogout.status).toBe(401)
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
      store.close()
    }
  })

  it('resolves COOKIE_SECURE override cleanly and defaults to isProd', () => {
    expect(resolveCookieSecure(undefined, true)).toBe(true)
    expect(resolveCookieSecure(undefined, false)).toBe(false)
    expect(resolveCookieSecure('false', true)).toBe(false)
    expect(resolveCookieSecure('0', true)).toBe(false)
    expect(resolveCookieSecure('true', false)).toBe(true)
    expect(resolveCookieSecure('1', false)).toBe(true)
  })
})
