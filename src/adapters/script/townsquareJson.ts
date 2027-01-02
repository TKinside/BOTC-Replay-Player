import type { RoleDef, ScriptSnapshot } from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import { lookupOfficialSpecialFabledRole } from '@/lib/grimoireSetup'
import { normalizeScriptVersion } from '@/lib/scriptVersioning'
import { lookupWikiRole } from '@/lib/wikiRoleIndex'
import { cleanRoleId, mapTeamToFaction } from './normalize'
import { officialRoleLibrary } from './officialRoleLibrary'

/**
 * Townsquare-compatible Script JSON shapes (loose).
 * Top-level is an array: `_meta` object, role id strings, or full role objects.
 */
export type TownsquareScriptInput = unknown

export interface TownsquareParseResult {
  ok: true
  snapshot: ScriptSnapshot
  warnings: string[]
}

export interface TownsquareParseError {
  ok: false
  errors: string[]
}

export type TownsquareParseOutcome = TownsquareParseResult | TownsquareParseError

export interface ParseTownsquareOptions {
  /** Lookup to complete known role ids. Defaults to OfficialRoleLibrary. */
  resolveOfficial?: (id: string) => RoleDef | undefined
}

export { cleanRoleId, mapTeamToFaction }

function extractStringField(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

/**
 * Resolve the script author from `script.author` or legacy `_meta` fields
 * (`author`, `creator`, `designer`).
 */
export function resolveScriptAuthor(
  script: Pick<ScriptSnapshot, 'author' | 'meta'>,
): string | undefined {
  const direct = extractStringField(script.author)
  if (direct) return direct
  const meta = script.meta
  if (!meta) return undefined
  for (const key of ['author', 'creator', 'designer']) {
    const hit = extractStringField(meta[key])
    if (hit) return hit
  }
  return undefined
}

function extractImageUrlField(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed.length > 0 ? trimmed : undefined
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === 'string' && item.trim().length > 0) {
        return item.trim()
      }
    }
  }
  return undefined
}

/**
 * Resolve the script's title/logo image URL from `logoUrl` or raw `_meta` fields
 * (`logo`, `image`, `titleImage`, `cover`, `icon`).
 */
export function resolveScriptLogoUrl(
  script: Pick<ScriptSnapshot, 'logoUrl' | 'meta'>,
): string | undefined {
  const direct = extractImageUrlField(script.logoUrl)
  if (direct) return direct
  const meta = script.meta
  if (!meta) return undefined
  for (const key of ['logo', 'image', 'titleImage', 'cover', 'icon']) {
    const hit = extractImageUrlField(meta[key])
    if (hit) return hit
  }
  return undefined
}

const OLD_ROLE_SUFFIX_RE = /old\d+$/iu

/**
 * Expand compressed numeric-keyed custom role objects exported by `bra1n/townsquare`
 * (`"0".."12"`) and `limpy01/townsquare` (`"0".."13"`, with `"11": jinxes`) into
 * canonical Townsquare role objects while preserving full role objects unchanged.
 */
export function expandCompressedTownsquareRole(
  obj: Record<string, unknown>,
): Record<string, unknown> {
  if (typeof obj.id === 'string' && obj.id.trim().length > 0) {
    return obj
  }
  const rawZero = obj['0']
  if (typeof rawZero !== 'string' || !rawZero.trim()) {
    return obj
  }

  const expanded: Record<string, unknown> = {
    id: rawZero.trim(),
    edition:
      typeof obj['4'] === 'string' && obj['4'].trim() ? obj['4'] : 'custom',
  }
  if (typeof obj['1'] === 'string') expanded.name = obj['1']
  if (typeof obj['2'] === 'string' || Array.isArray(obj['2'])) {
    expanded.image = obj['2']
  }
  if (typeof obj['3'] === 'string') expanded.ability = obj['3']
  if (obj['5'] !== undefined) expanded.firstNight = obj['5']
  if (typeof obj['6'] === 'string') expanded.firstNightReminder = obj['6']
  if (obj['7'] !== undefined) expanded.otherNight = obj['7']
  if (typeof obj['8'] === 'string') expanded.otherNightReminder = obj['8']
  if (Array.isArray(obj['9'])) expanded.reminders = obj['9']
  if (Array.isArray(obj['10'])) expanded.remindersGlobal = obj['10']

  if (Array.isArray(obj['11'])) {
    expanded.jinxes = obj['11']
  }

  if (typeof obj['12'] === 'boolean') {
    expanded.setup = obj['12']
  } else if (typeof obj['11'] === 'boolean') {
    expanded.setup = obj['11']
  }

  if (typeof obj['13'] === 'string' && obj['13'].trim()) {
    expanded.team = obj['13']
  } else if (typeof obj['12'] === 'string' && obj['12'].trim()) {
    expanded.team = obj['12']
  } else {
    expanded.team = 'townsfolk'
  }

  return expanded
}

