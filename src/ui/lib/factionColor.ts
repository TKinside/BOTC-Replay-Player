import type { FactionId } from '@/domain'
import { getCurrentLocale, tStatic, type AppLocale } from '@/i18n'

export const FACTION_LABEL: Record<FactionId, string> = {
  townsfolk: '镇民',
  outsider: '外来者',
  minion: '爪牙',
  demon: '恶魔',
  traveler: '旅人',
  fabled: '传奇',
  loric: 'Loric',
  unknown: '未知',
}

/** Resolve localized display label for a character faction. */
export function getFactionLabel(
  faction: FactionId,
  locale?: AppLocale,
): string {
  return tStatic(`common:faction.${faction}`, undefined, locale ?? getCurrentLocale())
}

/** Deep mineral manuscript inks calibrated for crisp legibility on pale vellum. */
export const FACTION_COLOR: Record<FactionId, string> = {
  townsfolk: '#255387',
  outsider: '#1F6E8C',
  minion: '#B45318',
  demon: '#9E2A2B',
  traveler: '#6D3F8C',
  fabled: '#8C6214',
  loric: '#1B6B63',
  unknown: '#5C5349',
}

const LEGACY_LIGHT_HEX_REMAP: Record<string, string> = {
  '#c084fc': FACTION_COLOR.traveler,
  '#eab308': FACTION_COLOR.fabled,
  '#14b8a6': FACTION_COLOR.loric,
}

/**
 * Remap legacy dark-background special faction hexes returned by pure lib helpers
 * into high-contrast parchment mineral inks without touching domain/export libs.
 */
export function toParchmentMentionInk(color?: string): string | undefined {
  if (!color) return undefined
  return LEGACY_LIGHT_HEX_REMAP[color.toLowerCase()] ?? color
}
