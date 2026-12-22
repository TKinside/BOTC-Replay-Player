import { BAD_MOON_RISING_CURATED_SPECS } from './curatedRoles/badMoonRising'
import { EXPERIMENTAL_DEMONS_TRAVELERS_CURATED_SPECS } from './curatedRoles/experimentalDemonsTravelers'
import { EXPERIMENTAL_OUTSIDERS_MINIONS_CURATED_SPECS } from './curatedRoles/experimentalOutsidersMinions'
import { EXPERIMENTAL_TOWNSFOLK_CURATED_SPECS } from './curatedRoles/experimentalTownsfolk'
import { HUADENG_CHUSHANG_CURATED_SPECS } from './curatedRoles/huadengChushang'
import { SECTS_AND_VIOLETS_CURATED_SPECS } from './curatedRoles/sectsAndViolets'
import { SHANYU_YULAI_CURATED_SPECS } from './curatedRoles/shanyuYulai'
import type { CuratedRoleSpec } from './curatedRoles/shared'
import { TROUBLE_BREWING_CURATED_SPECS } from './curatedRoles/troubleBrewing'

export type { CuratedRoleSpec }

function normalizeCuratedRoleId(raw: string | undefined): string {
  return (raw ?? '').trim().toLowerCase().replace(/[^a-z0-9]/g, '')
}

function normalizeCuratedRoleName(raw: string | undefined): string {
  return (raw ?? '').trim().toLowerCase().replace(/\s+/g, '')
}

const curatedMap = new Map<string, CuratedRoleSpec>()
for (const spec of [
  ...TROUBLE_BREWING_CURATED_SPECS,
  ...BAD_MOON_RISING_CURATED_SPECS,
  ...SECTS_AND_VIOLETS_CURATED_SPECS,
  ...EXPERIMENTAL_TOWNSFOLK_CURATED_SPECS,
  ...EXPERIMENTAL_OUTSIDERS_MINIONS_CURATED_SPECS,
  ...EXPERIMENTAL_DEMONS_TRAVELERS_CURATED_SPECS,
  ...HUADENG_CHUSHANG_CURATED_SPECS,
  ...SHANYU_YULAI_CURATED_SPECS,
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

const XIZIGAI_IDS = new Set([
  'xizigai',
  'xizinew',
  'xizi2',
  'xizirevised',
  'xizig',
])
const XIZIGAI_NAME_RE = /^戏子\s*[（(]?\s*改\s*[)）]?$/
const XIZIGAI_ABILITY_RE = /其他善良玩家醉酒|无法转变阵营|即使你失去能力/

const JINWEIJUNGAI_IDS = new Set([
  'jinweijungai',
  'jinweijunnew',
  'jinweijun2',
  'jinweijunrevised',
  'jinweijung',
])
const JINWEIJUNGAI_NAME_RE = /^禁卫军\s*[（(]?\s*改\s*[)）]?$/
const JINWEIJUNGAI_ABILITY_RE = /选择存活或死亡|首个夜晚/

/** Resolve curated role spec including official revised variants absent from wikiRoleIndex.json. */
export function resolveCuratedRoleSpec(
  role: { id?: string; name?: string },
  zhWikiId: string | undefined,
  scriptAbility: string,
): CuratedRoleSpec | undefined {
  const normId = normalizeCuratedRoleId(role.id)
  const normName = normalizeCuratedRoleName(role.name)
  const rawName = (role.name ?? '').trim()

  if (
    XIZIGAI_IDS.has(normId) ||
    XIZIGAI_NAME_RE.test(rawName) ||
    ((zhWikiId === 'xizi' || normId === 'xizi' || normName === '戏子') &&
      XIZIGAI_ABILITY_RE.test(scriptAbility))
  ) {
    return curatedMap.get('xizigai')
  }

  if (
    JINWEIJUNGAI_IDS.has(normId) ||
    JINWEIJUNGAI_NAME_RE.test(rawName) ||
    ((zhWikiId === 'jinweijun' || normId === 'jinweijun' || normName === '禁卫军') &&
      JINWEIJUNGAI_ABILITY_RE.test(scriptAbility))
  ) {
    return curatedMap.get('jinweijungai')
  }

  return zhWikiId ? lookupCuratedRoleSpec(zhWikiId) : undefined
}
