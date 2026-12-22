import { getCurrentLocale, type AppLocale } from '@/i18n'

export type GroupEntityId =
  | 'all-players'
  | 'townsfolk'
  | 'minions'
  | 'outsiders'
  | 'demons'
  | 'good-players'
  | 'evil-players'
  | 'storyteller'

export type GroupEntityTone = 'neutral' | 'all' | 'good' | 'evil' | 'storyteller'

export type GroupHighlightKind = 'all' | 'good' | 'evil' | 'storyteller'

export interface GroupHighlightSegment {
  text: string
  highlight?: GroupHighlightKind
}

export const GROUP_ENTITY_VALUE_PREFIX = 'group:'

export const GROUP_ENTITY_IDS: readonly GroupEntityId[] = [
  'all-players',
  'townsfolk',
  'minions',
  'outsiders',
  'demons',
  'good-players',
  'evil-players',
  'storyteller',
]

export const PLAYER_GROUP_IDS: readonly GroupEntityId[] = [
  'all-players',
  'townsfolk',
  'minions',
  'outsiders',
  'demons',
  'good-players',
  'evil-players',
]

/** The 4 faction-based groups whose log actor entries list their included players. */
export const FACTION_GROUP_IDS: readonly GroupEntityId[] = [
  'townsfolk',
  'minions',
  'outsiders',
  'demons',
]

/** Deep mineral parchment green matching `--align-custom-1`. */
export const ALL_PLAYERS_GREEN_INK = '#166534'

/** Deep mineral parchment gold matching `FACTION_COLOR.fabled`. */
export const STORYTELLER_GOLD_INK = '#8C6214'

export const GROUP_HIGHLIGHT_UI_COLOR: Record<GroupHighlightKind, string> = {
  all: ALL_PLAYERS_GREEN_INK,
  good: 'var(--good)',
  evil: 'var(--evil)',
  storyteller: STORYTELLER_GOLD_INK,
}

const GROUP_LABELS_ZH: Record<GroupEntityId, string> = {
  'all-players': '全体玩家',
  townsfolk: '镇民们',
  minions: '爪牙们',
  outsiders: '外来者们',
  demons: '恶魔们',
  'good-players': '善良玩家',
  'evil-players': '邪恶玩家',
  storyteller: '说书人',
}

const GROUP_LABELS_EN: Record<GroupEntityId, string> = {
  'all-players': 'All players',
  townsfolk: 'Townsfolk',
  minions: 'Minions',
  outsiders: 'Outsiders',
  demons: 'Demons',
  'good-players': 'Good players',
  'evil-players': 'Evil players',
  storyteller: 'Storyteller',
}

const GROUP_TONES: Record<GroupEntityId, GroupEntityTone> = {
  'all-players': 'all',
  townsfolk: 'good',
  minions: 'evil',
  outsiders: 'good',
  demons: 'evil',
  'good-players': 'good',
  'evil-players': 'evil',
  storyteller: 'storyteller',
}

export function isGroupEntityId(value: string): value is GroupEntityId {
  return (GROUP_ENTITY_IDS as readonly string[]).includes(value)
}

export function isPlayerGroupId(id: GroupEntityId): boolean {
  return (PLAYER_GROUP_IDS as readonly string[]).includes(id)
}

export function isFactionGroupId(id: GroupEntityId): boolean {
  return (FACTION_GROUP_IDS as readonly string[]).includes(id)
}

export function groupEntitySelectValue(id: GroupEntityId): string {
  return `${GROUP_ENTITY_VALUE_PREFIX}${id}`
}

export function parseGroupEntitySelectValue(value: string): GroupEntityId | null {
  if (!value.startsWith(GROUP_ENTITY_VALUE_PREFIX)) return null
  const raw = value.slice(GROUP_ENTITY_VALUE_PREFIX.length)
  return isGroupEntityId(raw) ? raw : null
}

