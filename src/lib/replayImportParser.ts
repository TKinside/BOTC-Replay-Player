import {
  syncMatchOutcome,
  OUTCOME_SOURCE_META_KEY,
  type GameEvent,
  type Match,
  type Phase,
  type PhaseKind,
  type Player,
  type RoleDef,
  type SavedCustomScript,
  type ScriptSnapshot,
} from '@/domain'
import { attachSavedScriptLink } from '@/lib/scriptVersioning'
import { lookupWikiRole } from '@/lib/wikiRoleIndex'
import { localizeRoleName } from '@/lib/roleLocalization'
import { DEMON_BLUFFS_META_KEY } from '@/domain/matchMutations'
import { parseLogText, type PlayerWithAlignment } from '@/lib/customTextCompose'
import { resolveSubjectClauses } from '@/lib/logSubjectParse'
import type { PlayerLiveStatus, PlayerStatusSyncResult } from '@/lib/playerStatusSync'
import { gainedAbilityKey, type EffectivePlayer, type PlayerTimeline } from '@/lib/playerTimeline'

export type ImportedEventTypeId = 'announce' | 'custom'

export type RawImportedEventItem =
  | string
  | {
      text?: string
      type?: string
      typeId?: string
    }

export interface RawImportedSeat {
  seat?: number
  name?: string
  role?: string
  roleFaction?: string
  overrideRole?: string
  alias?: string
}

export interface RawImportedPhase {
  kind?: string
  index?: number
  label?: string
  events?: unknown[]
}

export interface RawImportedReplay {
  schema?: string
  scriptName?: string
  title?: string
  playedAt?: string
  winner?: string
  winnerNote?: string
  demonBluffs?: unknown[]
  players?: RawImportedSeat[]
  phases?: RawImportedPhase[]
}

export type ImportIssueSeverity = 'warning' | 'info'

export interface ImportDraftIssue {
  id: string
  severity: ImportIssueSeverity
  scope: 'seat' | 'override' | 'bluff' | 'phase' | 'event'
  targetId?: string
  rawText: string
  messageKey:
    | 'unmatchedRole'
    | 'unmatchedOverrideRole'
    | 'unmatchedBluffRole'
    | 'emptyPlayers'
    | 'emptyEvents'
  detail?: string
}

export interface ImportedSeatDraft {
  id: string
  seatIndex: number
  name: string
  roleId?: string
  rawRoleText?: string
  cognitiveOverrideRoleId?: string
  rawOverrideText?: string
}

export interface ImportedEventDraft {
  id: string
  text: string
  rawText: string
  typeId: ImportedEventTypeId
  typeLocked?: boolean
}

export interface ImportedEventEffectSummary {
  diedPlayerIds: string[]
  revivedPlayerIds: string[]
  poisonedPlayerIds: string[]
  drunkPlayerIds: string[]
  madPlayerIds: string[]
  roleChangedPlayerIds: string[]
  alignmentChangedPlayerIds: string[]
  gainedAbilityPlayerIds: string[]
  lostAbilityPlayerIds: string[]
}

export interface ImportedPhaseDraft {
  id: string
  kind: PhaseKind
  index: number
  label?: string
  events: ImportedEventDraft[]
}

export interface ImportedReplayDraft {
  id: string
  scriptName?: string
  title: string
  playedAt?: string
  winner: 'good' | 'evil' | 'other' | 'unset'
  winnerNote?: string
  demonBluffRoleIds: string[]
  rawDemonBluffs: string[]
  players: ImportedSeatDraft[]
  phases: ImportedPhaseDraft[]
  issues: ImportDraftIssue[]
  rawReplay?: RawImportedReplay
}

export type ExtractJsonResult =
  | { ok: true; items: RawImportedReplay[] }
  | { ok: false; error: string }

export type ParseReplaysResult =
  | { ok: true; drafts: ImportedReplayDraft[] }
  | { ok: false; error: string }

function normalizeLookupKey(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[\s·・•_\-—–·"'“”‘’()（）[\]【】{}]/g, '')
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function stripTrailingJsonCommas(text: string): string {
  return text.replace(/,\s*([}\]])/g, '$1')
}

function sanitizeJsonText(raw: string): string {
  // Strip BOM and zero-width characters
  let out = raw.replace(/^\uFEFF/, '').replace(/[\u200B-\u200D\uFEFF]/g, '')
  // Escape raw newline/carriage-return/tab characters appearing inside double-quoted JSON strings
  let result = ''
  let inString = false
  let escaped = false
  for (let i = 0; i < out.length; i++) {
    const ch = out[i]!
    if (inString) {
      if (escaped) {
        result += ch
        escaped = false
      } else if (ch === '\\') {
        result += ch
        escaped = true
      } else if (ch === '"') {
        result += ch
        inString = false
      } else if (ch === '\n') {
        result += '\\n'
      } else if (ch === '\r') {
        result += '\\r'
      } else if (ch === '\t') {
        result += '\\t'
      } else if (ch.charCodeAt(0) < 0x20) {
        result += ' '
      } else {
        result += ch
      }
    } else {
      if (ch === '"') inString = true
      result += ch
    }
  }
  return result
}

/**
 * Attempt to close a truncated JSON object/array by tracking open braces/brackets
 * and dropping any trailing partial key/value token.
 */
export function repairTruncatedJson(candidate: string): string | null {
  const startIdx = (() => {
    const obj = candidate.indexOf('{')
    const arr = candidate.indexOf('[')
    if (obj < 0 && arr < 0) return -1
    if (obj < 0) return arr
    if (arr < 0) return obj
    return Math.min(obj, arr)
  })()
  if (startIdx < 0) return null

  const sliced = sanitizeJsonText(candidate.slice(startIdx)).trim()
  if (!sliced) return null

  const stack: Array<'{' | '['> = []
  let inString = false
  let escaped = false
  let lastCleanEnd = -1

  for (let i = 0; i < sliced.length; i++) {
    const ch = sliced[i]!
    if (inString) {
      if (escaped) {
        escaped = false
      } else if (ch === '\\') {
        escaped = true
      } else if (ch === '"') {
        inString = false
        lastCleanEnd = i
      }
      continue
    }
    if (ch === '"') {
      inString = true
    } else if (ch === '{' || ch === '[') {
      stack.push(ch)
    } else if (ch === '}' || ch === ']') {
      const expected = ch === '}' ? '{' : '['
      if (stack[stack.length - 1] === expected) {
        stack.pop()
        lastCleanEnd = i
      }
    } else if (ch === ',' || /[0-9eE+\-.truefalsn]/.test(ch)) {
      if (ch !== ',') lastCleanEnd = i
    }
  }

  // First try closing directly if still inside a string or missing closers
  const closeWith = (body: string): string => {
    let trimmed = body.trimEnd()
    // Remove trailing dangling commas or colons or incomplete key
    trimmed = trimmed.replace(/,\s*$/, '')
    trimmed = trimmed.replace(/:\s*$/, ': null')
    const st: Array<'{' | '['> = []
    let str = false
    let esc = false
    for (let i = 0; i < trimmed.length; i++) {
      const c = trimmed[i]!
      if (str) {
        if (esc) esc = false
        else if (c === '\\') esc = true
        else if (c === '"') str = false
      } else if (c === '"') {
        str = true
      } else if (c === '{' || c === '[') {
        st.push(c)
      } else if (c === '}' && st[st.length - 1] === '{') {
        st.pop()
      } else if (c === ']' && st[st.length - 1] === '[') {
        st.pop()
      }
    }
    if (str) trimmed += '"'
    trimmed = trimmed.replace(/,\s*$/, '')
    while (st.length > 0) {
      const open = st.pop()!
      trimmed += open === '{' ? '}' : ']'
    }
    return stripTrailingJsonCommas(trimmed)
  }

  const attempts: string[] = [closeWith(sliced)]
  if (lastCleanEnd > 0 && lastCleanEnd < sliced.length - 1) {
    attempts.push(closeWith(sliced.slice(0, lastCleanEnd + 1)))
  }
  // Drop back to the last comma outside quotes (removes trailing incomplete property/item)
  let inS = false
  let esc = false
  let lastComma = -1
  for (let i = 0; i < sliced.length; i++) {
    const c = sliced[i]!
    if (inS) {
      if (esc) esc = false
      else if (c === '\\') esc = true
      else if (c === '"') inS = false
    } else if (c === '"') {
      inS = true
    } else if (c === ',') {
      lastComma = i
    }
  }
  if (lastComma > 0) {
    attempts.push(closeWith(sliced.slice(0, lastComma)))
  }

  for (const attempt of attempts) {
    try {
      JSON.parse(attempt)
      return attempt
    } catch {
      // keep trying
    }
  }
  return null
}

