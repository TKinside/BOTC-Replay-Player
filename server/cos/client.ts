import crypto from 'node:crypto'

export interface CosConfig {
  region: string
  mediaBucket: string
  backupBucket: string
  releasesBucket?: string
  releasesCustomDomain?: string
  secretId: string
  secretKey: string
  backupConfigured: boolean
  mediaConfigured: boolean
  releasesConfigured?: boolean
}

export interface ResolvedCosConfig extends CosConfig {
  releasesBucket: string
  releasesCustomDomain: string
  releasesConfigured: boolean
}

export type CosGetObjectRangeResult =
  | {
      ok: true
      stream: ReadableStream<Uint8Array>
      status: number
      contentLength: number | null
      contentRange: string | null
      contentType: string | null
      etag: string | null
    }
  | { ok: false; status: number; error: string }

export interface CosObjectSummary {
  key: string
  size: number
  lastModified: string | null
  etag: string | null
}

export interface CosClient {
  config: CosConfig
  putObject: (
    bucket: string,
    key: string,
    body: Uint8Array | Buffer,
    contentType: string,
  ) => Promise<{ ok: true; etag: string | null } | { ok: false; status: number; error: string }>
  getObject: (
    bucket: string,
    key: string,
    maxBytes?: number,
  ) => Promise<
    | { ok: true; buffer: Buffer; contentType: string | null }
    | { ok: false; status: number; error: string }
  >
  getObjectRange?: (
    bucket: string,
    key: string,
    options?: { range?: string; maxBytes?: number },
  ) => Promise<CosGetObjectRangeResult>
  headObject: (
    bucket: string,
    key: string,
  ) => Promise<{ ok: true; size: number; contentType: string | null } | { ok: false; status: number; error: string }>
  deleteObject: (
    bucket: string,
    key: string,
  ) => Promise<{ ok: true } | { ok: false; status: number; error: string }>
  listObjects: (
    bucket: string,
    prefix: string,
    maxKeys?: number,
  ) => Promise<{ ok: true; objects: CosObjectSummary[] } | { ok: false; status: number; error: string }>
  presignPutUrl: (
    bucket: string,
    key: string,
    contentType: string,
    expiresSec?: number,
    nowSec?: number,
  ) => string
  presignGetUrl?: (
    bucket: string,
    key: string,
    options?: {
      expiresSec?: number
      responseContentDisposition?: string
      responseContentType?: string
      customHost?: string
      nowSec?: number
    },
  ) => string
}

const COS_REQUEST_TIMEOUT_MS = 30_000
const COS_STREAM_IDLE_TIMEOUT_MS = 60_000
const DEFAULT_STREAM_MAX_BYTES = 256 * 1024 * 1024

function readTrimmed(env: NodeJS.ProcessEnv, key: string): string {
  return (env[key] ?? '').trim()
}

const COS_CUSTOM_DOMAIN_RE =
  /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/

/** Normalize a bound COS custom origin domain; rejects default *.myqcloud.com domains. */
export function normalizeCosCustomDomain(raw: string | undefined): string {
  const cleaned = (raw ?? '')
    .trim()
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '')
    .toLowerCase()
  if (!cleaned || !COS_CUSTOM_DOMAIN_RE.test(cleaned)) return ''
  if (cleaned === 'myqcloud.com' || cleaned.endsWith('.myqcloud.com')) return ''
  return cleaned
}

/** Resolve the effective releases bucket, availability, and optional custom origin domain. */
export function resolveReleasesCosConfig(config: CosConfig): {
  bucket: string
  configured: boolean
  customDomain: string
} {
  const bucket = (config.releasesBucket ?? '').trim() || config.mediaBucket
  const hasCreds = Boolean(config.region && config.secretId && config.secretKey)
  const configured =
    typeof config.releasesConfigured === 'boolean'
      ? config.releasesConfigured
      : hasCreds && Boolean(bucket)
  return {
    bucket,
    configured,
    customDomain: normalizeCosCustomDomain(config.releasesCustomDomain),
  }
}

