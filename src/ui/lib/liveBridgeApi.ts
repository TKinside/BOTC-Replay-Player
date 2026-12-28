import type { GrimoireBridgeEvent } from '@/lib/liveBridge'
import type { AppLocale } from '@/i18n'
import {
  loadVisionImportConfig,
  resolveChatCompletionsUrl,
} from './visionImportConfig'

export type SimulatorEventPayload =
  | Omit<Extract<GrimoireBridgeEvent, { kind: 'snapshot' }>, 'seq' | 'sessionNonce' | 'occurredAt'>
  | Omit<Extract<GrimoireBridgeEvent, { kind: 'phase_toggle' }>, 'seq' | 'sessionNonce' | 'occurredAt'>
  | Omit<Extract<GrimoireBridgeEvent, { kind: 'vote_recorded' }>, 'seq' | 'sessionNonce' | 'occurredAt'>
  | Omit<Extract<GrimoireBridgeEvent, { kind: 'execution_marked' }>, 'seq' | 'sessionNonce' | 'occurredAt'>
  | Omit<Extract<GrimoireBridgeEvent, { kind: 'seat_state_diff' }>, 'seq' | 'sessionNonce' | 'occurredAt'>
  | Omit<Extract<GrimoireBridgeEvent, { kind: 'st_chat_message' }>, 'seq' | 'sessionNonce' | 'occurredAt'>

/**
 * Sample 8-player Trouble Brewing Grimoire state JSON for Stage 1 end-to-end
 * simulator testing (includes Fortune Teller, Empath, Drunk override, Poisoner, Imp, and 3 Bluffs).
 */
export function buildSampleTbOpeningGrimoireJson(): string {
  return JSON.stringify({
    edition: { id: 'tb', name: '暗流涌动' },
    bluffs: ['chef', 'slayer', 'virgin'],
    players: [
      { id: 'sim-p1', name: '阿明', role: 'fortuneteller', reminders: [] },
      { id: 'sim-p2', name: '晓梅', role: 'empath', reminders: [] },
      { id: 'sim-p3', name: '子涵', role: 'washerwoman', reminders: [] },
      {
        id: 'sim-p4',
        name: '思远',
        role: 'librarian',
        reminders: [{ role: 'drunk', name: '是酒鬼' }],
      },
      { id: 'sim-p5', name: '林夕', role: 'imp', reminders: [] },
      { id: 'sim-p6', name: '景行', role: 'undertaker', reminders: [] },
      { id: 'sim-p7', name: '墨尘', role: 'monk', reminders: [] },
      { id: 'sim-p8', name: '苍穹', role: 'poisoner', reminders: [] },
    ],
  })
}

export class LiveBridgeApiError extends Error {
  readonly status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'LiveBridgeApiError'
    this.status = status
  }
}

export type LiveBridgeByokErrorCode =
  | 'missing-config'
  | 'http-error'
  | 'empty-response'
  | 'network-error'
  | 'aborted'

export class LiveBridgeByokError extends Error {
  readonly code: LiveBridgeByokErrorCode

  constructor(code: LiveBridgeByokErrorCode, message: string) {
    super(message)
    this.name = 'LiveBridgeByokError'
    this.code = code
  }
}

export interface CreateLiveBridgeRoomResponse {
  roomId: string
  pairCode: string
  pairCodeExpiresAt: string
  matchId: string | null
}

export interface PairLiveBridgeResponse {
  roomId: string
  publisherToken: string
  hostDisplayName: string
}

export interface PushLiveBridgeEventsResponse {
  accepted: number
  lastSeq: number
}

async function readJsonSafe(res: Response): Promise<unknown> {
  const ct = res.headers.get('content-type') ?? ''
  if (!ct.toLowerCase().includes('application/json')) return null
  try {
    return await res.json()
  } catch {
    return null
  }
}

function extractApiError(data: unknown, fallback: string): string {
  if (typeof data === 'object' && data !== null && 'error' in data) {
    const msg = (data as { error?: unknown }).error
    if (typeof msg === 'string' && msg.trim()) return msg.trim()
  }
  return fallback
}

async function requestLiveBridgeJson<T>(
  url: string,
  init?: RequestInit,
): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    cache: 'no-store',
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  })
  const data = await readJsonSafe(res)
  if (!res.ok) {
    throw new LiveBridgeApiError(
      res.status,
      extractApiError(data, `HTTP ${res.status}`),
    )
  }
  return data as T
}

/** Create a new live-bridge room bound optionally to a match ID. */
export async function createLiveBridgeRoom(
  matchId?: string | null,
): Promise<CreateLiveBridgeRoomResponse> {
  return requestLiveBridgeJson<CreateLiveBridgeRoomResponse>(
    '/api/live-bridge/rooms',
    {
      method: 'POST',
      body: JSON.stringify({ matchId: matchId ?? null }),
    },
  )
}

/** Close and remove an active live-bridge room owned by the current user. */
export async function deleteLiveBridgeRoom(
  roomId: string,
): Promise<{ ok: true }> {
  return requestLiveBridgeJson<{ ok: true }>(
    `/api/live-bridge/rooms/${encodeURIComponent(roomId)}`,
    {
      method: 'DELETE',
    },
  )
}

/** Pair a publisher (or built-in simulator) using a single-use 6-digit pair code. */
export async function pairLiveBridgeRoom(payload: {
  pairCode: string
  sourceOrigin?: string
  grimoireVersion?: string
}): Promise<PairLiveBridgeResponse> {
  return requestLiveBridgeJson<PairLiveBridgeResponse>(
    '/api/live-bridge/pair',
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  )
}

