import express from 'express'
import { describe, expect, it, vi } from 'vitest'
import type { Server } from 'node:http'
import { createVisionProxyRouter } from './visionProxy'

describe('visionProxy session auth guard', () => {
  it('requires a valid user session on POST when userStore is injected while keeping GET open', async () => {
    const authApp = express()
    const authMockFetch = vi.fn<typeof fetch>()
    const validSessionUser = { id: 'u-1', handle: 'alice' }
    authApp.use(
      createVisionProxyRouter({
        fetchImpl: authMockFetch,
        userStore: {
          findValidUserSession: (tokenHash: string) =>
            tokenHash.length === 64 ? (validSessionUser as never) : null,
        },
      }),
    )
    const authServer = await new Promise<Server>((resolve) => {
      const s = authApp.listen(0, '127.0.0.1', () => resolve(s))
    })
    try {
      const addr = authServer.address()
      const url = addr && typeof addr === 'object' ? `http://127.0.0.1:${addr.port}` : ''

      // GET availability probe stays 200
      const probeRes = await fetch(`${url}/api/vision-proxy`)
      expect(probeRes.status).toBe(200)

      // POST without session cookie -> 401
      const anonRes = await fetch(`${url}/api/vision-proxy`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: url },
        body: JSON.stringify({
          endpointUrl: 'https://api.openai.com/v1/chat/completions',
          apiKey: 'sk-test',
          body: { model: 'gpt-4o-mini', messages: [] },
        }),
      })
      expect(anonRes.status).toBe(401)
      expect(authMockFetch).not.toHaveBeenCalled()

      // POST with valid session cookie -> 200
      authMockFetch.mockResolvedValueOnce(
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      const authedRes = await fetch(`${url}/api/vision-proxy`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: url,
          Cookie: 'botc_user_session=valid-token',
        },
        body: JSON.stringify({
          endpointUrl: 'https://api.openai.com/v1/chat/completions',
          apiKey: 'sk-test',
          body: { model: 'gpt-4o-mini', messages: [] },
        }),
      })
      expect(authedRes.status).toBe(200)
      expect(authMockFetch).toHaveBeenCalledTimes(1)
    } finally {
      await new Promise<void>((resolve) => authServer.close(() => resolve()))
    }
  })
})
