import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  createLoginRateLimiter,
  hashSessionToken,
  isAllowedWriteOrigin,
  parseCookies,
  type LoginRateLimiter,
} from '../announcements/auth.ts'
import { USER_SESSION_COOKIE_NAME, type UserAccountStore } from '../accounts/db.ts'
import type { AuthUser, ExperimentalFeatureKey } from '../accounts/schema.ts'
import {
  validateBridgeEventsBatch,
  type LiveBridgeSseMessage,
  type LiveBridgeStore,
} from './store.ts'

export interface LiveBridgeRouterOptions {
  store: LiveBridgeStore
  userStore: Pick<UserAccountStore, 'findValidUserSession'>
  allowedOrigins?: readonly string[]
  pairLimiter?: LoginRateLimiter
  heartbeatIntervalMs?: number
  userscriptPath?: string
  extensionZipPath?: string
}

const DEFAULT_USERSCRIPT_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../browser-bridge/dist/botc-grimoire-bridge.user.js',
)

const DEFAULT_EXTENSION_ZIP_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../browser-bridge/dist/botc-grimoire-bridge-extension.zip',
)

const PAIR_CODE_RE = /^\d{6}$/
const MAX_MATCH_ID_LEN = 128
const MAX_SOURCE_ORIGIN_LEN = 200
const MAX_GRIMOIRE_VERSION_LEN = 64
const DEFAULT_HEARTBEAT_INTERVAL_MS = 25_000
const GRIMOIRE_ALLOWED_ORIGIN = 'https://botcgrimoire.top'

function getClientIp(req: express.Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown'
}

function getHostHeader(req: express.Request): string | undefined {
  return typeof req.headers['x-forwarded-host'] === 'string' && req.app.get('trust proxy')
    ? req.headers['x-forwarded-host']
    : req.headers.host
}

function isAllowedBridgeCorsOrigin(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  allowedOrigins?: readonly string[],
): boolean {
  if (!originHeader) return false
  let parsed: URL
  try {
    parsed = new URL(originHeader)
  } catch {
    return false
  }
  const normalizedOrigin = parsed.origin.toLowerCase()
  if (normalizedOrigin === GRIMOIRE_ALLOWED_ORIGIN) {
    return true
  }
  if (
    parsed.protocol === 'http:' &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
  ) {
    return true
  }
  return isAllowedWriteOrigin(originHeader, hostHeader, allowedOrigins)
}

function parseNonNegativeInt(raw: unknown): number {
  if (typeof raw !== 'string') return 0
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) return 0
  const parsed = Number.parseInt(trimmed, 10)
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : 0
}

function extractBearerToken(authHeader: string | undefined): string | null {
  if (typeof authHeader !== 'string') return null
  const match = /^Bearer\s+(\S+)$/i.exec(authHeader.trim())
  return match ? match[1]! : null
}

function writeSseFrame(
  res: express.Response,
  eventName: string,
  payload: unknown,
  id?: number,
): void {
  if (res.writableEnded) return
  const lines: string[] = []
  if (id !== undefined) {
    lines.push(`id: ${id}`)
  }
  lines.push(`event: ${eventName}`)
  lines.push(`data: ${JSON.stringify(payload)}`)
  res.write(`${lines.join('\n')}\n\n`)
}

/**
 * Express router for the Grimoire live-bridge HTTP + SSE relay:
 * - Room lifecycle (`POST/DELETE /api/live-bridge/rooms`) gated by user cookie + `allowLiveBridge` + Origin CSRF.
 * - Cross-origin pairing & event ingestion (`POST /api/live-bridge/pair`, `POST /api/live-bridge/rooms/:roomId/events`)
 *   with strict CORS allowlist, IP rate limiting, single-use 6-digit pair codes, and Bearer token hashes.
 * - Authenticated SSE stream (`GET /api/live-bridge/rooms/:roomId/stream`) with replay (`?afterSeq` / `Last-Event-ID`) and 25s heartbeats.
 */
