import express from 'express'
import path from 'node:path'
import { Readable } from 'node:stream'
import type { ReadableStream as NodeWebReadableStream } from 'node:stream/web'
import {
  hashSessionToken,
  isAllowedWriteOrigin,
  parseCookies,
  SESSION_COOKIE_NAME,
} from '../announcements/auth.ts'
import type { AnnouncementStore } from '../announcements/db.ts'
import { resolveRequestHostHeader } from '../auth/requestAuth.ts'
import {
  resolveReleasesCosConfig,
  type CosClient,
  type CosGetObjectRangeResult,
} from '../cos/client.ts'
import type { MobileAppStore } from './db.ts'
import {
  buildAndroidAssetLinks,
  isValidAppPlatform,
  isValidAppReleaseStatus,
  isValidChannel,
  isValidEntityId,
  parseSha256Fingerprints,
  RELEASE_PRESIGN_EXPIRES_SEC,
  resolveMimeFromAssetPath,
  sanitizeCosRelativePath,
  sanitizeOtaAssetSubpath,
  validateCreateAppReleaseInput,
  validateCreateOtaBundleInput,
  validatePresignReleaseAssetInput,
  validateUpdateAppReleaseInput,
  validateUpdateOtaBundleInput,
  type AppOtaBundleRecord,
} from './schema.ts'

export interface MobileAppRouterOptions {
  mobileAppStore: MobileAppStore
  adminSessionStore: Pick<AnnouncementStore, 'findValidSession'>
  cosClient: CosClient
  allowedOrigins?: readonly string[]
  androidSha256Fingerprints?: string | readonly string[]
}

const VALID_RANGE_HEADER_RE = /^bytes=(\d*-\d*)(,\s*\d*-\d*)*$/i
const RELEASE_DOWNLOAD_PRESIGN_EXPIRES_SEC = 600

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function resolveRequestOriginPrefix(req: express.Request): string {
  const trustProxy = Boolean(req.app?.get('trust proxy'))
  const rawProto =
    trustProxy && typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0]?.trim().toLowerCase()
      : req.protocol
  const proto = rawProto === 'http' || rawProto === 'https' ? rawProto : 'https'
  const host = resolveRequestHostHeader(req)?.split(',')[0]?.trim()
  if (!host || /[/?#@\s\\]/.test(host)) return ''
  return `${proto}://${host}`
}

function buildDownloadFilename(versionName: string, cosKey: string): string {
  const safeVersion = versionName.replace(/[^a-zA-Z0-9._-]/g, '_') || 'latest'
  const ext = path.posix.extname(cosKey).toLowerCase()
  const safeExt = ext && /^\.[a-z0-9]{1,8}$/.test(ext) ? ext : '.apk'
  return `storytellers-folio-${safeVersion}${safeExt}`
}

function encodeAssetRelativePath(relPath: string): string {
  return relPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/')
}

function rewriteOtaAssetEntry(
  entry: unknown,
  bundleId: string,
  originPrefix: string,
): unknown {
  if (!isRecord(entry)) return entry
  const rawUrl = typeof entry.url === 'string' ? entry.url.trim() : ''
  const assetPrefix = `/api/app/ota/asset/${encodeURIComponent(bundleId)}/`
  let relPath: string | null = null

  if (rawUrl.startsWith(assetPrefix)) {
    relPath = sanitizeCosRelativePath(rawUrl.slice(assetPrefix.length))
  } else if (rawUrl && !/^[a-z][a-z0-9+.-]*:\/\//i.test(rawUrl)) {
    relPath = sanitizeCosRelativePath(rawUrl.replace(/^\/+/, ''))
  } else if (typeof entry.key === 'string') {
    const ext =
      typeof entry.fileExtension === 'string' ? entry.fileExtension.trim() : ''
    relPath = sanitizeCosRelativePath(`${entry.key.trim()}${ext}`)
  }

  if (!relPath) return entry
  const rewrittenUrl = `${originPrefix}${assetPrefix}${encodeAssetRelativePath(relPath)}`
  return { ...entry, url: rewrittenUrl }
}

function buildExpoUpdatesManifest(
  bundle: AppOtaBundleRecord,
  originPrefix: string,
): Record<string, unknown> | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(bundle.manifestJson)
  } catch {
    return null
  }
  if (!isRecord(parsed)) return null

  const manifestId =
    typeof parsed.id === 'string' && parsed.id.trim() ? parsed.id.trim() : bundle.id
  const createdAt =
    typeof parsed.createdAt === 'string' && parsed.createdAt.trim()
      ? parsed.createdAt.trim()
      : bundle.publishedAt ?? bundle.createdAt
  const launchAsset = rewriteOtaAssetEntry(
    parsed.launchAsset,
    bundle.id,
    originPrefix,
  )
  const assets = Array.isArray(parsed.assets)
    ? parsed.assets.map((item) => rewriteOtaAssetEntry(item, bundle.id, originPrefix))
    : []

  return {
    id: manifestId,
    createdAt,
    runtimeVersion: bundle.runtimeVersion,
    launchAsset,
    assets,
    metadata: {
      ...(isRecord(parsed.metadata) ? parsed.metadata : {}),
      bundleVersion: bundle.bundleVersion,
      channel: bundle.channel,
      releaseNotes: bundle.releaseNotes,
    },
    extra: isRecord(parsed.extra) ? parsed.extra : {},
  }
}

