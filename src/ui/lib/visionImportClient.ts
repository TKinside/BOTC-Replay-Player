import type { ScriptSnapshot } from '@/domain'
import type { AppLocale } from '@/i18n'
import type { ImageSlice } from '@/lib/longImageSlicer'
import {
  mergeContinuationReplayDraft,
  parseImportedReplaysForScript,
  recomputeDraftIssues,
  type ImportedReplayDraft,
} from '@/lib/replayImportParser'
import {
  buildContinuationSlicePrompt,
  buildReplayImportPrompt,
} from '@/lib/replayImportPrompt'
import {
  resolveChatCompletionsUrl,
  type VisionImportConfig,
} from './visionImportConfig'

const MAX_SLICES_PER_BATCH = 6

export type VisionClientErrorCode =
  | 'missing-config'
  | 'cors-blocked'
  | 'http-error'
  | 'empty-response'
  | 'parse-error'
  | 'network-error'
  | 'aborted'

export class VisionClientError extends Error {
  readonly code: VisionClientErrorCode
  readonly status?: number
  constructor(code: VisionClientErrorCode, message: string, status?: number) {
    super(message)
    this.name = 'VisionClientError'
    this.code = code
    this.status = status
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

  let res: Response
  try {
    if (config.useServerProxy) {
      res = await fetch('/api/vision-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpointUrl, apiKey, body }),
        signal,
      })
    } else {
      res = await fetch(endpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal,
      })
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new VisionClientError('aborted', 'Request cancelled')
    }
    if (!config.useServerProxy && err instanceof TypeError) {
      throw new VisionClientError(
        'cors-blocked',
        'Direct browser request failed (CORS block or unreachable network). For domestic APIs try enabling the relay; for overseas APIs (Gemini/OpenAI) keep relay off and check your local proxy.',
      )
    }
    throw new VisionClientError('network-error', 'Network error while calling vision API')
  }

  const rawText = await res.text()
  if (!res.ok) {
    const msg = extractVisionApiErrorMessage(rawText)
    const detail = msg ? `HTTP ${res.status}: ${msg}` : `HTTP ${res.status}`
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

/**
 * Send one game's image slices (automatically chunked into batches of <= 6 slices)
 * to the configured BYOK vision model and merge continuation results cleanly.
 */
export async function recognizeReplayImages(input: {
  slices: readonly ImageSlice[]
  script: ScriptSnapshot
  config: VisionImportConfig
  locale?: AppLocale
  defaultTitle?: string
  idPrefix?: string
  signal?: AbortSignal
  onProgress?: (progress: RecognizeProgress) => void
}): Promise<ImportedReplayDraft> {
  const { slices, script, config, locale = 'zh-CN', signal, onProgress } = input
  if (slices.length === 0) {
    throw new VisionClientError('missing-config', 'No image slices provided')
  }

  const batchTotal = Math.ceil(slices.length / MAX_SLICES_PER_BATCH)
  let mergedDraft: ImportedReplayDraft | null = null

  for (let b = 0; b < batchTotal; b++) {
    const start = b * MAX_SLICES_PER_BATCH
    const batch = slices.slice(start, start + MAX_SLICES_PER_BATCH)
    onProgress?.({
      batchIndex: b + 1,
      batchTotal,
      sliceStart: start + 1,
      sliceEnd: start + batch.length,
      sliceTotal: slices.length,
    })

    const promptText =
      b === 0 || !mergedDraft
        ? buildReplayImportPrompt(script, {
            locale,
            multiGame: false,
            sliceCount: slices.length,
          })
        : buildContinuationSlicePrompt(
            script,
            {
              playersSummary: mergedDraft.players
                .map((p) => {
                  const r = p.roleId
                    ? script.roles.find((sr) => sr.id === p.roleId)?.name ?? p.roleId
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

    const rawAiText = await callChatCompletion(
      config,
      {
        model: config.model.trim(),
        temperature: 0.1,
        messages: [{ role: 'user', content: contentParts }],
      },
      signal,
    )

    const parsed = parseImportedReplaysForScript(rawAiText, script, {
      defaultTitle: input.defaultTitle,
      idPrefix: input.idPrefix,
    })
    if (!parsed.ok || parsed.drafts.length === 0) {
      throw new VisionClientError(
        'parse-error',
        parsed.ok ? 'No replay object returned' : parsed.error,
      )
    }

    const batchDraft = parsed.drafts[0]!
    mergedDraft = mergedDraft
      ? recomputeDraftIssues(
          mergeContinuationReplayDraft(mergedDraft, batchDraft),
          script,
          { renormalizeEvents: true },
        )
      : batchDraft
  }

  return mergedDraft!
}
