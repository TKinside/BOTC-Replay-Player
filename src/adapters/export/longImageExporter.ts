import type { EventImageAttachment, Match, RoleDef } from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import { localizeRoleName } from '@/lib/roleLocalization'
import { AWARD_ICON_PATHS, normalizeAwardIcon } from '@/lib/awardIcons'
import { AWARD_TONE_PALETTE, type GroupedMatchAward } from '@/lib/customAwards'
import type {
  LongImageExporter,
  LongImageExportOptions,
  LongImageExportProgress,
  LongImageExportSummary,
} from '@/ports'
import { compositeIconResolver } from '@/adapters/icons'
import {
  buildExportDocument,
  EXPORT_PALETTE,
  type ExportDeathState,
  type ExportDocument,
  type ExportEventItem,
  type ExportInlineRun,
  type ExportPhaseSection,
  type ExportStructuredList,
} from '@/lib/exportLayout'
import {
  getExportMetrics,
  normalizeLongImageStyle,
  resolveWatermarkText,
  type ExportMetrics,
  type ExportPalette,
} from '@/lib/exportStyle'
import {
  ensureSignatureFontsLoaded,
  SIGNATURE_FONT_STACK,
} from './signatureFont'

const WIDTH = 720
const IMAGE_TOP_GAP = 8
const IMAGE_GRID_GAP = 10
const IMAGE_SINGLE_MAX_H = 520
const IMAGE_GRID_MAX_H = 280
const IMAGE_RADIUS = 8
const BLUFFS_STRIP_HEIGHT = 44
const FOOTER_HEIGHT = 48
const MAX_CANVAS_HEIGHT = 16000
const MAX_CANVAS_AREA = 22_000_000
const SAME_ORIGIN_TIMEOUT_MS = 2500
const LOCAL_EVENT_IMAGE_TIMEOUT_MS = 8000
const PROXY_TIMEOUT_MS = 9000
const DIRECT_CORS_TIMEOUT_MS = 3500
const IMG_FALLBACK_TIMEOUT_MS = 2500
const PRELOAD_MIN_BUDGET_MS = 20000
const PRELOAD_MAX_BUDGET_MS = 45000
const PRELOAD_EVENT_IMAGES_MAX_BUDGET_MS = 60000
const PRELOAD_PER_UNCACHED_ROLE_MS = 2200
const PRELOAD_PER_REMOTE_EVENT_IMAGE_MS = 4000
const PRELOAD_BASE_OVERHEAD_MS = 10000
const LOGO_DIRECT_CORS_TIMEOUT_MS = 7000
const LOGO_PROXY_TIMEOUT_MS = 16000
const LOGO_TOTAL_TIMEOUT_MS = 20000
const LOGO_IMG_FALLBACK_TIMEOUT_MS = 4000
const LOGO_CACHE_MAX_ENTRIES = 12
const ROLE_ICON_CACHE_MAX_ENTRIES = 160
const EXPORT_ASSET_CACHE_NAME = 'botc-export-assets-v1'
const ASSET_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000
const CANVAS_ENCODE_TIMEOUT_MS = 15000
const ASSET_FETCH_CONCURRENCY = 6
const WARM_FETCH_CONCURRENCY = 3
const HOST_TIMEOUT_CIRCUIT_THRESHOLD = 4
const ROLE_RETRY_BACKOFF_MS = [350, 900] as const
const INLINE_ICON_GAP = 3
const INLINE_SHROUD_GAP = 3

const DEFAULT_METRICS: ExportMetrics = getExportMetrics({
  exportWidth: WIDTH,
  logDensity: 'standard',
})

const FONT_STACK =
  '"PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC","Segoe UI",sans-serif'

const ROLE_DISC_CANDIDATES = [
  `${import.meta.env.BASE_URL}icons/role-disc-bg.png?v=edged`,
  `${import.meta.env.BASE_URL}icons/role-disc-bg.webp?v=edged`,
]

const OVERRIDE_DISC_CANDIDATES = [
  `${import.meta.env.BASE_URL}icons/override-disc-bg.png?v=v1`,
  `${import.meta.env.BASE_URL}icons/override-disc-bg.webp?v=v1`,
]

type DrawLine = {
  text: string
  size: number
  weight?: number | string
  color: string
  gapAfter: number
}

type LoadedAssets = {
  discBg: HTMLImageElement | null
  overrideDiscBg: HTMLImageElement | null
  logoImg: HTMLImageElement | null
  roleIcons: Map<string, HTMLImageElement | null>
  expectedRemoteRoles: RoleDef[]
  eventImages: Map<string, HTMLImageElement | null>
  objectUrls: string[]
}

export type InlinePiece =
  | { kind: 'shroud'; variant?: ExportDeathState; width: number }
  | { kind: 'icon'; role: RoleDef; width: number }
  | {
      kind: 'text'
      text: string
      color: string
      bold?: boolean
      strikethrough?: boolean
      badgeKind?: 'claim' | 'proxy'
      width: number
    }

export type WrappedInlineLine = {
  pieces: InlinePiece[]
}

export type MeasuredStructuredRow = {
  leftLines: WrappedInlineLine[]
  connectorLines: WrappedInlineLine[]
  rightLines: WrappedInlineLine[]
  height: number
}

export type MeasuredStructuredList = {
  headerLines: WrappedInlineLine[]
  rows: MeasuredStructuredRow[]
  footerLines: WrappedInlineLine[]
  indentX: number
  leftX: number
  connX: number
  rightX: number
  leftColWidth: number
  connColWidth: number
  rightColWidth: number
  rowsStartOffsetY: number
  rowsHeight: number
  totalHeight: number
}

type ImageBox = {
  attachment: EventImageAttachment
  x: number
  y: number
  width: number
  height: number
}

type MeasuredEvent = {
  event: ExportEventItem
  lines: WrappedInlineLine[]
  measuredStructured?: MeasuredStructuredList
  imageBoxes: ImageBox[]
  imagesHeight: number
  totalHeight: number
}

type MeasuredPhase = {
  phase: ExportPhaseSection
  measuredEvents: MeasuredEvent[]
  height: number
}

/**
 * Refactored Long-Image Exporter via Canvas 2D:
 * - Dark grimoire round table at top with circular parchment tokens + script logo (or script name fallback)
 * - Alternating white (Setup/Day) & soft gray (#f2f2f2 Night) phase bands matching reference screenshot
 * - Inline role icons + dynamic alignment colors + keyword highlighting
 * - Synced rendering of event-attached images
 * - CORS-safe image preloading so Canvas `toBlob` is never tainted
 */
export class HtmlLongImageExporter implements LongImageExporter {
  async exportMatch(
    match: Match,
    options?: LongImageExportOptions,
  ): Promise<Blob> {
    const locale = options?.locale ?? getCurrentLocale()
    const isEn = locale === 'en'
    if (options?.signal?.aborted) {
      throw new Error(isEn ? 'Export canceled' : '已取消长图导出')
    }
    const style = normalizeLongImageStyle(options?.style)
    if (typeof document === 'undefined') {
      const doc = buildExportDocument(match, style, locale, options?.customAwards)
      return new Blob(
        [
          `${doc.scriptName}\n${doc.seats.map((s) => `${s.seatIndex + 1}. ${s.name}`).join('\n')}`,
        ],
        { type: 'text/plain;charset=utf-8' },
      )
    }

    const report = (progress: LongImageExportProgress) => {
      try {
        options?.onProgress?.(progress)
      } catch {
        // never let a progress callback break export
      }
    }

    const doc = buildExportDocument(match, style, locale, options?.customAwards)
    const [assets] = await Promise.all([
      preloadExportAssets(doc, {
        onProgress: report,
        signal: options?.signal,
        locale,
      }),
      doc.style.storytellerName.trim().length > 0
        ? ensureSignatureFontsLoaded(doc.style.storytellerName)
        : Promise.resolve(false),
    ])
    try {
      if (options?.signal?.aborted) {
        throw new Error(isEn ? 'Export canceled' : '已取消长图导出')
      }
      report({
        stage: 'render',
        label: isEn ? 'Rendering replay image...' : '正在绘制复盘长图…',
      })
      // Yield a frame so the browser can paint the updated progress status before synchronous Canvas draw.
      await delayMs(0)
      const canvas = renderExportDocumentToCanvas(
        doc,
        assets,
        doc.style.exportScale,
      )

      if (options?.signal?.aborted) {
        throw new Error(isEn ? 'Export canceled' : '已取消长图导出')
      }
      report({
        stage: 'encode',
        label: isEn ? 'Encoding PNG...' : '正在生成 PNG 图片…',
      })
      await delayMs(0)
      let pngBlob: Blob
      try {
        pngBlob = await canvasToPngBlob(canvas, options?.signal, locale)
      } catch (primaryErr) {
        if (options?.signal?.aborted) {
          throw new Error(isEn ? 'Export canceled' : '已取消长图导出')
        }
        // Retry once at 1x resolution if high-DPI canvas encoding hit browser memory/GPU limits.
        const fallbackCanvas = renderExportDocumentToCanvas(doc, assets, 1)
        if (
          fallbackCanvas.width < canvas.width ||
          fallbackCanvas.height < canvas.height
        ) {
          report({
            stage: 'encode',
            label: isEn
              ? 'Canvas is large; retrying PNG at 1x resolution...'
              : '画布较大，正在以标准分辨率重试生成 PNG…',
          })
          await delayMs(0)
          pngBlob = await canvasToPngBlob(fallbackCanvas, options?.signal, locale)
        } else {
          throw primaryErr
        }
      }

      const failedRoleIds: string[] = []
      const failedRoleNames: string[] = []
      for (const role of assets.expectedRemoteRoles) {
        if (!assets.roleIcons.get(role.id)) {
          failedRoleIds.push(role.id)
          failedRoleNames.push(localizeRoleName(role, locale))
        }
      }
      const summary: LongImageExportSummary = {
        totalRoleIcons: assets.expectedRemoteRoles.length,
        loadedRoleIcons:
          assets.expectedRemoteRoles.length - failedRoleIds.length,
        failedRoleIds,
        failedRoleNames,
        logoFailed: Boolean(doc.logoUrl && !assets.logoImg),
      }
      try {
        options?.onComplete?.(summary)
      } catch {
        // never let a completion callback break export
      }
      return pngBlob
    } finally {
      for (const objectUrl of assets.objectUrls) {
        URL.revokeObjectURL(objectUrl)
      }
    }
  }
}

/**
 * Compute a safe Canvas 2D backing scale that respects cross-browser height
 * (`<= 16000px`) and pixel-area (`<= 22M px`) limits so `canvas.toBlob` never
 * silently hangs or returns `null` on long replays.
 */
export function computeCanvasScale(
  width: number,
  totalHeight: number,
  desiredScale = 2,
): number {
  const safeW = Math.max(1, width)
  const safeH = Math.max(1, totalHeight)
  const maxByHeight = MAX_CANVAS_HEIGHT / safeH
  const maxByArea = Math.sqrt(MAX_CANVAS_AREA / (safeW * safeH))
  const capped = Math.min(desiredScale, maxByHeight, maxByArea)
  return Math.max(0.5, capped)
}

/**
 * Plain structured line summary kept for unit tests and lightweight inspection.
 */
export function buildExportLines(match: Match): DrawLine[] {
  const doc = buildExportDocument(match)
  const lines: DrawLine[] = [
    {
      text: doc.scriptName,
      size: 24,
      weight: 600,
      color: EXPORT_PALETTE.phaseTitle,
      gapAfter: 10,
    },
  ]
  if (doc.style.showScriptAuthor && doc.scriptAuthor?.trim()) {
    lines.push({
      text: `by ${doc.scriptAuthor.trim()}`,
      size: 13,
      color: EXPORT_PALETTE.mutedText,
      gapAfter: 8,
    })
  }

  for (const seat of doc.seats) {
    lines.push({
      text: `${seat.seatIndex + 1}. ${seat.name}${seat.role ? ` · ${seat.role.name}` : ''}`,
      size: 15,
      color: EXPORT_PALETTE.bodyText,
      gapAfter: 6,
    })
  }

  for (const phase of doc.phases) {
    lines.push({
      text:
        phase.enLabel && phase.enLabel !== phase.zhLabel
          ? `${phase.zhLabel} ${phase.enLabel}`
          : phase.zhLabel,
      size: 20,
      weight: 500,
      color: EXPORT_PALETTE.phaseTitle,
      gapAfter: 8,
    })
    for (const event of phase.events) {
      if (event.plainText) {
        lines.push({
          text: event.plainText,
          size: 16,
          color: event.mutedBase
            ? EXPORT_PALETTE.mutedText
            : EXPORT_PALETTE.bodyText,
          gapAfter: 8,
        })
      }
      if (event.images.length > 0) {
        lines.push({
          text:
            doc.locale === 'en'
              ? `[Images ×${event.images.length}]`
              : `[图片 ×${event.images.length}]`,
          size: 13,
          color: EXPORT_PALETTE.mutedText,
          gapAfter: 8,
        })
      }
    }
  }

  return lines
}

/** Normalize protocol-relative URLs (`//cdn.example.com/a.png`) to `https://...`. */
export function normalizeExportImageUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim()
  if (!trimmed) return ''
  if (trimmed.startsWith('//')) {
    const protocol =
      typeof window !== 'undefined' && window.location?.protocol === 'http:'
        ? 'http:'
        : 'https:'
    return `${protocol}${trimmed}`
  }
  return trimmed
}

/** Detect same-origin, relative, `data:`, or `blob:` URLs (never misclassifying `//external`). */
export function isSameOriginOrData(rawUrl: string): boolean {
  const url = rawUrl.trim()
  if (!url) return false
  if (url.startsWith('data:') || url.startsWith('blob:')) return true
  if (url.startsWith('//')) return false
  if (url.startsWith('/') || url.startsWith('./') || url.startsWith('../')) {
    return true
  }
  try {
    if (typeof window !== 'undefined') {
      const parsed = new URL(url, window.location.href)
      return parsed.origin === window.location.origin
    }
  } catch {
    return false
  }
  return false
}

/** Extract ordered image candidates for a role, including any legacy `raw.image` array entries. */
export function collectRoleImageCandidates(role: RoleDef): string[] {
  const urls: string[] = []
  const pushUrl = (value: unknown) => {
    if (typeof value === 'string') {
      const normalized = normalizeExportImageUrl(value)
      if (normalized) urls.push(normalized)
    } else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === 'string') {
          const normalized = normalizeExportImageUrl(item)
          if (normalized) urls.push(normalized)
        }
      }
    }
  }

  pushUrl(role.imageUrl)
  if (role.raw && typeof role.raw === 'object') {
    pushUrl((role.raw as Record<string, unknown>).image)
  }
  for (const candidate of compositeIconResolver.candidates(
    role.id,
    role.imageUrl,
  )) {
    pushUrl(candidate)
  }
  return [...new Set(urls)]
}

export interface AssetLoadContext {
  objectUrls: string[]
  deadlineAt: number
  signal?: AbortSignal
  urlCache: Map<string, Promise<HTMLImageElement | null>>
  hostTimeouts: Map<string, number>
  hostSuccesses?: Map<string, number>
}

export function extractExternalHost(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    return parsed.hostname.toLowerCase()
  } catch {
    return null
  }
}

