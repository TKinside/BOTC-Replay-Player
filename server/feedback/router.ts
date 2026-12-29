import express from 'express'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import {
  createLoginRateLimiter,
  hashSessionToken,
  isAllowedWriteOrigin,
  parseCookies,
  SESSION_COOKIE_NAME,
  type LoginRateLimiter,
} from '../announcements/auth.ts'
import type { AnnouncementStore } from '../announcements/db.ts'
import {
  createWriteOriginGuard,
  resolveRequestHostHeader,
} from '../auth/requestAuth.ts'
import {
  isSafeUploadFilename,
  resolveUploadMimeFromFilename,
  validateAndDetectUpload,
} from '../announcements/uploads.ts'
import type { FeedbackStore } from './db.ts'
import {
  FEEDBACK_CATEGORIES,
  FEEDBACK_STATUSES,
  validateAdminFeedbackPatch,
  validateFeedbackSubmission,
  type FeedbackAttachment,
  type FeedbackCategory,
  type FeedbackStatus,
} from './schema.ts'

export interface FeedbackRouterOptions {
  store: FeedbackStore
  sessionStore: Pick<AnnouncementStore, 'findValidSession'>
  feedbackUploadsDir: string
  allowedOrigins?: readonly string[]
  submitRateLimiter?: LoginRateLimiter
}

const MIME_TO_EXT: Readonly<Record<string, string>> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
}

function getClientIp(req: express.Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown'
}

function hashClientIp(ip: string): string {
  return crypto.createHash('sha256').update(ip, 'utf8').digest('hex').slice(0, 16)
}

function cleanupFiles(dir: string, filenames: readonly string[]): void {
  for (const name of filenames) {
    if (!isSafeUploadFilename(name)) continue
    try {
      fs.unlinkSync(path.join(dir, name))
    } catch {
      // Ignore ENOENT or already-removed files
    }
  }
}

function persistVerifiedImages(
  dir: string,
  buffers: readonly Buffer[],
):
  | { ok: true; attachments: FeedbackAttachment[] }
  | { ok: false; status: number; error: string } {
  const checked: Array<{ buffer: Buffer; mime: string; ext: string }> = []
  for (const buffer of buffers) {
    const res = validateAndDetectUpload(buffer)
    if (!res.ok) return res
    const ext = MIME_TO_EXT[res.mime]
    if (!ext) {
      return { ok: false, status: 400, error: '仅支持 PNG、JPEG、WebP 或 GIF 图片' }
    }
    checked.push({ buffer, mime: res.mime, ext })
  }

  if (checked.length === 0) return { ok: true, attachments: [] }

  const writtenFiles: string[] = []
  try {
    fs.mkdirSync(dir, { recursive: true })
    const attachments: FeedbackAttachment[] = []
    for (const item of checked) {
      const filename = `${crypto.randomUUID()}${item.ext}`
      fs.writeFileSync(path.join(dir, filename), item.buffer)
      writtenFiles.push(filename)
      attachments.push({ filename, mime: item.mime, size: item.buffer.byteLength })
    }
    return { ok: true, attachments }
  } catch {
    cleanupFiles(dir, writtenFiles)
    return { ok: false, status: 500, error: '保存截图失败，请稍后重试' }
  }
}

interface RouterGuards {
  requirePublicWriteOrigin: express.RequestHandler
  requireAdminWriteOrigin: express.RequestHandler
  requireAdminAuth: express.RequestHandler
}

function buildRouterGuards(options: FeedbackRouterOptions): RouterGuards {
  const requirePublicWriteOrigin = createWriteOriginGuard({
    allowedOrigins: options.allowedOrigins,
    allowUnauthenticatedMobileClient: true,
  })
  const requireAdminWriteOrigin: express.RequestHandler = (req, res, next) => {
    const hostHeader = resolveRequestHostHeader(req)
    if (!isAllowedWriteOrigin(req.headers.origin, hostHeader, options.allowedOrigins)) {
      res.status(403).json({ error: '非法请求来源（Origin 校验失败）' })
      return
    }
    next()
  }

  const requireAdminAuth: express.RequestHandler = (req, res, next) => {
    const cookies = parseCookies(req.headers.cookie)
    const token = cookies[SESSION_COOKIE_NAME]
    if (!token || !options.sessionStore.findValidSession(hashSessionToken(token))) {
      res.status(401).json({ error: '未登录或登录已过期' })
      return
    }
    next()
  }

  return { requirePublicWriteOrigin, requireAdminWriteOrigin, requireAdminAuth }
}

