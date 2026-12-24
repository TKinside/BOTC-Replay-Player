/**
 * Deterministic light-parchment structuralist folio palettes.
 * Pure TypeScript module — zero React or DOM access.
 */

import type { UserGroupBadge } from '../../lib/accountContent'

export type FolioBindingId =
  | 'spruce'
  | 'crimson'
  | 'sapphire'
  | 'ochre'
  | 'charcoal'

export interface FolioBindingPalette {
  id: FolioBindingId
  coverBg: string
  coverEdge: string
  spineBg: string
  foilInk: string
  foilBorder: string
  coverText: string
  coverMuted: string
  ribbonBg: string
  pocketBg: string
}

const FOLIO_BINDING_PALETTES: Record<FolioBindingId, FolioBindingPalette> = {
  spruce: {
    id: 'spruce',
    coverBg: '#F5F6F0',
    coverEdge: '#D8DDD1',
    spineBg: '#2F5A52',
    foilInk: '#2F5A52',
    foilBorder: 'rgb(47 90 82 / 0.28)',
    coverText: '#2B241D',
    coverMuted: '#6B6052',
    ribbonBg: '#2F5A52',
    pocketBg: '#EFE8D8',
  },
  crimson: {
    id: 'crimson',
    coverBg: '#FAF3F0',
    coverEdge: '#E2D2CA',
    spineBg: '#8E3B36',
    foilInk: '#8E3B36',
    foilBorder: 'rgb(142 59 54 / 0.28)',
    coverText: '#2B241D',
    coverMuted: '#6B6052',
    ribbonBg: '#8E3B36',
    pocketBg: '#EFE8D8',
  },
  sapphire: {
    id: 'sapphire',
    coverBg: '#F3F6F8',
    coverEdge: '#CED7DD',
    spineBg: '#35536B',
    foilInk: '#35536B',
    foilBorder: 'rgb(53 83 107 / 0.28)',
    coverText: '#2B241D',
    coverMuted: '#6B6052',
    ribbonBg: '#35536B',
    pocketBg: '#EFE8D8',
  },
  ochre: {
    id: 'ochre',
    coverBg: '#FBF6EC',
    coverEdge: '#E1D4BB',
    spineBg: '#9C7A3C',
    foilInk: '#8A692F',
    foilBorder: 'rgb(156 122 60 / 0.30)',
    coverText: '#2B241D',
    coverMuted: '#6B6052',
    ribbonBg: '#9C7A3C',
    pocketBg: '#EFE8D8',
  },
  charcoal: {
    id: 'charcoal',
    coverBg: '#F5F1E8',
    coverEdge: '#D7CEBE',
    spineBg: '#4B4339',
    foilInk: '#4B4339',
    foilBorder: 'rgb(75 67 57 / 0.24)',
    coverText: '#2B241D',
    coverMuted: '#6B6052',
    ribbonBg: '#4B4339',
    pocketBg: '#EFE8D8',
  },
}

const GROUP_TONE_TO_BINDING: Record<UserGroupBadge['tone'], FolioBindingId> = {
  sage: 'spruce',
  crimson: 'crimson',
  crystal: 'sapphire',
  brass: 'ochre',
  neutral: 'charcoal',
}

const HASH_BINDING_ORDER: readonly FolioBindingId[] = [
  'spruce',
  'sapphire',
  'crimson',
  'ochre',
  'charcoal',
]

function fnv1a32(input: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

export function resolveFolioBinding(
  seed: string,
  groupTone?: UserGroupBadge['tone'] | null,
): FolioBindingPalette {
  if (groupTone && groupTone in GROUP_TONE_TO_BINDING) {
    return FOLIO_BINDING_PALETTES[GROUP_TONE_TO_BINDING[groupTone]]
  }
  const normalized = seed.toLowerCase()
  const idx = fnv1a32(normalized) % HASH_BINDING_ORDER.length
  return FOLIO_BINDING_PALETTES[HASH_BINDING_ORDER[idx]]
}