/** Push one or more GrimoireBridgeEvents into a paired room via publisher bearer token. */
export async function pushLiveBridgeEvents(
  roomId: string,
  publisherToken: string,
  events: readonly GrimoireBridgeEvent[],
): Promise<PushLiveBridgeEventsResponse> {
  return requestLiveBridgeJson<PushLiveBridgeEventsResponse>(
    `/api/live-bridge/rooms/${encodeURIComponent(roomId)}/events`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${publisherToken}`,
      },
      body: JSON.stringify({ events }),
    },
  )
}

/** Build the EventSource URL for receiving live bridge events. */
export function buildLiveBridgeStreamUrl(
  roomId: string,
  afterSeq?: number,
): string {
  const base = `/api/live-bridge/rooms/${encodeURIComponent(roomId)}/stream`
  if (typeof afterSeq === 'number' && Number.isFinite(afterSeq) && afterSeq > 0) {
    return `${base}?afterSeq=${Math.floor(afterSeq)}`
  }
  return base
}

export interface PolishBridgeChatTurn {
  direction: 'player_to_st' | 'st_to_player'
  senderName: string
  text: string
}

/**
 * Use the user's configured BYOK OpenAI-compatible model to condense complex
 * Storyteller/player private chat (e.g. Savant / Fisherman / Amnesiac) into one concise log line.
 */
export async function polishLiveBridgeChatWithByok(input: {
  playerName: string
  seatNumber?: number
  roleName?: string
  phaseLabel?: string
  turns: readonly PolishBridgeChatTurn[]
  locale: AppLocale
  signal?: AbortSignal
}): Promise<string> {
  const config = loadVisionImportConfig()
  const endpointUrl = resolveChatCompletionsUrl(config.baseUrl)
  const apiKey = config.apiKey.trim()
  const model = config.model.trim()

  if (!endpointUrl || !apiKey || !model) {
    throw new LiveBridgeByokError(
      'missing-config',
      input.locale === 'zh-CN'
        ? '未检测到已配置的 AI API Key，请先在「搬运复盘」页面保存模型与密钥后再试。'
        : 'No BYOK AI API Key configured. Save your provider & API Key in the Import page first.',
    )
  }

  const transcript = input.turns
    .map((turn) => {
      const prefix =
        turn.direction === 'st_to_player'
          ? input.locale === 'zh-CN'
            ? '说书人'
            : 'Storyteller'
          : turn.senderName
      return `${prefix}: ${turn.text}`
    })
    .join('\n')

  const systemPrompt =
    input.locale === 'zh-CN'
      ? '你是血染钟楼复盘整理助手。请将说书人与玩家的私聊对话提炼为一条简洁、准确、客观的单行中文复盘日志。禁止臆造未出现的信息，不要输出多余解释、引号或前缀。'
      : 'You summarize Blood on the Clocktower Storyteller private chats into a single concise, objective English replay log line. Never invent facts; return only the log line without quotes or commentary.'

  const seatTag =
    typeof input.seatNumber === 'number' ? `${input.seatNumber}号 ` : ''
  const roleTag = input.roleName ? `（${input.roleName}）` : ''
  const userPrompt =
    input.locale === 'zh-CN'
      ? `阶段：${input.phaseLabel ?? '当前阶段'}\n玩家：${seatTag}${input.playerName}${roleTag}\n私聊原文：\n${transcript}\n\n请输出单行复盘日志：`
      : `Phase: ${input.phaseLabel ?? 'Current Phase'}\nPlayer: ${seatTag}${input.playerName}${roleTag}\nTranscript:\n${transcript}\n\nOutput one concise replay log line:`

  const body = {
    model,
    temperature: 0.2,
    max_tokens: 220,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
  }

  let res: Response
  try {
    if (config.useServerProxy) {
      res = await fetch('/api/vision-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ endpointUrl, apiKey, body }),
        signal: input.signal,
      })
    } else {
      res = await fetch(endpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: input.signal,
      })
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new LiveBridgeByokError('aborted', 'Request cancelled')
    }
    throw new LiveBridgeByokError(
      'network-error',
      input.locale === 'zh-CN'
        ? '请求 AI 模型失败，请检查网络或跨域代理设置。'
        : 'Failed to reach AI provider; check network or relay settings.',
    )
  }

  if (!res.ok) {
    const raw = await res.text().catch(() => '')
    const detail = raw.trim().slice(0, 140)
    throw new LiveBridgeByokError(
      'http-error',
      detail ? `HTTP ${res.status}: ${detail}` : `HTTP ${res.status}`,
    )
  }

  const json = (await res.json().catch(() => null)) as {
    choices?: Array<{
      message?: {
        content?: string | Array<{ type?: string; text?: string }>
      }
    }>
  } | null
  const content = json?.choices?.[0]?.message?.content
  let text = ''
  if (typeof content === 'string') {
    text = content.trim()
  } else if (Array.isArray(content)) {
    text = content
      .map((part) => (typeof part.text === 'string' ? part.text : ''))
      .join('')
      .trim()
  }
  text = text.replace(/\s*\n+\s*/g, '；').trim()

  if (!text) {
    throw new LiveBridgeByokError(
      'empty-response',
      input.locale === 'zh-CN'
        ? 'AI 返回为空，请稍后重试或直接手动写入。'
        : 'AI returned an empty response.',
    )
  }

  return text
}
