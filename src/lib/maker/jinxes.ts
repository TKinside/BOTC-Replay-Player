import { findScriptJinxes } from '@/lib/wikiRoleIndex'
import type { MakerJinxEntry, MakerRoleItem } from './types'

export interface JinxApplyResult {
  roles: MakerRoleItem[]
  addedCount: number
  pairCount: number
}

/**
 * Detect official jinxes across the active script roles using bundled `WIKI_JINXES`
 * and attach official jinx entries onto affected roles without overwriting custom jinxes.
 */
export function applyOfficialJinxes(roles: readonly MakerRoleItem[]): JinxApplyResult {
  const nameById = new Map<string, string>()
  const roleRefs = roles.map((r) => {
    nameById.set(r.id.toLowerCase(), r.name)
    return {
      id: r.id,
      name: r.name,
      faction: r.team,
      source: 'catalog' as const,
    }
  })

  const pairs = findScriptJinxes(roleRefs)
  const addByRoleId = new Map<string, MakerJinxEntry[]>()

  const pushEntry = (ownerId: string, entry: MakerJinxEntry) => {
    const key = ownerId.toLowerCase()
    const list = addByRoleId.get(key) ?? []
    if (!list.some((x) => (x.targetId && x.targetId === entry.targetId) || x.targetName === entry.targetName)) {
      list.push(entry)
      addByRoleId.set(key, list)
    }
  }

  for (const pair of pairs) {
    const aId = pair.roleAId.toLowerCase()
    const bId = pair.roleBId.toLowerCase()
    const bName = nameById.get(bId) ?? pair.roleBName
    // Attach rule under the first role in pair order
    pushEntry(aId, {
      targetId: bId,
      targetName: bName,
      reason: pair.rule,
      official: true,
    })
  }

  let addedCount = 0
  const nextRoles = roles.map((role) => {
    const officialAdditions = addByRoleId.get(role.id.toLowerCase()) ?? []
    const existing = role.jinxes ?? []
    // Preserve all non-official custom jinxes verbatim
    const customOnly = existing.filter((j) => !j.official)
    const prevOfficialKeys = new Set(
      existing.filter((j) => j.official).map((j) => `${j.targetId ?? j.targetName}::${j.reason}`),
    )
    for (const add of officialAdditions) {
      const key = `${add.targetId ?? add.targetName}::${add.reason}`
      if (!prevOfficialKeys.has(key)) addedCount += 1
    }
    const merged = [...customOnly, ...officialAdditions]
    if (merged.length === 0 && existing.length === 0) return role
    return {
      ...role,
      jinxes: merged,
    }
  })

  return {
    roles: nextRoles,
    addedCount,
    pairCount: pairs.length,
  }
}
