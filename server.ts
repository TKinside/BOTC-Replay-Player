import express from 'express'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  configureImageProxyDiskCache,
  detectImageMimeFromBytes,
  fetchProxiedImage,
  MAX_PROXY_IMAGE_BYTES,
  parseAndValidateProxyTargetUrl,
  ProxyError,
} from './server/imageProxy.ts'
import { createAdminOverviewRouter } from './server/admin/overviewRouter.ts'
import {
  buildProfileOgMeta,
  buildShareOgMeta,
  injectOgMetaIntoHtml,
} from './server/meta/ogHtml.ts'
import {
  createLoginRateLimiter,
  resolveCookieSecure,
} from './server/announcements/auth.ts'
import {
  createAnnouncementStore,
  openAnnouncementDb,
} from './server/announcements/db.ts'
import {
  createAnnouncementRouter,
  type SiteInfo,
} from './server/announcements/router.ts'
import {
  createFeedbackStore,
  initFeedbackSchema,
} from './server/feedback/db.ts'
import { createFeedbackRouter } from './server/feedback/router.ts'
import { createVisionProxyRouter } from './server/visionProxy.ts'
import { runServerMigrations } from './server/db/migrations.ts'
import { readCosConfigFromEnv, createCosClient } from './server/cos/client.ts'
import { createBackupScheduler } from './server/cos/backupScheduler.ts'
import { createUserAccountStore } from './server/accounts/db.ts'
import { createAccountRouter } from './server/accounts/router.ts'
import { createCloudSyncStore } from './server/sync/db.ts'
import { createSyncRouter } from './server/sync/router.ts'
import { buildCosPublicUrl } from './server/media/schema.ts'
import { cleanupOrphanMediaAssets, createMediaStore } from './server/media/db.ts'
import { createMediaRouter } from './server/media/router.ts'
import { createSocialStore } from './server/social/db.ts'
import { createSocialRouter } from './server/social/router.ts'
import { createCommunityStore } from './server/community/db.ts'
import { createCommunityRouter } from './server/community/router.ts'
import { createGlobalStatsStore } from './server/stats/db.ts'
import { OFFICIAL_CATALOG_VERSION } from './server/stats/officialCatalog.ts'
import { createGlobalStatsRouter } from './server/stats/router.ts'
import { createLiveBridgeStore } from './server/liveBridge/store.ts'
import { createLiveBridgeRouter } from './server/liveBridge/router.ts'
import { createMakerStore } from './server/maker/db.ts'
import { createMakerRouter } from './server/maker/router.ts'
import { createMobileAppStore } from './server/mobileApp/db.ts'
import { createMobileAppRouter } from './server/mobileApp/router.ts'
import { createMaintenanceStore } from './server/maintenance/store.ts'
import {
  createFullSiteShutdownMiddleware,
  createMaintenanceGate,
  hasValidAdminSession,
  toPublicMaintenanceState,
} from './server/maintenance/gate.ts'
import { loadMaintenanceTemplateHtml } from './server/maintenance/pageHtml.ts'
import { createMaintenanceRouter } from './server/maintenance/router.ts'

function readOptionalEnv(name: string): string | null {
  const val = process.env[name]?.trim()
  return val ? val : null
}

function normalizeOriginCandidate(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed === 'null') return null
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return `${parsed.origin}/`
  } catch {
    return null
  }
}

