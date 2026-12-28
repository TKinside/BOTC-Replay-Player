import crypto from 'node:crypto'
import dns from 'node:dns/promises'
import fs from 'node:fs/promises'
import net from 'node:net'
import path from 'node:path'

export const MAX_PROXY_IMAGE_BYTES = 8 * 1024 * 1024
/** Fast connect/header timeout so unreachable hosts fail promptly. */
export const PROXY_CONNECT_TIMEOUT_MS = 6500
/** @deprecated alias kept for backward compatibility. */
export const PROXY_FETCH_TIMEOUT_MS = PROXY_CONNECT_TIMEOUT_MS
/** Full wall-clock budget covering connect + streaming of larger cross-border logos. */
export const PROXY_STREAM_TIMEOUT_MS = 15000
/** Maximum stall allowed between consecutive response body chunks. */
export const PROXY_CHUNK_IDLE_TIMEOUT_MS = 7000
export const MAX_PROXY_REDIRECTS = 5

const ALLOWED_WEB_PORTS = new Set(['', '80', '443', '8080', '8443'])

const BROWSER_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/bmp',
  'image/x-icon',
  'image/vnd.microsoft.icon',
  'image/svg+xml',
])

const GENERIC_BINARY_MIME_TYPES = new Set([
  '',
  'application/octet-stream',
  'binary/octet-stream',
  'application/x-unknown',
  'application/unknown',
  'text/plain',
])

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
])

export const DEFAULT_MEMORY_CACHE_MAX_BYTES = 48 * 1024 * 1024
export const MAX_SINGLE_CACHED_IMAGE_BYTES = 4 * 1024 * 1024
export const DEFAULT_MAX_OUTBOUND_CONCURRENCY = 8
const CACHE_TTL_MS = 10 * 60 * 1000

interface CachedImageEntry {
  buffer: Buffer
  contentType: string
  expiresAt: number
}

export interface ImageProxyDiskCacheConfig {
  dir: string
  maxBytes: number
}

interface DiskCacheMeta {
  contentType: string
  byteLength: number
  fetchedAt: number
  lastAccessAt: number
  url?: string
}

const imageCache = new Map<string, CachedImageEntry>()
const inFlightRequests = new Map<string, Promise<ProxiedImageResult>>()
let memoryCacheBytes = 0
let memoryCacheMaxBytes = DEFAULT_MEMORY_CACHE_MAX_BYTES
let maxOutboundConcurrency = DEFAULT_MAX_OUTBOUND_CONCURRENCY
let activeOutboundFetches = 0
const outboundWaitQueue: Array<() => void> = []
let diskCacheConfig: ImageProxyDiskCacheConfig | null = null
let diskEvictionRunning = false
let diskEvictionQueued = false

/** Configure persistent disk caching for proxied images. Pass null or maxBytes <= 0 to disable. */
export function configureImageProxyDiskCache(
  config: ImageProxyDiskCacheConfig | null,
): void {
  if (
    !config ||
    typeof config.dir !== 'string' ||
    !config.dir.trim() ||
    !Number.isFinite(config.maxBytes) ||
    config.maxBytes <= 0
  ) {
    diskCacheConfig = null
    return
  }
  diskCacheConfig = {
    dir: path.resolve(config.dir),
    maxBytes: Math.floor(config.maxBytes),
  }
}

/** Reset in-memory LRU cache, singleflight table, and optional test limits. */
export function clearImageProxyCaches(options?: {
  memoryMaxBytes?: number
  maxConcurrency?: number
}): void {
  imageCache.clear()
  memoryCacheBytes = 0
  inFlightRequests.clear()
  if (options?.memoryMaxBytes !== undefined) {
    memoryCacheMaxBytes = Math.max(0, Math.floor(options.memoryMaxBytes))
  } else {
    memoryCacheMaxBytes = DEFAULT_MEMORY_CACHE_MAX_BYTES
  }
  if (options?.maxConcurrency !== undefined) {
    maxOutboundConcurrency = Math.max(1, Math.floor(options.maxConcurrency))
  } else {
    maxOutboundConcurrency = DEFAULT_MAX_OUTBOUND_CONCURRENCY
  }
}

