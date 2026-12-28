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

export const OFFICIAL_CATALOG_VERSION = 2

export function cleanRoleKey(raw: string | undefined): string {
  return (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
}

const REVISION_TAG_RE =
  /(?:[（(【\[](?:改|旧版?|新版?|测试|old\s*\d*|new\s*\d*|rev(?:ised)?\s*\d*)[）)\]】]\s*)+$/iu
const ID_REVISION_SUFFIX_RE = /(?:old\d*|new\d*|gai\d*|rev\d*|v\d+|\d+)$/i
const GENERIC_ZH_TIMING_RE =
  /(?:在你的首个夜晚|在首个夜晚|每个夜晚|每个白天|每局游戏限一次|你要选择一名玩家|你可以选择一名玩家|选择一名玩家|一名玩家|玩家)/g
const EN_ABILITY_STOPWORDS = new Set([
  'a', 'an', 'the', 'you', 'your', 'if', 'is', 'are', 'to', 'of', 'in', 'on',
  'or', 'and', 'each', 'night', 'day', 'player', 'players', 'choose', 'may',
  'might', 'once', 'per', 'game', 'that', 'this', 'they', 'them', 'their',
  'with', 'from', 'for', 'be', 'as', 'at', 'by',
])

function stripRevisionTag(raw: string): string {
  let current = raw.trim()
  while (REVISION_TAG_RE.test(current)) {
    current = current.replace(REVISION_TAG_RE, '').trim()
  }
  return current
}

function normalizeName(raw: string | undefined): string {
  return (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s\-_—–·'’"“”.,，。、：:()（）【】[\]]+/g, '')
}

function normalizeBaseName(raw: string | undefined): string {
  return normalizeName(stripRevisionTag(raw ?? ''))
}

function normalizeFaction(raw: string | undefined): string {
  const f = (raw ?? '').trim().toLowerCase()
  return f === 'traveller' ? 'traveler' : f
}

function loadJson<T>(relativePath: string): T {
  const url = new URL(relativePath, import.meta.url)
  return JSON.parse(fs.readFileSync(url, 'utf8')) as T
}

const OFFICIAL_HISTORICAL_FACTIONS: Readonly<Record<string, ReadonlySet<string>>> = {
  acrobat: new Set(['townsfolk', 'outsider']),
}

const CANONICAL_ID_ALIASES: Readonly<Record<string, string>> = {
  baojun: 'baojunnew',
  xizigai: 'xizi',
  jinweijungai: 'jinweijun',
}

const EXTRA_OFFICIAL_ALIASES: Readonly<Record<string, readonly string[]>> = {
  acrobat: ['杂技员', '特技演员'],
  alsaahir: ['阿尔萨希尔'],
  cannibal: ['食人者'],
  choirboy: ['唱诗班男孩'],
  cultleader: ['邪教领袖', '异教徒领袖'],
  damsel: ['遇险少女'],
  lilmonsta: ['小怪物'],
  lordoftyphon: ['提丰之首'],
  nightwatchman: ['巡夜人'],
  organgrinder: ['风琴手'],
  plaguedoctor: ['鸟嘴医生'],
  puzzlemaster: ['谜题大师'],
  shugenja: ['修验者'],
  yaggababble: ['牙嘎巴卜', '雅噶巴卜'],
  zealot: ['狂热分子'],
  kazali: ['卡扎利'],
  alhadikhia: ['哈迪基亚', '阿尔哈迪基亚'],
  recluse: ['隐居者'],
  scarletwoman: ['猩红女郎', '红衣女郎'],
  pithag: ['痘脸巫婆', '麻子巫婆'],
  nodashii: ['诺达䴙', '诺达鲄', '诺达师'],
  fanggu: ['芳古'],
  cerenovus: ['洗脑者'],
  eviltwin: ['邪恶双子'],
  juggler: ['杂耍师'],
  tinker: ['补锅匠'],
  mastermind: ['幕后黑手'],
}

const SOFT_ALIAS_RULES: ReadonlyArray<{
  name: string
  canonicalId: string
  abilityMatcher: (ability: string) => boolean
}> = [
  {
    name: '牧师',
    canonicalId: 'preacher',
    abilityMatcher: (ability) =>
      /(?:爪牙|minion)/iu.test(ability) &&
      /(?:失去能力|没有能力|无能力|no\s+ability|lose|选中|chosen)/iu.test(ability),
  },
]

const officialEditionsById = new Map<OfficialEditionId, OfficialEditionEntry>()
const officialEditionsByName = new Map<string, OfficialEditionEntry>()
const officialRolesById = new Map<string, OfficialRoleEntry>()
const officialRolesByName = new Map<string, OfficialRoleEntry>()
const acceptedNamesByCanonicalId = new Map<string, Set<string>>()
const softAliasesByName = new Map<
  string,
  { entry: OfficialRoleEntry; abilityMatcher: (ability: string) => boolean }
>()

function recordAcceptedName(canonicalId: string, name: string | undefined): void {
  const key = normalizeBaseName(name)
  if (!key) return
  let set = acceptedNamesByCanonicalId.get(canonicalId)
  if (!set) {
    set = new Set<string>()
    acceptedNamesByCanonicalId.set(canonicalId, set)
  }
  set.add(key)
}

function registerRoleName(name: string | undefined, entry: OfficialRoleEntry): void {
  const key = normalizeBaseName(name)
  if (!key) return
  recordAcceptedName(entry.canonicalId, name)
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
        faction: normalizeFaction(r.faction) || 'unknown',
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
      faction: normalizeFaction(r.faction) || 'unknown',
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

  // Register canonical ID aliases (e.g. revisionless or revised Chinese role IDs).
  for (const [aliasId, targetId] of Object.entries(CANONICAL_ID_ALIASES)) {
    const target = officialRolesById.get(targetId)
    if (target && !officialRolesById.has(aliasId)) {
      officialRolesById.set(aliasId, target)
    }
  }

  // Pass 2: Register non-colliding wiki and curated extra aliases as fallbacks.
  for (const r of wikiZh.roles) {
    const key = cleanRoleKey(r.id)
    if (!key) continue
    const roleEntry = officialRolesById.get(key)
    if (!roleEntry) continue
    for (const alias of r.aliases ?? []) {
      registerRoleName(alias, roleEntry)
    }
  }
  for (const [canonicalId, aliases] of Object.entries(EXTRA_OFFICIAL_ALIASES)) {
    const roleEntry = officialRolesById.get(canonicalId)
    if (!roleEntry) continue
    for (const alias of aliases) {
      registerRoleName(alias, roleEntry)
    }
  }

  // Pass 3: Register soft aliases requiring ability verification.
  for (const rule of SOFT_ALIAS_RULES) {
    const entry = officialRolesById.get(rule.canonicalId)
    if (!entry) continue
    const key = normalizeBaseName(rule.name)
    if (!key) continue
    recordAcceptedName(entry.canonicalId, rule.name)
    if (!softAliasesByName.has(key)) {
      softAliasesByName.set(key, { entry, abilityMatcher: rule.abilityMatcher })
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

function isFactionCompatible(
  roleFaction: string | undefined,
  entry: OfficialRoleEntry,
): boolean {
  const norm = normalizeFaction(roleFaction)
  if (!norm || norm === 'unknown') return true
  if (norm === entry.faction) return true
  const historical = OFFICIAL_HISTORICAL_FACTIONS[entry.canonicalId]
  return Boolean(historical?.has(norm))
}

function normalizeAbilityText(raw: string | undefined): string {
  return (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s，。、；：！？“”‘’（）()[\]{}<>,.;:!?"'\-—–·*]/g, '')
}

function buildBigrams(text: string): Set<string> {
  const out = new Set<string>()
  for (let i = 0; i < text.length - 1; i += 1) {
    out.add(text.slice(i, i + 2))
  }
  return out
}

function setMinOverlap(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
  if (a.size === 0 || b.size === 0) return 0
  let hit = 0
  for (const item of a) {
    if (b.has(item)) hit += 1
  }
  return hit / Math.min(a.size, b.size)
}

function extractEnContentTokens(raw: string): Set<string> {
  const tokens = raw.toLowerCase().match(/[a-z]{2,}/g) ?? []
  const out = new Set<string>()
  for (const token of tokens) {
    if (!EN_ABILITY_STOPWORDS.has(token)) out.add(token)
  }
  return out
}

function isAbilityPlausiblyOfficial(
  roleAbility: string | undefined,
  entry: OfficialRoleEntry,
): boolean {
  const norm = normalizeAbilityText(roleAbility)
  if (!norm) return true
  const rawAbility = roleAbility ?? ''
  const zh = normalizeAbilityText(entry.abilityZh)
  const en = normalizeAbilityText(entry.abilityEn)
  if (zh && (norm === zh || zh.includes(norm) || norm.includes(zh))) return true
  if (en && (norm === en || en.includes(norm) || norm.includes(en))) return true

  const hasCjk = /[\u4e00-\u9fff]/.test(norm)
  if (!hasCjk && /[a-z]{3,}/i.test(rawAbility)) {
    if (!entry.abilityEn.trim()) return true
    const overlap = setMinOverlap(
      extractEnContentTokens(rawAbility),
      extractEnContentTokens(entry.abilityEn),
    )
    return overlap >= 0.2
  }

  if (hasCjk && zh) {
    const coreA = norm.replace(GENERIC_ZH_TIMING_RE, '')
    const coreB = zh.replace(GENERIC_ZH_TIMING_RE, '')
    const coreBi = setMinOverlap(buildBigrams(coreA), buildBigrams(coreB))
    const coreChar = setMinOverlap(new Set(coreA), new Set(coreB))
    const fullBi = setMinOverlap(buildBigrams(norm), buildBigrams(zh))
    return coreBi >= 0.18 || (coreChar >= 0.45 && fullBi >= 0.12)
  }

  return true
}

function lookupOfficialById(
  rawId: string | undefined,
): { entry: OfficialRoleEntry; isExactOrRevision: boolean } | undefined {
  const clean = cleanRoleKey(rawId)
  if (!clean) return undefined
  const direct = officialRolesById.get(clean)
  if (direct) return { entry: direct, isExactOrRevision: true }
  const stripped = clean.replace(ID_REVISION_SUFFIX_RE, '')
  if (stripped && stripped !== clean) {
    const strippedHit = officialRolesById.get(stripped)
    if (strippedHit) return { entry: strippedHit, isExactOrRevision: true }
  }
  const parts = (rawId ?? '').trim().split(/[_-]+/).filter(Boolean)
  if (parts.length > 1) {
    const tail = cleanRoleKey(parts[parts.length - 1])
    if (tail) {
      const tailHit = officialRolesById.get(tail)
      if (tailHit) return { entry: tailHit, isExactOrRevision: false }
      const tailStripped = tail.replace(ID_REVISION_SUFFIX_RE, '')
      if (tailStripped && tailStripped !== tail) {
        const hit = officialRolesById.get(tailStripped)
        if (hit) return { entry: hit, isExactOrRevision: false }
      }
    }
  }
  return undefined
}

export function resolveOfficialRole(role: {
  id?: string
  name?: string
  faction?: string
  source?: string
  ability?: string
}): OfficialRoleEntry | null {
  const rawIdKey = cleanRoleKey(role.id)
  const baseName = normalizeBaseName(role.name)

  // Step 1: ID match (guard non-official entries against homebrew reusing an official icon ID with a different name/faction;
  // heuristic tail-segment ID matches also require ability plausibility).
  const idMatch = lookupOfficialById(role.id)
  if (idMatch) {
    const { entry: hitById, isExactOrRevision } = idMatch
    if (role.source === 'official') {
      return hitById
    }
    const nameMatches =
      !baseName ||
      baseName === rawIdKey ||
      baseName === hitById.canonicalId ||
      Boolean(acceptedNamesByCanonicalId.get(hitById.canonicalId)?.has(baseName))
    const abilityOk =
      isExactOrRevision || isAbilityPlausiblyOfficial(role.ability, hitById)
    if (nameMatches && isFactionCompatible(role.faction, hitById) && abilityOk) {
      return hitById
    }
  }

  // Step 2: Canonical/alias name match guarded by ability plausibility, then soft alias match guarded by ability keywords.
  if (baseName) {
    const hitByName = officialRolesByName.get(baseName)
    if (
      hitByName &&
      isFactionCompatible(role.faction, hitByName) &&
      isAbilityPlausiblyOfficial(role.ability, hitByName)
    ) {
      return hitByName
    }
    const soft = softAliasesByName.get(baseName)
    if (
      soft &&
      isFactionCompatible(role.faction, soft.entry) &&
      soft.abilityMatcher(role.ability ?? '')
    ) {
      return soft.entry
    }
  }

  return null
}
