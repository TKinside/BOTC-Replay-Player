import type express from 'express'
import {
  hashSessionToken,
  isAllowedWriteOrigin,
  parseCookies,
} from '../announcements/auth.ts'
import { USER_SESSION_COOKIE_NAME, type UserAccountStore } from '../accounts/db.ts'
import type { AuthUser } from '../accounts/schema.ts'

export const MOBILE_APP_CLIENT_HEADER = 'x-botc-client'
export const MOBILE_APP_CLIENT_VALUE = 'mobile-app'

export type UserSessionTokenSource = 'bearer' | 'cookie'

export interface ExtractedUserSessionToken {
  token: string
  source: UserSessionTokenSource
}

export interface WriteOriginGuardOptions {
  allowedOrigins?: readonly string[]
  allowUnauthenticatedMobileClient?: boolean
  errorMessage?: string
}

/** Resolve the effective Host header respecting Express `trust proxy`. */
export function resolveRequestHostHeader(req: express.Request): string | undefined {
  if (
    typeof req.headers['x-forwarded-host'] === 'string' &&
    req.app?.get('trust proxy')
  ) {
    return req.headers['x-forwarded-host']
  }
  return req.headers.host
}

/**
 * Extract the user session token from an incoming request.
 * Prioritizes `Authorization: Bearer <token>` over the `botc_user_session` cookie
 * so an invalid Bearer token can never fall back to an auto-attached browser cookie.
 */
export function extractUserSessionToken(
  req: Pick<express.Request, 'headers'>,
): ExtractedUserSessionToken | null {
  const rawAuth = req.headers.authorization
  const authValue = Array.isArray(rawAuth) ? rawAuth[0] : rawAuth
  if (typeof authValue === 'string') {
    const trimmed = authValue.trim()
    if (/^bearer\s+/i.test(trimmed)) {
      const token = trimmed.replace(/^bearer\s+/i, '').trim()
      if (token && !/\s/.test(token)) {
        return { token, source: 'bearer' }
      }
      return null
    }
  }

  const rawCookie = req.headers.cookie
  const cookieHeader = Array.isArray(rawCookie) ? rawCookie.join('; ') : rawCookie
  const cookies = parseCookies(cookieHeader)
  const cookieToken = cookies[USER_SESSION_COOKIE_NAME]?.trim()
  if (cookieToken) {
    return { token: cookieToken, source: 'cookie' }
  }
  return null
}

/** Check whether the request declares itself as the native mobile app client. */
export function isMobileAppClient(req: Pick<express.Request, 'headers'>): boolean {
  const raw = req.headers[MOBILE_APP_CLIENT_HEADER]
  const value = Array.isArray(raw) ? raw[0] : raw
  if (typeof value !== 'string') return false
  return value.trim().toLowerCase() === MOBILE_APP_CLIENT_VALUE
}

/**
 * Determine whether an auth endpoint may include `sessionToken` in its JSON payload.
 * Never returns `sessionToken` to browser clients or requests carrying an invalid `Origin`.
 */
export function shouldReturnMobileSessionToken(
  req: express.Request,
  allowedOrigins?: readonly string[],
): boolean {
  if (!isMobileAppClient(req)) return false
  if (req.headers.origin !== undefined) {
    const originHeader = Array.isArray(req.headers.origin)
      ? req.headers.origin[0]
      : req.headers.origin
    return isAllowedWriteOrigin(originHeader, resolveRequestHostHeader(req), allowedOrigins)
  }
  return true
}

/** Resolve and validate the current authenticated user via Bearer token or Cookie. */
export function resolveAuthenticatedUser(
  req: Pick<express.Request, 'headers'>,
  userStore: Pick<UserAccountStore, 'findValidUserSession'>,
): { user: AuthUser; tokenHash: string; source: UserSessionTokenSource } | null {
  const extracted = extractUserSessionToken(req)
  if (!extracted) return null
  const tokenHash = hashSessionToken(extracted.token)
  const user = userStore.findValidUserSession(tokenHash)
  return user ? { user, tokenHash, source: extracted.source } : null
}

/**
 * CSRF & Origin guard for state-changing user APIs.
 * - Any request carrying an `Origin` header is ALWAYS strictly checked by `isAllowedWriteOrigin`.
 * - Origin-less requests are allowed only when carrying a Bearer token or (when opted in)
 *   explicitly identifying as the native mobile client (`X-Botc-Client: mobile-app`).
 * - Browser cookie-only CSRF requests without a valid `Origin` are always rejected with 403.
 */
export function createWriteOriginGuard(
  options: WriteOriginGuardOptions = {},
): express.RequestHandler {
  const errorMessage = options.errorMessage ?? '非法请求来源（Origin 校验失败）'
  return (req, res, next) => {
    const hostHeader = resolveRequestHostHeader(req)
    if (req.headers.origin !== undefined) {
      const originHeader = Array.isArray(req.headers.origin)
        ? req.headers.origin[0]
        : req.headers.origin
      if (!isAllowedWriteOrigin(originHeader, hostHeader, options.allowedOrigins)) {
        res.status(403).json({ error: errorMessage })
        return
      }
      next()
      return
    }

    const extracted = extractUserSessionToken(req)
    if (extracted?.source === 'bearer') {
      next()
      return
    }

    if (options.allowUnauthenticatedMobileClient && isMobileAppClient(req)) {
      next()
      return
    }

    res.status(403).json({ error: errorMessage })
  }
}
