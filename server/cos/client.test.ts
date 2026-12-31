import { describe, expect, it } from 'vitest'
import {
  buildCosAuthorization,
  camSafeUrlEncode,
  createCosClient,
  createPresignedCosUrl,
  normalizeCosCustomDomain,
  readCosConfigFromEnv,
} from './client.ts'

describe('Tencent COS client', () => {
  it('detects configured vs unconfigured env cleanly', () => {
    const empty = readCosConfigFromEnv({})
    expect(empty.backupConfigured).toBe(false)
    expect(empty.mediaConfigured).toBe(false)
    expect(empty.releasesConfigured).toBe(false)
    expect(empty.releasesBucket).toBe('')
    expect(empty.region).toBe('ap-guangzhou')

    const fallbackReleases = readCosConfigFromEnv({
      COS_REGION: 'ap-guangzhou',
      COS_BACKUP_BUCKET: 'botc-backup-1328798470',
      COS_MEDIA_BUCKET: 'botc-media-1328798470',
      COS_SECRET_ID: 'sid',
      COS_SECRET_KEY: 'skey',
    })
    expect(fallbackReleases.backupConfigured).toBe(true)
    expect(fallbackReleases.mediaConfigured).toBe(true)
    expect(fallbackReleases.releasesConfigured).toBe(true)
    expect(fallbackReleases.releasesBucket).toBe('botc-media-1328798470')

    const dedicatedReleases = readCosConfigFromEnv({
      COS_REGION: 'ap-guangzhou',
      COS_MEDIA_BUCKET: 'botc-media-1328798470',
      COS_RELEASES_BUCKET: 'botc-releases-1328798470',
      COS_RELEASES_CUSTOM_DOMAIN: 'https://DL.botc-replayer.top/',
      COS_SECRET_ID: 'sid',
      COS_SECRET_KEY: 'skey',
    })
    expect(dedicatedReleases.releasesConfigured).toBe(true)
    expect(dedicatedReleases.releasesBucket).toBe('botc-releases-1328798470')
    expect(dedicatedReleases.releasesCustomDomain).toBe('dl.botc-replayer.top')

    expect(
      normalizeCosCustomDomain('https://botc-media-1.cos.ap-guangzhou.myqcloud.com/'),
    ).toBe('')
    expect(normalizeCosCustomDomain('dl.botc-replayer.top/evil?x=1')).toBe('')
  })

  it('encodes RFC 3986 characters per COS signing spec', () => {
    expect(camSafeUrlEncode("a!b'c(d)e*f g")).toBe('a%21b%27c%28d%29e%2Af%20g')
  })

  it('produces deterministic q-sign-algorithm=sha1 Authorization headers and presigned URLs', () => {
    const auth = buildCosAuthorization({
      secretId: 'test-id',
      secretKey: 'test-key',
      method: 'PUT',
      pathname: '/sqlite/test.sqlite.gz',
      headers: { host: 'botc-backup-123.cos.ap-guangzhou.myqcloud.com', 'content-type': 'application/gzip' },
      nowSec: 1_700_000_000,
      expiresSec: 600,
    })
    expect(auth).toContain('q-sign-algorithm=sha1')
    expect(auth).toContain('q-ak=test-id')
    expect(auth).toContain('q-key-time=1699999940;1700000600')
    expect(auth).toContain('q-header-list=content-type;host')
    expect(auth).toMatch(/q-signature=[0-9a-f]{40}$/)

    const url = createPresignedCosUrl({
      bucket: 'botc-media-123',
      region: 'ap-guangzhou',
      secretId: 'test-id',
      secretKey: 'test-key',
      method: 'PUT',
      key: 'avatars/u1.png',
      contentType: 'image/png',
      nowSec: 1_700_000_000,
    })
    expect(url.startsWith('https://botc-media-123.cos.ap-guangzhou.myqcloud.com/avatars/u1.png?')).toBe(true)
    expect(url).toContain('q-signature=')

    const getUrl = createPresignedCosUrl({
      bucket: 'botc-media-123',
      region: 'ap-guangzhou',
      secretId: 'test-id',
      secretKey: 'test-key',
      method: 'GET',
      key: 'app-releases/android/stable/app.apk',
      contentType: 'application/vnd.android.package-archive',
      query: {
        'response-content-disposition': 'attachment; filename="storytellers-folio-1.0.0.apk"',
        'response-content-type': 'application/vnd.android.package-archive',
      },
      expiresSec: 600,
      nowSec: 1_700_000_000,
    })
    expect(
      getUrl.startsWith(
        'https://botc-media-123.cos.ap-guangzhou.myqcloud.com/app-releases/android/stable/app.apk?',
      ),
    ).toBe(true)
    expect(getUrl).toContain('q-header-list=host')
    expect(getUrl).toContain(
      'q-url-param-list=response-content-disposition;response-content-type',
    )
    expect(getUrl).toContain(
      'response-content-disposition=attachment%3B%20filename%3D%22storytellers-folio-1.0.0.apk%22',
    )
    expect(getUrl).toContain(
      'response-content-type=application%2Fvnd.android.package-archive',
    )
    expect(getUrl).toMatch(/q-signature=[0-9a-f]{40}$/)

    const client = createCosClient({
      region: 'ap-guangzhou',
      mediaBucket: 'botc-media-123',
      backupBucket: 'botc-backup-123',
      secretId: 'test-id',
      secretKey: 'test-key',
      backupConfigured: true,
      mediaConfigured: true,
    })
    const viaClient = client.presignGetUrl?.('botc-media-123', 'app-releases/android/stable/app.apk', {
      expiresSec: 600,
      responseContentDisposition: 'attachment; filename="storytellers-folio-1.0.0.apk"',
      responseContentType: 'application/vnd.android.package-archive',
      nowSec: 1_700_000_000,
    })
    expect(viaClient).toBe(getUrl)

    const viaCustomHost = client.presignGetUrl?.(
      'botc-media-123',
      'app-releases/android/stable/app.apk',
      {
        expiresSec: 600,
        responseContentDisposition: 'attachment; filename="storytellers-folio-1.0.0.apk"',
        responseContentType: 'application/vnd.android.package-archive',
        customHost: 'https://DL.botc-replayer.top/',
        nowSec: 1_700_000_000,
      },
    )
    const expectedCustomHost = createPresignedCosUrl({
      bucket: 'botc-media-123',
      region: 'ap-guangzhou',
      secretId: 'test-id',
      secretKey: 'test-key',
      method: 'GET',
      key: 'app-releases/android/stable/app.apk',
      query: {
        'response-content-disposition': 'attachment; filename="storytellers-folio-1.0.0.apk"',
        'response-content-type': 'application/vnd.android.package-archive',
      },
      customHost: 'dl.botc-replayer.top',
      expiresSec: 600,
      nowSec: 1_700_000_000,
    })
    expect(viaCustomHost).toBe(expectedCustomHost)
    expect(
      viaCustomHost?.startsWith(
        'https://dl.botc-replayer.top/app-releases/android/stable/app.apk?',
      ),
    ).toBe(true)
    expect(viaCustomHost).toContain('q-header-list=host')
    expect(viaCustomHost).toMatch(/q-signature=[0-9a-f]{40}$/)
  })

  it('signs PUT and parses XML listObjects responses using injected fetch', async () => {
    const calls: Array<{ url: string; method: string; headers: Record<string, string> }> = []
    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString()
      const method = init?.method ?? 'GET'
      const headers = (init?.headers ?? {}) as Record<string, string>
      calls.push({ url, method, headers })
      if (method === 'PUT') {
        return new Response('', { status: 200, headers: { ETag: '"abc123"' } })
      }
      const xml = `<ListBucketResult><Contents><Key>sqlite/a.sqlite.gz</Key><Size>1234</Size><LastModified>2026-12-21T00:00:00Z</LastModified><ETag>"e1"</ETag></Contents></ListBucketResult>`
      return new Response(xml, { status: 200, headers: { 'Content-Type': 'application/xml' } })
    }

    const client = createCosClient(
      {
        region: 'ap-guangzhou',
        mediaBucket: 'botc-media-1',
        backupBucket: 'botc-backup-1',
        secretId: 'id1',
        secretKey: 'key1',
        backupConfigured: true,
        mediaConfigured: true,
      },
      mockFetch,
    )

    const putRes = await client.putObject(
      'botc-backup-1',
      'sqlite/a.sqlite.gz',
      Buffer.from('hello'),
      'application/gzip',
    )
    expect(putRes).toEqual({ ok: true, etag: 'abc123' })
    expect(calls[0]?.headers.Authorization).toContain('q-sign-algorithm=sha1')

    const listRes = await client.listObjects('botc-backup-1', 'sqlite/', 10)
    expect(listRes).toEqual({
      ok: true,
      objects: [
        {
          key: 'sqlite/a.sqlite.gz',
          size: 1234,
          lastModified: '2026-12-21T00:00:00Z',
          etag: 'e1',
        },
      ],
    })
  })

  it('signs GET in getObject and enforces maxBytes limit on content-length and streamed bodies', async () => {
    const calls: Array<{ url: string; method: string; headers: Record<string, string> }> = []
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02])
    let mode: 'ok' | 'too-big-header' | 'too-big-stream' | 'forbidden' = 'ok'

    const mockFetch: typeof fetch = async (input, init) => {
      calls.push({
        url: typeof input === 'string' ? input : input.toString(),
        method: init?.method ?? 'GET',
        headers: (init?.headers ?? {}) as Record<string, string>,
      })
      if (mode === 'ok') {
        return new Response(new Uint8Array(pngBytes), {
          status: 200,
          headers: { 'Content-Type': 'image/png', 'Content-Length': String(pngBytes.byteLength) },
        })
      }
      if (mode === 'too-big-header') {
        return new Response(new Uint8Array(pngBytes), {
          status: 200,
          headers: { 'Content-Type': 'image/png', 'Content-Length': '9999' },
        })
      }
      if (mode === 'too-big-stream') {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new Uint8Array(6))
            controller.enqueue(new Uint8Array(6))
            controller.close()
          },
        })
        return new Response(stream, {
          status: 200,
          headers: { 'Content-Type': 'image/png' },
        })
      }
      return new Response(
        '<Error><Code>AccessDenied</Code><Message>Access Denied</Message></Error>',
        { status: 403, headers: { 'Content-Type': 'application/xml' } },
      )
    }

    const client = createCosClient(
      {
        region: 'ap-guangzhou',
        mediaBucket: 'botc-media-1',
        backupBucket: 'botc-backup-1',
        secretId: 'id1',
        secretKey: 'key1',
        backupConfigured: true,
        mediaConfigured: true,
      },
      mockFetch,
    )

    const okRes = await client.getObject('botc-media-1', 'events/u1/img.png', 100)
    expect(okRes.ok).toBe(true)
    if (okRes.ok) {
      expect(okRes.contentType).toBe('image/png')
      expect(okRes.buffer.equals(pngBytes)).toBe(true)
    }
    expect(calls[0]?.method).toBe('GET')
    expect(calls[0]?.headers.Authorization).toContain('q-sign-algorithm=sha1')
    expect(calls[0]?.url).toBe('https://botc-media-1.cos.ap-guangzhou.myqcloud.com/events/u1/img.png')

    mode = 'too-big-header'
    const headerRes = await client.getObject('botc-media-1', 'events/u1/big.png', 100)
    expect(headerRes).toEqual({
      ok: false,
      status: 413,
      error: 'COS object exceeds maximum allowed size',
    })

    mode = 'too-big-stream'
    const streamRes = await client.getObject('botc-media-1', 'events/u1/big2.png', 8)
    expect(streamRes).toEqual({
      ok: false,
      status: 413,
      error: 'COS object exceeds maximum allowed size',
    })

    mode = 'forbidden'
    const errRes = await client.getObject('botc-media-1', 'events/u1/denied.png', 100)
    expect(errRes).toEqual({
      ok: false,
      status: 403,
      error: 'AccessDenied: Access Denied',
    })
  })

  it('streams objects with Range support (206 Partial Content) and enforces maxBytes in getObjectRange', async () => {
    const calls: Array<{ url: string; headers: Record<string, string> }> = []
    const payload = Buffer.from('0123456789abcdef')
    let mode: 'full' | 'range' | 'too-big' | 'range-error' = 'full'

    const mockFetch: typeof fetch = async (input, init) => {
      calls.push({
        url: typeof input === 'string' ? input : input.toString(),
        headers: (init?.headers ?? {}) as Record<string, string>,
      })
      if (mode === 'full') {
        return new Response(new Uint8Array(payload), {
          status: 200,
          headers: {
            'Content-Type': 'application/vnd.android.package-archive',
            'Content-Length': String(payload.byteLength),
            ETag: '"etag-full"',
          },
        })
      }
      if (mode === 'range') {
        const part = payload.subarray(4, 10)
        return new Response(new Uint8Array(part), {
          status: 206,
          headers: {
            'Content-Type': 'application/vnd.android.package-archive',
            'Content-Length': String(part.byteLength),
            'Content-Range': `bytes 4-9/${payload.byteLength}`,
            ETag: '"etag-full"',
          },
        })
      }
      if (mode === 'too-big') {
        return new Response(new Uint8Array(payload), {
          status: 200,
          headers: { 'Content-Length': '99999' },
        })
      }
      return new Response('<Error><Code>InvalidRange</Code><Message>Bad Range</Message></Error>', {
        status: 416,
      })
    }

    const client = createCosClient(
      {
        region: 'ap-guangzhou',
        mediaBucket: 'botc-media-1',
        backupBucket: '',
        releasesBucket: 'botc-releases-1',
        secretId: 'id1',
        secretKey: 'key1',
        backupConfigured: false,
        mediaConfigured: true,
        releasesConfigured: true,
      },
      mockFetch,
    )

    const fullRes = await client.getObjectRange!('botc-releases-1', 'releases/app.apk')
    expect(fullRes.ok).toBe(true)
    if (fullRes.ok) {
      expect(fullRes.status).toBe(200)
      expect(fullRes.contentLength).toBe(payload.byteLength)
      expect(fullRes.etag).toBe('"etag-full"')
      const buf = Buffer.from(await new Response(fullRes.stream).arrayBuffer())
      expect(buf.equals(payload)).toBe(true)
    }

    mode = 'range'
    const rangeRes = await client.getObjectRange!('botc-releases-1', 'releases/app.apk', {
      range: 'bytes=4-9',
    })
    expect(rangeRes.ok).toBe(true)
    expect(calls[1]?.headers.Range).toBe('bytes=4-9')
    expect(calls[1]?.headers.Authorization).toContain('q-header-list=host;range')
    if (rangeRes.ok) {
      expect(rangeRes.status).toBe(206)
      expect(rangeRes.contentRange).toBe('bytes 4-9/16')
      const buf = Buffer.from(await new Response(rangeRes.stream).arrayBuffer())
      expect(buf.toString('utf8')).toBe('456789')
    }

    mode = 'too-big'
    const bigRes = await client.getObjectRange!('botc-releases-1', 'releases/app.apk', {
      maxBytes: 10,
    })
    expect(bigRes).toEqual({
      ok: false,
      status: 413,
      error: 'COS object exceeds maximum allowed size',
    })

    mode = 'range-error'
    const badRange = await client.getObjectRange!('botc-releases-1', 'releases/app.apk', {
      range: 'bytes=999-1000',
    })
    expect(badRange).toEqual({
      ok: false,
      status: 416,
      error: 'InvalidRange: Bad Range',
    })
  })
})