async function fetchCosStreamWithFallback(
  cosClient: CosClient,
  bucket: string,
  key: string,
  range?: string,
): Promise<CosGetObjectRangeResult> {
  if (typeof cosClient.getObjectRange === 'function') {
    return cosClient.getObjectRange(bucket, key, range ? { range } : undefined)
  }
  const obj = await cosClient.getObject(bucket, key)
  if (!obj.ok) return obj
  const bytes = new Uint8Array(obj.buffer)
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      if (bytes.byteLength > 0) controller.enqueue(bytes)
      controller.close()
    },
  })
  return {
    ok: true,
    stream,
    status: 200,
    contentLength: bytes.byteLength,
    contentRange: null,
    contentType: obj.contentType,
    etag: null,
  }
}

function pipeWebStreamToResponse(
  req: express.Request,
  res: express.Response,
  stream: ReadableStream<Uint8Array>,
): void {
  const nodeStream = Readable.fromWeb(stream as unknown as NodeWebReadableStream)
  const onClose = () => {
    if (!nodeStream.destroyed) {
      nodeStream.destroy()
    }
  }
  req.once('close', onClose)
  nodeStream.once('error', () => {
    req.off('close', onClose)
    if (!res.headersSent) {
      res.status(502).json({ error: '下载流传输中断' })
    } else if (!res.writableEnded) {
      res.destroy()
    }
  })
  nodeStream.once('end', () => {
    req.off('close', onClose)
  })
  nodeStream.pipe(res)
}

function extractRawOtaAssetSegments(req: express.Request): string[] | null {
  const rawUrl = req.originalUrl || req.url || ''
  const pathOnly = rawUrl.split('?')[0] ?? ''
  const marker = '/api/app/ota/asset/'
  const idx = pathOnly.indexOf(marker)
  if (idx < 0) return null
  const afterMarker = pathOnly.slice(idx + marker.length)
  const slashIdx = afterMarker.indexOf('/')
  if (slashIdx < 0) return null
  const rest = afterMarker.slice(slashIdx + 1)
  if (!rest) return null
  return rest.split('/')
}

