import express from 'express'
import {
  createLoginRateLimiter,
  isAllowedWriteOrigin,
  type LoginRateLimiter,
} from '../announcements/auth.ts'
import type { AnnouncementStore } from '../announcements/db.ts'
import type { UserAccountStore } from '../accounts/db.ts'
import type { AuthUser } from '../accounts/schema.ts'
import {
  createWriteOriginGuard,
  resolveAuthenticatedUser,
  resolveRequestHostHeader,
} from '../auth/requestAuth.ts'
import { hasValidAdminSession } from '../maintenance/gate.ts'
import { validateHandleParam, validateShareSlugParam } from '../social/schema.ts'
import { validateClientId } from '../sync/schema.ts'
import type { CommunityErrorResult, CommunityStore } from './db.ts'
import {
  parseAdminCommentsQuery,
  validateAssignClaimInput,
  validateClaimActionInput,
  validateCreateClaimInput,
  validateCreateCommentInput,
  validateMatchSettingsPatch,
  validatePinCommentInput,
  validateUuidLikeId,
} from './schema.ts'

export interface CommunityRouterOptions {
  communityStore: CommunityStore
  userStore: Pick<UserAccountStore, 'findValidUserSession'>
  adminSessionStore: Pick<AnnouncementStore, 'findValidSession'>
  allowedOrigins?: readonly string[]
  writeRateLimiter?: LoginRateLimiter
}

function sendCommunityError(res: express.Response, result: CommunityErrorResult): void {
  res.status(result.status).json({
    ...(result.code ? { code: result.code } : {}),
    error: result.error,
  })
}

function readSharePasscodeHeader(req: express.Request): string | null {
  const raw = req.headers['x-share-passcode']
  const value = Array.isArray(raw) ? raw[0] : raw
  if (typeof value !== 'string') return null
  const clean = value.trim()
  return clean ? clean : null
}

