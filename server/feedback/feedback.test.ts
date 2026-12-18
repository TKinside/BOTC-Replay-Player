import express from 'express'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { hashAdminPassword, SESSION_COOKIE_NAME } from '../announcements/auth.ts'
import { createAnnouncementStore, openAnnouncementDb } from '../announcements/db.ts'
import { createAnnouncementRouter } from '../announcements/router.ts'
import { createFeedbackStore, initFeedbackSchema } from './db.ts'
import { createFeedbackRouter } from './router.ts'
import { validateAdminFeedbackPatch, validateFeedbackSubmission } from './schema.ts'

const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
])
const PNG_DATA_URL = `data:image/png;base64,${PNG_BYTES.toString('base64')}`

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
  }
})

async function createTestServer(maxSubmits = 5) {
  const db = openAnnouncementDb(':memory:')
  initFeedbackSchema(db)
  const annStore = createAnnouncementStore(db)
  const fbStore = createFeedbackStore(db)
  const uploadsDir = makeTempDir('botc-ann-up-')
  const fbRoot = makeTempDir('botc-fb-up-')
  const fbUploadsDir = path.join(fbRoot, '.dot-data', 'feedback-uploads')
  fs.mkdirSync(fbUploadsDir, { recursive: true })
  const pwdHash = hashAdminPassword('secret-admin-pass')

  const app = express()
  app.use(
    createAnnouncementRouter({
      store: annStore,
      uploadsDir,
      adminPasswordHash: pwdHash,
      isProd: false,
      cookieSecure: false,
    }),
  )
  app.use(
    createFeedbackRouter({
      store: fbStore,
      sessionStore: annStore,
      feedbackUploadsDir: fbUploadsDir,
      submitRateLimiter: {
        ...(() => {
          let hits = 0
          return {
            check: () =>
              hits < maxSubmits
                ? { allowed: true, retryAfterSec: 0 }
                : { allowed: false, retryAfterSec: 60 },
            recordFailure: () => {
              hits += 1
            },
            reset: () => {
              hits = 0
            },
          }
        })(),
      },
    }),
  )

  const server = http.createServer(app)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address() as { port: number }
  const origin = `http://127.0.0.1:${addr.port}`

  return {
    origin,
    fbUploadsDir,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()))
      annStore.close()
    },
  }
}

describe('feedback schema validation', () => {
  it('validates submission boundaries, honeypot, allowlisted context, and images', () => {
    expect(
      validateFeedbackSubmission({ category: 'bug', content: 'abc' }).ok,
    ).toBe(false)
    expect(
      validateFeedbackSubmission({
        category: 'bug',
        content: 'valid bug report text',
        website: 'http://spam.invalid',
      }),
    ).toEqual({ ok: true, honeypot: true })

    const okRes = validateFeedbackSubmission({
      category: 'suggestion',
      content: '  希望能支持更多角色快捷模板  ',
      contact: ' QQ 123456 ',
      images: [PNG_DATA_URL],
      context: {
        route: '/matches/123',
        locale: 'zh-CN',
        viewport: '1440x900',
        extraSecret: 'must-be-dropped',
      },
    })
    expect(okRes.ok).toBe(true)
    if (okRes.ok && !okRes.honeypot) {
      expect(okRes.value.category).toBe('suggestion')
      expect(okRes.value.contact).toBe('QQ 123456')
      expect(okRes.value.imageBuffers).toHaveLength(1)
      expect(okRes.value.context).toEqual({
        route: '/matches/123',
        locale: 'zh-CN',
        viewport: '1440x900',
      })
    }

    expect(
      validateFeedbackSubmission({
        category: 'bug',
        content: 'valid text with too many images',
        images: [PNG_DATA_URL, PNG_DATA_URL, PNG_DATA_URL, PNG_DATA_URL],
      }).ok,
    ).toBe(false)

    expect(validateAdminFeedbackPatch({}).ok).toBe(false)
    expect(
      validateAdminFeedbackPatch({ status: 'planned', adminNote: '  已列入下版本  ' }),
    ).toEqual({
      ok: true,
      value: { status: 'planned', adminNote: '已列入下版本' },
    })
  })
})

