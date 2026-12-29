import fs from 'node:fs'
import path from 'node:path'
import express from 'express'
import {
  hashSessionToken,
  isAllowedWriteOrigin,
  parseCookies,
} from '../announcements/auth.ts'
import type { AnnouncementStore } from '../announcements/db.ts'
import {
  USER_SESSION_COOKIE_NAME,
  type UserAccountStore,
} from '../accounts/db.ts'
import type { AuthUser, ExperimentalFeatureKey } from '../accounts/schema.ts'
import { hasValidAdminSession } from '../maintenance/gate.ts'
import type { MakerStore } from './db.ts'
import {
  isSafeCoverFilename,
  resolveCoverMimeFromFilename,
  saveMakerCoverImage,
  unlinkCoverIfPresent,
  validateAdminCommunityPatch,
  validateCommunityScriptInput,
  validateCreateRolePackInput,
  validateUpdateRolePackInput,
} from './schema.ts'

export interface MakerRouterOptions {
  store: MakerStore
  userStore: UserAccountStore
  adminSessionStore: Pick<AnnouncementStore, 'findValidSession'>
  coversDir: string
  allowedOrigins?: readonly string[]
}

function getHostHeader(req: express.Request): string | undefined {
  return typeof req.headers['x-forwarded-host'] === 'string' && req.app.get('trust proxy')
    ? req.headers['x-forwarded-host']
    : req.headers.host
}

