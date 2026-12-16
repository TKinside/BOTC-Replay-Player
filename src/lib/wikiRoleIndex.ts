import type { FactionId, RoleDef } from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import rawWikiIndex from '../data/wikiRoleIndex.json'
import rawWikiJinxes from '../data/wikiJinxes.json'
import rawWikiIndexEn from '../data/wikiRoleIndex.en.json'
import rawWikiJinxesEn from '../data/wikiJinxes.en.json'
import rawOfficialScriptsEn from '../data/officialScripts.en.json'

export type WikiRoleTiming =
  | 'first-night'
  | 'other-nights'
  | 'every-night'
  | 'day'
  | 'on-death'
  | 'on-execution'
  | 'setup'
  | 'passive'

export type WikiReminderClearAt = 'dawn' | 'dusk' | 'never' | 'unknown'

export interface WikiRoleReminder {
  label: string
  clearAt: WikiReminderClearAt
}

export interface WikiRoleMechanics {
  timing: WikiRoleTiming[]
  oncePerGame: boolean
  worksWhileDead: boolean
  reminders?: WikiRoleReminder[]
  howToRun?: string
  rulesHighlights?: string[]
}

export interface WikiRoleEntry {
  id: string
  name: string
  aliases?: string[]
  faction: FactionId
  edition: string
  ability: string
  categories: string[]
  infoSubtypes?: string[]
  infoNote?: string
  mechanics?: WikiRoleMechanics
}

export interface WikiRoleIndexDataset {
  source: string
  overviewPage: string
  generatedAt: string
  categoryCount: number
  roleCount: number
  categories: string[]
  roles: WikiRoleEntry[]
}

export interface WikiJinxEntry {
  roleAId: string
  roleAName: string
  roleBId: string
  roleBName: string
  rule: string
  edition: string
}

export interface WikiJinxDataset {
  source: string
  jinxPage: string
  generatedAt: string
  jinxCount: number
  jinxes: WikiJinxEntry[]
}

export const WIKI_ROLE_INDEX = rawWikiIndex as WikiRoleIndexDataset
export const WIKI_JINXES = rawWikiJinxes as WikiJinxDataset

interface WikiIndexEnDataset {
  categories: Record<string, string>
  editions: Record<string, string>
  roles: Record<
    string,
    {
      name: string
      ability?: string
      reminders?: string[]
      rulesHighlights?: string[]
    }
  >
}

interface WikiJinxEnDataset {
  jinxes: Record<
    string,
    {
      roleAId: string
      roleBId: string
      roleAName: string
      roleBName: string
      rule: string
    }
  >
}

const WIKI_INDEX_EN = rawWikiIndexEn as WikiIndexEnDataset
const WIKI_JINXES_EN = rawWikiJinxesEn as WikiJinxEnDataset
const OFFICIAL_ROLES_EN = (
  rawOfficialScriptsEn as {
    roles: Record<string, { name: string; ability?: string; reminders?: string[] }>
  }
).roles

function normalizeRoleKey(raw: string | undefined): string {
  return (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]/g, '')
}

function cleanSingleId(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9]/g, '')
}

function cleanPairKey(a: string, b: string): string {
  const ka = cleanSingleId(a)
  const kb = cleanSingleId(b)
  return ka <= kb ? `${ka}::${kb}` : `${kb}::${ka}`
}

const byId = new Map<string, WikiRoleEntry>()
const byName = new Map<string, WikiRoleEntry>()

for (const entry of WIKI_ROLE_INDEX.roles) {
  const idKey = normalizeRoleKey(entry.id)
  if (idKey && !byId.has(idKey)) {
    byId.set(idKey, entry)
  }
  const nameKey = normalizeRoleKey(entry.name)
  if (nameKey && !byName.has(nameKey)) {
    byName.set(nameKey, entry)
  }
  if (entry.aliases) {
    for (const alias of entry.aliases) {
      const aliasKey = normalizeRoleKey(alias)
      if (aliasKey && !byName.has(aliasKey)) {
        byName.set(aliasKey, entry)
      }
    }
  }
  const enOverlay = WIKI_INDEX_EN.roles[idKey] ?? OFFICIAL_ROLES_EN[idKey]
  if (enOverlay?.name) {
    const enKey = normalizeRoleKey(enOverlay.name)
    if (enKey && !byName.has(enKey)) {
      byName.set(enKey, entry)
    }
  }
}

/** Localize a canonical Chinese Wiki category key for UI display. */
export function localizeWikiCategory(
  category: string,
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  if (lng !== 'en') return category
  return WIKI_INDEX_EN.categories[category] ?? category
}

/** Localize a Chinese Wiki edition label for UI display. */
export function localizeWikiEdition(
  edition: string,
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  if (lng !== 'en') return edition
  return WIKI_INDEX_EN.editions[edition] ?? edition
}