describe('feedback HTTP router end-to-end', () => {
  it('enforces Origin, magic-byte validation, rate limit, admin-only screenshot access, and cleanup on delete', async () => {
    const srv = await createTestServer(2)
    try {
      const badOriginRes = await fetch(`${srv.origin}/api/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: 'https://evil.example',
        },
        body: JSON.stringify({ category: 'bug', content: 'Origin CSRF check' }),
      })
      expect(badOriginRes.status).toBe(403)

      const fakeSvg = `data:image/png;base64,${Buffer.from('<svg></svg>').toString('base64')}`
      const badImgRes = await fetch(`${srv.origin}/api/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: srv.origin,
        },
        body: JSON.stringify({
          category: 'bug',
          content: 'Uploading disguised SVG payload',
          images: [fakeSvg],
        }),
      })
      expect(badImgRes.status).toBe(400)
      expect(fs.readdirSync(srv.fbUploadsDir)).toHaveLength(0)

      // Submit valid feedback with PNG screenshot
      const submitRes = await fetch(`${srv.origin}/api/feedback`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: srv.origin,
        },
        body: JSON.stringify({
          category: 'bug',
          content: '手机端弹窗无法滚动到底部按钮',
          contact: 'storyteller@example.com',
          images: [PNG_DATA_URL],
          context: { route: '/stats', locale: 'zh-CN', viewport: '390x844' },
        }),
      })
      expect(submitRes.status).toBe(201)
      const created = (await submitRes.json()) as { ok: boolean; id: string }
      expect(created.ok).toBe(true)

      const storedFiles = fs.readdirSync(srv.fbUploadsDir)
      expect(storedFiles).toHaveLength(1)
      const uploadedName = storedFiles[0]!

      // Unauthenticated access to admin feedback API and screenshots is blocked with 401
      const unauthList = await fetch(`${srv.origin}/api/admin/feedback`)
      expect(unauthList.status).toBe(401)
      const unauthImg = await fetch(
        `${srv.origin}/api/admin/feedback/uploads/${uploadedName}`,
      )
      expect(unauthImg.status).toBe(401)

      // Rate limit triggers after 2nd valid submission
      const secondRes = await fetch(`${srv.origin}/api/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: srv.origin },
        body: JSON.stringify({ category: 'other', content: '第二条有效建议内容' }),
      })
      expect(secondRes.status).toBe(201)

      const limitedRes = await fetch(`${srv.origin}/api/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: srv.origin },
        body: JSON.stringify({ category: 'other', content: '超出频率限制的提交' }),
      })
      expect(limitedRes.status).toBe(429)

      // Login as admin
      const loginRes = await fetch(`${srv.origin}/api/admin/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: srv.origin },
        body: JSON.stringify({ password: 'secret-admin-pass' }),
      })
      expect(loginRes.status).toBe(200)
      const cookieHeader = loginRes.headers.get('set-cookie') ?? ''
      const sessionCookie =
        cookieHeader
          .split(';')
          .find((p) => p.trim().startsWith(`${SESSION_COOKIE_NAME}=`))
          ?.trim() ?? ''
      expect(sessionCookie).toBeTruthy()

      // Admin can list items & preview uploaded screenshot with nosniff + sandbox CSP
      const listRes = await fetch(`${srv.origin}/api/admin/feedback`, {
        headers: { Cookie: sessionCookie },
      })
      expect(listRes.status).toBe(200)
      const listBody = (await listRes.json()) as {
        items: Array<{ id: string; status: string; attachments: Array<{ filename: string }> }>
        counts: { total: number; new: number }
      }
      expect(listBody.counts.total).toBe(2)
      expect(listBody.counts.new).toBe(2)

      const imgRes = await fetch(
        `${srv.origin}/api/admin/feedback/uploads/${uploadedName}`,
        { headers: { Cookie: sessionCookie } },
      )
      expect(imgRes.status).toBe(200)
      expect(imgRes.headers.get('x-content-type-options')).toBe('nosniff')
      expect(imgRes.headers.get('content-security-policy')).toContain('sandbox')
      expect(Buffer.from(await imgRes.arrayBuffer()).equals(PNG_BYTES)).toBe(true)

      // Admin can update status and note
      const patchRes = await fetch(
        `${srv.origin}/api/admin/feedback/${created.id}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Origin: srv.origin,
            Cookie: sessionCookie,
          },
          body: JSON.stringify({ status: 'planned', adminNote: '下个小版本修复' }),
        },
      )
      expect(patchRes.status).toBe(200)
      const patchBody = (await patchRes.json()) as {
        item: { status: string; adminNote: string | null }
        counts: { new: number; planned: number }
      }
      expect(patchBody.item.status).toBe('planned')
      expect(patchBody.item.adminNote).toBe('下个小版本修复')
      expect(patchBody.counts.planned).toBe(1)

      // Deleting feedback removes DB record AND unlinks screenshot file on disk
      const delRes = await fetch(
        `${srv.origin}/api/admin/feedback/${created.id}`,
        {
          method: 'DELETE',
          headers: { Origin: srv.origin, Cookie: sessionCookie },
        },
      )
      expect(delRes.status).toBe(200)
      expect(fs.readdirSync(srv.fbUploadsDir)).toHaveLength(0)
    } finally {
      await srv.close()
    }
  })
})
