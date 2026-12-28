import express from 'express'
import {
  hashSessionToken,
  isAllowedWriteOrigin,
  parseCookies,
} from '../announcements/auth.ts'
import { USER_SESSION_COOKIE_NAME, type UserAccountStore } from '../accounts/db.ts'
import type { AuthUser } from '../accounts/schema.ts'
import type { CloudSyncStore } from './db.ts'
import {
  validateClientId,
  validateMatchUpsertBody,
  validatePreferencesUpsertBody,
  validateScriptUpsertBody,
  type SyncTrashKind,
} from './schema.ts'

export interface SyncRouterOptions {
  syncStore: CloudSyncStore
  userStore: Pick<UserAccountStore, 'findValidUserSession'>
  allowedOrigins?: readonly string[]
}

function parseTrashKind(raw: unknown): SyncTrashKind | null {
  return raw === 'matches' || raw === 'scripts' ? raw : null
}

/** Mount authenticated Phase 2 cloud sync, snapshot history, and 30-day trash endpoints. */
export function createSyncRouter(options: SyncRouterOptions): express.Router {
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

  router.get('/api/sync/bootstrap', requireUser, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const user = res.locals.authUser as AuthUser
    const rawSince = typeof req.query.since === 'string' ? req.query.since.trim() : null
    const since =
      rawSince && Number.isFinite(Date.parse(rawSince)) ? rawSince : null
    const rawDedupe = req.query.dedupeScripts
    const dedupeScripts = rawDedupe === '1' || rawDedupe === 'true'
    res.status(200).json(
      options.syncStore.getBootstrap(user, since, undefined, { dedupeScripts }),
    )
  })

  router.put(
    '/api/sync/matches/:clientId',
    requireWriteOrigin,
    requireUser,
    express.json({ limit: '4mb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const idCheck = validateClientId(req.params.clientId)
      if (!idCheck.ok) {
        res.status(idCheck.status).json({ error: idCheck.error })
        return
      }
      const checked = validateMatchUpsertBody(idCheck.value, req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      const result = options.syncStore.upsertMatch(user, checked.value)
      if (!result.ok) {
        res.status(result.status).json(result)
        return
      }
      res.status(result.created ? 201 : 200).json(result)
    },
  )

  router.delete(
    '/api/sync/matches/:clientId',
    requireWriteOrigin,
    requireUser,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const idCheck = validateClientId(req.params.clientId)
      if (!idCheck.ok) {
        res.status(idCheck.status).json({ error: idCheck.error })
        return
      }
      const result = options.syncStore.softDeleteMatch(user, idCheck.value)
      res.status(200).json(result)
    },
  )

  router.get('/api/sync/matches/:clientId/snapshots', requireUser, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const user = res.locals.authUser as AuthUser
    const idCheck = validateClientId(req.params.clientId)
    if (!idCheck.ok) {
      res.status(idCheck.status).json({ error: idCheck.error })
      return
    }
    const items = options.syncStore.listMatchSnapshots(user.id, idCheck.value)
    if (items === null) {
      res.status(404).json({ error: '云端尚无此对局记录' })
      return
    }
    res.status(200).json({ items })
  })

  router.post(
    '/api/sync/matches/:clientId/snapshots',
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
      const result = options.syncStore.createManualMatchSnapshot(user.id, idCheck.value)
      if (!result.ok) {
        res.status(result.status).json({ error: result.error })
        return
      }
      res.status(201).json({ snapshot: result.snapshot, items: result.snapshots })
    },
  )

  router.post(
    '/api/sync/matches/:clientId/snapshots/:snapshotId/restore',
    requireWriteOrigin,
    requireUser,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const idCheck = validateClientId(req.params.clientId)
      const snapCheck = validateClientId(req.params.snapshotId)
      if (!idCheck.ok || !snapCheck.ok) {
        res.status(400).json({ error: '无效的对局或快照 ID' })
        return
      }
      const result = options.syncStore.restoreMatchSnapshot(
        user.id,
        idCheck.value,
        snapCheck.value,
      )
      if (!result.ok) {
        res.status(result.status).json({ error: result.error })
        return
      }
      res.status(200).json(result)
    },
  )

  router.put(
    '/api/sync/scripts/:clientId',
    requireWriteOrigin,
    requireUser,
    express.json({ limit: '4mb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const idCheck = validateClientId(req.params.clientId)
      if (!idCheck.ok) {
        res.status(idCheck.status).json({ error: idCheck.error })
        return
      }
      const checked = validateScriptUpsertBody(idCheck.value, req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      const result = options.syncStore.upsertScript(user, checked.value)
      if (!result.ok) {
        res.status(result.status).json(result)
        return
      }
      res.status(result.created ? 201 : 200).json(result)
    },
  )

  router.delete(
    '/api/sync/scripts/:clientId',
    requireWriteOrigin,
    requireUser,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const idCheck = validateClientId(req.params.clientId)
      if (!idCheck.ok) {
        res.status(idCheck.status).json({ error: idCheck.error })
        return
      }
      const result = options.syncStore.softDeleteScript(user, idCheck.value)
      res.status(200).json(result)
    },
  )

  router.put(
    '/api/sync/preferences',
    requireWriteOrigin,
    requireUser,
    express.json({ limit: '512kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const checked = validatePreferencesUpsertBody(req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      const result = options.syncStore.upsertPreferences(user.id, checked.value)
      if (!result.ok) {
        res.status(result.status).json(result)
        return
      }
      res.status(200).json(result)
    },
  )

  router.get('/api/sync/trash', requireUser, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const user = res.locals.authUser as AuthUser
    res.status(200).json({
      items: options.syncStore.listTrash(user.id),
      usage: options.syncStore.getUsage(user),
    })
  })

  router.post(
    '/api/sync/trash/:kind/:clientId/restore',
    requireWriteOrigin,
    requireUser,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const kind = parseTrashKind(req.params.kind)
      const idCheck = validateClientId(req.params.clientId)
      if (!kind || !idCheck.ok) {
        res.status(400).json({ error: '无效的回收站参数' })
        return
      }
      const result = options.syncStore.restoreTrashItem(user, kind, idCheck.value)
      if (!result.ok) {
        res.status(result.status).json(result)
        return
      }
      res.status(200).json(result)
    },
  )

  router.delete(
    '/api/sync/trash/:kind/:clientId',
    requireWriteOrigin,
    requireUser,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const kind = parseTrashKind(req.params.kind)
      const idCheck = validateClientId(req.params.clientId)
      if (!kind || !idCheck.ok) {
        res.status(400).json({ error: '无效的回收站参数' })
        return
      }
      const purged = options.syncStore.purgeTrashItem(user.id, kind, idCheck.value)
      if (!purged) {
        res.status(404).json({ error: '回收站中找不到该项目' })
        return
      }
      res.status(200).json({ ok: true, usage: options.syncStore.getUsage(user) })
    },
  )

  router.delete(
    '/api/sync/trash',
    requireWriteOrigin,
    requireUser,
    (_req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const user = res.locals.authUser as AuthUser
      const stats = options.syncStore.emptyTrash(user.id)
      res.status(200).json({
        ok: true,
        ...stats,
        usage: options.syncStore.getUsage(user),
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
        res.status(413).json({ error: '同步载荷超出大小限制' })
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