/** Extract one or more `RawImportedReplay` objects from noisy LLM output. */
export function extractJsonPayloadFromAiText(rawText: string): ExtractJsonResult {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim()
  if (!trimmed) {
    return { ok: false, error: 'Empty input' }
  }

  const candidates: string[] = []
  // Prefer fenced ```json ... ``` blocks first
  const fenceRe = /```(?:json|JSON)?\s*([\s\S]*?)```/g
  let m: RegExpExecArray | null
  while ((m = fenceRe.exec(trimmed)) !== null) {
    if (m[1]?.trim()) candidates.push(m[1].trim())
  }
  // Handle unclosed ```json fence (truncated output)
  const openFenceMatch = trimmed.match(/```(?:json|JSON)?\s*([\s\S]+)$/)
  if (openFenceMatch?.[1]?.trim()) {
    candidates.push(openFenceMatch[1].trim())
  }
  candidates.push(trimmed)

  // Also attempt slicing outermost [ ... ] or { ... }
  const firstArr = trimmed.indexOf('[')
  const lastArr = trimmed.lastIndexOf(']')
  if (firstArr >= 0 && lastArr > firstArr) {
    candidates.push(trimmed.slice(firstArr, lastArr + 1))
  }
  const firstObj = trimmed.indexOf('{')
  const lastObj = trimmed.lastIndexOf('}')
  if (firstObj >= 0 && lastObj > firstObj) {
    candidates.push(trimmed.slice(firstObj, lastObj + 1))
  }

  const isReplayObject = (val: unknown): val is RawImportedReplay => {
    if (!val || typeof val !== 'object' || Array.isArray(val)) return false
    const o = val as Record<string, unknown>
    return (
      'players' in o ||
      'phases' in o ||
      'scriptName' in o ||
      'title' in o ||
      'winner' in o ||
      'demonBluffs' in o ||
      'schema' in o
    )
  }

  const tryParseResult = (jsonStr: string): ExtractJsonResult | null => {
    try {
      const parsed: unknown = JSON.parse(jsonStr)
      if (Array.isArray(parsed)) {
        const objects = parsed.filter(isReplayObject)
        if (objects.length > 0) return { ok: true, items: objects }
      } else if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>
        if (Array.isArray(obj.replays)) {
          const objects = obj.replays.filter(isReplayObject)
          if (objects.length > 0) return { ok: true, items: objects }
        }
        if (Array.isArray(obj.games)) {
          const objects = obj.games.filter(isReplayObject)
          if (objects.length > 0) return { ok: true, items: objects }
        }
        if (isReplayObject(obj)) return { ok: true, items: [obj] }
      }
    } catch {
      return null
    }
    return null
  }

  // Build candidate priority: closed fences -> open fence (truncated) -> full text
  const primaryCandidates: string[] = []
  const fenceClosedRe = /```(?:json|JSON)?\s*([\s\S]*?)```/g
  let fc: RegExpExecArray | null
  while ((fc = fenceClosedRe.exec(trimmed)) !== null) {
    if (fc[1]?.trim()) primaryCandidates.push(fc[1].trim())
  }
  const openFence = trimmed.match(/```(?:json|JSON)?\s*([\s\S]+)$/)
  if (openFence?.[1]?.trim()) {
    primaryCandidates.push(openFence[1].trim())
  }
  primaryCandidates.push(trimmed)

  for (const candidate of primaryCandidates) {
    const sanitized = sanitizeJsonText(candidate)
    const attempts = [candidate, stripTrailingJsonCommas(candidate), sanitized, stripTrailingJsonCommas(sanitized)]
    for (const attempt of attempts) {
      const hit = tryParseResult(attempt)
      if (hit) return hit
    }
  }

  // Repair truncated outer JSON BEFORE falling back to inner `[...]` / `{...}` slicing
  for (const candidate of primaryCandidates) {
    const repaired = repairTruncatedJson(candidate)
    if (!repaired) continue
    const hit = tryParseResult(repaired)
    if (hit) return hit
  }

  // Fallback: slice outermost `[ ... ]` or `{ ... }` (ignoring matches nested inside malformed wrappers)
  for (const candidate of candidates) {
    const sanitized = sanitizeJsonText(candidate)
    const attempts = [candidate, stripTrailingJsonCommas(candidate), sanitized, stripTrailingJsonCommas(sanitized)]
    for (const attempt of attempts) {
      const hit = tryParseResult(attempt)
      if (hit) return hit
    }
  }

  return { ok: false, error: 'Unable to parse valid JSON from AI response' }
}

/** Build a lookup index over all canonical, localized, and Wiki-alias names of a script's roles. */
export function buildScriptRoleMatcher(roles: readonly RoleDef[]): {
  match: (rawName: string | undefined) => RoleDef | undefined
  lookupKeysByRoleId: Map<string, string[]>
} {
  const exactMap = new Map<string, RoleDef>()
  const lookupKeysByRoleId = new Map<string, string[]>()

  const register = (key: string | undefined, role: RoleDef) => {
    if (!key) return
    const norm = normalizeLookupKey(key)
    if (!norm) return
    if (!exactMap.has(norm)) exactMap.set(norm, role)
  }

  for (const role of roles) {
    const keys = new Set<string>()
    const addKey = (val: string | undefined) => {
      if (!val) return
      const trimmed = val.trim()
      if (!trimmed) return
      keys.add(trimmed)
      register(trimmed, role)
    }
    addKey(role.id)
    addKey(role.name)
    addKey(localizeRoleName(role, 'zh-CN'))
    addKey(localizeRoleName(role, 'en'))
    const wiki = lookupWikiRole(role)
    if (wiki) {
      addKey(wiki.name)
      for (const alias of wiki.aliases ?? []) addKey(alias)
    }
    lookupKeysByRoleId.set(
      role.id,
      Array.from(keys).sort((a, b) => b.length - a.length),
    )
  }

  return {
    match(rawName: string | undefined) {
      if (!rawName) return undefined
      const cleaned = rawName.trim().replace(/^@+/, '').trim()
      if (!cleaned) return undefined
      const direct = exactMap.get(normalizeLookupKey(cleaned))
      if (direct) return direct
      // Handle minor suffix decoration such as "能力" or "角色"
      const stripped = cleaned.replace(/(?:的能力|能力|角色)$/u, '').trim()
      if (stripped && stripped !== cleaned) {
        return exactMap.get(normalizeLookupKey(stripped))
      }
      return undefined
    },
    lookupKeysByRoleId,
  }
}