export function isHostCircuitOpen(
  hostTimeouts: ReadonlyMap<string, number>,
  host: string | null,
  hostSuccesses?: ReadonlyMap<string, number>,
): boolean {
  if (!host) return false
  if ((hostSuccesses?.get(host) ?? 0) > 0) return false
  return (hostTimeouts.get(host) ?? 0) >= HOST_TIMEOUT_CIRCUIT_THRESHOLD
}

function recordHostTimeout(ctx: AssetLoadContext | undefined, host: string | null): void {
  if (!ctx || !host) return
  ctx.hostTimeouts.set(host, (ctx.hostTimeouts.get(host) ?? 0) + 1)
}

function recordHostSuccess(ctx: AssetLoadContext | undefined, host: string | null): void {
  if (!ctx || !host) return
  ctx.hostSuccesses?.set(host, (ctx.hostSuccesses.get(host) ?? 0) + 1)
  ctx.hostTimeouts.set(host, 0)
}

function remainingBudgetMs(ctx: AssetLoadContext): number {
  if (ctx.signal?.aborted) return 0
  return Math.max(0, ctx.deadlineAt - Date.now())
}

function isRefererRequiredStorageHost(rawUrl: string): boolean {
  const host = extractExternalHost(rawUrl)
  if (!host) return false
  return host === 'myqcloud.com' || host.endsWith('.myqcloud.com')
}

function getDirectCorsReferrerPolicies(url: string): readonly ReferrerPolicy[] {
  return isRefererRequiredStorageHost(url)
    ? (['strict-origin-when-cross-origin', 'no-referrer'] as const)
    : (['no-referrer', 'strict-origin-when-cross-origin'] as const)
}

export function computePreloadBudgetMs(
  uncachedRemoteRoleCount: number,
  remoteEventImageCount: number,
): number {
  const maxBudgetMs =
    remoteEventImageCount > 0
      ? PRELOAD_EVENT_IMAGES_MAX_BUDGET_MS
      : PRELOAD_MAX_BUDGET_MS
  return Math.min(
    maxBudgetMs,
    Math.max(
      PRELOAD_MIN_BUDGET_MS,
      uncachedRemoteRoleCount * PRELOAD_PER_UNCACHED_ROLE_MS +
        remoteEventImageCount * PRELOAD_PER_REMOTE_EVENT_IMAGE_MS +
        PRELOAD_BASE_OVERHEAD_MS,
    ),
  )
}

async function loadCrossOriginImageWithReferrerFallback(
  url: string,
  maxTimeoutMs: number,
  signal?: AbortSignal,
  getRemainingBudget?: () => number,
): Promise<HTMLImageElement | null> {
  const firstBudget = getRemainingBudget
    ? Math.min(maxTimeoutMs, getRemainingBudget())
    : maxTimeoutMs
  if (firstBudget <= 150 || signal?.aborted) return null
  const first = await loadHtmlImage(url, {
    timeoutMs: firstBudget,
    crossOrigin: 'anonymous',
    referrerPolicy: 'strict-origin-when-cross-origin',
    signal,
  })
  if (first || signal?.aborted) return first
  if (isRefererRequiredStorageHost(url)) return null
  const secondBudget = getRemainingBudget
    ? Math.min(maxTimeoutMs, getRemainingBudget())
    : maxTimeoutMs
  if (secondBudget <= 150 || signal?.aborted) return null
  return loadHtmlImage(url, {
    timeoutMs: secondBudget,
    crossOrigin: 'anonymous',
    referrerPolicy: 'no-referrer',
    signal,
  })
}

function loadHtmlImage(
  src: string,
  options: {
    timeoutMs?: number
    crossOrigin?: 'anonymous'
    referrerPolicy?: ReferrerPolicy
    signal?: AbortSignal
  } = {},
): Promise<HTMLImageElement | null> {
  const timeoutMs = Math.max(200, options.timeoutMs ?? SAME_ORIGIN_TIMEOUT_MS)
  if (options.signal?.aborted) return Promise.resolve(null)

  return new Promise((resolve) => {
    const img = new Image()
    if (options.crossOrigin) img.crossOrigin = options.crossOrigin
    if (options.referrerPolicy) img.referrerPolicy = options.referrerPolicy

    let settled = false
    const onAbort = () => done(null)
    const done = (result: HTMLImageElement | null) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', onAbort)
      resolve(result)
    }
    const timer = setTimeout(() => done(null), timeoutMs)
    options.signal?.addEventListener('abort', onAbort, { once: true })

    img.onload = () => {
      const finish = () => {
        if (img.naturalWidth > 0 && img.naturalHeight > 0) done(img)
        else done(null)
      }
      if (typeof img.decode === 'function') {
        img.decode().then(finish, finish)
      } else {
        finish()
      }
    }
    img.onerror = () => done(null)
    img.src = src
  })
}

type FetchBlobOutcome =
  | { kind: 'ok'; blob: Blob }
  | { kind: 'retryable'; timedOut?: boolean }
  | { kind: 'fatal'; skipFallbacks?: boolean }

type BlobCacheEntry = { blob: Blob; expiresAt: number }

const logoBlobCache = new Map<string, BlobCacheEntry>()
const inFlightLogoFetches = new Map<string, Promise<Blob | null>>()
const roleIconBlobCache = new Map<string, BlobCacheEntry>()
const inFlightRoleIconFetches = new Map<string, Promise<Blob | null>>()
const missingLocalRoleUrls = new Set<string>()

function getLruBlob(
  cache: Map<string, BlobCacheEntry>,
  url: string,
): Blob | null {
  const entry = cache.get(url)
  if (!entry) return null
  if (Date.now() > entry.expiresAt) {
    cache.delete(url)
    return null
  }
  cache.delete(url)
  cache.set(url, entry)
  return entry.blob
}

function setLruBlob(
  cache: Map<string, BlobCacheEntry>,
  url: string,
  blob: Blob,
  maxEntries: number,
  ttlMs: number,
): void {
  if (blob.size <= 0) return
  if (cache.has(url)) {
    cache.delete(url)
  } else if (cache.size >= maxEntries) {
    const oldest = cache.keys().next().value
    if (oldest !== undefined) cache.delete(oldest)
  }
  cache.set(url, {
    blob,
    expiresAt: Date.now() + ttlMs,
  })
}

function buildPersistentCacheKey(url: string): string {
  return `https://botc-cache.local/asset?url=${encodeURIComponent(url)}`
}

async function readPersistentAssetBlob(url: string): Promise<Blob | null> {
  if (typeof caches === 'undefined') return null
  try {
    const cache = await caches.open(EXPORT_ASSET_CACHE_NAME)
    const key = buildPersistentCacheKey(url)
    const match = await cache.match(key)
    if (!match) return null
    const cachedAtRaw = match.headers.get('x-botc-cached-at')
    if (cachedAtRaw) {
      const cachedAt = Number.parseInt(cachedAtRaw, 10)
      if (Number.isFinite(cachedAt) && Date.now() - cachedAt > ASSET_CACHE_TTL_MS) {
        void cache.delete(key).catch(() => false)
        return null
      }
    }
    const blob = await match.blob()
    return blob.size > 0 ? blob : null
  } catch {
    return null
  }
}

async function writePersistentAssetBlob(url: string, blob: Blob): Promise<void> {
  if (typeof caches === 'undefined' || blob.size <= 0) return
  try {
    const cache = await caches.open(EXPORT_ASSET_CACHE_NAME)
    const key = buildPersistentCacheKey(url)
    await cache.delete(key).catch(() => false)
    const existingKeys = await cache.keys()
    const excess = existingKeys.length - (ROLE_ICON_CACHE_MAX_ENTRIES - 1)
    for (let i = 0; i < excess; i++) {
      const oldest = existingKeys[i]
      if (oldest) await cache.delete(oldest).catch(() => false)
    }
    const response = new Response(blob, {
      status: 200,
      headers: {
        'Content-Type': blob.type || 'image/png',
        'x-botc-cached-at': String(Date.now()),
      },
    })
    await cache.put(key, response)
  } catch {
    // Ignore storage quota or private-mode Cache API restrictions
  }
}

async function fetchImageBlobWithTimeout(
  fetchUrl: string,
  init: RequestInit,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<FetchBlobOutcome> {
  if (signal?.aborted || timeoutMs <= 150) {
    return { kind: 'retryable', timedOut: true }
  }
  const controller = new AbortController()
  let timedOut = false
  const onParentAbort = () => controller.abort()
  signal?.addEventListener('abort', onParentAbort, { once: true })
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)

  try {
    const response = await fetch(fetchUrl, {
      ...init,
      signal: controller.signal,
    })
    if (!response.ok) {
      // 429/502/503 may recover quickly; 504 means upstream timed out on proxy.
      if (
        response.status === 429 ||
        response.status === 502 ||
        response.status === 503
      ) {
        return { kind: 'retryable' }
      }
      if (response.status === 504) {
        return { kind: 'retryable', timedOut: true }
      }
      // Only structured JSON 400/413/415 from our proxy reliably indicate an invalid URL or non-image payload.
      // HTML 404 (e.g. missing route/rewrite) and 403 must still fall back to direct CORS.
      const errContentType = (response.headers.get('content-type') ?? '').toLowerCase()
      const skipFallbacks =
        errContentType.includes('application/json') &&
        (response.status === 400 ||
          response.status === 413 ||
          response.status === 415)
      return { kind: 'fatal', skipFallbacks }
    }
    const contentType = (response.headers.get('content-type') ?? '')
      .split(';')[0]
      ?.trim()
      .toLowerCase()
    if (
      contentType &&
      !contentType.startsWith('image/') &&
      contentType !== 'application/octet-stream' &&
      contentType !== 'binary/octet-stream'
    ) {
      return { kind: 'fatal' }
    }
    const blob = await response.blob()
    if (blob.size === 0) return { kind: 'fatal' }
    return { kind: 'ok', blob }
  } catch {
    return { kind: 'retryable', timedOut }
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onParentAbort)
  }
}

function delayMs(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.resolve()
  return new Promise((resolve) => {
    const onAbort = () => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function raceWithAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal | undefined,
  abortedValue: T,
): Promise<T> {
  if (!signal) return promise
  if (signal.aborted) return Promise.resolve(abortedValue)
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => resolve(abortedValue)
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (val) => {
        signal.removeEventListener('abort', onAbort)
        resolve(val)
      },
      (err) => {
        signal.removeEventListener('abort', onAbort)
        reject(err)
      },
    )
  })
}

function runLogoParallelRace(url: string): Promise<Blob | null> {
  const deadlineAt = Date.now() + LOGO_TOTAL_TIMEOUT_MS
  const laneAController = new AbortController()
  const laneBController = new AbortController()

  const runDirectCorsLane = async (): Promise<Blob | null> => {
    const policies = getDirectCorsReferrerPolicies(url)
    for (const referrerPolicy of policies) {
      if (laneAController.signal.aborted) return null
      const remaining = Math.min(
        LOGO_DIRECT_CORS_TIMEOUT_MS,
        Math.max(0, deadlineAt - Date.now()),
      )
      if (remaining <= 150) return null
      const outcome = await fetchImageBlobWithTimeout(
        url,
        {
          mode: 'cors',
          cache: 'no-store',
          credentials: 'omit',
          referrerPolicy,
        },
        remaining,
        laneAController.signal,
      )
      if (outcome.kind === 'ok') return outcome.blob
      if (outcome.kind === 'fatal' && outcome.skipFallbacks) return null
      if (outcome.kind === 'retryable' && outcome.timedOut) return null
    }
    return null
  }

  const runProxyLane = async (): Promise<Blob | null> => {
    const proxyUrl = buildImageProxyUrl(url)
    const firstBudget = Math.min(
      LOGO_PROXY_TIMEOUT_MS,
      Math.max(500, deadlineAt - Date.now()),
    )
    const first = await fetchImageBlobWithTimeout(
      proxyUrl,
      { credentials: 'same-origin', cache: 'default' },
      firstBudget,
      laneBController.signal,
    )
    if (first.kind === 'ok') return first.blob
    if (first.kind === 'fatal' && first.skipFallbacks) return null
    if (laneBController.signal.aborted) return null

    const remaining = deadlineAt - Date.now()
    if (first.kind === 'retryable' && remaining > 3500) {
      await delayMs(300, laneBController.signal)
      if (laneBController.signal.aborted) return null
      const retryBudget = Math.min(
        LOGO_PROXY_TIMEOUT_MS,
        Math.max(500, deadlineAt - Date.now()),
      )
      const second = await fetchImageBlobWithTimeout(
        proxyUrl,
        { credentials: 'same-origin', cache: 'default' },
        retryBudget,
        laneBController.signal,
      )
      if (second.kind === 'ok') return second.blob
    }
    return null
  }

  return new Promise<Blob | null>((resolve) => {
    let settled = false
    let pending = 2
    const finish = (winner: Blob | null, otherController: AbortController) => {
      if (settled) return
      settled = true
      otherController.abort()
      resolve(winner)
    }
    const handleLane = (
      lanePromise: Promise<Blob | null>,
      otherController: AbortController,
    ) => {
      lanePromise.then(
        (blob) => {
          pending -= 1
          if (blob && blob.size > 0) {
            finish(blob, otherController)
          } else if (pending === 0 && !settled) {
            settled = true
            resolve(null)
          }
        },
        () => {
          pending -= 1
          if (pending === 0 && !settled) {
            settled = true
            resolve(null)
          }
        },
      )
    }
    handleLane(runDirectCorsLane(), laneBController)
    handleLane(runProxyLane(), laneAController)
  })
}

/**
 * Fetch an external script logo as a canvas-safe `Blob` via parallel direct-CORS
 * & `/api/image-proxy` lanes with LRU caching and in-flight deduplication.
 */
export async function fetchCanvasSafeLogoBlob(
  rawUrl: string,
  signal?: AbortSignal,
): Promise<Blob | null> {
  const url = normalizeExportImageUrl(rawUrl)
  if (!url || !/^https?:\/\//i.test(url) || isSameOriginOrData(url)) {
    return null
  }
  if (signal?.aborted) return null

  const cached = getLruBlob(logoBlobCache, url)
  if (cached) return cached

  let shared = inFlightLogoFetches.get(url)
  if (!shared) {
    const startLogoFetch = async () => {
      if (typeof caches !== 'undefined') {
        const persisted = await readPersistentAssetBlob(url)
        if (persisted) {
          setLruBlob(
            logoBlobCache,
            url,
            persisted,
            LOGO_CACHE_MAX_ENTRIES,
            ASSET_CACHE_TTL_MS,
          )
          return persisted
        }
      }
      const fetched = await runLogoParallelRace(url)
      if (fetched) {
        setLruBlob(
          logoBlobCache,
          url,
          fetched,
          LOGO_CACHE_MAX_ENTRIES,
          ASSET_CACHE_TTL_MS,
        )
        void writePersistentAssetBlob(url, fetched)
      }
      return fetched
    }
    shared = startLogoFetch().finally(() => {
      inFlightLogoFetches.delete(url)
    })
    inFlightLogoFetches.set(url, shared)
  }

  return raceWithAbort(shared, signal, null)
}

/** Pre-warm canvas-safe logo cache when entering the Export tab. */
export function warmExportLogoCache(rawLogoUrl?: string): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return
  const url = normalizeExportImageUrl(rawLogoUrl ?? '')
  if (!url || !/^https?:\/\//i.test(url) || isSameOriginOrData(url)) return
  if (getLruBlob(logoBlobCache, url) || inFlightLogoFetches.has(url)) return
  void fetchCanvasSafeLogoBlob(url).catch(() => null)
}