function acquireOutboundSlot(): Promise<void> {
  if (activeOutboundFetches < maxOutboundConcurrency) {
    activeOutboundFetches += 1
    return Promise.resolve()
  }
  return new Promise<void>((resolve) => {
    outboundWaitQueue.push(resolve)
  })
}

function releaseOutboundSlot(): void {
  const next = outboundWaitQueue.shift()
  if (next) {
    next()
  } else {
    activeOutboundFetches = Math.max(0, activeOutboundFetches - 1)
  }
}

function getCachedImage(url: string): ProxiedImageResult | null {
  const entry = imageCache.get(url)
  if (!entry) return null
  if (Date.now() > entry.expiresAt) {
    imageCache.delete(url)
    memoryCacheBytes = Math.max(0, memoryCacheBytes - entry.buffer.byteLength)
    return null
  }
  // Refresh LRU order
  imageCache.delete(url)
  imageCache.set(url, entry)
  return { buffer: entry.buffer, contentType: entry.contentType }
}

function setCachedImage(url: string, result: ProxiedImageResult): void {
  const byteLength = result.buffer.byteLength
  if (
    byteLength === 0 ||
    byteLength > MAX_SINGLE_CACHED_IMAGE_BYTES ||
    byteLength > memoryCacheMaxBytes
  ) {
    return
  }

  const existing = imageCache.get(url)
  if (existing) {
    imageCache.delete(url)
    memoryCacheBytes = Math.max(0, memoryCacheBytes - existing.buffer.byteLength)
  }

  const now = Date.now()
  for (const [key, entry] of imageCache) {
    if (memoryCacheBytes + byteLength <= memoryCacheMaxBytes) break
    if (now > entry.expiresAt) {
      imageCache.delete(key)
      memoryCacheBytes = Math.max(0, memoryCacheBytes - entry.buffer.byteLength)
    }
  }

  while (memoryCacheBytes + byteLength > memoryCacheMaxBytes && imageCache.size > 0) {
    const oldestKey = imageCache.keys().next().value
    if (oldestKey === undefined) break
    const oldest = imageCache.get(oldestKey)
    imageCache.delete(oldestKey)
    if (oldest) {
      memoryCacheBytes = Math.max(0, memoryCacheBytes - oldest.buffer.byteLength)
    }
  }

  if (memoryCacheBytes + byteLength > memoryCacheMaxBytes) return

  imageCache.set(url, {
    buffer: result.buffer,
    contentType: result.contentType,
    expiresAt: now + CACHE_TTL_MS,
  })
  memoryCacheBytes += byteLength
}

function getDiskCachePaths(
  cfg: ImageProxyDiskCacheConfig,
  url: string,
): { binPath: string; metaPath: string } {
  const keyHash = crypto.createHash('sha256').update(url, 'utf8').digest('hex')
  return {
    binPath: path.join(cfg.dir, `${keyHash}.bin`),
    metaPath: path.join(cfg.dir, `${keyHash}.meta.json`),
  }
}