function normalizeWinner(
  rawWinner: string | undefined,
  rawNote?: string,
): { winner: 'good' | 'evil' | 'other' | 'unset'; note?: string } {
  const raw = (rawWinner ?? '').trim()
  const w = raw.toLowerCase()
  const note = rawNote?.trim() || undefined
  if (!w || w === 'unset' || w === 'none' || w === '未设定' || w === '未知' || w === '进行中') {
    return { winner: 'unset', note }
  }
  if (
    w === 'good' ||
    ((/善良|好人|\bgood\b/.test(w)) && !/(?:非善良|不是善良|非好人|not\s+good)/.test(w) && !/(?:邪恶|坏人|\bevil\b)/.test(w))
  ) {
    return { winner: 'good', note }
  }
  if (
    w === 'evil' ||
    ((/邪恶|坏人|\bevil\b/.test(w)) && !/(?:非邪恶|不是邪恶|非坏人|not\s+evil)/.test(w))
  ) {
    return { winner: 'evil', note }
  }
  if (/平局|和局|自定义|第三方|其他|\b(?:other|draw|tie)\b/.test(w)) {
    return {
      winner: 'other',
      note: note ?? (/平局|和局|\b(?:draw|tie)\b/.test(w) ? '平局' : raw),
    }
  }
  return { winner: 'unset', note }
}

function parsePhaseDescriptor(
  raw: RawImportedPhase,
  fallbackIndexByKind: Record<PhaseKind, number>,
): { kind: PhaseKind; index: number; label?: string } {
  const rawKind = (raw.kind ?? '').trim().toLowerCase()
  const label = typeof raw.label === 'string' ? raw.label.trim() : ''

  let kind: PhaseKind | null = null
  if (rawKind === 'setup' || rawKind === 'prep' || rawKind === '准备' || rawKind === '准备阶段') {
    kind = 'setup'
  } else if (rawKind === 'night' || rawKind === '夜' || rawKind === '夜晚') {
    kind = 'night'
  } else if (rawKind === 'day' || rawKind === '天' || rawKind === '白天') {
    kind = 'day'
  } else if (
    rawKind === 'end' ||
    rawKind === 'ending' ||
    rawKind === 'finish' ||
    rawKind === '结算' ||
    rawKind === '结束' ||
    rawKind === '终局'
  ) {
    kind = 'end'
  } else if (/准备|setup|prep/i.test(label)) {
    kind = 'setup'
  } else if (/结束|结算|终局|\bend(?:ing)?\b/i.test(label)) {
    kind = 'end'
  } else if (/夜|night/i.test(label)) {
    kind = 'night'
  } else if (/天|昼|day/i.test(label)) {
    kind = 'day'
  } else {
    kind = 'day'
  }

  let index =
    typeof raw.index === 'number' && Number.isInteger(raw.index) && raw.index > 0
      ? raw.index
      : 0
  if (index <= 0) {
    const labelNum = label.match(/(\d+)/)
    if (labelNum) index = Number.parseInt(labelNum[1]!, 10)
  }
  if (index <= 0) {
    index = kind === 'setup' || kind === 'end' ? 1 : fallbackIndexByKind[kind] + 1
  }
  fallbackIndexByKind[kind] = Math.max(fallbackIndexByKind[kind], index)

  return { kind, index, ...(label ? { label } : {}) }
}

function normalizePhaseDisplayLabel(kind: PhaseKind, index: number, rawLabel?: string): string {
  if (rawLabel?.trim()) return rawLabel.trim()
  if (kind === 'setup') return '准备阶段'
  if (kind === 'night') return `第 ${index} 夜`
  if (kind === 'day') return `第 ${index} 天`
  return `结束`
}

const CONTEXT_ROLE_BEFORE_PATTERNS: readonly RegExp[] = [
  /(获得了|失去了|获得|失去|声称自己是|声称是|自称是|假装是|变成了|现在是|成为|认知覆盖是|以为自己是|以为是|其实是|实际是|真实角色是|告知|得知了?|展示了?|选择了?|伪装成|变身为?|转为|是|gained\s+the\s+ability\s+of|lost\s+the\s+ability\s+of|became|is\s+now|claims?\s+(?:to\s+be\s+)?)\s*(?:善良阵营的|邪恶阵营的|善良的|邪恶的|good|evil)?\s*/giu,
]

function isInsideExistingMention(text: string, idx: number): boolean {
  if (idx <= 0) return false
  const prev = text[idx - 1]
  if (prev === '@') return true
  if (idx >= 2 && text[idx - 2] === '@' && prev === '#') return true
  // Scan back to check if inside `@#playerId` token
  let cursor = idx - 1
  while (cursor >= 0 && /[A-Za-z0-9_-]/.test(text[cursor]!)) {
    cursor -= 1
  }
  if (cursor >= 1 && text[cursor - 1] === '@' && text[cursor] === '#') {
    return true
  }
  return false
}

const PROTECTED_DOMAIN_TERMS: readonly string[] = [
  '说书人',
  '准备阶段',
  '善良阵营',
  '邪恶阵营',
  '全体玩家',
  '善良玩家',
  '邪恶玩家',
  '认知覆盖',
  '外来者',
  '旅行者',
  '死亡',
  '复活',
  '处决',
  '中毒',
  '醉酒',
  '疯狂',
  '白天',
  '夜晚',
  '镇民',
  '爪牙',
  '恶魔',
  '传奇',
  '能力',
  '选择',
  '得知',
  '告知',
  '展示',
  '提名',
  '投票',
  '获胜',
  '胜利',
  '声称',
  '因为',
  '由于',
  '没有',
  '不会',
  '恢复',
  '解除',
  '伪装',
  '杀死',
  '杀害',
  '击杀',
  '死于',
  '投毒',
  '下毒',
  '变成',
  '变为',
  '转为',
  '现在是',
  '获得了',
  '失去了',
  '昨晚',
  '平安夜',
  '好人',
  '坏人',
  '善良',
  '邪恶',
  '自称',
  '代替',
  '试图',
]

const MECHANIC_ANNOUNCE_RE =
  /(?:死亡|复活|处决|杀死|杀害|击杀|刀杀|斩杀|毒死|炸死|带走|死于|中毒|醉酒|疯狂|投毒|下毒|灌醉|致疯|恢复|解除|酒醒|获得|失去|失能|现在是|变成|变为|变回|转为|转变|成为|改成|认知覆盖|以为自己是|提名|投票|得票|上票|票数|获胜|胜利|平局|平安夜|选择|得知|告知|展示|伪装|声称|自称|私聊|昨晚|场上|说书人|全体玩家|镇民们|外来者们|爪牙们|恶魔们|善良玩家|邪恶玩家|died|executed|killed|slain|revived|resurrected|poisoned|drunk|mad\b|sober|gained|lost\s+the\s+ability|became|is\s+now|turned|nominated|voted|votes\b|wins\b|winner|draw\b|chose|learned|showed|claimed|storyteller|all\s+players|last\s+night)/i

