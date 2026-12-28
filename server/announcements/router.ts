import express from 'express'
import path from 'node:path'
import {
  buildClearSessionCookie,
  buildSessionCookie,
  createLoginRateLimiter,
  generateSessionToken,
  hashSessionToken,
  isAllowedWriteOrigin,
  parseCookies,
  SESSION_COOKIE_NAME,
  SESSION_TTL_MS,
  verifyAdminPassword,
  type LoginRateLimiter,
} from './auth.ts'
import type { AnnouncementStore } from './db.ts'
import { validateAnnouncementInput } from './schema.ts'
import {
  isSafeUploadFilename,
  MAX_UPLOAD_BYTES,
  resolveUploadMimeFromFilename,
  saveUploadedImage,
} from './uploads.ts'

export interface SiteInfo {
  icpBeian: string | null
  mpsBeian: string | null
  mpsBeianCode: string | null
}

export interface AnnouncementRouterOptions {
  store: AnnouncementStore
  uploadsDir: string
  adminPasswordHash: string
  isProd: boolean
  cookieSecure?: boolean
  siteInfo?: SiteInfo
  allowedOrigins?: readonly string[]
  rateLimiter?: LoginRateLimiter
}

const EMPTY_SITE_INFO: SiteInfo = {
  icpBeian: null,
  mpsBeian: null,
  mpsBeianCode: null,
}

function getClientIp(req: express.Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown'
}

