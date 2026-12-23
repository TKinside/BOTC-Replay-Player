import type { FactionId, RoleDef, ScriptSnapshot } from '@/domain'
import type { RoleCatalog } from '@/ports'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import {
  getOfficialEditionChineseMeta,
  getOfficialEditionEnglishMeta,
  localizeRoleDef,
} from '@/lib/roleLocalization'
import { WIKI_ROLE_INDEX } from '@/lib/wikiRoleIndex'
import { cleanRoleId } from './normalize'
import {
  OFFICIAL_SCRIPTS_DATASET,
  toOfficialRoleDef,
  type OfficialEditionCategory,
  type OfficialEditionId,
} from './officialScriptsData'

export type { OfficialEditionCategory, OfficialEditionId }

export interface OfficialEdition {
  id: OfficialEditionId
  name: string
  category: OfficialEditionCategory
  author: string
  logoUrl: string
  summary: string
  description: string
  coreRoleCount: number
  travelerCount: number
  roleIds: string[]
}

const FACTION_SORT_ORDER: Partial<Record<FactionId, number>> = {
  townsfolk: 0,
  outsider: 1,
  minion: 2,
  demon: 3,
  traveler: 4,
  fabled: 5,
  loric: 6,
  unknown: 7,
}

const EDITION_SORT_ORDER: Record<string, number> = {
  暗流涌动: 0,
  黯月初升: 1,
  梦殒春宵: 2,
  实验性角色: 3,
  华灯初上: 4,
  山雨欲来: 5,
  角色列表: 6,
  按牛涌动: 7,
}

const EDITIONS_ROLES_MAP = new Map<OfficialEditionId, RoleDef[]>()
const ALL_OFFICIAL: RoleDef[] = []
const BY_ID = new Map<string, RoleDef>()

for (const ed of OFFICIAL_SCRIPTS_DATASET.editions) {
  const mappedRoles = ed.roles.map(toOfficialRoleDef)
  EDITIONS_ROLES_MAP.set(ed.id, mappedRoles)
  for (const role of mappedRoles) {
    if (!BY_ID.has(role.id)) {
      BY_ID.set(role.id, role)
      ALL_OFFICIAL.push(role)
    }
  }
}

// Merge remaining official roles from Wiki index so listSync/getRoleSync and all-roles cover all 205 roles.
for (const entry of WIKI_ROLE_INDEX.roles) {
  const id = cleanRoleId(entry.id)
  if (!id || BY_ID.has(id)) continue
  const setup = Boolean(entry.mechanics?.timing.includes('setup'))
  const roleDef: RoleDef = {
    id,
    name: entry.name,
    faction: entry.faction,
    ability: entry.ability,
    iconKey: entry.id,
    ...(entry.imageUrl ? { imageUrl: entry.imageUrl } : {}),
    ...(typeof entry.firstNight === 'number' && entry.firstNight > 0
      ? { firstNight: entry.firstNight }
      : {}),
    ...(typeof entry.otherNight === 'number' && entry.otherNight > 0
      ? { otherNight: entry.otherNight }
      : {}),
    ...(entry.mechanics?.reminders && entry.mechanics.reminders.length > 0
      ? { reminders: entry.mechanics.reminders.map((r) => r.label) }
      : {}),
    source: 'official',
    ...(setup ? { raw: { setup: true } } : {}),
  }
  BY_ID.set(id, roleDef)
  ALL_OFFICIAL.push(roleDef)
}

const WIKI_ORDER_BY_ID = new Map<string, { editionRank: number; index: number }>()
WIKI_ROLE_INDEX.roles.forEach((entry, index) => {
  const id = cleanRoleId(entry.id)
  if (!id || WIKI_ORDER_BY_ID.has(id)) return
  WIKI_ORDER_BY_ID.set(id, {
    editionRank: EDITION_SORT_ORDER[entry.edition] ?? 99,
    index,
  })
})

const ALL_COLLECTION_ROLES: RoleDef[] = [...ALL_OFFICIAL].sort((a, b) => {
  const factionDiff =
    (FACTION_SORT_ORDER[a.faction] ?? 99) - (FACTION_SORT_ORDER[b.faction] ?? 99)
  if (factionDiff !== 0) return factionDiff
  const oa = WIKI_ORDER_BY_ID.get(cleanRoleId(a.id))
  const ob = WIKI_ORDER_BY_ID.get(cleanRoleId(b.id))
  const edDiff = (oa?.editionRank ?? 99) - (ob?.editionRank ?? 99)
  if (edDiff !== 0) return edDiff
  return (oa?.index ?? 9999) - (ob?.index ?? 9999)
})
EDITIONS_ROLES_MAP.set('all-roles', ALL_COLLECTION_ROLES)

const EDITIONS: OfficialEdition[] = OFFICIAL_SCRIPTS_DATASET.editions.map((ed) => {
  const roles = EDITIONS_ROLES_MAP.get(ed.id) ?? []
  const travelerCount = roles.filter((r) => r.faction === 'traveler').length
  return {
    id: ed.id,
    name: ed.name,
    category: ed.category,
    author: ed.author,
    logoUrl: ed.logoUrl,
    summary: ed.summary,
    description: ed.description,
    coreRoleCount: roles.length - travelerCount,
    travelerCount,
    roleIds: roles.map((r) => r.id),
  }
})

