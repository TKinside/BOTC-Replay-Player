/**
 * Local-only BYOK vision provider presets & storage.
 * Stored under an isolated `localStorage` key so API keys are NEVER included
 * in `AppSettings` or exported match backup JSON files.
 */

export const VISION_CONFIG_STORAGE_KEY = 'botc:vision-import-config-v1'

export type VisionProviderPresetId =
  | 'dashscope'
  | 'ark'
  | 'zhipu'
  | 'siliconflow'
  | 'gemini'
  | 'openai'
  | 'custom'

export interface VisionProviderPreset {
  id: VisionProviderPresetId
  labelZh: string
  labelEn: string
  baseUrl: string
  defaultModel: string
  noteZh: string
  noteEn: string
  overseas?: boolean
}

export const VISION_PROVIDER_PRESETS: readonly VisionProviderPreset[] = [
  {
    id: 'dashscope',
    labelZh: '通义千问（DashScope）',
    labelEn: 'Qwen (DashScope)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-vl-max-latest',
    noteZh: '国内直连友好，中文长图识别稳定',
    noteEn: 'Strong Chinese OCR/vision accuracy',
  },
  {
    id: 'ark',
    labelZh: '火山方舟 / 豆包（Ark）',
    labelEn: 'Doubao (Volcengine Ark)',
    baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    defaultModel: 'doubao-1-5-vision-pro-32k-250115',
    noteZh: 'Model 可填推理接入点 ID（ep-...）',
    noteEn: 'Model accepts endpoint ID (ep-...)',
  },
  {
    id: 'zhipu',
    labelZh: '智谱 GLM（BigModel）',
    labelEn: 'Zhipu GLM (BigModel)',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    defaultModel: 'glm-4v-plus',
    noteZh: '国内直连，支持高性价比视觉模型',
    noteEn: 'Direct China access, vision-capable',
  },
  {
    id: 'siliconflow',
    labelZh: '硅基流动（SiliconFlow）',
    labelEn: 'SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'Qwen/Qwen2.5-VL-72B-Instruct',
    noteZh: '聚合多种开源视觉大模型',
    noteEn: 'Open-weights VLM aggregator',
  },
  {
    id: 'gemini',
    labelZh: 'Google Gemini（兼容接口）',
    labelEn: 'Google Gemini (OpenAI-compat)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-helium',
    noteZh: '长上下文强，需海外网络环境；免费层批量导入建议改用 gemini-3.5-flash-lite 并保留请求间隔',
    noteEn: 'Strong long-context vision; for free-tier batches consider gemini-3.5-flash-lite with pacing',
    overseas: true,
  },
  {
    id: 'openai',
    labelZh: 'OpenAI',
    labelEn: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    noteZh: '通用兼容接口，需海外网络环境',
    noteEn: 'Standard OpenAI vision endpoint',
    overseas: true,
  },
  {
    id: 'custom',
    labelZh: '自定义 OpenAI 兼容接口',
    labelEn: 'Custom OpenAI-compatible',
    baseUrl: '',
    defaultModel: '',
    noteZh: '填入任意 HTTPS 的 OpenAI 兼容 Base URL',
    noteEn: 'Any HTTPS OpenAI-compatible Base URL',
  },
]

export interface VisionImportConfig {
  presetId: VisionProviderPresetId
  baseUrl: string
  model: string
  apiKey: string
  useServerProxy: boolean
  requestIntervalSec: number
}

export const DEFAULT_VISION_IMPORT_CONFIG: VisionImportConfig = {
  presetId: 'dashscope',
  baseUrl: VISION_PROVIDER_PRESETS[0]!.baseUrl,
  model: VISION_PROVIDER_PRESETS[0]!.defaultModel,
  apiKey: '',
  useServerProxy: false,
  requestIntervalSec: 0,
}

export function resolveChatCompletionsUrl(baseUrl: string): string {
  const clean = baseUrl.trim().replace(/\/+$/, '')
  if (!clean) return ''
  if (clean.endsWith('/chat/completions')) return clean
  return `${clean}/chat/completions`
}

const OVERSEAS_VISION_HOST_RE = /(?:^|\.)(?:generativelanguage\.googleapis\.com|api\.openai\.com)$/i

export function isLikelyOverseasVisionEndpoint(
  presetId: VisionProviderPresetId,
  baseUrl: string,
): boolean {
  const preset = VISION_PROVIDER_PRESETS.find((p) => p.id === presetId)
  if (preset?.overseas) return true
  const trimmed = baseUrl.trim()
  if (!trimmed) return false
  try {
    const hostname = new URL(trimmed).hostname
    return OVERSEAS_VISION_HOST_RE.test(hostname)
  } catch {
    return false
  }
}

export function loadVisionImportConfig(): VisionImportConfig {
  if (typeof window === 'undefined') return { ...DEFAULT_VISION_IMPORT_CONFIG }
  try {
    const raw = window.localStorage.getItem(VISION_CONFIG_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_VISION_IMPORT_CONFIG }
    const parsed = JSON.parse(raw) as Partial<VisionImportConfig>
    const presetValid = VISION_PROVIDER_PRESETS.some((p) => p.id === parsed.presetId)
    const presetId: VisionProviderPresetId = presetValid ? parsed.presetId! : 'custom'
    const intervalVal =
      typeof parsed.requestIntervalSec === 'number' &&
      Number.isFinite(parsed.requestIntervalSec) &&
      parsed.requestIntervalSec >= 0 &&
      parsed.requestIntervalSec <= 60
        ? Math.round(parsed.requestIntervalSec)
        : presetId === 'gemini'
          ? 4
          : 0
    return {
      presetId,
      baseUrl: typeof parsed.baseUrl === 'string' ? parsed.baseUrl : DEFAULT_VISION_IMPORT_CONFIG.baseUrl,
      model: typeof parsed.model === 'string' ? parsed.model : DEFAULT_VISION_IMPORT_CONFIG.model,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      useServerProxy: parsed.useServerProxy === true,
      requestIntervalSec: intervalVal,
    }
  } catch {
    return { ...DEFAULT_VISION_IMPORT_CONFIG }
  }
}

export function saveVisionImportConfig(config: VisionImportConfig): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(VISION_CONFIG_STORAGE_KEY, JSON.stringify(config))
  } catch {
    // Ignore storage quota or private mode errors cleanly
  }
}

export function clearStoredVisionApiKey(): VisionImportConfig {
  const cur = loadVisionImportConfig()
  const next = { ...cur, apiKey: '' }
  saveVisionImportConfig(next)
  return next
}