/** Mount public announcement read endpoints, admin auth/CRUD/upload APIs, and `/uploads/*`. */
export function createAnnouncementRouter(
  options: AnnouncementRouterOptions,
): express.Router {
  const router = express.Router()
  const rateLimiter = options.rateLimiter ?? createLoginRateLimiter()
  const cookieSecure = options.cookieSecure ?? options.isProd
  const siteInfo = options.siteInfo ?? EMPTY_SITE_INFO

  function getAuthenticatedTokenHash(req: express.Request): string | null {
    const cookies = parseCookies(req.headers.cookie)
    const token = cookies[SESSION_COOKIE_NAME]
    if (!token) return null
    const tokenHash = hashSessionToken(token)
    if (!options.store.findValidSession(tokenHash)) {
      return null
    }
    return tokenHash
  }

  function requireWriteOrigin(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ): void {
    const hostHeader =
      typeof req.headers['x-forwarded-host'] === 'string' && req.app.get('trust proxy')
        ? req.headers['x-forwarded-host']
        : req.headers.host
    if (
      !isAllowedWriteOrigin(
        req.headers.origin,
        hostHeader,
        options.allowedOrigins,
      )
    ) {
      res.status(403).json({ error: '非法请求来源（Origin 校验失败）' })
      return
    }
    next()
  }

  function requireAdminAuth(
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ): void {
    if (!getAuthenticatedTokenHash(req)) {
      res.status(401).json({ error: '未登录或登录已过期' })
      return
    }
    next()
  }

  // Public announcement feed + site ICP metadata
  router.get('/api/announcements', (_req, res) => {
    const announcements = options.store.listPublic()
    res.setHeader('Cache-Control', 'public, max-age=60')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.status(200).json({ available: true, announcements, siteInfo })
  })

  // Admin session probe
  router.get('/api/admin/session', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const authenticated = getAuthenticatedTokenHash(req) !== null
    res.status(200).json({
      available: true,
      configured: Boolean(options.adminPasswordHash.trim()),
      authenticated,
    })
  })

  // Admin login
  router.post(
    '/api/admin/login',
    requireWriteOrigin,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      if (!options.adminPasswordHash.trim()) {
        res
          .status(503)
          .json({ error: '服务端未配置 ADMIN_PASSWORD_HASH，无法登录' })
        return
      }

      const ip = getClientIp(req)
      const limitCheck = rateLimiter.check(ip)
      if (!limitCheck.allowed) {
        res.setHeader('Retry-After', String(limitCheck.retryAfterSec))
        res.status(429).json({
          error: `登录尝试过于频繁，请 ${limitCheck.retryAfterSec} 秒后再试`,
          retryAfterSec: limitCheck.retryAfterSec,
        })
        return
      }

      const password =
        typeof (req.body as { password?: unknown } | undefined)?.password ===
        'string'
          ? (req.body as { password: string }).password
          : ''

      if (!verifyAdminPassword(password, options.adminPasswordHash)) {
        rateLimiter.recordFailure(ip)
        res.status(401).json({ error: '管理员密码错误' })
        return
      }

      rateLimiter.reset(ip)
      options.store.purgeExpiredSessions()

      const rawToken = generateSessionToken()
      const tokenHash = hashSessionToken(rawToken)
      const expiresAtIso = new Date(Date.now() + SESSION_TTL_MS).toISOString()
      options.store.createSession(tokenHash, expiresAtIso)

      res.setHeader('Set-Cookie', buildSessionCookie(rawToken, cookieSecure))
      res.status(200).json({ authenticated: true })
    },
  )

  // Admin logout
  router.post('/api/admin/logout', requireWriteOrigin, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const cookies = parseCookies(req.headers.cookie)
    const token = cookies[SESSION_COOKIE_NAME]
    if (token) {
      options.store.deleteSession(hashSessionToken(token))
    }
    res.setHeader('Set-Cookie', buildClearSessionCookie(cookieSecure))
    res.status(200).json({ authenticated: false })
  })

  // Admin list all announcements (including drafts and expired)
  router.get('/api/admin/announcements', requireAdminAuth, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.status(200).json({ announcements: options.store.listAll() })
  })

  // Admin create announcement
  router.post(
    '/api/admin/announcements',
    requireWriteOrigin,
    requireAdminAuth,
    express.json({ limit: '256kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const validated = validateAnnouncementInput(req.body)
      if (!validated.ok) {
        res.status(400).json({ error: validated.error })
        return
      }
      const announcement = options.store.create(validated.value)
      res.status(201).json({ announcement })
    },
  )

  // Admin update announcement
  router.put(
    '/api/admin/announcements/:id',
    requireWriteOrigin,
    requireAdminAuth,
    express.json({ limit: '256kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const id = typeof req.params.id === 'string' ? req.params.id : ''
      if (!id) {
        res.status(400).json({ error: '缺少公告 ID' })
        return
      }
      const validated = validateAnnouncementInput(req.body)
      if (!validated.ok) {
        res.status(400).json({ error: validated.error })
        return
      }
      const updated = options.store.update(id, validated.value)
      if (!updated) {
        res.status(404).json({ error: '未找到指定公告' })
        return
      }
      res.status(200).json({ announcement: updated })
    },
  )

  // Admin delete announcement
  router.delete(
    '/api/admin/announcements/:id',
    requireWriteOrigin,
    requireAdminAuth,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const id = typeof req.params.id === 'string' ? req.params.id : ''
      if (!id) {
        res.status(400).json({ error: '缺少公告 ID' })
        return
      }
      const removed = options.store.remove(id)
      if (!removed) {
        res.status(404).json({ error: '未找到指定公告' })
        return
      }
      res.status(200).json({ ok: true })
    },
  )

  // Admin binary image upload
  router.post(
    '/api/admin/uploads',
    requireWriteOrigin,
    requireAdminAuth,
    express.raw({ type: '*/*', limit: MAX_UPLOAD_BYTES }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const body = req.body
      if (!Buffer.isBuffer(body)) {
        res.status(400).json({ error: '请直接提交图片二进制数据' })
        return
      }
      const saved = saveUploadedImage(options.uploadsDir, body)
      if (!saved.ok) {
        res.status(saved.status).json({ error: saved.error })
        return
      }
      res.status(201).json(saved.value)
    },
  )

  // Public uploaded image serving
  router.get('/uploads/:file', (req, res) => {
    const filename = typeof req.params.file === 'string' ? req.params.file : ''
    if (!isSafeUploadFilename(filename)) {
      res.status(400).json({ error: '无效的文件名' })
      return
    }
    const mime = resolveUploadMimeFromFilename(filename)
    if (!mime) {
      res.status(400).json({ error: '不支持的文件类型' })
      return
    }
    const resolvedDir = path.resolve(options.uploadsDir)
    const filePath = path.resolve(resolvedDir, filename)
    if (!filePath.startsWith(resolvedDir + path.sep)) {
      res.status(400).json({ error: '无效的文件路径' })
      return
    }
    res.setHeader('Content-Type', mime)
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'")
    res.sendFile(
      filePath,
      { cacheControl: false, dotfiles: 'deny' },
      (err) => {
        if (!err || res.headersSent) return
        const code = (err as { code?: string }).code
        const status = (err as { status?: number; statusCode?: number }).status ??
          (err as { statusCode?: number }).statusCode
        if (code === 'ENOENT' || status === 404) {
          res.status(404).json({ error: '图片不存在' })
          return
        }
        res.status(500).json({ error: '读取图片失败' })
      },
    )
  })

  // Scoped JSON/raw body parser error handler
  router.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      if (err && typeof err === 'object') {
        const typedErr = err as { type?: string; status?: number }
        if (typedErr.type === 'entity.too.large') {
          res.status(413).json({ error: '请求内容超出允许的大小限制' })
          return
        }
        if (typedErr.type === 'entity.parse.failed') {
          res.status(400).json({ error: '请求体 JSON 格式无效' })
          return
        }
      }
      next(err)
    },
  )

  return router
}
