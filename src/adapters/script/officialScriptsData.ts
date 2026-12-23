import type { FactionId, RoleDef } from '@/domain'
import rawDataset from '@/data/officialScripts.json'

export type OfficialEditionId = 'tb' | 'bmr' | 'snv' | 'ngj' | 'luf' | 'all-roles'
export type OfficialEditionCategory = 'standard' | 'teensyville' | 'collection'

export interface OfficialScriptRoleRaw {
  id: string
  name: string
  faction: FactionId
  ability?: string
  imageUrl?: string
  firstNight?: number
  otherNight?: number
  reminders?: string[]
  remindersGlobal?: string[]
  firstNightReminder?: string
  otherNightReminder?: string
  setup?: boolean
}

export interface OfficialScriptEditionRaw {
  id: OfficialEditionId
  name: string
  category: OfficialEditionCategory
  author: string
  logoUrl: string
  summary: string
  description: string
  roles: OfficialScriptRoleRaw[]
}

interface OfficialScriptsDatasetRaw {
  editions: OfficialScriptEditionRaw[]
}

export const OFFICIAL_SCRIPTS_DATASET =
  rawDataset as OfficialScriptsDatasetRaw

/** Convert a bundled raw role entry into a canonical domain `RoleDef`. */
export function toOfficialRoleDef(entry: OfficialScriptRoleRaw): RoleDef {
  const rawExtras: Record<string, unknown> = {}
  if (entry.firstNightReminder) {
    rawExtras.firstNightReminder = entry.firstNightReminder
  }
  if (entry.otherNightReminder) {
    rawExtras.otherNightReminder = entry.otherNightReminder
  }
  if (entry.remindersGlobal && entry.remindersGlobal.length > 0) {
    rawExtras.remindersGlobal = [...entry.remindersGlobal]
  }
  if (entry.setup) {
    rawExtras.setup = true
  }

  return {
    id: entry.id,
    name: entry.name,
    faction: entry.faction,
    ability: entry.ability,
    iconKey: entry.id,
    imageUrl: entry.imageUrl,
    firstNight: entry.firstNight,
    otherNight: entry.otherNight,
    reminders: entry.reminders ? [...entry.reminders] : undefined,
    source: 'official',
    raw: Object.keys(rawExtras).length > 0 ? rawExtras : undefined,
  }
}
