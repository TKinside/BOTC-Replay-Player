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
import type { SocialStore } from './db.ts'
import {
  DEFAULT_SEARCH_LIMIT,
  parsePublicMatchesFeedQuery,
  parsePublicStorytellersFeedQuery,
  validateBatchVisibilityPatch,
  validateCreateShareInput,
  validateHandleParam,
  validatePasscodeVerifyInput,
  validateShareSlugParam,
  validateUpdateShareInput,
  validateVisibilityKind,
  validateVisibilityPatch,
} from './schema.ts'

export interface SocialRouterOptions {
  socialStore: SocialStore
  userStore: Pick<UserAccountStore, 'findValidUserSession'>
  allowedOrigins?: readonly string[]
  shareVerifyLimiter?: LoginRateLimiter
}

function getClientIp(req: express.Request): string {
  return req.ip || req.socket?.remoteAddress || 'unknown'
}

/** Mount Phase 3 opted-in storyteller profiles, bookmarks, visibility, and share link endpoints. */
export function createSocialRouter(options: SocialRouterOptions): express.Router {
  const router = express.Router()
  const verifyLimiter =
    options.shareVerifyLimiter ??
    createLoginRateLimiter({ windowMs: 15 * 60 * 1000, maxAttempts: 15 })

  const requireWriteOrigin: express.RequestHandler = (req, res, next) => {
    const hostHeader =
      typeof req.headers['x-forwarded-host'] === 'string' &&
      req.app.get('trust proxy')
        ? req.headers['x-forwarded-host']
        : req.headers.host
    if (!isAllowedWriteOrigin(req.headers.origin, hostHeader, options.allowedOrigins)) {
      res.status(403).json({ error: '非法请求来源（Origin 校验失败）' })
      return
    }
    next()
  }

  const getUser = (req: express.Request): AuthUser | null => {
    const cookies = parseCookies(req.headers.cookie)
    const token = cookies[USER_SESSION_COOKIE_NAME]
    if (!token) return null
    return options.userStore.findValidUserSession(hashSessionToken(token))
  }

  const requireUser: express.RequestHandler = (req, res, next) => {
    const user = getUser(req)
    if (!user) {
      res.status(401).json({ error: '请先登录云端账号' })
      return
    }
    res.locals.authUser = user
    next()
  }

  // Must precede /api/profiles/:handle
  router.get('/api/profiles/search', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const viewer = getUser(req)
    const q = typeof req.query.q === 'string' ? req.query.q : ''
    const rawLimit =
      typeof req.query.limit === 'string'
        ? Number.parseInt(req.query.limit, 10)
        : DEFAULT_SEARCH_LIMIT
    const limit = Number.isFinite(rawLimit) ? rawLimit : DEFAULT_SEARCH_LIMIT
    const items = options.socialStore.searchProfiles({
      q,
      limit,
      viewerUserId: viewer?.id ?? null,
    })
    res.status(200).json({ items })
  })

  router.get('/api/profiles/:handle', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const handleCheck = validateHandleParam(req.params.handle)
    if (!handleCheck.ok) {
      res.status(handleCheck.status).json({ error: handleCheck.error })
      return
    }
    const viewer = getUser(req)
    const result = options.socialStore.getProfile(handleCheck.value, viewer?.id ?? null)
    if (!result.ok) {
      res.status(result.status).json({
        ...(result.code ? { code: result.code } : {}),
        error: result.error,
      })
      return
    }
    res.status(200).json({
      profile: result.profile,
      isOwner: result.isOwner,
      isBookmarked: result.isBookmarked,
      stats: result.stats,
      ...(result.ownerTotals ? { ownerTotals: result.ownerTotals } : {}),
      matches: result.matches,
      scripts: result.scripts,
    })
  })

  router.get('/api/profiles/:handle/matches/:clientId', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const handleCheck = validateHandleParam(req.params.handle)
    const idCheck = validateClientId(req.params.clientId)
    if (!handleCheck.ok || !idCheck.ok) {
      res.status(400).json({ error: '无效的用户名或对局 ID' })
      return
    }
    const viewer = getUser(req)
    const result = options.socialStore.getProfileMatch(
      handleCheck.value,
      idCheck.value,
      viewer?.id ?? null,
    )
    if (!result.ok) {
      res.status(result.status).json({
        ...(result.code ? { code: result.code } : {}),
        error: result.error,
      })
      return
    }
    res.status(200).json({ author: result.author, match: result.match })
  })

  router.get('/api/profiles/:handle/scripts/:clientId', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const handleCheck = validateHandleParam(req.params.handle)
    const idCheck = validateClientId(req.params.clientId)
    if (!handleCheck.ok || !idCheck.ok) {
      res.status(400).json({ error: '无效的用户名或剧本 ID' })
      return
    }
    const viewer = getUser(req)
    const result = options.socialStore.getProfileScript(
      handleCheck.value,
      idCheck.value,
      viewer?.id ?? null,
    )
    if (!result.ok) {
      res.status(result.status).json({
        ...(result.code ? { code: result.code } : {}),
        error: result.error,
      })
      return
    }
    res.status(200).json({ author: result.author, script: result.script })
  })

  router.get('/api/bookmarks', requireUser, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const user = res.locals.authUser as AuthUser
    res.status(200).json({ items: options.socialStore.listBookmarks(user.id) })
  })

  router.post(
    '/api/bookmarks/:handle',
    requireWriteOrigin,
    requireUser,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const handleCheck = validateHandleParam(req.params.handle)
      if (!handleCheck.ok) {
        res.status(handleCheck.status).json({ error: handleCheck.error })
        return
      }
      const result = options.socialStore.addBookmark(user.id, handleCheck.value)
      if (!result.ok) {
        res.status(result.status).json({
          ...(result.code ? { code: result.code } : {}),
          error: result.error,
        })
        return
      }
      res.status(200).json(result)
    },
  )

  router.delete(
    '/api/bookmarks/:handle',
    requireWriteOrigin,
    requireUser,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const handleCheck = validateHandleParam(req.params.handle)
      if (!handleCheck.ok) {
        res.status(handleCheck.status).json({ error: handleCheck.error })
        return
      }
      res.status(200).json(options.socialStore.removeBookmark(user.id, handleCheck.value))
    },
  )

  // Must precede /api/social/visibility/*
  router.get('/api/social/public-teaser', (_req, res) => {
    res.setHeader('Cache-Control', 'public, max-age=120')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.status(200).json(options.socialStore.getPublicTeaser())
  })

  router.get('/api/social/public-storytellers', requireUser, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const user = res.locals.authUser as AuthUser
    const query = parsePublicStorytellersFeedQuery(req.query as Record<string, unknown>)
    res.status(200).json(options.socialStore.listPublicStorytellerFolios(user.id, query))
  })

  router.get('/api/social/public-matches', requireUser, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const query = parsePublicMatchesFeedQuery(req.query as Record<string, unknown>)
    res.status(200).json(options.socialStore.listPublicMatches(query))
  })

  router.get('/api/social/my-matches', requireUser, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const user = res.locals.authUser as AuthUser
    res.status(200).json({ items: options.socialStore.listMyMatchesVisibility(user.id) })
  })

  // Must precede /api/social/visibility/:kind/:clientId
  router.patch(
    '/api/social/visibility/:kind/batch',
    requireWriteOrigin,
    requireUser,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const kind = validateVisibilityKind(req.params.kind)
      if (!kind) {
        res.status(400).json({ error: '无效的实体类型' })
        return
      }
      const visCheck = validateBatchVisibilityPatch(req.body)
      if (!visCheck.ok) {
        res.status(visCheck.status).json({ error: visCheck.error })
        return
      }
      const result = options.socialStore.batchUpdateVisibility(
        user.id,
        kind,
        visCheck.value,
      )
      if (!result.ok) {
        res.status(result.status).json({
          ...(result.code ? { code: result.code } : {}),
          error: result.error,
        })
        return
      }
      res.status(200).json(result)
    },
  )

  router.patch(
    '/api/social/visibility/:kind/:clientId',
    requireWriteOrigin,
    requireUser,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const kind = validateVisibilityKind(req.params.kind)
      const idCheck = validateClientId(req.params.clientId)
      if (!kind || !idCheck.ok) {
        res.status(400).json({ error: '无效的实体类型或 ID' })
        return
      }
      const visCheck = validateVisibilityPatch(req.body)
      if (!visCheck.ok) {
        res.status(visCheck.status).json({ error: visCheck.error })
        return
      }
      const result = options.socialStore.updateItemVisibility(
        user.id,
        kind,
        idCheck.value,
        visCheck.value,
      )
      if (!result.ok) {
        res.status(result.status).json({
          ...(result.code ? { code: result.code } : {}),
          error: result.error,
        })
        return
      }
      res.status(200).json(result)
    },
  )

  router.get('/api/shares', requireUser, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const user = res.locals.authUser as AuthUser
    const rawKind = typeof req.query.kind === 'string' ? req.query.kind.trim() : ''
    const kind = rawKind ? validateVisibilityKind(rawKind) ?? undefined : undefined
    const rawClientId = typeof req.query.clientId === 'string' ? req.query.clientId.trim() : ''
    const items = options.socialStore.listShares(user.id, {
      ...(kind ? { kind } : {}),
      ...(rawClientId ? { clientId: rawClientId } : {}),
    })
    res.status(200).json({ items })
  })

  router.post(
    '/api/shares',
    requireWriteOrigin,
    requireUser,
    express.json({ limit: '4mb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const checked = validateCreateShareInput(req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      const result = options.socialStore.createShare(user, checked.value)
      if (!result.ok) {
        res.status(result.status).json({
          ...(result.code ? { code: result.code } : {}),
          error: result.error,
        })
        return
      }
      res.status(201).json({ share: result.share })
    },
  )

  router.patch(
    '/api/shares/:slug',
    requireWriteOrigin,
    requireUser,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const slugCheck = validateShareSlugParam(req.params.slug)
      if (!slugCheck.ok) {
        res.status(slugCheck.status).json({ error: slugCheck.error })
        return
      }
      const patchCheck = validateUpdateShareInput(req.body)
      if (!patchCheck.ok) {
        res.status(patchCheck.status).json({ error: patchCheck.error })
        return
      }
      const result = options.socialStore.updateShare(user.id, slugCheck.value, patchCheck.value)
      if (!result.ok) {
        res.status(result.status).json({
          ...(result.code ? { code: result.code } : {}),
          error: result.error,
        })
        return
      }
      res.status(200).json({ share: result.share })
    },
  )

  router.delete(
    '/api/shares/:slug',
    requireWriteOrigin,
    requireUser,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const slugCheck = validateShareSlugParam(req.params.slug)
      if (!slugCheck.ok) {
        res.status(slugCheck.status).json({ error: slugCheck.error })
        return
      }
      const deleted = options.socialStore.deleteShare(user.id, slugCheck.value)
      if (!deleted) {
        res.status(404).json({ error: '分享链接不存在' })
        return
      }
      res.status(200).json({ ok: true })
    },
  )

  router.get('/api/s/:slug', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const slugCheck = validateShareSlugParam(req.params.slug)
    if (!slugCheck.ok) {
      res.status(slugCheck.status).json({ error: slugCheck.error })
      return
    }
    const result = options.socialStore.getPublicShare(slugCheck.value)
    if (!result.ok) {
      res.status(result.status).json({
        ...(result.code ? { code: result.code } : {}),
        error: result.error,
      })
      return
    }
    if (result.locked) {
      res.status(200).json({ locked: true, share: result.share })
      return
    }
    res.status(200).json({
      locked: false,
      share: result.share,
      ...(result.match !== undefined ? { match: result.match } : {}),
      ...(result.script !== undefined ? { script: result.script } : {}),
    })
  })

  router.post(
    '/api/s/:slug/verify',
    requireWriteOrigin,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const slugCheck = validateShareSlugParam(req.params.slug)
      if (!slugCheck.ok) {
        res.status(slugCheck.status).json({ error: slugCheck.error })
        return
      }
      const rateKey = `${getClientIp(req)}:${slugCheck.value}`
      const limit = verifyLimiter.check(rateKey)
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfterSec))
        res.status(429).json({
          error: `尝试次数过多，请 ${limit.retryAfterSec} 秒后再试`,
          retryAfterSec: limit.retryAfterSec,
        })
        return
      }
      const passCheck = validatePasscodeVerifyInput(req.body)
      if (!passCheck.ok) {
        res.status(passCheck.status).json({ error: passCheck.error })
        return
      }
      const result = options.socialStore.verifySharePasscode(slugCheck.value, passCheck.value)
      if (!result.ok) {
        if (result.status === 403) {
          verifyLimiter.recordFailure(rateKey)
        }
        res.status(result.status).json({
          ...(result.code ? { code: result.code } : {}),
          error: result.error,
        })
        return
      }
      verifyLimiter.reset(rateKey)
      if (result.locked) {
        res.status(200).json({ locked: true, share: result.share })
        return
      }
      res.status(200).json({
        locked: false,
        share: result.share,
        ...(result.match !== undefined ? { match: result.match } : {}),
        ...(result.script !== undefined ? { script: result.script } : {}),
      })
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
