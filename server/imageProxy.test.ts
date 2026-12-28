import dns from 'node:dns/promises'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearImageProxyCaches,
  configureImageProxyDiskCache,
  detectImageMimeFromBytes,
  fetchProxiedImage,
  isPrivateOrReservedIp,
  normalizeAllowedImageMime,
  parseAndValidateProxyTargetUrl,
  PROXY_CHUNK_IDLE_TIMEOUT_MS,
  PROXY_CONNECT_TIMEOUT_MS,
  PROXY_STREAM_TIMEOUT_MS,
} from './imageProxy.ts'

describe('imageProxy security validation', () => {
  it('allows valid public http and https URLs on standard web ports', () => {
    const httpsRes = parseAndValidateProxyTargetUrl(
      'https://clocktower-wiki.gstonegames.com/images/icon.png',
    )
    expect(httpsRes.ok).toBe(true)

    const httpRes = parseAndValidateProxyTargetUrl(
      'http://oss.gstonegames.com/roles/washerwoman.webp',
    )
    expect(httpRes.ok).toBe(true)

    expect(
      parseAndValidateProxyTargetUrl('https://cdn.example.com:8443/a.png').ok,
    ).toBe(true)
    expect(
      parseAndValidateProxyTargetUrl('http://cdn.example.com:8080/a.png').ok,
    ).toBe(true)
  })

  it('rejects non-http(s) schemes, credentials, and non-web ports', () => {
    expect(parseAndValidateProxyTargetUrl('file:///etc/passwd').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('javascript:alert(1)').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('data:image/png;base64,abc').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('https://user:pass@example.com/a.png').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('https://example.com:22/a.png').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('http://example.com:6379/a.png').ok).toBe(false)
  })

  it('blocks localhost, cloud metadata, and private/loopback IPs (IPv4 & IPv6)', () => {
    expect(parseAndValidateProxyTargetUrl('http://localhost/icon.png').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('http://127.0.0.1/icon.png').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('http://169.254.169.254/latest/meta-data/').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('http://metadata.google.internal/computeMetadata/v1/').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('http://10.0.0.5/secret.png').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('http://192.168.1.1/admin.png').ok).toBe(false)
    expect(parseAndValidateProxyTargetUrl('http://[::1]/icon.png').ok).toBe(false)

    expect(isPrivateOrReservedIp('127.0.0.1')).toBe(true)
    expect(isPrivateOrReservedIp('10.20.30.40')).toBe(true)
    expect(isPrivateOrReservedIp('172.16.0.1')).toBe(true)
    expect(isPrivateOrReservedIp('192.168.0.10')).toBe(true)
    expect(isPrivateOrReservedIp('169.254.169.254')).toBe(true)
    expect(isPrivateOrReservedIp('::1')).toBe(true)
    expect(isPrivateOrReservedIp('::ffff:127.0.0.1')).toBe(true)
    expect(isPrivateOrReservedIp('::ffff:169.254.169.254')).toBe(true)
    expect(isPrivateOrReservedIp('fc00::1')).toBe(true)
    expect(isPrivateOrReservedIp('fe80::1')).toBe(true)

    expect(isPrivateOrReservedIp('8.8.8.8')).toBe(false)
    expect(isPrivateOrReservedIp('1.1.1.1')).toBe(false)
    expect(isPrivateOrReservedIp('2606:4700:4700::1111')).toBe(false)
  })

  it('validates allowed image MIME types and rejects HTML/JS', () => {
    expect(normalizeAllowedImageMime('image/png; charset=utf-8')).toBe('image/png')
    expect(normalizeAllowedImageMime('image/jpg')).toBe('image/jpeg')
    expect(normalizeAllowedImageMime('image/webp')).toBe('image/webp')
    expect(normalizeAllowedImageMime('image/svg+xml')).toBe('image/svg+xml')
    expect(normalizeAllowedImageMime('text/html')).toBeNull()
    expect(normalizeAllowedImageMime('application/javascript')).toBeNull()
    expect(normalizeAllowedImageMime(null)).toBeNull()
  })

  it('sniffs genuine image magic bytes and rejects HTML/JS/text payloads', () => {
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00])
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10])
    const webpBytes = Buffer.from('RIFF1234WEBP', 'ascii')
    const gifBytes = Buffer.from('GIF89a\x01\x00', 'binary')
    const svgBytes = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>', 'utf8')
    const htmlBytes = Buffer.from('<!DOCTYPE html><html><body>403</body></html>', 'utf8')
    const htmlWithSvgBytes = Buffer.from('<html><body><svg></svg></body></html>', 'utf8')
    const jsBytes = Buffer.from('alert("xss")', 'utf8')

    expect(detectImageMimeFromBytes(pngBytes)).toBe('image/png')
    expect(detectImageMimeFromBytes(jpegBytes)).toBe('image/jpeg')
    expect(detectImageMimeFromBytes(webpBytes)).toBe('image/webp')
    expect(detectImageMimeFromBytes(gifBytes)).toBe('image/gif')
    expect(detectImageMimeFromBytes(svgBytes)).toBe('image/svg+xml')
    expect(detectImageMimeFromBytes(htmlBytes)).toBeNull()
    expect(detectImageMimeFromBytes(htmlWithSvgBytes)).toBeNull()
    expect(detectImageMimeFromBytes(jsBytes)).toBeNull()
  })

  it('keeps generous stream timeout budget above connect timeout for large script logos', () => {
    expect(PROXY_CONNECT_TIMEOUT_MS).toBeGreaterThanOrEqual(5000)
    expect(PROXY_STREAM_TIMEOUT_MS).toBeGreaterThanOrEqual(15000)
    expect(PROXY_STREAM_TIMEOUT_MS).toBeGreaterThan(PROXY_CONNECT_TIMEOUT_MS)
    expect(PROXY_CHUNK_IDLE_TIMEOUT_MS).toBeGreaterThanOrEqual(5000)
    expect(PROXY_CHUNK_IDLE_TIMEOUT_MS).toBeLessThanOrEqual(PROXY_STREAM_TIMEOUT_MS)
  })
})

