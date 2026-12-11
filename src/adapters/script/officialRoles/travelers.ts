import type { RoleDef } from '@/domain'
import {
  OFFICIAL_SCRIPTS_DATASET,
  toOfficialRoleDef,
} from '../officialScriptsData'

const travelerSeen = new Set<string>()
const travelerRoles: RoleDef[] = []

for (const edition of OFFICIAL_SCRIPTS_DATASET.editions) {
  for (const rawRole of edition.roles) {
    if (rawRole.faction !== 'traveler' || travelerSeen.has(rawRole.id)) {
      continue
    }
    travelerSeen.add(rawRole.id)
    travelerRoles.push(toOfficialRoleDef(rawRole))
  }
}

/** Official travelers across standard editions (TB / BMR / S&V). */
export const TRAVELER_ROLES: RoleDef[] = travelerRoles
