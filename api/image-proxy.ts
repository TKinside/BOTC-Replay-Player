import { fetchProxiedImage, ProxyError } from './_lib/imageProxy.js'

export async function GET(request: Request): Promise<Response> {
  const requestUrl = new URL(request.url)
  const rawUrl = requestUrl.searchParams.get('url') ?? ''

  try {
    const { buffer, contentType } = await fetchProxiedImage(rawUrl)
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