function resolveCatalogEntryDirect(
  candidateId: string,
  locale: AppLocale,
): RoleDef | undefined {
  const fromOfficial = officialRoleLibrary.getRoleSync(candidateId, locale)
  if (fromOfficial) return fromOfficial

  const wikiHit = lookupWikiRole({ id: candidateId, name: '' }, locale)
  if (wikiHit) {
    const setup = Boolean(wikiHit.mechanics?.timing.includes('setup'))
    return {
      id: cleanRoleId(wikiHit.id) || candidateId,
      name: wikiHit.name,
      faction: wikiHit.faction,
      ability: wikiHit.ability,
      iconKey: wikiHit.id,
      reminders: wikiHit.mechanics?.reminders?.map((r) => r.label),
      source: 'official',
      ...(setup ? { raw: { id: wikiHit.id, setup: true } } : {}),
    }
  }

  return lookupOfficialSpecialFabledRole(candidateId, locale)
}

/**
 * Resolve an official / Experimental / 华灯初上 role ID from the bundled
 * `OfficialRoleLibrary` (94 core roles) or `WIKI_ROLE_INDEX` (205 roles),
 * falling back across trailing `old\d+` revision suffixes used by `limpy01/townsquare`.
 */
export function resolveCatalogRoleFallback(
  id: string,
  locale?: AppLocale,
): RoleDef | undefined {
  const lng = locale ?? getCurrentLocale()
  const clean = cleanRoleId(id)
  if (!clean) return undefined
  const direct = resolveCatalogEntryDirect(clean, lng)
  if (direct) return direct
  if (OLD_ROLE_SUFFIX_RE.test(clean)) {
    const stripped = clean.replace(OLD_ROLE_SUFFIX_RE, '')
    if (stripped) return resolveCatalogEntryDirect(stripped, lng)
  }
  return undefined
}

function mergeRole(
  id: string,
  partial: Partial<RoleDef> & { raw?: Record<string, unknown> },
  resolveOfficial: (id: string) => RoleDef | undefined,
  warnings: string[],
): RoleDef {
  const official = resolveOfficial(id)
  const hasCustomBody =
    typeof partial.name === 'string' &&
    partial.name.trim().length > 0 &&
    typeof partial.ability === 'string' &&
    partial.ability.trim().length > 0 &&
    partial.faction !== undefined &&
    partial.faction !== 'unknown'

  if (!official && !hasCustomBody) {
    if (!partial.name || partial.faction === 'unknown') {
      warnings.push(
        `角色「${id}」不在官方库且缺少完整自定义字段（需要 name + team + ability），已尽力保留`,
      )
    }
  }

  const faction =
    partial.faction && partial.faction !== 'unknown'
      ? partial.faction
      : (official?.faction ?? 'unknown')

  const hasExplicitFirstNight =
    partial.raw !== undefined && 'firstNight' in partial.raw
  const hasExplicitOtherNight =
    partial.raw !== undefined && 'otherNight' in partial.raw

  return {
    id,
    name: partial.name?.trim() || official?.name || id,
    faction,
    ability: partial.ability ?? official?.ability,
    iconKey: partial.iconKey ?? official?.iconKey ?? id,
    imageUrl:
      partial.imageUrl ??
      (!partial.name && !partial.ability ? official?.imageUrl : undefined),
    firstNight:
      partial.firstNight ??
      (!hasExplicitFirstNight ? official?.firstNight : undefined),
    otherNight:
      partial.otherNight ??
      (!hasExplicitOtherNight ? official?.otherNight : undefined),
    reminders: partial.reminders ?? official?.reminders,
    source: official
      ? partial.name || partial.ability
        ? 'script-json'
        : 'official'
      : 'script-json',
    raw: partial.raw,
  }
}

/**
 * Parse townsquare Script JSON into an internal ScriptSnapshot.
 * Known ids are completed from the official library; custom roles keep JSON fields.
 */
