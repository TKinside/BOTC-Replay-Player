import type { AppLocale } from '@/i18n'

export type OfficialEditionId =
  | 'tb'
  | 'bmr'
  | 'snv'
  | 'ngj'
  | 'luf'
  | 'all-roles'

export type OfficialEditionCategory = 'standard' | 'teensyville' | 'collection'

export interface OfficialEditionMeta {
  id: OfficialEditionId
  name: string
  nameEn: string
  category: OfficialEditionCategory
  roleCount: number
  coreRoleCount: number
  travelerCount: number
  logoUrl: string
  logoUrlEn: string
}

const NGJ_EN_LOGO_DATA_URL =
  'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHdpZHRoPSI1MDAiIGhlaWdodD0iNTAwIj48ZyBmaWxsPSIjOTA0MjI0IiB0ZXh0LWFuY2hvcj0ibWlkZGxlIiBmb250LWZhbWlseT0iR2VvcmdpYSxzZXJpZiIgZm9udC13ZWlnaHQ9ImJvbGQiPjxwYXRoIGQ9Ik00MCAxNDZINDYwVjE1MEg0MFpNNDAgMzk1SDQ2MFYzOTlINDBaIi8+PHRleHQgeD0iMjUwIiB5PSIxMjkiIGZvbnQtc2l6ZT0iODYiPk5PPC90ZXh0Pjx0ZXh0IHg9IjI1MCIgeT0iMjI4IiBmb250LXNpemU9Ijc4Ij5HUkVBVEVSPC90ZXh0Pjx0ZXh0IHg9IjI1MCIgeT0iMzYwIiBmb250LXNpemU9IjE0OCI+Sk9ZPC90ZXh0PjwvZz48L3N2Zz4='

/**
 * Lightweight static metadata for the 6 built-in official editions.
 * Intentionally imports zero JSON datasets or `officialRoleLibrary` so Home
 * stays decoupled from the 1.2 MB character catalog at startup.
 */
export const OFFICIAL_EDITION_META: readonly OfficialEditionMeta[] = [
  {
    id: 'tb',
    name: '暗流涌动',
    nameEn: 'Trouble Brewing',
    category: 'standard',
    roleCount: 27,
    coreRoleCount: 22,
    travelerCount: 5,
    logoUrl:
      'https://oss.gstonegames.com/static/image/team/202206/c_5935045915561_5940ef2d.jpg',
    logoUrlEn:
      'https://cdn.jsdelivr.net/gh/bra1n/townsquare@develop/src/assets/editions/tb.png',
  },
  {
    id: 'bmr',
    name: '黯月初升',
    nameEn: 'Bad Moon Rising',
    category: 'standard',
    roleCount: 30,
    coreRoleCount: 25,
    travelerCount: 5,
    logoUrl:
      'https://oss.gstonegames.com/static/image/team/202206/c_1745145915561_f3303786.jpg',
    logoUrlEn:
      'https://cdn.jsdelivr.net/gh/bra1n/townsquare@develop/src/assets/editions/bmr.png',
  },
  {
    id: 'snv',
    name: '梦殒春宵',
    nameEn: 'Sects & Violets',
    category: 'standard',
    roleCount: 30,
    coreRoleCount: 25,
    travelerCount: 5,
    logoUrl:
      'https://oss.gstonegames.com/static/image/team/202206/c_3135245915561_027cd2ad.jpg',
    logoUrlEn:
      'https://wiki.bloodontheclocktower.com/images/4/43/Logo_sects_and_violets.png',
  },
  {
    id: 'ngj',
    name: '无上愉悦',
    nameEn: 'No Greater Joy',
    category: 'teensyville',
    roleCount: 11,
    coreRoleCount: 11,
    travelerCount: 0,
    logoUrl:
      'https://oss.gstonegames.com/static/image/team/202206/c_1054345915561_8466a4e3.jpg',
    logoUrlEn: NGJ_EN_LOGO_DATA_URL,
  },
  {
    id: 'luf',
    name: '窃窃私语',
    nameEn: 'Laissez un Faire',
    category: 'teensyville',
    roleCount: 11,
    coreRoleCount: 11,
    travelerCount: 0,
    logoUrl:
      'https://oss.gstonegames.com/static/image/team/202206/c_8013445915561_50d8c906.jpg',
    logoUrlEn:
      'https://cdn.jsdelivr.net/gh/bra1n/townsquare@develop/src/assets/editions/luf.png',
  },
  {
    id: 'all-roles',
    name: '全角色合集',
    nameEn: 'All Official Roles',
    category: 'collection',
    roleCount: 205,
    coreRoleCount: 186,
    travelerCount: 19,
    logoUrl: '',
    logoUrlEn: '',
  },
] as const

const EDITION_META_BY_ID = new Map<OfficialEditionId, OfficialEditionMeta>(
  OFFICIAL_EDITION_META.map((item) => [item.id, item]),
)

export function isOfficialEditionId(value: string): value is OfficialEditionId {
  return EDITION_META_BY_ID.has(value as OfficialEditionId)
}

export function listOfficialEditionMeta(): readonly OfficialEditionMeta[] {
  return OFFICIAL_EDITION_META
}

export function getOfficialEditionMeta(
  id: OfficialEditionId,
): OfficialEditionMeta | undefined {
  return EDITION_META_BY_ID.get(id)
}

export function getOfficialEditionDisplayName(
  id: OfficialEditionId,
  locale: AppLocale,
): string {
  const meta = EDITION_META_BY_ID.get(id)
  if (!meta) return locale === 'en' ? 'Trouble Brewing' : '暗流涌动'
  return locale === 'en' ? meta.nameEn : meta.name
}

export function getOfficialEditionLogoUrl(
  id: OfficialEditionId,
  locale: AppLocale,
): string {
  const meta = EDITION_META_BY_ID.get(id)
  if (!meta) return ''
  return locale === 'en' ? meta.logoUrlEn : meta.logoUrl
}