/** Reset in-memory logo caches (used by Vitest unit tests). */
export function clearExportLogoCacheForTest(): void {
  logoBlobCache.clear()
  inFlightLogoFetches.clear()
}

/** Reset all in-memory export asset caches & local-miss tracker (used by Vitest unit tests). */
export function clearExportAssetCachesForTest(): void {
  logoBlobCache.clear()
  inFlightLogoFetches.clear()
  roleIconBlobCache.clear()
  inFlightRoleIconFetches.clear()
  missingLocalRoleUrls.clear()
}

async function fetchRoleIconWithRetryInternal(
  url: string,
  options: {
    timeoutMs: number
    maxRetries: number
    ctx?: AssetLoadContext
  },
): Promise<{ blob: Blob | null; timedOut: boolean; skipFallbacks: boolean }> {
  if (typeof caches !== 'undefined') {
    const persisted = await readPersistentAssetBlob(url)
    if (persisted) {
      setLruBlob(
        roleIconBlobCache,
        url,
        persisted,
        ROLE_ICON_CACHE_MAX_ENTRIES,
        ASSET_CACHE_TTL_MS,
      )
      return { blob: persisted, timedOut: false, skipFallbacks: false }
    }
  }

  const host = extractExternalHost(url)
  const proxyUrl = buildImageProxyUrl(url)
  let proxyTimedOut = false

  for (let attempt = 0; attempt <= options.maxRetries; attempt++) {
    const attemptBudget = options.ctx
      ? Math.min(options.timeoutMs, remainingBudgetMs(options.ctx))
      : options.timeoutMs
    if (attemptBudget <= 150) {
      proxyTimedOut = true
      break
    }
    const outcome = await fetchImageBlobWithTimeout(
      proxyUrl,
      { credentials: 'same-origin', cache: 'default' },
      attemptBudget,
      options.ctx?.signal,
    )
    if (outcome.kind === 'ok') {
      recordHostSuccess(options.ctx, host)
      setLruBlob(
        roleIconBlobCache,
        url,
        outcome.blob,
        ROLE_ICON_CACHE_MAX_ENTRIES,
        ASSET_CACHE_TTL_MS,
      )
      void writePersistentAssetBlob(url, outcome.blob)
      return { blob: outcome.blob, timedOut: false, skipFallbacks: false }
    }
    if (outcome.kind === 'fatal') {
      if (outcome.skipFallbacks) {
        return { blob: null, timedOut: false, skipFallbacks: true }
      }
      break
    }
    if (outcome.timedOut) {
      proxyTimedOut = true
    }
    if (attempt < options.maxRetries) {
      const remaining = options.ctx ? remainingBudgetMs(options.ctx) : Infinity
      const baseWait = ROLE_RETRY_BACKOFF_MS[attempt] ?? 900
      const jitter = Math.floor(Math.random() * 120)
      const waitMs = baseWait + jitter
      if (remaining > waitMs + 500) {
        await delayMs(waitMs, options.ctx?.signal)
      } else {
        break
      }
    }
  }

  if (options.ctx && remainingBudgetMs(options.ctx) <= 500) {
    return { blob: null, timedOut: proxyTimedOut, skipFallbacks: false }
  }

  // Fallback: direct CORS fetch in case the external host allows direct CORS
  // even when /api/image-proxy hit a transient upstream error, 403, or HTML 404.
  const policies = getDirectCorsReferrerPolicies(url)
  let directOutcome: FetchBlobOutcome = { kind: 'fatal' }
  for (const referrerPolicy of policies) {
    const directTimeout = options.ctx
      ? Math.min(DIRECT_CORS_TIMEOUT_MS, remainingBudgetMs(options.ctx))
      : DIRECT_CORS_TIMEOUT_MS
    if (directTimeout <= 150) {
      directOutcome = { kind: 'retryable', timedOut: true }
      break
    }
    directOutcome = await fetchImageBlobWithTimeout(
      url,
      {
        mode: 'cors',
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy,
      },
      directTimeout,
      options.ctx?.signal,
    )
    if (directOutcome.kind === 'ok') {
      recordHostSuccess(options.ctx, host)
      setLruBlob(
        roleIconBlobCache,
        url,
        directOutcome.blob,
        ROLE_ICON_CACHE_MAX_ENTRIES,
        ASSET_CACHE_TTL_MS,
      )
      void writePersistentAssetBlob(url, directOutcome.blob)
      return { blob: directOutcome.blob, timedOut: false, skipFallbacks: false }
    }
    if (directOutcome.kind === 'fatal' && directOutcome.skipFallbacks) {
      break
    }
    if (directOutcome.kind === 'retryable' && directOutcome.timedOut) {
      break
    }
  }

  const anyTimedOut = proxyTimedOut || Boolean(directOutcome.kind === 'retryable' && directOutcome.timedOut)
  if (anyTimedOut) {
    recordHostTimeout(options.ctx, host)
  }
  return {
    blob: null,
    timedOut: anyTimedOut,
    skipFallbacks: directOutcome.kind === 'fatal' && Boolean(directOutcome.skipFallbacks),
  }
}

/**
 * Fetch an external role icon as a canvas-safe `Blob` via `/api/image-proxy`
 * with exponential-backoff retry, direct-CORS fallback, memory LRU, browser
 * Cache Storage persistence, and in-flight deduplication.
 */
export async function fetchCanvasSafeRoleIconBlob(
  rawUrl: string,
  options: {
    signal?: AbortSignal
    timeoutMs?: number
    maxRetries?: number
    ctx?: AssetLoadContext
  } = {},
): Promise<Blob | null> {
  const url = normalizeExportImageUrl(rawUrl)
  if (!url || !/^https?:\/\//i.test(url) || isSameOriginOrData(url)) {
    return null
  }
  if (options.signal?.aborted) return null

  const cached = getLruBlob(roleIconBlobCache, url)
  if (cached) {
    recordHostSuccess(options.ctx, extractExternalHost(url))
    return cached
  }

  const host = extractExternalHost(url)
  if (
    options.ctx &&
    isHostCircuitOpen(options.ctx.hostTimeouts, host, options.ctx.hostSuccesses)
  ) {
    return null
  }

  let shared = inFlightRoleIconFetches.get(url)
  if (!shared) {
    shared = fetchRoleIconWithRetryInternal(url, {
      timeoutMs: options.timeoutMs ?? PROXY_TIMEOUT_MS,
      maxRetries: options.maxRetries ?? 2,
      ctx: options.ctx,
    })
      .then((res) => res.blob)
      .finally(() => {
        inFlightRoleIconFetches.delete(url)
      })
    inFlightRoleIconFetches.set(url, shared)
  }

  return raceWithAbort(shared, options.signal, null)
}

/** Collect external logo, unique role icon & event attachment URLs used when exporting a match. */
export function collectMatchExportAssetUrls(
  match: Match,
  locale: AppLocale = getCurrentLocale(),
): {
  logoUrl?: string
  roleIconUrls: string[]
  eventImageUrls: string[]
} {
  const doc = buildExportDocument(match, undefined, locale)
  const uniqueRoles = new Map<string, RoleDef>()
  for (const seat of doc.seats) {
    if (seat.role) uniqueRoles.set(seat.role.id, seat.role)
    if (seat.overrideRole) {
      uniqueRoles.set(seat.overrideRole.id, seat.overrideRole)
    }
  }
  for (const role of doc.demonBluffs ?? []) {
    uniqueRoles.set(role.id, role)
  }
  for (const group of doc.awards ?? []) {
    for (const rec of group.recipients) {
      if (rec.role) uniqueRoles.set(rec.role.id, rec.role)
      if (rec.overrideRole) uniqueRoles.set(rec.overrideRole.id, rec.overrideRole)
    }
  }
  const eventImageUrls: string[] = []
  const seenEventImages = new Set<string>()
  for (const phase of doc.phases) {
    for (const event of phase.events) {
      for (const run of event.runs) {
        if (run.kind === 'role') uniqueRoles.set(run.role.id, run.role)
        else if (run.kind === 'player' && run.role) {
          uniqueRoles.set(run.role.id, run.role)
        }
      }
      for (const att of event.images) {
        const normalized = normalizeExportImageUrl(att.dataUrl)
        if (
          /^https?:\/\//i.test(normalized) &&
          !isSameOriginOrData(normalized) &&
          !seenEventImages.has(normalized)
        ) {
          seenEventImages.add(normalized)
          eventImageUrls.push(normalized)
        }
      }
    }
  }

  const roleIconUrls: string[] = []
  const seen = new Set<string>()
  for (const role of uniqueRoles.values()) {
    for (const candidate of collectRoleImageCandidates(role)) {
      if (/^https?:\/\//i.test(candidate) && !isSameOriginOrData(candidate)) {
        if (!seen.has(candidate)) {
          seen.add(candidate)
          roleIconUrls.push(candidate)
        }
        break
      }
    }
  }
  return {
    logoUrl: doc.logoUrl,
    roleIconUrls,
    eventImageUrls,
  }
}

/**
 * Silently pre-warm the match's script logo, remote role icons, and remote event
 * images in idle time with low concurrency so Long-Image Export completes with cached blobs.
 */
export function warmMatchExportAssets(
  match: Match,
  locale: AppLocale = getCurrentLocale(),
): void {
  if (typeof window === 'undefined' || typeof fetch !== 'function') return
  const { logoUrl, roleIconUrls, eventImageUrls } = collectMatchExportAssetUrls(
    match,
    locale,
  )
  if (logoUrl) {
    warmExportLogoCache(logoUrl)
  }
  const combined: string[] = []
  const seen = new Set<string>()
  for (const url of [...roleIconUrls, ...eventImageUrls]) {
    if (seen.has(url)) continue
    seen.add(url)
    if (!getLruBlob(roleIconBlobCache, url) && !inFlightRoleIconFetches.has(url)) {
      combined.push(url)
    }
  }
  if (combined.length === 0) return

  const startWarm = () => {
    void mapWithConcurrency(combined, WARM_FETCH_CONCURRENCY, (url) =>
      fetchCanvasSafeRoleIconBlob(url, { maxRetries: 1 }).catch(() => null),
    )
  }
  const idleWin = window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number
  }
  if (typeof idleWin.requestIdleCallback === 'function') {
    idleWin.requestIdleCallback(startWarm, { timeout: 1500 })
  } else {
    window.setTimeout(startWarm, 150)
  }
}

async function loadLogoCanvasSafeImage(
  rawLogoUrl: string,
  ctx: AssetLoadContext,
): Promise<HTMLImageElement | null> {
  const url = normalizeExportImageUrl(rawLogoUrl)
  if (!url || ctx.signal?.aborted) return null

  if (isSameOriginOrData(url)) {
    const img = await loadHtmlImage(url, {
      timeoutMs: 8000,
      signal: ctx.signal,
    })
    if (!img && !ctx.signal?.aborted) {
      console.warn(
        '[export] script logo failed to load, falling back to script title',
        'local',
      )
    }
    return img
  }

  const blob = await fetchCanvasSafeLogoBlob(url, ctx.signal)
  if (blob && typeof URL?.createObjectURL === 'function') {
    const objectUrl = URL.createObjectURL(blob)
    const img = await loadHtmlImage(objectUrl, {
      timeoutMs: 3000,
      signal: ctx.signal,
    })
    if (img) {
      ctx.objectUrls.push(objectUrl)
      return img
    }
    URL.revokeObjectURL(objectUrl)
    logoBlobCache.delete(url)
  }

  if (!ctx.signal?.aborted) {
    const fallbackImg = await loadCrossOriginImageWithReferrerFallback(
      url,
      LOGO_IMG_FALLBACK_TIMEOUT_MS,
      ctx.signal,
    )
    if (fallbackImg) return fallbackImg
  }

  if (!ctx.signal?.aborted) {
    console.warn(
      '[export] script logo failed to load, falling back to script title',
      extractExternalHost(url) ?? 'local',
    )
  }
  return null
}

function buildImageProxyUrl(externalUrl: string): string {
  const base = import.meta.env.BASE_URL || '/'
  const prefix = base.endsWith('/') ? base : `${base}/`
  return `${prefix}api/image-proxy?url=${encodeURIComponent(externalUrl)}`
}

async function loadCanvasSafeImageUncached(
  url: string,
  ctx: AssetLoadContext,
): Promise<HTMLImageElement | null> {
  const budget = remainingBudgetMs(ctx)
  if (budget <= 150) return null

  // 1. Same-origin / data: / blob: images never taint Canvas 2D.
  if (isSameOriginOrData(url)) {
    if (missingLocalRoleUrls.has(url)) return null
    const img = await loadHtmlImage(url, {
      timeoutMs: Math.min(SAME_ORIGIN_TIMEOUT_MS, budget),
      signal: ctx.signal,
    })
    if (!img && !ctx.signal?.aborted && url.includes('/icons/roles/')) {
      missingLocalRoleUrls.add(url)
    }
    return img
  }

  const host = extractExternalHost(url)
  if (isHostCircuitOpen(ctx.hostTimeouts, host, ctx.hostSuccesses)) {
    return null
  }

  // 2. External http(s) URL: use shared resilient proxy + Cache Storage + retry pipeline.
  if (/^https?:\/\//i.test(url)) {
    const blob = await fetchCanvasSafeRoleIconBlob(url, {
      signal: ctx.signal,
      timeoutMs: PROXY_TIMEOUT_MS,
      maxRetries: 2,
      ctx,
    })
    if (blob && typeof URL?.createObjectURL === 'function') {
      const objectUrl = URL.createObjectURL(blob)
      const decodeTimeout = Math.min(2500, Math.max(500, remainingBudgetMs(ctx)))
      const img = await loadHtmlImage(objectUrl, {
        timeoutMs: decodeTimeout,
        signal: ctx.signal,
      })
      if (img) {
        ctx.objectUrls.push(objectUrl)
        return img
      }
      URL.revokeObjectURL(objectUrl)
      roleIconBlobCache.delete(url)
    }
  }

  if (
    remainingBudgetMs(ctx) <= 600 ||
    isHostCircuitOpen(ctx.hostTimeouts, host, ctx.hostSuccesses)
  ) {
    return null
  }

  // 3. Final fallback: CORS-enabled <img> element (some CDNs accept image
  //    navigation headers that differ from Fetch API requests).
  const fallbackImg = await loadCrossOriginImageWithReferrerFallback(
    url,
    IMG_FALLBACK_TIMEOUT_MS,
    ctx.signal,
    () => remainingBudgetMs(ctx),
  )
  if (fallbackImg) {
    recordHostSuccess(ctx, host)
  }
  return fallbackImg
}

async function loadEventImageAttachment(
  rawUrl: string,
  ctx: AssetLoadContext,
): Promise<HTMLImageElement | null> {
  const url = normalizeExportImageUrl(rawUrl)
  if (!url || ctx.signal?.aborted) return null

  const isDataOrBlob = /^data:/i.test(url) || /^blob:/i.test(url)
  if (isSameOriginOrData(url) && isDataOrBlob) {
    const existing = ctx.urlCache.get(url)
    if (existing) return existing
    const promise = (async (): Promise<HTMLImageElement | null> => {
      const direct = await loadHtmlImage(url, {
        timeoutMs: LOCAL_EVENT_IMAGE_TIMEOUT_MS,
        signal: ctx.signal,
      })
      if (direct || ctx.signal?.aborted) return direct

      if (/^data:/i.test(url) && typeof URL?.createObjectURL === 'function') {
        let blob: Blob | null = null
        try {
          blob = dataUrlToBlob(url)
        } catch {
          blob = null
        }
        if (blob) {
          const objectUrl = URL.createObjectURL(blob)
          const retryImg = await loadHtmlImage(objectUrl, {
            timeoutMs: LOCAL_EVENT_IMAGE_TIMEOUT_MS,
            signal: ctx.signal,
          })
          if (retryImg) {
            ctx.objectUrls.push(objectUrl)
            return retryImg
          }
          URL.revokeObjectURL(objectUrl)
        }
      }
      return null
    })()
    ctx.urlCache.set(url, promise)
    return promise
  }

  return loadCanvasSafeImage(url, ctx)
}