/** Mount dual-track mobile release/OTA endpoints, Android App Links, and admin management routes. */
export function createMobileAppRouter(options: MobileAppRouterOptions): express.Router {
  const router = express.Router()

  // Admin write routes strictly keep cookie-only + strict Origin CSRF protection
  const requireAdminWriteOrigin: express.RequestHandler = (req, res, next) => {
    const hostHeader = resolveRequestHostHeader(req)
    if (!isAllowedWriteOrigin(req.headers.origin, hostHeader, options.allowedOrigins)) {
      res.status(403).json({ error: '非法请求来源（Origin 校验失败）' })
      return
    }
    next()
  }

  const requireAdminAuth: express.RequestHandler = (req, res, next) => {
    const cookies = parseCookies(req.headers.cookie)
    const token = cookies[SESSION_COOKIE_NAME]
    if (!token || !options.adminSessionStore.findValidSession(hashSessionToken(token))) {
      res.status(401).json({ error: '未登录或管理员会话已过期' })
      return
    }
    next()
  }

  // ---------- Public: Android Digital Asset Links ----------
  router.get('/.well-known/assetlinks.json', (_req, res) => {
    const fingerprints = parseSha256Fingerprints(options.androidSha256Fingerprints)
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'public, max-age=300')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.status(200).json(buildAndroidAssetLinks(fingerprints))
  })

  // ---------- Public: Native Release Check & Signed Streaming Download ----------
  router.get('/api/app/latest', (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')

    const rawPlatform =
      typeof req.query.platform === 'string' && req.query.platform.trim()
        ? req.query.platform.trim()
        : 'android'
    if (!isValidAppPlatform(rawPlatform)) {
      res.status(400).json({ error: 'platform 必须为 android 或 ios' })
      return
    }

    const rawChannel =
      typeof req.query.channel === 'string' && req.query.channel.trim()
        ? req.query.channel.trim()
        : 'stable'
    if (!isValidChannel(rawChannel)) {
      res.status(400).json({ error: 'channel 格式无效' })
      return
    }

    let currentVersionCode = 0
    if (req.query.currentVersionCode !== undefined && req.query.currentVersionCode !== '') {
      const parsed = Number(req.query.currentVersionCode)
      if (!Number.isInteger(parsed) || parsed < 0) {
        res.status(400).json({ error: 'currentVersionCode 必须为非负整数' })
        return
      }
      currentVersionCode = parsed
    }

    const latest = options.mobileAppStore.getLatestPublishedRelease(
      rawPlatform,
      rawChannel,
    )
    if (!latest) {
      res.status(200).json({
        hasUpdate: false,
        forceUpdate: false,
        latest: null,
      })
      return
    }

    const hasUpdate = latest.versionCode > currentVersionCode
    const forceUpdate =
      hasUpdate &&
      (latest.forceUpdate ||
        (currentVersionCode > 0 && currentVersionCode < latest.minSupportedCode))
    const downloadUrl = `/api/app/download/${encodeURIComponent(latest.id)}`

    res.status(200).json({
      hasUpdate,
      forceUpdate,
      downloadUrl,
      sha256: latest.sha256,
      fileSize: latest.fileSize,
      releaseNotes: latest.releaseNotes,
      latest: {
        id: latest.id,
        platform: latest.platform,
        channel: latest.channel,
        versionName: latest.versionName,
        versionCode: latest.versionCode,
        minSupportedCode: latest.minSupportedCode,
        forceUpdate: latest.forceUpdate,
        releaseNotes: latest.releaseNotes,
        sha256: latest.sha256,
        fileSize: latest.fileSize,
        downloadUrl,
        publishedAt: latest.publishedAt,
      },
    })
  })

  router.get('/api/app/download/:id', async (req, res) => {
    const id = typeof req.params.id === 'string' ? req.params.id.trim() : ''
    if (!isValidEntityId(id)) {
      res.status(400).json({ error: '无效的版本 ID' })
      return
    }
    const release = options.mobileAppStore.getReleaseById(id)
    if (!release || release.status !== 'published') {
      res.status(404).json({ error: '发行版本不存在或尚未发布' })
      return
    }

    const releasesCos = resolveReleasesCosConfig(options.cosClient.config)
    if (!releasesCos.configured) {
      res.status(503).json({ error: '发行包对象存储未配置' })
      return
    }

    const filename = buildDownloadFilename(release.versionName, release.cosKey)
    const fallbackContentType =
      release.platform === 'android'
        ? 'application/vnd.android.package-archive'
        : 'application/octet-stream'
    const forceProxy = req.query.proxy === '1' || req.query.proxy === 'true'
    if (
      !forceProxy &&
      releasesCos.customDomain &&
      typeof options.cosClient.presignGetUrl === 'function'
    ) {
      const signedUrl = options.cosClient.presignGetUrl(
        releasesCos.bucket,
        release.cosKey,
        {
          expiresSec: RELEASE_DOWNLOAD_PRESIGN_EXPIRES_SEC,
          responseContentDisposition: `attachment; filename="${filename}"`,
          responseContentType: fallbackContentType,
          customHost: releasesCos.customDomain,
        },
      )
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('X-Checksum-Sha256', release.sha256)
      res.redirect(302, signedUrl)
      return
    }

    const rawRange =
      typeof req.headers.range === 'string' ? req.headers.range.trim() : undefined
    if (rawRange && !VALID_RANGE_HEADER_RE.test(rawRange)) {
      res.status(416).json({ error: '无效的 Range 请求头' })
      return
    }

    const upstream = await fetchCosStreamWithFallback(
      options.cosClient,
      releasesCos.bucket,
      release.cosKey,
      rawRange,
    )
    if (!upstream.ok) {
      res.status(upstream.status).json({ error: upstream.error })
      return
    }

    res.setHeader('Content-Type', upstream.contentType || fallbackContentType)
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.setHeader('Accept-Ranges', 'bytes')
    res.setHeader('ETag', upstream.etag || `"${release.sha256}"`)
    res.setHeader('X-Checksum-Sha256', release.sha256)
    res.setHeader('Cache-Control', 'public, max-age=3600')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (upstream.contentLength !== null) {
      res.setHeader('Content-Length', String(upstream.contentLength))
    }
    if (upstream.contentRange) {
      res.setHeader('Content-Range', upstream.contentRange)
    }

    res.status(upstream.status)
    pipeWebStreamToResponse(req, res, upstream.stream)
  })

  // ---------- Public: Self-Hosted Expo Updates Protocol v1 ----------
  router.get('/api/app/ota/manifest', (req, res) => {
    res.setHeader('expo-protocol-version', '1')
    res.setHeader('expo-sfv-version', '0')
    res.setHeader('Cache-Control', 'private, max-age=0')
    res.setHeader('X-Content-Type-Options', 'nosniff')

    const rawPlatform = (
      req.get('expo-platform') ??
      (typeof req.query.platform === 'string' ? req.query.platform : '')
    ).trim()
    if (!isValidAppPlatform(rawPlatform)) {
      res.status(400).json({ error: '缺少或无效的 expo-platform 请求头' })
      return
    }

    const runtimeVersion = (
      req.get('expo-runtime-version') ??
      (typeof req.query.runtimeVersion === 'string' ? req.query.runtimeVersion : '')
    ).trim()
    if (!runtimeVersion || runtimeVersion.length > 64) {
      res.status(400).json({ error: '缺少或无效的 expo-runtime-version 请求头' })
      return
    }

    const channelRaw = (
      req.get('expo-channel-name') ??
      (typeof req.query.channel === 'string' ? req.query.channel : '')
    ).trim()
    const channel = channelRaw || 'stable'
    if (!isValidChannel(channel)) {
      res.status(400).json({ error: '无效的 expo-channel-name 请求头' })
      return
    }

    const currentUpdateId = (req.get('expo-current-update-id') ?? '').trim()
    const bundle = options.mobileAppStore.getLatestPublishedOtaBundle(
      rawPlatform,
      channel,
      runtimeVersion,
    )
    if (!bundle) {
      res.status(204).end()
      return
    }

    const originPrefix = resolveRequestOriginPrefix(req)
    const manifest = buildExpoUpdatesManifest(bundle, originPrefix)
    if (!manifest) {
      res.status(500).json({ error: 'OTA 清单数据损坏' })
      return
    }

    if (
      currentUpdateId &&
      typeof manifest.id === 'string' &&
      manifest.id.toLowerCase() === currentUpdateId.toLowerCase()
    ) {
      res.status(204).end()
      return
    }

    const accept = (req.get('accept') ?? '').toLowerCase()
    const wantsMultipart =
      accept.includes('multipart/mixed') &&
      !accept.startsWith('application/json') &&
      !accept.startsWith('application/expo+json')

    if (wantsMultipart) {
      const boundary = `botc-expo-update-${bundle.id.slice(0, 8)}`
      const body = [
        `--${boundary}`,
        'Content-Disposition: form-data; name="manifest"',
        'Content-Type: application/json; charset=utf-8',
        '',
        JSON.stringify(manifest),
        `--${boundary}--`,
        '',
      ].join('\r\n')
      res.setHeader('Content-Type', `multipart/mixed; boundary=${boundary}`)
      res.status(200).send(body)
      return
    }

    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.status(200).json(manifest)
  })

  router.get('/api/app/ota/asset/:bundleId/*assetPath', async (req, res) => {
    const bundleId =
      typeof req.params.bundleId === 'string' ? req.params.bundleId.trim() : ''
    if (!isValidEntityId(bundleId)) {
      res.status(400).json({ error: '无效的 OTA Bundle ID' })
      return
    }

    const rawSegments = extractRawOtaAssetSegments(req)
    const safeSubpath = rawSegments ? sanitizeOtaAssetSubpath(rawSegments) : null
    if (!safeSubpath) {
      res.status(400).json({ error: '非法的资源路径' })
      return
    }

    const bundle = options.mobileAppStore.getOtaBundleById(bundleId)
    if (!bundle || bundle.status !== 'published') {
      res.status(404).json({ error: 'OTA 资源包不存在或尚未发布' })
      return
    }

    const releasesCos = resolveReleasesCosConfig(options.cosClient.config)
    if (!releasesCos.configured) {
      res.status(503).json({ error: '发行包对象存储未配置' })
      return
    }

    const cosKey = sanitizeCosRelativePath(`${bundle.cosPrefix}/${safeSubpath}`)
    if (!cosKey || !cosKey.startsWith(`${bundle.cosPrefix}/`)) {
      res.status(400).json({ error: '非法的资源对象路径' })
      return
    }

    const rawRange =
      typeof req.headers.range === 'string' ? req.headers.range.trim() : undefined
    if (rawRange && !VALID_RANGE_HEADER_RE.test(rawRange)) {
      res.status(416).json({ error: '无效的 Range 请求头' })
      return
    }

    const upstream = await fetchCosStreamWithFallback(
      options.cosClient,
      releasesCos.bucket,
      cosKey,
      rawRange,
    )
    if (!upstream.ok) {
      res.status(upstream.status).json({ error: upstream.error })
      return
    }

    res.setHeader(
      'Content-Type',
      upstream.contentType || resolveMimeFromAssetPath(safeSubpath),
    )
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
    res.setHeader('Accept-Ranges', 'bytes')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if (upstream.etag) {
      res.setHeader('ETag', upstream.etag)
    }
    if (upstream.contentLength !== null) {
      res.setHeader('Content-Length', String(upstream.contentLength))
    }
    if (upstream.contentRange) {
      res.setHeader('Content-Range', upstream.contentRange)
    }

    res.status(upstream.status)
    pipeWebStreamToResponse(req, res, upstream.stream)
  })

  // ---------- Admin: App Releases Management ----------
  router.get('/api/admin/app-releases', requireAdminAuth, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const rawPlatform = typeof req.query.platform === 'string' ? req.query.platform.trim() : ''
    const rawChannel = typeof req.query.channel === 'string' ? req.query.channel.trim() : ''
    const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : ''
    const releasesCos = resolveReleasesCosConfig(options.cosClient.config)
    res.status(200).json({
      items: options.mobileAppStore.listReleases({
        ...(isValidAppPlatform(rawPlatform) ? { platform: rawPlatform } : {}),
        ...(rawChannel && isValidChannel(rawChannel) ? { channel: rawChannel } : {}),
        ...(isValidAppReleaseStatus(rawStatus) ? { status: rawStatus } : {}),
      }),
      cosReleasesConfigured: releasesCos.configured,
    })
  })

  router.post(
    '/api/admin/app-releases/presign',
    requireAdminWriteOrigin,
    requireAdminAuth,
    express.json({ limit: '16kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const releasesCos = resolveReleasesCosConfig(options.cosClient.config)
      if (!releasesCos.configured) {
        res.status(503).json({ error: '发行包对象存储未配置' })
        return
      }
      const checked = validatePresignReleaseAssetInput(req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      const putUrl = options.cosClient.presignPutUrl(
        releasesCos.bucket,
        checked.value.cosKey,
        checked.value.contentType,
        RELEASE_PRESIGN_EXPIRES_SEC,
      )
      res.status(201).json({
        cosKey: checked.value.cosKey,
        bucket: releasesCos.bucket,
        putUrl,
        contentType: checked.value.contentType,
        expiresSec: RELEASE_PRESIGN_EXPIRES_SEC,
      })
    },
  )

  router.post(
    '/api/admin/app-releases',
    requireAdminWriteOrigin,
    requireAdminAuth,
    express.json({ limit: '64kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const checked = validateCreateAppReleaseInput(req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      const item = options.mobileAppStore.createRelease(checked.value)
      res.status(201).json({ item })
    },
  )

  router.patch(
    '/api/admin/app-releases/:id',
    requireAdminWriteOrigin,
    requireAdminAuth,
    express.json({ limit: '64kb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const id = typeof req.params.id === 'string' ? req.params.id.trim() : ''
      if (!isValidEntityId(id)) {
        res.status(400).json({ error: '无效的版本 ID' })
        return
      }
      const checked = validateUpdateAppReleaseInput(req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      const item = options.mobileAppStore.updateRelease(id, checked.value)
      if (!item) {
        res.status(404).json({ error: '发行版本不存在' })
        return
      }
      res.status(200).json({ item })
    },
  )

  router.delete(
    '/api/admin/app-releases/:id',
    requireAdminWriteOrigin,
    requireAdminAuth,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const id = typeof req.params.id === 'string' ? req.params.id.trim() : ''
      if (!isValidEntityId(id)) {
        res.status(400).json({ error: '无效的版本 ID' })
        return
      }
      if (!options.mobileAppStore.deleteRelease(id)) {
        res.status(404).json({ error: '发行版本不存在' })
        return
      }
      res.status(200).json({ ok: true })
    },
  )

  // ---------- Admin: OTA Bundles Management ----------
  router.get('/api/admin/app-ota', requireAdminAuth, (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    const rawPlatform = typeof req.query.platform === 'string' ? req.query.platform.trim() : ''
    const rawChannel = typeof req.query.channel === 'string' ? req.query.channel.trim() : ''
    const rawRuntime =
      typeof req.query.runtimeVersion === 'string' ? req.query.runtimeVersion.trim() : ''
    const rawStatus = typeof req.query.status === 'string' ? req.query.status.trim() : ''
    const releasesCos = resolveReleasesCosConfig(options.cosClient.config)
    res.status(200).json({
      items: options.mobileAppStore.listOtaBundles({
        ...(isValidAppPlatform(rawPlatform) ? { platform: rawPlatform } : {}),
        ...(rawChannel && isValidChannel(rawChannel) ? { channel: rawChannel } : {}),
        ...(rawRuntime ? { runtimeVersion: rawRuntime } : {}),
        ...(isValidAppReleaseStatus(rawStatus) ? { status: rawStatus } : {}),
      }),
      cosReleasesConfigured: releasesCos.configured,
    })
  })

  router.post(
    '/api/admin/app-ota',
    requireAdminWriteOrigin,
    requireAdminAuth,
    express.json({ limit: '1mb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const checked = validateCreateOtaBundleInput(req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      const item = options.mobileAppStore.createOtaBundle(checked.value)
      res.status(201).json({ item })
    },
  )

  router.patch(
    '/api/admin/app-ota/:id',
    requireAdminWriteOrigin,
    requireAdminAuth,
    express.json({ limit: '1mb' }),
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const id = typeof req.params.id === 'string' ? req.params.id.trim() : ''
      if (!isValidEntityId(id)) {
        res.status(400).json({ error: '无效的 OTA Bundle ID' })
        return
      }
      const checked = validateUpdateOtaBundleInput(req.body)
      if (!checked.ok) {
        res.status(checked.status).json({ error: checked.error })
        return
      }
      const item = options.mobileAppStore.updateOtaBundle(id, checked.value)
      if (!item) {
        res.status(404).json({ error: 'OTA 资源包不存在' })
        return
      }
      res.status(200).json({ item })
    },
  )

  router.delete(
    '/api/admin/app-ota/:id',
    requireAdminWriteOrigin,
    requireAdminAuth,
    (req, res) => {
      res.setHeader('Cache-Control', 'no-store')
      const id = typeof req.params.id === 'string' ? req.params.id.trim() : ''
      if (!isValidEntityId(id)) {
        res.status(400).json({ error: '无效的 OTA Bundle ID' })
        return
      }
      if (!options.mobileAppStore.deleteOtaBundle(id)) {
        res.status(404).json({ error: 'OTA 资源包不存在' })
        return
      }
      res.status(200).json({ ok: true })
    },
  )

  router.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction,
    ) => {
      const typed = err as { type?: string }
      if (typed?.type === 'entity.too.large') {
        res.status(413).json({ error: '请求内容超出大小限制' })
        return
      }
      if (typed?.type === 'entity.parse.failed') {
        res.status(400).json({ error: '请求体 JSON 格式无效' })
        return
      }
      next(err)
    },
  )

  return router
}