export function parseTownsquareScript(
  input: TownsquareScriptInput,
  options: ParseTownsquareOptions = {},
): TownsquareParseOutcome {
  const resolveOfficial =
    options.resolveOfficial ?? ((id: string) => resolveCatalogRoleFallback(id))
  const warnings: string[] = []
  const errors: string[] = []

  if (!Array.isArray(input)) {
    return { ok: false, errors: ['Script JSON 顶层必须是数组'] }
  }

  let name = '未命名脚本'
  let author: string | undefined
  let meta: Record<string, unknown> | undefined
  const roles: RoleDef[] = []
  const seen = new Set<string>()

  for (const entry of input) {
    if (typeof entry === 'string') {
      const id = cleanRoleId(entry)
      if (!id) {
        warnings.push(`跳过无法归一的角色 id: ${JSON.stringify(entry)}`)
        continue
      }
      if (seen.has(id)) {
        warnings.push(`重复角色 id 已跳过: ${id}`)
        continue
      }
      seen.add(id)
      roles.push(
        mergeRole(id, { raw: { id: entry } }, resolveOfficial, warnings),
      )
      continue
    }

    if (entry && typeof entry === 'object') {
      const obj = expandCompressedTownsquareRole(entry as Record<string, unknown>)
      if (obj.id === '_meta') {
        if (typeof obj.name === 'string' && obj.name.trim()) name = obj.name
        author =
          extractStringField(obj.author) ??
          extractStringField(obj.creator) ??
          extractStringField(obj.designer)
        meta = { ...obj }
        continue
      }

      const idRaw = typeof obj.id === 'string' ? obj.id : undefined
      if (!idRaw) {
        warnings.push('跳过缺少 id 的角色对象')
        continue
      }
      const id = cleanRoleId(idRaw)
      if (!id) {
        warnings.push(`跳过无法归一的角色 id: ${idRaw}`)
        continue
      }
      if (seen.has(id)) {
        warnings.push(`重复角色 id 已跳过: ${id}`)
        continue
      }
      seen.add(id)

      const parseNightNum = (v: unknown): number | undefined => {
        if (typeof v === 'number') {
          if (!Number.isFinite(v) || v === 0) return undefined
          return Math.abs(v)
        }
        if (typeof v === 'string' && v.trim()) {
          const n = Number(v.trim())
          if (!Number.isFinite(n) || n === 0) return undefined
          return Math.abs(n)
        }
        return undefined
      }

      roles.push(
        mergeRole(
          id,
          {
            name: typeof obj.name === 'string' ? obj.name : undefined,
            ability: typeof obj.ability === 'string' ? obj.ability : undefined,
            faction: mapTeamToFaction(obj.team),
            imageUrl: extractImageUrlField(obj.image),
            firstNight: parseNightNum(obj.firstNight),
            otherNight: parseNightNum(obj.otherNight),
            reminders: Array.isArray(obj.reminders)
              ? obj.reminders.filter((r): r is string => typeof r === 'string')
              : undefined,
            raw: obj,
          },
          resolveOfficial,
          warnings,
        ),
      )
      continue
    }

    warnings.push(`跳过无法识别的数组元素: ${typeof entry}`)
  }

  // Apply `_meta.firstNight` / `_meta.otherNight` role-id order arrays when role-level numbers are absent.
  if (meta) {
    const applyMetaOrder = (
      list: unknown,
      field: 'firstNight' | 'otherNight',
    ) => {
      if (!Array.isArray(list)) return
      const indexById = new Map<string, number>()
      let pos = 1
      for (const item of list) {
        if (typeof item === 'string') {
          const id = cleanRoleId(item)
          if (id && !indexById.has(id)) indexById.set(id, pos)
        }
        pos += 1
      }
      if (indexById.size === 0) return
      for (const role of roles) {
        if (role[field] === undefined) {
          const hit = indexById.get(role.id)
          if (hit !== undefined) role[field] = hit
        }
      }
    }
    applyMetaOrder(meta.firstNight, 'firstNight')
    applyMetaOrder(meta.otherNight, 'otherNight')
  }

  if (roles.length === 0) {
    errors.push('脚本中没有可解析的角色')
  }

  if (errors.length > 0) {
    return { ok: false, errors }
  }

  const logoUrl = resolveScriptLogoUrl({ meta })
  const version = normalizeScriptVersion(meta?.version)
  const snapshot: ScriptSnapshot = {
    origin: { kind: 'townsquare-json' },
    id: cleanRoleId(name) || 'custom',
    name,
    ...(version ? { version } : {}),
    author,
    logoUrl,
    roles,
    meta,
  }

  return { ok: true, snapshot, warnings }
}

/** Parse from a JSON text string (paste / file). */
export function parseTownsquareScriptText(
  text: string,
  options?: ParseTownsquareOptions,
): TownsquareParseOutcome {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, errors: ['不是合法的 JSON'] }
  }
  return parseTownsquareScript(parsed, options)
}

/** Adapter façade matching the plan name. */
export const TownsquareScriptAdapter = {
  parse: parseTownsquareScript,
  parseText: parseTownsquareScriptText,
  cleanRoleId,
  mapTeamToFaction,
}
