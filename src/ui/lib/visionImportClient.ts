import type { SavedCustomScript, ScriptSnapshot } from '@/domain'
import type { AppLocale } from '@/i18n'
import type { ImageSlice } from '@/lib/longImageSlicer'
import {
  extractJsonPayloadFromAiText,
  mergeContinuationReplayDraft,
  parseRawReplayForScript,
  recomputeDraftIssues,
  type ImportedReplayDraft,
} from '@/lib/replayImportParser'
import {
  buildContinuationSlicePrompt,
  buildReplayImportPrompt,
} from '@/lib/replayImportPrompt'
import {
  computeScriptMismatchSummary,
  resolveScriptForRawReplay,
  type ResolvedImportScript,
} from '@/lib/replayImportScriptResolver'
import {
  resolveChatCompletionsUrl,
  type VisionImportConfig,
} from './visionImportConfig'

const MAX_SLICES_PER_BATCH = 4
const MAX_BATCH_DATA_BYTES = 2_500_000
const REQUEST_TIMEOUT_MS = 90_000
const MAX_RETRY_ATTEMPTS = 2

export type VisionClientErrorCode =
  | 'missing-config'
  | 'cors-blocked'
  | 'http-error'
  | 'rate-limited'
  | 'quota-exhausted'
  | 'timeout'
  | 'empty-response'
  | 'parse-error'
  | 'network-error'
  | 'aborted'

export interface VisionWaitInfo {
  reason: 'rate-limit' | 'retry' | 'pacing'
  waitSec: number
  attempt?: number
  maxAttempts?: number
}

export class VisionClientError extends Error {
  readonly code: VisionClientErrorCode
  readonly status?: number
  readonly retryAfterSec?: number
  constructor(
    code: VisionClientErrorCode,
    message: string,
    status?: number,
    retryAfterSec?: number,
  ) {
    super(message)
    this.name = 'VisionClientError'
    this.code = code
    this.status = status
    this.retryAfterSec = retryAfterSec
  }
}

/** Group image slices into compact batches capped by both count and payload size. */
export function chunkSlicesForVision(
  slices: readonly ImageSlice[],
  maxPerBatch = MAX_SLICES_PER_BATCH,
  maxBatchBytes = MAX_BATCH_DATA_BYTES,
): ImageSlice[][] {
  if (slices.length === 0) return []
  const batches: ImageSlice[][] = []
  let current: ImageSlice[] = []
  let currentBytes = 0

  for (const slice of slices) {
    const estBytes = slice.dataUrl.length || slice.sizeBytes * 1.34
    if (
      current.length > 0 &&
      (current.length >= maxPerBatch || currentBytes + estBytes > maxBatchBytes)
    ) {
      batches.push(current)
      current = []
      currentBytes = 0
    }
    current.push(slice)
    currentBytes += estBytes
  }
  if (current.length > 0) batches.push(current)
  return batches
}

/** Parse a Retry-After header or provider message like "Please retry in 18.4s". */
export function parseRetryAfterSeconds(
  headerValue: string | null,
  errorMessage: string,
): number | undefined {
  if (headerValue) {
    const trimmed = headerValue.trim()
    const asNum = Number(trimmed)
    if (Number.isFinite(asNum) && asNum > 0) {
      return Math.min(65, Math.ceil(asNum))
    }
    const asDate = Date.parse(trimmed)
    if (Number.isFinite(asDate)) {
      const diffSec = Math.ceil((asDate - Date.now()) / 1000)
      if (diffSec > 0) return Math.min(65, diffSec)
    }
  }
  const msgMatch = errorMessage.match(
    /retry(?:\s+after|\s+in)?\s+([0-9]+(?:\.[0-9]+)?)\s*(?:s|sec|seconds?)\b/i,
  )
  if (msgMatch) {
    const sec = Number(msgMatch[1])
    if (Number.isFinite(sec) && sec > 0) {
      return Math.min(65, Math.ceil(sec))
    }
  }
  return undefined
}

/** Detect exhausted daily/billing quota errors where further blind retries are wasteful. */
export function isQuotaExhaustedMessage(
  status: number,
  message: string,
): boolean {
  if (status !== 429 && status !== 402) return false
  const lower = message.toLowerCase()
  return (
    lower.includes('exceeded your current quota') ||
    lower.includes('insufficient_quota') ||
    lower.includes('billing details') ||
    lower.includes('quota exceeded') ||
    lower.includes('limit: 0') ||
    lower.includes('per day') ||
    lower.includes('daily limit') ||
    lower.includes('resource_exhausted')
  )
}