function mountPublicSubmitRoute(
  router: express.Router,
  options: FeedbackRouterOptions,
  guards: RouterGuards,
  submitLimiter: LoginRateLimiter,
): void {
  router.post(
    '/api/feedback',
    guards.requirePublicWriteOrigin,
    express.json({ limit: '9mb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')

      const ip = getClientIp(req)
      const limit = submitLimiter.check(ip)
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec))
        res.status(429).json({
          error: `提交过于频繁，请 ${limit.retryAfterSec} 秒后再试`,
          retryAfterSec: limit.retryAfterSec,
        })
        return
      }

      const validated = validateFeedbackSubmission(req.body)
      if (!validated.ok) {
        res.status(validated.status).json({ error: validated.error })
        return
      }
      if (validated.honeypot) {
        res.status(201).json({ ok: true, id: 'accepted' })
        return
      }

      const saved = persistVerifiedImages(
        options.feedbackUploadsDir,
        validated.value.imageBuffers,
      )
      if (!saved.ok) {
        res.status(saved.status).json({ error: saved.error })
        return
      }

      try {
        const record = options.store.create({
          category: validated.value.category,
          content: validated.value.content,
          contact: validated.value.contact,
          attachments: saved.attachments,
          context: validated.value.context,
          clientIpHash: hashClientIp(ip),
        })
        submitLimiter.recordFailure(ip)
        res.status(201).json({ ok: true, id: record.id, createdAt: record.createdAt })
      } catch {
        cleanupFiles(
          options.feedbackUploadsDir,
          saved.attachments.map((a) => a.filename),
        )
        res.status(500).json({ error: '保存反馈失败，请稍后重试' })
      }
    },
  )
}

function mountAdminFeedbackRoutes(
  router: express.Router,
  options: FeedbackRouterOptions,
  guards: RouterGuards,
): void {
  router.get('/api/admin/feedback', guards.requireAdminAuth, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const rawStatus = typeof req.query.status === 'string' ? req.query.status : ''
    const rawCat = typeof req.query.category === 'string' ? req.query.category : ''
    const q = typeof req.query.q === 'string' ? req.query.q : undefined
    const status = (FEEDBACK_STATUSES as readonly string[]).includes(rawStatus)
      ? (rawStatus as FeedbackStatus)
      : undefined
    const category = (FEEDBACK_CATEGORIES as readonly string[]).includes(rawCat)
      ? (rawCat as FeedbackCategory)
      : undefined
    res.status(200).json({
      items: options.store.listAll({ status, category, q }),
      counts: options.store.counts(),
    })
  })

  router.patch(
    '/api/admin/feedback/:id',
    guards.requireAdminWriteOrigin,
    guards.requireAdminAuth,
    express.json({ limit: '32kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const id = typeof req.params.id === 'string' ? req.params.id : ''
      const check = validateAdminFeedbackPatch(req.body)
      if (!check.ok) {
        res.status(check.status).json({ error: check.error })
        return
      }
      const updated = options.store.update(id, check.value)
      if (!updated) {
        res.status(404).json({ error: '反馈记录不存在' })
        return
      }
      res.status(200).json({ item: updated, counts: options.store.counts() })
    },
  )

  router.delete(
    '/api/admin/feedback/:id',
    guards.requireAdminWriteOrigin,
    guards.requireAdminAuth,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const id = typeof req.params.id === 'string' ? req.params.id : ''
      const removed = options.store.remove(id)
      if (!removed) {
        res.status(404).json({ error: '反馈记录不存在' })
        return
      }
      cleanupFiles(
        options.feedbackUploadsDir,
        removed.attachments.map((a) => a.filename),
      )
      res.status(200).json({ ok: true, counts: options.store.counts() })
    },
  )
}

function mountAdminScreenshotRoute(
  router: express.Router,
  options: FeedbackRouterOptions,
  guards: RouterGuards,
): void {
  router.get('/api/admin/feedback/uploads/:filename', guards.requireAdminAuth, (req, res) => {
    const rawName = typeof req.params.filename === 'string' ? req.params.filename : ''
    const mime = resolveUploadMimeFromFilename(rawName)
    if (!mime) {
      res.status(404).json({ error: '截图不存在' })
      return
    }
    const resolvedDir = path.resolve(options.feedbackUploadsDir)
    const targetPath = path.resolve(resolvedDir, rawName)
    if (!targetPath.startsWith(resolvedDir + path.sep) || !fs.existsSync(targetPath)) {
      res.status(404).json({ error: '截图不存在' })
      return
    }
    const bytes = fs.readFileSync(targetPath)
    res.setHeader('Content-Type', mime)
    res.setHeader('Content-Length', String(bytes.byteLength))
    res.setHeader('Cache-Control', 'private, max-age=3600')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'")
    res.status(200).send(bytes)
  })
}

/** Mount public feedback submission and admin-only triage/screenshot endpoints. */
export function createFeedbackRouter(
  options: FeedbackRouterOptions,
): express.Router {
  const router = express.Router()
  const submitLimiter =
    options.submitRateLimiter ??
    createLoginRateLimiter({ windowMs: 15 * 60 * 1000, maxAttempts: 5 })
  const guards = buildRouterGuards(options)

  mountPublicSubmitRoute(router, options, guards, submitLimiter)
  mountAdminFeedbackRoutes(router, options, guards)
  mountAdminScreenshotRoute(router, options, guards)

  router.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      const statusErr = err as { status?: number; type?: string }
      if (statusErr?.type === 'entity.too.large') {
        res.status(413).json({ error: '提交内容体积过大，请精简截图后再试' })
        return
      }
      if (statusErr?.type === 'entity.parse.failed') {
        res.status(400).json({ error: 'JSON 请求体格式无效' })
        return
      }
      next(err)
    },
  )

  return router
}
