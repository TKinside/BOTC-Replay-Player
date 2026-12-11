import type { RoleDef, ScriptSnapshot } from '@/domain'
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
    imageUrl: partial.imageUrl,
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
    options.resolveOfficial ?? ((id: string) => officialRoleLibrary.getRoleSync(id))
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
      const obj = entry as Record<string, unknown>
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
        if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : undefined
        if (typeof v === 'string' && v.trim()) {
          const n = Number(v.trim())
          return Number.isFinite(n) && n > 0 ? n : undefined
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
  const snapshot: ScriptSnapshot = {
    origin: { kind: 'townsquare-json' },
    id: cleanRoleId(name) || 'custom',
    name,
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