/** Abort-aware countdown sleep emitting remaining seconds each tick. */
export async function sleepWithCountdown(
  totalSeconds: number,
  signal: AbortSignal | undefined,
  onTick?: (remainingSec: number) => void,
): Promise<void> {
  const whole = Math.max(0, Math.ceil(totalSeconds))
  if (whole === 0) return
  for (let remaining = whole; remaining > 0; remaining--) {
    if (signal?.aborted) {
      throw new VisionClientError('aborted', 'Request cancelled')
    }
    onTick?.(remaining)
    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort)
        resolve()
      }, 1000)
      const onAbort = () => {
        clearTimeout(timer)
        reject(new VisionClientError('aborted', 'Request cancelled'))
      }
      signal?.addEventListener('abort', onAbort, { once: true })
    })
  }
}

/** Check whether the current deployment provides the stateless `/api/vision-proxy` relay. */
export async function probeVisionProxyAvailable(): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 3000)
  try {
    const res = await fetch('/api/vision-proxy', {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    })
    if (!res.ok) return false
    const ct = res.headers.get('content-type') || ''
    if (!ct.includes('application/json')) return false
    const data = (await res.json()) as { available?: boolean }
    return data.available === true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Extract a concise human-readable error message from OpenAI-compatible or
 * Google Gemini array-wrapped JSON error responses.
 */
export function extractVisionApiErrorMessage(rawText: string): string {
  const trimmed = rawText.trim()
  if (!trimmed) return ''
  try {
    const parsed = JSON.parse(trimmed) as unknown
    const candidate = Array.isArray(parsed) ? parsed[0] : parsed
    if (candidate && typeof candidate === 'object') {
      const record = candidate as {
        error?: string | { message?: string }
        message?: string
      }
      const msg =
        typeof record.error === 'string'
          ? record.error
          : typeof record.error?.message === 'string'
            ? record.error.message
            : typeof record.message === 'string'
              ? record.message
              : ''
      if (msg.trim()) return msg.trim().slice(0, 180)
    }
    return ''
  } catch {
    if (trimmed.startsWith('<')) return ''
    return trimmed.replace(/\s+/g, ' ').slice(0, 180)
  }
}

async function callChatCompletion(
  config: VisionImportConfig,
  body: Record<string, unknown>,
  signal?: AbortSignal,
  timeoutMs = REQUEST_TIMEOUT_MS,
): Promise<string> {
  const endpointUrl = resolveChatCompletionsUrl(config.baseUrl)
  const apiKey = config.apiKey.trim()
  const model = config.model.trim()
  if (!endpointUrl || !apiKey || !model) {
    throw new VisionClientError(
      'missing-config',
      'Please fill in Base URL, Model, and API Key',
    )
  }

  const reqController = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    reqController.abort()
  }, timeoutMs)
  const onExternalAbort = () => reqController.abort()
  signal?.addEventListener('abort', onExternalAbort, { once: true })

  let res: Response
  try {
    if (signal?.aborted) {
      throw new VisionClientError('aborted', 'Request cancelled')
    }
    if (config.useServerProxy) {
      res = await fetch('/api/vision-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpointUrl, apiKey, body }),
        signal: reqController.signal,
      })
    } else {
      res = await fetch(endpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: reqController.signal,
      })
    }
  } catch (err) {
    if (err instanceof VisionClientError) throw err
    if (err instanceof Error && err.name === 'AbortError') {
      if (timedOut) {
        throw new VisionClientError(
          'timeout',
          `Vision API request timed out after ${Math.round(timeoutMs / 1000)}s`,
        )
      }
      throw new VisionClientError('aborted', 'Request cancelled')
    }
    if (!config.useServerProxy && err instanceof TypeError) {
      throw new VisionClientError(
        'cors-blocked',
        'Direct browser request failed (CORS block or unreachable network). For domestic APIs try enabling the relay; for overseas APIs (Gemini/OpenAI) keep relay off and check your local proxy.',
      )
    }
    throw new VisionClientError('network-error', 'Network error while calling vision API')
  } finally {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onExternalAbort)
  }

  const rawText = await res.text()
  if (!res.ok) {
    const msg = extractVisionApiErrorMessage(rawText)
    const detail = msg ? `HTTP ${res.status}: ${msg}` : `HTTP ${res.status}`
    if (res.status === 429 || res.status === 402) {
      const retryAfterSec = parseRetryAfterSeconds(res.headers.get('retry-after'), msg)
      const isHardQuota =
        res.status === 402 ||
        (msg.toLowerCase().includes('limit: 0') && !retryAfterSec) ||
        (msg.toLowerCase().includes('insufficient_quota') && !retryAfterSec)
      throw new VisionClientError(
        isHardQuota ? 'quota-exhausted' : 'rate-limited',
        detail,
        res.status,
        retryAfterSec,
      )
    }
    throw new VisionClientError('http-error', detail, res.status)
  }

  let finishReason: string | undefined
  try {
    const parsed = JSON.parse(rawText) as {
      choices?: Array<{
        finish_reason?: string
        message?: { content?: string | Array<{ text?: string }> }
      }>
    }
    finishReason = parsed.choices?.[0]?.finish_reason
    const content = parsed.choices?.[0]?.message?.content
    if (typeof content === 'string' && content.trim()) {
      return content
    }
    if (Array.isArray(content)) {
      const joined = content
        .map((part) => (typeof part?.text === 'string' ? part.text : ''))
        .join('')
        .trim()
      if (joined) return joined
    }
  } catch {
    throw new VisionClientError('parse-error', 'Upstream API returned non-JSON response')
  }
  if (finishReason === 'length') {
    throw new VisionClientError(
      'empty-response',
      'Vision model returned empty content (response truncated by token limit)',
    )
  }
  throw new VisionClientError('empty-response', 'Vision model returned empty content')
}

