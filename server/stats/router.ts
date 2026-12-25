import express from 'express'
import {
  createLoginRateLimiter,
  hashSessionToken,
  isAllowedWriteOrigin,
  parseCookies,
  type LoginRateLimiter,
} from '../announcements/auth.ts'
import { USER_SESSION_COOKIE_NAME, type UserAccountStore } from '../accounts/db.ts'
import type { AuthUser } from '../accounts/schema.ts'
import { validateClientId } from '../sync/schema.ts'
import type { GlobalStatsStore } from './db.ts'
import {
  parseGlobalStatsQuery,
  validateIncludeBody,
  validatePreferencesBody,
  validateScriptKeyParam,
} from './schema.ts'

export interface GlobalStatsRouterOptions {
  statsStore: GlobalStatsStore
  userStore: Pick<UserAccountStore, 'findValidUserSession'>
  allowedOrigins?: readonly string[]
  readLimiter?: LoginRateLimiter
}

/** Mount authenticated Phase 1 global statistics and storyteller contribution endpoints. */
export function createGlobalStatsRouter(options: GlobalStatsRouterOptions): express.Router {
  const router = express.Router()
  const readLimiter =
    options.readLimiter ??
    createLoginRateLimiter({ windowMs: 60 * 1000, maxAttempts: 30 })

  const requireWriteOrigin: express.RequestHandler = (req, res, next) => {
    const hostHeader =
      typeof req.headers['x-forwarded-host'] === 'string' && req.app.get('trust proxy')
        ? req.headers['x-forwarded-host']
        : req.headers.host
    if (!isAllowedWriteOrigin(req.headers.origin, hostHeader, options.allowedOrigins)) {
      res.status(403).json({ error: '非法请求来源（Origin 校验失败）' })
      return
    }
    next()
  }

  const requireUser: express.RequestHandler = (req, res, next) => {
    const cookies = parseCookies(req.headers.cookie)
    const token = cookies[USER_SESSION_COOKIE_NAME]
    const user = token ? options.userStore.findValidUserSession(hashSessionToken(token)) : null
    if (!user) {
      res.status(401).json({ error: '请先登录云端账号查看全站统计' })
      return
    }
    res.locals.authUser = user
    next()
  }

  const applyReadLimit: express.RequestHandler = (_req, res, next) => {
    const user = res.locals.authUser as AuthUser
    const key = `stats:${user.id}`
    const check = readLimiter.check(key)
    if (!check.allowed) {
      res.status(429).json({
        error: `请求过于频繁，请 ${check.retryAfterSec} 秒后再试`,
      })
      return
    }
    readLimiter.recordFailure(key)
    next()
  }

  // Anonymous teaser summary; must precede /api/stats/global/scripts/:scriptKey
  router.get('/api/stats/global/teaser', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=120')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.status(200).json(options.statsStore.getGlobalTeaser())
  })

  router.get('/api/stats/global', requireUser, applyReadLimit, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const query = parseGlobalStatsQuery(req.query as Record<string, unknown>)
    res.status(200).json(options.statsStore.getGlobalStats(query))
  })

  router.get('/api/stats/global/scripts/:scriptKey', requireUser, applyReadLimit, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const keyCheck = validateScriptKeyParam(req.params.scriptKey)
    if (!keyCheck.ok) {
      res.status(keyCheck.status).json({ error: keyCheck.error })
      return
    }
    const query = parseGlobalStatsQuery(req.query as Record<string, unknown>)
    const detail = options.statsStore.getGlobalScriptDetail(keyCheck.value, query)
    if (!detail) {
      res.status(404).json({ error: '该剧本暂未达到全站上榜门槛或不存在' })
      return
    }
    res.status(200).json(detail)
  })

  router.get('/api/stats/global/me', requireUser, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const user = res.locals.authUser as AuthUser
    res.status(200).json(options.statsStore.getMyContributionStatus(user.id))
  })

  router.patch(
    '/api/stats/global/preferences',
    requireWriteOrigin,
    requireUser,
    express.json({ limit: '8kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const checked = validatePreferencesBody(req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      res.status(200).json(options.statsStore.setUserStatsOptIn(user.id, checked.value.statsOptIn))
    },
  )

  router.post(
    '/api/stats/global/matches/batch',
    requireWriteOrigin,
    requireUser,
    express.json({ limit: '8kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const checked = validateIncludeBody(req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      res
        .status(200)
        .json(options.statsStore.batchSetUserMatchesOptIn(user.id, checked.value.include))
    },
  )

  router.patch(
    '/api/stats/global/matches/:clientId',
    requireWriteOrigin,
    requireUser,
    express.json({ limit: '8kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const idCheck = validateClientId(req.params.clientId)
      if (!idCheck.ok) {
        res.status(idCheck.status).json({ error: idCheck.error })
        return
      }
      const bodyCheck = validateIncludeBody(req.body)
      if (!bodyCheck.ok) {
        res.status(bodyCheck.status).json({ error: bodyCheck.error })
        return
      }
      const result = options.statsStore.setMatchGlobalStatsOptIn(
        user.id,
        idCheck.value,
        bodyCheck.value.include,
      )
      if (!result.ok) {
        res.status(result.status).json({ error: result.error })
        return
      }
      res.status(200).json(result)
    },
  )

  return router
}
