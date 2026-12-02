import express from 'express'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { fetchProxiedImage, ProxyError } from './server/imageProxy.ts'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PORT = Number(process.env.PORT) || 3000
const IS_PROD = process.env.NODE_ENV === 'production'

async function startServer() {
  const app = express()
  app.disable('x-powered-by')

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

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BOTC Replay Player server listening on http://localhost:${PORT}`)
  })
}

void startServer()