/** Express router for Script Maker community scripts, cover images, and admin expansion role packs. */
export function createMakerRouter(options: MakerRouterOptions): express.Router {
  const router = express.Router()

  const requireWriteOrigin: express.RequestHandler = (req, res, next) => {
    if (!isAllowedWriteOrigin(req.headers.origin, getHostHeader(req), options.allowedOrigins)) {
      res.status(403).json({ error: '非法请求来源（Origin 校验失败）' })
      return
    }
    next()
  }

  const getOptionalUser = (req: express.Request): AuthUser | null => {
    const cookies = parseCookies(req.headers.cookie)
    const token = cookies[USER_SESSION_COOKIE_NAME]
    if (!token) return null
    return options.userStore.findValidUserSession(hashSessionToken(token))
  }

  const requireAuthenticatedUser: express.RequestHandler = (req, res, next) => {
    const user = getOptionalUser(req)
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

  const requireScriptMaker = [
    requireAuthenticatedUser,
    requireExperimentalFeature('script_maker'),
  ]

  const requireAdminAuth: express.RequestHandler = (req, res, next) => {
    if (!hasValidAdminSession(req, options.adminSessionStore)) {
      res.status(401).json({ error: '未登录或管理员会话已过期' })
      return
    }
    next()
  }

  // Public immutable serve of validated script cover images (for QR share pages)
  router.get('/api/maker/covers/:filename', (req, res) => {
    const filename = req.params.filename ?? ''
    if (!isSafeCoverFilename(filename)) {
      res.status(404).end()
      return
    }
    const mime = resolveCoverMimeFromFilename(filename)
    if (!mime) {
      res.status(404).end()
      return
    }
    const fullPath = path.resolve(options.coversDir, filename)
    if (!fs.existsSync(fullPath)) {
      res.status(404).end()
      return
    }
    res.setHeader('Content-Type', mime)
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.sendFile(fullPath, { dotfiles: 'allow' })
  })

  // Public read-only detail endpoint for published QR code share pages (`/maker/s/:slug`)
  router.get('/api/maker/community/:slug', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const slug = (req.params.slug ?? '').trim().toLowerCase()
    if (!slug || !/^[a-z0-9_-]{4,32}$/.test(slug)) {
      res.status(404).json({ error: '未找到该公开剧本' })
      return
    }
    const viewer = getOptionalUser(req)
    const item = options.store.getCommunityScriptBySlug(slug, {
      incrementView: true,
      includeHiddenForUserId: viewer?.id ?? null,
    })
    if (!item) {
      res.status(404).json({ error: '未找到该公开剧本或已下架' })
      return
    }
    res.status(200).json({ item })
  })

  // --- Experimental user endpoints ---
  router.get('/api/maker/role-packs', ...requireScriptMaker, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const items = options.store.listRolePacks({ enabledOnly: true, includeRoles: true })
    res.status(200).json({ items })
  })

  router.get('/api/maker/community', ...requireScriptMaker, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const user = res.locals.authUser as AuthUser
    const scopeRaw = typeof req.query.scope === 'string' ? req.query.scope : 'all'
    const scope = scopeRaw === 'mine' || scopeRaw === 'bookmarked' ? scopeRaw : 'all'
    const sortRaw = typeof req.query.sort === 'string' ? req.query.sort : 'latest'
    const sort = sortRaw === 'popular' || sortRaw === 'bookmarked' ? sortRaw : 'latest'
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 30
    const offset = typeof req.query.offset === 'string' ? Number(req.query.offset) : 0
    const result = options.store.listCommunityScripts({
      viewerUserId: user.id,
      search: typeof req.query.q === 'string' ? req.query.q : undefined,
      roleSet: typeof req.query.roleSet === 'string' ? req.query.roleSet : undefined,
      difficulty: typeof req.query.difficulty === 'string' ? req.query.difficulty : undefined,
      scope,
      sort,
      limit: Number.isFinite(limit) ? limit : 30,
      offset: Number.isFinite(offset) ? offset : 0,
    })
    res.status(200).json(result)
  })

  router.post(
    '/api/maker/covers',
    requireWriteOrigin,
    ...requireScriptMaker,
    express.raw({
      type: ['image/png', 'image/jpeg', 'image/webp'],
      limit: '1600kb',
    }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      if (!Buffer.isBuffer(req.body)) {
        res.status(400).json({ error: '请上传 PNG、JPEG 或 WebP 图片二进制内容' })
        return
      }
      const saved = saveMakerCoverImage(options.coversDir, req.body)
      if (!saved.ok) {
        res.status(saved.status).json({ error: saved.error })
        return
      }
      res.status(201).json(saved)
    },
  )

  router.post(
    '/api/maker/community',
    requireWriteOrigin,
    ...requireScriptMaker,
    express.json({ limit: '900kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      const validated = validateCommunityScriptInput(req.body)
      if (!validated.ok) {
        res.status(validated.status).json({ error: validated.error })
        return
      }
      const user = res.locals.authUser as AuthUser
      const item = options.store.createCommunityScript(user.id, validated.value)
      res.status(201).json({ item })
    },
  )

  router.put(
    '/api/maker/community/:id',
    requireWriteOrigin,
    ...requireScriptMaker,
    express.json({ limit: '900kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      const validated = validateCommunityScriptInput(req.body)
      if (!validated.ok) {
        res.status(validated.status).json({ error: validated.error })
        return
      }
      const user = res.locals.authUser as AuthUser
      const updated = options.store.updateCommunityScript(
        String(req.params.id ?? ''),
        user.id,
        validated.value,
      )
      if (!updated.ok) {
        res.status(updated.status).json({ error: updated.error })
        return
      }
      if (updated.replacedCover) {
        unlinkCoverIfPresent(options.coversDir, updated.replacedCover)
      }
      res.status(200).json({ item: updated.item })
    },
  )

  router.delete(
    '/api/maker/community/:id',
    requireWriteOrigin,
    ...requireScriptMaker,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      const user = res.locals.authUser as AuthUser
      const deleted = options.store.deleteCommunityScript(String(req.params.id ?? ''), user.id)
      if (!deleted.ok) {
        res.status(deleted.status).json({ error: deleted.error })
        return
      }
      unlinkCoverIfPresent(options.coversDir, deleted.deletedCover)
      res.status(200).json({ ok: true })
    },
  )

  router.post(
    '/api/maker/community/:id/like',
    requireWriteOrigin,
    ...requireScriptMaker,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const result = options.store.toggleInteraction(user.id, String(req.params.id ?? ''), 'like')
      if (!result.ok) {
        res.status(result.status).json({ error: result.error })
        return
      }
      res.status(200).json(result)
    },
  )

  router.post(
    '/api/maker/community/:id/bookmark',
    requireWriteOrigin,
    ...requireScriptMaker,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const result = options.store.toggleInteraction(
        user.id,
        String(req.params.id ?? ''),
        'bookmark',
      )
      if (!result.ok) {
        res.status(result.status).json({ error: result.error })
        return
      }
      res.status(200).json(result)
    },
  )

  // --- Admin moderation & expansion role-pack management ---
  router.get('/api/admin/maker/community', requireAdminAuth, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const statusRaw = typeof req.query.status === 'string' ? req.query.status : 'all'
    const status = statusRaw === 'published' || statusRaw === 'hidden' ? statusRaw : 'all'
    const result = options.store.listCommunityScripts({
      status,
      search: typeof req.query.q === 'string' ? req.query.q : undefined,
      limit: 100,
      offset: 0,
    })
    res.status(200).json(result)
  })

  router.patch(
    '/api/admin/maker/community/:id',
    requireWriteOrigin,
    requireAdminAuth,
    express.json({ limit: '8kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const validated = validateAdminCommunityPatch(req.body)
      if (!validated.ok) {
        res.status(validated.status).json({ error: validated.error })
        return
      }
      const patched = options.store.adminPatchCommunityScript(
        String(req.params.id ?? ''),
        validated.value,
      )
      if (!patched.ok) {
        res.status(patched.status).json({ error: patched.error })
        return
      }
      res.status(200).json({ item: patched.item })
    },
  )

  router.delete(
    '/api/admin/maker/community/:id',
    requireWriteOrigin,
    requireAdminAuth,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const deleted = options.store.deleteCommunityScript(String(req.params.id ?? ''), null)
      if (!deleted.ok) {
        res.status(deleted.status).json({ error: deleted.error })
        return
      }
      unlinkCoverIfPresent(options.coversDir, deleted.deletedCover)
      res.status(200).json({ ok: true })
    },
  )

  router.get('/api/admin/maker/role-packs', requireAdminAuth, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const items = options.store.listRolePacks({ enabledOnly: false, includeRoles: true })
    res.status(200).json({ items })
  })

  router.post(
    '/api/admin/maker/role-packs',
    requireWriteOrigin,
    requireAdminAuth,
    express.json({ limit: '2500kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const validated = validateCreateRolePackInput(req.body)
      if (!validated.ok) {
        res.status(validated.status).json({ error: validated.error })
        return
      }
      const created = options.store.createRolePack(validated.value)
      if (!created.ok) {
        res.status(created.status).json({ error: created.error })
        return
      }
      res.status(201).json({ pack: created.pack })
    },
  )

  router.patch(
    '/api/admin/maker/role-packs/:id',
    requireWriteOrigin,
    requireAdminAuth,
    express.json({ limit: '2500kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const validated = validateUpdateRolePackInput(req.body)
      if (!validated.ok) {
        res.status(validated.status).json({ error: validated.error })
        return
      }
      const updated = options.store.updateRolePack(String(req.params.id ?? ''), validated.value)
      if (!updated.ok) {
        res.status(updated.status).json({ error: updated.error })
        return
      }
      res.status(200).json({ pack: updated.pack })
    },
  )

  router.delete(
    '/api/admin/maker/role-packs/:id',
    requireWriteOrigin,
    requireAdminAuth,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const deleted = options.store.deleteRolePack(String(req.params.id ?? ''))
      if (!deleted.ok) {
        res.status(deleted.status).json({ error: deleted.error })
        return
      }
      res.status(200).json({ ok: true })
    },
  )

  return router
}
