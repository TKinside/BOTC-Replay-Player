import type { FactionId, Player, RoleDef } from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import { CustomTextActionRegistry, getCustomTextActionLabel } from '@/registries'
import wikiSpecialRolesZhRaw from '@/data/wikiSpecialRoles.json'
import wikiSpecialRolesEnRaw from '@/data/wikiSpecialRoles.en.json'
import { getRoleMentionSearchNames, localizeRoleName } from './roleLocalization'

/** Stable token for a player mention in stored log text: `@#<playerId>`. */
export const PLAYER_MENTION_PREFIX = '@#'

export function playerMentionToken(playerId: string): string {
  return `${PLAYER_MENTION_PREFIX}${playerId}`
}

/** Sentinel actionId in「添加自定义文本」for a user-entered custom action. */
export const CUSTOM_ACTION_OPTION_ID = '__custom__'

/** Default yellow font color for custom actions, legible on both parchment UI and light PNG exports. */
export const CUSTOM_ACTION_DEFAULT_COLOR = '#CA8A04'

export type CustomTextComposeInput = {
  /** Single actor display string (use `playerMentionToken(id)` so the log can render icons). */
  actorName?: string
  /** Multiple actor display strings joined with「、」; takes precedence over `actorName` when provided. */
  actorNames?: readonly (string | undefined)[]
  /** Action id from CustomTextActionRegistry or `CUSTOM_ACTION_OPTION_ID`; empty = no verb. */
  actionId?: string
  /** Free-text custom action verb used when `actionId === CUSTOM_ACTION_OPTION_ID`. */
  customActionText?: string
  /** Optional color hex for `customActionText` (defaults to yellow `#CA8A04`; pass `''` or `null` for plain text). */
  customActionColor?: string | null
  /** Target display strings (prefer player mention tokens). */
  targetNames?: readonly (string | undefined)[]
  /** Free text (may contain `@角色名` or `#玩家名` mentions). */
  text?: string
}

