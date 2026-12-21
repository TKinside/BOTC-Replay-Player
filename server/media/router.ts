import express from 'express'
import {
  hashSessionToken,
  isAllowedWriteOrigin,
  parseCookies,
} from '../announcements/auth.ts'
import { USER_SESSION_COOKIE_NAME, type UserAccountStore } from '../accounts/db.ts'
import type { AuthUser } from '../accounts/schema.ts'
import type { CosClient } from '../cos/client.ts'
import type { MediaStore } from './db.ts'
import {
  buildCosPublicUrl,
  getMaxBytesForMediaKind,
  PRESIGN_EXPIRES_SEC,
  validatePresignInput,
} from './schema.ts'

export interface MediaRouterOptions {
  mediaStore: MediaStore
  userStore: Pick<UserAccountStore, 'findValidUserSession'>
  cosClient: CosClient
  allowedOrigins?: readonly string[]
}

/** Mount Phase 4 Tencent COS direct-upload media endpoints. */
export function createMediaRouter(options: MediaRouterOptions): express.Router {
  const router = express.Router()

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

  const requireUser: express.RequestHandler = (req, res, next) => {
    const cookies = parseCookies(req.headers.cookie)
    const token = cookies[USER_SESSION_COOKIE_NAME]
    if (!token) {
      res.status(401).json({ error: '请先登录云端账号' })
      return
    }
    const user = options.userStore.findValidUserSession(hashSessionToken(token))
    if (!user) {
      res.status(401).json({ error: '请先登录云端账号' })
      return
    }
    res.locals.authUser = user
    next()
  }

  router.post(
    '/api/media/presign',
    requireWriteOrigin,
    requireUser,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      if (!options.cosClient.config.mediaConfigured) {
        res.status(503).json({ error: '云端图片存储未配置' })
        return
      }
      const checked = validatePresignInput(req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      const user = res.locals.authUser as AuthUser
      const pending = options.mediaStore.createPendingAsset({
        userId: user.id,
        ...checked.value,
      })
      if (!pending.ok) {
        res.status(pending.status).json({ error: pending.error })
        return
      }
      const putUrl = options.cosClient.presignPutUrl(
        options.cosClient.config.mediaBucket,
        pending.asset.cosKey,
        checked.value.contentType,
        PRESIGN_EXPIRES_SEC,
      )
      const publicUrl = buildCosPublicUrl(options.cosClient.config, pending.asset.cosKey)
      res.status(201).json({
        assetId: pending.asset.id,
        cosKey: pending.asset.cosKey,
        putUrl,
        publicUrl,
        contentType: checked.value.contentType,
        expiresSec: PRESIGN_EXPIRES_SEC,
      })
    },
  )

  router.post(
    '/api/media/:assetId/confirm',
    requireWriteOrigin,
    requireUser,
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      if (!options.cosClient.config.mediaConfigured) {
        res.status(503).json({ error: '云端图片存储未配置' })
        return
      }
      const user = res.locals.authUser as AuthUser
      const assetId = typeof req.params.assetId === 'string' ? req.params.assetId.trim() : ''
      const asset = options.mediaStore.getAssetById(assetId)
      if (!asset || asset.userId !== user.id) {
        res.status(404).json({ error: '找不到对应的上传记录' })
        return
      }
      if (asset.status !== 'pending') {
        res.status(409).json({ error: '该图片记录已确认或已删除' })
        return
      }

      const head = await options.cosClient.headObject(
        options.cosClient.config.mediaBucket,
        asset.cosKey,
      )
      if (!head.ok) {
        res.status(400).json({ error: '云端未检测到已上传的图片文件' })
        return
      }

      const maxAllowed = getMaxBytesForMediaKind(asset.kind)
      if (head.size <= 0) {
        await options.cosClient
          .deleteObject(options.cosClient.config.mediaBucket, asset.cosKey)
          .catch(() => undefined)
        options.mediaStore.markAssetDeleted(asset.id)
        res.status(400).json({ error: '上传的图片文件为空' })
        return
      }
      if (head.size > maxAllowed) {
        await options.cosClient
          .deleteObject(options.cosClient.config.mediaBucket, asset.cosKey)
          .catch(() => undefined)
        options.mediaStore.markAssetDeleted(asset.id)
        res.status(413).json({ error: '上传的图片文件超出大小限制' })
        return
      }

      const confirmed = options.mediaStore.confirmPendingAsset({
        userId: user.id,
        assetId: asset.id,
        actualSize: head.size,
      })
      if (!confirmed.ok) {
        if (confirmed.status === 413) {
          await options.cosClient
            .deleteObject(options.cosClient.config.mediaBucket, asset.cosKey)
            .catch(() => undefined)
        }
        res.status(confirmed.status).json({ error: confirmed.error })
        return
      }

      const publicUrl = buildCosPublicUrl(options.cosClient.config, confirmed.asset.cosKey)
      const avatarUrl = buildCosPublicUrl(options.cosClient.config, confirmed.avatarKey)
      res.status(200).json({
        asset: confirmed.asset,
        publicUrl,
        usedMediaBytes: confirmed.usedMediaBytes,
        quotaMediaBytes: confirmed.quotaMediaBytes,
        avatarUrl,
      })
    },
  )

  router.delete(
    '/api/media/avatar',
    requireWriteOrigin,
    requireUser,
    async (_req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const cleared = options.mediaStore.clearAvatar(user.id)
      if (options.cosClient.config.mediaConfigured) {
        for (const key of cleared.deletedKeys) {
          await options.cosClient
            .deleteObject(options.cosClient.config.mediaBucket, key)
            .catch(() => undefined)
        }
      }
      res.status(200).json({
        ok: true,
        avatarUrl: null,
        usedMediaBytes: cleared.usedMediaBytes,
        quotaMediaBytes: cleared.quotaMediaBytes,
      })
    },
  )

  router.delete(
    '/api/media/:assetId',
    requireWriteOrigin,
    requireUser,
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const assetId = typeof req.params.assetId === 'string' ? req.params.assetId.trim() : ''
      const removed = options.mediaStore.deleteUserAsset(user.id, assetId)
      if (!removed) {
        res.status(404).json({ error: '找不到该图片资源' })
        return
      }
      if (options.cosClient.config.mediaConfigured) {
        await options.cosClient
          .deleteObject(options.cosClient.config.mediaBucket, removed.asset.cosKey)
          .catch(() => undefined)
      }
      res.status(200).json({
        ok: true,
        usedMediaBytes: removed.usedMediaBytes,
        quotaMediaBytes: removed.quotaMediaBytes,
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
