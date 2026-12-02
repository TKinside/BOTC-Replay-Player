import { describe, expect, it } from 'vitest'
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
})
