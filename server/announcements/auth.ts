import crypto from 'node:crypto'

export const SESSION_COOKIE_NAME = 'botc_admin_session'
export const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000
export const SESSION_MAX_AGE_SECONDS = Math.floor(SESSION_TTL_MS / 1000)

const SCRYPT_N = 16384
const SCRYPT_R = 8
const SCRYPT_P = 1
const SCRYPT_KEY_LEN = 64

/** Hash an admin password with random 16-byte salt using Node scrypt. */
export function hashAdminPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex')
  const key = crypto.scryptSync(password, salt, SCRYPT_KEY_LEN, {
    N: SCRYPT_N,
    r: SCRYPT_R,
    p: SCRYPT_P,
    maxmem: 32 * 1024 * 1024,
  })
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt}$${key.toString('hex')}`
}

/** Verify a plaintext password against a stored `scrypt$N$r$p$salt$key` string. */
export function verifyAdminPassword(
  password: string,
  storedHash: string,
): boolean {
  if (
    typeof password !== 'string' ||
    password.length === 0 ||
    typeof storedHash !== 'string'
  ) {
    return false
  }

  const parts = storedHash.trim().split('$')
  if (parts.length !== 6 || parts[0] !== 'scrypt') {
    return false
  }

  const n = Number.parseInt(parts[1] ?? '', 10)
  const r = Number.parseInt(parts[2] ?? '', 10)
  const p = Number.parseInt(parts[3] ?? '', 10)
  const salt = parts[4] ?? ''
  const expectedHex = parts[5] ?? ''

  if (
    !Number.isInteger(n) ||
    n < 1024 ||
    n > 1048576 ||
    (n & (n - 1)) !== 0 ||
    !Number.isInteger(r) ||
    r < 1 ||
    r > 32 ||
    !Number.isInteger(p) ||
    p < 1 ||
    p > 16 ||
    !/^[a-f0-9]{16,}$/i.test(salt) ||
    !/^[a-f0-9]{32,}$/i.test(expectedHex) ||
    expectedHex.length % 2 !== 0
  ) {
    return false
  }

  try {
    const expected = Buffer.from(expectedHex, 'hex')
    const derived = crypto.scryptSync(password, salt, expected.byteLength, {
      N: n,
      r,
      p,
      maxmem: Math.max(32 * 1024 * 1024, 256 * n * r),
    })
    return (
      derived.byteLength === expected.byteLength &&
      crypto.timingSafeEqual(derived, expected)
    )
  } catch {
    return false
  }
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('hex')
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex')
}

export function parseCookies(
  header: string | undefined,
): Record<string, string> {
  const cookies: Record<string, string> = {}
  if (!header) return cookies
  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=')
    if (eqIdx <= 0) continue
    const key = part.slice(0, eqIdx).trim()
    const rawVal = part.slice(eqIdx + 1).trim()
    if (!key) continue
    try {
      cookies[key] = decodeURIComponent(rawVal)
    } catch {
      cookies[key] = rawVal
    }
  }
  return cookies
}

export function resolveCookieSecure(
  rawEnv: string | undefined,
  isProd: boolean,
): boolean {
  if (typeof rawEnv === 'string') {
    const normalized = rawEnv.trim().toLowerCase()
    if (normalized === 'true' || normalized === '1') return true
    if (normalized === 'false' || normalized === '0') return false
  }
  return isProd
}

export function buildSessionCookie(token: string, secure: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Strict',
    `Max-Age=${SESSION_MAX_AGE_SECONDS}`,
  ]
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

export function buildClearSessionCookie(secure: boolean): string {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'HttpOnly',
    'Path=/',
    'SameSite=Strict',
    'Max-Age=0',
  ]
  if (secure) parts.push('Secure')
  return parts.join('; ')
}

export interface LoginRateLimitCheck {
  allowed: boolean
  retryAfterSec: number
}

export interface LoginRateLimiter {
  check: (ip: string, nowMs?: number) => LoginRateLimitCheck
  recordFailure: (ip: string, nowMs?: number) => void
  reset: (ip: string) => void
}

/** Sliding-window IP rate limiter for failed admin login attempts. */
export function createLoginRateLimiter(options?: {
  windowMs?: number
  maxAttempts?: number
}): LoginRateLimiter {
  const windowMs = options?.windowMs ?? 15 * 60 * 1000
  const maxAttempts = options?.maxAttempts ?? 5
  const attempts = new Map<string, number[]>()

  function getActiveAttempts(ip: string, nowMs: number): number[] {
    const list = attempts.get(ip)
    if (!list) return []
    const cutoff = nowMs - windowMs
    const active = list.filter((ts) => ts > cutoff)
    if (active.length === 0) {
      attempts.delete(ip)
    } else if (active.length !== list.length) {
      attempts.set(ip, active)
    }
    return active
  }

  return {
    check(ip, nowMs = Date.now()) {
      const active = getActiveAttempts(ip, nowMs)
      if (active.length < maxAttempts) {
        return { allowed: true, retryAfterSec: 0 }
      }
      const oldest = active[0] ?? nowMs
      const retryAfterSec = Math.max(
        1,
        Math.ceil((oldest + windowMs - nowMs) / 1000),
      )
      return { allowed: false, retryAfterSec }
    },

    recordFailure(ip, nowMs = Date.now()) {
      if (attempts.size > 1000) {
        for (const key of attempts.keys()) {
          getActiveAttempts(key, nowMs)
        }
      }
      const active = getActiveAttempts(ip, nowMs)
      active.push(nowMs)
      attempts.set(ip, active)
    },

    reset(ip) {
      attempts.delete(ip)
    },
  }
}

/** Validate `Origin` header on state-changing admin requests to block cross-site CSRF. */
export function isAllowedWriteOrigin(
  originHeader: string | undefined,
  hostHeader: string | undefined,
  allowedOrigins?: readonly string[],
): boolean {
  if (!originHeader) return false
  let parsedOrigin: URL
  try {
    parsedOrigin = new URL(originHeader)
  } catch {
    return false
  }
  if (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') {
    return false
  }

  if (allowedOrigins && allowedOrigins.length > 0) {
    const normalizedAllowed = new Set(
      allowedOrigins.map((item) => item.trim().replace(/\/+$/, '').toLowerCase()),
    )
    return normalizedAllowed.has(parsedOrigin.origin.toLowerCase())
  }

  if (!hostHeader) return false
  const primaryHost = hostHeader.split(',')[0]?.trim().toLowerCase() ?? ''
  if (!primaryHost) return false
  return parsedOrigin.host.toLowerCase() === primaryHost
}
