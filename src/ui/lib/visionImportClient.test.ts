import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  chunkSlicesForVision,
  extractVisionApiErrorMessage,
  isQuotaExhaustedMessage,
  parseRetryAfterSeconds,
  recognizeReplayImages,
  testVisionConnection,
  VisionClientError,
} from './visionImportClient'
import {
  isLikelyOverseasVisionEndpoint,
  VISION_PROVIDER_PRESETS,
  type VisionImportConfig,
} from './visionImportConfig'
import type { ImageSlice } from '@/lib/longImageSlicer'

const BASE_CONFIG: VisionImportConfig = {
  presetId: 'gemini',
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  model: 'gemini-helium',
  apiKey: 'AIzaTestKey123456',
  useServerProxy: false,
  requestIntervalSec: 0,
}

function makeSlice(index: number, dataUrlSize: number): ImageSlice {
  return {
    index,
    total: 1,
    width: 1080,
    height: 1800,
    startY: 0,
    endY: 1800,
    dataUrl: `data:image/jpeg;base64,${'a'.repeat(dataUrlSize)}`,
    blob: new Blob([]),
    filename: `slice-${index}.jpg`,
    sizeBytes: dataUrlSize,
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('visionImportConfig', () => {
  it('defaults Gemini preset to gemini-helium and marks overseas providers', () => {
    const gemini = VISION_PROVIDER_PRESETS.find((p) => p.id === 'gemini')
    const openai = VISION_PROVIDER_PRESETS.find((p) => p.id === 'openai')
    const dashscope = VISION_PROVIDER_PRESETS.find((p) => p.id === 'dashscope')

    expect(gemini?.defaultModel).toBe('gemini-helium')
    expect(gemini?.overseas).toBe(true)
    expect(openai?.overseas).toBe(true)
    expect(dashscope?.overseas).toBeUndefined()
  })

  it('detects overseas endpoints by preset or hostname', () => {
    expect(isLikelyOverseasVisionEndpoint('gemini', '')).toBe(true)
    expect(isLikelyOverseasVisionEndpoint('openai', '')).toBe(true)
    expect(
      isLikelyOverseasVisionEndpoint(
        'custom',
        'https://generativelanguage.googleapis.com/v1beta/openai',
      ),
    ).toBe(true)
    expect(
      isLikelyOverseasVisionEndpoint('custom', 'https://api.openai.com/v1'),
    ).toBe(true)
    expect(
      isLikelyOverseasVisionEndpoint(
        'dashscope',
        'https://dashscope.aliyuncs.com/compatible-mode/v1',
      ),
    ).toBe(false)
    expect(isLikelyOverseasVisionEndpoint('custom', 'not-a-url')).toBe(false)
  })
})

describe('extractVisionApiErrorMessage', () => {
  it('parses Google Gemini array-wrapped JSON errors', () => {
    const body = JSON.stringify([
      {
        error: {
          code: 404,
          message: 'models/gemini-2.5-flash is not found',
          status: 'NOT_FOUND',
        },
      },
    ])
    expect(extractVisionApiErrorMessage(body)).toBe(
      'models/gemini-2.5-flash is not found',
    )
  })

  it('parses OpenAI object errors and proxy string errors', () => {
    expect(
      extractVisionApiErrorMessage(
        JSON.stringify({ error: { message: 'Invalid API key' } }),
      ),
    ).toBe('Invalid API key')
    expect(
      extractVisionApiErrorMessage(
        JSON.stringify({ error: 'Failed to reach upstream vision API' }),
      ),
    ).toBe('Failed to reach upstream vision API')
    expect(
      extractVisionApiErrorMessage(JSON.stringify([{ message: 'Top-level error' }])),
    ).toBe('Top-level error')
  })

  it('handles plain-text errors and ignores HTML error pages', () => {
    expect(extractVisionApiErrorMessage('  Gateway timeout\nplease retry  ')).toBe(
      'Gateway timeout please retry',
    )
    expect(extractVisionApiErrorMessage('<!doctype html><html>502</html>')).toBe('')
    expect(extractVisionApiErrorMessage('   ')).toBe('')
  })
})

describe('testVisionConnection', () => {
  it('omits max_tokens and temperature so thinking models do not return empty content', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: 'OK' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    const reply = await testVisionConnection(BASE_CONFIG)
    expect(reply).toBe('OK')
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const call = fetchMock.mock.calls[0] as unknown as [string, RequestInit]
    const payload = JSON.parse(String(call[1].body)) as Record<string, unknown>
    expect(payload.model).toBe('gemini-helium')
    expect('max_tokens' in payload).toBe(false)
    expect('temperature' in payload).toBe(false)
  })

  it('supports array content parts and surfaces length truncation clearly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: [{ text: 'O' }, { text: 'K' }] } }],
          }),
          { status: 200 },
        ),
      ),
    )
    expect(await testVisionConnection(BASE_CONFIG)).toBe('OK')

    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            choices: [{ finish_reason: 'length', message: { content: '' } }],
          }),
          { status: 200 },
        ),
      ),
    )
    await expect(testVisionConnection(BASE_CONFIG)).rejects.toMatchObject({
      code: 'empty-response',
      message:
        'Vision model returned empty content (response truncated by token limit)',
    } satisfies Partial<VisionClientError>)
  })

  it('surfaces Google array-wrapped HTTP error details', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify([
            {
              error: {
                code: 400,
                message: 'Please pass a valid API key',
                status: 'INVALID_ARGUMENT',
              },
            },
          ]),
          { status: 400, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )
    await expect(testVisionConnection(BASE_CONFIG)).rejects.toMatchObject({
      code: 'http-error',
      status: 400,
      message: 'HTTP 400: Please pass a valid API key',
    } satisfies Partial<VisionClientError>)
  })
})