async function writeFileAtomic(filePath: string, data: Buffer | string): Promise<void> {
  const tmpPath = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`
  try {
    await fs.writeFile(tmpPath, data)
    await fs.rename(tmpPath, filePath)
  } catch (err) {
    await fs.unlink(tmpPath).catch(() => undefined)
    throw err
  }
}

async function evictDiskCacheIfNeeded(cfg: ImageProxyDiskCacheConfig): Promise<void> {
  if (diskEvictionRunning) {
    diskEvictionQueued = true
    return
  }
  diskEvictionRunning = true
  try {
    do {
      diskEvictionQueued = false
      let names: string[]
      try {
        names = await fs.readdir(cfg.dir)
      } catch {
        return
      }
      const entries: Array<{
        binPath: string
        metaPath: string
        byteLength: number
        lastAccessAt: number
      }> = []
      let totalBytes = 0

      for (const name of names) {
        if (!name.endsWith('.meta.json')) continue
        const metaPath = path.join(cfg.dir, name)
        const base = name.slice(0, -'.meta.json'.length)
        const binPath = path.join(cfg.dir, `${base}.bin`)
        try {
          const raw = await fs.readFile(metaPath, 'utf8')
          const parsed = JSON.parse(raw) as Partial<DiskCacheMeta>
          const byteLength =
            typeof parsed.byteLength === 'number' && Number.isFinite(parsed.byteLength) && parsed.byteLength >= 0
              ? parsed.byteLength
              : (await fs.stat(binPath)).size
          const lastAccessAt =
            typeof parsed.lastAccessAt === 'number' && Number.isFinite(parsed.lastAccessAt)
              ? parsed.lastAccessAt
              : (typeof parsed.fetchedAt === 'number' && Number.isFinite(parsed.fetchedAt)
                  ? parsed.fetchedAt
                  : 0)
          entries.push({ binPath, metaPath, byteLength, lastAccessAt })
          totalBytes += byteLength
        } catch {
          // Skip unreadable or racing files
        }
      }

      if (totalBytes <= cfg.maxBytes) continue
      entries.sort((a, b) => a.lastAccessAt - b.lastAccessAt)
      for (const item of entries) {
        if (totalBytes <= cfg.maxBytes) break
        await fs.unlink(item.binPath).catch(() => undefined)
        await fs.unlink(item.metaPath).catch(() => undefined)
        totalBytes -= item.byteLength
      }
    } while (diskEvictionQueued)
  } finally {
    diskEvictionRunning = false
  }
}

async function readDiskCache(url: string): Promise<ProxiedImageResult | null> {
  const cfg = diskCacheConfig
  if (!cfg) return null
  const { binPath, metaPath } = getDiskCachePaths(cfg, url)
  try {
    const [rawMeta, buffer] = await Promise.all([
      fs.readFile(metaPath, 'utf8'),
      fs.readFile(binPath),
    ])
    const meta = JSON.parse(rawMeta) as Partial<DiskCacheMeta>
    const contentType = normalizeAllowedImageMime(
      typeof meta.contentType === 'string' ? meta.contentType : null,
    )
    if (!contentType || buffer.byteLength === 0) return null
    if (
      typeof meta.byteLength === 'number' &&
      Number.isFinite(meta.byteLength) &&
      meta.byteLength !== buffer.byteLength
    ) {
      return null
    }
    const updatedMeta: DiskCacheMeta = {
      contentType,
      byteLength: buffer.byteLength,
      fetchedAt:
        typeof meta.fetchedAt === 'number' && Number.isFinite(meta.fetchedAt)
          ? meta.fetchedAt
          : Date.now(),
      lastAccessAt: Date.now(),
      url: typeof meta.url === 'string' ? meta.url : url,
    }
    void writeFileAtomic(metaPath, JSON.stringify(updatedMeta)).catch(() => undefined)
    return { buffer, contentType }
  } catch {
    return null
  }
}

async function writeDiskCache(url: string, result: ProxiedImageResult): Promise<void> {
  const cfg = diskCacheConfig
  if (!cfg) return
  if (result.buffer.byteLength === 0 || result.buffer.byteLength > cfg.maxBytes) return
  try {
    await fs.mkdir(cfg.dir, { recursive: true })
    const { binPath, metaPath } = getDiskCachePaths(cfg, url)
    const now = Date.now()
    const meta: DiskCacheMeta = {
      contentType: result.contentType,
      byteLength: result.buffer.byteLength,
      fetchedAt: now,
      lastAccessAt: now,
      url,
    }
    await writeFileAtomic(binPath, result.buffer)
    await writeFileAtomic(metaPath, JSON.stringify(meta))
    await evictDiskCacheIfNeeded(cfg)
  } catch {
    // Ignore disk I/O failures so image proxy never breaks
  }
}

export type ProxyUrlValidationResult =
  | { ok: true; url: URL }
  | { ok: false; status: number; reason: string }

/** Normalize and check an IPv4 address string against private/loopback/reserved ranges. */
function isPrivateOrReservedIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => Number.parseInt(p, 10))
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true
  }
  const [a, b] = parts as [number, number, number, number]
  // 0.0.0.0/8 (this network), 10.0.0.0/8 (RFC1918), 127.0.0.0/8 (loopback)
  if (a === 0 || a === 10 || a === 127) return true
  // 100.64.0.0/10 (CGNAT)
  if (a === 100 && b >= 64 && b <= 127) return true
  // 169.254.0.0/16 (link-local & cloud metadata 169.254.169.254)
  if (a === 169 && b === 254) return true
  // 172.16.0.0/12 (RFC1918)
  if (a === 172 && b >= 16 && b <= 31) return true
  // 192.168.0.0/16 (RFC1918)
  if (a === 192 && b === 168) return true
  // 192.0.0.0/24, 192.0.2.0/24, 198.18.0.0/15, 224.0.0.0/4 (multicast/reserved)
  if (a === 192 && b === 0) return true
  if (a === 198 && (b === 18 || b === 19)) return true
  if (a >= 224) return true
  return false
}

/** Check whether an IPv4 or IPv6 address is private, loopback, link-local, or reserved. */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase()
  const family = net.isIP(ip)
  if (family === 4) {
    return isPrivateOrReservedIpv4(ip)
  }
  if (family === 6) {
    if (ip === '::' || ip === '::1') return true
    // IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
    if (ip.startsWith('::ffff:')) {
      const tail = ip.slice('::ffff:'.length)
      if (net.isIP(tail) === 4) {
        return isPrivateOrReservedIpv4(tail)
      }
      const hexParts = tail.split(':')
      if (hexParts.length === 2) {
        const hi = Number.parseInt(hexParts[0] ?? '', 16)
        const lo = Number.parseInt(hexParts[1] ?? '', 16)
        if (Number.isInteger(hi) && Number.isInteger(lo)) {
          const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`
          return isPrivateOrReservedIpv4(ipv4)
        }
      }
      return true
    }
    // IPv6 ULA fc00::/7 (fc.. / fd..), link-local fe80::/10 (fe8.. / fe9.. / fea.. / feb..), multicast ff00::/8
    if (
      ip.startsWith('fc') ||
      ip.startsWith('fd') ||
      ip.startsWith('fe8') ||
      ip.startsWith('fe9') ||
      ip.startsWith('fea') ||
      ip.startsWith('feb') ||
      ip.startsWith('ff')
    ) {
      return true
    }
    return false
  }
  return true
}

