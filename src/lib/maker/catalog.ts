import { officialRoleLibrary } from '@/adapters/script/officialRoleLibrary'
import officialScriptsJson from '@/data/officialScripts.json'
import wikiSpecialRolesZh from '@/data/wikiSpecialRoles.json'
import wikiSpecialRolesEn from '@/data/wikiSpecialRoles.en.json'
import { WIKI_ROLE_INDEX } from '@/lib/wikiRoleIndex'
import { sortRolesBySao } from './saoSort'
import { createEmptyMakerDraft } from './jsonCodec'
import type { MakerDraft, MakerRoleItem, MakerRoleTeam } from './types'

const OFFICIAL_LIB_BY_ID = new Map(
  officialRoleLibrary.listSync().map((r) => [r.id.toLowerCase(), r]),
)

const SPECIAL_EN_ROLES = (wikiSpecialRolesEn as {
  roles: Record<string, { name: string; team: string; edition: string; ability: string }>
}).roles

export interface MakerPresetScript {
  id: string
  nameZh: string
  nameEn: string
  subtitle: string
  playerCountLabel: string
  roleIds: string[]
}

const VALID_MAKER_TEAMS = new Set<MakerRoleTeam>([
  'townsfolk',
  'outsider',
  'minion',
  'demon',
  'traveler',
  'fabled',
  'loric',
])

function toMakerTeam(raw: string): MakerRoleTeam {
  if (raw === 'traveller') return 'traveler'
  return VALID_MAKER_TEAMS.has(raw as MakerRoleTeam) ? (raw as MakerRoleTeam) : 'townsfolk'
}

export const MAKER_CORE_EDITION_FILTERS = [
  { id: 'all', labelZh: '全版本', labelEn: 'All' },
  { id: 'base3', labelZh: '官三版', labelEn: 'Base 3' },
  { id: 'huadeng', labelZh: '华灯初上', labelEn: 'Huadeng' },
  { id: 'shanyu', labelZh: '山雨欲来', labelEn: 'Shanyu' },
  { id: 'experimental', labelZh: '实验性', labelEn: 'Experimental' },
  { id: 'traveler', labelZh: '旅行者', labelEn: 'Travellers' },
  { id: 'special', labelZh: '传奇奇遇', labelEn: 'Fabled & Loric' },
] as const

export type MakerEditionFilterId = (typeof MAKER_CORE_EDITION_FILTERS)[number]['id']

const officialRoleList: MakerRoleItem[] = WIKI_ROLE_INDEX.roles.map((r) => {
  const libRole = OFFICIAL_LIB_BY_ID.get(r.id.toLowerCase())
  return {
    id: r.id,
    name: r.name,
    team: toMakerTeam(r.faction),
    edition: r.edition,
    ability: r.ability,
    setup: /\[.*\]/.test(r.ability),
    imageUrl: r.imageUrl || libRole?.imageUrl || undefined,
    firstNight: libRole?.firstNight ?? r.firstNight ?? 0,
    otherNight: libRole?.otherNight ?? r.otherNight ?? 0,
    reminders: libRole?.reminders?.length
      ? [...libRole.reminders]
      : r.mechanics?.reminders?.map((m) => m.label).filter(Boolean),
    isCustom: false,
  }
})

const specialRoleList: MakerRoleItem[] = (
  (wikiSpecialRolesZh as {
    roles: Array<{
      id: string
      name: string
      enName?: string
      team: string
      edition: string
      ability: string
      reminders?: string[]
      imageUrl?: string
      firstNight?: number
      otherNight?: number
    }>
  }).roles
)
  .filter((r) => r.id !== 'fabled' && r.id !== 'loric')
  .map((r) => {
    const en = SPECIAL_EN_ROLES[r.id]
    return {
      id: r.id,
      name: r.name,
      enName: r.enName || en?.name,
      team: r.team === 'loric' ? 'loric' : 'fabled',
      edition: r.team === 'loric' ? '奇遇角色' : '传奇角色',
      ability: r.ability || en?.ability || '',
      setup: /\[.*\]/.test(r.ability || ''),
      imageUrl: r.imageUrl || undefined,
      firstNight: r.firstNight ?? 0,
      otherNight: r.otherNight ?? 0,
      reminders: r.reminders,
      isCustom: false,
    }
  })

export const MAKER_OFFICIAL_CATALOG: readonly MakerRoleItem[] = [
  ...officialRoleList,
  ...specialRoleList,
]

const OFFICIAL_BY_ID = new Map<string, MakerRoleItem>()
for (const role of MAKER_OFFICIAL_CATALOG) {
  OFFICIAL_BY_ID.set(role.id.toLowerCase(), role)
}