describe('batching, rate-limit backoff & quota circuit breaker', () => {
  it('chunks slices by both count cap and byte budget', () => {
    const small = [0, 1, 2, 3, 4, 5].map((i) => makeSlice(i, 100_000))
    const byCount = chunkSlicesForVision(small, 4, 2_500_000)
    expect(byCount.map((b) => b.length)).toEqual([4, 2])

    const large = [0, 1, 2].map((i) => makeSlice(i, 1_400_000))
    const bySize = chunkSlicesForVision(large, 4, 2_500_000)
    expect(bySize.map((b) => b.length)).toEqual([1, 1, 1])
  })

  it('parses Retry-After headers and provider retry messages', () => {
    expect(parseRetryAfterSeconds('12', '')).toBe(12)
    expect(parseRetryAfterSeconds(null, 'Please retry in 18.4s.')).toBe(19)
    expect(parseRetryAfterSeconds('999', '')).toBe(65)
    expect(parseRetryAfterSeconds(null, 'no delay')).toBeUndefined()
  })

  it('recognizes hard quota exhaustion error messages', () => {
    expect(
      isQuotaExhaustedMessage(429, 'You exceeded your current quota, please check your plan and billing details.'),
    ).toBe(true)
    expect(isQuotaExhaustedMessage(429, 'Rate limit reached, retry in 2s')).toBe(false)
    expect(isQuotaExhaustedMessage(400, 'exceeded your current quota')).toBe(false)
  })

  it('retries 429 rate limits and auto-assembles unknown scripts in auto mode', async () => {
    vi.useFakeTimers()
    let calls = 0
    const fetchMock = vi.fn(async () => {
      calls += 1
      if (calls === 1) {
        return new Response(
          JSON.stringify([{ error: { message: 'Please retry in 1s.' } }]),
          { status: 429, headers: { 'Content-Type': 'application/json' } },
        )
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  schema: 'botc-replay-import/v1',
                  scriptName: '未知华灯混局',
                  title: '测试自动组装',
                  players: [
                    { seat: 1, name: '甲', role: '店小二' },
                    { seat: 2, name: '乙', role: '大西瓜', roleFaction: 'demon' },
                  ],
                  phases: [{ kind: 'night', index: 1, label: '第 1 夜', events: ['甲(店小二) 醒来。'] }],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    const promise = recognizeReplayImages({
      slices: [makeSlice(0, 1000)],
      script: null,
      config: BASE_CONFIG,
      locale: 'zh-CN',
    })
    await vi.runAllTimersAsync()
    const result = await promise
    vi.useRealTimers()

    expect(calls).toBe(2)
    expect(result.resolvedScript.source).toBe('auto-assembled')
    expect(result.resolvedScript.officialRoleCount).toBe(1)
    expect(result.resolvedScript.customRoleCount).toBe(1)
    expect(result.draft.players[0]?.roleId).toBe('dianxiaoer')
  })

  it('raises quota-exhausted on hard limit: 0 without wasting retries', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify([{ error: { message: 'Quota exceeded for metric, limit: 0' } }]),
        { status: 429, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      recognizeReplayImages({
        slices: [makeSlice(0, 1000)],
        script: null,
        config: BASE_CONFIG,
      }),
    ).rejects.toMatchObject({ code: 'quota-exhausted', status: 429 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('retries once with stricter JSON instruction when the model emits invalid JSON', async () => {
    let calls = 0
    const fetchMock = vi.fn(async () => {
      calls += 1
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  calls === 1
                    ? 'Sorry, I cannot comply with that format.'
                    : JSON.stringify({
                        schema: 'botc-replay-import/v1',
                        scriptName: '重试成功局',
                        players: [{ seat: 1, name: '甲', role: '占卜师' }],
                        phases: [],
                      }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      )
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await recognizeReplayImages({
      slices: [makeSlice(0, 1000)],
      script: null,
      config: BASE_CONFIG,
    })
    expect(calls).toBe(2)
    expect(result.draft.title).toBe('重试成功局')
  })
})