/** Validate a user-supplied image URL syntax, protocol, port, and hostname. */
export function parseAndValidateProxyTargetUrl(
  rawUrl: string,
): ProxyUrlValidationResult {
  const trimmed = rawUrl.trim()
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, status: 400, reason: 'Invalid or missing image URL' }
  }

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, status: 400, reason: 'Malformed image URL' }
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, status: 400, reason: 'Only http and https URLs are allowed' }
  }

  if (parsed.username || parsed.password) {
    return { ok: false, status: 400, reason: 'Credentials in URL are not allowed' }
  }

  if (!ALLOWED_WEB_PORTS.has(parsed.port)) {
    return { ok: false, status: 403, reason: 'Non-standard ports are not allowed' }
  }

  const host = parsed.hostname.toLowerCase().replace(/\.+$/, '')
  if (!host) {
    return { ok: false, status: 400, reason: 'Missing hostname' }
  }

  if (
    BLOCKED_HOSTNAMES.has(host) ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return { ok: false, status: 403, reason: 'Blocked hostname' }
  }

  // Strip IPv6 brackets if present
  const bareHost = host.startsWith('[') && host.endsWith(']')
    ? host.slice(1, -1)
    : host
  if (net.isIP(bareHost) !== 0 && isPrivateOrReservedIp(bareHost)) {
    return { ok: false, status: 403, reason: 'Private or reserved IP is not allowed' }
  }

  return { ok: true, url: parsed }
}