function loadCanvasSafeImage(
  rawUrl: string,
  ctx: AssetLoadContext,
): Promise<HTMLImageElement | null> {
  const url = normalizeExportImageUrl(rawUrl)
  if (!url) return Promise.resolve(null)
  const existing = ctx.urlCache.get(url)
  if (existing) return existing
  const promise = loadCanvasSafeImageUncached(url, ctx)
  ctx.urlCache.set(url, promise)
  return promise
}

async function loadFirstAvailableImage(
  urls: readonly string[],
  ctx: AssetLoadContext,
): Promise<HTMLImageElement | null> {
  for (const url of urls) {
    if (!url || remainingBudgetMs(ctx) <= 150) break
    const loaded = await loadCanvasSafeImage(url, ctx)
    if (loaded) return loaded
  }
  return null
}

async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let nextIndex = 0
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (nextIndex < items.length) {
        const idx = nextIndex++
        results[idx] = await worker(items[idx]!)
      }
    },
  )
  await Promise.all(workers)
  return results
}

async function preloadExportAssets(
  doc: ExportDocument,
  options?: {
    onProgress?: (progress: LongImageExportProgress) => void
    signal?: AbortSignal
    locale?: AppLocale
  },
): Promise<LoadedAssets> {
  const isEn = (options?.locale ?? doc.locale) === 'en'

  const uniqueRoles = new Map<string, RoleDef>()
  for (const seat of doc.seats) {
    if (seat.role) uniqueRoles.set(seat.role.id, seat.role)
    if (seat.overrideRole) {
      uniqueRoles.set(seat.overrideRole.id, seat.overrideRole)
    }
  }
  for (const role of doc.demonBluffs ?? []) {
    uniqueRoles.set(role.id, role)
  }
  for (const group of doc.awards ?? []) {
    for (const rec of group.recipients) {
      if (rec.role) uniqueRoles.set(rec.role.id, rec.role)
      if (rec.overrideRole) uniqueRoles.set(rec.overrideRole.id, rec.overrideRole)
    }
  }
  const collectRunsRoles = (runs: readonly ExportInlineRun[] | undefined) => {
    if (!runs) return
    for (const run of runs) {
      if (run.kind === 'role') uniqueRoles.set(run.role.id, run.role)
      else if (run.kind === 'player' && run.role) {
        uniqueRoles.set(run.role.id, run.role)
      }
    }
  }
  for (const phase of doc.phases) {
    for (const event of phase.events) {
      collectRunsRoles(event.runs)
      if (event.structuredList) {
        collectRunsRoles(event.structuredList.headerRuns)
        for (const row of event.structuredList.rows) {
          collectRunsRoles(row.leftRuns)
          collectRunsRoles(row.connectorRuns)
          collectRunsRoles(row.rightRuns)
        }
        collectRunsRoles(event.structuredList.footerRuns)
      }
    }
  }

  const allAttachments: EventImageAttachment[] = []
  for (const phase of doc.phases) {
    for (const event of phase.events) {
      allAttachments.push(...event.images)
    }
  }

  const rolesList = [...uniqueRoles.values()]
  const expectedRemoteRoles: RoleDef[] = []
  let uncachedRemoteRoleCount = 0
  for (const role of rolesList) {
    const remoteCandidate = collectRoleImageCandidates(role).find(
      (candidate) =>
        /^https?:\/\//i.test(candidate) && !isSameOriginOrData(candidate),
    )
    if (remoteCandidate) {
      expectedRemoteRoles.push(role)
      if (!getLruBlob(roleIconBlobCache, remoteCandidate)) {
        uncachedRemoteRoleCount += 1
      }
    }
  }

  let remoteEventImageCount = 0
  for (const att of allAttachments) {
    const normalized = normalizeExportImageUrl(att.dataUrl)
    if (/^https?:\/\//i.test(normalized) && !isSameOriginOrData(normalized)) {
      remoteEventImageCount += 1
    }
  }

  const dynamicBudgetMs = computePreloadBudgetMs(
    uncachedRemoteRoleCount,
    remoteEventImageCount,
  )
  const ctx: AssetLoadContext = {
    objectUrls: [],
    deadlineAt: Date.now() + dynamicBudgetMs,
    signal: options?.signal,
    urlCache: new Map(),
    hostTimeouts: new Map(),
    hostSuccesses: new Map(),
  }
  const totalTasks =
    2 + (doc.logoUrl ? 1 : 0) + rolesList.length + allAttachments.length
  let completedTasks = 0
  const tickProgress = () => {
    completedTasks += 1
    options?.onProgress?.({
      stage: 'assets',
      loaded: completedTasks,
      total: totalTasks,
      label: isEn
        ? `Loading icons & images (${completedTasks}/${totalTasks})...`
        : `正在加载图标与图片 (${completedTasks}/${totalTasks})…`,
    })
  }
  options?.onProgress?.({
    stage: 'assets',
    loaded: 0,
    total: totalTasks,
    label: isEn
      ? `Loading icons & images (0/${totalTasks})...`
      : `正在加载图标与图片 (0/${totalTasks})…`,
  })

  const [discBg, overrideDiscBg, logoImg, roleEntries, eventImageEntries] =
    await Promise.all([
      loadFirstAvailableImage(ROLE_DISC_CANDIDATES, ctx).finally(tickProgress),
      loadFirstAvailableImage(OVERRIDE_DISC_CANDIDATES, ctx).finally(
        tickProgress,
      ),
      doc.logoUrl
        ? loadLogoCanvasSafeImage(doc.logoUrl, ctx).finally(tickProgress)
        : Promise.resolve(null),
      mapWithConcurrency(rolesList, ASSET_FETCH_CONCURRENCY, async (role) => {
        const candidates = collectRoleImageCandidates(role)
        const img = await loadFirstAvailableImage(candidates, ctx)
        tickProgress()
        return [role.id, img] as const
      }),
      mapWithConcurrency(
        allAttachments,
        ASSET_FETCH_CONCURRENCY,
        async (att) => {
          const img = await loadEventImageAttachment(att.dataUrl, ctx)
          if (!img && !ctx.signal?.aborted) {
            const normalized = normalizeExportImageUrl(att.dataUrl)
            const hostOrKind = /^data:/i.test(normalized)
              ? 'data'
              : /^blob:/i.test(normalized)
                ? 'blob'
                : extractExternalHost(normalized) ?? 'local'
            console.warn('[export] event image failed to load', hostOrKind)
          }
          tickProgress()
          return [att.id, img] as const
        },
      ),
    ])

  return {
    discBg,
    overrideDiscBg,
    logoImg,
    roleIcons: new Map(roleEntries),
    expectedRemoteRoles,
    eventImages: new Map(eventImageEntries),
    objectUrls: ctx.objectUrls,
  }
}

export const preloadExportAssetsForTest = preloadExportAssets

function roundTableHeightForSeats(
  seatCount: number,
  width: number = WIDTH,
  hasSignature = false,
): number {
  const base =
    seatCount === 0
      ? 240
      : seatCount <= 12
        ? 540
        : seatCount <= 15
          ? 580
          : 620
  const scaled = Math.round(base * (width / WIDTH))
  if (!hasSignature) return scaled
  const extra = seatCount === 0 ? 36 : seatCount >= 13 ? 32 : 12
  return scaled + extra
}

function layoutEventImages(
  images: readonly EventImageAttachment[],
  loadedMap: Map<string, HTMLImageElement | null>,
  contentWidth: number,
): { boxes: ImageBox[]; totalHeight: number } {
  if (images.length === 0) return { boxes: [], totalHeight: 0 }

  if (images.length === 1) {
    const att = images[0]!
    const loaded = loadedMap.get(att.id)
    const natW = loaded?.naturalWidth || att.width || 640
    const natH = loaded?.naturalHeight || att.height || 400
    const scale = Math.min(1, contentWidth / natW, IMAGE_SINGLE_MAX_H / natH)
    const w = Math.max(48, Math.round(natW * scale))
    const h = Math.max(48, Math.round(natH * scale))
    return {
      boxes: [{ attachment: att, x: 0, y: 0, width: w, height: h }],
      totalHeight: h,
    }
  }

  const colWidth = Math.floor((contentWidth - IMAGE_GRID_GAP) / 2)
  const boxes: ImageBox[] = []
  let y = 0
  for (let i = 0; i < images.length; i += 2) {
    const row = images.slice(i, i + 2)
    let rowHeight = 0
    const rowSizes = row.map((att) => {
      const loaded = loadedMap.get(att.id)
      const natW = loaded?.naturalWidth || att.width || 400
      const natH = loaded?.naturalHeight || att.height || 300
      const scale = Math.min(1, colWidth / natW, IMAGE_GRID_MAX_H / natH)
      const w = Math.max(48, Math.round(natW * scale))
      const h = Math.max(48, Math.round(natH * scale))
      if (h > rowHeight) rowHeight = h
      return { att, w, h }
    })

    rowSizes.forEach(({ att, w, h }, colIdx) => {
      boxes.push({
        attachment: att,
        x: colIdx * (colWidth + IMAGE_GRID_GAP),
        y,
        width: w,
        height: h,
      })
    })
    y += rowHeight + (i + 2 < images.length ? IMAGE_GRID_GAP : 0)
  }

  return { boxes, totalHeight: y }
}