function makePngBuffer(totalBytes: number): Buffer {
  const header = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const pad = Buffer.alloc(Math.max(0, totalBytes - header.byteLength), 0x42)
  return Buffer.concat([header, pad])
}

async function waitForCondition(check: () => boolean, timeoutMs = 1500): Promise<void> {
  const start = Date.now()
  while (Date.now() - start < timeoutMs) {
    if (check()) return
    await new Promise((r) => setTimeout(r, 15))
  }
  throw new Error('Timed out waiting for condition')
}

describe('imageProxy caching, singleflight, concurrency & disk persistence', () => {
  const tempDirs: string[] = []

  afterEach(() => {
    vi.restoreAllMocks()
    configureImageProxyDiskCache(null)
    clearImageProxyCaches()
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('coalesces concurrent requests for the same URL via singleflight', async () => {
    vi.spyOn(dns, 'lookup').mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
    ] as never)

    const png = makePngBuffer(64)
    let fetchCalls = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      fetchCalls += 1
      await new Promise((r) => setTimeout(r, 40))
      return new Response(new Uint8Array(png), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      })
    })

    const url = 'https://cdn.example.com/singleflight.png'
    const results = await Promise.all([
      fetchProxiedImage(url),
      fetchProxiedImage(url),
      fetchProxiedImage(url),
    ])

    expect(fetchCalls).toBe(1)
    for (const res of results) {
      expect(res.contentType).toBe('image/png')
      expect(res.buffer.byteLength).toBe(64)
    }
  })

  it('evicts oldest entries from memory LRU when byte cap is exceeded', async () => {
    clearImageProxyCaches({ memoryMaxBytes: 150 })
    vi.spyOn(dns, 'lookup').mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
    ] as never)

    const png = makePngBuffer(80)
    const callsByUrl = new Map<string, number>()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const u = String(input)
      callsByUrl.set(u, (callsByUrl.get(u) ?? 0) + 1)
      return new Response(new Uint8Array(png), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      })
    })

    const u1 = 'https://cdn.example.com/lru-1.png'
    const u2 = 'https://cdn.example.com/lru-2.png'
    await fetchProxiedImage(u1)
    expect(callsByUrl.get(u1)).toBe(1)

    // Hit u1 from memory cache
    await fetchProxiedImage(u1)
    expect(callsByUrl.get(u1)).toBe(1)

    // Fetch u2 (80 + 80 = 160 > 150 -> evicts u1)
    await fetchProxiedImage(u2)
    expect(callsByUrl.get(u2)).toBe(1)

    // u1 must now re-fetch upstream
    await fetchProxiedImage(u1)
    expect(callsByUrl.get(u1)).toBe(2)
  })

  it('caps simultaneous outbound upstream fetches via concurrency semaphore', async () => {
    clearImageProxyCaches({ maxConcurrency: 2 })
    vi.spyOn(dns, 'lookup').mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
    ] as never)

    const png = makePngBuffer(48)
    let active = 0
    let maxSeen = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      active += 1
      maxSeen = Math.max(maxSeen, active)
      await new Promise((r) => setTimeout(r, 35))
      active -= 1
      return new Response(new Uint8Array(png), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      })
    })

    await Promise.all(
      Array.from({ length: 6 }, (_, i) =>
        fetchProxiedImage(`https://cdn.example.com/sem-${i}.png`),
      ),
    )

    expect(maxSeen).toBeLessThanOrEqual(2)
    expect(maxSeen).toBe(2)
  })

  it('persists images to disk cache, serves hits after memory clear, updates lastAccessAt, and evicts oldest on byte overflow', async () => {
    const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'botc-img-cache-'))
    tempDirs.push(cacheDir)
    configureImageProxyDiskCache({ dir: cacheDir, maxBytes: 180 })

    vi.spyOn(dns, 'lookup').mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
    ] as never)

    const png = makePngBuffer(100)
    const callsByUrl = new Map<string, number>()
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const u = String(input)
      callsByUrl.set(u, (callsByUrl.get(u) ?? 0) + 1)
      return new Response(new Uint8Array(png), {
        status: 200,
        headers: { 'Content-Type': 'image/png' },
      })
    })

    const u1 = 'https://cdn.example.com/disk-1.png'
    const u2 = 'https://cdn.example.com/disk-2.png'
    await fetchProxiedImage(u1)
    expect(callsByUrl.get(u1)).toBe(1)

    await waitForCondition(
      () => fs.readdirSync(cacheDir).filter((f) => f.endsWith('.meta.json')).length === 1,
    )
    const metaFile1 = fs.readdirSync(cacheDir).find((f) => f.endsWith('.meta.json'))!
    const metaBefore = JSON.parse(
      fs.readFileSync(path.join(cacheDir, metaFile1), 'utf8'),
    ) as { lastAccessAt: number; byteLength: number }
    expect(metaBefore.byteLength).toBe(100)

    // Clear memory cache -> next fetch must hit disk without calling upstream fetch
    clearImageProxyCaches()
    await new Promise((r) => setTimeout(r, 20))
    const fromDisk = await fetchProxiedImage(u1)
    expect(callsByUrl.get(u1)).toBe(1)
    expect(fromDisk.contentType).toBe('image/png')
    expect(fromDisk.buffer.byteLength).toBe(100)

    await waitForCondition(() => {
      try {
        const metaAfter = JSON.parse(
          fs.readFileSync(path.join(cacheDir, metaFile1), 'utf8'),
        ) as { lastAccessAt: number }
        return metaAfter.lastAccessAt > metaBefore.lastAccessAt
      } catch {
        return false
      }
    })

    // Writing u2 (100 bytes; total 200 > maxBytes 180) evicts u1 from disk
    await fetchProxiedImage(u2)
    await waitForCondition(
      () => !fs.existsSync(path.join(cacheDir, metaFile1)) &&
        fs.readdirSync(cacheDir).filter((f) => f.endsWith('.meta.json')).length === 1,
    )
  })

  it('retries 403 with deduplicated sanitized fallbackReferers and never caches 403 responses', async () => {
    const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'botc-img-ref-'))
    tempDirs.push(cacheDir)
    configureImageProxyDiskCache({ dir: cacheDir, maxBytes: 1024 * 1024 })

    vi.spyOn(dns, 'lookup').mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
    ] as never)

    const png = makePngBuffer(64)
    const seenReferers: Array<string | undefined> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (_input, init) => {
      const headers = (init?.headers ?? {}) as Record<string, string>
      const ref = headers.Referer
      seenReferers.push(ref)
      if (ref === 'https://botc-replay-player.vercel.app/') {
        return new Response(new Uint8Array(png), {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        })
      }
      return new Response('forbidden', { status: 403 })
    })

    const url = 'https://botc-media.cos.ap-guangzhou.myqcloud.com/events/photo.png'
    const res = await fetchProxiedImage(url, {
      fallbackReferers: [
        'javascript:alert(1)',
        'https://botc-media.cos.ap-guangzhou.myqcloud.com/some/path',
        'https://botc-replay-player.vercel.app/match/123',
        'https://botc-replay-player.vercel.app',
      ],
    })
    expect(res.contentType).toBe('image/png')
    expect(seenReferers).toEqual([
      undefined,
      'https://botc-media.cos.ap-guangzhou.myqcloud.com/',
      'https://botc-replay-player.vercel.app/',
    ])

    // When all candidates return 403, nothing is cached in memory or disk
    const blockedUrl = 'https://blocked.example.com/denied.png'
    let deniedCalls = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      deniedCalls += 1
      return new Response('forbidden', { status: 403 })
    })
    await expect(
      fetchProxiedImage(blockedUrl, {
        fallbackReferers: ['https://other-site.example.com'],
      }),
    ).rejects.toMatchObject({ status: 502 })
    expect(deniedCalls).toBe(3)

    // Repeat call must re-fetch rather than serving a cached failure
    await expect(
      fetchProxiedImage(blockedUrl, {
        fallbackReferers: ['https://other-site.example.com'],
      }),
    ).rejects.toMatchObject({ status: 502 })
    expect(deniedCalls).toBe(6)
  })
})
