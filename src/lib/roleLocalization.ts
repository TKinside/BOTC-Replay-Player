import type { RoleDef, ScriptSnapshot } from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import officialScriptsZhRaw from '@/data/officialScripts.json'
import officialScriptsEnRaw from '@/data/officialScripts.en.json'
import wikiRoleIndexZhRaw from '@/data/wikiRoleIndex.json'
import wikiRoleIndexEnRaw from '@/data/wikiRoleIndex.en.json'

type OfficialEditionId = 'tb' | 'bmr' | 'snv' | 'ngj' | 'luf' | 'all-roles'

export interface OfficialEditionLocaleMeta {
  name: string
  author: string
  logoUrl?: string
  summary: string
  description: string
}

export interface OfficialRoleEnglishOverlay {
  name: string
  ability?: string
  imageUrl?: string
  reminders?: string[]
  remindersGlobal?: string[]
  firstNightReminder?: string
  otherNightReminder?: string
}

interface OfficialRoleChineseMeta {
  name: string
  aliases?: string[]
  ability?: string
  imageUrl?: string
  reminders?: string[]
  remindersGlobal?: string[]
  firstNightReminder?: string
  otherNightReminder?: string
}

const OFFICIAL_EDITIONS_ZH = new Map<OfficialEditionId, OfficialEditionLocaleMeta>()
const OFFICIAL_ROLES_ZH = new Map<string, OfficialRoleChineseMeta>()