const WRAP_TOKEN_RE =
  /\n|[ \t]+|[A-Za-z0-9_@#''’()[\]\-]+[.,:;!?]*|./gu

/**
 * Split text into wrap units: ASCII words stay atomic for clean English
 * word-boundary wrapping, while CJK characters remain individually wrappable.
 */
export function tokenizeForWrap(text: string): string[] {
  return text.match(WRAP_TOKEN_RE) ?? []
}

export function wrapRichRuns(
  ctx: CanvasRenderingContext2D,
  runs: readonly ExportInlineRun[],
  maxWidth: number,
  metrics: ExportMetrics = DEFAULT_METRICS,
  palette: ExportPalette = EXPORT_PALETTE,
): WrappedInlineLine[] {
  if (runs.length === 0) return []
  let currentWeight = 400
  ctx.font = `400 ${metrics.bodyFontSize}px ${FONT_STACK}`
  const setBodyFont = (bold?: boolean) => {
    const w = bold ? 500 : 400
    if (w !== currentWeight) {
      currentWeight = w
      ctx.font = `${w} ${metrics.bodyFontSize}px ${FONT_STACK}`
    }
  }

  const inlineShroudW = Math.round(metrics.inlineIconSize * 0.6)
  const lines: WrappedInlineLine[] = []
  let currentPieces: InlinePiece[] = []
  let currentWidth = 0

  const flushLine = () => {
    lines.push({ pieces: mergeTextPieces(currentPieces, ctx, metrics) })
    currentPieces = []
    currentWidth = 0
  }

  const appendChars = (
    raw: string,
    color: string,
    bold?: boolean,
    strikethrough?: boolean,
  ) => {
    for (const ch of raw) {
      const w = ctx.measureText(ch).width
      if (currentPieces.length > 0 && currentWidth + w > maxWidth) {
        flushLine()
      }
      currentPieces.push({
        kind: 'text',
        text: ch,
        color,
        ...(bold ? { bold: true } : {}),
        ...(strikethrough ? { strikethrough: true } : {}),
        width: w,
      })
      currentWidth += w
    }
  }

  const pushTextChunk = (
    text: string,
    color: string,
    bold?: boolean,
    strikethrough?: boolean,
  ) => {
    setBodyFont(bold)
    for (const token of tokenizeForWrap(text)) {
      if (token === '\n') {
        flushLine()
        continue
      }
      const isSpace = /^[ \t]+$/.test(token)
      if (currentPieces.length === 0 && isSpace) {
        continue
      }
      const w = ctx.measureText(token).width
      if (currentPieces.length > 0 && currentWidth + w > maxWidth) {
        flushLine()
        if (isSpace) continue
      }
      if (currentPieces.length === 0 && w > maxWidth && [...token].length > 1) {
        appendChars(token, color, bold, strikethrough)
        continue
      }
      currentPieces.push({
        kind: 'text',
        text: token,
        color,
        ...(bold ? { bold: true } : {}),
        ...(strikethrough ? { strikethrough: true } : {}),
        width: w,
      })
      currentWidth += w
    }
  }

  for (const run of runs) {
    if (run.kind === 'text') {
      if (run.badgeKind) {
        setBodyFont(true)
        const textW = ctx.measureText(run.text).width
        const badgeTotalW = textW + 10
        if (currentPieces.length > 0 && currentWidth + badgeTotalW > maxWidth) {
          flushLine()
        }
        currentPieces.push({
          kind: 'text',
          text: run.text,
          color: run.color,
          bold: true,
          badgeKind: run.badgeKind,
          width: badgeTotalW,
        })
        currentWidth += badgeTotalW
        continue
      }
      pushTextChunk(run.text, run.color, run.bold)
      continue
    }

    setBodyFont(false)
    const deathState: ExportDeathState | undefined =
      run.kind === 'player'
        ? (run.deathState ?? (run.dead ? 'dead' : undefined))
        : undefined
    const isTrueDead = deathState === 'dead'
    const showShroud =
      run.kind === 'player' && Boolean(deathState) && run.showShroud !== false
    const role = run.hideIcon ? undefined : run.role
    if (showShroud || role) {
      const shroudW = showShroud ? inlineShroudW + INLINE_SHROUD_GAP : 0
      const iconW = role ? metrics.inlineIconSize + INLINE_ICON_GAP : 0
      const tokens = tokenizeForWrap(run.label)
      const firstToken = tokens[0] ?? ''
      const firstTokenW = firstToken ? ctx.measureText(firstToken).width : 0
      const glueWholeFirstToken =
        Boolean(firstToken) && shroudW + iconW + firstTokenW <= maxWidth

      if (glueWholeFirstToken) {
        if (
          currentPieces.length > 0 &&
          currentWidth + shroudW + iconW + firstTokenW > maxWidth
        ) {
          flushLine()
        }
        if (showShroud) {
          currentPieces.push({
            kind: 'shroud',
            variant: deathState,
            width: shroudW,
          })
          currentWidth += shroudW
        }
        if (role) {
          currentPieces.push({ kind: 'icon', role, width: iconW })
          currentWidth += iconW
        }
        if (firstToken) {
          currentPieces.push({
            kind: 'text',
            text: firstToken,
            color: run.color,
            ...(isTrueDead ? { strikethrough: true } : {}),
            width: firstTokenW,
          })
          currentWidth += firstTokenW
        }
        if (tokens.length > 1) {
          pushTextChunk(tokens.slice(1).join(''), run.color, false, isTrueDead)
        }
      } else {
        const chars = [...run.label]
        const firstChar = chars[0] ?? ''
        const firstW = firstChar ? ctx.measureText(firstChar).width : 0
        if (
          currentPieces.length > 0 &&
          currentWidth + shroudW + iconW + firstW > maxWidth
        ) {
          flushLine()
        }
        if (showShroud) {
          currentPieces.push({
            kind: 'shroud',
            variant: deathState,
            width: shroudW,
          })
          currentWidth += shroudW
        }
        if (role) {
          currentPieces.push({ kind: 'icon', role, width: iconW })
          currentWidth += iconW
        }
        if (firstChar) {
          currentPieces.push({
            kind: 'text',
            text: firstChar,
            color: run.color,
            ...(isTrueDead ? { strikethrough: true } : {}),
            width: firstW,
          })
          currentWidth += firstW
        }
        if (chars.length > 1) {
          appendChars(chars.slice(1).join(''), run.color, false, isTrueDead)
        }
      }
    } else {
      pushTextChunk(run.label, run.color, false, isTrueDead)
    }

    if (run.kind === 'player') {
      const gainedAbilityTags = run.gainedAbilityTags ?? []
      if (gainedAbilityTags.length > 0) {
        pushTextChunk('【', palette.gainedAbilityBracket, false)
        gainedAbilityTags.forEach((tag, tagIdx) => {
          if (tagIdx > 0) {
            pushTextChunk(' ', palette.gainedAbilityBracket, false)
          }
          pushTextChunk(tag.label, tag.color, true)
        })
        pushTextChunk('】', palette.gainedAbilityBracket, false)
      }

      const tags =
        run.statusTags && run.statusTags.length > 0
          ? run.statusTags
          : (run.statusLabels ?? []).map((label) => ({
              label,
              color: palette.statusBracket,
            }))
      if (tags.length > 0) {
        pushTextChunk('[', palette.statusBracket, false)
        tags.forEach((tag, tagIdx) => {
          if (tagIdx > 0) {
            pushTextChunk(' ', palette.statusBracket, false)
          }
          pushTextChunk(tag.label, tag.color, true)
        })
        pushTextChunk(']', palette.statusBracket, false)
      }
    }
  }

  if (currentPieces.length > 0 || lines.length === 0) {
    lines.push({ pieces: mergeTextPieces(currentPieces, ctx, metrics) })
  }

  return lines
}

function mergeTextPieces(
  pieces: InlinePiece[],
  ctx?: CanvasRenderingContext2D,
  metrics: ExportMetrics = DEFAULT_METRICS,
): InlinePiece[] {
  const out: InlinePiece[] = []
  for (const piece of pieces) {
    const prev = out[out.length - 1]
    if (
      piece.kind === 'text' &&
      prev?.kind === 'text' &&
      !piece.badgeKind &&
      !prev.badgeKind &&
      prev.color === piece.color &&
      Boolean(prev.bold) === Boolean(piece.bold) &&
      Boolean(prev.strikethrough) === Boolean(piece.strikethrough)
    ) {
      prev.text += piece.text
      prev.width += piece.width
      if (ctx) {
        ctx.font = `${prev.bold ? 500 : 400} ${metrics.bodyFontSize}px ${FONT_STACK}`
        const measured = ctx.measureText(prev.text).width
        if (Number.isFinite(measured) && measured > prev.width) {
          prev.width = measured
        }
      }
    } else {
      out.push({ ...piece })
    }
  }
  return out
}

const STRUCTURED_LIST_INDENT_X = 12
const STRUCTURED_LIST_COL_GAP = 12
const STRUCTURED_LIST_ROW_GAP = 3
const STRUCTURED_LIST_SECTION_GAP = 4

function measureInlineRunsSingleLineWidth(
  ctx: CanvasRenderingContext2D,
  runs: readonly ExportInlineRun[],
  metrics: ExportMetrics,
  palette: ExportPalette,
): number {
  if (runs.length === 0) return 0
  const lines = wrapRichRuns(ctx, runs, 100_000, metrics, palette)
  let maxW = 0
  for (const line of lines) {
    const lineW = line.pieces.reduce((sum, piece) => sum + piece.width, 0)
    if (lineW > maxW) maxW = lineW
  }
  return Math.ceil(maxW)
}

/**
 * Measure a structured 3-column list with exact pixel alignment across all rows
 * (left column + connector column + right column) and guard caps so long left
 * labels never crush the right column.
 */
export function measureStructuredList(
  ctx: CanvasRenderingContext2D,
  structured: ExportStructuredList,
  maxWidth: number,
  metrics: ExportMetrics = DEFAULT_METRICS,
  palette: ExportPalette = EXPORT_PALETTE,
  minColumnWidths?: {
    minLeftColWidth?: number
    minConnColWidth?: number
  },
): MeasuredStructuredList {
  const headerLines =
    structured.headerRuns && structured.headerRuns.length > 0
      ? wrapRichRuns(ctx, structured.headerRuns, maxWidth, metrics, palette)
      : []
  const footerLines =
    structured.footerRuns && structured.footerRuns.length > 0
      ? wrapRichRuns(ctx, structured.footerRuns, maxWidth, metrics, palette)
      : []

  const indentX = STRUCTURED_LIST_INDENT_X
  const innerWidth = Math.max(180, maxWidth - indentX)

  let rawMaxLeft = 0
  let rawMaxConn = 0
  for (const row of structured.rows) {
    const lw = measureInlineRunsSingleLineWidth(
      ctx,
      row.leftRuns,
      metrics,
      palette,
    )
    const cw = measureInlineRunsSingleLineWidth(
      ctx,
      row.connectorRuns,
      metrics,
      palette,
    )
    if (lw > rawMaxLeft) rawMaxLeft = lw
    if (cw > rawMaxConn) rawMaxConn = cw
  }

  const maxConnCap = Math.min(Math.round(innerWidth * 0.24), 140)
  const connColWidth = Math.min(
    Math.max(rawMaxConn, minColumnWidths?.minConnColWidth ?? 0),
    maxConnCap,
  )
  const maxLeftCap = Math.max(110, Math.round(innerWidth * 0.48))
  const leftColWidth = Math.min(
    Math.max(rawMaxLeft, minColumnWidths?.minLeftColWidth ?? 0, 24),
    maxLeftCap,
  )
  const leftX = indentX
  const connX = leftX + leftColWidth + STRUCTURED_LIST_COL_GAP
  const rightX =
    connColWidth > 0 ? connX + connColWidth + STRUCTURED_LIST_COL_GAP : connX
  const rightColWidth = Math.max(120, maxWidth - rightX)

  const measuredRows: MeasuredStructuredRow[] = structured.rows.map((row) => {
    const leftLines =
      row.leftRuns.length > 0
        ? wrapRichRuns(ctx, row.leftRuns, leftColWidth + 1, metrics, palette)
        : []
    const connectorLines =
      connColWidth > 0 && row.connectorRuns.length > 0
        ? wrapRichRuns(
            ctx,
            row.connectorRuns,
            Math.max(connColWidth + 1, 24),
            metrics,
            palette,
          )
        : []
    const rightLines =
      row.rightRuns.length > 0
        ? wrapRichRuns(ctx, row.rightRuns, rightColWidth, metrics, palette)
        : []
    const lineCount = Math.max(
      1,
      leftLines.length,
      connectorLines.length,
      rightLines.length,
    )
    return {
      leftLines,
      connectorLines,
      rightLines,
      height: lineCount * metrics.bodyLineHeight,
    }
  })

  const headerHeight = headerLines.length * metrics.bodyLineHeight
  const gapAfterHeader =
    headerHeight > 0 && measuredRows.length > 0
      ? STRUCTURED_LIST_SECTION_GAP
      : 0
  const rowsStartOffsetY = headerHeight + gapAfterHeader
  const rowsHeight = measuredRows.reduce(
    (sum, r, idx) =>
      sum + r.height + (idx < measuredRows.length - 1 ? STRUCTURED_LIST_ROW_GAP : 0),
    0,
  )
  const footerHeight = footerLines.length * metrics.bodyLineHeight
  const gapBeforeFooter =
    rowsHeight > 0 && footerHeight > 0 ? STRUCTURED_LIST_SECTION_GAP : 0
  const totalHeight =
    rowsStartOffsetY + rowsHeight + gapBeforeFooter + footerHeight

  return {
    headerLines,
    rows: measuredRows,
    footerLines,
    indentX,
    leftX,
    connX,
    rightX,
    leftColWidth,
    connColWidth,
    rightColWidth,
    rowsStartOffsetY,
    rowsHeight,
    totalHeight,
  }
}

function measurePhases(
  ctx: CanvasRenderingContext2D,
  doc: ExportDocument,
  assets: LoadedAssets,
  metrics: ExportMetrics,
): MeasuredPhase[] {
  return doc.phases.map((phase) => {
    // Unify column vertical axis across same-kind structured lists within the same phase
    // (e.g. Kazali + Lord of Typhon in Night 1, or Juggler + Alsaahir in Day 1).
    const phaseSharedWidths = new Map<
      ExportStructuredList['kind'],
      { minLeftColWidth: number; minConnColWidth: number }
    >()
    for (const event of phase.events) {
      if (!event.structuredList) continue
      const probe = measureStructuredList(
        ctx,
        event.structuredList,
        metrics.contentWidth,
        metrics,
        doc.palette,
      )
      const prev = phaseSharedWidths.get(event.structuredList.kind)
      if (!prev) {
        phaseSharedWidths.set(event.structuredList.kind, {
          minLeftColWidth: probe.leftColWidth,
          minConnColWidth: probe.connColWidth,
        })
      } else {
        prev.minLeftColWidth = Math.max(prev.minLeftColWidth, probe.leftColWidth)
        prev.minConnColWidth = Math.max(prev.minConnColWidth, probe.connColWidth)
      }
    }

    const measuredEvents: MeasuredEvent[] = phase.events.map((event) => {
      const measuredStructured = event.structuredList
        ? measureStructuredList(
            ctx,
            event.structuredList,
            metrics.contentWidth,
            metrics,
            doc.palette,
            phaseSharedWidths.get(event.structuredList.kind),
          )
        : undefined
      const lines =
        !measuredStructured && event.runs.length > 0
          ? wrapRichRuns(ctx, event.runs, metrics.contentWidth, metrics, doc.palette)
          : []
      const textHeight = measuredStructured
        ? measuredStructured.totalHeight
        : lines.length * metrics.bodyLineHeight
      const { boxes, totalHeight: imagesHeight } = layoutEventImages(
        event.images,
        assets.eventImages,
        metrics.contentWidth,
      )
      const gapBeforeImages =
        textHeight > 0 && imagesHeight > 0 ? IMAGE_TOP_GAP : 0
      const totalHeight = textHeight + gapBeforeImages + imagesHeight
      return {
        event,
        lines,
        ...(measuredStructured ? { measuredStructured } : {}),
        imageBoxes: boxes,
        imagesHeight,
        totalHeight,
      }
    })

    const headerHeight = metrics.phaseTitleSize + metrics.phaseHeaderGap
    let bodyHeight = 0
    if (measuredEvents.length === 0) {
      bodyHeight = metrics.bodyLineHeight
    } else {
      measuredEvents.forEach((me, idx) => {
        bodyHeight += me.totalHeight
        if (idx < measuredEvents.length - 1) bodyHeight += metrics.eventGap
      })
    }

    const height =
      metrics.phasePadTop + headerHeight + bodyHeight + metrics.phasePadBottom
    return { phase, measuredEvents, height }
  })
}

function renderExportDocumentToCanvas(
  doc: ExportDocument,
  assets: LoadedAssets,
  desiredScale = 2,
): HTMLCanvasElement {
  const measureCanvas = document.createElement('canvas')
  const measureCtx = measureCanvas.getContext('2d')
  const isEn = doc.locale === 'en'
  if (!measureCtx) {
    throw new Error(isEn ? 'Canvas is unavailable' : 'Canvas 不可用')
  }

  const metrics = getExportMetrics(doc.style)
  const hasSignature = doc.style.storytellerName.trim().length > 0
  const tableHeight = roundTableHeightForSeats(
    doc.seats.length,
    metrics.width,
    hasSignature,
  )
  const bluffs = doc.demonBluffs ?? []
  const bluffsStripHeight = bluffs.length > 0 ? BLUFFS_STRIP_HEIGHT : 0
  const measuredPhases = measurePhases(measureCtx, doc, assets, metrics)
  const phasesHeight = measuredPhases.reduce((sum, p) => sum + p.height, 0)
  const bodyMinHeight = Math.max(phasesHeight, 80)
  const measuredAwards =
    doc.awards && doc.awards.length > 0
      ? measureAwardsSection(measureCtx, doc.awards, metrics)
      : null
  const awardsHeight = measuredAwards?.totalHeight ?? 0
  const hasFooter =
    doc.style.watermarkMode === 'footer' || doc.style.watermarkMode === 'both'
  const hasTiled =
    doc.style.watermarkMode === 'tiled' || doc.style.watermarkMode === 'both'
  const footerHeight = hasFooter ? FOOTER_HEIGHT : 0
  const totalHeight =
    tableHeight + bluffsStripHeight + bodyMinHeight + awardsHeight + footerHeight

  const scale = computeCanvasScale(metrics.width, totalHeight, desiredScale)

  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(metrics.width * scale)
  canvas.height = Math.ceil(totalHeight * scale)

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error(isEn ? 'Canvas is unavailable' : 'Canvas 不可用')
  }
  ctx.scale(scale, scale)

  // Fill entire background first
  ctx.fillStyle = doc.palette.phaseWhite
  ctx.fillRect(0, 0, metrics.width, totalHeight)

  // 1. Round-table grimoire header (with optional storyteller signature at bottom-right)
  drawRoundTableHeader(ctx, doc, assets, tableHeight, metrics)

  // 1b. Optional Demon Bluffs strip right below round table
  let y = tableHeight
  if (bluffsStripHeight > 0) {
    drawDemonBluffsStrip(ctx, doc, assets, y, bluffsStripHeight, metrics)
    y += bluffsStripHeight
  }

  // 2. Alternating phase bands
  const phasesStartY = y
  for (const mp of measuredPhases) {
    drawPhaseBand(ctx, mp, doc, assets, y, metrics)
    y += mp.height
  }

  // 3. Optional low-opacity tiled watermark across phase bands only
  const watermarkLabel = resolveWatermarkText(
    doc.style.watermarkText,
    doc.locale,
  )
  if (hasTiled) {
    drawTiledWatermark(
      ctx,
      watermarkLabel,
      metrics.width,
      phasesStartY,
      bodyMinHeight,
      doc.palette.tiledWatermark,
    )
  }

  // 3b. Optional grouped Match Awards Honor Roll before footer
  if (measuredAwards && doc.awards && doc.awards.length > 0) {
    drawAwardsSection(
      ctx,
      measuredAwards,
      doc,
      assets,
      tableHeight + bluffsStripHeight + bodyMinHeight,
      metrics,
    )
  }

  // 4. Optional clean bottom footer watermark strip
  if (hasFooter) {
    drawFooterWatermark(
      ctx,
      watermarkLabel,
      metrics.width,
      totalHeight - footerHeight,
      footerHeight,
      doc.palette,
    )
  }

  return canvas
}

