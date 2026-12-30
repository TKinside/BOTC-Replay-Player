import {
  DEFAULT_VISION_IMPORT_CONFIG,
  VISION_PROVIDER_PRESETS,
  buildReplayImportPrompt,
  extractJsonPayloadFromAiText,
  officialRoleLibrary,
  parseRawReplayForScript,
  resolveChatCompletionsUrl,
  resolveScriptForRawReplay,
  type AppLocale,
  type ImportedReplayDraft,
  type ResolvedImportScript,
  type SavedCustomScript,
  type VisionImportConfig,
  type VisionProviderPresetId,
} from '../core/sharedEngine';
import {
  mobileSecureStore,
  type MobileSecureStoreAdapter,
} from '../storage/mobileSecureStore';

export const MOBILE_VISION_CONFIG_SECRET_KEY = 'ai.visionConfig.v1';

const MOBILE_CLIENT_HEADER_NAME = 'X-Botc-Client';
const MOBILE_CLIENT_HEADER_VALUE = 'mobile-app';
const REQUEST_TIMEOUT_MS = 90_000;
const DEFAULT_RATE_LIMIT_RETRY_MS = 4_000;
const MAX_RETRY_AFTER_SEC = 65;

export type MobileVisionErrorCode =
  | 'missing-config'
  | 'empty-images'
  | 'cors-blocked'
  | 'http-error'
  | 'rate-limited'
  | 'quota-exhausted'
  | 'timeout'
  | 'empty-response'
  | 'parse-error'
  | 'network-error'
  | 'aborted';

export class MobileVisionError extends Error {
  readonly code: MobileVisionErrorCode;
  readonly status?: number;
  readonly retryAfterSec?: number;

  constructor(
    code: MobileVisionErrorCode,
    message: string,
    status?: number,
    retryAfterSec?: number,
  ) {
    super(message);
    this.name = 'MobileVisionError';
    this.code = code;
    this.status = status;
    this.retryAfterSec = retryAfterSec;
  }
}

export interface MobileAiImportDraft {
  draft: ImportedReplayDraft;
  resolvedScript: ResolvedImportScript;
}

export interface MobileVisionRequestOptions {
  fetchImpl?: typeof fetch;
  signal?: AbortSignal;
  timeoutMs?: number;
}

export interface ExtractReplayFromImagesInput {
  imagesDataUrls: readonly string[];
  config: VisionImportConfig;
  customScripts: readonly SavedCustomScript[];
  serverBaseUrl?: string;
  authToken?: string | null;
  locale?: AppLocale;
  defaultTitle?: string;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  retryDelayMs?: number;
}

export interface ParseReplayFromPastedJsonInput {
  rawText: string;
  customScripts: readonly SavedCustomScript[];
  locale?: AppLocale;
  defaultTitle?: string;
}

function normalizeVisionConfig(raw: Partial<VisionImportConfig> | null): VisionImportConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_VISION_IMPORT_CONFIG };
  }
  const presetValid = VISION_PROVIDER_PRESETS.some((p) => p.id === raw.presetId);
  const presetId: VisionProviderPresetId = presetValid
    ? (raw.presetId as VisionProviderPresetId)
    : 'custom';
  const intervalVal =
    typeof raw.requestIntervalSec === 'number' &&
    Number.isFinite(raw.requestIntervalSec) &&
    raw.requestIntervalSec >= 0 &&
    raw.requestIntervalSec <= 60
      ? Math.round(raw.requestIntervalSec)
      : presetId === 'gemini'
        ? 4
        : 0;

  return {
    presetId,
    baseUrl:
      typeof raw.baseUrl === 'string'
        ? raw.baseUrl
        : DEFAULT_VISION_IMPORT_CONFIG.baseUrl,
    model:
      typeof raw.model === 'string'
        ? raw.model
        : DEFAULT_VISION_IMPORT_CONFIG.model,
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey : '',
    useServerProxy: raw.useServerProxy === true,
    requestIntervalSec: intervalVal,
  };
}

/**
 * Load BYOK vision configuration from isolated secure storage (`ai.visionConfig.v1`).
 * Never reads from match backups or plain preferences.
 */
export async function loadMobileVisionConfig(
  secureStore: MobileSecureStoreAdapter = mobileSecureStore,
): Promise<VisionImportConfig> {
  try {
    const raw = await secureStore.getSecret(MOBILE_VISION_CONFIG_SECRET_KEY);
    if (!raw) return { ...DEFAULT_VISION_IMPORT_CONFIG };
    const parsed = JSON.parse(raw) as Partial<VisionImportConfig>;
    return normalizeVisionConfig(parsed);
  } catch {
    return { ...DEFAULT_VISION_IMPORT_CONFIG };
  }
}

