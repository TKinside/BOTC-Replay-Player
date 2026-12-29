import express from 'express'
import {
  forwardVisionChatCompletion,
  parseAndValidateVisionUrl,
  VisionProxyError,
} from '../api/_lib/visionProxy.ts'
import { createLoginRateLimiter } from './announcements/auth.ts'
import type { UserAccountStore } from './accounts/db.ts'
import {
  createWriteOriginGuard,
  resolveAuthenticatedUser,
} from './auth/requestAuth.ts'

export {
  forwardVisionChatCompletion,
  parseAndValidateVisionUrl,
  VisionProxyError,
}

export interface VisionProxyRouterOptions {
  allowedOrigins?: readonly string[]
  userStore?: Pick<UserAccountStore, 'findValidUserSession'>
  fetchImpl?: typeof fetch
  rateLimitMax?: number
}

/**
 * Create stateless Express routes for optional BYOK vision API relay:
 * - `GET /api/vision-proxy` reports relay availability.
 * - `POST /api/vision-proxy` validates origin, rate-limits per IP, enforces HTTPS + SSRF guards,
 *   and forwards without persisting or logging API keys or image payloads.
 */
export function createVisionProxyRouter(options?: VisionProxyRouterOptions) {
  const router = express.Router()
  const rateLimiter = createLoginRateLimiter({
    windowMs: 15 * 60 * 1000,
    maxAttempts: options?.rateLimitMax ?? 60,
  })
  const requireWriteOrigin = createWriteOriginGuard({
    allowedOrigins: options?.allowedOrigins,
    errorMessage: 'Cross-origin requests are not allowed',
  })

  router.get('/api/vision-proxy', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.status(200).json({ available: true })
  })

  router.post(
    '/api/vision-proxy',
    requireWriteOrigin,
    express.json({ limit: '14mb' }),
    async (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')

      if (options?.userStore) {
        const current = resolveAuthenticatedUser(req, options.userStore)
        if (!current) {
          res.status(401).json({ error: '请先登录云端账号后使用复盘搬家视觉中转' })
          return
        }
      }

      const clientIp = req.ip || req.socket.remoteAddress || 'unknown'
      const rateCheck = rateLimiter.check(clientIp)
      if (!rateCheck.allowed) {
        res.setHeader('Retry-After', String(rateCheck.retryAfterSec))
        res.status(429).json({
          error: 'Too many requests, please retry later',
          retryAfterSec: rateCheck.retryAfterSec,
        })
        return
      }
      rateLimiter.recordFailure(clientIp)

      const payload = (req.body ?? {}) as Record<string, unknown>
      const endpointUrl =
        typeof payload.endpointUrl === 'string' ? payload.endpointUrl : ''
      const apiKey = typeof payload.apiKey === 'string' ? payload.apiKey : ''
      const body = payload.body

      try {
        const result = await forwardVisionChatCompletion({
          endpointUrl,
          apiKey,
          body,
          fetchImpl: options?.fetchImpl,
        })
        res.status(result.status).setHeader('Content-Type', result.contentType).send(result.rawBody)
      } catch (err) {
        let safeHost = 'invalid-url'
        try {
          safeHost = new URL(endpointUrl).hostname
        } catch {
          // keep fallback
        }
        if (err instanceof VisionProxyError) {
          console.warn('[vision-proxy]', err.status, safeHost, err.message)
          res.status(err.status).json({ error: err.message })
          return
        }
        console.warn('[vision-proxy]', 502, safeHost, 'Upstream relay error')
        res.status(502).json({ error: 'Upstream relay error' })
      }
    },
  )

  return router
}