export function lookupMakerCatalogRole(id: string): MakerRoleItem | undefined {
  return OFFICIAL_BY_ID.get(id.trim().toLowerCase())
}

export function matchesEditionFilter(role: MakerRoleItem, filter: MakerEditionFilterId): boolean {
  if (filter === 'all') return true
  if (filter === 'special') return role.team === 'fabled' || role.team === 'loric'
  if (filter === 'traveler') return role.team === 'traveler'
  const ed = role.edition ?? ''
  if (filter === 'base3') {
    return ed === '暗流涌动' || ed === '黯月初升' || ed === '梦殒春宵'
  }
  if (filter === 'huadeng') return ed === '华灯初上'
  if (filter === 'shanyu') return ed === '山雨欲来'
  if (filter === 'experimental') return ed === '实验性角色'
  return true
}

const rawEditions = (officialScriptsJson as {
  editions?: Array<{
    id: string
    name: string
    roles?: Array<{ id: string }>
  }>
}).editions ?? []

function getEditionRoleIds(editionId: string): string[] {
  const ed = rawEditions.find((e) => e.id === editionId)
  if (!ed?.roles) return []
  return ed.roles
    .map((r) => r.id)
    .filter((id) => {
      const cat = lookupMakerCatalogRole(id)
      return Boolean(cat && cat.team !== 'traveler')
    })
}

export const MAKER_PRESET_SCRIPTS: readonly MakerPresetScript[] = [
  {
    id: 'tb',
    nameZh: '暗流涌动',
    nameEn: 'Trouble Brewing',
    subtitle: 'Trouble Brewing',
    playerCountLabel: '7-15人',
    roleIds: getEditionRoleIds('tb'),
  },
  {
    id: 'bmr',
    nameZh: '黯月初升',
    nameEn: 'Bad Moon Rising',
    subtitle: 'Bad Moon Rising',
    playerCountLabel: '7-15人',
    roleIds: getEditionRoleIds('bmr'),
  },
  {
    id: 'snv',
    nameZh: '梦殒春宵',
    nameEn: 'Sects & Violets',
    subtitle: 'Sects & Violets',
    playerCountLabel: '7-15人',
    roleIds: getEditionRoleIds('snv'),
  },
  {
    id: 'ngj',
    nameZh: '无名小镇',
    nameEn: 'No Greater Joy',
    subtitle: 'Teensyville · 5-6人',
    playerCountLabel: '5-6人',
    roleIds: getEditionRoleIds('ngj'),
  },
  {
    id: 'luf',
    nameZh: '山雨欲来 · 精简',
    nameEn: 'Laissez un Faire',
    subtitle: 'Teensyville · 5-6人',
    playerCountLabel: '5-6人',
    roleIds: getEditionRoleIds('luf'),
  },
  {
    id: 'huadeng',
    nameZh: '华灯初上',
    nameEn: 'Huadeng (CN Edition)',
    subtitle: '中文官方扩展',
    playerCountLabel: '7-15人',
    roleIds: officialRoleList.filter((r) => r.edition === '华灯初上' && r.team !== 'traveler').map((r) => r.id),
  },
  {
    id: 'shanyu',
    nameZh: '山雨欲来',
    nameEn: 'Shanyu (CN Edition)',
    subtitle: '中文官方扩展',
    playerCountLabel: '7-15人',
    roleIds: officialRoleList.filter((r) => r.edition === '山雨欲来' && r.team !== 'traveler').map((r) => r.id),
  },
  {
    id: 'experimental',
    nameZh: '实验性全集',
    nameEn: 'Experimental Collection',
    subtitle: 'Experimental Roles',
    playerCountLabel: '7-15人',
    roleIds: officialRoleList.filter((r) => r.edition === '实验性角色' && r.team !== 'traveler').map((r) => r.id),
  },
]

export function buildDraftFromPreset(presetId: string): MakerDraft {
  const preset = MAKER_PRESET_SCRIPTS.find((p) => p.id === presetId) ?? MAKER_PRESET_SCRIPTS[0]!
  const roles = preset.roleIds
    .map((id) => lookupMakerCatalogRole(id))
    .filter((r): r is MakerRoleItem => Boolean(r))
    .map((r) => ({ ...r }))
  const draft = createEmptyMakerDraft(preset.nameZh)
  draft.subtitle = preset.subtitle
  draft.playerCountLabel = preset.playerCountLabel
  draft.roles = sortRolesBySao(roles)
  if (preset.id === 'ngj' || preset.id === 'luf') {
    draft.design.layout.format = 'teensyville'
    draft.design.components.backPlayerTablePreset = 'teensyville'
  }
  return draft
}