/**
 * Persist BYOK vision configuration into isolated secure storage (`ai.visionConfig.v1`).
 */
export async function saveMobileVisionConfig(
  config: VisionImportConfig,
  secureStore: MobileSecureStoreAdapter = mobileSecureStore,
): Promise<void> {
  const normalized = normalizeVisionConfig(config);
  await secureStore.setSecret(
    MOBILE_VISION_CONFIG_SECRET_KEY,
    JSON.stringify(normalized),
  );
}

/**
 * Clear only the stored API key while keeping preset/baseUrl/model intact.
 */
export async function clearMobileVisionApiKey(
  secureStore: MobileSecureStoreAdapter = mobileSecureStore,
): Promise<VisionImportConfig> {
  const current = await loadMobileVisionConfig(secureStore);
  const next: VisionImportConfig = { ...current, apiKey: '' };
  await saveMobileVisionConfig(next, secureStore);
  return next;
}

/**
 * Extract a concise human-readable error message from OpenAI `{ error: { message } }`,
 * Google Gemini array-wrapped `[{ error: { message } }]`, proxy `{ error: string }`,
 * or raw text responses.
 */
export function extractVisionErrorMessage(
  data: unknown,
  fallback: string,
): string {
  const extractFromObject = (value: unknown): string => {
    const candidate = Array.isArray(value) ? value[0] : value;
    if (!candidate || typeof candidate !== 'object') {
      return '';
    }
    const record = candidate as {
      error?: unknown;
      message?: unknown;
    };
    if (typeof record.error === 'string' && record.error.trim()) {
      return record.error.trim().slice(0, 180);
    }
    if (record.error && typeof record.error === 'object') {
      const nested = record.error as { message?: unknown };
      if (typeof nested.message === 'string' && nested.message.trim()) {
        return nested.message.trim().slice(0, 180);
      }
    }
    if (typeof record.message === 'string' && record.message.trim()) {
      return record.message.trim().slice(0, 180);
    }
    return '';
  };

  if (typeof data === 'string') {
    const trimmed = data.trim();
    if (!trimmed) return fallback;
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const extracted = extractFromObject(parsed);
      return extracted || fallback;
    } catch {
      if (trimmed.startsWith('<')) return fallback;
      const collapsed = trimmed.replace(/\s+/g, ' ').slice(0, 180);
      return collapsed || fallback;
    }
  }

  const extracted = extractFromObject(data);
  return extracted || fallback;
}

function resolveVisionProxyUrl(serverBaseUrl?: string): string {
  const clean = (serverBaseUrl ?? '').trim().replace(/\/+$/, '');
  return clean ? `${clean}/api/vision-proxy` : '/api/vision-proxy';
}

function parseRetryAfterSeconds(
  headerValue: string | null,
  errorMessage: string,
): number | undefined {
  if (headerValue) {
    const trimmed = headerValue.trim();
    const asNum = Number(trimmed);
    if (Number.isFinite(asNum) && asNum > 0) {
      return Math.min(MAX_RETRY_AFTER_SEC, Math.ceil(asNum));
    }
    const asDate = Date.parse(trimmed);
    if (Number.isFinite(asDate)) {
      const diffSec = Math.ceil((asDate - Date.now()) / 1000);
      if (diffSec > 0) return Math.min(MAX_RETRY_AFTER_SEC, diffSec);
    }
  }
  const msgMatch = errorMessage.match(
    /retry(?:\s+after|\s+in)?\s+([0-9]+(?:\.[0-9]+)?)\s*(?:s|sec|seconds?)\b/i,
  );
  if (msgMatch) {
    const sec = Number(msgMatch[1]);
    if (Number.isFinite(sec) && sec > 0) {
      return Math.min(MAX_RETRY_AFTER_SEC, Math.ceil(sec));
    }
  }
  return undefined;
}

function isHardQuotaError(
  status: number,
  message: string,
  retryAfterSec: number | undefined,
): boolean {
  if (status === 402) return true;
  if (status !== 429) return false;
  const lower = message.toLowerCase();
  if (retryAfterSec !== undefined) return false;
  return (
    lower.includes('limit: 0') ||
    lower.includes('insufficient_quota') ||
    lower.includes('exceeded your current quota') ||
    lower.includes('billing details')
  );
}

async function waitAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) return;
  if (signal?.aborted) {
    throw new MobileVisionError('aborted', '请求已取消');
  }
  await new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new MobileVisionError('aborted', '请求已取消'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function createAbortError(): Error {
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

function raceWithAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  if (signal.aborted) {
    return Promise.reject(createAbortError());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(createAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (err: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(err);
      },
    );
  });
}