function drawRoundTableHeader(
  ctx: CanvasRenderingContext2D,
  doc: ExportDocument,
  assets: LoadedAssets,
  height: number,
  metrics: ExportMetrics,
) {
  const width = metrics.width
  const tableScale = width / WIDTH
  const hasSignature = doc.style.storytellerName.trim().length > 0
  const cx = width / 2
  const cy =
    doc.seats.length === 0
      ? hasSignature
        ? height / 2 - 12
        : height / 2
      : height / 2 -
        Math.round(
          (hasSignature && doc.seats.length >= 13 ? 18 : 10) * tableScale,
        )

  // Subtle dark slate/parchment-charcoal radial vignette
  const bgGrad = ctx.createRadialGradient(
    cx,
    cy,
    30 * tableScale,
    cx,
    cy,
    Math.max(width, height) * 0.7,
  )
  bgGrad.addColorStop(0, doc.palette.tableBgInner)
  bgGrad.addColorStop(1, doc.palette.tableBgOuter)
  ctx.fillStyle = bgGrad
  ctx.fillRect(0, 0, width, height)

  // Draw center script logo OR script name fallback + optional centered script author (`by XXX`)
  const displayAuthor =
    doc.style.showScriptAuthor && doc.scriptAuthor?.trim()
      ? doc.scriptAuthor.trim()
      : ''
  const authorText = displayAuthor ? `by ${displayAuthor}` : ''
  const authorFontSize = Math.round(
    12 * (width === 640 ? 0.92 : width === 960 ? 1.12 : 1),
  )
  const authorGap = Math.round(8 * tableScale)
  const authorMaxW = Math.round(
    (doc.seats.length <= 6 ? 195 : 215) * tableScale,
  )

  if (assets.logoImg) {
    const maxW = (doc.seats.length <= 6 ? 210 : 225) * tableScale
    const maxH =
      (authorText
        ? doc.seats.length <= 6
          ? 112
          : 126
        : doc.seats.length <= 6
          ? 130
          : 145) * tableScale
    const scale = Math.min(
      maxW / assets.logoImg.naturalWidth,
      maxH / assets.logoImg.naturalHeight,
      1,
    )
    const drawW = assets.logoImg.naturalWidth * scale
    const drawH = assets.logoImg.naturalHeight * scale
    const totalH = drawH + (authorText ? authorGap + authorFontSize : 0)
    const logoTop = cy - totalH / 2
    ctx.save()
    ctx.shadowColor = 'rgba(0, 0, 0, 0.55)'
    ctx.shadowBlur = 12
    ctx.shadowOffsetY = 3
    ctx.drawImage(
      assets.logoImg,
      cx - drawW / 2,
      logoTop,
      drawW,
      drawH,
    )
    ctx.restore()
    if (authorText) {
      drawCenterScriptAuthor(
        ctx,
        authorText,
        cx,
        logoTop + drawH + authorGap + authorFontSize / 2,
        authorMaxW,
        authorFontSize,
        doc.palette,
      )
    }
  } else {
    drawCenterScriptTitleFallback(
      ctx,
      doc.scriptName,
      cx,
      cy,
      Math.round(220 * tableScale),
      doc.palette,
      doc.locale,
      authorText
        ? {
            text: authorText,
            fontSize: authorFontSize,
            gap: authorGap,
            maxWidth: authorMaxW,
          }
        : undefined,
    )
  }

  // Draw seats clockwise from 12 o'clock
  const n = doc.seats.length
  if (n > 0) {
    const radius = (n <= 6 ? 172 : n <= 12 ? 202 : 224) * tableScale
    const discDiameter = Math.round(
      (n <= 12 ? 70 : n <= 15 ? 58 : 50) * tableScale,
    )
    const discRadius = discDiameter / 2
    const nameFontSize = Math.round(
      (n <= 12 ? 15 : 13) * (width === 640 ? 0.92 : width === 960 ? 1.1 : 1),
    )

    for (const seat of doc.seats) {
      const sx = cx + radius * Math.cos(seat.angle)
      const sy = cy + radius * Math.sin(seat.angle)

      // Soft drop shadow cast by the circular ornate parchment disc
      ctx.save()
      ctx.shadowColor = 'rgba(0, 0, 0, 0.5)'
      ctx.shadowBlur = 10
      ctx.shadowOffsetY = 4
      ctx.beginPath()
      ctx.arc(sx, sy, discRadius - 1, 0, Math.PI * 2)
      ctx.fillStyle = '#d8c4a0'
      ctx.fill()
      ctx.restore()

      ctx.save()
      ctx.beginPath()
      ctx.arc(sx, sy, discRadius, 0, Math.PI * 2)
      ctx.clip()

      if (assets.discBg) {
        drawTokenDiscBg(
          ctx,
          assets.discBg,
          sx - discRadius,
          sy - discRadius,
          discDiameter,
        )
      } else {
        const discGrad = ctx.createRadialGradient(
          sx - discRadius * 0.2,
          sy - discRadius * 0.2,
          discRadius * 0.1,
          sx,
          sy,
          discRadius,
        )
        discGrad.addColorStop(0, '#f4ebd7')
        discGrad.addColorStop(1, '#cfbc97')
        ctx.fillStyle = discGrad
        ctx.fillRect(
          sx - discRadius,
          sy - discRadius,
          discDiameter,
          discDiameter,
        )
      }

      const roleImg = seat.role ? assets.roleIcons.get(seat.role.id) : null
      if (roleImg) {
        const box = discDiameter * 0.98
        const s = Math.min(
          box / roleImg.naturalWidth,
          box / roleImg.naturalHeight,
        )
        const w = roleImg.naturalWidth * s
        const h = roleImg.naturalHeight * s
        ctx.save()
        ctx.beginPath()
        ctx.arc(sx, sy, discRadius * 0.92, 0, Math.PI * 2)
        ctx.clip()
        ctx.drawImage(roleImg, sx - w / 2, sy - h / 2, w, h)
        ctx.restore()
      } else {
        const label =
          (seat.role
            ? localizeRoleName(seat.role, doc.locale).slice(0, 1)
            : undefined) ?? String(seat.seatIndex + 1)
        ctx.font = `600 ${Math.round(discDiameter * 0.36)}px ${FONT_STACK}`
        ctx.fillStyle = '#3a2f28'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.fillText(label, sx, sy + 1)
      }
      ctx.restore()

      // Optional bottom-right cognitive-override corner medallion badge
      if (seat.overrideRole) {
        const badgeDiameter = Math.max(
          Math.round(24 * tableScale),
          Math.round(discDiameter * 0.55),
        )
        const badgeRadius = badgeDiameter / 2
        const bx = sx + discRadius * 0.6
        const by = sy + discRadius * 0.55

        ctx.save()
        ctx.shadowColor = 'rgba(0, 0, 0, 0.65)'
        ctx.shadowBlur = 7
        ctx.shadowOffsetY = 2
        ctx.beginPath()
        ctx.arc(bx, by, badgeRadius, 0, Math.PI * 2)
        ctx.fillStyle = '#261438'
        ctx.fill()
        ctx.restore()

        ctx.save()
        ctx.beginPath()
        ctx.arc(bx, by, badgeRadius, 0, Math.PI * 2)
        ctx.clip()

        if (assets.overrideDiscBg) {
          drawTokenDiscBg(
            ctx,
            assets.overrideDiscBg,
            bx - badgeRadius,
            by - badgeRadius,
            badgeDiameter,
          )
        } else {
          const grad = ctx.createRadialGradient(
            bx - badgeRadius * 0.2,
            by - badgeRadius * 0.2,
            badgeRadius * 0.1,
            bx,
            by,
            badgeRadius,
          )
          grad.addColorStop(0, '#442462')
          grad.addColorStop(1, '#201030')
          ctx.fillStyle = grad
          ctx.fillRect(
            bx - badgeRadius,
            by - badgeRadius,
            badgeDiameter,
            badgeDiameter,
          )
        }

        const overrideImg = assets.roleIcons.get(seat.overrideRole.id)
        if (overrideImg) {
          const box = badgeDiameter * 0.92
          const s = Math.min(
            box / overrideImg.naturalWidth,
            box / overrideImg.naturalHeight,
          )
          const w = overrideImg.naturalWidth * s
          const h = overrideImg.naturalHeight * s
          ctx.save()
          ctx.beginPath()
          ctx.arc(bx, by, badgeRadius * 0.88, 0, Math.PI * 2)
          ctx.clip()
          ctx.drawImage(overrideImg, bx - w / 2, by - h / 2, w, h)
          ctx.restore()
        } else {
          ctx.font = `600 ${Math.round(badgeDiameter * 0.42)}px ${FONT_STACK}`
          ctx.fillStyle = '#efe4fb'
          ctx.textAlign = 'center'
          ctx.textBaseline = 'middle'
          ctx.fillText(
            seat.overrideRole.name.slice(0, 1) || '?',
            bx,
            by + 0.5,
          )
        }
        ctx.restore()

        ctx.save()
        ctx.beginPath()
        ctx.arc(bx, by, badgeRadius, 0, Math.PI * 2)
        ctx.strokeStyle = 'rgba(22, 11, 36, 0.9)'
        ctx.lineWidth = 1.25
        ctx.stroke()
        ctx.restore()
      }

      // Player nickname below the disc
      ctx.save()
      ctx.font = `500 ${nameFontSize}px ${FONT_STACK}`
      ctx.fillStyle = doc.palette.tableNameText
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      ctx.shadowColor = 'rgba(0, 0, 0, 0.7)'
      ctx.shadowBlur = 4
      ctx.shadowOffsetY = 1
      const displayName = truncateToWidth(
        ctx,
        seat.name,
        Math.round(108 * tableScale),
      )
      ctx.fillText(displayName, sx, sy + discRadius + 7)
      ctx.restore()
    }
  }

  // Bottom-right Storyteller signature in bilingual calligraphic script
  const storytellerName = doc.style.storytellerName.trim()
  if (storytellerName) {
    drawStorytellerSignature(
      ctx,
      storytellerName,
      width,
      height,
      metrics.padX,
      doc.palette,
      doc.locale,
    )
  }
}

function drawStorytellerSignature(
  ctx: CanvasRenderingContext2D,
  name: string,
  width: number,
  height: number,
  padX: number,
  palette: ExportPalette,
  locale: AppLocale = 'zh-CN',
) {
  const rightX = width - Math.round(padX * 0.9)
  const bottomY = height - 13
  const maxNameW = Math.min(260, Math.round(width * 0.38))
  let sigSize = width <= 640 ? 25 : width >= 960 ? 33 : 29

  ctx.save()
  ctx.textAlign = 'right'
  ctx.textBaseline = 'alphabetic'
  while (sigSize > 18) {
    ctx.font = `400 ${sigSize}px ${SIGNATURE_FONT_STACK}`
    if (ctx.measureText(name).width <= maxNameW) break
    sigSize -= 2
  }
  const safeName = truncateToWidth(ctx, name, maxNameW)
  const nameWidth = ctx.measureText(safeName).width

  ctx.font = `500 10px ${FONT_STACK}`
  const labelText = locale === 'en' ? 'Storyteller' : 'Storyteller · 说书人'
  const labelWidth = ctx.measureText(labelText).width
  const ruleWidth = Math.max(labelWidth, Math.min(nameWidth + 10, maxNameW), 88)

  // Signature name
  ctx.font = `400 ${sigSize}px ${SIGNATURE_FONT_STACK}`
  ctx.fillStyle = palette.signatureInk
  ctx.shadowColor = 'rgba(0, 0, 0, 0.78)'
  ctx.shadowBlur = 6
  ctx.shadowOffsetY = 1.5
  ctx.fillText(safeName, rightX, bottomY)

  // Hairline brass rule above the name
  const ruleY = bottomY - Math.round(sigSize * 1.02)
  ctx.shadowColor = 'transparent'
  ctx.shadowBlur = 0
  ctx.beginPath()
  ctx.strokeStyle = palette.signatureRule
  ctx.lineWidth = 1
  ctx.moveTo(rightX - ruleWidth, ruleY)
  ctx.lineTo(rightX, ruleY)
  ctx.stroke()

  // Micro Storyteller label above rule
  ctx.font = `500 10px ${FONT_STACK}`
  ctx.fillStyle = palette.signatureLabel
  ctx.fillText(labelText, rightX, ruleY - 5)
  ctx.restore()
}

function drawCenterScriptAuthor(
  ctx: CanvasRenderingContext2D,
  authorText: string,
  cx: number,
  cy: number,
  maxWidth: number,
  fontSize: number,
  palette: ExportPalette,
) {
  ctx.save()
  ctx.font = `italic 500 ${fontSize}px ${FONT_STACK}`
  ctx.fillStyle = palette.signatureLabel
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.shadowColor = 'rgba(0, 0, 0, 0.72)'
  ctx.shadowBlur = 5
  ctx.shadowOffsetY = 1
  const safeText = truncateToWidth(ctx, authorText, maxWidth)
  ctx.fillText(safeText, cx, cy)
  ctx.restore()
}

function drawCenterScriptTitleFallback(
  ctx: CanvasRenderingContext2D,
  title: string,
  cx: number,
  cy: number,
  maxWidth: number,
  palette: ExportPalette,
  locale: AppLocale = 'zh-CN',
  authorLine?: {
    text: string
    fontSize: number
    gap: number
    maxWidth: number
  },
) {
  const cleanTitle =
    title.trim() || (locale === 'en' ? 'Untitled Script' : '未命名脚本')
  const fontSize = cleanTitle.length <= 6 ? 32 : cleanTitle.length <= 10 ? 26 : 22
  ctx.save()
  ctx.font = `700 ${fontSize}px ${FONT_STACK}`
  ctx.fillStyle = palette.tableLogoFallback
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.shadowColor = 'rgba(0, 0, 0, 0.65)'
  ctx.shadowBlur = 10
  ctx.shadowOffsetY = 2

  const rows = wrapSimpleText(ctx, cleanTitle, maxWidth).slice(0, 3)
  const lh = Math.round(fontSize * 1.32)
  const titleBlockH = Math.max(lh, rows.length * lh)
  const totalH =
    titleBlockH + (authorLine ? authorLine.gap + authorLine.fontSize : 0)
  const firstRowCenterY = cy - totalH / 2 + lh / 2
  rows.forEach((row, idx) => {
    ctx.fillText(row, cx, firstRowCenterY + idx * lh)
  })
  ctx.restore()

  if (authorLine) {
    const authorCenterY =
      firstRowCenterY +
      (rows.length - 1) * lh +
      lh / 2 +
      authorLine.gap +
      authorLine.fontSize / 2
    drawCenterScriptAuthor(
      ctx,
      authorLine.text,
      cx,
      authorCenterY,
      authorLine.maxWidth,
      authorLine.fontSize,
      palette,
    )
  }
}

