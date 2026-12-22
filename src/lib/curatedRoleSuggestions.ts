import { BAD_MOON_RISING_CURATED_SPECS } from './curatedRoles/badMoonRising'
import { EXPERIMENTAL_DEMONS_TRAVELERS_CURATED_SPECS } from './curatedRoles/experimentalDemonsTravelers'
import { EXPERIMENTAL_OUTSIDERS_MINIONS_CURATED_SPECS } from './curatedRoles/experimentalOutsidersMinions'
import { EXPERIMENTAL_TOWNSFOLK_CURATED_SPECS } from './curatedRoles/experimentalTownsfolk'
import { SECTS_AND_VIOLETS_CURATED_SPECS } from './curatedRoles/sectsAndViolets'
import type { CuratedRoleSpec } from './curatedRoles/shared'
import { TROUBLE_BREWING_CURATED_SPECS } from './curatedRoles/troubleBrewing'

export type { CuratedRoleSpec }

function normalizeCuratedRoleId(raw: string | undefined): string {
  return (raw ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '')
}

const curatedMap = new Map<string, CuratedRoleSpec>()
for (const spec of [
  ...TROUBLE_BREWING_CURATED_SPECS,
  ...BAD_MOON_RISING_CURATED_SPECS,
  ...SECTS_AND_VIOLETS_CURATED_SPECS,
  ...EXPERIMENTAL_TOWNSFOLK_CURATED_SPECS,
  ...EXPERIMENTAL_OUTSIDERS_MINIONS_CURATED_SPECS,
  ...EXPERIMENTAL_DEMONS_TRAVELERS_CURATED_SPECS,
]) {
  curatedMap.set(normalizeCuratedRoleId(spec.id), spec)
}

export const CURATED_ROLE_SPECS: ReadonlyMap<string, CuratedRoleSpec> = curatedMap

/** Lookup a manually aligned curated role specification by canonical Wiki role ID. */
export function lookupCuratedRoleSpec(
  roleId: string | undefined,
): CuratedRoleSpec | undefined {
  const key = normalizeCuratedRoleId(roleId)
  if (!key) return undefined
  return curatedMap.get(key)
}
