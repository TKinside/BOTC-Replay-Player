import type { FactionId, RoleDef } from '@/domain'
import rawWikiIndex from '../data/wikiRoleIndex.json'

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

export const WIKI_ROLE_INDEX = rawWikiIndex as WikiRoleIndexDataset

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