function extractProxyFallbackReferers(
  req: express.Request,
  extraOrigins?: readonly string[],
): string[] {
  const seen = new Set<string>()
  const add = (candidate: string | null) => {
    if (candidate && !seen.has(candidate)) {
      seen.add(candidate)
    }
  }
  const originHeader = req.get('origin')
  const refererHeader = req.get('referer')
  add(normalizeOriginCandidate(originHeader))
  add(normalizeOriginCandidate(refererHeader))

  const rawProto = (req.get('x-forwarded-proto') ?? '')
    .split(',')[0]
    ?.trim()
    .toLowerCase()
  const proto = rawProto === 'http' || rawProto === 'https' ? rawProto : req.protocol
  const rawHost = req.get('host')?.trim()
  if (rawHost && !/[/?#@\s\\]/.test(rawHost) && (proto === 'http' || proto === 'https')) {
    add(normalizeOriginCandidate(`${proto}://${rawHost}`))
  }

  if (extraOrigins) {
    for (const origin of extraOrigins) {
      add(normalizeOriginCandidate(origin))
    }
  }
  return [...seen]
}

function matchCosMediaKey(
  validatedUrl: URL,
  mediaBucket: string,
  region: string,
): string | null {
  const expectedHost = `${mediaBucket}.cos.${region}.myqcloud.com`.toLowerCase()
  if (
    validatedUrl.protocol !== 'https:' ||
    validatedUrl.hostname.toLowerCase() !== expectedHost ||
    validatedUrl.port !== ''
  ) {
    return null
  }
  const rawKey = validatedUrl.pathname.replace(/^\/+/, '')
  if (!rawKey) return null
  let decodedKey: string
  try {
    decodedKey = decodeURIComponent(rawKey)
  } catch {
    return null
  }
  if (!decodedKey || decodedKey.includes('\0') || decodedKey.includes('..')) {
    return null
  }
  return decodedKey
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT) || 3000
const IS_PROD = process.env.NODE_ENV === 'production'

async function startServer() {
  const app = express()
  app.disable('x-powered-by')

  if (process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true') {
    app.set('trust proxy', 1)
  }

  const dataDir = process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.resolve(__dirname, 'data')
  const rawImageProxyCacheMb = process.env.IMAGE_PROXY_DISK_CACHE_MB?.trim()
  const imageProxyCacheMb =
    rawImageProxyCacheMb !== undefined && rawImageProxyCacheMb !== ''
      ? Number(rawImageProxyCacheMb)
      : 512
  if (Number.isFinite(imageProxyCacheMb) && imageProxyCacheMb > 0) {
    configureImageProxyDiskCache({
      dir: path.join(dataDir, 'image-proxy-cache'),
      maxBytes: Math.floor(imageProxyCacheMb * 1024 * 1024),
    })
  } else {
    configureImageProxyDiskCache(null)
  }

  const dbPath = path.join(dataDir, 'botc.sqlite')
  const uploadsDir = path.join(dataDir, 'uploads')
  const feedbackUploadsDir = path.join(dataDir, 'feedback-uploads')
  const makerCoversDir = path.join(dataDir, 'maker-covers')
  const db = openAnnouncementDb(dbPath)
  initFeedbackSchema(db)
  runServerMigrations(db)
  const maintenanceStore = createMaintenanceStore(db)
  const maintenanceTemplateHtml = loadMaintenanceTemplateHtml(
    path.resolve(__dirname, 'deploy', 'maintenance.html'),
  )
  const cosConfig = readCosConfigFromEnv()
  const cosClient = createCosClient(cosConfig)
  const resolveAvatarUrl = (key: string | null) => buildCosPublicUrl(cosConfig, key)
  const store = createAnnouncementStore(db)
  const feedbackStore = createFeedbackStore(db)
  const socialStore = createSocialStore(db, { resolveAvatarUrl })
  const communityStore = createCommunityStore(db, { resolveAvatarUrl })
  const userStore = createUserAccountStore(db, {
    resolveAvatarUrl,
    onPublicDataChanged: () => {
      socialStore.invalidatePublicCache()
    },
  })
  const globalStatsStore = createGlobalStatsStore(db, { resolveAvatarUrl })
  const rebuiltFactsCount = globalStatsStore.ensureCatalogFactsUpToDate()
  const backfilledFactsCount = globalStatsStore.backfillMissingFacts()
  if (rebuiltFactsCount > 0 || backfilledFactsCount > 0) {
    console.log(
      `[INFO][GlobalStats][server.ts] catalog=v${OFFICIAL_CATALOG_VERSION} rebuilt=${rebuiltFactsCount} backfilled=${backfilledFactsCount}`,
    )
  }
  const syncStore = createCloudSyncStore(db, {
    onMatchFactsChanged: (matchRowId, nowIso) => {
      globalStatsStore.upsertFactsForMatchRow(matchRowId, nowIso)
    },
    onPublicDataChanged: () => {
      socialStore.invalidatePublicCache()
    },
  })
  const mediaStore = createMediaStore(db)
  const mobileAppStore = createMobileAppStore(db)
  const liveBridgeStore = createLiveBridgeStore()
  const makerStore = createMakerStore(db)
  const backupScheduler = createBackupScheduler({
    db,
    dbPath,
    cosConfig,
    beforeBackup: async () => {
      userStore.purgeExpiredUserSessions()
      syncStore.purgeExpiredTrashAndOrphans()
      await cleanupOrphanMediaAssets(mediaStore, cosClient)
    },
  })
  backupScheduler.start()

  const allowedOrigins = process.env.ALLOWED_ORIGIN
    ? process.env.ALLOWED_ORIGIN.split(',')
        .map((item) => item.trim())
        .filter(Boolean)
    : undefined

  const imageProxyLimiter = createLoginRateLimiter({
    windowMs: 60 * 1000,
    maxAttempts: 180,
  })

  app.get('/api/image-proxy', async (req, res) => {
    const clientIp = req.ip || req.socket?.remoteAddress || 'unknown'
    const limitCheck = imageProxyLimiter.check(clientIp)
    if (!limitCheck.allowed) {
      res.setHeader('Retry-After', String(limitCheck.retryAfterSec))
      res.status(429).json({
        error: 'Too many image proxy requests',
        retryAfterSec: limitCheck.retryAfterSec,
      })
      return
    }
    imageProxyLimiter.recordFailure(clientIp)

    const rawUrl = typeof req.query.url === 'string' ? req.query.url : ''
    const validated = parseAndValidateProxyTargetUrl(rawUrl)
    if (!validated.ok) {
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.status(validated.status).json({ error: validated.reason })
      return
    }
    const fallbackReferers = extractProxyFallbackReferers(req, allowedOrigins)
    try {
      if (cosClient.config.mediaConfigured) {
        const cosKey = matchCosMediaKey(
          validated.url,
          cosConfig.mediaBucket,
          cosConfig.region,
        )
        if (cosKey) {
          const cosRes = await cosClient.getObject(
            cosConfig.mediaBucket,
            cosKey,
            MAX_PROXY_IMAGE_BYTES,
          )
          if (cosRes.ok) {
            const detectedMime = detectImageMimeFromBytes(cosRes.buffer)
            if (detectedMime) {
              res.setHeader('Content-Type', detectedMime)
              res.setHeader('Content-Length', String(cosRes.buffer.byteLength))
              res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=86400')
              res.setHeader('X-Content-Type-Options', 'nosniff')
              res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'")
              res.status(200).send(cosRes.buffer)
              return
            }
            console.warn(
              '[image-proxy]',
              415,
              validated.url.hostname,
              'COS object failed image magic-byte check',
            )
          }
        }
      }

      const { buffer, contentType } = await fetchProxiedImage(rawUrl, {
        fallbackReferers,
      })
      res.setHeader('Content-Type', contentType)
      res.setHeader('Content-Length', String(buffer.byteLength))
      res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=86400')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'")
      res.status(200).send(buffer)
    } catch (err) {
      let safeHost = 'invalid-url'
      try {
        safeHost = new URL(rawUrl).hostname
      } catch {
        // keep fallback
      }
      if (err instanceof ProxyError) {
        console.warn('[image-proxy]', err.status, safeHost, err.message)
        res.status(err.status).json({ error: err.message })
        return
      }
      console.warn('[image-proxy]', 502, safeHost, 'Unable to load image')
      res.status(502).json({ error: 'Unable to load image' })
    }
  })

  app.get('/api/health', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.status(200).json({ ok: true, timestamp: new Date().toISOString() })
  })

  app.use(
    createMaintenanceGate({
      store: maintenanceStore,
      adminSessionStore: store,
    }),
  )

  const siteInfo: SiteInfo = {
    icpBeian: readOptionalEnv('ICP_BEIAN'),
    mpsBeian: readOptionalEnv('MPS_BEIAN'),
    mpsBeianCode: readOptionalEnv('MPS_BEIAN_CODE'),
  }
  const cookieSecure = resolveCookieSecure(process.env.COOKIE_SECURE, IS_PROD)

  app.use(
    createAnnouncementRouter({
      store,
      uploadsDir,
      adminPasswordHash: process.env.ADMIN_PASSWORD_HASH ?? '',
      isProd: IS_PROD,
      cookieSecure,
      siteInfo,
      allowedOrigins,
    }),
  )
  app.use(
    createFeedbackRouter({
      store: feedbackStore,
      sessionStore: store,
      feedbackUploadsDir,
      allowedOrigins,
    }),
  )
  app.use(
    createAccountRouter({
      userStore,
      adminSessionStore: store,
      backupScheduler,
      cosClient,
      cosBackupConfigured: cosConfig.backupConfigured,
      cosMediaConfigured: cosConfig.mediaConfigured,
      cookieSecure,
      allowedOrigins,
      onStatsGovernanceChanged: () => {
        globalStatsStore.invalidateCache()
        socialStore.invalidatePublicCache()
      },
      getMaintenanceState: (req) =>
        toPublicMaintenanceState(
          maintenanceStore.get(),
          hasValidAdminSession(req, store),
        ),
    }),
  )
  app.use(
    createMaintenanceRouter({
      store: maintenanceStore,
      adminSessionStore: store,
      allowedOrigins,
      templateHtml: maintenanceTemplateHtml,
    }),
  )
  app.use(
    createAdminOverviewRouter({
      db,
      dbPath,
      dataDir,
      uploadsDir,
      feedbackUploadsDir,
      maintenanceStore,
      adminSessionStore: store,
      backupScheduler,
      allowedOrigins,
    }),
  )
  app.use(
    createSyncRouter({
      syncStore,
      userStore,
      allowedOrigins,
    }),
  )
  app.use(
    createSocialRouter({
      socialStore,
      userStore,
      allowedOrigins,
    }),
  )
  app.use(
    createCommunityRouter({
      communityStore,
      userStore,
      adminSessionStore: store,
      allowedOrigins,
    }),
  )
  app.use(
    createMediaRouter({
      mediaStore,
      userStore,
      cosClient,
      allowedOrigins,
      onPublicDataChanged: () => {
        socialStore.invalidatePublicCache()
      },
    }),
  )
  app.use(
    createGlobalStatsRouter({
      statsStore: globalStatsStore,
      userStore,
      allowedOrigins,
    }),
  )
  app.use(
    createLiveBridgeRouter({
      store: liveBridgeStore,
      userStore,
      allowedOrigins,
    }),
  )
  app.use(
    createMakerRouter({
      store: makerStore,
      userStore,
      adminSessionStore: store,
      coversDir: makerCoversDir,
      allowedOrigins,
    }),
  )
  app.use(createVisionProxyRouter({ allowedOrigins, userStore }))
  app.use(
    createMobileAppRouter({
      mobileAppStore,
      adminSessionStore: store,
      cosClient,
      allowedOrigins,
      androidSha256Fingerprints: process.env.ANDROID_APP_SHA256_FINGERPRINTS,
    }),
  )

  app.use(
    createFullSiteShutdownMiddleware({
      store: maintenanceStore,
      adminSessionStore: store,
      templateHtml: maintenanceTemplateHtml,
      isProd: IS_PROD,
    }),
  )

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist')
    app.use(
      '/assets',
      express.static(path.join(distDir, 'assets'), {
        immutable: true,
        maxAge: '365d',
        etag: true,
      }),
    )
    app.use(
      express.static(distDir, {
        maxAge: '1h',
        setHeaders(res, filePath) {
          if (path.basename(filePath) === 'index.html') {
            res.setHeader('Cache-Control', 'no-cache')
          }
        },
      }),
    )
    const indexHtmlPath = path.join(distDir, 'index.html')
    const cachedIndexHtml = fs.readFileSync(indexHtmlPath, 'utf8')
    const resolveRequestOrigin = (req: express.Request): string => {
      const proto =
        req.app.get('trust proxy') && typeof req.headers['x-forwarded-proto'] === 'string'
          ? req.headers['x-forwarded-proto'].split(',')[0]!.trim()
          : req.protocol
      const host =
        req.app.get('trust proxy') && typeof req.headers['x-forwarded-host'] === 'string'
          ? req.headers['x-forwarded-host'].split(',')[0]!.trim()
          : req.headers.host ?? ''
      return host ? `${proto}://${host}` : ''
    }

    app.get('/maker/s/:slug', (req, res) => {
      res.setHeader('Cache-Control', 'no-cache')
      const slug = typeof req.params.slug === 'string' ? req.params.slug.trim().toLowerCase() : ''
      const script =
        slug && !maintenanceStore.get().enabled
          ? makerStore.getCommunityScriptBySlug(slug)
          : null
      if (!script) {
        res.type('html').send(cachedIndexHtml)
        return
      }
      const html = injectOgMetaIntoHtml(
        cachedIndexHtml,
        {
          title: `${script.title} — 血染钟楼剧本`,
          description: script.summary || `${script.authorName || script.authorDisplayName} · ${script.roleCount} 个角色 · ${script.playerCountLabel}`,
          urlPath: `/maker/s/${script.slug}`,
          type: 'article',
        },
        resolveRequestOrigin(req),
      )
      res.type('html').send(html)
    })

    app.get('/s/:slug', (req, res) => {
      res.setHeader('Cache-Control', 'no-cache')
      const slug = typeof req.params.slug === 'string' ? req.params.slug.trim() : ''
      const ogInfo =
        slug && !maintenanceStore.get().enabled
          ? socialStore.getShareOgInfo(slug)
          : null
      if (!ogInfo) {
        res.type('html').send(cachedIndexHtml)
        return
      }
      const html = injectOgMetaIntoHtml(
        cachedIndexHtml,
        buildShareOgMeta(ogInfo),
        resolveRequestOrigin(req),
      )
      res.type('html').send(html)
    })

    app.get('/u/:handle', (req, res) => {
      res.setHeader('Cache-Control', 'no-cache')
      const handle = typeof req.params.handle === 'string' ? req.params.handle.trim() : ''
      const ogInfo =
        handle && !maintenanceStore.get().enabled
          ? socialStore.getProfileOgInfo(handle)
          : null
      if (!ogInfo) {
        res.type('html').send(cachedIndexHtml)
        return
      }
      const html = injectOgMetaIntoHtml(
        cachedIndexHtml,
        buildProfileOgMeta(ogInfo),
        resolveRequestOrigin(req),
      )
      res.type('html').send(html)
    })

    app.get('{*splat}', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache')
      res.type('html').send(cachedIndexHtml)
    })
  } else {
    const { createServer: createViteServer } = await import('vite')
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    })
    app.use(vite.middlewares)
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Storyteller's Folio server listening on http://localhost:${PORT}`)
  })

  let shuttingDown = false
  const shutdown = () => {
    if (shuttingDown) return
    shuttingDown = true
    backupScheduler.stop()
    socialStore.flushViewCounts()
    liveBridgeStore.shutdown()
    server.close(() => {
      socialStore.flushViewCounts()
      store.close()
      process.exit(0)
    })
    setTimeout(() => {
      try {
        socialStore.flushViewCounts()
        store.close()
      } catch {
        // ignore double close
      }
      process.exit(0)
    }, 3000).unref()
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
}

void startServer()