function drawDemonBluffsStrip(
  ctx: CanvasRenderingContext2D,
  doc: ExportDocument,
  assets: LoadedAssets,
  startY: number,
  height: number,
  metrics: ExportMetrics,
) {
  const bluffs = doc.demonBluffs ?? []
  if (bluffs.length === 0) return

  ctx.save()
  ctx.fillStyle = doc.palette.footerBg
  ctx.fillRect(0, startY, metrics.width, height)

  ctx.strokeStyle = doc.palette.footerBorder
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(0, startY + height - 0.5)
  ctx.lineTo(metrics.width, startY + height - 0.5)
  ctx.stroke()

  const centerY = startY + height / 2
  const label = doc.locale === 'en' ? 'Demon Bluffs' : '恶魔的伪装'
  ctx.font = `600 12px ${FONT_STACK}`
  ctx.fillStyle = doc.palette.mutedText
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'

  let cursorX = metrics.padX
  ctx.fillText(label, cursorX, centerY + 0.5)
  cursorX += Math.ceil(ctx.measureText(label).width) + 14

  const rightLimit = metrics.width - metrics.padX
  const discDiameter = 22
  const discRadius = discDiameter / 2
  const itemGap = 14
  const maxTextWidth = Math.max(
    48,
    Math.floor(
      (rightLimit - cursorX - bluffs.length * (discDiameter + 6 + itemGap)) /
        Math.max(1, bluffs.length),
    ),
  )

  for (const role of bluffs) {
    if (cursorX + discDiameter + 18 > rightLimit) break

    const sx = cursorX + discRadius
    const sy = centerY

    ctx.save()
    ctx.beginPath()
    ctx.arc(sx, sy, discRadius, 0, Math.PI * 2)
    ctx.clip()

    if (assets.discBg) {
      drawTokenDiscBg(
        ctx,
        assets.discBg,
        sx - discRadius,
        sy - discRadius,
        discDiameter,
      )
    } else {
      ctx.fillStyle = '#efe4cc'
      ctx.fillRect(sx - discRadius, sy - discRadius, discDiameter, discDiameter)
    }

    const roleImg = assets.roleIcons.get(role.id)
    if (roleImg) {
      const box = discDiameter * 0.96
      const s = Math.min(
        box / roleImg.naturalWidth,
        box / roleImg.naturalHeight,
      )
      const w = roleImg.naturalWidth * s
      const h = roleImg.naturalHeight * s
      ctx.drawImage(roleImg, sx - w / 2, sy - h / 2, w, h)
    } else {
      const roleInitial = localizeRoleName(role, doc.locale).slice(0, 1)
      ctx.font = `600 ${Math.round(discDiameter * 0.44)}px ${FONT_STACK}`
      ctx.fillStyle = '#3a2f28'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText(roleInitial, sx, sy + 0.5)
    }
    ctx.restore()

    ctx.beginPath()
    ctx.arc(sx, sy, discRadius - 0.5, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(156, 122, 60, 0.45)'
    ctx.lineWidth = 1
    ctx.stroke()

    cursorX += discDiameter + 6
    ctx.font = `500 13px ${FONT_STACK}`
    ctx.fillStyle = doc.palette.bodyText
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    const roleLabel = truncateToWidth(
      ctx,
      localizeRoleName(role, doc.locale),
      maxTextWidth,
    )
    ctx.fillText(roleLabel, cursorX, centerY + 0.5)
    cursorX += Math.ceil(ctx.measureText(roleLabel).width) + itemGap
  }

  ctx.restore()
}

function drawWrappedInlineLine(
  ctx: CanvasRenderingContext2D,
  line: WrappedInlineLine,
  startX: number,
  midY: number,
  assets: LoadedAssets,
  metrics: ExportMetrics,
) {
  let x = startX
  for (const piece of line.pieces) {
    if (piece.kind === 'shroud') {
      drawInlineShroud(ctx, x, midY, metrics.inlineIconSize, piece.variant)
      x += piece.width
    } else if (piece.kind === 'icon') {
      drawInlineRoleIcon(
        ctx,
        piece.role,
        assets,
        x,
        midY,
        metrics.inlineIconSize,
      )
      x += piece.width
    } else if (piece.badgeKind) {
      const padX = 3
      const marginX = 2
      const boxX = x + marginX
      const boxW = Math.max(12, piece.width - marginX * 2)
      const boxH = Math.round(metrics.bodyFontSize * 1.24)
      const boxY = midY - boxH / 2
      ctx.save()
      roundedRectPath(ctx, boxX, boxY, boxW, boxH, 2.5)
      ctx.fillStyle =
        piece.badgeKind === 'proxy'
          ? 'rgba(139, 94, 26, 0.11)'
          : 'rgba(53, 83, 107, 0.09)'
      ctx.fill()
      ctx.strokeStyle =
        piece.badgeKind === 'proxy'
          ? 'rgba(139, 94, 26, 0.45)'
          : 'rgba(53, 83, 107, 0.38)'
      ctx.lineWidth = 1
      ctx.stroke()
      ctx.font = `600 ${Math.max(11, metrics.bodyFontSize - 1)}px ${FONT_STACK}`
      ctx.fillStyle = piece.color
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillText(piece.text, boxX + padX, midY + 0.5)
      ctx.restore()
      x += piece.width
    } else {
      ctx.save()
      ctx.font = `${piece.bold ? 500 : 400} ${metrics.bodyFontSize}px ${FONT_STACK}`
      ctx.fillStyle = piece.color
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillText(piece.text, x, midY)
      if (piece.strikethrough && piece.width > 0) {
        ctx.beginPath()
        ctx.strokeStyle = piece.color
        ctx.lineWidth = 1.4
        const strikeY = Math.round(midY) + 0.5
        ctx.moveTo(x, strikeY)
        ctx.lineTo(x + piece.width, strikeY)
        ctx.stroke()
      }
      ctx.restore()
      x += piece.width
    }
  }
}

function drawPhaseBand(
  ctx: CanvasRenderingContext2D,
  mp: MeasuredPhase,
  doc: ExportDocument,
  assets: LoadedAssets,
  startY: number,
  metrics: ExportMetrics,
) {
  ctx.fillStyle = mp.phase.background
  ctx.fillRect(0, startY, metrics.width, mp.height)

  // Phase header: Chinese title + optional muted English subtitle
  const headerY = startY + metrics.phasePadTop
  ctx.save()
  ctx.textAlign = 'left'
  ctx.textBaseline = 'alphabetic'
  const baselineY = headerY + metrics.phaseTitleSize - 2

  ctx.font = `400 ${metrics.phaseTitleSize}px ${FONT_STACK}`
  ctx.fillStyle = doc.palette.phaseTitle
  ctx.fillText(mp.phase.zhLabel, metrics.padX, baselineY)

  if (doc.style.showPhaseEnLabel && mp.phase.enLabel !== mp.phase.zhLabel) {
    const zhWidth = ctx.measureText(mp.phase.zhLabel).width
    ctx.font = `400 ${metrics.phaseSubtitleSize}px ${FONT_STACK}`
    ctx.fillStyle = doc.palette.phaseSubtitle
    ctx.fillText(mp.phase.enLabel, metrics.padX + zhWidth + 14, baselineY - 1)
  }
  ctx.restore()

  let cursorY = headerY + metrics.phaseTitleSize + metrics.phaseHeaderGap

  if (mp.measuredEvents.length === 0) {
    ctx.save()
    ctx.font = `400 ${metrics.bodyFontSize}px ${FONT_STACK}`
    ctx.fillStyle = doc.palette.mutedText
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    ctx.fillText(
      doc.locale === 'en' ? 'No entries in this phase.' : '本阶段暂无记录。',
      metrics.padX,
      cursorY + metrics.bodyLineHeight / 2,
    )
    ctx.restore()
    return
  }

  for (const me of mp.measuredEvents) {
    const hadText = Boolean(me.measuredStructured || me.lines.length > 0)
    if (me.measuredStructured) {
      const ms = me.measuredStructured
      const blockTopY = cursorY
      for (const line of ms.headerLines) {
        drawWrappedInlineLine(
          ctx,
          line,
          metrics.padX,
          cursorY + metrics.bodyLineHeight / 2,
          assets,
          metrics,
        )
        cursorY += metrics.bodyLineHeight
      }
      if (ms.headerLines.length > 0 && ms.rows.length > 0) {
        cursorY += STRUCTURED_LIST_SECTION_GAP
      }
      if (ms.rows.length > 0) {
        const railTop = blockTopY + ms.rowsStartOffsetY + 2
        const railBottom = blockTopY + ms.rowsStartOffsetY + ms.rowsHeight - 2
        ctx.save()
        ctx.strokeStyle =
          doc.theme === 'parchment'
            ? 'rgba(156, 122, 60, 0.55)'
            : 'rgba(156, 122, 60, 0.45)'
        ctx.lineWidth = 2
        ctx.lineCap = 'round'
        ctx.beginPath()
        ctx.moveTo(metrics.padX + 2, railTop)
        ctx.lineTo(metrics.padX + 2, Math.max(railTop + 4, railBottom))
        ctx.stroke()
        ctx.restore()

        ms.rows.forEach((row, rowIdx) => {
          row.leftLines.forEach((line, lineIdx) => {
            drawWrappedInlineLine(
              ctx,
              line,
              metrics.padX + ms.leftX,
              cursorY + lineIdx * metrics.bodyLineHeight + metrics.bodyLineHeight / 2,
              assets,
              metrics,
            )
          })
          row.connectorLines.forEach((line, lineIdx) => {
            drawWrappedInlineLine(
              ctx,
              line,
              metrics.padX + ms.connX,
              cursorY + lineIdx * metrics.bodyLineHeight + metrics.bodyLineHeight / 2,
              assets,
              metrics,
            )
          })
          row.rightLines.forEach((line, lineIdx) => {
            drawWrappedInlineLine(
              ctx,
              line,
              metrics.padX + ms.rightX,
              cursorY + lineIdx * metrics.bodyLineHeight + metrics.bodyLineHeight / 2,
              assets,
              metrics,
            )
          })
          cursorY += row.height
          if (rowIdx < ms.rows.length - 1) {
            cursorY += STRUCTURED_LIST_ROW_GAP
          }
        })
      }
      if (ms.rows.length > 0 && ms.footerLines.length > 0) {
        cursorY += STRUCTURED_LIST_SECTION_GAP
      }
      for (const line of ms.footerLines) {
        drawWrappedInlineLine(
          ctx,
          line,
          metrics.padX,
          cursorY + metrics.bodyLineHeight / 2,
          assets,
          metrics,
        )
        cursorY += metrics.bodyLineHeight
      }
    } else {
      // Draw rich wrapped text lines
      for (const line of me.lines) {
        drawWrappedInlineLine(
          ctx,
          line,
          metrics.padX,
          cursorY + metrics.bodyLineHeight / 2,
          assets,
          metrics,
        )
        cursorY += metrics.bodyLineHeight
      }
    }

    // Draw attached images synced below the text
    if (me.imageBoxes.length > 0) {
      if (hadText) cursorY += IMAGE_TOP_GAP
      for (const box of me.imageBoxes) {
        const img = assets.eventImages.get(box.attachment.id)
        const bx = metrics.padX + box.x
        const by = cursorY + box.y
        ctx.save()
        roundedRectPath(ctx, bx, by, box.width, box.height, IMAGE_RADIUS)
        ctx.clip()
        if (img) {
          ctx.drawImage(img, bx, by, box.width, box.height)
        } else {
          ctx.fillStyle = '#e5e7eb'
          ctx.fillRect(bx, by, box.width, box.height)
        }
        ctx.restore()

        ctx.save()
        roundedRectPath(ctx, bx, by, box.width, box.height, IMAGE_RADIUS)
        ctx.strokeStyle = doc.palette.imageBorder
        ctx.lineWidth = 1
        ctx.stroke()
        ctx.restore()
      }
      cursorY += me.imagesHeight
    }

    cursorY += metrics.eventGap
  }
}

function drawTiledWatermark(
  ctx: CanvasRenderingContext2D,
  label: string,
  width: number,
  startY: number,
  regionHeight: number,
  color: string,
) {
  if (!label || regionHeight <= 0) return
  ctx.save()
  ctx.beginPath()
  ctx.rect(0, startY, width, regionHeight)
  ctx.clip()

  ctx.font = `500 15px ${FONT_STACK}`
  ctx.fillStyle = color
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  const textW = Math.max(120, ctx.measureText(label).width)
  const stepX = Math.max(240, Math.round(textW + 110))
  const stepY = 165
  const angle = (-24 * Math.PI) / 180

  let rowIdx = 0
  for (let y = startY - 60; y <= startY + regionHeight + 120; y += stepY) {
    const offsetX = rowIdx % 2 === 1 ? stepX / 2 : 0
    for (let x = -stepX + offsetX; x <= width + stepX; x += stepX) {
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate(angle)
      ctx.fillText(label, 0, 0)
      ctx.restore()
    }
    rowIdx += 1
  }
  ctx.restore()
}

type MeasuredAwardGroup = {
  group: GroupedMatchAward
  descLines: string[]
  recipientLines: Array<{
    recipient: GroupedMatchAward['recipients'][number]
    noteLines: string[]
    height: number
  }>
  height: number
}

type MeasuredAwardsSection = {
  groups: MeasuredAwardGroup[]
  totalHeight: number
}

function wrapPlainTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  const clean = text.trim()
  if (!clean) return []
  const out: string[] = []
  let line = ''
  for (const ch of clean) {
    const candidate = line + ch
    if (line && ctx.measureText(candidate).width > maxWidth) {
      out.push(line)
      line = ch
    } else {
      line = candidate
    }
  }
  if (line) out.push(line)
  return out
}

function measureAwardsSection(
  ctx: CanvasRenderingContext2D,
  awards: readonly GroupedMatchAward[],
  metrics: ExportMetrics,
): MeasuredAwardsSection {
  const cardWidth = metrics.contentWidth - 28
  const groups: MeasuredAwardGroup[] = []
  let innerHeight = 0

  for (let i = 0; i < awards.length; i += 1) {
    const group = awards[i]!
    ctx.font = `400 11px ${FONT_STACK}`
    const descLines = group.description
      ? wrapPlainTextLines(ctx, group.description, cardWidth - 18)
      : []
    const recipientLines = group.recipients.map((recipient) => {
      const noteText = recipient.note ? `— ${recipient.note}` : ''
      const noteLines = noteText
        ? wrapPlainTextLines(ctx, noteText, cardWidth - 46)
        : []
      const height = 22 + noteLines.length * 15
      return { recipient, noteLines, height }
    })
    const headerH = 20 + descLines.length * 15
    const recH = recipientLines.reduce((sum, r) => sum + r.height, 0)
    const height = 10 + headerH + 4 + recH + 8
    groups.push({ group, descLines, recipientLines, height })
    innerHeight += height + (i < awards.length - 1 ? 8 : 0)
  }

  const totalHeight = 16 + 24 + 8 + innerHeight + 16
  return { groups, totalHeight }
}

function drawAwardVectorIconCanvas(
  ctx: CanvasRenderingContext2D,
  icon: GroupedMatchAward['icon'],
  x: number,
  y: number,
  size: number,
  color: string,
) {
  if (typeof Path2D === 'undefined') return
  const paths = AWARD_ICON_PATHS[normalizeAwardIcon(icon)]
  const scale = size / 16
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(scale, scale)
  ctx.strokeStyle = color
  ctx.lineWidth = 1.4
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  for (const d of paths) {
    ctx.stroke(new Path2D(d))
  }
  ctx.restore()
}

