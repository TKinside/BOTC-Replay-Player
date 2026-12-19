import express from 'express'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Server } from 'node:http'
import {
  createVisionProxyRouter,
  parseAndValidateVisionUrl,
} from './visionProxy'

describe('visionProxy URL guard & Express router', () => {
  let server: Server
  let baseUrl = ''
  const mockFetch = vi.fn<typeof fetch>()

  beforeAll(async () => {
    const app = express()
    app.use(
      createVisionProxyRouter({
        fetchImpl: mockFetch,
        rateLimitMax: 3,
      }),
    )
    server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s))
    })
    const addr = server.address()
    if (addr && typeof addr === 'object') {
      baseUrl = `http://127.0.0.1:${addr.port}`
    }
  })

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })

  it('validates HTTPS, public hosts, and /chat/completions path strictly', () => {
    expect(
      parseAndValidateVisionUrl('https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions').ok,
    ).toBe(true)

    const httpRes = parseAndValidateVisionUrl('http://api.openai.com/v1/chat/completions')
    expect(httpRes.ok).toBe(false)
    if (!httpRes.ok) expect(httpRes.status).toBe(400)

    const localhostRes = parseAndValidateVisionUrl('https://localhost/v1/chat/completions')
    expect(localhostRes.ok).toBe(false)
    if (!localhostRes.ok) expect(localhostRes.status).toBe(403)

    const metadataRes = parseAndValidateVisionUrl('https://169.254.169.254/v1/chat/completions')
    expect(metadataRes.ok).toBe(false)
    if (!metadataRes.ok) expect(metadataRes.status).toBe(403)

    const privateRes = parseAndValidateVisionUrl('https://192.168.1.10/v1/chat/completions')
    expect(privateRes.ok).toBe(false)
    if (!privateRes.ok) expect(privateRes.status).toBe(403)

    const badPathRes = parseAndValidateVisionUrl('https://api.openai.com/v1/models')
    expect(badPathRes.ok).toBe(false)
    if (!badPathRes.ok) expect(badPathRes.status).toBe(400)
  })

  it('reports availability via GET /api/vision-proxy', async () => {
    const res = await fetch(`${baseUrl}/api/vision-proxy`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ available: true })
  })

  it('blocks missing Origin, relays valid calls without leaking keys, and rate-limits excess calls', async () => {
    // 1. Missing Origin -> 403
    const noOrigin = await fetch(`${baseUrl}/api/vision-proxy`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        endpointUrl: 'https://api.openai.com/v1/chat/completions',
        apiKey: 'sk-test',
        body: { model: 'gpt-4o-mini', messages: [] },
      }),
    })
    expect(noOrigin.status).toBe(403)

    // 2. Valid same-origin call -> forwarded cleanly
    mockFetch.mockResolvedValueOnce(
      new Response(JSON.stringify({ choices: [{ message: { content: '{}' } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    const okRes = await fetch(`${baseUrl}/api/vision-proxy`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: baseUrl,
      },
      body: JSON.stringify({
        endpointUrl: 'https://api.openai.com/v1/chat/completions',
        apiKey: 'sk-secret-value',
        body: { model: 'gpt-4o-mini', messages: [] },
      }),
    })
    expect(okRes.status).toBe(200)
    expect(await okRes.json()).toEqual({ choices: [{ message: { content: '{}' } }] })
    expect(mockFetch).toHaveBeenCalledTimes(1)

    // 3. Exhaust remaining rate limit (max=3)
    mockFetch.mockImplementation(
      async () =>
        new Response(JSON.stringify({ ok: true }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
    )
    const makeSameOrigin = () =>
      fetch(`${baseUrl}/api/vision-proxy`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Origin: baseUrl,
        },
        body: JSON.stringify({
          endpointUrl: 'https://api.openai.com/v1/chat/completions',
          apiKey: 'sk-secret-value',
          body: { model: 'gpt-4o-mini', messages: [] },
        }),
      })
    expect((await makeSameOrigin()).status).toBe(200)
    expect((await makeSameOrigin()).status).toBe(200)
    expect((await makeSameOrigin()).status).toBe(429)
  })
})
