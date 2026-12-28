import { fetchProxiedImage, ProxyError } from './_lib/imageProxy.js'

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

function extractFallbackReferers(request: Request, requestUrl: URL): string[] {
  const seen = new Set<string>()
  const add = (candidate: string | null) => {
    if (candidate && !seen.has(candidate)) {
      seen.add(candidate)
    }
  }
  add(normalizeOriginCandidate(request.headers.get('origin')))
  add(normalizeOriginCandidate(request.headers.get('referer')))

  const rawProto = (request.headers.get('x-forwarded-proto') ?? '')
    .split(',')[0]
    ?.trim()
    .toLowerCase()
  const proto =
    rawProto === 'http' || rawProto === 'https'
      ? rawProto
      : requestUrl.protocol.replace(/:$/, '')
  const rawHost = request.headers.get('host')?.trim()
  if (rawHost && !/[/?#@\s\\]/.test(rawHost)) {
    add(normalizeOriginCandidate(`${proto}://${rawHost}`))
  }
  return [...seen]
}

export async function GET(request: Request): Promise<Response> {
  const requestUrl = new URL(request.url)
  const rawUrl = requestUrl.searchParams.get('url') ?? ''
  const fallbackReferers = extractFallbackReferers(request, requestUrl)

  try {
    const { buffer, contentType } = await fetchProxiedImage(rawUrl, {
      fallbackReferers,
    })
    return new Response(new Uint8Array(buffer), {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Length': String(buffer.byteLength),
        'Cache-Control': 'public, max-age=86400, s-maxage=2592000, stale-while-revalidate=86400',
        'Vercel-CDN-Cache-Control': 'public, max-age=2592000, stale-while-revalidate=86400',
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "sandbox; default-src 'none'",
      },
    })
  } catch (err) {
    let safeHost = 'invalid-url'
    try {
      safeHost = new URL(rawUrl).hostname
    } catch {
      // keep fallback
    }
    if (err instanceof ProxyError) {
      console.warn('[image-proxy]', err.status, safeHost, err.message)
      return Response.json(
        { error: err.message },
        {
          status: err.status,
          headers: { 'X-Content-Type-Options': 'nosniff' },
        },
      )
    }
    console.warn('[image-proxy]', 502, safeHost, 'Unable to load image')
    return Response.json(
      { error: 'Unable to load image' },
      {
        status: 502,
        headers: { 'X-Content-Type-Options': 'nosniff' },
      },
    )
  }
}