/** Read Tencent COS settings from environment variables without crashing when absent. */
export function readCosConfigFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): ResolvedCosConfig {
  const region = readTrimmed(env, 'COS_REGION') || 'ap-guangzhou'
  const mediaBucket = readTrimmed(env, 'COS_MEDIA_BUCKET')
  const backupBucket = readTrimmed(env, 'COS_BACKUP_BUCKET')
  const releasesBucket = readTrimmed(env, 'COS_RELEASES_BUCKET') || mediaBucket
  const releasesCustomDomain = normalizeCosCustomDomain(env.COS_RELEASES_CUSTOM_DOMAIN)
  const secretId = readTrimmed(env, 'COS_SECRET_ID')
  const secretKey = readTrimmed(env, 'COS_SECRET_KEY')
  const hasCreds = Boolean(region && secretId && secretKey)
  return {
    region,
    mediaBucket,
    backupBucket,
    releasesBucket,
    releasesCustomDomain,
    secretId,
    secretKey,
    backupConfigured: hasCreds && Boolean(backupBucket),
    mediaConfigured: hasCreds && Boolean(mediaBucket),
    releasesConfigured: hasCreds && Boolean(releasesBucket),
  }
}

/** RFC 3986 percent-encoding matching Tencent COS signature specification. */
export function camSafeUrlEncode(input: string): string {
  return encodeURIComponent(input)
    .replace(/!/g, '%21')
    .replace(/'/g, '%27')
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/\*/g, '%2A')
}

function hmacSha1Hex(key: string, data: string): string {
  return crypto.createHmac('sha1', key).update(data, 'utf8').digest('hex')
}

function sha1Hex(data: string): string {
  return crypto.createHash('sha1').update(data, 'utf8').digest('hex')
}

function normalizeObjectPath(rawKey: string): string {
  const stripped = rawKey.replace(/^\/+/, '')
  return `/${stripped}`
}

function encodeCanonicalMap(
  entries: Readonly<Record<string, string>>,
): { list: string; canonical: string } {
  const normalized: Array<[string, string]> = []
  for (const [k, v] of Object.entries(entries)) {
    const lowerKey = camSafeUrlEncode(k.toLowerCase())
    normalized.push([lowerKey, camSafeUrlEncode(String(v))])
  }
  normalized.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  const list = normalized.map(([k]) => k).join(';')
  const canonical = normalized.map(([k, v]) => `${k}=${v}`).join('&')
  return { list, canonical }
}

export interface CosAuthInput {
  secretId: string
  secretKey: string
  method: string
  pathname: string
  headers?: Readonly<Record<string, string>>
  query?: Readonly<Record<string, string>>
  expiresSec?: number
  nowSec?: number
}

/** Build Tencent COS `q-sign-algorithm=sha1` Authorization header value. */
export function buildCosAuthorization(input: CosAuthInput): string {
  const nowSec = input.nowSec ?? Math.floor(Date.now() / 1000)
  const expiresSec = Math.max(60, Math.min(3600, Math.floor(input.expiresSec ?? 600)))
  const startSec = nowSec - 60
  const endSec = nowSec + expiresSec
  const keyTime = `${startSec};${endSec}`

  const signKey = hmacSha1Hex(input.secretKey, keyTime)
  const headerPart = encodeCanonicalMap(input.headers ?? {})
  const paramPart = encodeCanonicalMap(input.query ?? {})
  const methodLower = input.method.trim().toLowerCase()
  const safePath = input.pathname.startsWith('/') ? input.pathname : `/${input.pathname}`

  const httpString = `${methodLower}\n${safePath}\n${paramPart.canonical}\n${headerPart.canonical}\n`
  const stringToSign = `sha1\n${keyTime}\n${sha1Hex(httpString)}\n`
  const signature = hmacSha1Hex(signKey, stringToSign)

  return [
    'q-sign-algorithm=sha1',
    `q-ak=${input.secretId}`,
    `q-sign-time=${keyTime}`,
    `q-key-time=${keyTime}`,
    `q-header-list=${headerPart.list}`,
    `q-url-param-list=${paramPart.list}`,
    `q-signature=${signature}`,
  ].join('&')
}