function cleanRoleKey(raw: string | undefined): string {
  return (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

for (const ed of officialScriptsZhRaw.editions as Array<{
  id: OfficialEditionId
  name: string
  author: string
  logoUrl?: string
  summary: string
  description: string
  roles: Array<{
    id: string
    name: string
    ability?: string
    imageUrl?: string
    reminders?: string[]
    remindersGlobal?: string[]
    firstNightReminder?: string
    otherNightReminder?: string
  }>
}>) {
  OFFICIAL_EDITIONS_ZH.set(ed.id, {
    name: ed.name,
    author: ed.author,
    logoUrl: ed.logoUrl,
    summary: ed.summary,
    description: ed.description,
  })
  for (const r of ed.roles) {
    const key = cleanRoleKey(r.id)
    if (!key || OFFICIAL_ROLES_ZH.has(key)) continue
    OFFICIAL_ROLES_ZH.set(key, {
      name: r.name,
      ability: r.ability,
      imageUrl: r.imageUrl,
      reminders: r.reminders,
      remindersGlobal: r.remindersGlobal,
      firstNightReminder: r.firstNightReminder,
      otherNightReminder: r.otherNightReminder,
    })
  }
}

for (const r of wikiRoleIndexZhRaw.roles as Array<{
  id: string
  name: string
  aliases?: string[]
  ability?: string
  imageUrl?: string
}>) {
  const key = cleanRoleKey(r.id)
  if (!key) continue
  const existing = OFFICIAL_ROLES_ZH.get(key)
  if (existing) {
    if (r.aliases && r.aliases.length > 0) {
      const merged = new Set([...(existing.aliases ?? []), ...r.aliases])
      existing.aliases = [...merged]
    }
    if (!existing.imageUrl && r.imageUrl) {
      existing.imageUrl = r.imageUrl
    }
  } else {
    OFFICIAL_ROLES_ZH.set(key, {
      name: r.name,
      aliases: r.aliases,
      ability: r.ability,
      ...(r.imageUrl ? { imageUrl: r.imageUrl } : {}),
    })
  }
}

OFFICIAL_EDITIONS_ZH.set('all-roles', {
  name: '全角色合集',
  author: '官方收录全集',
  summary:
    '收录全部 205 个官方角色（含三大基础剧本、实验性角色、华灯初上、山雨欲来与全部旅行者），开局即可检索指派。',
  description:
    '内置完整官方角色池，涵盖暗流涌动、黯月初升、梦殒春宵、实验性角色、华灯初上、山雨欲来及全部旅行者共 205 个官方收录角色，适合自由混搭或快速开局，无需额外导入剧本 JSON。',
})

const editionsEnRecord = (
  officialScriptsEnRaw as { editions: Record<string, OfficialEditionLocaleMeta> }
).editions
const OFFICIAL_EDITIONS_EN = new Map<OfficialEditionId, OfficialEditionLocaleMeta>(
  Object.entries(editionsEnRecord) as Array<
    [OfficialEditionId, OfficialEditionLocaleMeta]
  >,
)
OFFICIAL_EDITIONS_EN.set('all-roles', {
  name: 'All Official Roles',
  author: 'Official Complete Catalog',
  summary:
    'All 205 official roles across base editions, Experimental, Huadeng, Shanyu, and all Travelers—ready to assign without importing JSON.',
  description:
    'Built-in complete character pool containing all 205 bundled official Blood on the Clocktower roles (Trouble Brewing, Bad Moon Rising, Sects & Violets, Experimental, Huadeng, Shanyu, and all Travelers) for instant setup and freeform matches.',
})

const OFFICIAL_ROLES_EN = new Map<string, OfficialRoleEnglishOverlay>()
const officialScriptRolesEn = (
  officialScriptsEnRaw as { roles: Record<string, OfficialRoleEnglishOverlay> }
).roles
for (const [id, entry] of Object.entries(officialScriptRolesEn)) {
  const key = cleanRoleKey(id)
  if (key) OFFICIAL_ROLES_EN.set(key, entry)
}
const wikiRolesEnRecord = (
  wikiRoleIndexEnRaw as { roles: Record<string, OfficialRoleEnglishOverlay> }
).roles
for (const [id, entry] of Object.entries(wikiRolesEnRecord)) {
  const key = cleanRoleKey(id)
  if (key && !OFFICIAL_ROLES_EN.has(key)) {
    OFFICIAL_ROLES_EN.set(key, entry)
  }
}

function isOfficialEditionId(raw: string | undefined): raw is OfficialEditionId {
  return (
    raw === 'tb' ||
    raw === 'bmr' ||
    raw === 'snv' ||
    raw === 'ngj' ||
    raw === 'luf' ||
    raw === 'all-roles'
  )
}

export function getOfficialEditionEnglishMeta(
  editionId: OfficialEditionId,
): OfficialEditionLocaleMeta | undefined {
  return OFFICIAL_EDITIONS_EN.get(editionId)
}

export function getOfficialEditionChineseMeta(
  editionId: OfficialEditionId,
): OfficialEditionLocaleMeta | undefined {
  return OFFICIAL_EDITIONS_ZH.get(editionId)
}

export function getOfficialRoleEnglishOverlay(
  roleId: string,
): OfficialRoleEnglishOverlay | undefined {
  return OFFICIAL_ROLES_EN.get(cleanRoleKey(roleId))
}

export function getOfficialRoleChineseMeta(
  roleId: string,
): OfficialRoleChineseMeta | undefined {
  return OFFICIAL_ROLES_ZH.get(cleanRoleKey(roleId))
}

function normalizeNameCompare(raw: string | undefined): string {
  return (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-_'"’]+/g, '')
}

/**
 * True when `role` comes from the official library or carries an unmodified
 * official Chinese/English name (or alias) for its canonical role ID.
 * Custom homebrew roles that reuse an icon ID under a custom name return false.
 */
export function isOfficialRoleUnmodifiedName(
  role: Pick<RoleDef, 'id' | 'name'> & { source?: RoleDef['source'] },
): boolean {
  if (role.source === 'official') return true
  const key = cleanRoleKey(role.id)
  if (!key) return false
  const zh = OFFICIAL_ROLES_ZH.get(key)
  const en = OFFICIAL_ROLES_EN.get(key)
  if (!zh && !en) return false

  const normName = normalizeNameCompare(role.name)
  if (!normName || normName === key) return true
  if (zh && normalizeNameCompare(zh.name) === normName) return true
  if (zh?.aliases?.some((a) => normalizeNameCompare(a) === normName)) return true
  if (en && normalizeNameCompare(en.name) === normName) return true
  return false
}

/** Resolve the localized display name for a RoleDef while preserving custom homebrew names. */
export function localizeRoleName(
  role: Pick<RoleDef, 'id' | 'name'> & { source?: RoleDef['source'] },
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  if (!isOfficialRoleUnmodifiedName(role)) return role.name
  const key = cleanRoleKey(role.id)
  if (lng === 'en') {
    return OFFICIAL_ROLES_EN.get(key)?.name ?? role.name
  }
  return OFFICIAL_ROLES_ZH.get(key)?.name ?? role.name
}

function resolveLocalizedOfficialImageUrl(
  currentUrl: string | undefined,
  zhUrl: string | undefined,
  enUrl: string | undefined,
  targetLocale: AppLocale,
): string | undefined {
  const cleanCurrent = currentUrl?.trim()
  if (!cleanCurrent) return currentUrl
  const cleanZh = zhUrl?.trim()
  const cleanEn = enUrl?.trim()
  if ((cleanZh && cleanCurrent === cleanZh) || (cleanEn && cleanCurrent === cleanEn)) {
    return (targetLocale === 'en' ? cleanEn : cleanZh) ?? currentUrl
  }
  return currentUrl
}

/** Return a copy of `role` with localized official name, ability, icon, and reminders for `locale`. */
export function localizeRoleDef(role: RoleDef, locale?: AppLocale): RoleDef {
  const lng = locale ?? getCurrentLocale()
  if (!isOfficialRoleUnmodifiedName(role)) return role

  const key = cleanRoleKey(role.id)
  const zh = OFFICIAL_ROLES_ZH.get(key)
  const en = OFFICIAL_ROLES_EN.get(key)
  const nextImageUrl = resolveLocalizedOfficialImageUrl(
    role.imageUrl,
    zh?.imageUrl,
    en?.imageUrl,
    lng,
  )

  if (lng === 'en') {
    if (!en) return role
    const nextRaw = role.raw ? { ...role.raw } : undefined
    if (nextRaw) {
      if (en.firstNightReminder) nextRaw.firstNightReminder = en.firstNightReminder
      if (en.otherNightReminder) nextRaw.otherNightReminder = en.otherNightReminder
      if (en.remindersGlobal) nextRaw.remindersGlobal = [...en.remindersGlobal]
    }
    return {
      ...role,
      name: en.name,
      ability: en.ability ?? role.ability,
      imageUrl: nextImageUrl,
      reminders: en.reminders ? [...en.reminders] : role.reminders,
      raw: nextRaw,
    }
  }

  if (!zh) return role
  const nextRaw = role.raw ? { ...role.raw } : undefined
  if (nextRaw) {
    if (zh.firstNightReminder) nextRaw.firstNightReminder = zh.firstNightReminder
    if (zh.otherNightReminder) nextRaw.otherNightReminder = zh.otherNightReminder
    if (zh.remindersGlobal) nextRaw.remindersGlobal = [...zh.remindersGlobal]
  }
  return {
    ...role,
    name: zh.name,
    ability: zh.ability ?? role.ability,
    imageUrl: nextImageUrl,
    reminders: zh.reminders ? [...zh.reminders] : role.reminders,
    raw: nextRaw,
  }
}

/** Map all script roles to the target (or current) display locale without mutating inputs. */
export function localizeScriptRoles(
  roles: readonly RoleDef[],
  locale?: AppLocale,
): RoleDef[] {
  const lng = locale ?? getCurrentLocale()
  return roles.map((r) => localizeRoleDef(r, lng))
}

function resolveOfficialEditionId(
  script: Pick<ScriptSnapshot, 'origin' | 'id' | 'name'>,
): OfficialEditionId | undefined {
  if (script.origin.kind === 'official-library') {
    if (isOfficialEditionId(script.origin.editionId)) {
      return script.origin.editionId
    }
    if (isOfficialEditionId(script.id)) {
      return script.id
    }
    return undefined
  }
  if (isOfficialEditionId(script.id)) {
    const zhName = OFFICIAL_EDITIONS_ZH.get(script.id)?.name
    const enName = OFFICIAL_EDITIONS_EN.get(script.id)?.name
    if (script.name === zhName || script.name === enName) {
      return script.id
    }
  }
  return undefined
}

function extractRawLogoField(value: unknown): string | undefined {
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

function extractRawScriptLogoUrl(
  script: Pick<ScriptSnapshot, 'logoUrl' | 'meta'>,
): string | undefined {
  const direct = extractRawLogoField(script.logoUrl)
  if (direct) return direct
  const meta = script.meta
  if (!meta) return undefined
  for (const key of ['logo', 'image', 'titleImage', 'cover', 'icon']) {
    const hit = extractRawLogoField(meta[key])
    if (hit) return hit
  }
  return undefined
}

function extractRawStringField(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : undefined
}

function extractRawScriptAuthor(
  script: Pick<ScriptSnapshot, 'author' | 'meta'>,
): string | undefined {
  const direct = extractRawStringField(script.author)
  if (direct) return direct
  const meta = script.meta
  if (!meta) return undefined
  for (const key of ['author', 'creator', 'designer']) {
    const hit = extractRawStringField(meta[key])
    if (hit) return hit
  }
  return undefined
}

/** Resolve the localized script title for official editions and empty placeholder scripts. */
export function localizeScriptName(
  script: Pick<ScriptSnapshot, 'origin' | 'id' | 'name'>,
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  if (script.id === 'unset' || script.name === '未选择脚本' || script.name === 'No Script') {
    return lng === 'en' ? 'No Script' : '未选择脚本'
  }

  const editionId = resolveOfficialEditionId(script)
  if (!editionId) return script.name
  const meta =
    lng === 'en'
      ? OFFICIAL_EDITIONS_EN.get(editionId)
      : OFFICIAL_EDITIONS_ZH.get(editionId)
  return meta?.name ?? script.name
}

/**
 * Resolve the localized script logo URL for official editions while preserving
 * custom script logos and logo-less snapshots.
 */
export function localizeScriptLogoUrl(
  script: Pick<ScriptSnapshot, 'origin' | 'id' | 'name' | 'logoUrl' | 'meta'>,
  locale?: AppLocale,
): string | undefined {
  const lng = locale ?? getCurrentLocale()
  const rawLogo = extractRawScriptLogoUrl(script)
  const editionId = resolveOfficialEditionId(script)
  if (!editionId) return rawLogo

  const zhLogo = OFFICIAL_EDITIONS_ZH.get(editionId)?.logoUrl?.trim() || undefined
  const enLogo = OFFICIAL_EDITIONS_EN.get(editionId)?.logoUrl?.trim() || undefined

  if (script.origin.kind === 'official-library') {
    return (lng === 'en' ? enLogo : zhLogo) ?? rawLogo
  }
  if (!rawLogo) return undefined
  if ((zhLogo && rawLogo === zhLogo) || (enLogo && rawLogo === enLogo)) {
    return (lng === 'en' ? enLogo : zhLogo) ?? rawLogo
  }
  return rawLogo
}

/** Resolve the localized script author for official editions while preserving custom authors. */
export function localizeScriptAuthor(
  script: Pick<ScriptSnapshot, 'origin' | 'id' | 'name' | 'author' | 'meta'>,
  locale?: AppLocale,
): string | undefined {
  const lng = locale ?? getCurrentLocale()
  const rawAuthor = extractRawScriptAuthor(script)
  const editionId = resolveOfficialEditionId(script)
  if (!editionId) return rawAuthor

  const zhAuthor = OFFICIAL_EDITIONS_ZH.get(editionId)?.author?.trim()
  const enAuthor = OFFICIAL_EDITIONS_EN.get(editionId)?.author?.trim()

  if (
    script.origin.kind === 'official-library' ||
    (rawAuthor && ((zhAuthor && rawAuthor === zhAuthor) || (enAuthor && rawAuthor === enAuthor)))
  ) {
    return (lng === 'en' ? enAuthor : zhAuthor) ?? rawAuthor
  }
  return rawAuthor
}

/**
 * Return all searchable/mentionable names for a role across zh-CN & en
 * (only includes cross-language official names when `isOfficialRoleUnmodifiedName`).
 */
export function getRoleMentionSearchNames(
  role: Pick<RoleDef, 'id' | 'name'> & { source?: RoleDef['source'] },
): string[] {
  const out: string[] = []
  const pushUnique = (val: string | undefined) => {
    const trimmed = val?.trim()
    if (trimmed && !out.includes(trimmed)) out.push(trimmed)
  }

  pushUnique(role.name)
  if (isOfficialRoleUnmodifiedName(role)) {
    const key = cleanRoleKey(role.id)
    const zh = OFFICIAL_ROLES_ZH.get(key)
    const en = OFFICIAL_ROLES_EN.get(key)
    pushUnique(zh?.name)
    if (zh?.aliases) {
      for (const alias of zh.aliases) pushUnique(alias)
    }
    pushUnique(en?.name)
  }
  return out
}