async function callChatCompletionWithRetry(
  config: VisionImportConfig,
  body: Record<string, unknown>,
  options?: {
    signal?: AbortSignal
    maxRetries?: number
    onWait?: (info: VisionWaitInfo) => void
  },
): Promise<string> {
  const maxRetries = options?.maxRetries ?? MAX_RETRY_ATTEMPTS
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await callChatCompletion(config, body, options?.signal)
    } catch (err) {
      if (!(err instanceof VisionClientError)) throw err
      if (err.code === 'aborted' || err.code === 'missing-config' || err.code === 'quota-exhausted') {
        throw err
      }

      const isRateLimit = err.code === 'rate-limited'
      const isTransientHttp =
        err.code === 'http-error' &&
        (err.status === 500 || err.status === 502 || err.status === 503 || err.status === 504)
      const isTransientNet = err.code === 'network-error' || err.code === 'timeout'

      if (!isRateLimit && !isTransientHttp && !isTransientNet) {
        throw err
      }

      if (attempt >= maxRetries) {
        if (isRateLimit && isQuotaExhaustedMessage(err.status ?? 429, err.message)) {
          throw new VisionClientError('quota-exhausted', err.message, err.status, err.retryAfterSec)
        }
        throw err
      }

      const waitSec = isRateLimit
        ? err.retryAfterSec ?? (attempt === 0 ? 10 : 25)
        : attempt === 0
          ? 3
          : 8

      await sleepWithCountdown(waitSec, options?.signal, (remaining) => {
        options?.onWait?.({
          reason: isRateLimit ? 'rate-limit' : 'retry',
          waitSec: remaining,
          attempt: attempt + 1,
          maxAttempts: maxRetries,
        })
      })
    }
  }
  throw new VisionClientError('network-error', 'Vision request exhausted retries')
}

/** Lightweight connectivity test against the configured OpenAI-compatible model. */
export async function testVisionConnection(
  config: VisionImportConfig,
  signal?: AbortSignal,
): Promise<string> {
  return callChatCompletion(
    config,
    {
      model: config.model.trim(),
      messages: [{ role: 'user', content: 'Reply with exactly: OK' }],
    },
    signal,
  )
}

export interface RecognizeProgress {
  batchIndex: number
  batchTotal: number
  sliceStart: number
  sliceEnd: number
  sliceTotal: number
}

export interface RecognizeReplayResult {
  draft: ImportedReplayDraft
  resolvedScript: ResolvedImportScript
}

/**
 * Send one game's image slices (chunked by count & payload size with automatic retry/backoff)
 * to the configured BYOK vision model and resolve its script (fixed or auto-assembled).
 */