/** Normalize and check an upstream Content-Type header against allowed image types. */
export function normalizeAllowedImageMime(
  contentTypeHeader: string | null,
): string | null {
  if (!contentTypeHeader) return null
  const mime = contentTypeHeader.split(';')[0]?.trim().toLowerCase() ?? ''
  if (mime === 'image/jpg') return 'image/jpeg'
  return ALLOWED_IMAGE_MIME_TYPES.has(mime) ? mime : null
}

/**
 * Inspect actual response bytes to verify a genuine image payload even when
 * an object storage bucket or raw Git mirror serves `application/octet-stream`
 * or `text/plain`. Strictly rejects HTML, JavaScript, JSON, or plain text.
 */
export function detectImageMimeFromBytes(buffer: Uint8Array): string | null {
  if (buffer.byteLength < 4) return null

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer.byteLength >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return 'image/png'
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg'
  }

  // GIF: GIF87a / GIF89a
  if (
    buffer.byteLength >= 6 &&
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38 &&
    (buffer[4] === 0x37 || buffer[4] === 0x39) &&
    buffer[5] === 0x61
  ) {
    return 'image/gif'
  }

  // WebP: RIFF....WEBP
  if (
    buffer.byteLength >= 12 &&
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return 'image/webp'
  }

  // BMP: BM
  if (buffer[0] === 0x42 && buffer[1] === 0x4d) {
    return 'image/bmp'
  }

  // ICO: 00 00 01 00
  if (
    buffer[0] === 0x00 &&
    buffer[1] === 0x00 &&
    buffer[2] === 0x01 &&
    buffer[3] === 0x00
  ) {
    return 'image/x-icon'
  }

  // AVIF / HEIF: ....ftypavif / ftypavis / ftypmif1
  if (
    buffer.byteLength >= 12 &&
    buffer[4] === 0x66 &&
    buffer[5] === 0x74 &&
    buffer[6] === 0x79 &&
    buffer[7] === 0x70
  ) {
    const brand = String.fromCharCode(
      buffer[8] ?? 0,
      buffer[9] ?? 0,
      buffer[10] ?? 0,
      buffer[11] ?? 0,
    )
    if (brand === 'avif' || brand === 'avis' || brand === 'mif1') {
      return 'image/avif'
    }
  }

  // SVG: XML/text header containing <svg (and never <!DOCTYPE html> / <html)
  const sampleLen = Math.min(buffer.byteLength, 512)
  const headText = Buffer.from(
    buffer.buffer,
    buffer.byteOffset,
    sampleLen,
  )
    .toString('utf8')
    .replace(/^\uFEFF/, '')
    .trimStart()
  const lowerHead = headText.toLowerCase()
  if (
    !lowerHead.startsWith('<!doctype html') &&
    !lowerHead.startsWith('<html') &&
    (lowerHead.startsWith('<svg') ||
      (lowerHead.startsWith('<?xml') && lowerHead.includes('<svg')))
  ) {
    return 'image/svg+xml'
  }

  return null
}

async function assertHostnameResolvesPublic(hostname: string): Promise<void> {
  const bareHost = hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname
  if (net.isIP(bareHost) !== 0) {
    if (isPrivateOrReservedIp(bareHost)) {
      throw new ProxyError(403, 'Private or reserved IP is not allowed')
    }
    return
  }

  let records: Array<{ address: string; family: number }>
  try {
    records = await dns.lookup(bareHost, { all: true })
  } catch {
    throw new ProxyError(502, 'Unable to resolve upstream host')
  }

  if (records.length === 0) {
    throw new ProxyError(502, 'No DNS records found for upstream host')
  }

  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new ProxyError(403, 'Resolved address is private or reserved')
    }
  }
}

export class ProxyError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export interface ProxiedImageResult {
  buffer: Buffer
  contentType: string
}

async function fetchUpstreamOnce(
  targetUrl: URL,
  timeoutMs: number,
  referer?: string,
): Promise<Response> {
  const headers: Record<string, string> = {
    Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    'User-Agent': BROWSER_USER_AGENT,
  }
  if (referer) {
    headers.Referer = referer
  }
  return fetch(targetUrl.toString(), {
    method: 'GET',
    redirect: 'manual',
    credentials: 'omit',
    headers,
    signal: AbortSignal.timeout(Math.max(500, timeoutMs)),
  })
}