const PURE_CHAT_SPEECH_RE =
  /^(?:@#[^\s]+\s*)(?:说|发言|表示|认为|问|答|喊|吐槽|自爆|解释|补充)(?:\s*[：:])/
const PURE_CHAT_SPEECH_EN_RE =
  /^(?:@#[^\s]+\s*)(?:said|says|asked|replied|claimed\s+in\s+chat|spoke)(?:\s*[:：,])/i

function parseRawEventItem(item: unknown): {
  rawText: string
  explicitType?: ImportedEventTypeId
} {
  if (typeof item === 'string') {
    return { rawText: item.trim() }
  }
  if (item && typeof item === 'object' && !Array.isArray(item)) {
    const obj = item as { text?: unknown; type?: unknown; typeId?: unknown }
    const rawText = typeof obj.text === 'string' ? obj.text.trim() : ''
    const hint = (
      typeof obj.typeId === 'string'
        ? obj.typeId
        : typeof obj.type === 'string'
          ? obj.type
          : ''
    )
      .trim()
      .toLowerCase()
    const explicitType: ImportedEventTypeId | undefined =
      hint === 'announce' ||
      hint === 'action' ||
      hint === 'death' ||
      hint === 'execution' ||
      hint === 'nomination' ||
      hint === 'poison' ||
      hint === 'drunk' ||
      hint === 'mad' ||
      hint === 'revive' ||
      hint === 'ability'
        ? 'announce'
        : hint === 'custom' || hint === 'note' || hint === 'chat'
          ? 'custom'
          : undefined
    return { rawText, explicitType }
  }
  return { rawText: '' }
}

/**
 * Classify an imported event into `'announce'` (【宣告】 — game mechanics & storyteller rulings)
 * vs `'custom'` (【自定义】 — pure freeform chatter/notes).
 */
export function classifyImportedEvent(
  normalizedText: string,
  explicitType?: ImportedEventTypeId,
): ImportedEventTypeId {
  if (explicitType) return explicitType
  const clean = normalizedText.trim()
  if (!clean) return 'custom'
  const isPureChat =
    PURE_CHAT_SPEECH_RE.test(clean) || PURE_CHAT_SPEECH_EN_RE.test(clean)
  if (isPureChat && !MECHANIC_ANNOUNCE_RE.test(clean.replace(/^(?:@#[^\s]+\s*)(?:说|发言|表示|认为|问|答|喊|吐槽|自爆|解释|补充|said|says|asked|replied|spoke)\s*[：:,]\s*/i, ''))) {
    return 'custom'
  }
  if (MECHANIC_ANNOUNCE_RE.test(clean)) return 'announce'
  if (/@#[A-Za-z0-9_-]+/.test(clean) && /@[^#\s，,。；;！!？?]+/.test(clean)) {
    return 'announce'
  }
  return 'custom'
}

/**
 * Normalize an imported event string into native `@#pX` and `@RoleName` syntax
 * while protecting script role names and core BOTC terms from short-nickname collisions.
 */
export function normalizeImportedEventText(
  rawText: string,
  players: readonly Pick<ImportedSeatDraft, 'id' | 'seatIndex' | 'name'>[],
  roles: readonly RoleDef[],
): string {
  let out = rawText.trim()
  if (!out) return ''

  const sortedPlayers = players
    .filter((p) => p.name.trim().length > 0)
    .slice()
    .sort((a, b) => b.name.trim().length - a.name.trim().length)

  // Step 1: Replace `Nickname(Role)[Gained]` or `Nickname(Role/Override)` directly with `@#pX`
  // so `EventLogText` does not render duplicate parenthetical role names.
  for (const player of sortedPlayers) {
    const escapedName = escapeRegExp(player.name.trim())
    const parenRe = new RegExp(
      `(?<![@#\\w])${escapedName}\\s*[（(][^）)\\n]{1,28}[）)](?:\\s*[\\[［][^\\]］\\n]{1,16}[\\]］])?`,
      'g',
    )
    out = out.replace(parenRe, `@#${player.id}`)
  }

  // Step 2: Build role alias map & protect role names / core domain terms from short-nickname corruption.
  const roleAliasEntries: Array<{ key: string; canonical: string; isAscii: boolean }> = []
  const protectedTokens = new Set<string>(PROTECTED_DOMAIN_TERMS)
  for (const r of roles) {
    const zh = localizeRoleName(r, 'zh-CN').trim()
    const en = localizeRoleName(r, 'en').trim()
    const canonical = zh || r.name.trim()
    const addRoleKey = (candidate: string | undefined, targetCanonical: string) => {
      const k = candidate?.trim()
      if (!k || k.length < 2) return
      protectedTokens.add(k)
      roleAliasEntries.push({
        key: k,
        canonical: targetCanonical,
        isAscii: /^[A-Za-z0-9_.\s-]+$/.test(k),
      })
    }
    addRoleKey(r.name, canonical)
    addRoleKey(zh, canonical)
    addRoleKey(en, en || canonical)
    const wiki = lookupWikiRole(r)
    if (wiki) {
      addRoleKey(wiki.name, canonical)
      for (const alias of wiki.aliases ?? []) {
        addRoleKey(alias, canonical)
      }
    }
  }
  const exactPlayerNames = new Set(players.map((p) => p.name.trim()))
  const maxPlayerNameLen = sortedPlayers.reduce(
    (max, p) => Math.max(max, p.name.trim().length),
    0,
  )
  const sentinels: string[] = []
  const protectTerms = Array.from(protectedTokens)
    .filter((tok) => tok.length >= 2 && !exactPlayerNames.has(tok))
    .sort((a, b) => b.length - a.length)

  if (maxPlayerNameLen > 0 && sortedPlayers.some((p) => p.name.trim().length <= 3)) {
    for (const term of protectTerms) {
      if (!out.includes(term)) continue
      const hasShortPlayerInside = sortedPlayers.some((p) => {
        const pn = p.name.trim()
        return pn.length > 0 && pn.length < term.length && term.includes(pn)
      })
      if (!hasShortPlayerInside) continue
      const escaped = escapeRegExp(term)
      const isAscii = /^[A-Za-z0-9_.\s-]+$/.test(term)
      const re = isAscii
        ? new RegExp(`(?<![@#A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`, 'g')
        : new RegExp(escaped, 'g')
      out = out.replace(re, (match, offset: number, full: string) => {
        if (isInsideExistingMention(full, offset)) return match
        const idx = sentinels.length
        sentinels.push(match)
        return `\uE000P${idx}\uE001`
      })
    }
  }

  // Step 2b: Replace remaining standalone nickname mentions (longest first, skipping existing `@#` tokens).
  for (const player of sortedPlayers) {
    const name = player.name.trim()
    // Still skip bare 1-char digits to avoid breaking `第 1 夜` / `投票：1-3-4`.
    if (name.length === 1 && /\d/.test(name)) continue
    const escapedName = escapeRegExp(name)
    const isAscii = /^[A-Za-z0-9_.\s-]+$/.test(name)
    const nameRe = isAscii
      ? new RegExp(`(?<![@#A-Za-z0-9_])${escapedName}(?![A-Za-z0-9_])`, 'g')
      : new RegExp(escapedName, 'g')
    out = out.replace(nameRe, (match, offset: number, full: string) => {
      if (isInsideExistingMention(full, offset)) return match
      if (full[offset - 1] === '@' || full[offset - 1] === '#') return match
      // Skip lowercase English pronouns/articles `a` / `i` inside English prose sentences.
      if (name.length === 1 && (name === 'a' || name === 'i')) {
        const ctxWindow = full.slice(Math.max(0, offset - 3), offset + 4)
        if (/[A-Za-z]\s+[ai]\s+[A-Za-z]/.test(ctxWindow)) return match
      }
      return `@#${player.id}`
    })
  }

  // Restore protected role names / domain terms
  if (sentinels.length > 0) {
    out = out.replace(/\uE000P(\d+)\uE001/g, (_m, idxStr: string) => {
      return sentinels[Number.parseInt(idxStr, 10)] ?? ''
    })
  }

  // Step 3: Replace explicit `X号玩家` / `X号` seat references when seat exists.
  const seatByNum = new Map(players.map((p) => [p.seatIndex + 1, p]))
  out = out.replace(/(?<![@#\d])(\d{1,2})\s*号(?:玩家)?/g, (match, numStr: string, offset: number, full: string) => {
    if (isInsideExistingMention(full, offset)) return match
    const seat = seatByNum.get(Number.parseInt(numStr, 10))
    return seat ? `@#${seat.id}` : match
  })

  // Step 4: Prefix recognized script role names (incl. Wiki aliases) with `@` inside unambiguous BOTC phrasing.
  if (roleAliasEntries.length > 0) {
    const dedupedRoles = new Map<string, { key: string; canonical: string; isAscii: boolean }>()
    for (const entry of roleAliasEntries) {
      if (!dedupedRoles.has(entry.key)) dedupedRoles.set(entry.key, entry)
    }
    const sortedRoleEntries = Array.from(dedupedRoles.values()).sort(
      (a, b) => b.key.length - a.key.length,
    )
    const roleSentinels: string[] = []

    for (const entry of sortedRoleEntries) {
      const escaped = escapeRegExp(entry.key)
      const re = entry.isAscii
        ? new RegExp(`(?<![@#A-Za-z0-9_])${escaped}(?![A-Za-z0-9_])`, 'g')
        : new RegExp(`(?<![@#\\w])${escaped}`, 'g')
      out = out.replace(re, (match, offset: number, full: string) => {
        if (isInsideExistingMention(full, offset)) return match
        const prevChar = full[offset - 1]
        if (prevChar === '@') return match
        const prefix = full.slice(Math.max(0, offset - 18), offset)
        const hasContext =
          CONTEXT_ROLE_BEFORE_PATTERNS.some((p) => {
            p.lastIndex = 0
            const m = p.exec(prefix)
            return m !== null && m.index + m[0].length >= prefix.length - 1
          }) ||
          /(?:^|[：:、，,\s/「『“"])\s*$/.test(prefix) ||
          /(?:得知了?|告知了?|展示了?|选择了?|变成了?|成为了?|变为了?|转为|现在是|伪装成|扮演|是)\s*$/.test(prefix)
        if (!hasContext) return match
        const idx = roleSentinels.length
        roleSentinels.push(`@${entry.canonical}`)
        return `\uE002R${idx}\uE003`
      })
    }

    if (roleSentinels.length > 0) {
      out = out.replace(/\uE002R(\d+)\uE003/g, (_m, idxStr: string) => {
        return roleSentinels[Number.parseInt(idxStr, 10)] ?? ''
      })
    }

    // Collapse accidental double spaces right around newly tagged `@Role` when flanked by `的`
    out = out.replace(/获得了\s+(@[^\s，,。；;的]+)\s+的能力/g, '获得了$1的能力')
    out = out.replace(/失去了\s+(@[^\s，,。；;的]+)\s+的能力/g, '失去了$1的能力')
    out = out.replace(
      /(现在是|变成了?|成为了?)\s*(善良阵营的|邪恶阵营的|善良的|邪恶的)?\s*(@[^\s，,。；;]+)/g,
      (_m, _verb: string, align: string | undefined, roleTok: string) =>
        `现在是${align ?? ''}${roleTok}`,
    )
  }

  return out
}

/** Re-compute issues and normalized event texts for an edited draft. */
export function recomputeDraftIssues(
  draft: ImportedReplayDraft,
  script: ScriptSnapshot,
  options?: { renormalizeEvents?: boolean },
): ImportedReplayDraft {
  const roleById = new Map(script.roles.map((r) => [r.id, r]))
  const issues: ImportDraftIssue[] = []

  if (draft.players.length === 0) {
    issues.push({
      id: 'issue-empty-players',
      severity: 'warning',
      scope: 'seat',
      rawText: '',
      messageKey: 'emptyPlayers',
    })
  }

  for (const player of draft.players) {
    if (!player.roleId && player.rawRoleText) {
      issues.push({
        id: `issue-seat-${player.id}`,
        severity: 'warning',
        scope: 'seat',
        targetId: player.id,
        rawText: player.rawRoleText,
        messageKey: 'unmatchedRole',
        detail: player.name,
      })
    } else if (player.roleId && !roleById.has(player.roleId)) {
      issues.push({
        id: `issue-seat-${player.id}`,
        severity: 'warning',
        scope: 'seat',
        targetId: player.id,
        rawText: player.rawRoleText ?? player.roleId,
        messageKey: 'unmatchedRole',
        detail: player.name,
      })
    }
    if (!player.cognitiveOverrideRoleId && player.rawOverrideText) {
      issues.push({
        id: `issue-override-${player.id}`,
        severity: 'warning',
        scope: 'override',
        targetId: player.id,
        rawText: player.rawOverrideText,
        messageKey: 'unmatchedOverrideRole',
        detail: player.name,
      })
    }
  }

  for (const rawBluff of draft.rawDemonBluffs) {
    issues.push({
      id: `issue-bluff-${rawBluff}`,
      severity: 'warning',
      scope: 'bluff',
      rawText: rawBluff,
      messageKey: 'unmatchedBluffRole',
    })
  }

  const totalEvents = draft.phases.reduce((acc, p) => acc + p.events.length, 0)
  if (totalEvents === 0) {
    issues.push({
      id: 'issue-empty-events',
      severity: 'info',
      scope: 'event',
      rawText: '',
      messageKey: 'emptyEvents',
    })
  }

  const nextPhases = options?.renormalizeEvents
    ? draft.phases.map((phase) => ({
        ...phase,
        events: phase.events.map((ev) => {
          const text = normalizeImportedEventText(ev.rawText, draft.players, script.roles)
          return {
            ...ev,
            text,
            typeId: ev.typeLocked ? ev.typeId : classifyImportedEvent(text),
          }
        }),
      }))
    : draft.phases

  return {
    ...draft,
    phases: nextPhases,
    issues,
  }
}

/**
 * Parse a single `RawImportedReplay` against a target `ScriptSnapshot`.
 * Reused for zero-AI-cost script switching and re-matching inside the review workbench.
 */
export function parseRawReplayForScript(
  raw: RawImportedReplay,
  script: ScriptSnapshot,
  options?: { defaultTitle?: string; idPrefix?: string; draftIndex?: number },
): ImportedReplayDraft {
  const matcher = buildScriptRoleMatcher(script.roles)
  const prefix = options?.idPrefix ?? 'imp'
  const draftIdx = options?.draftIndex ?? 0
  const draftId = `${prefix}-${draftIdx + 1}`
  const rawPlayers = Array.isArray(raw.players) ? raw.players : []
  const players: ImportedSeatDraft[] = rawPlayers.map((p, pIdx) => {
    const seatNum =
      typeof p.seat === 'number' && Number.isInteger(p.seat) && p.seat > 0
        ? p.seat
        : pIdx + 1
    const seatIndex = seatNum - 1
    const name = (typeof p.name === 'string' && p.name.trim()) || `${seatNum}号玩家`
    const matchedRole = matcher.match(p.role)
    const matchedOverride = matcher.match(p.overrideRole)
    return {
      id: `p${seatNum}`,
      seatIndex,
      name,
      ...(matchedRole ? { roleId: matchedRole.id } : {}),
      ...(!matchedRole && p.role?.trim() ? { rawRoleText: p.role.trim() } : {}),
      ...(matchedOverride ? { cognitiveOverrideRoleId: matchedOverride.id } : {}),
      ...(!matchedOverride && p.overrideRole?.trim()
        ? { rawOverrideText: p.overrideRole.trim() }
        : {}),
    }
  })

  // Ensure deterministic p1..pN IDs aligned with sorted ascending seatIndex
  players.sort((a, b) => a.seatIndex - b.seatIndex)
  const normalizedPlayers = players.map((p, idx) => ({
    ...p,
    id: `p${idx + 1}`,
    seatIndex: idx,
  }))

  // Backfill missing starting roles from early setup / night 1 / day 1 `Nickname(Role/Override)` mentions
  const earlyPhases = (Array.isArray(raw.phases) ? raw.phases : []).filter((ph) => {
    const k = (ph.kind ?? '').trim().toLowerCase()
    const idx = typeof ph.index === 'number' ? ph.index : 0
    return k === 'setup' || k === 'prep' || ((k === 'night' || k === 'day') && idx <= 1)
  })
  if (normalizedPlayers.some((p) => !p.roleId)) {
    for (const ph of earlyPhases) {
      if (!Array.isArray(ph.events)) continue
      for (const rawItem of ph.events) {
        const { rawText } = parseRawEventItem(rawItem)
        if (!rawText) continue
        for (const seat of normalizedPlayers) {
          if (seat.roleId) continue
          const escaped = escapeRegExp(seat.name.trim())
          if (!escaped) continue
          const m = rawText.match(
            new RegExp(`${escaped}\\s*[（(]([^）)/\\n]{2,16})(?:\\/([^）)/\\n]{2,16}))?[）)]`),
          )
          if (!m) continue
          const hit = matcher.match(m[1])
          if (hit) {
            seat.roleId = hit.id
            delete seat.rawRoleText
          }
          if (m[2] && !seat.cognitiveOverrideRoleId) {
            const ov = matcher.match(m[2])
            if (ov) {
              seat.cognitiveOverrideRoleId = ov.id
              delete seat.rawOverrideText
            }
          }
        }
      }
    }
  }

  const demonBluffRoleIds: string[] = []
  const rawDemonBluffs: string[] = []
  if (Array.isArray(raw.demonBluffs)) {
    for (const item of raw.demonBluffs) {
      if (typeof item !== 'string' || !item.trim()) continue
      const hit = matcher.match(item)
      if (hit) {
        if (!demonBluffRoleIds.includes(hit.id) && demonBluffRoleIds.length < 3) {
          demonBluffRoleIds.push(hit.id)
        }
      } else {
        rawDemonBluffs.push(item.trim())
      }
    }
  }

  const fallbackIndexByKind: Record<PhaseKind, number> = {
    setup: 1,
    night: 0,
    day: 0,
    end: 0,
  }
  const rawPhases = Array.isArray(raw.phases) ? raw.phases : []
  let seenSetupPhase = false
  const phases: ImportedPhaseDraft[] = rawPhases.map((ph, phIdx) => {
    const desc = parsePhaseDescriptor(ph, fallbackIndexByKind)
    let phaseId: string
    if (desc.kind === 'setup') {
      phaseId = seenSetupPhase ? `phase-setup-${phIdx}` : 'phase-setup'
      seenSetupPhase = true
    } else {
      phaseId = `phase-${desc.kind}-${desc.index}-${phIdx}`
    }
    const rawEvents = Array.isArray(ph.events) ? ph.events : []
    const events: ImportedEventDraft[] = rawEvents
      .map(parseRawEventItem)
      .filter((item) => Boolean(item.rawText))
      .map((item, evIdx) => {
        const text = normalizeImportedEventText(
          item.rawText,
          normalizedPlayers,
          script.roles,
        )
        const typeId = classifyImportedEvent(text, item.explicitType)
        return {
          id: `${phaseId}-ev-${evIdx + 1}`,
          rawText: item.rawText,
          text,
          typeId,
          ...(item.explicitType ? { typeLocked: true } : {}),
        }
      })
    return {
      id: phaseId,
      kind: desc.kind,
      index: desc.index,
      label: normalizePhaseDisplayLabel(desc.kind, desc.index, desc.label),
      events,
    }
  })

  const win = normalizeWinner(raw.winner, raw.winnerNote)
  const scriptName =
    typeof raw.scriptName === 'string' && raw.scriptName.trim()
      ? raw.scriptName.trim()
      : undefined
  const title =
    (typeof raw.title === 'string' && raw.title.trim()) ||
    scriptName ||
    options?.defaultTitle ||
    script.name

  const draft: ImportedReplayDraft = {
    id: draftId,
    ...(scriptName ? { scriptName } : {}),
    title,
    ...(typeof raw.playedAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw.playedAt.trim())
      ? { playedAt: raw.playedAt.trim().slice(0, 10) }
      : {}),
    winner: win.winner,
    ...(win.note ? { winnerNote: win.note } : {}),
    demonBluffRoleIds,
    rawDemonBluffs,
    players: normalizedPlayers,
    phases,
    issues: [],
    rawReplay: raw,
  }
  return recomputeDraftIssues(draft, script)
}

/**
 * Parse raw AI text (single or multi-game JSON) against the selected complete script snapshot.
 */
export function parseImportedReplaysForScript(
  rawText: string,
  script: ScriptSnapshot,
  options?: { defaultTitle?: string; idPrefix?: string },
): ParseReplaysResult {
  const extracted = extractJsonPayloadFromAiText(rawText)
  if (!extracted.ok) return extracted

  const drafts = extracted.items.map((raw, draftIdx) =>
    parseRawReplayForScript(raw, script, {
      defaultTitle: options?.defaultTitle,
      idPrefix: options?.idPrefix,
      draftIndex: draftIdx,
    }),
  )

  return { ok: true, drafts }
}

function fuzzyEventDedupeKey(text: string): string {
  return text
    .replace(/[（(][^）)\n]{1,28}[）)]/g, '')
    .replace(/[［\[][^\]］\n]{1,16}[\]］]/g, '')
    .replace(/@#[A-Za-z0-9_-]+/g, (m) => m.slice(2))
    .replace(/@/g, '')
    .replace(/[\s。，,.;；:：!！?？"'“”‘’]+/g, '')
    .toLowerCase()
}

function dedupeRawPhases(
  basePhases: readonly RawImportedPhase[],
  nextPhases: readonly RawImportedPhase[],
): RawImportedPhase[] {
  const out: RawImportedPhase[] = basePhases.map((p) => ({
    ...p,
    events: Array.isArray(p.events) ? [...p.events] : [],
  }))
  const fallback: Record<PhaseKind, number> = { setup: 1, night: 0, day: 0, end: 0 }
  const descriptors = out.map((p) => parsePhaseDescriptor(p, fallback))
  for (const incoming of nextPhases) {
    const desc = parsePhaseDescriptor(incoming, fallback)
    const matchIdx = descriptors.findIndex(
      (d) => d.kind === desc.kind && d.index === desc.index,
    )
    const incomingEvents = Array.isArray(incoming.events) ? incoming.events : []
    if (matchIdx < 0) {
      out.push({ ...incoming, events: [...incomingEvents] })
      descriptors.push(desc)
      continue
    }
    const existing = out[matchIdx]!
    const existingEvents = Array.isArray(existing.events) ? existing.events : []
    const recentKeys = new Set(
      existingEvents
        .slice(-16)
        .map((item) => fuzzyEventDedupeKey(parseRawEventItem(item).rawText)),
    )
    for (const item of incomingEvents) {
      const k = fuzzyEventDedupeKey(parseRawEventItem(item).rawText)
      if (k && recentKeys.has(k)) continue
      existingEvents.push(item)
      if (k) recentKeys.add(k)
    }
    existing.events = existingEvents
  }
  return out
}

/** Merge a continuation slice batch into an existing draft while deduplicating overlapping boundary lines. */
export function mergeContinuationReplayDraft(
  base: ImportedReplayDraft,
  next: ImportedReplayDraft,
): ImportedReplayDraft {
  // Merge seats: backfill missing roles and append genuinely new seats seen in later slices.
  const mergedPlayers: ImportedSeatDraft[] = base.players.map((p) => ({ ...p }))
  const playerIdxByNormName = new Map<string, number>()
  mergedPlayers.forEach((p, idx) => {
    const norm = normalizeLookupKey(p.name)
    if (norm && !playerIdxByNormName.has(norm)) playerIdxByNormName.set(norm, idx)
  })
  for (const incomingSeat of next.players) {
    const norm = normalizeLookupKey(incomingSeat.name)
    const existingIdx = norm ? playerIdxByNormName.get(norm) : undefined
    if (existingIdx !== undefined) {
      const target = mergedPlayers[existingIdx]!
      if (!target.roleId && incomingSeat.roleId) {
        target.roleId = incomingSeat.roleId
        delete target.rawRoleText
      }
      if (!target.cognitiveOverrideRoleId && incomingSeat.cognitiveOverrideRoleId) {
        target.cognitiveOverrideRoleId = incomingSeat.cognitiveOverrideRoleId
        delete target.rawOverrideText
      }
    } else if (incomingSeat.name.trim()) {
      const newIdx = mergedPlayers.length
      mergedPlayers.push({
        ...incomingSeat,
        id: `p${newIdx + 1}`,
        seatIndex: newIdx,
      })
      if (norm) playerIdxByNormName.set(norm, newIdx)
    }
  }

  const mergedPhases: ImportedPhaseDraft[] = base.phases.map((p) => ({
    ...p,
    events: p.events.map((e) => ({ ...e })),
  }))

  for (const incomingPhase of next.phases) {
    const existing = mergedPhases.find(
      (p) => p.kind === incomingPhase.kind && p.index === incomingPhase.index,
    )
    if (!existing) {
      mergedPhases.push({
        ...incomingPhase,
        events: incomingPhase.events.map((e) => ({ ...e })),
      })
      continue
    }
    const recentKeys = new Set(
      existing.events.slice(-16).map((e) => fuzzyEventDedupeKey(e.rawText)),
    )
    for (const ev of incomingPhase.events) {
      const k = fuzzyEventDedupeKey(ev.rawText)
      if (k && recentKeys.has(k)) continue
      existing.events.push({
        ...ev,
        id: `${existing.id}-ev-${existing.events.length + 1}`,
      })
      if (k) recentKeys.add(k)
    }
  }

  const bluffs = Array.from(
    new Set([...base.demonBluffRoleIds, ...next.demonBluffRoleIds]),
  ).slice(0, 3)

  const baseRawPlayers = Array.isArray(base.rawReplay?.players) ? base.rawReplay!.players : []
  const nextRawPlayers = Array.isArray(next.rawReplay?.players) ? next.rawReplay!.players : []
  const mergedRawPlayers: RawImportedSeat[] = baseRawPlayers.map((p) => ({ ...p }))
  const rawNameSet = new Set(mergedRawPlayers.map((p) => normalizeLookupKey(p.name ?? '')))
  for (const np of nextRawPlayers) {
    const norm = normalizeLookupKey(np.name ?? '')
    if (norm && !rawNameSet.has(norm)) {
      mergedRawPlayers.push({ ...np, seat: mergedRawPlayers.length + 1 })
      rawNameSet.add(norm)
    }
  }

  const mergedRawReplay: RawImportedReplay | undefined =
    base.rawReplay || next.rawReplay
      ? {
          ...(base.rawReplay ?? {}),
          scriptName: base.rawReplay?.scriptName ?? next.rawReplay?.scriptName,
          title: base.rawReplay?.title || next.rawReplay?.title,
          playedAt: base.rawReplay?.playedAt ?? next.rawReplay?.playedAt,
          winner:
            base.rawReplay?.winner && base.rawReplay.winner !== 'unset'
              ? base.rawReplay.winner
              : next.rawReplay?.winner,
          winnerNote: base.rawReplay?.winnerNote ?? next.rawReplay?.winnerNote,
          demonBluffs: Array.from(
            new Set([
              ...(Array.isArray(base.rawReplay?.demonBluffs)
                ? base.rawReplay!.demonBluffs.filter((x): x is string => typeof x === 'string')
                : []),
              ...(Array.isArray(next.rawReplay?.demonBluffs)
                ? next.rawReplay!.demonBluffs.filter((x): x is string => typeof x === 'string')
                : []),
            ]),
          ),
          players: mergedRawPlayers,
          phases: dedupeRawPhases(
            Array.isArray(base.rawReplay?.phases) ? base.rawReplay!.phases : [],
            Array.isArray(next.rawReplay?.phases) ? next.rawReplay!.phases : [],
          ),
        }
      : undefined

  return {
    ...base,
    scriptName: base.scriptName ?? next.scriptName,
    title: base.title || next.title,
    playedAt: base.playedAt ?? next.playedAt,
    winner: base.winner !== 'unset' ? base.winner : next.winner,
    winnerNote: base.winnerNote ?? next.winnerNote,
    demonBluffRoleIds: bluffs,
    rawDemonBluffs: Array.from(
      new Set([...base.rawDemonBluffs, ...next.rawDemonBluffs]),
    ),
    players: mergedPlayers,
    phases: mergedPhases,
    issues: [...base.issues],
    ...(mergedRawReplay ? { rawReplay: mergedRawReplay } : {}),
  }
}

function extractActorAndTargetIds(
  text: string,
  players: readonly PlayerWithAlignment[],
  roles: readonly RoleDef[],
  validPlayerIds: ReadonlySet<string>,
): { actorPlayerIds?: string[]; targetPlayerIds?: string[] } {
  const mentionedIds: string[] = []
  const mentionRe = /@#([A-Za-z0-9_-]+)/g
  let mm: RegExpExecArray | null
  while ((mm = mentionRe.exec(text)) !== null) {
    const pid = mm[1]!
    if (validPlayerIds.has(pid) && !mentionedIds.includes(pid)) {
      mentionedIds.push(pid)
    }
  }
  const segments = parseLogText(text, { roles, players })
  const clauses = resolveSubjectClauses(segments, roles, players)
  const primary = clauses.find((c) => !c.isClaimedAction && c.playerIds.length > 0)
  if (primary?.causePlayerId && validPlayerIds.has(primary.causePlayerId)) {
    const targets = primary.playerIds.filter((id) => validPlayerIds.has(id))
    return {
      actorPlayerIds: [primary.causePlayerId],
      ...(targets.length > 0 ? { targetPlayerIds: targets } : {}),
    }
  }
  if (primary) {
    const actors = primary.playerIds.filter((id) => validPlayerIds.has(id))
    const actorSet = new Set(actors)
    const targets = mentionedIds.filter((id) => !actorSet.has(id)).slice(0, 6)
    return {
      ...(actors.length > 0 ? { actorPlayerIds: actors } : {}),
      ...(targets.length > 0 ? { targetPlayerIds: targets } : {}),
    }
  }
  if (mentionedIds.length === 0) return {}
  return {
    actorPlayerIds: [mentionedIds[0]!],
    ...(mentionedIds.length > 1 ? { targetPlayerIds: mentionedIds.slice(1, 7) } : {}),
  }
}

/** Diff before/after live statuses and timeline snapshots to show per-event auto-sync effect chips. */
export function deriveImportedEventEffects(
  previewMatch: Match,
  liveStatusSync: PlayerStatusSyncResult,
  previewTimeline: PlayerTimeline,
): Map<string, ImportedEventEffectSummary> {
  const result = new Map<string, ImportedEventEffectSummary>()
  const orderedEvents: GameEvent[] = []
  const seen = new Set<string>()
  for (const phase of previewMatch.phases) {
    for (const ev of previewMatch.events) {
      if (ev.phaseId !== phase.id) continue
      orderedEvents.push(ev)
      seen.add(ev.id)
    }
  }
  for (const ev of previewMatch.events) {
    if (!seen.has(ev.id)) orderedEvents.push(ev)
  }

  const gainedSig = (p: EffectivePlayer | undefined) =>
    (p?.gainedAbilities ?? []).map(gainedAbilityKey).join('|')

  for (let i = 0; i < orderedEvents.length; i += 1) {
    const ev = orderedEvents[i]!
    const nextEv = orderedEvents[i + 1]
    const statusBefore = liveStatusSync.statusBeforeEvent.get(ev.id)
    const statusAfter: Map<string, PlayerLiveStatus> = nextEv
      ? (liveStatusSync.statusBeforeEvent.get(nextEv.id) ?? liveStatusSync.byPlayerId)
      : liveStatusSync.byPlayerId
    const playersBefore =
      previewTimeline.playersBeforeEvent.get(ev.id) ?? previewTimeline.initialPlayers
    const playersAfter = nextEv
      ? (previewTimeline.playersBeforeEvent.get(nextEv.id) ?? previewTimeline.latestPlayers)
      : previewTimeline.latestPlayers
    const beforePlayerById = new Map(playersBefore.map((p) => [p.id, p]))

    const summary: ImportedEventEffectSummary = {
      diedPlayerIds: [],
      revivedPlayerIds: [],
      poisonedPlayerIds: [],
      drunkPlayerIds: [],
      madPlayerIds: [],
      roleChangedPlayerIds: [],
      alignmentChangedPlayerIds: [],
      gainedAbilityPlayerIds: [],
      lostAbilityPlayerIds: [],
    }

    for (const afterP of playersAfter) {
      const pid = afterP.id
      const sb = statusBefore?.get(pid)
      const sa = statusAfter.get(pid)
      if (!sb?.dead && sa?.dead) summary.diedPlayerIds.push(pid)
      if (sb?.dead && !sa?.dead) summary.revivedPlayerIds.push(pid)
      if (!sb?.conditions.includes('poisoned') && sa?.conditions.includes('poisoned')) {
        summary.poisonedPlayerIds.push(pid)
      }
      if (!sb?.conditions.includes('drunk') && sa?.conditions.includes('drunk')) {
        summary.drunkPlayerIds.push(pid)
      }
      if (!sb?.conditions.includes('mad') && sa?.conditions.includes('mad')) {
        summary.madPlayerIds.push(pid)
      }
      const beforeP = beforePlayerById.get(pid)
      if (beforeP) {
        if (
          beforeP.roleId !== afterP.roleId ||
          beforeP.cognitiveOverrideRoleId !== afterP.cognitiveOverrideRoleId
        ) {
          summary.roleChangedPlayerIds.push(pid)
        }
        if (beforeP.alignment !== afterP.alignment) {
          summary.alignmentChangedPlayerIds.push(pid)
        }
        const bCount = (beforeP.gainedAbilities ?? []).length
        const aCount = (afterP.gainedAbilities ?? []).length
        if (gainedSig(beforeP) !== gainedSig(afterP)) {
          if (aCount > bCount) summary.gainedAbilityPlayerIds.push(pid)
          else if (aCount < bCount) summary.lostAbilityPlayerIds.push(pid)
          else summary.gainedAbilityPlayerIds.push(pid)
        } else if (!beforeP.lostOwnAbility && afterP.lostOwnAbility) {
          summary.lostAbilityPlayerIds.push(pid)
        }
      }
    }

    const hasAny =
      summary.diedPlayerIds.length > 0 ||
      summary.revivedPlayerIds.length > 0 ||
      summary.poisonedPlayerIds.length > 0 ||
      summary.drunkPlayerIds.length > 0 ||
      summary.madPlayerIds.length > 0 ||
      summary.roleChangedPlayerIds.length > 0 ||
      summary.alignmentChangedPlayerIds.length > 0 ||
      summary.gainedAbilityPlayerIds.length > 0 ||
      summary.lostAbilityPlayerIds.length > 0

    if (hasAny) {
      result.set(ev.id, summary)
    }
  }
  return result
}

/** Construct a valid persisted `Match` entity from a reviewed `ImportedReplayDraft`. */
export function buildMatchFromImportDraft(
  draft: ImportedReplayDraft,
  script: ScriptSnapshot,
  options?: {
    savedScript?: SavedCustomScript
    matchId?: string
    nowIso?: string
  },
): Match {
  const now = options?.nowIso ?? new Date().toISOString()
  const baseTimeMs = draft.playedAt
    ? Date.parse(`${draft.playedAt}T12:00:00.000Z`)
    : Date.parse(now)
  const safeBaseMs = Number.isFinite(baseTimeMs) ? baseTimeMs : Date.now()
  const createdAt = new Date(safeBaseMs).toISOString()
  const matchId =
    options?.matchId ??
    `match-imp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`

  const linkedScript: ScriptSnapshot = options?.savedScript
    ? attachSavedScriptLink(script, options.savedScript)
    : script

  const players: Player[] = draft.players.map((p, idx) => ({
    id: p.id,
    seatIndex: idx,
    name: p.name.trim() || `${idx + 1}号玩家`,
    ...(p.roleId ? { roleId: p.roleId } : {}),
    ...(p.cognitiveOverrideRoleId
      ? { cognitiveOverrideRoleId: p.cognitiveOverrideRoleId }
      : {}),
  }))

  const phases: Phase[] =
    draft.phases.length > 0
      ? draft.phases.map((p) => ({
          id: p.id,
          kind: p.kind,
          index: p.index,
          ...(p.label ? { label: p.label } : {}),
        }))
      : [{ id: 'phase-setup', kind: 'setup', index: 1, label: '准备阶段' }]

  const validPlayerIds = new Set(players.map((p) => p.id))
  const events: GameEvent[] = []
  let seq = 0
  for (const ph of draft.phases) {
    for (const ev of ph.events) {
      const cleanText = ev.text.trim()
      if (!cleanText) continue
      seq += 1
      const { actorPlayerIds, targetPlayerIds } = extractActorAndTargetIds(
        cleanText,
        players,
        linkedScript.roles,
        validPlayerIds,
      )
      const typeId: ImportedEventTypeId =
        ev.typeId === 'announce' || ev.typeId === 'custom'
          ? ev.typeId
          : classifyImportedEvent(cleanText)
      events.push({
        id: `ev-${matchId}-${seq}`,
        typeId,
        phaseId: ph.id,
        at: new Date(safeBaseMs + seq * 1000).toISOString(),
        text: cleanText,
        ...(actorPlayerIds ? { actorPlayerIds } : {}),
        ...(targetPlayerIds ? { targetPlayerIds } : {}),
        payload: { importedFrom: 'long-image' },
      })
    }
  }

  const meta: Record<string, unknown> = {
    importedFrom: 'long-image',
  }
  if (draft.demonBluffRoleIds.length > 0) {
    meta[DEMON_BLUFFS_META_KEY] = draft.demonBluffRoleIds.slice(0, 3)
  }
  if (draft.winner !== 'unset') {
    meta[OUTCOME_SOURCE_META_KEY] = 'manual'
  }

  const baseMatch: Match = {
    schemaVersion: 1,
    id: matchId,
    createdAt,
    updatedAt: now,
    title: draft.title.trim() || linkedScript.name,
    script: linkedScript,
    settings: {
      showPrepPhase: phases.some((p) => p.kind === 'setup'),
      showSeatNumbers: true,
      allowAliases: false,
    },
    players,
    phases,
    events,
    ...(draft.winner !== 'unset'
      ? {
          outcome: {
            winner: draft.winner,
            ...(draft.winnerNote ? { note: draft.winnerNote } : {}),
          },
        }
      : {}),
    perspective: 'storyteller-omniscient',
    meta,
  }

  return draft.winner !== 'unset' ? baseMatch : syncMatchOutcome(baseMatch)
}