export async function recognizeReplayImages(input: {
  slices: readonly ImageSlice[]
  script: ScriptSnapshot | null
  savedScript?: SavedCustomScript
  customScripts?: readonly SavedCustomScript[]
  knownScriptNames?: readonly string[]
  config: VisionImportConfig
  locale?: AppLocale
  defaultTitle?: string
  idPrefix?: string
  signal?: AbortSignal
  onProgress?: (progress: RecognizeProgress) => void
  onWait?: (info: VisionWaitInfo) => void
}): Promise<RecognizeReplayResult> {
  const {
    slices,
    script,
    savedScript,
    customScripts = [],
    knownScriptNames,
    config,
    locale = 'zh-CN',
    signal,
    onProgress,
    onWait,
  } = input
  if (slices.length === 0) {
    throw new VisionClientError('missing-config', 'No image slices provided')
  }

  const batches = chunkSlicesForVision(slices)
  const batchTotal = batches.length
  let sliceCursor = 0
  let mergedDraft: ImportedReplayDraft | null = null
  let resolvedScript: ResolvedImportScript | null = null

  for (let b = 0; b < batchTotal; b++) {
    const batch = batches[b]!
    const start = sliceCursor
    sliceCursor += batch.length
    onProgress?.({
      batchIndex: b + 1,
      batchTotal,
      sliceStart: start + 1,
      sliceEnd: sliceCursor,
      sliceTotal: slices.length,
    })

    const activeScriptForPrompt = resolvedScript?.snapshot ?? script
    const promptText =
      b === 0 || !mergedDraft
        ? buildReplayImportPrompt(script, {
            locale,
            multiGame: false,
            sliceCount: slices.length,
            mode: script ? 'fixed-script' : 'auto-script',
            knownScriptNames,
          })
        : buildContinuationSlicePrompt(
            activeScriptForPrompt,
            {
              playersSummary: mergedDraft.players
                .map((p) => {
                  const r = p.roleId
                    ? activeScriptForPrompt?.roles.find((sr) => sr.id === p.roleId)?.name ?? p.roleId
                    : p.rawRoleText ?? ''
                  return `${p.seatIndex + 1}.${p.name}${r ? `(${r})` : ''}`
                })
                .join('、'),
              lastPhaseLabel:
                mergedDraft.phases[mergedDraft.phases.length - 1]?.label ?? '准备阶段',
              tailEvents: (
                mergedDraft.phases[mergedDraft.phases.length - 1]?.events ?? []
              )
                .slice(-4)
                .map((e) => e.rawText),
            },
            locale,
          )

    const contentParts: Array<Record<string, unknown>> = [
      { type: 'text', text: promptText },
      ...batch.map((slice) => ({
        type: 'image_url',
        image_url: { url: slice.dataUrl },
      })),
    ]

    let extracted = null
    for (let parseAttempt = 0; parseAttempt < 2; parseAttempt++) {
      const attemptPrompt =
        parseAttempt === 0
          ? contentParts
          : [
              {
                type: 'text',
                text: `${promptText}\n\n${
                  locale === 'en'
                    ? 'IMPORTANT: Your previous response was not valid JSON. Return ONLY a complete, valid JSON object matching botc-replay-import/v1.'
                    : '重要：上一次返回不是合法 JSON。请仅输出完整且合法的 JSON 对象（botc-replay-import/v1），不要输出任何额外说明。'
                }`,
              },
              ...batch.map((slice) => ({
                type: 'image_url',
                image_url: { url: slice.dataUrl },
              })),
            ]

      const rawAiText = await callChatCompletionWithRetry(
        config,
        {
          model: config.model.trim(),
          temperature: 0.1,
          messages: [{ role: 'user', content: attemptPrompt }],
        },
        { signal, onWait },
      )
      const parsedJson = extractJsonPayloadFromAiText(rawAiText)
      if (parsedJson.ok && parsedJson.items.length > 0) {
        extracted = parsedJson.items[0]!
        break
      }
      if (parseAttempt === 1) {
        throw new VisionClientError(
          'parse-error',
          parsedJson.ok ? 'No replay object returned' : parsedJson.error,
        )
      }
    }

    const rawReplay = extracted!
    if (b === 0 || !mergedDraft || !resolvedScript) {
      resolvedScript = resolveScriptForRawReplay({
        raw: rawReplay,
        customScripts,
        locale,
        ...(script ? { forcedScript: { snapshot: script, savedScript } } : {}),
      })
      mergedDraft = parseRawReplayForScript(rawReplay, resolvedScript.snapshot, {
        defaultTitle: input.defaultTitle,
        idPrefix: input.idPrefix,
      })
    } else {
      const batchDraft = parseRawReplayForScript(rawReplay, resolvedScript.snapshot, {
        defaultTitle: input.defaultTitle,
        idPrefix: `${input.idPrefix ?? 'imp'}-b${b + 1}`,
      })
      mergedDraft = mergeContinuationReplayDraft(mergedDraft, batchDraft)
      if (
        !script &&
        mergedDraft.rawReplay &&
        (resolvedScript.source === 'auto-assembled' ||
          computeScriptMismatchSummary(mergedDraft).ratio >= 0.4)
      ) {
        // Re-resolve in case later slices revealed more roles or fixed an early wrong script guess
        resolvedScript = resolveScriptForRawReplay({
          raw: mergedDraft.rawReplay,
          customScripts,
          locale,
        })
        mergedDraft = parseRawReplayForScript(mergedDraft.rawReplay, resolvedScript.snapshot, {
          defaultTitle: input.defaultTitle,
          idPrefix: input.idPrefix,
        })
      } else {
        mergedDraft = recomputeDraftIssues(mergedDraft, resolvedScript.snapshot, {
          renormalizeEvents: true,
        })
      }
    }
  }

  return { draft: mergedDraft!, resolvedScript: resolvedScript! }
}
