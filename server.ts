import express from 'express'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { fetchProxiedImage, ProxyError } from './server/imageProxy.ts'
import {
  createAnnouncementStore,
  openAnnouncementDb,
} from './server/announcements/db.ts'
import { createAnnouncementRouter } from './server/announcements/router.ts'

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
  const dbPath = path.join(dataDir, 'botc.sqlite')
  const uploadsDir = path.join(dataDir, 'uploads')
  const db = openAnnouncementDb(dbPath)
  const store = createAnnouncementStore(db)

  const allowedOrigins = process.env.ALLOWED_ORIGIN
    ? process.env.ALLOWED_ORIGIN.split(',')
        .map((item) => item.trim())
        .filter(Boolean)
    : undefined

  app.get('/api/image-proxy', async (req, res) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : ''
    try {
      const { buffer, contentType } = await fetchProxiedImage(rawUrl)
      res.setHeader('Content-Type', contentType)
      res.setHeader('Content-Length', String(buffer.byteLength))
      res.setHeader('Cache-Control', 'public, max-age=3600')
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

  app.use(
    createAnnouncementRouter({
      store,
      uploadsDir,
      adminPasswordHash: process.env.ADMIN_PASSWORD_HASH ?? '',
      isProd: IS_PROD,
      allowedOrigins,
    }),
  )

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist')
    app.use(express.static(distDir))
    app.get('{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'))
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
    console.log(`BOTC Replay Player server listening on http://localhost:${PORT}`)
  })

  let shuttingDown = false
  const shutdown = () => {
    if (shuttingDown) return
    shuttingDown = true
    server.close(() => {
      store.close()
      process.exit(0)
    })
    setTimeout(() => {
      try {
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