function localizeWikiEntry(
  entry: WikiRoleEntry,
  locale?: AppLocale,
): WikiRoleEntry {
  const lng = locale ?? getCurrentLocale()
  if (lng !== 'en') return entry

  const idKey = normalizeRoleKey(entry.id)
  const overlay = WIKI_INDEX_EN.roles[idKey] ?? OFFICIAL_ROLES_EN[idKey]
  if (!overlay) {
    return {
      ...entry,
      edition: localizeWikiEdition(entry.edition, 'en'),
    }
  }

  let nextMechanics = entry.mechanics
  if (entry.mechanics) {
    const enReminders = overlay.reminders
      ? overlay.reminders.map((label, idx) => ({
          label,
          clearAt: entry.mechanics?.reminders?.[idx]?.clearAt ?? ('unknown' as const),
        }))
      : entry.mechanics.reminders
    const wikiEnExtra = WIKI_INDEX_EN.roles[idKey]
    nextMechanics = {
      ...entry.mechanics,
      reminders: enReminders,
      rulesHighlights:
        wikiEnExtra?.rulesHighlights ?? entry.mechanics.rulesHighlights,
    }
  }

  return {
    ...entry,
    name: overlay.name || entry.name,
    edition: localizeWikiEdition(entry.edition, 'en'),
    ability: overlay.ability || entry.ability,
    mechanics: nextMechanics,
  }
}

/**
 * Resolve a script RoleDef against the bundled Clocktower Wiki index.
 * Matches by globally unique normalized English ID first (avoiding Chinese
 * translation collisions such as TB `recluse` vs Experimental `hermit`),
 * then falls back to canonical Chinese/English name and known aliases.
 */
export function lookupWikiRole(
  role: Pick<RoleDef, 'id' | 'name'> | undefined,
  locale?: AppLocale,
): WikiRoleEntry | undefined {
  if (!role) return undefined
  const idKey = normalizeRoleKey(role.id)
  if (idKey && byId.has(idKey)) {
    return localizeWikiEntry(byId.get(idKey)!, locale)
  }
  const nameKey = normalizeRoleKey(role.name)
  if (nameKey && byName.has(nameKey)) {
    return localizeWikiEntry(byName.get(nameKey)!, locale)
  }
  return undefined
}

function addRoleLookupKeys(
  set: Set<string>,
  role: Pick<RoleDef, 'id' | 'name'>,
): void {
  const idK = normalizeRoleKey(role.id)
  const nameK = normalizeRoleKey(role.name)
  if (idK) set.add(idK)
  if (nameK) set.add(nameK)
  const wiki = lookupWikiRole(role, 'zh-CN')
  if (wiki) {
    const wkId = normalizeRoleKey(wiki.id)
    const wkName = normalizeRoleKey(wiki.name)
    if (wkId) set.add(wkId)
    if (wkName) set.add(wkName)
    const enOver = WIKI_INDEX_EN.roles[wkId] ?? OFFICIAL_ROLES_EN[wkId]
    if (enOver?.name) set.add(normalizeRoleKey(enOver.name))
  }
}

function buildRoleLookupKeySet(
  roles: readonly Pick<RoleDef, 'id' | 'name'>[],
): Set<string> {
  const keys = new Set<string>()
  for (const role of roles) {
    addRoleLookupKeys(keys, role)
  }
  return keys
}

function localizeJinxEntry(jinx: WikiJinxEntry, lng: AppLocale): WikiJinxEntry {
  if (lng !== 'en') return jinx
  const enJinx =
    WIKI_JINXES_EN.jinxes[cleanPairKey(jinx.roleAId, jinx.roleBId)]
  if (!enJinx) return jinx
  const aIsEnA = cleanSingleId(jinx.roleAId) === cleanSingleId(enJinx.roleAId)
  return {
    ...jinx,
    roleAName: aIsEnA ? enJinx.roleAName : enJinx.roleBName,
    roleBName: aIsEnA ? enJinx.roleBName : enJinx.roleAName,
    rule: enJinx.rule,
  }
}

function jinxRoleMatchesSet(
  keys: ReadonlySet<string>,
  id: string,
  name: string,
): boolean {
  return keys.has(normalizeRoleKey(id)) || keys.has(normalizeRoleKey(name))
}

/**
 * Find official/华灯初上 jinx rules active between `targetRole` and the other roles
 * present in `scriptRoles` (matching by canonical role ID or normalized name/alias).
 */