const LEADING_CLAUSE_PUNCT_RE = /^[，,。；;：:！!？?（(「『]/
const LEADING_COLON_RE = /^[：:]\s*/
const DIRECT_OBJECT_CONTINUATION_RE =
  /^[，,。；;：:！!？?（(「『的作为并和与及来去进行]/
const TEXT_COLOR_TAG_RE = /\[#([0-9a-fA-F]{6})\|([^\]]+)\]/g
const HEX_COLOR_RE = /^#?[0-9a-fA-F]{6}$/

export interface TextColorPreset {
  label: string
  hex: string
}

/** Curated bright colors legible on parchment and light export bands. */
export const TEXT_COLOR_PRESETS: readonly TextColorPreset[] = [
  { label: '亮红', hex: '#DC2626' },
  { label: '亮橙', hex: '#EA580C' },
  { label: '琥珀金', hex: '#D97706' },
  { label: '翠绿', hex: '#16A34A' },
  { label: '湖青', hex: '#0891B2' },
  { label: '亮蓝', hex: '#2563EB' },
  { label: '亮紫', hex: '#9333EA' },
  { label: '玫红', hex: '#DB2777' },
]

export const TEXT_COLOR_PRESETS_EN: readonly TextColorPreset[] = [
  { label: 'Red', hex: '#DC2626' },
  { label: 'Orange', hex: '#EA580C' },
  { label: 'Amber', hex: '#D97706' },
  { label: 'Emerald', hex: '#16A34A' },
  { label: 'Teal', hex: '#0891B2' },
  { label: 'Blue', hex: '#2563EB' },
  { label: 'Violet', hex: '#9333EA' },
  { label: 'Rose', hex: '#DB2777' },
]

export function getTextColorPresets(
  locale?: AppLocale,
): readonly TextColorPreset[] {
  return (locale ?? getCurrentLocale()) === 'en'
    ? TEXT_COLOR_PRESETS_EN
    : TEXT_COLOR_PRESETS
}

/** Normalize `#RRGGBB` or `RRGGBB` to uppercase `#RRGGBB`, or return null when invalid. */
export function normalizeTextColorHex(raw: string): string | null {
  const trimmed = raw.trim()
  if (!HEX_COLOR_RE.test(trimmed)) return null
  const hex = trimmed.startsWith('#') ? trimmed : `#${trimmed}`
  return hex.toUpperCase()
}

/** Remove valid `[#RRGGBB|...]` color wrappers while keeping inner text and mention tokens intact. */
export function stripTextColorMarkup(text: string): string {
  if (!text || !text.includes('[#')) return text
  return text.replace(
    new RegExp(TEXT_COLOR_TAG_RE.source, 'g'),
    (_m, _hex: string, body: string) => body,
  )
}

function stripLeadingColon(text: string): string {
  return text.replace(LEADING_COLON_RE, '')
}

function joinClause(body: string): string {
  if (!body) return ''
  return LEADING_CLAUSE_PUNCT_RE.test(stripTextColorMarkup(body))
    ? body
    : `，${body}`
}

function joinAfterTarget(targetPart: string, body: string): string {
  if (!body) return targetPart
  return DIRECT_OBJECT_CONTINUATION_RE.test(stripTextColorMarkup(body))
    ? `${targetPart}${body}`
    : `${targetPart}，${body}`
}

function joinEnglishClause(body: string): string {
  if (!body) return ''
  const plain = stripTextColorMarkup(body)
  if (/^[.,;:!?(\["']/.test(plain)) return body
  return `, ${body}`
}

function joinEnglishAfterTarget(targetPart: string, body: string): string {
  if (!body) return targetPart
  const plain = stripTextColorMarkup(body)
  if (/^[.,;:!?(\["']/.test(plain)) return `${targetPart}${body}`
  return `${targetPart} ${body}`
}

/**
 * Compose the final custom-log string with natural Chinese or English phrasing.
 */
export function composeCustomTextLog(
  input: CustomTextComposeInput,
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  const isEn = lng === 'en'
  const rawActors =
    input.actorNames !== undefined
      ? input.actorNames
      : input.actorName !== undefined
        ? [input.actorName]
        : []
  const actors = rawActors
    .map((n) => n?.trim() ?? '')
    .filter((n) => n.length > 0)
  const actor = actors.join(isEn ? ', ' : '、')
  const targets = (input.targetNames ?? [])
    .map((n) => n?.trim() ?? '')
    .filter((n) => n.length > 0)
  const body = input.text?.trim() ?? ''
  const actionId = input.actionId?.trim() ?? ''
  const isCustomAction = actionId === CUSTOM_ACTION_OPTION_ID
  const customAction = isCustomAction
    ? (input.customActionText?.trim() ?? '')
    : ''
  const actionDef =
    actionId && !isCustomAction
      ? CustomTextActionRegistry.get(actionId)
      : undefined

  const hasActor = actor.length > 0
  const hasTargets = targets.length > 0
  const targetPart = targets.join(isEn ? ', ' : '、')

  if (isCustomAction && customAction.length > 0) {
    const colorHex =
      input.customActionColor === null || input.customActionColor === ''
        ? null
        : (normalizeTextColorHex(
            input.customActionColor ?? CUSTOM_ACTION_DEFAULT_COLOR,
          ) ?? CUSTOM_ACTION_DEFAULT_COLOR)
    const styledAction = colorHex
      ? wrapPlainWithColor(stripTextColorMarkup(customAction), colorHex)
      : customAction
    if (isEn) {
      const parts: string[] = []
      if (hasActor) parts.push(actor)
      parts.push(styledAction)
      if (hasTargets) parts.push(targetPart)
      if (body) parts.push(body)
      return parts.join(' ')
    }
    let result = ''
    if (hasActor) result += actor
    result += styledAction
    if (hasTargets) result += targetPart
    if (body) result += body
    return result
  }

  if (!hasActor && !hasTargets) return body

  if (!actionDef) {
    if (isEn) {
      return [hasActor ? actor : '', targetPart, body]
        .filter(Boolean)
        .join(' ')
    }
    let result = ''
    if (hasActor) result += actor
    result += targetPart
    if (body) result += body
    return result
  }

  if (isEn) {
    const cleanBody = stripLeadingColon(body)
    switch (actionDef.id) {
      case 'learn': {
        const content = hasTargets
          ? `${targetPart}${body ? ` ${cleanBody}` : ''}`
          : cleanBody
        const prefix = hasActor ? `${actor} learned` : 'Learned'
        return content ? `${prefix}: ${content}` : prefix
      }
      case 'choose': {
        const prefix = hasActor ? `${actor} chose` : 'Chose'
        if (hasTargets) return `${prefix} ${joinEnglishAfterTarget(targetPart, body)}`
        return cleanBody ? `${prefix} ${cleanBody}` : prefix
      }
      case 'death':
        if (hasActor && hasTargets) {
          return `${actor} caused ${targetPart} to die${joinEnglishClause(body)}`
        }
        return `${hasActor ? actor : targetPart} died${joinEnglishClause(body)}`
      case 'revive':
        if (hasActor && hasTargets) {
          return `${actor} caused ${targetPart} to be resurrected${joinEnglishClause(body)}`
        }
        return `${hasActor ? actor : targetPart} was resurrected${joinEnglishClause(body)}`
      case 'poison':
        if (hasActor && hasTargets) {
          return `${actor} caused ${targetPart} to become poisoned${joinEnglishClause(body)}`
        }
        return `${hasActor ? actor : targetPart} became poisoned${joinEnglishClause(body)}`
      case 'drunk':
        if (hasActor && hasTargets) {
          return `${actor} caused ${targetPart} to become drunk${joinEnglishClause(body)}`
        }
        return `${hasActor ? actor : targetPart} became drunk${joinEnglishClause(body)}`
      case 'mad': {
        const suffix = cleanBody ? `: ${cleanBody}` : ''
        if (hasActor && hasTargets) {
          return `${actor} caused ${targetPart} to become mad${suffix}`
        }
        return `${hasActor ? actor : targetPart} became mad${suffix}`
      }
      case 'check': {
        const prefix = hasActor ? `${actor} checked` : 'Checked'
        if (hasTargets) return `${prefix} ${joinEnglishAfterTarget(targetPart, body)}`
        return cleanBody ? `${prefix} ${cleanBody}` : prefix
      }
      case 'guess': {
        const prefix = hasActor ? `${actor} guessed` : 'Guessed'
        if (hasTargets && cleanBody) return `${prefix} ${targetPart}: ${cleanBody}`
        if (hasTargets) return `${prefix} ${targetPart}`
        return cleanBody ? `${prefix}: ${cleanBody}` : prefix
      }
      case 'claim': {
        const prefix = hasActor ? `${actor} claimed` : 'Claimed'
        if (hasTargets) {
          if (!cleanBody) return `${prefix} ${targetPart}`
          return `${prefix} ${targetPart}: ${cleanBody}`
        }
        return cleanBody ? `${prefix}: ${cleanBody}` : prefix
      }
      case 'private-chat': {
        if (hasTargets) {
          const base = hasActor
            ? `${actor} chatted privately with ${targetPart}`
            : `Chatted privately with ${targetPart}`
          return `${base}${joinEnglishClause(body)}`
        }
        const base = hasActor ? `${actor} chatted privately` : 'Chatted privately'
        return `${base}${joinEnglishClause(body)}`
      }
      case 'visit-storyteller': {
        const subject =
          hasActor && hasTargets
            ? `${actor} and ${targetPart}`
            : hasActor
              ? actor
              : targetPart
        return `${subject} visited the Storyteller${joinEnglishClause(body)}`
      }
      default: {
        const verb = getCustomTextActionLabel(actionDef, 'en')
        return [hasActor ? actor : '', verb, targetPart, body]
          .filter(Boolean)
          .join(' ')
      }
    }
  }

  switch (actionDef.id) {
    case 'learn': {
      const content = hasTargets
        ? `${targetPart}${body}`
        : stripLeadingColon(body)
      const prefix = hasActor ? `${actor}得知了` : '得知了'
      return content ? `${prefix}：${content}` : prefix
    }
    case 'choose': {
      const prefix = hasActor ? `${actor}选择了` : '选择了'
      if (hasTargets) return `${prefix}${joinAfterTarget(targetPart, body)}`
      return `${prefix}${body}`
    }
    case 'death':
    case 'revive':
    case 'poison':
    case 'drunk': {
      const stateVerb = `${actionDef.label}了`
      if (hasActor && hasTargets) {
        return `${actor}使${targetPart}${stateVerb}${joinClause(body)}`
      }
      const subject = hasActor ? actor : targetPart
      return `${subject}${stateVerb}${joinClause(body)}`
    }
    case 'mad': {
      const cleanBody = stripLeadingColon(body)
      const suffix = cleanBody ? `：${cleanBody}` : ''
      if (hasActor && hasTargets) {
        return `${actor}使${targetPart}疯狂了${suffix}`
      }
      const subject = hasActor ? actor : targetPart
      return `${subject}疯狂了${suffix}`
    }
    case 'check': {
      const prefix = hasActor ? `${actor}查看了` : '查看了'
      if (hasTargets) return `${prefix}${joinAfterTarget(targetPart, body)}`
      return `${prefix}${body}`
    }
    case 'guess': {
      const prefix = hasActor ? `${actor}猜测了` : '猜测了'
      if (hasTargets && body) return `${prefix}：${targetPart}${body}`
      if (hasTargets) return `${prefix}${targetPart}`
      const cleanBody = stripLeadingColon(body)
      return cleanBody ? `${prefix}：${cleanBody}` : prefix
    }
    case 'claim': {
      const cleanBody = stripLeadingColon(body)
      const plainBody = stripTextColorMarkup(body)
      const plainCleanBody = stripTextColorMarkup(cleanBody)
      const prefix = hasActor ? `${actor}声称` : '声称'
      if (hasTargets) {
        if (!cleanBody) return `${prefix}${targetPart}`
        if (LEADING_COLON_RE.test(plainBody)) {
          return `${prefix}${targetPart}：${cleanBody}`
        }
        return `${prefix}${targetPart}${cleanBody}`
      }
      if (!cleanBody) return prefix
      if (/^(?:自己|是|为|非|不是)/.test(plainCleanBody)) {
        return `${prefix}${cleanBody}`
      }
      if (LEADING_CLAUSE_PUNCT_RE.test(plainBody)) {
        return `${prefix}${body}`
      }
      return `${prefix}：${cleanBody}`
    }
    case 'private-chat': {
      if (hasTargets) {
        const base = hasActor
          ? `${actor}与${targetPart}私聊了`
          : `与${targetPart}私聊了`
        return `${base}${joinClause(body)}`
      }
      const base = hasActor ? `${actor}进行了私聊` : '进行了私聊'
      return `${base}${joinClause(body)}`
    }
    case 'visit-storyteller': {
      const subject =
        hasActor && hasTargets
          ? `${actor}与${targetPart}`
          : hasActor
            ? actor
            : targetPart
      return `${subject}拜访了说书人${joinClause(body)}`
    }
    default: {
      const verb = actionDef.label.endsWith('了')
        ? actionDef.label
        : `${actionDef.label}了`
      let result = ''
      if (hasActor) result += actor
      result += verb
      result += targetPart
      if (body) result += body
      return result
    }
  }
}

export type PlayerAlignment = 'good' | 'evil' | `custom:${string}`

export type GainedAbility =
  | { kind: 'role'; roleId: string; roleName: string }
  | { kind: 'custom' }

export type PlayerWithAlignment = Player & {
  alignment?: PlayerAlignment
  /** Assigned display color for custom alignments. */
  alignmentColor?: string
  /** Abilities gained chronologically prior to the current snapshot. */
  gainedAbilities?: readonly GainedAbility[]
}

/** Normalize custom alignment input by automatically appending「阵营」in zh-CN mode if absent. */
export function normalizeCustomAlignmentLabel(
  raw: string,
  locale?: AppLocale,
): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const lower = trimmed.toLowerCase()
  const lng = locale ?? getCurrentLocale()
  if (lower === 'good' || lower === 'good team') {
    return lng === 'en' ? 'Good' : '善良阵营'
  }
  if (lower === 'evil' || lower === 'evil team') {
    return lng === 'en' ? 'Evil' : '邪恶阵营'
  }
  if (lng === 'en') return trimmed
  return trimmed.endsWith('阵营') ? trimmed : `${trimmed}阵营`
}

/** Extract the display label from a `custom:<label>` alignment value. */
export function customAlignmentName(
  alignment?: PlayerAlignment,
): string | undefined {
  if (!alignment || !alignment.startsWith('custom:')) return undefined
  return alignment.slice('custom:'.length)
}

export type LogTextSegment =
  | { kind: 'text'; value: string; color?: string }
  | { kind: 'role'; role: RoleDef; raw: string }
  | {
      kind: 'player'
      player: PlayerWithAlignment
      role?: RoleDef
      overrideRole?: RoleDef
      raw: string
    }

/** @deprecated use parseLogText; kept for existing tests calling parseRoleMentions. */
export function parseRoleMentions(
  text: string,
  roles: readonly RoleDef[],
): Array<
  { kind: 'text'; value: string } | { kind: 'mention'; role: RoleDef; raw: string }
> {
  return parseLogText(text, { roles, players: [] }).map((seg) => {
    if (seg.kind === 'role') return { kind: 'mention', role: seg.role, raw: seg.raw }
    if (seg.kind === 'player') {
      return {
        kind: 'text',
        value: formatPlayerPlain(seg.player, seg.role, seg.overrideRole),
      }
    }
    return { kind: 'text', value: seg.value }
  })
}

export type ParseLogTextContext = {
  roles: readonly RoleDef[]
  players: readonly PlayerWithAlignment[]
}

function makeTextSegment(value: string, color?: string): LogTextSegment {
  return color ? { kind: 'text', value, color } : { kind: 'text', value }
}

type RoleMentionEntry = {
  matchName: string
  role: RoleDef
}

type RoleIdEntry = {
  matchId: string
  role: RoleDef
}

interface RawWikiSpecialRoleZh {
  id: string
  name: string
  enName?: string
  team: 'fabled' | 'loric'
  ability?: string
  imageUrl?: string
}

interface RawWikiSpecialRoleEn {
  name: string
  team: 'fabled' | 'loric'
  ability?: string
}

const OFFICIAL_SPECIAL_ZH_BY_KEY = new Map<string, RawWikiSpecialRoleZh>()
const OFFICIAL_SPECIAL_EN_BY_KEY = new Map<string, RawWikiSpecialRoleEn>()
const OFFICIAL_SPECIAL_ROLES_FALLBACK: RoleDef[] = []

function cleanSpecialIdKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
}

for (const entry of (
  wikiSpecialRolesZhRaw as { roles: RawWikiSpecialRoleZh[] }
).roles) {
  const key = cleanSpecialIdKey(entry.id)
  if (key && !OFFICIAL_SPECIAL_ZH_BY_KEY.has(key)) {
    OFFICIAL_SPECIAL_ZH_BY_KEY.set(key, entry)
  }
}

for (const [id, entry] of Object.entries(
  (wikiSpecialRolesEnRaw as { roles: Record<string, RawWikiSpecialRoleEn> })
    .roles,
)) {
  const key = cleanSpecialIdKey(id)
  if (key && !OFFICIAL_SPECIAL_EN_BY_KEY.has(key)) {
    OFFICIAL_SPECIAL_EN_BY_KEY.set(key, entry)
  }
}

{
  const seenKeys = new Set<string>()
  for (const entry of (
    wikiSpecialRolesZhRaw as { roles: RawWikiSpecialRoleZh[] }
  ).roles) {
    const key = cleanSpecialIdKey(entry.id)
    if (!key || seenKeys.has(key)) continue
    seenKeys.add(key)
    OFFICIAL_SPECIAL_ROLES_FALLBACK.push({
      id: entry.id,
      name: entry.name,
      faction: entry.team === 'loric' ? 'loric' : 'fabled',
      source: 'official',
      ...(entry.ability ? { ability: entry.ability } : {}),
      ...(entry.imageUrl ? { imageUrl: entry.imageUrl } : {}),
    })
  }
  for (const [id, entry] of Object.entries(
    (wikiSpecialRolesEnRaw as { roles: Record<string, RawWikiSpecialRoleEn> })
      .roles,
  )) {
    const key = cleanSpecialIdKey(id)
    if (!key || seenKeys.has(key)) continue
    seenKeys.add(key)
    OFFICIAL_SPECIAL_ROLES_FALLBACK.push({
      id,
      name: entry.name,
      faction: entry.team === 'loric' ? 'loric' : 'fabled',
      source: 'official',
      ...(entry.ability ? { ability: entry.ability } : {}),
    })
  }
}

/** Resolve localized display name for official fabled/loric roles from wikiSpecialRoles fallback. */
export function resolveOfficialSpecialRoleName(
  roleId: string,
  locale?: AppLocale,
): string | undefined {
  const key = cleanSpecialIdKey(roleId)
  if (!key) return undefined
  const lng = locale ?? getCurrentLocale()
  if (lng === 'en') {
    return (
      OFFICIAL_SPECIAL_EN_BY_KEY.get(key)?.name ??
      OFFICIAL_SPECIAL_ZH_BY_KEY.get(key)?.enName
    )
  }
  return (
    OFFICIAL_SPECIAL_ZH_BY_KEY.get(key)?.name ??
    OFFICIAL_SPECIAL_EN_BY_KEY.get(key)?.name
  )
}

const OFFICIAL_SPECIAL_ROLE_ID_ENTRIES: RoleIdEntry[] = (() => {
  const entries: RoleIdEntry[] = []
  const seen = new Set<string>()
  for (const role of OFFICIAL_SPECIAL_ROLES_FALLBACK) {
    const rawId = role.id.trim()
    if (!rawId) continue
    const lower = rawId.toLowerCase()
    if (!seen.has(lower)) {
      seen.add(lower)
      entries.push({ matchId: rawId, role })
    }
    const compact = rawId.replace(/[\s_-]+/g, '').toLowerCase()
    if (compact && compact !== lower && !seen.has(compact)) {
      seen.add(compact)
      entries.push({ matchId: compact, role })
    }
  }
  entries.sort((a, b) => b.matchId.length - a.matchId.length)
  return entries
})()

const OFFICIAL_SPECIAL_ROLE_MENTION_ENTRIES: RoleMentionEntry[] = (() => {
  const entries: RoleMentionEntry[] = []
  const seen = new Set<string>()
  for (const role of OFFICIAL_SPECIAL_ROLES_FALLBACK) {
    const key = cleanSpecialIdKey(role.id)
    const zh = OFFICIAL_SPECIAL_ZH_BY_KEY.get(key)
    const en = OFFICIAL_SPECIAL_EN_BY_KEY.get(key)
    const names = [role.name, zh?.name, zh?.enName, en?.name]
    for (const raw of names) {
      const trimmed = raw?.trim()
      if (!trimmed) continue
      const dedupeKey = `${role.id}::${trimmed.toLowerCase()}`
      if (seen.has(dedupeKey)) continue
      seen.add(dedupeKey)
      entries.push({ matchName: trimmed, role })
    }
  }
  entries.sort((a, b) => b.matchName.length - a.matchName.length)
  return entries
})()

const roleMentionEntriesCache = new WeakMap<
  readonly RoleDef[],
  RoleMentionEntry[]
>()

const roleIdEntriesCache = new WeakMap<readonly RoleDef[], RoleIdEntry[]>()

function buildRoleMentionEntries(roles: readonly RoleDef[]): RoleMentionEntry[] {
  const cached = roleMentionEntriesCache.get(roles)
  if (cached) return cached

  const entries: RoleMentionEntry[] = []
  const seen = new Set<string>()
  for (const role of roles) {
    for (const candidate of getRoleMentionSearchNames(role)) {
      const trimmed = candidate.trim()
      if (!trimmed) continue
      const key = `${role.id}::${trimmed}`
      if (seen.has(key)) continue
      seen.add(key)
      entries.push({ matchName: trimmed, role })
    }
  }
  entries.sort((a, b) => b.matchName.length - a.matchName.length)
  roleMentionEntriesCache.set(roles, entries)
  return entries
}

function buildRoleIdEntries(roles: readonly RoleDef[]): RoleIdEntry[] {
  const cached = roleIdEntriesCache.get(roles)
  if (cached) return cached

  const entries: RoleIdEntry[] = []
  const seen = new Set<string>()
  for (const role of roles) {
    const rawId = role.id.trim()
    if (!rawId) continue
    const normalizedKey = rawId.toLowerCase()
    if (!seen.has(normalizedKey)) {
      seen.add(normalizedKey)
      entries.push({ matchId: rawId, role })
    }
    // Also index compact normalized variant without separators (e.g. `pit_hag` -> `pithag`)
    const compact = rawId.replace(/[\s_-]+/g, '').toLowerCase()
    if (compact && compact !== normalizedKey && !seen.has(compact)) {
      seen.add(compact)
      entries.push({ matchId: compact, role })
    }
  }
  entries.sort((a, b) => b.matchId.length - a.matchId.length)
  roleIdEntriesCache.set(roles, entries)
  return entries
}

function matchesRoleMentionAt(rest: string, matchName: string): boolean {
  if (/[A-Za-z]/.test(matchName)) {
    const slice = rest.slice(0, matchName.length)
    if (slice.toLowerCase() !== matchName.toLowerCase()) return false
    const nextChar = rest[matchName.length] ?? ''
    if (/[A-Za-z0-9]/.test(nextChar)) return false
    return true
  }
  return rest.startsWith(matchName)
}

function matchesRoleIdAt(rest: string, matchId: string): boolean {
  if (/[A-Za-z0-9_-]/.test(matchId)) {
    const slice = rest.slice(0, matchId.length)
    if (slice.toLowerCase() !== matchId.toLowerCase()) return false
    const nextChar = rest[matchId.length] ?? ''
    if (/[A-Za-z0-9_-]/.test(nextChar)) return false
    return true
  }
  return rest.startsWith(matchId)
}

function parseInlineTokens(
  text: string,
  color: string | undefined,
  roleIdEntries: readonly RoleIdEntry[],
  roleMentions: readonly RoleMentionEntry[],
  playersByIdLen: readonly PlayerWithAlignment[],
  playersByNameLen: readonly PlayerWithAlignment[],
  roleById: Map<string, RoleDef>,
): LogTextSegment[] {
  if (!text) return []
  const tokenSegments: LogTextSegment[] = []
  let i = 0
  while (i < text.length) {
    if (text.startsWith(PLAYER_MENTION_PREFIX, i)) {
      const rest = text.slice(i + PLAYER_MENTION_PREFIX.length)
      const hit = playersByIdLen.find((p) => rest.startsWith(p.id))
      if (hit) {
        const role = hit.roleId ? roleById.get(hit.roleId) : undefined
        const overrideRole = hit.cognitiveOverrideRoleId
          ? roleById.get(hit.cognitiveOverrideRoleId)
          : undefined
        tokenSegments.push({
          kind: 'player',
          player: hit,
          role,
          overrideRole,
          raw: playerMentionToken(hit.id),
        })
        i += PLAYER_MENTION_PREFIX.length + hit.id.length
        continue
      }
    }
    if (text.startsWith('@@', i)) {
      const rest = text.slice(i + 2)
      const idHit = roleIdEntries.find((entry) =>
        matchesRoleIdAt(rest, entry.matchId),
      )
      if (idHit) {
        const matchedSlice = rest.slice(0, idHit.matchId.length)
        tokenSegments.push({
          kind: 'role',
          role: idHit.role,
          raw: `@@${matchedSlice}`,
        })
        i += 2 + idHit.matchId.length
        continue
      }
      const nameHit = roleMentions.find((entry) =>
        matchesRoleMentionAt(rest, entry.matchName),
      )
      if (nameHit) {
        const matchedSlice = rest.slice(0, nameHit.matchName.length)
        tokenSegments.push({
          kind: 'role',
          role: nameHit.role,
          raw: `@@${matchedSlice}`,
        })
        i += 2 + nameHit.matchName.length
        continue
      }
      // Fallback to official Fabled/Loric special roles catalog when manually added outside script.roles
      const specialIdHit = OFFICIAL_SPECIAL_ROLE_ID_ENTRIES.find((entry) =>
        matchesRoleIdAt(rest, entry.matchId),
      )
      if (specialIdHit) {
        const matchedSlice = rest.slice(0, specialIdHit.matchId.length)
        tokenSegments.push({
          kind: 'role',
          role: specialIdHit.role,
          raw: `@@${matchedSlice}`,
        })
        i += 2 + specialIdHit.matchId.length
        continue
      }
      const specialNameHit = OFFICIAL_SPECIAL_ROLE_MENTION_ENTRIES.find(
        (entry) => matchesRoleMentionAt(rest, entry.matchName),
      )
      if (specialNameHit) {
        const matchedSlice = rest.slice(0, specialNameHit.matchName.length)
        tokenSegments.push({
          kind: 'role',
          role: specialNameHit.role,
          raw: `@@${matchedSlice}`,
        })
        i += 2 + specialNameHit.matchName.length
        continue
      }
      tokenSegments.push(makeTextSegment('@@', color))
      i += 2
      continue
    }
    if (text[i] === '@') {
      const rest = text.slice(i + 1)
      const hit = roleMentions.find((entry) =>
        matchesRoleMentionAt(rest, entry.matchName),
      )
      if (hit) {
        const matchedSlice = rest.slice(0, hit.matchName.length)
        tokenSegments.push({
          kind: 'role',
          role: hit.role,
          raw: `@${matchedSlice}`,
        })
        i += 1 + hit.matchName.length
        continue
      }
      tokenSegments.push(makeTextSegment('@', color))
      i += 1
      continue
    }
    if (text[i] === '#') {
      const rest = text.slice(i + 1)
      const hit = playersByNameLen.find((p) => rest.startsWith(p.name))
      if (hit) {
        const role = hit.roleId ? roleById.get(hit.roleId) : undefined
        const overrideRole = hit.cognitiveOverrideRoleId
          ? roleById.get(hit.cognitiveOverrideRoleId)
          : undefined
        tokenSegments.push({
          kind: 'player',
          player: hit,
          role,
          overrideRole,
          raw: `#${hit.name}`,
        })
        i += 1 + hit.name.length
        continue
      }
      tokenSegments.push(makeTextSegment('#', color))
      i += 1
      continue
    }
    if (text[i] === '&') {
      const rest = text.slice(i + 1)
      const hit = playersByNameLen.find((p) => rest.startsWith(p.name))
      if (hit) {
        const role = hit.roleId ? roleById.get(hit.roleId) : undefined
        const overrideRole = hit.cognitiveOverrideRoleId
          ? roleById.get(hit.cognitiveOverrideRoleId)
          : undefined
        tokenSegments.push({
          kind: 'player',
          player: hit,
          role,
          overrideRole,
          raw: `&${hit.name}`,
        })
        i += 1 + hit.name.length
        continue
      }
      tokenSegments.push(makeTextSegment('&', color))
      i += 1
      continue
    }
    const nextAt = text.indexOf('@', i + 1)
    const nextHash = text.indexOf('#', i + 1)
    const nextAmp = text.indexOf('&', i + 1)
    let end = text.length
    if (nextAt !== -1 && nextAt < end) end = nextAt
    if (nextHash !== -1 && nextHash < end) end = nextHash
    if (nextAmp !== -1 && nextAmp < end) end = nextAmp
    tokenSegments.push(makeTextSegment(text.slice(i, end), color))
    i = end
  }

  return mergeAdjacentText(tokenSegments)
}

/**
 * Split log text into plain/colored runs, `@角色名` role mentions, and explicit
 * `@#playerId` / `#玩家名` (and legacy `&玩家名`) player mentions. Bare player
 * names without a sigil remain plain text to avoid accidental false positives.
 */
export function parseLogText(
  text: string,
  ctx: ParseLogTextContext,
): LogTextSegment[] {
  if (!text) return []
  const roleIdEntries = buildRoleIdEntries(ctx.roles)
  const roleMentions = buildRoleMentionEntries(ctx.roles)
  const playersByIdLen = ctx.players
    .slice()
    .sort((a, b) => b.id.length - a.id.length)
  const playersByNameLen = ctx.players
    .filter((p) => p.name.trim().length > 0)
    .slice()
    .sort((a, b) => b.name.length - a.name.length || a.seatIndex - b.seatIndex)

  const roleById = new Map(ctx.roles.map((r) => [r.id, r]))

  if (!text.includes('[#')) {
    return parseInlineTokens(
      text,
      undefined,
      roleIdEntries,
      roleMentions,
      playersByIdLen,
      playersByNameLen,
      roleById,
    )
  }

  const out: LogTextSegment[] = []
  const re = new RegExp(TEXT_COLOR_TAG_RE.source, 'g')
  let lastIndex = 0
  for (const match of text.matchAll(re)) {
    const start = match.index ?? 0
    if (start > lastIndex) {
      out.push(
        ...parseInlineTokens(
          text.slice(lastIndex, start),
          undefined,
          roleIdEntries,
          roleMentions,
          playersByIdLen,
          playersByNameLen,
          roleById,
        ),
      )
    }
    const color = `#${match[1]!.toUpperCase()}`
    const body = match[2]!
    out.push(
      ...parseInlineTokens(
        body,
        color,
        roleIdEntries,
        roleMentions,
        playersByIdLen,
        playersByNameLen,
        roleById,
      ),
    )
    lastIndex = start + match[0].length
  }
  if (lastIndex < text.length) {
    out.push(
      ...parseInlineTokens(
        text.slice(lastIndex),
        undefined,
        roleIdEntries,
        roleMentions,
        playersByIdLen,
        playersByNameLen,
        roleById,
      ),
    )
  }
  return mergeAdjacentText(out)
}

function mergeAdjacentText(segments: LogTextSegment[]): LogTextSegment[] {
  const out: LogTextSegment[] = []
  for (const seg of segments) {
    const last = out[out.length - 1]
    if (
      seg.kind === 'text' &&
      last?.kind === 'text' &&
      last.color === seg.color
    ) {
      last.value += seg.value
    } else if (seg.kind === 'text') {
      out.push(makeTextSegment(seg.value, seg.color))
    } else {
      out.push(seg)
    }
  }
  return out
}

/** Plain export form: `name`, `name(role)`, or `name(perceived/override)` — no icon tokens. */
export function formatPlayerPlain(
  player: Player,
  role?: RoleDef,
  overrideRole?: RoleDef,
  locale?: AppLocale,
): string {
  const roleLabel = role ? localizeRoleName(role, locale) : undefined
  const overrideLabel = overrideRole
    ? localizeRoleName(overrideRole, locale)
    : undefined
  if (role && overrideRole && role.id !== overrideRole.id) {
    return `${player.name}(${roleLabel}/${overrideLabel})`
  }
  const effectiveLabel = roleLabel ?? overrideLabel
  if (!effectiveLabel) return player.name
  return `${player.name}(${effectiveLabel})`
}

/** Expand stored log text (tokens + @roles) to plain localized text for PNG export/preview. */
export function expandLogTextPlain(
  text: string,
  ctx: ParseLogTextContext,
  locale?: AppLocale,
): string {
  return parseLogText(text, ctx)
    .map((seg) => {
      if (seg.kind === 'text') return seg.value
      if (seg.kind === 'role') {
        const localized = localizeRoleName(seg.role, locale)
        if (
          seg.role.source === 'official' &&
          (seg.role.faction === 'fabled' || seg.role.faction === 'loric')
        ) {
          return resolveOfficialSpecialRoleName(seg.role.id, locale) ?? localized
        }
        return localized
      }
      return formatPlayerPlain(seg.player, seg.role, seg.overrideRole, locale)
    })
    .join('')
}

/**
 * Default alignment derived from a role's faction on round-table assignment:
 * townsfolk & outsider -> good (blue); minion & demon -> evil (red).
 */
export function defaultAlignmentForFaction(
  faction?: FactionId,
): 'good' | 'evil' | undefined {
  if (faction === 'townsfolk' || faction === 'outsider') return 'good'
  if (faction === 'minion' || faction === 'demon') return 'evil'
  return undefined
}

/** Chip color for a player/role mention — good blue / evil red like the mini-program log. */
export function logMentionColor(faction?: FactionId): string | undefined {
  if (!faction || faction === 'unknown') return undefined
  if (faction === 'townsfolk' || faction === 'outsider') return 'var(--good)'
  if (faction === 'minion' || faction === 'demon') return 'var(--evil)'
  // Travelers / fabled / loric — distinct but muted.
  if (faction === 'traveler') return '#c084fc'
  if (faction === 'fabled') return '#eab308'
  if (faction === 'loric') return '#14b8a6'
  return undefined
}

/**
 * Resolve the display color for a player mention, preferring dynamic alignment
 * (good -> blue, evil -> red, custom -> assigned unused color) over the role's
 * base faction color.
 */
export function resolvePlayerMentionColor(
  role?: RoleDef,
  alignment?: PlayerAlignment,
  alignmentColor?: string,
): string | undefined {
  if (alignment === 'good') return 'var(--good)'
  if (alignment === 'evil') return 'var(--evil)'
  if (alignment?.startsWith('custom:')) return alignmentColor
  return logMentionColor(role?.faction)
}

/** Roles whose localized or official name starts with / contains the query after `@`. */
export function filterRolesForMention(
  roles: readonly RoleDef[],
  query: string,
  locale?: AppLocale,
): RoleDef[] {
  const lng = locale ?? getCurrentLocale()
  const q = query.trim().toLowerCase()
  const list = roles.filter((r) => r.name.trim().length > 0)
  if (!q) {
    return list
      .slice()
      .sort((a, b) =>
        localizeRoleName(a, lng).localeCompare(
          localizeRoleName(b, lng),
          lng === 'en' ? 'en' : 'zh',
        ),
      )
  }
  return list
    .filter((r) => {
      const id = r.id.toLowerCase()
      const displayName = localizeRoleName(r, lng).toLowerCase()
      if (displayName.includes(q) || id.includes(q)) return true
      return getRoleMentionSearchNames(r).some((alias) =>
        alias.toLowerCase().includes(q),
      )
    })
    .sort((a, b) => {
      const aDisplay = localizeRoleName(a, lng)
      const bDisplay = localizeRoleName(b, lng)
      const aStarts = aDisplay.toLowerCase().startsWith(q) ? 0 : 1
      const bStarts = bDisplay.toLowerCase().startsWith(q) ? 0 : 1
      if (aStarts !== bStarts) return aStarts - bStarts
      return aDisplay.localeCompare(bDisplay, lng === 'en' ? 'en' : 'zh')
    })
}

/** Players filtered by name, seat number, or assigned role name after `#`. */
export function filterPlayersForMention<T extends Player>(
  players: readonly T[],
  query: string,
  roles: readonly RoleDef[] = [],
): T[] {
  const q = query.trim().toLowerCase()
  const list = players
    .filter((p) => p.name.trim().length > 0)
    .slice()
    .sort((a, b) => a.seatIndex - b.seatIndex)
  if (!q) return list
  const roleById = new Map(roles.map((r) => [r.id, r]))
  const rankOf = (p: T): number => {
    const name = p.name.toLowerCase()
    const seat = String(p.seatIndex + 1)
    const seatLabel = `${seat}号`
    const roleName = p.roleId
      ? (roleById.get(p.roleId)?.name.toLowerCase() ?? '')
      : ''
    const overrideRoleName = p.cognitiveOverrideRoleId
      ? (roleById.get(p.cognitiveOverrideRoleId)?.name.toLowerCase() ?? '')
      : ''
    if (name.startsWith(q)) return 0
    if (seat === q || seatLabel === q) return 1
    if (name.includes(q)) return 2
    if (
      roleName.includes(q) ||
      overrideRoleName.includes(q) ||
      seatLabel.includes(q)
    ) {
      return 3
    }
    return -1
  }
  return list
    .map((player) => ({ player, rank: rankOf(player) }))
    .filter((entry) => entry.rank >= 0)
    .sort(
      (a, b) =>
        a.rank - b.rank || a.player.seatIndex - b.player.seatIndex,
    )
    .map((entry) => entry.player)
}

/**
 * Find an active `@query` immediately before `cursor` in `value`.
 * Returns null when not in a mention context (or when typing a `@#` player token).
 */
export function activeMentionAt(
  value: string,
  cursor: number,
): { start: number; query: string } | null {
  const before = value.slice(0, cursor)
  const at = before.lastIndexOf('@')
  if (at < 0) return null
  if (before[at + 1] === '#') return null
  const query = before.slice(at + 1)
  // Mention query cannot contain whitespace, another sigil, or color-tag brackets.
  if (/[\s@#[\]|]/.test(query)) return null
  return { start: at, query }
}

/**
 * Find an active `#query` immediately before `cursor` in `value`.
 * Ignores `@#<playerId>` tokens and `[#RRGGBB|...]` color-tag prefixes.
 */
export function activePlayerMentionAt(
  value: string,
  cursor: number,
): { start: number; query: string } | null {
  const before = value.slice(0, cursor)
  const hash = before.lastIndexOf('#')
  if (hash < 0) return null
  if (hash > 0 && (before[hash - 1] === '@' || before[hash - 1] === '[')) {
    return null
  }
  const query = before.slice(hash + 1)
  if (/[\s@#[\]|]/.test(query)) return null
  return { start: hash, query }
}

export type ActiveComposerMention = {
  kind: 'role' | 'player'
  start: number
  query: string
}

/**
 * Find whichever mention trigger (`@` role or `#` player) is active at `cursor`.
 */
export function activeComposerMentionAt(
  value: string,
  cursor: number,
): ActiveComposerMention | null {
  const roleHit = activeMentionAt(value, cursor)
  const playerHit = activePlayerMentionAt(value, cursor)
  if (roleHit && playerHit) {
    return roleHit.start >= playerHit.start
      ? { kind: 'role', ...roleHit }
      : { kind: 'player', ...playerHit }
  }
  if (roleHit) return { kind: 'role', ...roleHit }
  if (playerHit) return { kind: 'player', ...playerHit }
  return null
}

export function insertMention(
  value: string,
  cursor: number,
  roleName: string,
): { value: string; cursor: number } {
  const active = activeMentionAt(value, cursor)
  if (!active) {
    const inserted = `@${roleName}`
    const next = value.slice(0, cursor) + inserted + value.slice(cursor)
    return { value: next, cursor: cursor + inserted.length }
  }
  const before = value.slice(0, active.start)
  const after = value.slice(cursor)
  const inserted = `@${roleName}`
  return {
    value: before + inserted + after,
    cursor: before.length + inserted.length,
  }
}

export function insertPlayerMention(
  value: string,
  cursor: number,
  playerName: string,
): { value: string; cursor: number } {
  const active = activePlayerMentionAt(value, cursor)
  if (!active) {
    const inserted = `#${playerName}`
    const next = value.slice(0, cursor) + inserted + value.slice(cursor)
    return { value: next, cursor: cursor + inserted.length }
  }
  const before = value.slice(0, active.start)
  const after = value.slice(cursor)
  const inserted = `#${playerName}`
  return {
    value: before + inserted + after,
    cursor: before.length + inserted.length,
  }
}

type ColorSpan = {
  start: number
  end: number
  contentStart: number
  contentEnd: number
  color: string
  content: string
}

const COLOR_PREFIX_LEN = 9 // `[#RRGGBB|`

function findColorSpans(value: string): ColorSpan[] {
  if (!value || !value.includes('[#')) return []
  const spans: ColorSpan[] = []
  const re = new RegExp(TEXT_COLOR_TAG_RE.source, 'g')
  for (const match of value.matchAll(re)) {
    const start = match.index ?? 0
    const end = start + match[0].length
    spans.push({
      start,
      end,
      contentStart: start + COLOR_PREFIX_LEN,
      contentEnd: end - 1,
      color: `#${match[1]!.toUpperCase()}`,
      content: match[2]!,
    })
  }
  return spans
}

function wrapPlainWithColor(plain: string, hex: string): string {
  if (!plain) return ''
  if (!plain.includes(']')) return `[${hex}|${plain}]`
  return plain
    .split(']')
    .map((part) => (part ? `[${hex}|${part}]` : ''))
    .join(']')
}

function clampSelection(
  valueLength: number,
  start: number,
  end: number,
): { start: number; end: number } {
  const s = Math.max(0, Math.min(valueLength, start))
  const e = Math.max(0, Math.min(valueLength, end))
  return s <= e ? { start: s, end: e } : { start: e, end: s }
}

/** Whether `[start, end]` overlaps or sits inside at least one `[#RRGGBB|...]` span. */
export function hasTextColorInRange(
  value: string,
  rawStart: number,
  rawEnd: number,
): boolean {
  const { start, end } = clampSelection(value.length, rawStart, rawEnd)
  const spans = findColorSpans(value)
  if (start === end) {
    return spans.some((sp) => start >= sp.start && start <= sp.end)
  }
  return spans.some((sp) => sp.end > start && sp.start < end)
}

/** Return the active `#RRGGBB` when `[start, end]` sits strictly inside one colored span. */
export function activeTextColorInRange(
  value: string,
  rawStart: number,
  rawEnd: number,
): string | undefined {
  const { start, end } = clampSelection(value.length, rawStart, rawEnd)
  const spans = findColorSpans(value)
  const hit = spans.find((sp) => start >= sp.start && end <= sp.end)
  return hit?.color
}

/**
 * Wrap `[rawStart, rawEnd]` with `[#RRGGBB|...]` without creating nested tags.
 * Recoloring an existing span updates its color in place; sub-range selections
 * split into flat adjacent spans. Keeps selection inside the colored content
 * so consecutive color switches work seamlessly.
 */
export function applyTextColorToRange(
  value: string,
  rawStart: number,
  rawEnd: number,
  rawHex: string,
): { value: string; start: number; end: number } {
  const { start, end } = clampSelection(value.length, rawStart, rawEnd)
  const hex = normalizeTextColorHex(rawHex)
  if (!hex || start >= end) {
    return { value, start, end }
  }
  const selectedRaw = value.slice(start, end)
  if (!stripTextColorMarkup(selectedRaw).trim()) {
    return { value, start, end }
  }

  const spans = findColorSpans(value)
  const containing = spans.find((sp) => start >= sp.start && end <= sp.end)
  if (containing) {
    const innerStart = Math.max(start, containing.contentStart)
    const innerEnd = Math.min(end, containing.contentEnd)
    if (innerEnd <= innerStart) {
      return { value, start, end }
    }
    const coversWholeContent =
      innerStart <= containing.contentStart && innerEnd >= containing.contentEnd
    if (coversWholeContent) {
      const replacement = `[${hex}|${containing.content}]`
      const nextValue =
        value.slice(0, containing.start) +
        replacement +
        value.slice(containing.end)
      return {
        value: nextValue,
        start: containing.start + COLOR_PREFIX_LEN,
        end: containing.start + COLOR_PREFIX_LEN + containing.content.length,
      }
    }

    const leftPart = value.slice(containing.contentStart, innerStart)
    const midPart = value.slice(innerStart, innerEnd)
    const rightPart = value.slice(innerEnd, containing.contentEnd)
    const prefix = leftPart ? `[${containing.color}|${leftPart}]` : ''
    const midWrapped = wrapPlainWithColor(midPart, hex)
    const suffix = rightPart ? `[${containing.color}|${rightPart}]` : ''
    const nextValue =
      value.slice(0, containing.start) +
      prefix +
      midWrapped +
      suffix +
      value.slice(containing.end)
    const nextStart =
      containing.start + prefix.length + (midWrapped.startsWith(`[${hex}|`) ? COLOR_PREFIX_LEN : 0)
    const nextEnd =
      containing.start + prefix.length + midWrapped.length - (midWrapped.endsWith(']') ? 1 : 0)
    return {
      value: nextValue,
      start: nextStart,
      end: Math.max(nextStart, nextEnd),
    }
  }

  const overlapping = spans.filter((sp) => sp.end > start && sp.start < end)
  if (overlapping.length === 0) {
    const wrapped = wrapPlainWithColor(selectedRaw, hex)
    const nextValue = value.slice(0, start) + wrapped + value.slice(end)
    const innerStart =
      start + (wrapped.startsWith(`[${hex}|`) ? COLOR_PREFIX_LEN : 0)
    const innerEnd =
      start + wrapped.length - (wrapped.endsWith(']') ? 1 : 0)
    return {
      value: nextValue,
      start: innerStart,
      end: Math.max(innerStart, innerEnd),
    }
  }

  const first = overlapping[0]!
  const last = overlapping[overlapping.length - 1]!
  const cutStart = Math.min(start, first.start)
  const cutEnd = Math.max(end, last.end)

  const leftKeep =
    start > first.contentStart
      ? value.slice(first.contentStart, Math.min(start, first.contentEnd))
      : ''
  const rightKeep =
    end < last.contentEnd
      ? value.slice(Math.max(end, last.contentStart), last.contentEnd)
      : ''

  const fullPlain = stripTextColorMarkup(value.slice(cutStart, cutEnd))
  const midPlain = fullPlain.slice(
    leftKeep.length,
    fullPlain.length - rightKeep.length,
  )
  const prefix = leftKeep ? `[${first.color}|${leftKeep}]` : ''
  const midWrapped = wrapPlainWithColor(midPlain, hex)
  const suffix = rightKeep ? `[${last.color}|${rightKeep}]` : ''
  const nextValue =
    value.slice(0, cutStart) + prefix + midWrapped + suffix + value.slice(cutEnd)
  const innerStart =
    cutStart + prefix.length + (midWrapped.startsWith(`[${hex}|`) ? COLOR_PREFIX_LEN : 0)
  const innerEnd =
    cutStart +
    prefix.length +
    midWrapped.length -
    (midWrapped.endsWith(']') ? 1 : 0)
  return {
    value: nextValue,
    start: innerStart,
    end: Math.max(innerStart, innerEnd),
  }
}

/**
 * Remove `[#RRGGBB|...]` color wrappers overlapping `[rawStart, rawEnd]`,
 * preserving outer non-selected portions of partially selected colored spans.
 */
export function clearTextColorInRange(
  value: string,
  rawStart: number,
  rawEnd: number,
): { value: string; start: number; end: number } {
  const { start, end } = clampSelection(value.length, rawStart, rawEnd)
  const spans = findColorSpans(value)
  if (spans.length === 0) return { value, start, end }

  if (start === end) {
    const caretSpan = spans.find((sp) => start >= sp.start && start <= sp.end)
    if (!caretSpan) return { value, start, end }
    const nextValue =
      value.slice(0, caretSpan.start) +
      caretSpan.content +
      value.slice(caretSpan.end)
    return {
      value: nextValue,
      start: caretSpan.start,
      end: caretSpan.start + caretSpan.content.length,
    }
  }

  const overlapping = spans.filter((sp) => sp.end > start && sp.start < end)
  if (overlapping.length === 0) return { value, start, end }

  const first = overlapping[0]!
  const last = overlapping[overlapping.length - 1]!
  const cutStart = Math.min(start, first.start)
  const cutEnd = Math.max(end, last.end)

  const leftKeep =
    start > first.contentStart
      ? value.slice(first.contentStart, Math.min(start, first.contentEnd))
      : ''
  const rightKeep =
    end < last.contentEnd
      ? value.slice(Math.max(end, last.contentStart), last.contentEnd)
      : ''

  const fullPlain = stripTextColorMarkup(value.slice(cutStart, cutEnd))
  const midPlain = fullPlain.slice(
    leftKeep.length,
    fullPlain.length - rightKeep.length,
  )
  const prefix = leftKeep ? `[${first.color}|${leftKeep}]` : ''
  const suffix = rightKeep ? `[${last.color}|${rightKeep}]` : ''
  const nextValue =
    value.slice(0, cutStart) + prefix + midPlain + suffix + value.slice(cutEnd)
  const nextStart = cutStart + prefix.length
  return {
    value: nextValue,
    start: nextStart,
    end: nextStart + midPlain.length,
  }
}