export function createLiveBridgeRouter(
  options: LiveBridgeRouterOptions,
): express.Router {
  const router = express.Router()
  const pairLimiter =
    options.pairLimiter ??
    createLoginRateLimiter({ windowMs: 15 * 60 * 1000, maxAttempts: 15 })
  const heartbeatIntervalMs =
    options.heartbeatIntervalMs ?? DEFAULT_HEARTBEAT_INTERVAL_MS
  const userscriptPath = options.userscriptPath ?? DEFAULT_USERSCRIPT_PATH
  const extensionZipPath = options.extensionZipPath ?? DEFAULT_EXTENSION_ZIP_PATH

  const requireWriteOrigin: express.RequestHandler = (req, res, next) => {
    if (!isAllowedWriteOrigin(req.headers.origin, getHostHeader(req), options.allowedOrigins)) {
      res.status(403).json({ error: '非法请求来源（Origin 校验失败）' })
      return
    }
    next()
  }

  const requireAuthenticatedUser: express.RequestHandler = (req, res, next) => {
    const cookies = parseCookies(req.headers.cookie)
    const token = cookies[USER_SESSION_COOKIE_NAME]
    const user = token
      ? options.userStore.findValidUserSession(hashSessionToken(token))
      : null
    if (!user) {
      res.status(401).json({ error: '请先登录云端账号' })
      return
    }
    res.locals.authUser = user
    next()
  }

  const requireExperimentalFeature =
    (feature: ExperimentalFeatureKey): express.RequestHandler =>
    (_req, res, next) => {
      const user = res.locals.authUser as AuthUser | undefined
      if (!user || !user.experimentalFeatures.includes(feature)) {
        res.status(403).json({ error: '当前账号所在用户分组未开启该实验性功能' })
        return
      }
      next()
    }
  const requireLiveBridgePermission = requireExperimentalFeature(
    'grimoire_live_bridge',
  )

  const applyBridgeCors: express.RequestHandler = (req, res, next) => {
    res.setHeader('Vary', 'Origin')
    const origin = req.headers.origin
    if (origin !== undefined) {
      if (!isAllowedBridgeCorsOrigin(origin, getHostHeader(req), options.allowedOrigins)) {
        res.status(403).json({ error: '不允许的跨域来源' })
        return
      }
      res.setHeader('Access-Control-Allow-Origin', origin)
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization')
      res.setHeader('Access-Control-Max-Age', '600')
      if (req.headers['access-control-request-private-network'] === 'true') {
        res.setHeader('Access-Control-Allow-Private-Network', 'true')
      }
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end()
      return
    }
    next()
  }

  router.get(
    '/bridge/botc-grimoire-bridge.user.js',
    requireAuthenticatedUser,
    requireLiveBridgePermission,
    (_req, res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Cache-Control', 'private, no-store')
      try {
        const content = fs.readFileSync(userscriptPath, 'utf8')
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8')
        res.status(200).send(content)
      } catch (err) {
        const code = (err as NodeJS.ErrnoException | undefined)?.code
        if (code === 'ENOENT') {
          res.status(404).json({ error: 'Userscript not built yet' })
          return
        }
        res.status(500).json({ error: 'Failed to read userscript' })
      }
    },
  )

  router.get(
    '/bridge/botc-grimoire-bridge-extension.zip',
    requireAuthenticatedUser,
    requireLiveBridgePermission,
    (_req, res) => {
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Cache-Control', 'private, no-store')
      try {
        const zipBuffer = fs.readFileSync(extensionZipPath)
        res.setHeader('Content-Type', 'application/zip')
        res.setHeader(
          'Content-Disposition',
          'attachment; filename="botc-grimoire-bridge-extension.zip"',
        )
        res.status(200).send(zipBuffer)
      } catch (err) {
        const code = (err as NodeJS.ErrnoException | undefined)?.code
        if (code === 'ENOENT') {
          res.status(404).json({ error: 'Extension zip not built yet' })
          return
        }
        res.status(500).json({ error: 'Failed to read extension zip' })
      }
    },
  )

  router.post(
    '/api/live-bridge/rooms',
    requireWriteOrigin,
    requireAuthenticatedUser,
    requireLiveBridgePermission,
    express.json({ limit: '8kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      const user = res.locals.authUser as AuthUser

      const body =
        req.body === undefined || req.body === null
          ? {}
          : typeof req.body === 'object' && !Array.isArray(req.body)
            ? (req.body as Record<string, unknown>)
            : null
      if (!body) {
        res.status(400).json({ error: '请求体格式无效' })
        return
      }

      let matchId: string | null = null
      if (body.matchId !== undefined && body.matchId !== null && body.matchId !== '') {
        if (typeof body.matchId !== 'string') {
          res.status(400).json({ error: 'matchId 格式无效' })
          return
        }
        const trimmed = body.matchId.trim()
        if (trimmed.length > MAX_MATCH_ID_LEN) {
          res.status(400).json({ error: 'matchId 长度超出限制' })
          return
        }
        matchId = trimmed || null
      }

      const created = options.store.createRoom({
        ownerUserId: user.id,
        hostDisplayName: user.displayName || user.handle,
        matchId,
      })
      if (!created.ok) {
        res.status(created.status).json({ error: created.error })
        return
      }
      res.status(201).json({
        roomId: created.roomId,
        pairCode: created.pairCode,
        pairCodeExpiresAt: created.pairCodeExpiresAt,
        matchId: created.matchId,
      })
    },
  )

  router.delete(
    '/api/live-bridge/rooms/:roomId',
    requireWriteOrigin,
    requireAuthenticatedUser,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      const user = res.locals.authUser as AuthUser
      const roomId = typeof req.params.roomId === 'string' ? req.params.roomId.trim() : ''
      if (!roomId) {
        res.status(400).json({ error: 'roomId 无效' })
        return
      }
      const deleted = options.store.deleteRoom(roomId, user.id)
      if (!deleted.ok) {
        res.status(deleted.status).json({ error: deleted.error })
        return
      }
      res.status(200).json({ ok: true })
    },
  )

  router.options('/api/live-bridge/pair', applyBridgeCors)

  router.post(
    '/api/live-bridge/pair',
    applyBridgeCors,
    express.json({ limit: '4kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')

      const ip = getClientIp(req)
      const limit = pairLimiter.check(ip)
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec))
        res.status(429).json({
          error: `配对尝试过于频繁，请 ${limit.retryAfterSec} 秒后再试`,
          retryAfterSec: limit.retryAfterSec,
        })
        return
      }

      const body =
        typeof req.body === 'object' && req.body !== null && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : null
      if (!body) {
        pairLimiter.recordFailure(ip)
        res.status(400).json({ error: '请求体格式无效' })
        return
      }

      const rawCode = typeof body.pairCode === 'string' ? body.pairCode.trim() : ''
      if (!PAIR_CODE_RE.test(rawCode)) {
        pairLimiter.recordFailure(ip)
        res.status(400).json({ error: '配对码须为 6 位数字' })
        return
      }

      const rawSourceOrigin =
        typeof body.sourceOrigin === 'string' && body.sourceOrigin.trim().length > 0
          ? body.sourceOrigin.trim().slice(0, MAX_SOURCE_ORIGIN_LEN)
          : typeof req.headers.origin === 'string'
            ? req.headers.origin.slice(0, MAX_SOURCE_ORIGIN_LEN)
            : ''

      const grimoireVersion =
        typeof body.grimoireVersion === 'string' && body.grimoireVersion.trim().length > 0
          ? body.grimoireVersion.trim().slice(0, MAX_GRIMOIRE_VERSION_LEN)
          : null

      const paired = options.store.pairRoom({
        pairCode: rawCode,
        sourceOrigin: rawSourceOrigin,
        grimoireVersion,
      })
      if (!paired.ok) {
        pairLimiter.recordFailure(ip)
        res.status(paired.status).json({ error: paired.error })
        return
      }

      pairLimiter.reset(ip)
      res.status(200).json({
        roomId: paired.roomId,
        publisherToken: paired.publisherToken,
        hostDisplayName: paired.hostDisplayName,
      })
    },
  )

  router.options('/api/live-bridge/rooms/:roomId/events', applyBridgeCors)

  router.post(
    '/api/live-bridge/rooms/:roomId/events',
    applyBridgeCors,
    express.json({ limit: '64kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')

      const roomId = typeof req.params.roomId === 'string' ? req.params.roomId.trim() : ''
      if (!roomId) {
        res.status(400).json({ error: 'roomId 无效' })
        return
      }

      const token = extractBearerToken(req.headers.authorization)
      if (!token) {
        res.status(401).json({ error: '缺少有效的 Bearer 发布令牌' })
        return
      }

      const body =
        typeof req.body === 'object' && req.body !== null && !Array.isArray(req.body)
          ? (req.body as Record<string, unknown>)
          : null
      if (!body) {
        res.status(400).json({ error: '请求体格式无效' })
        return
      }

      const checked = validateBridgeEventsBatch(body.events)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }

      const pushed = options.store.pushEvents({
        roomId,
        publisherToken: token,
        events: checked.events,
      })
      if (!pushed.ok) {
        res.status(pushed.status).json({ error: pushed.error })
        return
      }

      res.status(200).json({
        accepted: pushed.accepted,
        lastSeq: pushed.lastSeq,
      })
    },
  )

  router.get(
    '/api/live-bridge/rooms/:roomId/stream',
    requireAuthenticatedUser,
    requireLiveBridgePermission,
    (req, res) => {
      const user = res.locals.authUser as AuthUser
      const roomId = typeof req.params.roomId === 'string' ? req.params.roomId.trim() : ''
      if (!roomId) {
        res.status(400).json({ error: 'roomId 无效' })
        return
      }

      const queryAfterSeq = parseNonNegativeInt(req.query.afterSeq)
      const headerAfterSeq = parseNonNegativeInt(req.headers['last-event-id'])
      const afterSeq = Math.max(queryAfterSeq, headerAfterSeq)

      let heartbeatTimer: ReturnType<typeof setInterval> | null = null
      let unsubscribe: (() => void) | null = null

      const cleanup = () => {
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer)
          heartbeatTimer = null
        }
        if (unsubscribe) {
          const fn = unsubscribe
          unsubscribe = null
          fn()
        }
      }

      const onMessage = (msg: LiveBridgeSseMessage) => {
        if (msg.event === 'paired') {
          writeSseFrame(res, 'paired', msg.data)
          return
        }
        if (msg.event === 'bridge_event') {
          writeSseFrame(res, 'bridge_event', msg.data, msg.id)
          return
        }
        if (msg.event === 'closed') {
          writeSseFrame(res, 'closed', msg.data)
          cleanup()
          if (!res.writableEnded) {
            res.end()
          }
        }
      }

      const sub = options.store.subscribe({
        roomId,
        ownerUserId: user.id,
        afterSeq,
        listener: onMessage,
      })
      if (!sub.ok) {
        res.status(sub.status).json({ error: sub.error })
        return
      }

      unsubscribe = sub.unsubscribe

      res.status(200)
      res.setHeader('Content-Type', 'text/event-stream')
      res.setHeader('Cache-Control', 'no-cache, no-transform')
      res.setHeader('Connection', 'keep-alive')
      res.setHeader('X-Accel-Buffering', 'no')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.flushHeaders()

      writeSseFrame(res, 'connected', {
        roomId: sub.roomId,
        paired: sub.paired,
        lastSeq: sub.lastSeq,
      })

      for (const ev of sub.replayEvents) {
        writeSseFrame(res, 'bridge_event', ev, ev.seq)
      }

      if (heartbeatIntervalMs > 0) {
        heartbeatTimer = setInterval(() => {
          if (res.writableEnded) {
            cleanup()
            return
          }
          if (!options.store.touchRoom(roomId)) {
            cleanup()
            if (!res.writableEnded) {
              res.end()
            }
            return
          }
          res.write(': ping\n\n')
        }, heartbeatIntervalMs)
        heartbeatTimer.unref()
      }

      req.on('close', cleanup)
    },
  )

  router.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      const typed = err as { type?: string }
      if (typed?.type === 'entity.too.large') {
        res.status(413).json({ error: '请求内容超出大小限制' })
        return
      }
      if (typed?.type === 'entity.parse.failed') {
        res.status(400).json({ error: '请求体 JSON 格式无效' })
        return
      }
      next(err)
    },
  )

  return router
}
