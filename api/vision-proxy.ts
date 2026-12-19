import {
  forwardVisionChatCompletion,
  MAX_VISION_REQUEST_BYTES,
  VisionProxyError,
} from './_lib/visionProxy.js'

function isSameOriginRequest(request: Request): boolean {
  const origin = request.headers.get('origin')
  if (!origin) return false
  try {
    const parsedOrigin = new URL(origin)
    const requestUrl = new URL(request.url)
    const forwardedHost = request.headers.get('x-forwarded-host')?.split(',')[0]?.trim().toLowerCase()
    const host = (forwardedHost || request.headers.get('host') || requestUrl.host).toLowerCase()
    return parsedOrigin.host.toLowerCase() === host
  } catch {
    return false
  }
}

export async function GET(): Promise<Response> {
  return Response.json(
    { available: true },
    {
      status: 200,
      headers: {
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    },
  )
}

export async function POST(request: Request): Promise<Response> {
  if (!isSameOriginRequest(request)) {
    return Response.json(
      { error: 'Cross-origin requests are not allowed' },
      { status: 403, headers: { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' } },
    )
  }

  let endpointUrl = ''
  let apiKey = ''
  let body: unknown = null
  try {
    const rawText = await request.text()
    if (rawText.length > MAX_VISION_REQUEST_BYTES + 2 * 1024 * 1024) {
      return Response.json(
        { error: 'Request payload too large' },
        { status: 413, headers: { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' } },
      )
    }
    const parsed = JSON.parse(rawText) as Record<string, unknown>
    endpointUrl = typeof parsed.endpointUrl === 'string' ? parsed.endpointUrl : ''
    apiKey = typeof parsed.apiKey === 'string' ? parsed.apiKey : ''
    body = parsed.body
  } catch {
    return Response.json(
      { error: 'Invalid JSON request body' },
      { status: 400, headers: { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' } },
    )
  }

  try {
    const result = await forwardVisionChatCompletion({ endpointUrl, apiKey, body })
    return new Response(result.rawBody, {
      status: result.status,
      headers: {
        'Content-Type': result.contentType,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch (err) {
    let safeHost = 'invalid-url'
    try {
      safeHost = new URL(endpointUrl).hostname
    } catch {
      // keep fallback
    }
    if (err instanceof VisionProxyError) {
      console.warn('[vision-proxy]', err.status, safeHost, err.message)
      return Response.json(
        { error: err.message },
        { status: err.status, headers: { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' } },
      )
    }
    console.warn('[vision-proxy]', 502, safeHost, 'Upstream relay error')
    return Response.json(
      { error: 'Upstream relay error' },
      { status: 502, headers: { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store' } },
    )
  }
}
