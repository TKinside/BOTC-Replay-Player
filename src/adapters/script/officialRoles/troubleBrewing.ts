import type { RoleDef } from '@/domain'
import {
  OFFICIAL_SCRIPTS_DATASET,
  toOfficialRoleDef,
} from '../officialScriptsData'

const tbEdition = OFFICIAL_SCRIPTS_DATASET.editions.find((e) => e.id === 'tb')

/** Trouble Brewing / 暗流涌动 core 22 roles (official Chinese localization). */
export const TROUBLE_BREWING_ROLES: RoleDef[] = (tbEdition?.roles ?? [])
  .filter((r) => r.faction !== 'traveler')
  .map(toOfficialRoleDef)

export const TROUBLE_BREWING_SCRIPT_IDS = TROUBLE_BREWING_ROLES.map((r) => r.id)