export interface FetchProxiedImageOptions {
  fallbackReferers?: readonly string[]
}

function sanitizeFallbackReferers(
  targetOrigin: string,
  fallbackReferers?: readonly string[],
): string[] {
  const candidates: string[] = []
  const seen = new Set<string>()
  const pushOrigin = (raw: string) => {
    const trimmed = raw.trim()
    if (!trimmed) return
    try {
      const parsed = new URL(trimmed)
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return
      const normalized = `${parsed.origin}/`
      if (!seen.has(normalized)) {
        seen.add(normalized)
        candidates.push(normalized)
      }
    } catch {
      // Ignore malformed fallback referer candidates
    }
  }

  pushOrigin(targetOrigin)
  if (fallbackReferers) {
    for (const ref of fallbackReferers) {
      pushOrigin(ref)
    }
  }
  return candidates
}

async function fetchUpstreamImage(
  cacheKey: string,
  fallbackReferers?: readonly string[],
): Promise<ProxiedImageResult> {
  const connectDeadlineAt = Date.now() + PROXY_CONNECT_TIMEOUT_MS
  const totalDeadlineAt = Date.now() + PROXY_STREAM_TIMEOUT_MS
  const remainingConnectMs = () =>
    Math.min(connectDeadlineAt, totalDeadlineAt) - Date.now()
  const remainingTotalMs = () => totalDeadlineAt - Date.now()

  let currentUrl = cacheKey

  for (let hop = 0; hop <= MAX_PROXY_REDIRECTS; hop++) {
    if (remainingConnectMs() <= 0) {
      throw new ProxyError(504, 'Upstream image request timed out')
    }

    const validated = parseAndValidateProxyTargetUrl(currentUrl)
    if (!validated.ok) {
      throw new ProxyError(validated.status, validated.reason)
    }

    await assertHostnameResolvesPublic(validated.url.hostname)

    let response: Response
    try {
      const firstBudget = remainingConnectMs()
      if (firstBudget <= 0) {
        throw new ProxyError(504, 'Upstream image request timed out')
      }
      response = await fetchUpstreamOnce(validated.url, firstBudget)
      // Retry with same-origin and sanitized site Referers for hotlink-protected CDNs/COS returning 401/403.
      if (response.status === 401 || response.status === 403) {
        const candidateReferers = sanitizeFallbackReferers(
          validated.url.origin,
          fallbackReferers,
        )
        for (const referer of candidateReferers) {
          try {
            await response.body?.cancel()
          } catch {
            // ignore body cancel error
          }
          const retryBudget = remainingConnectMs()
          if (retryBudget <= 600) break
          response = await fetchUpstreamOnce(validated.url, retryBudget, referer)
          if (response.status !== 401 && response.status !== 403) {
            break
          }
        }
      }
    } catch (err) {
      if (err instanceof ProxyError) throw err
      throw new ProxyError(502, 'Failed to fetch upstream image')
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      try {
        await response.body?.cancel()
      } catch {
        // ignore body cancel error
      }
      if (!location || hop === MAX_PROXY_REDIRECTS) {
        throw new ProxyError(502, 'Too many redirects')
      }
      try {
        currentUrl = new URL(location, validated.url).toString()
      } catch {
        throw new ProxyError(502, 'Invalid redirect URL')
      }
      continue
    }

    if (!response.ok) {
      throw new ProxyError(502, `Upstream returned status ${response.status}`)
    }

    const rawMime =
      response.headers.get('content-type')?.split(';')[0]?.trim().toLowerCase() ??
      ''
    const headerImageMime = normalizeAllowedImageMime(
      response.headers.get('content-type'),
    )
    const allowMagicSniff =
      headerImageMime !== null || GENERIC_BINARY_MIME_TYPES.has(rawMime)

    if (!allowMagicSniff) {
      try {
        await response.body?.cancel()
      } catch {
        // ignore
      }
      throw new ProxyError(415, 'Upstream resource is not a supported image')
    }

    const declaredLength = Number.parseInt(
      response.headers.get('content-length') ?? '',
      10,
    )
    if (Number.isFinite(declaredLength) && declaredLength > MAX_PROXY_IMAGE_BYTES) {
      try {
        await response.body?.cancel()
      } catch {
        // ignore
      }
      throw new ProxyError(413, 'Image exceeds maximum allowed size')
    }

    if (!response.body) {
      throw new ProxyError(502, 'Empty upstream response')
    }

    const reader = response.body.getReader()
    const chunks: Uint8Array[] = []
    let totalBytes = 0
    try {
      while (true) {
        const readBudget = Math.min(
          PROXY_CHUNK_IDLE_TIMEOUT_MS,
          remainingTotalMs(),
        )
        if (readBudget <= 0) {
          await reader.cancel().catch(() => undefined)
          throw new ProxyError(504, 'Upstream image stream timed out')
        }
        let chunkTimer: ReturnType<typeof setTimeout> | null = null
        let readResult: { done: boolean; value?: Uint8Array }
        try {
          readResult = await Promise.race([
            reader.read(),
            new Promise<never>((_, reject) => {
              chunkTimer = setTimeout(
                () =>
                  reject(new ProxyError(504, 'Upstream image stream timed out')),
                readBudget,
              )
            }),
          ])
        } finally {
          if (chunkTimer !== null) clearTimeout(chunkTimer)
        }
        const { done, value } = readResult
        if (done) break
        if (!value) continue
        totalBytes += value.byteLength
        if (totalBytes > MAX_PROXY_IMAGE_BYTES) {
          await reader.cancel()
          throw new ProxyError(413, 'Image exceeds maximum allowed size')
        }
        chunks.push(value)
      }
    } catch (err) {
      if (err instanceof ProxyError) {
        await reader.cancel().catch(() => undefined)
        throw err
      }
      throw new ProxyError(502, 'Error reading upstream image stream')
    }

    if (totalBytes === 0) {
      throw new ProxyError(502, 'Empty upstream image')
    }

    const buffer = Buffer.concat(chunks, totalBytes)
    const detectedMime = detectImageMimeFromBytes(buffer)
    if (!detectedMime) {
      throw new ProxyError(415, 'Upstream resource is not a valid image')
    }

    return {
      buffer,
      contentType: detectedMime,
    }
  }

  throw new ProxyError(502, 'Exceeded redirect limit')
}