export function findMatchJinxes(
  scriptRoles: readonly Pick<RoleDef, 'id' | 'name'>[],
  targetRole?: Pick<RoleDef, 'id' | 'name'>,
  locale?: AppLocale,
): WikiJinxEntry[] {
  if (!targetRole || scriptRoles.length === 0) return []
  const lng = locale ?? getCurrentLocale()
  const targetKeys = buildRoleLookupKeySet([targetRole])
  const scriptKeys = buildRoleLookupKeySet(scriptRoles)

  const matches: WikiJinxEntry[] = []
  const seen = new Set<string>()

  for (const jinx of WIKI_JINXES.jinxes) {
    const targetIsA = jinxRoleMatchesSet(targetKeys, jinx.roleAId, jinx.roleAName)
    const targetIsB = jinxRoleMatchesSet(targetKeys, jinx.roleBId, jinx.roleBName)
    if (!targetIsA && !targetIsB) continue

    const partnerInScript = targetIsA
      ? jinxRoleMatchesSet(scriptKeys, jinx.roleBId, jinx.roleBName)
      : jinxRoleMatchesSet(scriptKeys, jinx.roleAId, jinx.roleAName)
    if (!partnerInScript) continue

    const dedupe = `${cleanPairKey(jinx.roleAId, jinx.roleBId)}:${jinx.rule}`
    if (seen.has(dedupe)) continue
    seen.add(dedupe)

    matches.push(localizeJinxEntry(jinx, lng))
  }

  return matches
}

/**
 * Find all official/华灯初上 jinx rules triggered across the roles in `scriptRoles`.
 */
export function findScriptJinxes(
  scriptRoles: readonly Pick<RoleDef, 'id' | 'name'>[],
  locale?: AppLocale,
): WikiJinxEntry[] {
  if (scriptRoles.length < 2) return []
  const lng = locale ?? getCurrentLocale()
  const scriptKeys = buildRoleLookupKeySet(scriptRoles)
  const matches: WikiJinxEntry[] = []
  const seen = new Set<string>()

  for (const jinx of WIKI_JINXES.jinxes) {
    if (
      !jinxRoleMatchesSet(scriptKeys, jinx.roleAId, jinx.roleAName) ||
      !jinxRoleMatchesSet(scriptKeys, jinx.roleBId, jinx.roleBName)
    ) {
      continue
    }
    const dedupe = `${cleanPairKey(jinx.roleAId, jinx.roleBId)}:${jinx.rule}`
    if (seen.has(dedupe)) continue
    seen.add(dedupe)
    matches.push(localizeJinxEntry(jinx, lng))
  }

  return matches
}

/**
 * Find all script jinxes and flag pairs where both roles are currently in play,
 * sorting in-play pairs before out-of-play script jinxes.
 */
export function findScriptJinxesWithInPlay(
  scriptRoles: readonly Pick<RoleDef, 'id' | 'name'>[],
  inPlayRoles: readonly Pick<RoleDef, 'id' | 'name'>[],
  locale?: AppLocale,
): Array<{ jinx: WikiJinxEntry; bothInPlay: boolean }> {
  const jinxes = findScriptJinxes(scriptRoles, locale)
  if (jinxes.length === 0) return []
  const inPlayKeys = buildRoleLookupKeySet(inPlayRoles)
  const annotated = jinxes.map((jinx) => ({
    jinx,
    bothInPlay:
      jinxRoleMatchesSet(inPlayKeys, jinx.roleAId, jinx.roleAName) &&
      jinxRoleMatchesSet(inPlayKeys, jinx.roleBId, jinx.roleBName),
  }))
  annotated.sort((a, b) => Number(b.bothInPlay) - Number(a.bothInPlay))
  return annotated
}

/**
 * Fallback mechanics inference for custom/homebrew script roles that are not in the official wiki index.
 * Supports both Chinese and English ability descriptions.
 */
export function inferMechanicsFromAbilityText(
  ability: string,
): Pick<WikiRoleMechanics, 'timing' | 'oncePerGame' | 'worksWhileDead'> {
  const text = ability.trim()
  const timing: WikiRoleTiming[] = []
  const add = (t: WikiRoleTiming) => {
    if (!timing.includes(t)) timing.push(t)
  }

  if (
    /在你的首个夜晚|在首个夜晚|首个夜晚[，,：:]|You start knowing|On your 1st night|first night/i.test(
      text,
    )
  ) {
    add('first-night')
  }
  if (
    /每个夜晚\*|在夜晚时\*|除首个夜晚以外的每个夜晚|Each night\*|Each night except the 1st/i.test(
      text,
    )
  ) {
    add('other-nights')
  } else if (/每个夜晚|Each night/i.test(text)) {
    add('every-night')
  }
  if (
    /每个白天|拜访说书人|公开猜测|公开选择|在白天|Each day|visit the Storyteller|publicly|during the day/i.test(
      text,
    )
  ) {
    add('day')
  }
  if (
    /当你死亡|如果你死亡|死于处决|被处决死亡|when you die|if you die|executed/i.test(
      text,
    )
  ) {
    add('on-death')
    if (/处决|execut/i.test(text)) add('on-execution')
  }
  if (/游戏开始时|设置阶段|\[.*[-+]|\bsetup\b/i.test(text)) {
    add('setup')
  }
  if (timing.length === 0) {
    add('passive')
  }

  return {
    timing,
    oncePerGame: /每局游戏限一次|每局限一次|限一次|once per game/i.test(text),
    worksWhileDead: /即使你已死亡|当你死亡|死后|even if you are dead|while dead/i.test(
      text,
    ),
  }
}
