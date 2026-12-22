import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  extractVisionApiErrorMessage,
  testVisionConnection,
  VisionClientError,
} from './visionImportClient'
import {
  isLikelyOverseasVisionEndpoint,
  VISION_PROVIDER_PRESETS,
  type VisionImportConfig,
} from './visionImportConfig'

const BASE_CONFIG: VisionImportConfig = {
  presetId: 'gemini',
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  model: 'gemini-helium',
  apiKey: 'AIzaTestKey123456',
  useServerProxy: false,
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