const allRolesMetaZh = getOfficialEditionChineseMeta('all-roles')
const allRolesTravelerCount = ALL_COLLECTION_ROLES.filter(
  (r) => r.faction === 'traveler',
).length
EDITIONS.push({
  id: 'all-roles',
  name: allRolesMetaZh?.name ?? '全角色合集',
  category: 'collection',
  author: allRolesMetaZh?.author ?? '官方收录全集',
  logoUrl: allRolesMetaZh?.logoUrl ?? '',
  summary:
    allRolesMetaZh?.summary ??
    '收录全部 205 个官方角色（含三大基础剧本、实验性角色、华灯初上、山雨欲来与全部旅行者），开局即可检索指派。',
  description:
    allRolesMetaZh?.description ??
    '内置完整官方角色池，涵盖暗流涌动、黯月初升、梦殒春宵、实验性角色、华灯初上、山雨欲来及全部旅行者共 205 个官方收录角色，适合自由混搭或快速开局，无需额外导入剧本 JSON。',
  coreRoleCount: ALL_COLLECTION_ROLES.length - allRolesTravelerCount,
  travelerCount: allRolesTravelerCount,
  roleIds: ALL_COLLECTION_ROLES.map((r) => r.id),
})

const EDITION_BY_ID = new Map(EDITIONS.map((e) => [e.id, e]))

function localizeOfficialEdition(
  ed: OfficialEdition,
  locale?: AppLocale,
): OfficialEdition {
  const lng = locale ?? getCurrentLocale()
  if (lng === 'en') {
    const en = getOfficialEditionEnglishMeta(ed.id)
    if (en) {
      return {
        ...ed,
        name: en.name,
        author: en.author || ed.author,
        logoUrl: en.logoUrl !== undefined ? en.logoUrl : ed.logoUrl,
        summary: en.summary || ed.summary,
        description: en.description || ed.description,
        roleIds: [...ed.roleIds],
      }
    }
  }
  return { ...ed, roleIds: [...ed.roleIds] }
}

/**
 * OfficialRoleLibrary — built-in catalog for the 5 official scripts (TB, BMR,
 * S&V, No Greater Joy, Laissez un Faire), the full 205-role official collection
 * (`all-roles`), and role lookup across all 205 official roles.
 */
export class OfficialRoleLibrary implements RoleCatalog {
  async listRoles(locale?: AppLocale): Promise<RoleDef[]> {
    const lng = locale ?? getCurrentLocale()
    return ALL_OFFICIAL.map((r) => localizeRoleDef({ ...r }, lng))
  }

  async getRole(id: string, locale?: AppLocale): Promise<RoleDef | undefined> {
    const found = BY_ID.get(cleanRoleId(id))
    return found ? localizeRoleDef({ ...found }, locale) : undefined
  }

  getRoleSync(id: string, locale?: AppLocale): RoleDef | undefined {
    const found = BY_ID.get(cleanRoleId(id))
    return found ? localizeRoleDef({ ...found }, locale) : undefined
  }

  listSync(locale?: AppLocale): RoleDef[] {
    const lng = locale ?? getCurrentLocale()
    return ALL_OFFICIAL.map((r) => localizeRoleDef({ ...r }, lng))
  }

  listEditions(locale?: AppLocale): OfficialEdition[] {
    const lng = locale ?? getCurrentLocale()
    return EDITIONS.map((e) => localizeOfficialEdition(e, lng))
  }

  getEdition(
    editionId: OfficialEditionId,
    locale?: AppLocale,
  ): OfficialEdition | undefined {
    const ed = EDITION_BY_ID.get(editionId)
    return ed ? localizeOfficialEdition(ed, locale) : undefined
  }

  /** Build a frozen ScriptSnapshot for any built-in official edition. */
  buildEditionSnapshot(
    editionId: OfficialEditionId,
    locale?: AppLocale,
  ): ScriptSnapshot {
    const lng = locale ?? getCurrentLocale()
    const rawEd = EDITION_BY_ID.get(editionId) ?? EDITIONS[0]!
    const ed = localizeOfficialEdition(rawEd, lng)
    const roles = (EDITIONS_ROLES_MAP.get(ed.id) ?? []).map((r) =>
      localizeRoleDef({ ...r }, lng),
    )
    const travelerIds = roles
      .filter((r) => r.faction === 'traveler')
      .map((r) => r.id)
    const cleanLogo = ed.logoUrl.trim()
    return {
      origin: { kind: 'official-library', editionId: ed.id },
      id: ed.id,
      name: ed.name,
      author: ed.author,
      ...(cleanLogo ? { logoUrl: cleanLogo } : {}),
      roles,
      meta: {
        edition: ed.id,
        category: ed.category,
        ...(cleanLogo ? { logo: cleanLogo } : {}),
        description: ed.description,
        travelerIds,
      },
    }
  }

  /** Frozen TB / 暗流涌动 script snapshot (compat alias). */
  buildTroubleBrewingSnapshot(locale?: AppLocale): ScriptSnapshot {
    return this.buildEditionSnapshot('tb', locale)
  }
}

export const officialRoleLibrary = new OfficialRoleLibrary()
