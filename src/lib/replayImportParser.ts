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

export interface RawImportedSeat {
  seat?: number
  name?: string
  role?: string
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
  title: string
  playedAt?: string
  winner: 'good' | 'evil' | 'other' | 'unset'
  winnerNote?: string
  demonBluffRoleIds: string[]
  rawDemonBluffs: string[]
  players: ImportedSeatDraft[]
  phases: ImportedPhaseDraft[]
  issues: ImportDraftIssue[]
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

/** Extract one or more `RawImportedReplay` objects from noisy LLM output. */
export function extractJsonPayloadFromAiText(rawText: string): ExtractJsonResult {
  const trimmed = rawText.trim()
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

  for (const candidate of candidates) {
    const attempts = [candidate, stripTrailingJsonCommas(candidate)]
    for (const attempt of attempts) {
      try {
        const parsed: unknown = JSON.parse(attempt)
        if (Array.isArray(parsed)) {
          const objects = parsed.filter(
            (item): item is RawImportedReplay =>
              Boolean(item) && typeof item === 'object' && !Array.isArray(item),
          )
          if (objects.length > 0) return { ok: true, items: objects }
        } else if (parsed && typeof parsed === 'object') {
          const obj = parsed as Record<string, unknown>
          // Support wrapper `{ replays: [...] }` or `{ games: [...] }`
          if (Array.isArray(obj.replays)) {
            const objects = obj.replays.filter(
              (item): item is RawImportedReplay =>
                Boolean(item) && typeof item === 'object' && !Array.isArray(item),
            )
            if (objects.length > 0) return { ok: true, items: objects }
          }
          if (Array.isArray(obj.games)) {
            const objects = obj.games.filter(
              (item): item is RawImportedReplay =>
                Boolean(item) && typeof item === 'object' && !Array.isArray(item),
            )
            if (objects.length > 0) return { ok: true, items: objects }
          }
          return { ok: true, items: [obj as RawImportedReplay] }
        }
      } catch {
        // try next candidate
      }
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
  const w = (rawWinner ?? '').trim().toLowerCase()
  const note = rawNote?.trim() || undefined
  if (w === 'good' || w === '善良' || w === '善良阵营' || w === '好人' || w === '好人阵营') {
    return { winner: 'good', note }
  }
  if (w === 'evil' || w === '邪恶' || w === '邪恶阵营' || w === '坏人' || w === '坏人阵营') {
    return { winner: 'evil', note }
  }
  if (w === 'other' || w === 'draw' || w === '平局' || w === '自定义') {
    return { winner: 'other', note: note ?? (w === 'draw' || w === '平局' ? '平局' : undefined) }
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
  } else if (/准备|setup|prep/i.test(label)) {
    kind = 'setup'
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
    index = kind === 'setup' ? 1 : fallbackIndexByKind[kind] + 1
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

/**
 * Normalize an imported event string into native `@#pX` and `@RoleName` syntax
 * while preserving conversational Storyteller dialogue, quotes, and votes intact.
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

  // Step 2: Replace remaining standalone nickname mentions (longest first, skipping existing `@#` tokens).
  for (const player of sortedPlayers) {
    const name = player.name.trim()
    // Avoid reckless replacement for 1-char Latin digits/letters unless surrounded by boundaries
    if (name.length === 1 && /[A-Za-z0-9]/.test(name)) continue
    const escapedName = escapeRegExp(name)
    const isAscii = /^[A-Za-z0-9_.\s-]+$/.test(name)
    const nameRe = isAscii
      ? new RegExp(`(?<![@#A-Za-z0-9_])${escapedName}(?![A-Za-z0-9_])`, 'g')
      : new RegExp(escapedName, 'g')
    out = out.replace(nameRe, (match, offset: number, full: string) => {
      if (isInsideExistingMention(full, offset)) return match
      // Do not turn `"我是说书人"` etc. or text inside `@#pX` into mentions
      if (full[offset - 1] === '@' || full[offset - 1] === '#') return match
      return `@#${player.id}`
    })
  }

  // Step 3: Replace explicit `X号玩家` / `X号` seat references when seat exists.
  const seatByNum = new Map(players.map((p) => [p.seatIndex + 1, p]))
  out = out.replace(/(?<![@#\d])(\d{1,2})\s*号(?:玩家)?/g, (match, numStr: string, offset: number, full: string) => {
    if (isInsideExistingMention(full, offset)) return match
    const seat = seatByNum.get(Number.parseInt(numStr, 10))
    return seat ? `@#${seat.id}` : match
  })

  // Step 4: Prefix recognized script role names with `@` inside unambiguous BOTC phrasing.
  if (roles.length > 0) {
    const roleNames = Array.from(
      new Set(
        roles.flatMap((r) => [
          r.name.trim(),
          localizeRoleName(r, 'zh-CN').trim(),
          localizeRoleName(r, 'en').trim(),
        ]),
      ),
    )
      .filter((n) => n.length >= 2)
      .sort((a, b) => b.length - a.length)

    // Normalize explicit `"获得了 召唤师 的能力"` spacing
    for (const rName of roleNames) {
      const escaped = escapeRegExp(rName)
      const re = new RegExp(`(?<![@#\\w])${escaped}`, 'g')
      out = out.replace(re, (match, offset: number, full: string) => {
        if (isInsideExistingMention(full, offset)) return match
        const prefix = full.slice(Math.max(0, offset - 18), offset)
        // Only auto-tag when preceded by an action/role context word or comma/colon/list separator
        const hasContext =
          CONTEXT_ROLE_BEFORE_PATTERNS.some((p) => {
            p.lastIndex = 0
            const m = p.exec(prefix)
            return m !== null && m.index + m[0].length >= prefix.length - 1
          }) ||
          /(?:^|[：:、，,\s/「『“"])\s*$/.test(prefix)
        // Avoid converting dialogue phrases like "我是好人" — only roster roles reach here.
        if (!hasContext) return match
        // Avoid wrapping role names that are immediately inside an existing player's `@#id` token
        const prevChar = full[offset - 1]
        if (prevChar === '@') return match
        return `@${match}`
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
        events: phase.events.map((ev) => ({
          ...ev,
          text: normalizeImportedEventText(ev.rawText, draft.players, script.roles),
        })),
      }))
    : draft.phases

  return {
    ...draft,
    phases: nextPhases,
    issues,
  }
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

  const matcher = buildScriptRoleMatcher(script.roles)
  const prefix = options?.idPrefix ?? 'imp'

  const drafts: ImportedReplayDraft[] = extracted.items.map((raw, draftIdx) => {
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

    // Ensure unique seat IDs & deterministic ascending seatIndex
    players.sort((a, b) => a.seatIndex - b.seatIndex)
    const seenIds = new Set<string>()
    const normalizedPlayers = players.map((p, idx) => {
      let id = p.id
      if (seenIds.has(id)) id = `p${idx + 1}`
      while (seenIds.has(id)) id = `${id}_${idx}`
      seenIds.add(id)
      return { ...p, id, seatIndex: idx }
    })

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
    const phases: ImportedPhaseDraft[] = rawPhases.map((ph, phIdx) => {
      const desc = parsePhaseDescriptor(ph, fallbackIndexByKind)
      const phaseId =
        desc.kind === 'setup'
          ? 'phase-setup'
          : `phase-${desc.kind}-${desc.index}-${phIdx}`
      const rawEvents = Array.isArray(ph.events) ? ph.events : []
      const events: ImportedEventDraft[] = rawEvents
        .map((item) => (typeof item === 'string' ? item.trim() : ''))
        .filter(Boolean)
        .map((rawEventText, evIdx) => ({
          id: `${phaseId}-ev-${evIdx + 1}`,
          rawText: rawEventText,
          text: normalizeImportedEventText(
            rawEventText,
            normalizedPlayers,
            script.roles,
          ),
        }))
      return {
        id: phaseId,
        kind: desc.kind,
        index: desc.index,
        label: normalizePhaseDisplayLabel(desc.kind, desc.index, desc.label),
        events,
      }
    })

    const win = normalizeWinner(raw.winner, raw.winnerNote)
    const title =
      (typeof raw.title === 'string' && raw.title.trim()) ||
      options?.defaultTitle ||
      script.name

    const draft: ImportedReplayDraft = {
      id: draftId,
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
    }
    return recomputeDraftIssues(draft, script)
  })

  return { ok: true, drafts }
}

function dedupeKeyForEvent(text: string): string {
  return text.replace(/[\s。，,.;；:：!！?？"'“”‘’]+/g, '').toLowerCase()
}

/** Merge a continuation slice batch into an existing draft while deduplicating overlapping boundary lines. */
export function mergeContinuationReplayDraft(
  base: ImportedReplayDraft,
  next: ImportedReplayDraft,
): ImportedReplayDraft {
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
      existing.events.slice(-8).map((e) => dedupeKeyForEvent(e.rawText)),
    )
    for (const ev of incomingPhase.events) {
      const k = dedupeKeyForEvent(ev.rawText)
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

  return {
    ...base,
    title: base.title || next.title,
    playedAt: base.playedAt ?? next.playedAt,
    winner: base.winner !== 'unset' ? base.winner : next.winner,
    winnerNote: base.winnerNote ?? next.winnerNote,
    demonBluffRoleIds: bluffs,
    rawDemonBluffs: Array.from(
      new Set([...base.rawDemonBluffs, ...next.rawDemonBluffs]),
    ),
    phases: mergedPhases,
    issues: [...base.issues],
  }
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
      const mentionedIds: string[] = []
      const mentionRe = /@#([A-Za-z0-9_-]+)/g
      let mm: RegExpExecArray | null
      while ((mm = mentionRe.exec(cleanText)) !== null) {
        const pid = mm[1]!
        if (validPlayerIds.has(pid) && !mentionedIds.includes(pid)) {
          mentionedIds.push(pid)
        }
      }
      events.push({
        id: `ev-${matchId}-${seq}`,
        typeId: 'custom',
        phaseId: ph.id,
        at: new Date(safeBaseMs + seq * 1000).toISOString(),
        text: cleanText,
        ...(mentionedIds.length > 0 ? { actorPlayerIds: [mentionedIds[0]!] } : {}),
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
