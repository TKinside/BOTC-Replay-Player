import type express from 'express'
import {
  hashSessionToken,
  parseCookies,
  SESSION_COOKIE_NAME,
} from '../announcements/auth.ts'
import type { AnnouncementStore } from '../announcements/db.ts'
import type { MaintenanceState, MaintenanceStore } from './store.ts'

export interface PublicMaintenanceState {
  message: string
  expectedEndAt: string | null
  startedAt: string
  bypass: boolean
}

const PASSTHROUGH_PREFIXES = [
  '/api/health',
  '/api/capabilities',
  '/api/announcements',
  '/api/image-proxy',
  '/api/vision-proxy',
] as const

function matchesPrefix(reqPath: string, prefix: string): boolean {
  return reqPath === prefix || reqPath.startsWith(`${prefix}/`)
}

/** Check whether the incoming request carries a valid admin session cookie. */
export function hasValidAdminSession(
  req: express.Request,
  adminSessionStore: Pick<AnnouncementStore, 'findValidSession'>,
): boolean {
  const cookies = parseCookies(req.headers.cookie)
  const token = cookies[SESSION_COOKIE_NAME]
  if (!token) return false
  return Boolean(adminSessionStore.findValidSession(hashSessionToken(token)))
}

/** Project internal maintenance state to the public shape returned in capabilities / 503 payloads. */
export function toPublicMaintenanceState(
  state: MaintenanceState,
  bypass: boolean,
): PublicMaintenanceState | null {
  if (!state.enabled) return null
  return {
    message: state.message,
    expectedEndAt: state.expectedEndAt,
    startedAt: state.startedAt ?? state.updatedAt ?? new Date(0).toISOString(),
    bypass,
  }
}

export function computeRetryAfterSeconds(
  expectedEndAt: string | null,
  nowMs: number = Date.now(),
): number {
  if (!expectedEndAt) return 300
  const targetMs = Date.parse(expectedEndAt)
  if (!Number.isFinite(targetMs)) return 300
  const diffSec = Math.ceil((targetMs - nowMs) / 1000)
  return Math.max(30, diffSec)
}

export interface MaintenanceGateOptions {
  store: MaintenanceStore
  adminSessionStore: Pick<AnnouncementStore, 'findValidSession'>
}

/** Express middleware returning HTTP 503 for non-exempt `/api/*` requests during manual maintenance. */
export function createMaintenanceGate(
  options: MaintenanceGateOptions,
): express.RequestHandler {
  return (req, res, next) => {
    if (!req.path.startsWith('/api/')) {
      next()
      return
    }
    const state = options.store.get()
    if (!state.enabled) {
      next()
      return
    }
    if (matchesPrefix(req.path, '/api/admin')) {
      next()
      return
    }
    for (const prefix of PASSTHROUGH_PREFIXES) {
      if (matchesPrefix(req.path, prefix)) {
        next()
        return
      }
    }
    if (hasValidAdminSession(req, options.adminSessionStore)) {
      next()
      return
    }

    const retryAfter = computeRetryAfterSeconds(state.expectedEndAt)
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Retry-After', String(retryAfter))
    res.status(503).json({
      error: '云端服务维护中，请稍后再试',
      code: 'maintenance',
      maintenance: toPublicMaintenanceState(state, false),
    })
  }
}
