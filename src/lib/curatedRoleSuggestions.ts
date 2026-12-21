import {
  TROUBLE_BREWING_CURATED_SPECS,
  type CuratedRoleSpec,
} from './curatedRoles/troubleBrewing'

export type { CuratedRoleSpec }

function normalizeCuratedRoleId(raw: string | undefined): string {
  return (raw ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '')
}

const curatedMap = new Map<string, CuratedRoleSpec>()
for (const spec of TROUBLE_BREWING_CURATED_SPECS) {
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
