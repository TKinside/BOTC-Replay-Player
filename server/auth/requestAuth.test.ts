import express from 'express'
import http from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import {
  createWriteOriginGuard,
  extractUserSessionToken,
  isMobileAppClient,
} from './requestAuth.ts'

const activeServers: http.Server[] = []

async function startTestApp(app: express.Express): Promise<string> {
  const server = http.createServer(app)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  activeServers.push(server)
  const addr = server.address() as { port: number }
  return `http://127.0.0.1:${addr.port}`
}

afterEach(async () => {
  while (activeServers.length > 0) {
    const server = activeServers.pop()
    if (server) {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  }
})

describe('requestAuth helpers', () => {
  it('extractUserSessionToken prioritizes Bearer over cookie and blocks invalid Bearer fallback', () => {
    expect(
      extractUserSessionToken({
        headers: {
          authorization: 'Bearer tok-bearer-123',
          cookie: 'botc_user_session=tok-cookie-456',
        },
      }),
    ).toEqual({ token: 'tok-bearer-123', source: 'bearer' })

    expect(
      extractUserSessionToken({
        headers: {
          authorization: 'bearer   tok-lower  ',
        },
      }),
    ).toEqual({ token: 'tok-lower', source: 'bearer' })

    // Malformed Bearer must NOT fall back to cookie
    expect(
      extractUserSessionToken({
        headers: {
          authorization: 'Bearer bad token with spaces',
          cookie: 'botc_user_session=tok-cookie-456',
        },
      }),
    ).toBeNull()

    expect(
      extractUserSessionToken({
        headers: {
          cookie: 'other=1; botc_user_session=tok-cookie-456',
        },
      }),
    ).toEqual({ token: 'tok-cookie-456', source: 'cookie' })

    expect(extractUserSessionToken({ headers: {} })).toBeNull()
  })

  it('isMobileAppClient matches x-botc-client case-insensitively', () => {
    expect(isMobileAppClient({ headers: { 'x-botc-client': 'mobile-app' } })).toBe(true)
    expect(isMobileAppClient({ headers: { 'x-botc-client': '  Mobile-App  ' } })).toBe(true)
    expect(isMobileAppClient({ headers: { 'x-botc-client': 'web' } })).toBe(false)
    expect(isMobileAppClient({ headers: {} })).toBe(false)
  })
})

describe('createWriteOriginGuard CSRF & mobile Bearer separation', () => {
  it('allows same-origin browser, origin-less Bearer, and opted-in mobile unauthenticated writes while blocking CSRF', async () => {
    const app = express()
    app.post('/protected', createWriteOriginGuard(), (_req, res) => {
      res.status(200).json({ ok: true })
    })
    app.post(
      '/public-mobile',
      createWriteOriginGuard({ allowUnauthenticatedMobileClient: true }),
      (_req, res) => {
        res.status(200).json({ ok: true })
      },
    )
    const baseUrl = await startTestApp(app)

    // Same-origin browser request passes
    const sameOrigin = await fetch(`${baseUrl}/protected`, {
      method: 'POST',
      headers: { Origin: baseUrl, Cookie: 'botc_user_session=abc' },
    })
    expect(sameOrigin.status).toBe(200)

    // Cross-origin request is rejected EVEN WITH Bearer token & X-Botc-Client header
    const crossOriginWithBearer = await fetch(`${baseUrl}/protected`, {
      method: 'POST',
      headers: {
        Origin: 'https://evil.example',
        Authorization: 'Bearer tok-123',
        'X-Botc-Client': 'mobile-app',
      },
    })
    expect(crossOriginWithBearer.status).toBe(403)

    // Origin: null is rejected EVEN WITH Bearer token
    const nullOrigin = await fetch(`${baseUrl}/public-mobile`, {
      method: 'POST',
      headers: {
        Origin: 'null',
        Authorization: 'Bearer tok-123',
        'X-Botc-Client': 'mobile-app',
      },
    })
    expect(nullOrigin.status).toBe(403)

    // Origin-less cookie-only request (CSRF) is rejected
    const cookieOnlyNoOrigin = await fetch(`${baseUrl}/protected`, {
      method: 'POST',
      headers: { Cookie: 'botc_user_session=abc' },
    })
    expect(cookieOnlyNoOrigin.status).toBe(403)

    // Origin-less Bearer request passes
    const bearerNoOrigin = await fetch(`${baseUrl}/protected`, {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-123' },
    })
    expect(bearerNoOrigin.status).toBe(200)

    // Unauthenticated mobile client rejected on protected endpoint, allowed on opted-in public endpoint
    const unauthMobileProtected = await fetch(`${baseUrl}/protected`, {
      method: 'POST',
      headers: { 'X-Botc-Client': 'mobile-app' },
    })
    expect(unauthMobileProtected.status).toBe(403)

    const unauthMobilePublic = await fetch(`${baseUrl}/public-mobile`, {
      method: 'POST',
      headers: { 'X-Botc-Client': 'mobile-app' },
    })
    expect(unauthMobilePublic.status).toBe(200)
  })
})