/** Express router for Phase 12 match comments, 1-to-1 seat claims, notifications, and admin comment moderation. */
export function createCommunityRouter(options: CommunityRouterOptions): express.Router {
  const router = express.Router()

  const writeLimiter =
    options.writeRateLimiter ??
    createLoginRateLimiter({ windowMs: 5 * 60 * 1000, maxAttempts: 40 })

  const requireWriteOrigin = createWriteOriginGuard({
    allowedOrigins: options.allowedOrigins,
  })

  const requireAdminWriteOrigin: express.RequestHandler = (req, res, next) => {
    const hostHeader = resolveRequestHostHeader(req)
    if (!isAllowedWriteOrigin(req.headers.origin, hostHeader, options.allowedOrigins)) {
      res.status(403).json({ error: '非法的请求来源' })
      return
    }
    next()
  }

  const getUser = (req: express.Request): AuthUser | null =>
    resolveAuthenticatedUser(req, options.userStore)?.user ?? null

  const isAdminRequest = (req: express.Request): boolean =>
    hasValidAdminSession(req, options.adminSessionStore)

  const requireUser: express.RequestHandler = (req, res, next) => {
    const user = getUser(req)
    if (!user) {
      res.status(401).json({ error: '请先登录云端账号' })
      return
    }
    res.locals.authUser = user
    next()
  }

  const requireAdminAuth: express.RequestHandler = (req, res, next) => {
    if (!isAdminRequest(req)) {
      res.status(401).json({ error: '请先登录管理后台' })
      return
    }
    next()
  }

  const checkWriteRateLimit = (
    req: express.Request,
    res: express.Response,
    bucket: string,
    userId: string,
  ): boolean => {
    const key = `${bucket}:${userId}:${req.ip || req.socket?.remoteAddress || 'unknown'}`
    const limit = writeLimiter.check(key)
    if (!limit.allowed) {
      res.setHeader('Retry-After', String(limit.retryAfterSec))
      res.status(429).json({
        error: `操作过于频繁，请 ${limit.retryAfterSec} 秒后再试`,
        retryAfterSec: limit.retryAfterSec,
      })
      return false
    }
    writeLimiter.recordFailure(key)
    return true
  }

  // ---- Match settings (owner only) ----
  router.patch(
    '/api/community/matches/:clientId/settings',
    requireWriteOrigin,
    requireUser,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const idCheck = validateClientId(req.params.clientId)
      if (!idCheck.ok) {
        res.status(idCheck.status).json({ error: idCheck.error })
        return
      }
      const patchCheck = validateMatchSettingsPatch(req.body)
      if (!patchCheck.ok) {
        res.status(patchCheck.status).json({ error: patchCheck.error })
        return
      }
      const result = options.communityStore.updateMatchSettings(
        user.id,
        idCheck.value,
        patchCheck.value,
      )
      if (!result.ok) {
        sendCommunityError(res, result)
        return
      }
      res.status(200).json({
        clientId: result.clientId,
        commentsEnabled: result.commentsEnabled,
        claimMode: result.claimMode,
      })
    },
  )

  // ---- Owner direct seat assignment (precedes :handle/:clientId/claims) ----
  router.post(
    '/api/community/matches/:clientId/claims/assign',
    requireWriteOrigin,
    requireUser,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      if (!checkWriteRateLimit(req, res, 'claim-assign', user.id)) return
      const idCheck = validateClientId(req.params.clientId)
      if (!idCheck.ok) {
        res.status(idCheck.status).json({ error: idCheck.error })
        return
      }
      const bodyCheck = validateAssignClaimInput(req.body)
      if (!bodyCheck.ok) {
        res.status(bodyCheck.status).json({ error: bodyCheck.error })
        return
      }
      const result = options.communityStore.assignClaim(user, idCheck.value, bodyCheck.value)
      if (!result.ok) {
        sendCommunityError(res, result)
        return
      }
      res.status(201).json({ claim: result.claim })
    },
  )

  // ---- Match comments (public/owner) ----
  router.get('/api/community/matches/:handle/:clientId/comments', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const handleCheck = validateHandleParam(req.params.handle)
    const idCheck = validateClientId(req.params.clientId)
    if (!handleCheck.ok || !idCheck.ok) {
      res.status(400).json({ error: '无效的用户名或对局 ID' })
      return
    }
    const viewer = getUser(req)
    const result = options.communityStore.listComments(
      { kind: 'match', handle: handleCheck.value, clientId: idCheck.value },
      viewer?.id ?? null,
      isAdminRequest(req),
    )
    if (!result.ok) {
      sendCommunityError(res, result)
      return
    }
    res.status(200).json({
      commentsEnabled: result.commentsEnabled,
      totalCount: result.totalCount,
      canModerate: result.canModerate,
      isOwner: result.isOwner,
      items: result.items,
    })
  })

  router.post(
    '/api/community/matches/:handle/:clientId/comments',
    requireWriteOrigin,
    requireUser,
    express.json({ limit: '32kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      if (!checkWriteRateLimit(req, res, 'comment', user.id)) return
      const handleCheck = validateHandleParam(req.params.handle)
      const idCheck = validateClientId(req.params.clientId)
      if (!handleCheck.ok || !idCheck.ok) {
        res.status(400).json({ error: '无效的用户名或对局 ID' })
        return
      }
      const inputCheck = validateCreateCommentInput(req.body)
      if (!inputCheck.ok) {
        res.status(inputCheck.status).json({ error: inputCheck.error })
        return
      }
      const result = options.communityStore.createComment(
        { kind: 'match', handle: handleCheck.value, clientId: idCheck.value },
        user,
        inputCheck.value,
      )
      if (!result.ok) {
        sendCommunityError(res, result)
        return
      }
      res.status(201).json({ comment: result.comment })
    },
  )

  // ---- Share comments (guest read-only, logged-in post) ----
  router.get('/api/community/shares/:slug/comments', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const slugCheck = validateShareSlugParam(req.params.slug)
    if (!slugCheck.ok) {
      res.status(slugCheck.status).json({ error: slugCheck.error })
      return
    }
    const viewer = getUser(req)
    const result = options.communityStore.listComments(
      { kind: 'share', slug: slugCheck.value, passcode: readSharePasscodeHeader(req) },
      viewer?.id ?? null,
      isAdminRequest(req),
    )
    if (!result.ok) {
      sendCommunityError(res, result)
      return
    }
    res.status(200).json({
      commentsEnabled: result.commentsEnabled,
      totalCount: result.totalCount,
      canModerate: result.canModerate,
      isOwner: result.isOwner,
      items: result.items,
    })
  })

  router.post(
    '/api/community/shares/:slug/comments',
    requireWriteOrigin,
    requireUser,
    express.json({ limit: '32kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      if (!checkWriteRateLimit(req, res, 'comment', user.id)) return
      const slugCheck = validateShareSlugParam(req.params.slug)
      if (!slugCheck.ok) {
        res.status(slugCheck.status).json({ error: slugCheck.error })
        return
      }
      const inputCheck = validateCreateCommentInput(req.body)
      if (!inputCheck.ok) {
        res.status(inputCheck.status).json({ error: inputCheck.error })
        return
      }
      const result = options.communityStore.createComment(
        { kind: 'share', slug: slugCheck.value, passcode: readSharePasscodeHeader(req) },
        user,
        inputCheck.value,
      )
      if (!result.ok) {
        sendCommunityError(res, result)
        return
      }
      res.status(201).json({ comment: result.comment })
    },
  )

  // ---- Comment interactions ----
  router.post(
    '/api/community/comments/:commentId/like',
    requireWriteOrigin,
    requireUser,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      if (!checkWriteRateLimit(req, res, 'like', user.id)) return
      const idCheck = validateUuidLikeId(req.params.commentId, '评论 ID')
      if (!idCheck.ok) {
        res.status(idCheck.status).json({ error: idCheck.error })
        return
      }
      const result = options.communityStore.toggleCommentLike(idCheck.value, user.id)
      if (!result.ok) {
        sendCommunityError(res, result)
        return
      }
      res.status(200).json({ liked: result.liked, likeCount: result.likeCount })
    },
  )

  router.patch(
    '/api/community/comments/:commentId/pin',
    requireWriteOrigin,
    requireUser,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const idCheck = validateUuidLikeId(req.params.commentId, '评论 ID')
      if (!idCheck.ok) {
        res.status(idCheck.status).json({ error: idCheck.error })
        return
      }
      const bodyCheck = validatePinCommentInput(req.body)
      if (!bodyCheck.ok) {
        res.status(bodyCheck.status).json({ error: bodyCheck.error })
        return
      }
      const result = options.communityStore.toggleCommentPin(
        idCheck.value,
        user.id,
        bodyCheck.value.pinned,
      )
      if (!result.ok) {
        sendCommunityError(res, result)
        return
      }
      res.status(200).json({ pinned: result.pinned })
    },
  )

  router.delete('/api/community/comments/:commentId', requireWriteOrigin, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const user = getUser(req)
    const isAdmin = isAdminRequest(req)
    if (!user && !isAdmin) {
      res.status(401).json({ error: '请先登录云端账号' })
      return
    }
    const idCheck = validateUuidLikeId(req.params.commentId, '评论 ID')
    if (!idCheck.ok) {
      res.status(idCheck.status).json({ error: idCheck.error })
      return
    }
    const result = options.communityStore.deleteComment(idCheck.value, {
      userId: user?.id ?? null,
      isAdmin,
    })
    if (!result.ok) {
      sendCommunityError(res, result)
      return
    }
    res.status(200).json({ ok: true, id: result.id })
  })

  // ---- Seat claims ----
  router.get('/api/community/matches/:handle/:clientId/claims', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const handleCheck = validateHandleParam(req.params.handle)
    const idCheck = validateClientId(req.params.clientId)
    if (!handleCheck.ok || !idCheck.ok) {
      res.status(400).json({ error: '无效的用户名或对局 ID' })
      return
    }
    const viewer = getUser(req)
    const result = options.communityStore.listClaims(
      { kind: 'match', handle: handleCheck.value, clientId: idCheck.value },
      viewer,
    )
    if (!result.ok) {
      sendCommunityError(res, result)
      return
    }
    res.status(200).json({
      claimMode: result.claimMode,
      isOwner: result.isOwner,
      seats: result.seats,
      pendingClaims: result.pendingClaims,
      myClaim: result.myClaim,
      suggestedSeatPlayerIds: result.suggestedSeatPlayerIds,
    })
  })

  router.post(
    '/api/community/matches/:handle/:clientId/claims',
    requireWriteOrigin,
    requireUser,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      if (!checkWriteRateLimit(req, res, 'claim', user.id)) return
      const handleCheck = validateHandleParam(req.params.handle)
      const idCheck = validateClientId(req.params.clientId)
      if (!handleCheck.ok || !idCheck.ok) {
        res.status(400).json({ error: '无效的用户名或对局 ID' })
        return
      }
      const inputCheck = validateCreateClaimInput(req.body)
      if (!inputCheck.ok) {
        res.status(inputCheck.status).json({ error: inputCheck.error })
        return
      }
      const result = options.communityStore.createClaim(
        { kind: 'match', handle: handleCheck.value, clientId: idCheck.value },
        user,
        inputCheck.value,
      )
      if (!result.ok) {
        sendCommunityError(res, result)
        return
      }
      res.status(201).json({ claim: result.claim, autoApproved: result.autoApproved })
    },
  )

  router.get('/api/community/shares/:slug/claims', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const slugCheck = validateShareSlugParam(req.params.slug)
    if (!slugCheck.ok) {
      res.status(slugCheck.status).json({ error: slugCheck.error })
      return
    }
    const viewer = getUser(req)
    const result = options.communityStore.listClaims(
      { kind: 'share', slug: slugCheck.value, passcode: readSharePasscodeHeader(req) },
      viewer,
    )
    if (!result.ok) {
      sendCommunityError(res, result)
      return
    }
    res.status(200).json({
      claimMode: result.claimMode,
      isOwner: result.isOwner,
      seats: result.seats,
      pendingClaims: result.pendingClaims,
      myClaim: result.myClaim,
      suggestedSeatPlayerIds: result.suggestedSeatPlayerIds,
    })
  })

  router.post(
    '/api/community/shares/:slug/claims',
    requireWriteOrigin,
    requireUser,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      if (!checkWriteRateLimit(req, res, 'claim', user.id)) return
      const slugCheck = validateShareSlugParam(req.params.slug)
      if (!slugCheck.ok) {
        res.status(slugCheck.status).json({ error: slugCheck.error })
        return
      }
      const inputCheck = validateCreateClaimInput(req.body)
      if (!inputCheck.ok) {
        res.status(inputCheck.status).json({ error: inputCheck.error })
        return
      }
      const result = options.communityStore.createClaim(
        { kind: 'share', slug: slugCheck.value, passcode: readSharePasscodeHeader(req) },
        user,
        inputCheck.value,
      )
      if (!result.ok) {
        sendCommunityError(res, result)
        return
      }
      res.status(201).json({ claim: result.claim, autoApproved: result.autoApproved })
    },
  )

  router.get('/api/community/claims/incoming', requireUser, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const user = res.locals.authUser as AuthUser
    res.status(200).json(options.communityStore.listIncomingClaims(user.id))
  })

  router.patch(
    '/api/community/claims/:claimId',
    requireWriteOrigin,
    requireUser,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const idCheck = validateUuidLikeId(req.params.claimId, '认领 ID')
      if (!idCheck.ok) {
        res.status(idCheck.status).json({ error: idCheck.error })
        return
      }
      const actionCheck = validateClaimActionInput(req.body)
      if (!actionCheck.ok) {
        res.status(actionCheck.status).json({ error: actionCheck.error })
        return
      }
      const result = options.communityStore.actOnClaim(idCheck.value, user.id, actionCheck.value)
      if (!result.ok) {
        sendCommunityError(res, result)
        return
      }
      res.status(200).json({ claim: result.claim })
    },
  )

  // ---- Claimed matches & player stats ----
  router.get('/api/community/me/claimed-matches', requireUser, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const user = res.locals.authUser as AuthUser
    res.status(200).json(options.communityStore.listClaimedMatchesForUser(user.id))
  })

  router.get('/api/community/profiles/:handle/claimed-matches', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const handleCheck = validateHandleParam(req.params.handle)
    if (!handleCheck.ok) {
      res.status(handleCheck.status).json({ error: handleCheck.error })
      return
    }
    const viewer = getUser(req)
    const result = options.communityStore.listClaimedMatchesByHandle(
      handleCheck.value,
      viewer?.id ?? null,
    )
    if (!result.ok) {
      sendCommunityError(res, result)
      return
    }
    res.status(200).json({
      items: result.items,
      total: result.total,
      stats: result.stats,
    })
  })

  // ---- Notifications ----
  router.get('/api/community/notifications', requireUser, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const user = res.locals.authUser as AuthUser
    res.status(200).json(options.communityStore.listNotifications(user.id))
  })

  // Must precede /api/community/notifications/:id/read
  router.post(
    '/api/community/notifications/read-all',
    requireWriteOrigin,
    requireUser,
    (_req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const result = options.communityStore.markAllNotificationsRead(user.id)
      res.status(200).json({ ok: true, updatedCount: result.updatedCount })
    },
  )

  router.post(
    '/api/community/notifications/:id/read',
    requireWriteOrigin,
    requireUser,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const idCheck = validateUuidLikeId(req.params.id, '通知 ID')
      if (!idCheck.ok) {
        res.status(idCheck.status).json({ error: idCheck.error })
        return
      }
      const result = options.communityStore.markNotificationRead(user.id, idCheck.value)
      if (!result.ok) {
        sendCommunityError(res, result)
        return
      }
      res.status(200).json({ ok: true, id: result.id, readAt: result.readAt })
    },
  )

  // ---- Admin comment moderation ----
  router.get('/api/admin/comments', requireAdminAuth, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const query = parseAdminCommentsQuery(req.query as Record<string, unknown>)
    res.status(200).json(options.communityStore.listAdminComments(query))
  })

  router.delete(
    '/api/admin/comments/:commentId',
    requireAdminWriteOrigin,
    requireAdminAuth,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const idCheck = validateUuidLikeId(req.params.commentId, '评论 ID')
      if (!idCheck.ok) {
        res.status(idCheck.status).json({ error: idCheck.error })
        return
      }
      const result = options.communityStore.deleteComment(idCheck.value, {
        userId: null,
        isAdmin: true,
      })
      if (!result.ok) {
        sendCommunityError(res, result)
        return
      }
      res.status(200).json({ ok: true, id: result.id })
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
