import dns from 'node:dns/promises'
import fs from 'node:fs'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearImageProxyCaches } from '../api/_lib/imageProxy.js'
import { GET } from '../api/image-proxy'

describe('Vercel /api/image-proxy handler', () => {
  it('rejects missing url query parameter with 400 and nosniff header', async () => {
    const res = await GET(new Request('https://example.vercel.app/api/image-proxy'))
    expect(res.status).toBe(400)
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
    const body = (await res.json()) as { error?: string }
    expect(body.error).toBe('Invalid or missing image URL')
  })

  it('rejects private/loopback target URLs with 403', async () => {
    const res = await GET(
      new Request(
        'https://example.vercel.app/api/image-proxy?url=http%3A%2F%2F127.0.0.1%2Fsecret.png',
      ),
    )
    expect(res.status).toBe(403)
    const body = (await res.json()) as { error?: string }
    expect(body.error).toBe('Private or reserved IP is not allowed')
  })

  it('rejects cloud metadata hostnames with 403', async () => {
    const res = await GET(
      new Request(
        'https://example.vercel.app/api/image-proxy?url=http%3A%2F%2F169.254.169.254%2Flatest%2Fmeta-data',
      ),
    )
    expect(res.status).toBe(403)
  })

  it('rejects non-http protocols with 400', async () => {
    const res = await GET(
      new Request(
        'https://example.vercel.app/api/image-proxy?url=file%3A%2F%2F%2Fetc%2Fpasswd',
      ),
    )
    expect(res.status).toBe(400)
  })

  it('keeps vercel.json pinned to hkg1 and excludes /api/* and /icons/* from SPA rewrite', () => {
    const vercelConfig = JSON.parse(
      fs.readFileSync(path.resolve(process.cwd(), 'vercel.json'), 'utf8'),
    ) as {
      regions?: string[]
      rewrites?: Array<{ source: string; destination: string }>
    }
    expect(vercelConfig.regions).toEqual(['hkg1'])
    const spaRewrite = vercelConfig.rewrites?.find(
      (r) => r.destination === '/index.html',
    )
    expect(spaRewrite).toBeDefined()
    const re = new RegExp(`^${spaRewrite!.source}$`)
    expect(re.test('/api/image-proxy')).toBe(false)
    expect(re.test('/api/image-proxy?url=https://example.com/a.png')).toBe(false)
    expect(re.test('/icons/roles/washerwoman.webp')).toBe(false)
    expect(re.test('/match/abc123')).toBe(true)
    expect(re.test('/')).toBe(true)
  })

  it('uses explicit .js ESM import inside api/_lib and sets 30-day Vercel CDN cache headers', () => {
    const source = fs.readFileSync(
      path.resolve(process.cwd(), 'api/image-proxy.ts'),
      'utf8',
    )
    expect(source).toContain("from './_lib/imageProxy.js'")
    expect(source).not.toContain("from '../server/imageProxy'")
    expect(source).toContain('Vercel-CDN-Cache-Control')
    expect(source).toContain('s-maxage=2592000')
  })

  it('forwards sanitized site origin referers extracted from request headers to bypass upstream 403', async () => {
    vi.spyOn(dns, 'lookup').mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
    ] as never)
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
    const seenReferers: Array<string | undefined> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>
      seenReferers.push(headers.Referer)
      if (headers.Referer === 'https://botc.example.com/') {
        return new Response(new Uint8Array(png), {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        })
      }
      return new Response('forbidden', { status: 403 })
    })

    const res = await GET(
      new Request(
        'https://internal.local/api/image-proxy?url=https%3A%2F%2Fmedia.cos.ap-guangzhou.myqcloud.com%2Fev%2F1.png',
        {
          headers: {
            'x-forwarded-proto': 'https',
            host: 'botc.example.com',
          },
        },
      ),
    )
    expect(res.status).toBe(200)
    expect(res.headers.get('Content-Type')).toBe('image/png')
    expect(seenReferers).toEqual([
      undefined,
      'https://media.cos.ap-guangzhou.myqcloud.com/',
      'https://botc.example.com/',
    ])
  })

  afterEach(() => {
    vi.restoreAllMocks()
    clearImageProxyCaches()
  })
})