export function getCosHost(bucket: string, region: string): string {
  return `${bucket}.cos.${region}.myqcloud.com`
}

/** Build a short-lived presigned COS URL for browser direct PUT/GET uploads or downloads. */
export function createPresignedCosUrl(input: {
  bucket: string
  region: string
  secretId: string
  secretKey: string
  method: 'GET' | 'PUT'
  key: string
  contentType?: string
  query?: Readonly<Record<string, string>>
  customHost?: string
  expiresSec?: number
  nowSec?: number
}): string {
  const host =
    normalizeCosCustomDomain(input.customHost) || getCosHost(input.bucket, input.region)
  const pathname = normalizeObjectPath(input.key)
  const encodedPath = pathname
    .split('/')
    .map((seg) => (seg ? camSafeUrlEncode(seg) : ''))
    .join('/')
  const signHeaders: Record<string, string> = { host }
  if (input.method !== 'GET' && input.contentType) {
    signHeaders['content-type'] = input.contentType
  }
  const cleanQuery: Record<string, string> = {}
  if (input.query) {
    for (const [k, v] of Object.entries(input.query)) {
      if (k && v) cleanQuery[k] = v
    }
  }
  const auth = buildCosAuthorization({
    secretId: input.secretId,
    secretKey: input.secretKey,
    method: input.method,
    pathname,
    headers: signHeaders,
    query: cleanQuery,
    expiresSec: input.expiresSec ?? 60,
    nowSec: input.nowSec,
  })
  const queryEntries = Object.entries(cleanQuery)
  if (queryEntries.length === 0) {
    return `https://${host}${encodedPath}?${auth}`
  }
  const queryString = queryEntries
    .map(([k, v]) => `${camSafeUrlEncode(k)}=${camSafeUrlEncode(v)}`)
    .join('&')
  return `https://${host}${encodedPath}?${queryString}&${auth}`
}

