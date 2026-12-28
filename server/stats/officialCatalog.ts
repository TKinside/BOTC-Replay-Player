import fs from 'node:fs'

export type OfficialEditionId = 'tb' | 'bmr' | 'snv' | 'ngj' | 'luf'

export interface OfficialEditionEntry {
  id: OfficialEditionId
  nameZh: string
  nameEn: string
}

export interface OfficialRoleEntry {
  canonicalId: string
  nameZh: string
  nameEn: string
  faction: string
  abilityZh: string
  abilityEn: string
}

interface RawEdition {
  id: string
  name: string
  roles: Array<{
    id: string
    name: string
    faction: string
    ability?: string
  }>
}

interface RawEditionEnMeta {
  name: string
}

interface RawRoleEnMeta {
  name: string
  ability?: string
}

interface RawScriptsEnFile {
  editions: Record<string, RawEditionEnMeta>
  roles: Record<string, RawRoleEnMeta>
}

interface RawWikiRoleZh {
  id: string
  name: string
  aliases?: string[]
  faction: string
  ability?: string
}

interface RawWikiRoleEn {
  name: string
  ability?: string
}

const VALID_EDITION_IDS = new Set<string>(['tb', 'bmr', 'snv', 'ngj', 'luf'])

export function cleanRoleKey(raw: string | undefined): string {
  return (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

function normalizeName(raw: string | undefined): string {
  return (raw ?? '').trim().toLowerCase().replace(/\s+/g, '')
}

function normalizeAbility(raw: string | undefined): string {
  return (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s，。、；：！？“”‘’（）()[\]{}<>,.;:!?"'\-—–·]/g, '')
}

function loadJson<T>(relativePath: string): T {
  const url = new URL(relativePath, import.meta.url)
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T
}

const officialEditionsById = new Map<OfficialEditionId, OfficialEditionEntry>()
const officialEditionsByName = new Map<string, OfficialEditionEntry>()
const officialRolesById = new Map<string, OfficialRoleEntry>()
const officialRolesByName = new Map<string, OfficialRoleEntry>()

function registerRoleName(name: string | undefined, entry: OfficialRoleEntry): void {
  const key = normalizeName(name)
  if (!key) return
  if (!officialRolesByName.has(key)) {
    officialRolesByName.set(key, entry)
  }
}

function buildCatalog(): void {
  const scriptsZh = loadJson<{ editions: RawEdition[] }>('../../src/data/officialScripts.json')
  const scriptsEn = loadJson<RawScriptsEnFile>('../../src/data/officialScripts.en.json')
  const wikiZh = loadJson<{ roles: RawWikiRoleZh[] }>('../../src/data/wikiRoleIndex.json')
  const wikiEn = loadJson<{ roles: Record<string, RawWikiRoleEn> }>('../../src/data/wikiRoleIndex.en.json')

  for (const ed of scriptsZh.editions) {
    if (!VALID_EDITION_IDS.has(ed.id)) continue
    const id = ed.id as OfficialEditionId
    const enEd = scriptsEn.editions[id]
    const entry: OfficialEditionEntry = {
      id,
      nameZh: ed.name.trim(),
      nameEn: enEd?.name.trim() || ed.name.trim(),
    }
    officialEditionsById.set(id, entry)
    officialEditionsByName.set(normalizeName(entry.nameZh), entry)
    officialEditionsByName.set(normalizeName(entry.nameEn), entry)

    for (const r of ed.roles) {
      const key = cleanRoleKey(r.id)
      if (!key) continue
      const enRole = scriptsEn.roles[r.id] ?? scriptsEn.roles[key]
      const roleEntry: OfficialRoleEntry = {
        canonicalId: key,
        nameZh: r.name.trim(),
        nameEn: enRole?.name.trim() || r.name.trim(),
        faction: r.faction || 'unknown',
        abilityZh: r.ability ?? '',
        abilityEn: enRole?.ability ?? '',
      }
      officialRolesById.set(key, roleEntry)
      registerRoleName(roleEntry.nameZh, roleEntry)
      registerRoleName(roleEntry.nameEn, roleEntry)
    }
  }

  // Pass 1: Register canonical IDs and canonical Chinese/English names.
  for (const r of wikiZh.roles) {
    const key = cleanRoleKey(r.id)
    if (!key) continue
    const enRole = wikiEn.roles[r.id] ?? wikiEn.roles[key]
    const existing = officialRolesById.get(key)
    const roleEntry: OfficialRoleEntry = existing ?? {
      canonicalId: key,
      nameZh: r.name.trim(),
      nameEn: enRole?.name.trim() || r.name.trim(),
      faction: r.faction || 'unknown',
      abilityZh: r.ability ?? '',
      abilityEn: enRole?.ability ?? '',
    }
    if (!existing) {
      officialRolesById.set(key, roleEntry)
    } else {
      if (!roleEntry.abilityZh && r.ability) roleEntry.abilityZh = r.ability
      if (!roleEntry.abilityEn && enRole?.ability) roleEntry.abilityEn = enRole.ability
      if (roleEntry.nameEn === roleEntry.nameZh && enRole?.name) {
        roleEntry.nameEn = enRole.name.trim()
      }
    }
    registerRoleName(r.name, roleEntry)
    registerRoleName(enRole?.name, roleEntry)
  }

  // Pass 2: Register non-colliding aliases as fallbacks.
  for (const r of wikiZh.roles) {
    const key = cleanRoleKey(r.id)
    if (!key) continue
    const roleEntry = officialRolesById.get(key)
    if (!roleEntry) continue
    for (const alias of r.aliases ?? []) {
      registerRoleName(alias, roleEntry)
    }
  }
}

buildCatalog()

export function resolveOfficialEdition(script: {
  id?: string
  name?: string
  origin?: { kind?: string; editionId?: string }
}): OfficialEditionEntry | null {
  const originEditionId = script.origin?.editionId?.trim().toLowerCase()
  if (originEditionId && VALID_EDITION_IDS.has(originEditionId)) {
    return officialEditionsById.get(originEditionId as OfficialEditionId) ?? null
  }
  const scriptId = script.id?.trim().toLowerCase()
  if (scriptId && VALID_EDITION_IDS.has(scriptId)) {
    return officialEditionsById.get(scriptId as OfficialEditionId) ?? null
  }
  const byName = officialEditionsByName.get(normalizeName(script.name))
  return byName ?? null
}

function isDivergentHomebrewAbility(
  roleSource: string | undefined,
  roleAbility: string | undefined,
  entry: OfficialRoleEntry,
): boolean {
  if (roleSource === 'official') return false
  const norm = normalizeAbility(roleAbility)
  if (!norm) return false
  const zh = normalizeAbility(entry.abilityZh)
  const en = normalizeAbility(entry.abilityEn)
  if (zh && norm === zh) return false
  if (en && norm === en) return false
  if (zh && (zh.includes(norm) || norm.includes(zh))) return false
  if (en && (en.includes(norm) || norm.includes(en))) return false
  // Short ability snippets or slightly edited punctuation should not split official stats unnecessarily
  if (Math.abs(norm.length - zh.length) <= 6 && zh.length > 0 && norm.slice(0, 6) === zh.slice(0, 6)) {
    return false
  }
  return true
}

export function resolveOfficialRole(role: {
  id?: string
  name?: string
  source?: string
  ability?: string
}): OfficialRoleEntry | null {
  const key = cleanRoleKey(role.id)
  let hit = key ? officialRolesById.get(key) : undefined
  if (!hit && role.name) {
    hit = officialRolesByName.get(normalizeName(role.name))
  }
  if (!hit) return null
  if (isDivergentHomebrewAbility(role.source, role.ability, hit)) {
    return null
  }
  return hit
}
