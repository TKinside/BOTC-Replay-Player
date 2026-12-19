import dns from 'node:dns/promises'
import net from 'node:net'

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

export const MAX_VISION_REQUEST_BYTES = 12 * 1024 * 1024
export const VISION_UPSTREAM_TIMEOUT_MS = 90_000

const ALLOWED_VISION_PORTS = new Set(['', '443', '8443'])
const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata',
  'metadata.google.internal',
  'metadata.goog',
])

export class VisionProxyError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'VisionProxyError'
    this.status = status
  }
}

export type VisionUrlValidationResult =
  | { ok: true; url: URL }
  | { ok: false; status: number; reason: string }

/** Validate that a BYOK chat-completions endpoint is HTTPS, public, and scoped to `/chat/completions`. */
export function parseAndValidateVisionUrl(
  rawUrl: string,
): VisionUrlValidationResult {
  const trimmed = rawUrl.trim()
  if (!trimmed) {
    return { ok: false, status: 400, reason: 'Missing endpoint URL' }
  }
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return { ok: false, status: 400, reason: 'Invalid endpoint URL' }
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, status: 400, reason: 'Only HTTPS endpoints are allowed' }
  }
  if (parsed.username || parsed.password) {
    return { ok: false, status: 400, reason: 'Credentials in URL are not allowed' }
  }
  if (!ALLOWED_VISION_PORTS.has(parsed.port)) {
    return { ok: false, status: 400, reason: 'Endpoint port is not allowed' }
  }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (!hostname || BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.local')) {
    return { ok: false, status: 403, reason: 'Private or reserved host is not allowed' }
  }
  if (net.isIP(hostname) && isPrivateOrReservedIp(hostname)) {
    return { ok: false, status: 403, reason: 'Private or reserved IP is not allowed' }
  }
  const cleanPath = parsed.pathname.replace(/\/+$/, '')
  if (!cleanPath.endsWith('/chat/completions')) {
    return {
      ok: false,
      status: 400,
      reason: 'Endpoint path must end with /chat/completions',
    }
  }
  return { ok: true, url: parsed }
}

async function assertHostResolvesPublic(url: URL): Promise<void> {
  const hostname = url.hostname.replace(/^\[|\]$/g, '')
  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      throw new VisionProxyError(403, 'Private or reserved IP is not allowed')
    }
    return
  }
  let records: { address: string }[]
  try {
    records = await dns.lookup(hostname, { all: true, verbatim: true })
  } catch {
    throw new VisionProxyError(502, 'Unable to resolve endpoint host')
  }
  if (records.length === 0) {
    throw new VisionProxyError(502, 'Endpoint host resolved to no addresses')
  }
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new VisionProxyError(403, 'Private or reserved IP is not allowed')
    }
  }
}

export interface ForwardVisionInput {
  endpointUrl: string
  apiKey: string
  body: unknown
  timeoutMs?: number
  fetchImpl?: typeof fetch
}

export interface ForwardVisionResult {
  status: number
  contentType: string
  rawBody: string
}

/**
 * Stateless, zero-log HTTPS forwarder for OpenAI-compatible vision chat completion calls.
 * Never logs the API key, request payload, or response body.
 */
export async function forwardVisionChatCompletion(
  input: ForwardVisionInput,
): Promise<ForwardVisionResult> {
  const validation = parseAndValidateVisionUrl(input.endpointUrl)
  if (!validation.ok) {
    throw new VisionProxyError(validation.status, validation.reason)
  }
  const apiKey = typeof input.apiKey === 'string' ? input.apiKey.trim() : ''
  if (!apiKey || apiKey.length > 512) {
    throw new VisionProxyError(400, 'Invalid or missing API key')
  }
  if (!input.body || typeof input.body !== 'object' || Array.isArray(input.body)) {
    throw new VisionProxyError(400, 'Request body must be a JSON object')
  }

  const serializedBody = JSON.stringify(input.body)
  if (Buffer.byteLength(serializedBody, 'utf8') > MAX_VISION_REQUEST_BYTES) {
    throw new VisionProxyError(413, 'Request payload exceeds 12MB limit')
  }

  const fetchFn = input.fetchImpl ?? fetch
  if (fetchFn === fetch) {
    await assertHostResolvesPublic(validation.url)
  }

  const controller = new AbortController()
  const timeoutMs = input.timeoutMs ?? VISION_UPSTREAM_TIMEOUT_MS
  const timer = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const upstream = await fetchFn(validation.url.toString(), {
      method: 'POST',
      redirect: 'error',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: serializedBody,
    })

    const rawBody = await upstream.text()
    const contentType = upstream.headers.get('content-type') || 'application/json; charset=utf-8'
    return {
      status: upstream.status,
      contentType,
      rawBody,
    }
  } catch (err) {
    if (err instanceof VisionProxyError) throw err
    if (err instanceof Error && err.name === 'AbortError') {
      throw new VisionProxyError(504, 'Upstream vision API timed out')
    }
    throw new VisionProxyError(502, 'Failed to reach upstream vision API')
  } finally {
    clearTimeout(timer)
  }
}
