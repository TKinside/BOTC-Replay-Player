import express from 'express'
import http from 'node:http'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hashSessionToken, SESSION_COOKIE_NAME } from '../announcements/auth.ts'
import { createAnnouncementStore, openAnnouncementDb } from '../announcements/db.ts'
import type { CosClient, CosConfig } from '../cos/client.ts'
import { runServerMigrations } from '../db/migrations.ts'
import { createMobileAppStore } from './db.ts'
import { createMobileAppRouter } from './router.ts'

interface Harness {
  baseUrl: string
  adminCookie: string
  objects: Map<string, { data: Buffer; contentType: string; etag: string }>
  presignSpy: ReturnType<typeof vi.fn>
  presignGetSpy: ReturnType<typeof vi.fn>
  getObjectRangeSpy: ReturnType<typeof vi.fn>
  close: () => Promise<void>
}

const activeHarnesses: Harness[] = []

function makeStream(buf: Buffer): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(buf))
      controller.close()
    },
  })
}

async function createHarness(options?: {
  androidSha256Fingerprints?: string
  releasesConfigured?: boolean
  releasesCustomDomain?: string
}): Promise<Harness> {
  const db = openAnnouncementDb(':memory:')
  runServerMigrations(db)
  const adminStore = createAnnouncementStore(db)
  const adminToken = 'mobile-admin-token'
  adminStore.createSession(
    hashSessionToken(adminToken),
    new Date(Date.now() + 3600_000).toISOString(),
  )

  const objects = new Map<string, { data: Buffer; contentType: string; etag: string }>()
  const releasesConfigured = options?.releasesConfigured ?? true
  const config: CosConfig = {
    region: 'ap-guangzhou',
    mediaBucket: 'botc-media-1',
    backupBucket: '',
    releasesBucket: releasesConfigured ? 'botc-releases-1' : '',
    releasesCustomDomain: options?.releasesCustomDomain,
    secretId: releasesConfigured ? 'sid' : '',
    secretKey: releasesConfigured ? 'skey' : '',
    backupConfigured: false,
    mediaConfigured: releasesConfigured,
    releasesConfigured,
  }

  const presignSpy = vi.fn((bucket: string, key: string, contentType: string, expiresSec = 300) => {
    return `https://${bucket}.cos.${config.region}.myqcloud.com/${key}?ct=${encodeURIComponent(contentType)}&exp=${expiresSec}`
  })
  const presignGetSpy = vi.fn(
    (
      bucket: string,
      key: string,
      opts?: {
        expiresSec?: number
        responseContentDisposition?: string
        responseContentType?: string
        customHost?: string
      },
    ) => {
      const sp = new URLSearchParams()
      if (opts?.responseContentDisposition) {
        sp.set('response-content-disposition', opts.responseContentDisposition)
      }
      if (opts?.responseContentType) {
        sp.set('response-content-type', opts.responseContentType)
      }
      sp.set('exp', String(opts?.expiresSec ?? 600))
      sp.set('q-signature', '0'.repeat(40))
      const host = opts?.customHost || `${bucket}.cos.${config.region}.myqcloud.com`
      return `https://${host}/${key}?${sp.toString()}`
    },
  )
  const getObjectRangeSpy = vi.fn(async (_bucket: string, key: string, opts?: { range?: string }) => {
    const obj = objects.get(key)
    if (!obj) return { ok: false as const, status: 404, error: 'NoSuchKey' }
    if (opts?.range) {
      const match = /^bytes=(\d+)-(\d*)$/i.exec(opts.range)
      if (!match) {
        return { ok: false as const, status: 416, error: 'InvalidRange' }
      }
      const start = Number.parseInt(match[1]!, 10)
      const end = match[2]
        ? Math.min(Number.parseInt(match[2], 10), obj.data.byteLength - 1)
        : obj.data.byteLength - 1
      if (start >= obj.data.byteLength || start > end) {
        return { ok: false as const, status: 416, error: 'InvalidRange' }
      }
      const slice = obj.data.subarray(start, end + 1)
      return {
        ok: true as const,
        stream: makeStream(slice),
        status: 206,
        contentLength: slice.byteLength,
        contentRange: `bytes ${start}-${end}/${obj.data.byteLength}`,
        contentType: obj.contentType,
        etag: obj.etag,
      }
    }
    return {
      ok: true as const,
      stream: makeStream(obj.data),
      status: 200,
      contentLength: obj.data.byteLength,
      contentRange: null,
      contentType: obj.contentType,
      etag: obj.etag,
    }
  })

  const cosClient: CosClient = {
    config,
    putObject: vi.fn(async () => ({ ok: true as const, etag: '"e1"' })),
    getObject: vi.fn(async (_bucket, key) => {
      const obj = objects.get(key)
      if (!obj) return { ok: false as const, status: 404, error: 'NoSuchKey' }
      return { ok: true as const, buffer: obj.data, contentType: obj.contentType }
    }),
    getObjectRange: getObjectRangeSpy,
    headObject: vi.fn(async () => ({ ok: true as const, size: 0, contentType: null })),
    deleteObject: vi.fn(async () => ({ ok: true as const })),
    listObjects: vi.fn(async () => ({ ok: true as const, objects: [] })),
    presignPutUrl: presignSpy,
    presignGetUrl: presignGetSpy,
  }

  const mobileAppStore = createMobileAppStore(db)
  const app = express()
  app.use(
    createMobileAppRouter({
      mobileAppStore,
      adminSessionStore: adminStore,
      cosClient,
      androidSha256Fingerprints: options?.androidSha256Fingerprints,
    }),
  )

  const server = http.createServer(app)
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const addr = server.address() as { port: number }
  const h: Harness = {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    adminCookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
    objects,
    presignSpy,
    presignGetSpy,
    getObjectRangeSpy,
    close: async () => {
      await new Promise<void>((resolve) => server.close(() => resolve()))
      db.close()
    },
  }
  activeHarnesses.push(h)
  return h
}