async function callMobileVisionChatCompletion(
  config: VisionImportConfig,
  body: Record<string, unknown>,
  serverBaseUrl?: string,
  authToken?: string | null,
  options?: MobileVisionRequestOptions,
): Promise<string> {
  const endpointUrl = resolveChatCompletionsUrl(config.baseUrl);
  const apiKey = config.apiKey.trim();
  const model = config.model.trim();
  if (!endpointUrl || !apiKey || !model) {
    throw new MobileVisionError(
      'missing-config',
      '请先填写完整的 Base URL、Model 与 API Key。',
    );
  }
  if (!endpointUrl.startsWith('https://')) {
    throw new MobileVisionError(
      'missing-config',
      'Base URL 必须使用安全的 HTTPS 地址。',
    );
  }

  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  const timeoutMs = options?.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const externalSignal = options?.signal;
  if (externalSignal?.aborted) {
    throw new MobileVisionError('aborted', '请求已取消');
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onExternalAbort = () => controller.abort();
  externalSignal?.addEventListener('abort', onExternalAbort, { once: true });

  let res: Response;
  let rawText: string;
  try {
    if (config.useServerProxy) {
      const proxyUrl = resolveVisionProxyUrl(serverBaseUrl);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        [MOBILE_CLIENT_HEADER_NAME]: MOBILE_CLIENT_HEADER_VALUE,
      };
      const cleanToken = authToken?.trim();
      if (cleanToken) {
        headers.Authorization = `Bearer ${cleanToken}`;
      }
      res = await raceWithAbort(
        fetchImpl(proxyUrl, {
          method: 'POST',
          headers,
          body: JSON.stringify({ endpointUrl, apiKey, body }),
          signal: controller.signal,
        }),
        controller.signal,
      );
    } else {
      res = await raceWithAbort(
        fetchImpl(endpointUrl, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        }),
        controller.signal,
      );
    }
    rawText = await raceWithAbort(res.text(), controller.signal);
  } catch (err) {
    if (err instanceof MobileVisionError) throw err;
    if (err instanceof Error && err.name === 'AbortError') {
      if (timedOut) {
        throw new MobileVisionError(
          'timeout',
          `视觉模型请求超时（超过 ${Math.round(timeoutMs / 1000)} 秒）。`,
        );
      }
      throw new MobileVisionError('aborted', '请求已取消');
    }
    if (!config.useServerProxy && err instanceof TypeError) {
      throw new MobileVisionError(
        'cors-blocked',
        '直连请求失败（可能受浏览器 CORS 限制或网络不可达）。国内接口可尝试开启站点中转；海外接口（Gemini / OpenAI）请关闭中转并检查本地网络。',
      );
    }
    throw new MobileVisionError(
      'network-error',
      '网络异常，无法连接到视觉模型服务。',
    );
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }

  let parsedJson: unknown = rawText;
  try {
    parsedJson = rawText ? (JSON.parse(rawText) as unknown) : null;
  } catch {
    parsedJson = rawText;
  }

  if (!res.ok) {
    const fallback = `HTTP ${res.status}`;
    const msg = extractVisionErrorMessage(parsedJson, '');
    const detail = msg ? `HTTP ${res.status}: ${msg}` : fallback;
    if (res.status === 429 || res.status === 402) {
      const retryAfterSec = parseRetryAfterSeconds(
        res.headers.get('retry-after'),
        msg,
      );
      const hardQuota = isHardQuotaError(res.status, msg, retryAfterSec);
      throw new MobileVisionError(
        hardQuota ? 'quota-exhausted' : 'rate-limited',
        detail,
        res.status,
        retryAfterSec,
      );
    }
    throw new MobileVisionError('http-error', detail, res.status);
  }

  if (!parsedJson || typeof parsedJson !== 'object') {
    throw new MobileVisionError(
      'parse-error',
      '上游视觉模型返回了非 JSON 响应。',
    );
  }

  const completion = parsedJson as {
    choices?: Array<{
      finish_reason?: string;
      message?: { content?: string | Array<{ text?: string }> };
    }>;
  };
  const firstChoice = completion.choices?.[0];
  const content = firstChoice?.message?.content;

  if (typeof content === 'string' && content.trim()) {
    return content.trim();
  }
  if (Array.isArray(content)) {
    const joined = content
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('')
      .trim();
    if (joined) return joined;
  }

  if (firstChoice?.finish_reason === 'length') {
    throw new MobileVisionError(
      'empty-response',
      '视觉模型返回空内容（输出因 token 上限被截断）。',
    );
  }
  throw new MobileVisionError('empty-response', '视觉模型返回空内容。');
}

/**
 * Lightweight connectivity probe against the configured OpenAI-compatible model.
 * Deliberately omits `max_tokens` and `temperature` so Gemini thinking models do not truncate to empty content.
 */