/**
 * Fetch an external image URL safely on the server with SSRF, redirect, MIME,
 * magic-byte, timeout, and byte-size protections so the client Canvas exporter
 * can render remote role icons and script logos without cross-origin tainting.
 */
export async function fetchProxiedImage(
  rawUrl: string,
  options?: FetchProxiedImageOptions,
): Promise<ProxiedImageResult> {
  const initialValidated = parseAndValidateProxyTargetUrl(rawUrl)
  if (!initialValidated.ok) {
    throw new ProxyError(initialValidated.status, initialValidated.reason)
  }

  const cacheKey = initialValidated.url.toString()
  const cached = getCachedImage(cacheKey)
  if (cached) return cached

  const existingInFlight = inFlightRequests.get(cacheKey)
  if (existingInFlight) return existingInFlight

  const task = (async (): Promise<ProxiedImageResult> => {
    const diskHit = await readDiskCache(cacheKey)
    if (diskHit) {
      setCachedImage(cacheKey, diskHit)
      return diskHit
    }

    await acquireOutboundSlot()
    let result: ProxiedImageResult
    try {
      result = await fetchUpstreamImage(cacheKey, options?.fallbackReferers)
    } finally {
      releaseOutboundSlot()
    }

    setCachedImage(cacheKey, result)
    void writeDiskCache(cacheKey, result).catch(() => undefined)
    return result
  })()

  inFlightRequests.set(cacheKey, task)
  try {
    return await task
  } finally {
    if (inFlightRequests.get(cacheKey) === task) {
      inFlightRequests.delete(cacheKey)
    }
  }
}