function decodeXmlEntity(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function parseListObjectsXml(xml: string): CosObjectSummary[] {
  const results: CosObjectSummary[] = []
  const blockRe = /<Contents>([\s\S]*?)<\/Contents>/g
  let match: RegExpExecArray | null
  while ((match = blockRe.exec(xml)) !== null) {
    const block = match[1] ?? ''
    const keyMatch = /<Key>([\s\S]*?)<\/Key>/.exec(block)
    if (!keyMatch) continue
    const sizeMatch = /<Size>(\d+)<\/Size>/.exec(block)
    const modMatch = /<LastModified>([\s\S]*?)<\/LastModified>/.exec(block)
    const etagMatch = /<ETag>([\s\S]*?)<\/ETag>/.exec(block)
    results.push({
      key: decodeXmlEntity(keyMatch[1] ?? ''),
      size: sizeMatch ? Number.parseInt(sizeMatch[1] ?? '0', 10) : 0,
      lastModified: modMatch ? decodeXmlEntity(modMatch[1] ?? '') : null,
      etag: etagMatch ? decodeXmlEntity((etagMatch[1] ?? '').replace(/"/g, '')) : null,
    })
  }
  return results
}

function buildCosUrl(
  host: string,
  pathname: string,
  query?: Readonly<Record<string, string>>,
): string {
  const encodedPath = pathname
    .split('/')
    .map((seg) => (seg ? camSafeUrlEncode(seg) : ''))
    .join('/')
  if (!query || Object.keys(query).length === 0) {
    return `https://${host}${encodedPath}`
  }
  const qs = Object.entries(query)
    .map(([k, v]) => `${camSafeUrlEncode(k)}=${camSafeUrlEncode(v)}`)
    .join('&')
  return `https://${host}${encodedPath}?${qs}`
}

function extractCosErrorMessage(status: number, bodyText: string): string {
  const codeMatch = /<Code>([\s\S]*?)<\/Code>/.exec(bodyText)
  const msgMatch = /<Message>([\s\S]*?)<\/Message>/.exec(bodyText)
  if (codeMatch || msgMatch) {
    const code = codeMatch ? decodeXmlEntity(codeMatch[1] ?? '') : `HTTP_${status}`
    const msg = msgMatch ? decodeXmlEntity(msgMatch[1] ?? '') : ''
    return msg ? `${code}: ${msg}` : code
  }
  return `COS HTTP ${status}`
}

/** Create a lightweight zero-dependency Tencent COS REST client. */
export function createCosClient(
  config: CosConfig,
  fetchFn: typeof fetch = fetch,
): CosClient {
  async function executeSigned(
    bucket: string,
    method: 'PUT' | 'GET' | 'HEAD' | 'DELETE',
    rawKey: string,
    options?: {
      body?: Uint8Array | Buffer
      contentType?: string
      range?: string
      query?: Record<string, string>
    },
  ): Promise<Response> {
    const host = getCosHost(bucket, config.region)
    const pathname = normalizeObjectPath(rawKey)
    const signHeaders: Record<string, string> = { host }
    const reqHeaders: Record<string, string> = { Host: host }

    if (options?.contentType) {
      signHeaders['content-type'] = options.contentType
      reqHeaders['Content-Type'] = options.contentType
    }
    if (options?.range) {
      signHeaders['range'] = options.range
      reqHeaders['Range'] = options.range
    }
    if (options?.body !== undefined) {
      const len = String(options.body.byteLength)
      signHeaders['content-length'] = len
      reqHeaders['Content-Length'] = len
    }

    const auth = buildCosAuthorization({
      secretId: config.secretId,
      secretKey: config.secretKey,
      method,
      pathname,
      headers: signHeaders,
      query: options?.query,
    })
    reqHeaders.Authorization = auth

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), COS_REQUEST_TIMEOUT_MS)
    try {
      const url = buildCosUrl(host, pathname, options?.query)
      const bodyInit =
        options?.body !== undefined
          ? new Uint8Array(
              options.body.buffer,
              options.body.byteOffset,
              options.body.byteLength,
            )
          : undefined
      return await fetchFn(url, {
        method,
        headers: reqHeaders,
        body: bodyInit,
        signal: controller.signal,
      })
    } finally {
      clearTimeout(timer)
    }
  }

  return {
    config,

    async putObject(bucket, key, body, contentType) {
      try {
        const res = await executeSigned(bucket, 'PUT', key, { body, contentType })
        if (!res.ok) {
          const text = await res.text().catch(() => '')
          return { ok: false, status: res.status, error: extractCosErrorMessage(res.status, text) }
        }
        const etag = res.headers.get('etag')?.replace(/"/g, '') ?? null
        return { ok: true, etag }
      } catch (err) {
        return {
          ok: false,
          status: 502,
          error: err instanceof Error ? err.message : 'COS upload failed',
        }
      }
    },

    async getObject(bucket, key, maxBytes = 8 * 1024 * 1024) {
      try {
        const limit = Number.isFinite(maxBytes) && maxBytes > 0 ? Math.floor(maxBytes) : 8 * 1024 * 1024
        const deadlineAt = Date.now() + COS_REQUEST_TIMEOUT_MS
        const res = await executeSigned(bucket, 'GET', key)
        if (!res.ok) {
          const text = await res.text().catch(() => '')
          return { ok: false, status: res.status, error: extractCosErrorMessage(res.status, text) }
        }
        const contentType = res.headers.get('content-type')
        const lenHeader = res.headers.get('content-length')
        const declaredLength = lenHeader ? Number.parseInt(lenHeader, 10) : NaN
        if (Number.isFinite(declaredLength) && declaredLength > limit) {
          await res.body?.cancel().catch(() => undefined)
          return { ok: false, status: 413, error: 'COS object exceeds maximum allowed size' }
        }
        if (res.body && typeof res.body.getReader === 'function') {
          const reader = res.body.getReader()
          const chunks: Uint8Array[] = []
          let totalBytes = 0
          try {
            while (true) {
              const remainingMs = deadlineAt - Date.now()
              if (remainingMs <= 0) {
                await reader.cancel().catch(() => undefined)
                return { ok: false, status: 504, error: 'COS object stream timed out' }
              }
              let timer: ReturnType<typeof setTimeout> | null = null
              let readResult: { done: boolean; value?: Uint8Array }
              try {
                readResult = await Promise.race([
                  reader.read(),
                  new Promise<never>((_, reject) => {
                    timer = setTimeout(() => reject(new Error('COS_STREAM_TIMEOUT')), remainingMs)
                  }),
                ])
              } finally {
                if (timer !== null) clearTimeout(timer)
              }
              if (readResult.done) break
              if (!readResult.value) continue
              totalBytes += readResult.value.byteLength
              if (totalBytes > limit) {
                await reader.cancel().catch(() => undefined)
                return { ok: false, status: 413, error: 'COS object exceeds maximum allowed size' }
              }
              chunks.push(readResult.value)
            }
          } catch (err) {
            await reader.cancel().catch(() => undefined)
            if (err instanceof Error && err.message === 'COS_STREAM_TIMEOUT') {
              return { ok: false, status: 504, error: 'COS object stream timed out' }
            }
            return {
              ok: false,
              status: 502,
              error: err instanceof Error ? err.message : 'COS download failed',
            }
          }
          return { ok: true, buffer: Buffer.concat(chunks, totalBytes), contentType }
        }
        const arrayBuf = await res.arrayBuffer()
        if (arrayBuf.byteLength > limit) {
          return { ok: false, status: 413, error: 'COS object exceeds maximum allowed size' }
        }
        return { ok: true, buffer: Buffer.from(arrayBuf), contentType }
      } catch (err) {
        return {
          ok: false,
          status: 502,
          error: err instanceof Error ? err.message : 'COS download failed',
        }
      }
    },

    async getObjectRange(bucket, key, options) {
      try {
        const limit =
          options?.maxBytes !== undefined &&
          Number.isFinite(options.maxBytes) &&
          options.maxBytes > 0
            ? Math.floor(options.maxBytes)
            : DEFAULT_STREAM_MAX_BYTES
        const rangeHeader = options?.range?.trim() || undefined
        const res = await executeSigned(bucket, 'GET', key, { range: rangeHeader })
        if (!res.ok) {
          const text = await res.text().catch(() => '')
          return {
            ok: false,
            status: res.status,
            error: extractCosErrorMessage(res.status, text),
          }
        }

        const contentType = res.headers.get('content-type')
        const contentRange = res.headers.get('content-range')
        const etag = res.headers.get('etag')?.trim() || null
        const lenHeader = res.headers.get('content-length')
        const parsedLen = lenHeader ? Number.parseInt(lenHeader, 10) : NaN
        const contentLength =
          Number.isFinite(parsedLen) && parsedLen >= 0 ? parsedLen : null

        if (contentLength !== null && contentLength > limit) {
          await res.body?.cancel().catch(() => undefined)
          return {
            ok: false,
            status: 413,
            error: 'COS object exceeds maximum allowed size',
          }
        }

        if (res.body && typeof res.body.getReader === 'function') {
          const upstreamReader = res.body.getReader()
          let totalBytes = 0
          const guardedStream = new ReadableStream<Uint8Array>({
            async pull(controller) {
              let timer: ReturnType<typeof setTimeout> | null = null
              try {
                const readResult = await Promise.race([
                  upstreamReader.read(),
                  new Promise<never>((_, reject) => {
                    timer = setTimeout(
                      () => reject(new Error('COS_STREAM_TIMEOUT')),
                      COS_STREAM_IDLE_TIMEOUT_MS,
                    )
                  }),
                ])
                if (readResult.done) {
                  controller.close()
                  return
                }
                if (!readResult.value) return
                totalBytes += readResult.value.byteLength
                if (totalBytes > limit) {
                  await upstreamReader.cancel().catch(() => undefined)
                  controller.error(new Error('COS object exceeds maximum allowed size'))
                  return
                }
                controller.enqueue(readResult.value)
              } catch (err) {
                await upstreamReader.cancel().catch(() => undefined)
                controller.error(err)
              } finally {
                if (timer !== null) clearTimeout(timer)
              }
            },
            async cancel() {
              await upstreamReader.cancel().catch(() => undefined)
            },
          })

          return {
            ok: true,
            stream: guardedStream,
            status: res.status,
            contentLength,
            contentRange,
            contentType,
            etag,
          }
        }

        const arrayBuf = await res.arrayBuffer()
        if (arrayBuf.byteLength > limit) {
          return {
            ok: false,
            status: 413,
            error: 'COS object exceeds maximum allowed size',
          }
        }
        const bytes = new Uint8Array(arrayBuf)
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            if (bytes.byteLength > 0) controller.enqueue(bytes)
            controller.close()
          },
        })
        return {
          ok: true,
          stream,
          status: res.status,
          contentLength: bytes.byteLength,
          contentRange,
          contentType,
          etag,
        }
      } catch (err) {
        return {
          ok: false,
          status: 502,
          error: err instanceof Error ? err.message : 'COS download failed',
        }
      }
    },

    async headObject(bucket, key) {
      try {
        const res = await executeSigned(bucket, 'HEAD', key)
        if (!res.ok) {
          return { ok: false, status: res.status, error: `COS HTTP ${res.status}` }
        }
        const lenHeader = res.headers.get('content-length')
        return {
          ok: true,
          size: lenHeader ? Number.parseInt(lenHeader, 10) || 0 : 0,
          contentType: res.headers.get('content-type'),
        }
      } catch (err) {
        return {
          ok: false,
          status: 502,
          error: err instanceof Error ? err.message : 'COS head failed',
        }
      }
    },

    async deleteObject(bucket, key) {
      try {
        const res = await executeSigned(bucket, 'DELETE', key)
        if (!res.ok && res.status !== 404) {
          const text = await res.text().catch(() => '')
          return { ok: false, status: res.status, error: extractCosErrorMessage(res.status, text) }
        }
        return { ok: true }
      } catch (err) {
        return {
          ok: false,
          status: 502,
          error: err instanceof Error ? err.message : 'COS delete failed',
        }
      }
    },

    async listObjects(bucket, prefix, maxKeys = 50) {
      try {
        const res = await executeSigned(bucket, 'GET', '/', {
          query: {
            prefix,
            'max-keys': String(Math.max(1, Math.min(1000, maxKeys))),
          },
        })
        const text = await res.text().catch(() => '')
        if (!res.ok) {
          return { ok: false, status: res.status, error: extractCosErrorMessage(res.status, text) }
        }
        return { ok: true, objects: parseListObjectsXml(text) }
      } catch (err) {
        return {
          ok: false,
          status: 502,
          error: err instanceof Error ? err.message : 'COS list failed',
        }
      }
    },

    presignPutUrl(bucket, key, contentType, expiresSec = 60, nowSec) {
      return createPresignedCosUrl({
        bucket,
        region: config.region,
        secretId: config.secretId,
        secretKey: config.secretKey,
        method: 'PUT',
        key,
        contentType,
        expiresSec,
        nowSec,
      })
    },

    presignGetUrl(bucket, key, options) {
      const query: Record<string, string> = {}
      if (options?.responseContentDisposition) {
        query['response-content-disposition'] = options.responseContentDisposition
      }
      if (options?.responseContentType) {
        query['response-content-type'] = options.responseContentType
      }
      return createPresignedCosUrl({
        bucket,
        region: config.region,
        secretId: config.secretId,
        secretKey: config.secretKey,
        method: 'GET',
        key,
        query,
        customHost: options?.customHost,
        expiresSec: options?.expiresSec ?? 600,
        nowSec: options?.nowSec,
      })
    },
  }
}