afterEach(async () => {
  while (activeHarnesses.length > 0) {
    const h = activeHarnesses.pop()
    if (h) await h.close()
  }
})

const VALID_SHA256 = 'a'.repeat(64)
const VALID_FINGERPRINT =
  'AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99'

describe('mobileApp dual-track update & App Links router', () => {
  it('serves /.well-known/assetlinks.json as [] when unset and valid DAL JSON when configured', async () => {
    const emptyH = await createHarness()
    const emptyRes = await fetch(`${emptyH.baseUrl}/.well-known/assetlinks.json`)
    expect(emptyRes.status).toBe(200)
    expect(await emptyRes.json()).toEqual([])

    const fullH = await createHarness({
      androidSha256Fingerprints: `${VALID_FINGERPRINT.toLowerCase()}, invalid-fp, ${VALID_FINGERPRINT}`,
    })
    const fullRes = await fetch(`${fullH.baseUrl}/.well-known/assetlinks.json`)
    expect(fullRes.status).toBe(200)
    expect(await fullRes.json()).toEqual([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: 'top.botcreplayer.app',
          sha256_cert_fingerprints: [VALID_FINGERPRINT],
        },
      },
    ])
  })

  it('handles admin release CRUD, presign whitelist/traversal guards, /api/app/latest, and Range 206 APK streaming', async () => {
    const h = await createHarness()
    const adminHeaders = {
      Origin: h.baseUrl,
      Cookie: h.adminCookie,
      'Content-Type': 'application/json',
    }

    // No published release yet
    const emptyLatest = await fetch(`${h.baseUrl}/api/app/latest?platform=android&channel=stable&currentVersionCode=1`)
    expect(emptyLatest.status).toBe(200)
    expect(await emptyLatest.json()).toEqual({
      hasUpdate: false,
      forceUpdate: false,
      latest: null,
    })

    // Admin route rejects Bearer + mobile-app without admin cookie / Origin
    const badAdmin = await fetch(`${h.baseUrl}/api/admin/app-releases`, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer some-user-token',
        'X-Botc-Client': 'mobile-app',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    })
    expect(badAdmin.status).toBe(403)

    // Presign allows .apk and rejects disallowed extension & path traversal
    const goodPresign = await fetch(`${h.baseUrl}/api/admin/app-releases/presign`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ key: 'releases/android/stable/v1.2.0.apk' }),
    })
    expect(goodPresign.status).toBe(201)
    const presignData = (await goodPresign.json()) as {
      cosKey: string
      bucket: string
      putUrl: string
      contentType: string
    }
    expect(presignData.cosKey).toBe('releases/android/stable/v1.2.0.apk')
    expect(presignData.bucket).toBe('botc-releases-1')
    expect(presignData.contentType).toBe('application/vnd.android.package-archive')

    const badExt = await fetch(`${h.baseUrl}/api/admin/app-releases/presign`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ key: 'releases/android/evil.sh' }),
    })
    expect(badExt.status).toBe(400)

    const traversal = await fetch(`${h.baseUrl}/api/admin/app-releases/presign`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({ key: 'releases/../secret.apk' }),
    })
    expect(traversal.status).toBe(400)

    // Create draft release -> not exposed via /api/app/latest or /api/app/download/:id
    const apkBytes = Buffer.from('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ')
    h.objects.set('releases/android/stable/v1.2.0.apk', {
      data: apkBytes,
      contentType: 'application/vnd.android.package-archive',
      etag: '"apk-etag-1"',
    })

    const createRes = await fetch(`${h.baseUrl}/api/admin/app-releases`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        platform: 'android',
        channel: 'stable',
        versionName: '1.2.0',
        versionCode: 12,
        minSupportedCode: 10,
        forceUpdate: false,
        releaseNotes: '新增暗夜钟楼主题与离线同步',
        cosKey: 'releases/android/stable/v1.2.0.apk',
        sha256: VALID_SHA256,
        fileSize: apkBytes.byteLength,
        status: 'draft',
      }),
    })
    expect(createRes.status).toBe(201)
    const created = ((await createRes.json()) as { item: { id: string; status: string } }).item
    expect(created.status).toBe('draft')

    expect((await fetch(`${h.baseUrl}/api/app/download/${created.id}`)).status).toBe(404)

    // Publish release
    const pubRes = await fetch(`${h.baseUrl}/api/admin/app-releases/${created.id}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ status: 'published' }),
    })
    expect(pubRes.status).toBe(200)

    // Check /api/app/latest with currentVersionCode=5 (< minSupportedCode=10 => forceUpdate: true)
    const latestForce = (await (
      await fetch(`${h.baseUrl}/api/app/latest?platform=android&channel=stable&currentVersionCode=5`)
    ).json()) as {
      hasUpdate: boolean
      forceUpdate: boolean
      downloadUrl: string
      sha256: string
      fileSize: number
      releaseNotes: string
      latest: { versionName: string; versionCode: number }
    }
    expect(latestForce.hasUpdate).toBe(true)
    expect(latestForce.forceUpdate).toBe(true)
    expect(latestForce.downloadUrl).toBe(`/api/app/download/${created.id}`)
    expect(latestForce.sha256).toBe(VALID_SHA256)
    expect(latestForce.fileSize).toBe(apkBytes.byteLength)
    expect(latestForce.latest.versionName).toBe('1.2.0')

    // Check /api/app/latest with currentVersionCode=11 (>= minSupportedCode=10 => forceUpdate: false)
    const latestSoft = (await (
      await fetch(`${h.baseUrl}/api/app/latest?platform=android&channel=stable&currentVersionCode=11`)
    ).json()) as { hasUpdate: boolean; forceUpdate: boolean }
    expect(latestSoft.hasUpdate).toBe(true)
    expect(latestSoft.forceUpdate).toBe(false)

    // Check /api/app/latest with currentVersionCode=12 (up to date)
    const latestCurrent = (await (
      await fetch(`${h.baseUrl}/api/app/latest?platform=android&channel=stable&currentVersionCode=12`)
    ).json()) as { hasUpdate: boolean; forceUpdate: boolean }
    expect(latestCurrent.hasUpdate).toBe(false)
    expect(latestCurrent.forceUpdate).toBe(false)

    // Without custom origin domain, download streams directly through the server (no 302 to default COS domain)
    const fullDl = await fetch(`${h.baseUrl}/api/app/download/${created.id}`, {
      redirect: 'manual',
    })
    expect(fullDl.status).toBe(200)
    expect(fullDl.headers.get('content-disposition')).toContain('attachment')
    expect(fullDl.headers.get('etag')).toBe('"apk-etag-1"')
    expect(Buffer.from(await fullDl.arrayBuffer()).equals(apkBytes)).toBe(true)
    expect(h.presignGetSpy).not.toHaveBeenCalled()

    // Range download returns 206 Partial Content
    const rangeDl = await fetch(`${h.baseUrl}/api/app/download/${created.id}`, {
      headers: { Range: 'bytes=10-19' },
      redirect: 'manual',
    })
    expect(rangeDl.status).toBe(206)
    expect(rangeDl.headers.get('content-range')).toBe(`bytes 10-19/${apkBytes.byteLength}`)
    expect(Buffer.from(await rangeDl.arrayBuffer()).toString('utf8')).toBe('ABCDEFGHIJ')

    // Admin list & delete
    const listRes = await fetch(`${h.baseUrl}/api/admin/app-releases`, {
      headers: { Cookie: h.adminCookie },
    })
    expect(listRes.status).toBe(200)
    expect(((await listRes.json()) as { items: unknown[] }).items).toHaveLength(1)

    const delRes = await fetch(`${h.baseUrl}/api/admin/app-releases/${created.id}`, {
      method: 'DELETE',
      headers: { Origin: h.baseUrl, Cookie: h.adminCookie },
    })
    expect(delRes.status).toBe(200)
  })

  it('redirects /api/app/download/:id to presigned custom origin domain when configured, keeping ?proxy=1 fallback', async () => {
    const h = await createHarness({ releasesCustomDomain: 'dl.botc-replayer.top' })
    const apkBytes = Buffer.from('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ')
    h.objects.set('releases/android/stable/v1.0.0.apk', {
      data: apkBytes,
      contentType: 'application/vnd.android.package-archive',
      etag: '"apk-etag-custom"',
    })

    const createRes = await fetch(`${h.baseUrl}/api/admin/app-releases`, {
      method: 'POST',
      headers: {
        Origin: h.baseUrl,
        Cookie: h.adminCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        platform: 'android',
        channel: 'stable',
        versionName: '1.0.0',
        versionCode: 13,
        minSupportedCode: 1,
        forceUpdate: false,
        releaseNotes: '正式版',
        cosKey: 'releases/android/stable/v1.0.0.apk',
        sha256: VALID_SHA256,
        fileSize: apkBytes.byteLength,
        status: 'published',
      }),
    })
    expect(createRes.status).toBe(201)
    const created = ((await createRes.json()) as { item: { id: string } }).item

    const redirectDl = await fetch(`${h.baseUrl}/api/app/download/${created.id}`, {
      redirect: 'manual',
    })
    expect(redirectDl.status).toBe(302)
    expect(redirectDl.headers.get('cache-control')).toBe('no-store')
    expect(redirectDl.headers.get('x-checksum-sha256')).toBe(VALID_SHA256)
    const location = redirectDl.headers.get('location') ?? ''
    expect(
      location.startsWith('https://dl.botc-replayer.top/releases/android/stable/v1.0.0.apk?'),
    ).toBe(true)
    expect(location).toContain('response-content-disposition=')
    expect(location).toContain('q-signature=')
    expect(h.presignGetSpy).toHaveBeenCalledTimes(1)
    expect(h.getObjectRangeSpy).not.toHaveBeenCalled()

    const proxyDl = await fetch(`${h.baseUrl}/api/app/download/${created.id}?proxy=1`, {
      redirect: 'manual',
    })
    expect(proxyDl.status).toBe(200)
    expect(Buffer.from(await proxyDl.arrayBuffer()).equals(apkBytes)).toBe(true)
  })

  it('implements Expo Updates Protocol v1 manifest (JSON, multipart, 204) and sanitized immutable OTA assets', async () => {
    const h = await createHarness()
    const adminHeaders = {
      Origin: h.baseUrl,
      Cookie: h.adminCookie,
      'Content-Type': 'application/json',
    }

    // No published OTA bundle -> 204 No Content with Expo protocol headers
    const noOta = await fetch(`${h.baseUrl}/api/app/ota/manifest`, {
      headers: {
        'expo-platform': 'android',
        'expo-runtime-version': '1.0.0',
        'expo-channel-name': 'stable',
      },
    })
    expect(noOta.status).toBe(204)
    expect(noOta.headers.get('expo-protocol-version')).toBe('1')
    expect(noOta.headers.get('expo-sfv-version')).toBe('0')
    expect(noOta.headers.get('cache-control')).toBe('private, max-age=0')

    // Upload mock OTA asset bytes
    const bundleBytes = Buffer.from('HERMES_BYTECODE_MOCK')
    const iconBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47])
    h.objects.set('ota/android/1.0.0/b1/bundles/android-main.hbc', {
      data: bundleBytes,
      contentType: 'application/octet-stream',
      etag: '"hbc-1"',
    })
    h.objects.set('ota/android/1.0.0/b1/assets/icon.png', {
      data: iconBytes,
      contentType: 'image/png',
      etag: '"png-1"',
    })

    // Admin creates published OTA bundle
    const createOta = await fetch(`${h.baseUrl}/api/admin/app-ota`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        platform: 'android',
        channel: 'stable',
        runtimeVersion: '1.0.0',
        bundleVersion: '1.0.0+ota.1',
        releaseNotes: '修复占卜师行动卡文案',
        cosPrefix: 'ota/android/1.0.0/b1',
        sha256: VALID_SHA256,
        status: 'published',
        manifestJson: {
          id: '11111111-2222-4333-8444-555555555555',
          launchAsset: {
            hash: 'abc',
            key: 'android-main',
            contentType: 'application/octet-stream',
            url: 'bundles/android-main.hbc',
          },
          assets: [
            {
              hash: 'def',
              key: 'icon',
              contentType: 'image/png',
              url: 'assets/icon.png',
            },
          ],
        },
      }),
    })
    expect(createOta.status).toBe(201)
    const bundle = ((await createOta.json()) as { item: { id: string } }).item

    // JSON manifest returns rewritten /api/app/ota/asset/:bundleId/* URLs
    const jsonManifestRes = await fetch(`${h.baseUrl}/api/app/ota/manifest`, {
      headers: {
        'expo-platform': 'android',
        'expo-runtime-version': '1.0.0',
        'expo-channel-name': 'stable',
        Accept: 'application/json',
      },
    })
    expect(jsonManifestRes.status).toBe(200)
    expect(jsonManifestRes.headers.get('expo-protocol-version')).toBe('1')
    const manifest = (await jsonManifestRes.json()) as {
      id: string
      runtimeVersion: string
      launchAsset: { url: string }
      assets: Array<{ url: string }>
    }
    expect(manifest.id).toBe('11111111-2222-4333-8444-555555555555')
    expect(manifest.runtimeVersion).toBe('1.0.0')
    expect(manifest.launchAsset.url).toContain(`/api/app/ota/asset/${bundle.id}/bundles/android-main.hbc`)
    expect(manifest.assets[0]?.url).toContain(`/api/app/ota/asset/${bundle.id}/assets/icon.png`)

    // Same current-update-id returns 204
    const upToDateRes = await fetch(`${h.baseUrl}/api/app/ota/manifest`, {
      headers: {
        'expo-platform': 'android',
        'expo-runtime-version': '1.0.0',
        'expo-current-update-id': '11111111-2222-4333-8444-555555555555',
      },
    })
    expect(upToDateRes.status).toBe(204)

    // Multipart/mixed negotiation works for native expo-updates
    const multiRes = await fetch(`${h.baseUrl}/api/app/ota/manifest`, {
      headers: {
        'expo-platform': 'android',
        'expo-runtime-version': '1.0.0',
        Accept: 'multipart/mixed, application/expo+json, application/json',
      },
    })
    expect(multiRes.status).toBe(200)
    expect(multiRes.headers.get('content-type')).toContain('multipart/mixed; boundary=')
    const multiBody = await multiRes.text()
    expect(multiBody).toContain('name="manifest"')
    expect(multiBody).toContain('11111111-2222-4333-8444-555555555555')

    // Asset streaming sets immutable Cache-Control
    const assetRes = await fetch(manifest.launchAsset.url)
    expect(assetRes.status).toBe(200)
    expect(assetRes.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')
    expect(Buffer.from(await assetRes.arrayBuffer()).equals(bundleBytes)).toBe(true)

    // Path traversal & NUL byte attacks blocked with 400 (sent via raw node:http path options so WHATWG URL parser does not pre-normalize)
    const parsedBase = new URL(h.baseUrl)
    const rawGetStatus = (rawPath: string) =>
      new Promise<number>((resolve, reject) => {
        const req = http.get(
          {
            hostname: parsedBase.hostname,
            port: Number(parsedBase.port),
            path: rawPath,
          },
          (res) => {
            res.resume()
            resolve(res.statusCode ?? 0)
          },
        )
        req.on('error', reject)
      })
    expect(await rawGetStatus(`/api/app/ota/asset/${bundle.id}/%2e%2e/secret.hbc`)).toBe(400)
    expect(await rawGetStatus(`/api/app/ota/asset/${bundle.id}/bundles/..%2fsecret.hbc`)).toBe(400)
    expect(await rawGetStatus(`/api/app/ota/asset/${bundle.id}/bundles/a%00b.hbc`)).toBe(400)
    expect(await rawGetStatus(`/api/app/ota/asset/${bundle.id}/bundles%5csecret.hbc`)).toBe(400)

    // Archiving bundle blocks asset access (404)
    const archiveRes = await fetch(`${h.baseUrl}/api/admin/app-ota/${bundle.id}`, {
      method: 'PATCH',
      headers: adminHeaders,
      body: JSON.stringify({ status: 'archived' }),
    })
    expect(archiveRes.status).toBe(200)
    expect((await fetch(manifest.launchAsset.url)).status).toBe(404)
  })
})
