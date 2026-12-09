import type { FactionId, RoleDef } from '@/domain'
import rawWikiIndex from '../data/wikiRoleIndex.json'
import rawWikiJinxes from '../data/wikiJinxes.json'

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

function normalizeRoleKey(raw: string | undefined): string {
  return (raw ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]/g, '')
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
}

/**
 * Resolve a script RoleDef against the bundled Clocktower Wiki index.
 * Matches by globally unique normalized English ID first (avoiding Chinese
 * translation collisions such as TB `recluse` vs Experimental `hermit`),
 * then falls back to canonical Chinese name and known aliases.
 */
export function lookupWikiRole(
  role: Pick<RoleDef, 'id' | 'name'> | undefined,
): WikiRoleEntry | undefined {
  if (!role) return undefined
  const idKey = normalizeRoleKey(role.id)
  if (idKey && byId.has(idKey)) {
    return byId.get(idKey)
  }
  const nameKey = normalizeRoleKey(role.name)
  if (nameKey && byName.has(nameKey)) {
    return byName.get(nameKey)
  }
  return undefined
}

/**
 * Find official/华灯初上 jinx rules active between `targetRole` and the other roles
 * present in `scriptRoles` (matching by canonical role ID or normalized name/alias).
 */
export function findMatchJinxes(
  scriptRoles: readonly Pick<RoleDef, 'id' | 'name'>[],
  targetRole?: Pick<RoleDef, 'id' | 'name'>,
): WikiJinxEntry[] {
  if (!targetRole || scriptRoles.length === 0) return []

  const targetKeys = new Set<string>()
  const addRoleKeys = (set: Set<string>, role: Pick<RoleDef, 'id' | 'name'>) => {
    const idK = normalizeRoleKey(role.id)
    const nameK = normalizeRoleKey(role.name)
    if (idK) set.add(idK)
    if (nameK) set.add(nameK)
    const wiki = lookupWikiRole(role)
    if (wiki) {
      const wkId = normalizeRoleKey(wiki.id)
      const wkName = normalizeRoleKey(wiki.name)
      if (wkId) set.add(wkId)
      if (wkName) set.add(wkName)
    }
  }

  addRoleKeys(targetKeys, targetRole)

  const scriptKeys = new Set<string>()
  for (const r of scriptRoles) {
    addRoleKeys(scriptKeys, r)
  }

  const matches: WikiJinxEntry[] = []
  const seen = new Set<string>()

  for (const jinx of WIKI_JINXES.jinxes) {
    const aId = normalizeRoleKey(jinx.roleAId)
    const aName = normalizeRoleKey(jinx.roleAName)
    const bId = normalizeRoleKey(jinx.roleBId)
    const bName = normalizeRoleKey(jinx.roleBName)

    const targetIsA = targetKeys.has(aId) || targetKeys.has(aName)
    const targetIsB = targetKeys.has(bId) || targetKeys.has(bName)
    if (!targetIsA && !targetIsB) continue

    const partnerInScript = targetIsA
      ? scriptKeys.has(bId) || scriptKeys.has(bName)
      : scriptKeys.has(aId) || scriptKeys.has(aName)
    if (!partnerInScript) continue

    const dedupe = `${aId}:${bId}:${jinx.rule}`
    if (seen.has(dedupe)) continue
    seen.add(dedupe)
    matches.push(jinx)
  }

  return matches
}

/**
 * Fallback mechanics inference for custom/homebrew script roles that are not in the official wiki index.
 */
export function inferMechanicsFromAbilityText(
  ability: string,
): Pick<WikiRoleMechanics, 'timing' | 'oncePerGame' | 'worksWhileDead'> {
  const text = ability.trim()
  const timing: WikiRoleTiming[] = []
  const add = (t: WikiRoleTiming) => {
    if (!timing.includes(t)) timing.push(t)
  }

  if (/在你的首个夜晚|在首个夜晚|首个夜晚[，,：:]/.test(text)) {
    add('first-night')
  }
  if (/每个夜晚\*|除首个夜晚以外的每个夜晚/.test(text)) {
    add('other-nights')
  } else if (/每个夜晚/.test(text)) {
    add('every-night')
  }
  if (/每个白天|拜访说书人|公开猜测|公开选择|在白天/.test(text)) {
    add('day')
  }
  if (/当你死亡|如果你死亡|死于处决|被处决死亡/.test(text)) {
    add('on-death')
    if (/处决/.test(text)) add('on-execution')
  }
  if (/游戏开始时|设置阶段/.test(text)) {
    add('setup')
  }
  if (timing.length === 0) {
    add('passive')
  }

  return {
    timing,
    oncePerGame: /每局游戏限一次|每局限一次|限一次/.test(text),
    worksWhileDead: /即使你已死亡|当你死亡|死后/.test(text),
  }
}
