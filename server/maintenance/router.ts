import express from 'express'
import { isAllowedWriteOrigin } from '../announcements/auth.ts'
import type { AnnouncementStore } from '../announcements/db.ts'
import { hasValidAdminSession } from './gate.ts'
import {
  FALLBACK_MAINTENANCE_TEMPLATE_HTML,
  renderFullShutdownPageHtml,
} from './pageHtml.ts'
import {
  MAX_MAINTENANCE_MESSAGE_LENGTH,
  validateMaintenanceInput,
  type MaintenanceStore,
} from './store.ts'

export interface MaintenanceRouterOptions {
  store: MaintenanceStore
  adminSessionStore: Pick<AnnouncementStore, 'findValidSession'>
  allowedOrigins?: readonly string[]
  templateHtml?: string
}

/** Admin API router for inspecting, previewing, and toggling manual maintenance mode. */
export function createMaintenanceRouter(
  options: MaintenanceRouterOptions,
): express.Router {
  const router = express.Router()
  const templateHtml = options.templateHtml ?? FALLBACK_MAINTENANCE_TEMPLATE_HTML

  const requireWriteOrigin: express.RequestHandler = (req, res, next) => {
    const hostHeader =
      typeof req.headers['x-forwarded-host'] === 'string' &&
      req.app.get('trust proxy')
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

  const requireAdminAuth: express.RequestHandler = (req, res, next) => {
    if (!hasValidAdminSession(req, options.adminSessionStore)) {
      res.status(401).json({ error: '未登录或管理员会话已过期' })
      return
    }
    next()
  }

  router.get('/api/admin/settings/maintenance', requireAdminAuth, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.status(200).json({ maintenance: options.store.get() })
  })

  router.get(
    '/api/admin/settings/maintenance/preview',
    requireAdminAuth,
    (req, res) => {
      const current = options.store.get()
      const hasMessageParam = typeof req.query.message === 'string'
      const hasEtaParam = typeof req.query.expectedEndAt === 'string'

      const message = hasMessageParam
        ? (req.query.message as string).trim().slice(0, MAX_MAINTENANCE_MESSAGE_LENGTH)
        : current.message

      let expectedEndAt: string | null = current.expectedEndAt
      if (hasEtaParam) {
        const rawEta = (req.query.expectedEndAt as string).trim()
        if (!rawEta) {
          expectedEndAt = null
        } else {
          const parsedMs = Date.parse(rawEta)
          expectedEndAt = Number.isFinite(parsedMs)
            ? new Date(parsedMs).toISOString()
            : null
        }
      }

      const html = renderFullShutdownPageHtml(
        templateHtml,
        { message, expectedEndAt },
        { preview: true },
      )
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.status(200).type('html').send(html)
    },
  )

  router.put(
    '/api/admin/settings/maintenance',
    express.json({ limit: '8kb' }),
    requireWriteOrigin,
    requireAdminAuth,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      const validated = validateMaintenanceInput(req.body)
      if (!validated.ok) {
        res.status(400).json({ error: validated.error })
        return
      }
      const next = options.store.set(validated.value)
      res.status(200).json({ maintenance: next })
    },
  )

  return router
}