export function getGroupEntityLabel(
  id: GroupEntityId,
  locale: AppLocale = getCurrentLocale(),
): string {
  return locale === 'en' ? GROUP_LABELS_EN[id] : GROUP_LABELS_ZH[id]
}

export function getGroupEntityTone(id: GroupEntityId): GroupEntityTone {
  return GROUP_TONES[id]
}

export interface GroupHighlightKeyword {
  word: string
  kind: GroupHighlightKind
  asciiWord?: boolean
}

export const GROUP_EXPORT_HIGHLIGHT_KEYWORDS: readonly GroupHighlightKeyword[] = (
  [
    { word: '全体玩家', kind: 'all' },
    { word: '邪恶玩家', kind: 'evil' },
    { word: '善良玩家', kind: 'good' },
    { word: '外来者们', kind: 'good' },
    { word: '镇民们', kind: 'good' },
    { word: '爪牙们', kind: 'evil' },
    { word: '恶魔们', kind: 'evil' },
    { word: '说书人', kind: 'storyteller' },
    { word: 'Good players', kind: 'good', asciiWord: true },
    { word: 'Evil players', kind: 'evil', asciiWord: true },
    { word: 'All players', kind: 'all', asciiWord: true },
    { word: 'Storyteller', kind: 'storyteller', asciiWord: true },
    { word: 'Townsfolk', kind: 'good', asciiWord: true },
    { word: 'Outsiders', kind: 'good', asciiWord: true },
    { word: 'Minions', kind: 'evil', asciiWord: true },
    { word: 'Demons', kind: 'evil', asciiWord: true },
  ] satisfies GroupHighlightKeyword[]
).sort((a, b) => b.word.length - a.word.length)

const ASCII_LETTER_RE = /[A-Za-z]/

function matchesKeywordAt(
  text: string,
  lowerText: string,
  pos: number,
  word: string,
  lowerWord: string,
  asciiWord: boolean,
): boolean {
  if (asciiWord) {
    if (!lowerText.startsWith(lowerWord, pos)) return false
    const prev = pos > 0 ? text[pos - 1]! : ''
    const next = pos + word.length < text.length ? text[pos + word.length]! : ''
    if (prev && ASCII_LETTER_RE.test(prev)) return false
    if (next && ASCII_LETTER_RE.test(next)) return false
    return true
  }
  return text.startsWith(word, pos)
}

const PRECOMPILED_KEYWORDS = GROUP_EXPORT_HIGHLIGHT_KEYWORDS.map((k) => ({
  ...k,
  lower: k.word.toLowerCase(),
  ascii: Boolean(k.asciiWord),
}))

/**
 * Split plain log text into segments highlighting canonical group labels and
 * Storyteller in green (all-players), red (evil/minions/demons), blue
 * (good/townsfolk/outsiders), or gold (storyteller). Preserves original casing
 * and enforces ASCII word boundaries on English terms.
 */
export function splitGroupHighlightedText(text: string): GroupHighlightSegment[] {
  if (!text) return []
  const lowerText = text.toLowerCase()
  const out: GroupHighlightSegment[] = []
  let plainStart = 0
  let i = 0

  while (i < text.length) {
    let hit: (typeof PRECOMPILED_KEYWORDS)[number] | undefined
    for (const k of PRECOMPILED_KEYWORDS) {
      if (matchesKeywordAt(text, lowerText, i, k.word, k.lower, k.ascii)) {
        hit = k
        break
      }
    }
    if (hit) {
      if (i > plainStart) {
        const chunk = text.slice(plainStart, i)
        const last = out[out.length - 1]
        if (last && !last.highlight) last.text += chunk
        else out.push({ text: chunk })
      }
      out.push({ text: text.slice(i, i + hit.word.length), highlight: hit.kind })
      i += hit.word.length
      plainStart = i
      continue
    }
    i += 1
  }

  if (plainStart < text.length) {
    const chunk = text.slice(plainStart)
    const last = out[out.length - 1]
    if (last && !last.highlight) last.text += chunk
    else out.push({ text: chunk })
  }

  return out
}
