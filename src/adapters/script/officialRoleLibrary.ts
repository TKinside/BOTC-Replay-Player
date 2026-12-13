import type { RoleDef, ScriptSnapshot } from '@/domain'
import type { RoleCatalog } from '@/ports'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import {
  getOfficialEditionEnglishMeta,
  localizeRoleDef,
} from '@/lib/roleLocalization'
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
        logoUrl: en.logoUrl || ed.logoUrl,
        summary: en.summary || ed.summary,
        description: en.description || ed.description,
        roleIds: [...ed.roleIds],
      }
    }
  }
  return { ...ed, roleIds: [...ed.roleIds] }
}

/**
 * OfficialRoleLibrary — built-in catalog for all 5 official scripts (TB, BMR,
 * S&V, No Greater Joy, Laissez un Faire) and role lookup when importing custom JSON.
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

  /** Build a frozen ScriptSnapshot for any of the 5 built-in official editions. */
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
    return {
      origin: { kind: 'official-library', editionId: ed.id },
      id: ed.id,
      name: ed.name,
      author: ed.author,
      logoUrl: ed.logoUrl,
      roles,
      meta: {
        edition: ed.id,
        category: ed.category,
        logo: ed.logoUrl,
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