export async function testMobileVisionConnection(
  config: VisionImportConfig,
  serverBaseUrl?: string,
  authToken?: string | null,
  options?: MobileVisionRequestOptions,
): Promise<string> {
  return callMobileVisionChatCompletion(
    config,
    {
      model: config.model.trim(),
      messages: [{ role: 'user', content: 'Reply with exactly: OK' }],
    },
    serverBaseUrl,
    authToken,
    options,
  );
}

function buildImportDraftFromAiText(input: {
  rawText: string;
  customScripts: readonly SavedCustomScript[];
  locale: AppLocale;
  defaultTitle?: string;
}): MobileAiImportDraft {
  const extracted = extractJsonPayloadFromAiText(input.rawText);
  if (!extracted.ok) {
    throw new MobileVisionError('parse-error', extracted.error);
  }
  if (extracted.items.length === 0) {
    throw new MobileVisionError(
      'parse-error',
      '未在内容中识别到有效的复盘对局对象。',
    );
  }

  const rawReplay = extracted.items[0]!;
  const resolvedScript = resolveScriptForRawReplay({
    raw: rawReplay,
    customScripts: input.customScripts,
    locale: input.locale,
  });
  const draft = parseRawReplayForScript(rawReplay, resolvedScript.snapshot, {
    defaultTitle: input.defaultTitle,
  });

  return {
    draft,
    resolvedScript,
  };
}

/**
 * Send one or more replay images (data URLs) to the configured BYOK vision model
 * in auto-script detection mode (90s timeout + single 429 backoff retry), then resolve
 * the script and build a structured `MobileAiImportDraft`.
 */
export async function extractReplayFromImages(
  input: ExtractReplayFromImagesInput,
): Promise<MobileAiImportDraft> {
  const images = input.imagesDataUrls
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (images.length === 0) {
    throw new MobileVisionError('empty-images', '请先选择至少一张复盘图片。');
  }

  const locale: AppLocale = input.locale ?? 'zh-CN';
  const officialNames = officialRoleLibrary
    .listEditions(locale)
    .filter((ed) => ed.category !== 'collection')
    .map((ed) => ed.name);
  const knownScriptNames = Array.from(
    new Set([
      ...officialNames,
      ...input.customScripts
        .map((script) => script.name.trim())
        .filter((name) => name.length > 0),
    ]),
  );

  const promptText = buildReplayImportPrompt(null, {
    locale,
    multiGame: false,
    sliceCount: images.length,
    mode: 'auto-script',
    knownScriptNames,
  });

  const requestBody: Record<string, unknown> = {
    model: input.config.model.trim(),
    temperature: 0.1,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: promptText },
          ...images.map((url) => ({
            type: 'image_url',
            image_url: { url },
          })),
        ],
      },
    ],
  };

  const reqOptions: MobileVisionRequestOptions = {
    fetchImpl: input.fetchImpl,
    signal: input.signal,
    timeoutMs: input.timeoutMs ?? REQUEST_TIMEOUT_MS,
  };

  let rawAiText: string;
  try {
    rawAiText = await callMobileVisionChatCompletion(
      input.config,
      requestBody,
      input.serverBaseUrl,
      input.authToken,
      reqOptions,
    );
  } catch (err) {
    if (err instanceof MobileVisionError && err.code === 'rate-limited') {
      const delayMs =
        input.retryDelayMs !== undefined
          ? input.retryDelayMs
          : err.retryAfterSec !== undefined
            ? err.retryAfterSec * 1000
            : DEFAULT_RATE_LIMIT_RETRY_MS;
      await waitAbortable(delayMs, input.signal);
      rawAiText = await callMobileVisionChatCompletion(
        input.config,
        requestBody,
        input.serverBaseUrl,
        input.authToken,
        reqOptions,
      );
    } else {
      throw err;
    }
  }

  return buildImportDraftFromAiText({
    rawText: rawAiText,
    customScripts: input.customScripts,
    locale,
    defaultTitle: input.defaultTitle,
  });
}

/**
 * Offline zero-API parser: runs pasted JSON / Markdown code-block text through
 * the exact same `extractJsonPayloadFromAiText -> resolveScriptForRawReplay -> parseRawReplayForScript` pipeline.
 */
export function parseReplayFromPastedJson(
  input: ParseReplayFromPastedJsonInput,
): MobileAiImportDraft {
  const cleaned = input.rawText.trim();
  if (!cleaned) {
    throw new MobileVisionError(
      'parse-error',
      '请先粘贴 AI 生成的复盘 JSON 文本。',
    );
  }
  return buildImportDraftFromAiText({
    rawText: cleaned,
    customScripts: input.customScripts,
    locale: input.locale ?? 'zh-CN',
    defaultTitle: input.defaultTitle,
  });
}
