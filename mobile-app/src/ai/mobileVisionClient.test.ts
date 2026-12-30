import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_VISION_IMPORT_CONFIG,
  buildMatchFromImportDraft,
  type SavedCustomScript,
  type VisionImportConfig,
} from '../core/sharedEngine';
import { createMemorySecureStore } from '../storage/mobileSecureStore';
import { buildMobileBackupBundle } from '../storage/mobileBackup';
import {
  MOBILE_VISION_CONFIG_SECRET_KEY,
  MobileVisionError,
  clearMobileVisionApiKey,
  extractReplayFromImages,
  extractVisionErrorMessage,
  loadMobileVisionConfig,
  parseReplayFromPastedJson,
  saveMobileVisionConfig,
  testMobileVisionConnection,
} from './mobileVisionClient';

const GEMINI_CONFIG: VisionImportConfig = {
  presetId: 'gemini',
  baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
  model: 'gemini-helium',
  apiKey: 'AIza-secret-test-key',
  useServerProxy: false,
  requestIntervalSec: 4,
};

const DASHSCOPE_PROXY_CONFIG: VisionImportConfig = {
  presetId: 'dashscope',
  baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  model: 'qwen-vl-max-latest',
  apiKey: 'sk-dashscope-secret',
  useServerProxy: true,
  requestIntervalSec: 0,
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('mobileVisionClient', () => {
  it('parses both OpenAI object errors and Google Gemini array-wrapped errors with fallback', () => {
    expect(
      extractVisionErrorMessage(
        { error: { message: 'Invalid API key provided' } },
        'fallback',
      ),
    ).toBe('Invalid API key provided');

    expect(
      extractVisionErrorMessage(
        [
          {
            error: {
              code: 404,
              message: 'models/gemini-2.5-flash is not found',
              status: 'NOT_FOUND',
            },
          },
        ],
        'fallback',
      ),
    ).toBe('models/gemini-2.5-flash is not found');

    expect(
      extractVisionErrorMessage(
        JSON.stringify([{ error: { message: 'Quota temporarily exceeded' } }]),
        'fallback',
      ),
    ).toBe('Quota temporarily exceeded');

    expect(
      extractVisionErrorMessage('<!doctype html><html>502</html>', 'HTTP 502'),
    ).toBe('HTTP 502');
    expect(extractVisionErrorMessage(null, 'unknown error')).toBe(
      'unknown error',
    );
  });

  it('omits max_tokens and temperature in thinking-model probe and supports both direct HTTPS and server relay', async () => {
    const directFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: 'OK' } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const directReply = await testMobileVisionConnection(
      GEMINI_CONFIG,
      undefined,
      undefined,
      { fetchImpl: directFetch as unknown as typeof fetch },
    );
    expect(directReply).toBe('OK');
    expect(directFetch).toHaveBeenCalledTimes(1);

    const [directUrl, directInit] = directFetch.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(directUrl).toBe(
      'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    );
    const directPayload = JSON.parse(String(directInit.body)) as Record<
      string,
      unknown
    >;
    expect(directPayload.model).toBe('gemini-helium');
    expect('max_tokens' in directPayload).toBe(false);
    expect('temperature' in directPayload).toBe(false);

    const proxyFetch = vi.fn(async () =>
      new Response(
        JSON.stringify({
          choices: [{ message: { content: [{ text: 'O' }, { text: 'K' }] } }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const proxyReply = await testMobileVisionConnection(
      DASHSCOPE_PROXY_CONFIG,
      'https://botc-replayer.top/',
      'user-session-token-99',
      { fetchImpl: proxyFetch as unknown as typeof fetch },
    );
    expect(proxyReply).toBe('OK');
    const [proxyUrl, proxyInit] = proxyFetch.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(proxyUrl).toBe('https://botc-replayer.top/api/vision-proxy');
    const proxyHeaders = proxyInit.headers as Record<string, string>;
    expect(proxyHeaders['X-Botc-Client']).toBe('mobile-app');
    expect(proxyHeaders.Authorization).toBe('Bearer user-session-token-99');

    const relayEnvelope = JSON.parse(String(proxyInit.body)) as {
      endpointUrl: string;
      apiKey: string;
      body: Record<string, unknown>;
    };
    expect(relayEnvelope.endpointUrl).toBe(
      'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions',
    );
    expect(relayEnvelope.apiKey).toBe('sk-dashscope-secret');
    expect('max_tokens' in relayEnvelope.body).toBe(false);
    expect('temperature' in relayEnvelope.body).toBe(false);
  });

  it('retries once after 429 rate-limit backoff and resolves auto-detected script draft', async () => {
    vi.useFakeTimers();
    let callCount = 0;
    const fetchMock = vi.fn(async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Response(
          JSON.stringify([{ error: { message: 'Please retry in 1s.' } }]),
          { status: 429, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  schema: 'botc-replay-import/v1',
                  scriptName: '暗流涌动',
                  title: '周五暗流测试局',
                  winner: 'good',
                  players: [
                    { seat: 1, name: '阿明', role: '洗衣妇' },
                    { seat: 2, name: '小红', role: '占卜师', overrideRole: '酒鬼' },
                    { seat: 3, name: '老陈', role: '小恶魔' },
                  ],
                  phases: [
                    {
                      kind: 'night',
                      index: 1,
                      label: '第 1 夜',
                      events: ['阿明(洗衣妇)得知了信息。'],
                    },
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });

    const promise = extractReplayFromImages({
      imagesDataUrls: ['data:image/jpeg;base64,/9j/4AAQSkZJRg=='],
      config: GEMINI_CONFIG,
      customScripts: [],
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    await vi.runAllTimersAsync();
    const result = await promise;

    expect(callCount).toBe(2);
    expect(result.resolvedScript.source).toBe('official-match');
    expect(result.draft.title).toBe('周五暗流测试局');
    expect(result.draft.players).toHaveLength(3);
    expect(result.draft.players[1]?.cognitiveOverrideRoleId).toBe('drunk');
  });

  it('does not waste retries on hard quota exhaustion (limit: 0)', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify([
          { error: { message: 'Quota exceeded for metric, limit: 0' } },
        ]),
        { status: 429, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await expect(
      extractReplayFromImages({
        imagesDataUrls: ['data:image/jpeg;base64,/9j/4AAQSkZJRg=='],
        config: GEMINI_CONFIG,
        customScripts: [],
        fetchImpl: fetchMock as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({
      code: 'quota-exhausted',
      status: 429,
    } satisfies Partial<MobileVisionError>);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('stores and clears VisionImportConfig safely in mobileSecureStore isolated from backup bundles', async () => {
    const secureStore = createMemorySecureStore();

    const initial = await loadMobileVisionConfig(secureStore);
    expect(initial).toEqual(DEFAULT_VISION_IMPORT_CONFIG);

    await saveMobileVisionConfig(GEMINI_CONFIG, secureStore);
    const storedRaw = await secureStore.getSecret(
      MOBILE_VISION_CONFIG_SECRET_KEY,
    );
    expect(storedRaw).toContain('AIza-secret-test-key');

    const loaded = await loadMobileVisionConfig(secureStore);
    expect(loaded).toEqual(GEMINI_CONFIG);

    const backupJson = buildMobileBackupBundle([], []);
    expect(backupJson).not.toContain('AIza-secret-test-key');
    expect(backupJson).not.toContain('apiKey');

    const cleared = await clearMobileVisionApiKey(secureStore);
    expect(cleared.apiKey).toBe('');
    expect(cleared.model).toBe('gemini-helium');
    const reloadedAfterClear = await loadMobileVisionConfig(secureStore);
    expect(reloadedAfterClear.apiKey).toBe('');
  });

  it('parses offline pasted JSON via shared pipeline, matches scripts, and builds a valid Match', () => {
    const customScripts: SavedCustomScript[] = [
      {
        id: 'script-custom-1',
        name: '自定义测试剧本',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
        snapshot: {
          origin: { kind: 'townsquare-json' },
          id: 'snap-custom-1',
          name: '自定义测试剧本',
          roles: [
            { id: 'fortuneteller', name: '占卜师', faction: 'townsfolk', source: 'official' },
            { id: 'imp', name: '小恶魔', faction: 'demon', source: 'official' },
            { id: 'custom-hero', name: '星象学者', faction: 'townsfolk', source: 'user' },
          ],
        },
      },
    ];

    const markdownWrappedJson = [
      '以下是整理好的复盘 JSON：',
      '```json',
      JSON.stringify({
        schema: 'botc-replay-import/v1',
        scriptName: '自定义测试剧本',
        title: '周六线下手札',
        winner: 'evil',
        demonBluffs: ['占卜师'],
        players: [
          { seat: 1, name: '甲', role: '星象学者' },
          { seat: 2, name: '乙', role: '占卜师' },
          { seat: 3, name: '丙', role: '小恶魔' },
        ],
        phases: [
          {
            kind: 'night',
            index: 1,
            label: '第 1 夜',
            events: ['乙(占卜师)查验了甲和丙，得知是。'],
          },
          {
            kind: 'day',
            index: 1,
            label: '第 1 天',
            events: ['甲被处决了。'],
          },
        ],
      }),
      '```',
    ].join('\n');

    const result = parseReplayFromPastedJson({
      rawText: markdownWrappedJson,
      customScripts,
    });

    expect(result.resolvedScript.source).toBe('library-match');
    expect(result.resolvedScript.savedScript?.id).toBe('script-custom-1');
    expect(result.draft.title).toBe('周六线下手札');
    expect(result.draft.players).toHaveLength(3);
    expect(result.draft.players[0]?.roleId).toBe('custom-hero');
    expect(result.draft.phases).toHaveLength(2);

    const match = buildMatchFromImportDraft(
      result.draft,
      result.resolvedScript.snapshot,
      { savedScript: result.resolvedScript.savedScript },
    );
    expect(match.title).toBe('周六线下手札');
    expect(match.players).toHaveLength(3);
    expect(match.events).toHaveLength(2);
    expect(match.outcome?.winner).toBe('evil');
  });

  it('classifies empty imagesDataUrls cleanly as empty-images with a Chinese message', async () => {
    const fetchMock = vi.fn();

    await expect(
      extractReplayFromImages({
        imagesDataUrls: ['', '   '],
        config: GEMINI_CONFIG,
        customScripts: [],
        fetchImpl: fetchMock as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({
      code: 'empty-images',
      message: '请先选择至少一张复盘图片。',
    } satisfies Partial<MobileVisionError>);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('enforces timeout across response body reading (res.text())', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      text: () => new Promise<string>(() => {}),
    }));

    const promise = extractReplayFromImages({
      imagesDataUrls: ['data:image/jpeg;base64,/9j/4AAQSkZJRg=='],
      config: GEMINI_CONFIG,
      customScripts: [],
      timeoutMs: 2_000,
      fetchImpl: fetchMock as unknown as typeof fetch,
    });
    const assertion = expect(promise).rejects.toMatchObject({
      code: 'timeout',
    } satisfies Partial<MobileVisionError>);

    await vi.advanceTimersByTimeAsync(2_000);
    await assertion;
  });

  it('aborts in-flight fetch and response body reading when external AbortSignal fires', async () => {
    const fetchAbortController = new AbortController();
    const stalledFetch = vi.fn(
      () => new Promise<Response>(() => {}),
    );

    const fetchPromise = extractReplayFromImages({
      imagesDataUrls: ['data:image/jpeg;base64,/9j/4AAQSkZJRg=='],
      config: GEMINI_CONFIG,
      customScripts: [],
      signal: fetchAbortController.signal,
      fetchImpl: stalledFetch as unknown as typeof fetch,
    });
    fetchAbortController.abort();

    await expect(fetchPromise).rejects.toMatchObject({
      code: 'aborted',
    } satisfies Partial<MobileVisionError>);

    const bodyAbortController = new AbortController();
    const bodyStallFetch = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers(),
      text: () => new Promise<string>(() => {}),
    }));

    const bodyPromise = testMobileVisionConnection(
      GEMINI_CONFIG,
      undefined,
      undefined,
      {
        signal: bodyAbortController.signal,
        fetchImpl: bodyStallFetch as unknown as typeof fetch,
      },
    );
    await Promise.resolve();
    bodyAbortController.abort();

    await expect(bodyPromise).rejects.toMatchObject({
      code: 'aborted',
    } satisfies Partial<MobileVisionError>);
  });
});