function drawAwardsSection(
  ctx: CanvasRenderingContext2D,
  measured: MeasuredAwardsSection,
  doc: ExportDocument,
  assets: LoadedAssets,
  startY: number,
  metrics: ExportMetrics,
) {
  const { palette } = doc
  const isEn = doc.locale === 'en'
  ctx.save()
  ctx.fillStyle = palette.phaseWhite
  ctx.fillRect(0, startY, metrics.width, measured.totalHeight)

  ctx.strokeStyle = palette.footerBorder
  ctx.lineWidth = 1
  ctx.beginPath()
  ctx.moveTo(metrics.padX, startY + 0.5)
  ctx.lineTo(metrics.width - metrics.padX, startY + 0.5)
  ctx.stroke()

  let y = startY + 16
  drawAwardVectorIconCanvas(ctx, 'medal', metrics.padX, y + 2, 14, palette.fabledGold)
  ctx.font = `600 13px ${FONT_STACK}`
  ctx.fillStyle = palette.phaseTitle
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  const heading = isEn ? 'Match Awards' : '本局成就'
  ctx.fillText(heading, metrics.padX + 20, y + 2)
  y += 24 + 8

  for (const mg of measured.groups) {
    const tone = AWARD_TONE_PALETTE[mg.group.tone]
    ctx.fillStyle = doc.theme === 'parchment' ? '#efe7d6' : '#f7f8fa'
    ctx.fillRect(metrics.padX, y, metrics.contentWidth, mg.height)
    ctx.strokeStyle = palette.footerBorder
    ctx.lineWidth = 1
    ctx.strokeRect(metrics.padX + 0.5, y + 0.5, metrics.contentWidth - 1, mg.height - 1)
    ctx.fillStyle = tone.bar
    ctx.fillRect(metrics.padX, y, 3, mg.height)

    let innerY = y + 10
    drawAwardVectorIconCanvas(ctx, mg.group.icon, metrics.padX + 12, innerY, 14, tone.ink)
    ctx.font = `600 12px ${FONT_STACK}`
    ctx.fillStyle = tone.ink
    ctx.fillText(mg.group.name, metrics.padX + 31, innerY + 1)
    innerY += 20

    ctx.font = `400 11px ${FONT_STACK}`
    ctx.fillStyle = palette.mutedText
    for (const line of mg.descLines) {
      ctx.fillText(line, metrics.padX + 12, innerY)
      innerY += 15
    }
    innerY += 4

    for (const rl of mg.recipientLines) {
      const rec = rl.recipient
      const iconRole = rec.role ?? rec.overrideRole
      let rx = metrics.padX + 12
      if (iconRole) {
        drawInlineRoleIcon(ctx, iconRole, assets, rx, innerY + 9, 16)
        rx += 21
      }
      ctx.font = `600 12px ${FONT_STACK}`
      ctx.fillStyle = palette.bodyText
      const nameStr = `${rec.seatNumber}. ${rec.playerName}`
      ctx.fillText(nameStr, rx, innerY + 2)
      if (rec.role) {
        rx += ctx.measureText(nameStr).width + 5
        ctx.font = `400 11px ${FONT_STACK}`
        ctx.fillStyle = palette.mutedText
        ctx.fillText(`(${rec.role.name})`, rx, innerY + 3)
      }
      innerY += 22
      ctx.font = `400 11px ${FONT_STACK}`
      ctx.fillStyle = palette.mutedText
      for (const noteLine of rl.noteLines) {
        ctx.fillText(noteLine, metrics.padX + 33, innerY)
        innerY += 15
      }
    }
    y += mg.height + 8
  }
  ctx.restore()
}

function drawFooterWatermark(
  ctx: CanvasRenderingContext2D,
  label: string,
  width: number,
  startY: number,
  footerHeight: number,
  palette: ExportPalette,
) {
  ctx.save()
  ctx.fillStyle = palette.footerBg
  ctx.fillRect(0, startY, width, footerHeight)

  ctx.beginPath()
  ctx.strokeStyle = palette.footerBorder
  ctx.lineWidth = 1
  ctx.moveTo(0, startY + 0.5)
  ctx.lineTo(width, startY + 0.5)
  ctx.stroke()

  ctx.font = `400 12px ${FONT_STACK}`
  ctx.fillStyle = palette.footerText
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, width / 2, startY + footerHeight / 2)
  ctx.restore()
}

function drawInlineRoleIcon(
  ctx: CanvasRenderingContext2D,
  role: RoleDef,
  assets: LoadedAssets,
  x: number,
  midY: number,
  size: number,
) {
  const topY = midY - size / 2
  const roleImg = assets.roleIcons.get(role.id)

  if (roleImg) {
    const s = Math.min(size / roleImg.naturalWidth, size / roleImg.naturalHeight)
    const w = roleImg.naturalWidth * s
    const h = roleImg.naturalHeight * s
    ctx.drawImage(roleImg, x + (size - w) / 2, topY + (size - h) / 2, w, h)
    return
  }

  // Fallback mini parchment disc with role monogram
  const r = size / 2
  const cx = x + r
  ctx.save()
  ctx.beginPath()
  ctx.arc(cx, midY, r, 0, Math.PI * 2)
  ctx.clip()
  if (assets.discBg) {
    drawTokenDiscBg(ctx, assets.discBg, x, topY, size)
  } else {
    ctx.fillStyle = '#e8dcc4'
    ctx.fillRect(x, topY, size, size)
  }
  ctx.font = `600 10px ${FONT_STACK}`
  ctx.fillStyle = '#3a2f28'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(role.name.slice(0, 1) || '?', cx, midY + 0.5)
  ctx.restore()
}

/**
 * Draw the pure-vector Gothic swallowtail death shroud inline before a player's
 * role icon, supporting 3 death states:
 * - `'dead'`: solid charcoal shroud (true dead)
 * - `'fake-dead'`: hollow dashed amber-slate shroud (alive in grimoire, dead in square)
 * - `'living-corpse'`: inverted burgundy-plum shroud with cross filigree (dead in grimoire, alive in square)
 */
function drawInlineShroud(
  ctx: CanvasRenderingContext2D,
  x: number,
  midY: number,
  iconSize: number,
  variant: ExportDeathState = 'dead',
) {
  const shroudW = Math.round(iconSize * 0.6)
  const shroudH = Math.round(iconSize * 0.85)
  ctx.save()
  ctx.translate(x, midY - shroudH / 2)
  ctx.scale(shroudW / 36, shroudH / 52)
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'

  if (variant === 'fake-dead') {
    ctx.setLineDash([4.2, 2.8])
    ctx.beginPath()
    ctx.moveTo(3, 1.5)
    ctx.lineTo(33, 1.5)
    ctx.lineTo(34, 11)
    ctx.lineTo(2, 11)
    ctx.closePath()
    ctx.fillStyle = 'rgba(139, 94, 26, 0.14)'
    ctx.fill()
    ctx.strokeStyle = '#7c5a2a'
    ctx.lineWidth = 2.2
    ctx.stroke()

    ctx.beginPath()
    ctx.moveTo(2.5, 11)
    ctx.lineTo(33.5, 11)
    ctx.lineTo(33.5, 49.5)
    ctx.lineTo(18, 37.8)
    ctx.lineTo(2.5, 49.5)
    ctx.closePath()
    ctx.fillStyle = 'rgba(246, 241, 229, 0.45)'
    ctx.fill()
    ctx.strokeStyle = '#7c5a2a'
    ctx.lineWidth = 2.4
    ctx.stroke()

    ctx.beginPath()
    ctx.arc(18, 24.5, 5, 0, Math.PI * 2)
    ctx.strokeStyle = '#8B5E1A'
    ctx.lineWidth = 2
    ctx.stroke()
    ctx.restore()
    return
  }

  if (variant === 'living-corpse') {
    ctx.beginPath()
    ctx.moveTo(3, 1.5)
    ctx.lineTo(33, 1.5)
    ctx.lineTo(34, 11)
    ctx.lineTo(2, 11)
    ctx.closePath()
    ctx.fillStyle = '#6b2147'
    ctx.fill()
    ctx.strokeStyle = '#4a102b'
    ctx.lineWidth = 1.6
    ctx.stroke()

    ctx.beginPath()
    ctx.moveTo(2.5, 11)
    ctx.lineTo(33.5, 11)
    ctx.lineTo(33.5, 49.5)
    ctx.lineTo(18, 37.8)
    ctx.lineTo(2.5, 49.5)
    ctx.closePath()
    ctx.fillStyle = '#4c1d3d'
    ctx.fill()
    ctx.strokeStyle = '#8e2236'
    ctx.lineWidth = 1.8
    ctx.stroke()

    ctx.beginPath()
    ctx.moveTo(11, 20.5)
    ctx.lineTo(25, 31.5)
    ctx.moveTo(25, 20.5)
    ctx.lineTo(11, 31.5)
    ctx.strokeStyle = 'rgba(243, 212, 227, 0.9)'
    ctx.lineWidth = 2.4
    ctx.stroke()
    ctx.restore()
    return
  }

  // Default: true dead solid shroud
  // Top folded header band
  ctx.beginPath()
  ctx.moveTo(3, 1.5)
  ctx.lineTo(33, 1.5)
  ctx.lineTo(34, 11)
  ctx.lineTo(2, 11)
  ctx.closePath()
  ctx.fillStyle = '#444246'
  ctx.fill()
  ctx.strokeStyle = '#151417'
  ctx.lineWidth = 1.6
  ctx.stroke()

  // Top subtle highlight line
  ctx.beginPath()
  ctx.moveTo(4.5, 4)
  ctx.lineTo(31.5, 4)
  ctx.strokeStyle = 'rgba(109, 105, 111, 0.7)'
  ctx.lineWidth = 1.1
  ctx.stroke()

  // Draped swallowtail body
  ctx.beginPath()
  ctx.moveTo(2.5, 11)
  ctx.lineTo(33.5, 11)
  ctx.lineTo(33.5, 49.5)
  ctx.lineTo(18, 37.8)
  ctx.lineTo(2.5, 49.5)
  ctx.closePath()
  ctx.fillStyle = '#1b191d'
  ctx.fill()
  ctx.strokeStyle = '#0e0d10'
  ctx.lineWidth = 1.6
  ctx.stroke()

  // Engraved Gothic filigree accents
  ctx.beginPath()
  ctx.moveTo(8.5, 16)
  ctx.quadraticCurveTo(18, 14.5, 27.5, 16.5)
  ctx.strokeStyle = 'rgba(141, 137, 146, 0.85)'
  ctx.lineWidth = 2
  ctx.stroke()

  ctx.beginPath()
  ctx.arc(18, 25.5, 6.2, 0.25 * Math.PI, 1.75 * Math.PI)
  ctx.strokeStyle = 'rgba(141, 137, 146, 0.8)'
  ctx.lineWidth = 2
  ctx.stroke()

  ctx.beginPath()
  ctx.moveTo(8, 32)
  ctx.lineTo(13, 39)
  ctx.moveTo(28, 32)
  ctx.lineTo(23, 39)
  ctx.strokeStyle = 'rgba(120, 116, 125, 0.7)'
  ctx.lineWidth = 1.6
  ctx.stroke()

  ctx.restore()
}

/**
 * Draw the Townsquare token disc full-bleed inside the circular clip.
 */
function drawTokenDiscBg(
  ctx: CanvasRenderingContext2D,
  discImg: HTMLImageElement,
  dx: number,
  dy: number,
  diameter: number,
) {
  ctx.drawImage(discImg, dx, dy, diameter, diameter)
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

function truncateToWidth(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string {
  if (ctx.measureText(text).width <= maxWidth) return text
  const chars = [...text]
  let acc = ''
  for (const ch of chars) {
    if (ctx.measureText(`${acc}${ch}…`).width > maxWidth) {
      return `${acc}…`
    }
    acc += ch
  }
  return text
}

function wrapSimpleText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): string[] {
  if (ctx.measureText(text).width <= maxWidth) return [text]
  const rows: string[] = []
  let current = ''
  for (const token of tokenizeForWrap(text)) {
    if (token === '\n') {
      if (current) rows.push(current)
      current = ''
      continue
    }
    const isSpace = /^[ \t]+$/.test(token)
    if (!current && isSpace) continue
    if (current && ctx.measureText(current + token).width > maxWidth) {
      rows.push(current)
      current = isSpace ? '' : token
    } else if (!current && ctx.measureText(token).width > maxWidth && [...token].length > 1) {
      for (const ch of token) {
        if (current && ctx.measureText(current + ch).width > maxWidth) {
          rows.push(current)
          current = ch
        } else {
          current += ch
        }
      }
    } else {
      current += token
    }
  }
  if (current) rows.push(current)
  return rows.length > 0 ? rows : [text]
}

function dataUrlToBlob(dataUrl: string): Blob | null {
  const commaIdx = dataUrl.indexOf(',')
  if (commaIdx <= 0) return null
  const header = dataUrl.slice(0, commaIdx)
  const base64 = dataUrl.slice(commaIdx + 1)
  const mimeMatch = header.match(/^data:([^;]+);base64$/i)
  if (!mimeMatch) return null
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new Blob([bytes], { type: mimeMatch[1] || 'image/png' })
}

function tryDataUrlFallback(canvas: HTMLCanvasElement): Blob | null {
  try {
    const dataUrl = canvas.toDataURL('image/png')
    if (!dataUrl || dataUrl === 'data:,') return null
    return dataUrlToBlob(dataUrl)
  } catch {
    return null
  }
}

function canvasToPngBlob(
  canvas: HTMLCanvasElement,
  signal?: AbortSignal,
  locale: AppLocale = 'zh-CN',
): Promise<Blob> {
  const isEn = locale === 'en'
  const canceledMsg = isEn ? 'Export canceled' : '已取消长图导出'
  if (signal?.aborted) {
    return Promise.reject(new Error(canceledMsg))
  }

  return new Promise((resolve, reject) => {
    let settled = false
    const onAbort = () => finishReject(new Error(canceledMsg))
    const cleanup = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
    const finishResolve = (blob: Blob) => {
      if (settled) return
      settled = true
      cleanup()
      resolve(blob)
    }
    const finishReject = (err: Error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(err)
    }

    const timer = setTimeout(() => {
      const fallback = tryDataUrlFallback(canvas)
      if (fallback) {
        finishResolve(fallback)
      } else {
        finishReject(
          new Error(
            isEn
              ? 'PNG encoding timed out (too many logs or images); please retry or export per phase'
              : '长图编码超时（记录或附图较多），请重试或分阶段导出',
          ),
        )
      }
    }, CANVAS_ENCODE_TIMEOUT_MS)

    signal?.addEventListener('abort', onAbort, { once: true })

    try {
      if (typeof canvas.toBlob !== 'function') {
        const fallback = tryDataUrlFallback(canvas)
        if (fallback) finishResolve(fallback)
        else {
          finishReject(
            new Error(
              isEn
                ? 'Export failed: Canvas export is not supported in this browser'
                : '长图导出失败：当前浏览器不支持画布导出',
            ),
          )
        }
        return
      }
      canvas.toBlob((blob) => {
        if (blob) {
          finishResolve(blob)
          return
        }
        const fallback = tryDataUrlFallback(canvas)
        if (fallback) {
          finishResolve(fallback)
        } else {
          finishReject(
            new Error(
              isEn
                ? 'Export failed: unable to generate image'
                : '长图导出失败：无法生成图片',
            ),
          )
        }
      }, 'image/png')
    } catch (e) {
      const fallbackMsg = isEn
        ? 'Export failed: Canvas could not be exported'
        : '长图导出失败：画布无法导出'
      const message = e instanceof Error ? e.message : fallbackMsg
      finishReject(
        new Error(
          message.includes('Tainted') || message.includes('tainted')
            ? isEn
              ? 'Export failed: Canvas was tainted by cross-origin assets; please refresh and retry'
              : '长图导出失败：画布被跨域资源污染，请刷新后重试'
            : isEn
              ? `Export failed: ${message}`
              : `长图导出失败：${message}`,
        ),
      )
    }
  })
}

export const htmlLongImageExporter = new HtmlLongImageExporter()

/** @deprecated alias kept for scaffold naming */
export const stubLongImageExporter = htmlLongImageExporter
export const StubLongImageExporter = HtmlLongImageExporter
