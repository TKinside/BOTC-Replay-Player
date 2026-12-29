export type AbilityTextTone = 'plain' | 'setup' | 'good' | 'evil' | 'night' | 'status'

export interface AbilityTextToken {
  text: string
  tone: AbilityTextTone
}

const TOKEN_RE =
  /(\[[^\]]+\]|首个夜晚|每个夜晚\*|每个夜晚|夜晚|白天|Each night\*|Each night|First [Nn]ight|每个白天|每局游戏限一次|善良|镇民|外来者|邪恶|爪牙|恶魔|中毒|醉酒|疯狂|死亡|处决|Good|Townsfolk|Outsider|Evil|Minion|Demon|poisoned|drunk|mad|dies|executed)/g

const NIGHT_TERMS = new Set([
  '首个夜晚',
  '每个夜晚*',
  '每个夜晚',
  '夜晚',
  '白天',
  '每个白天',
  '每局游戏限一次',
  'Each night*',
  'Each night',
  'First Night',
  'First night',
])

const GOOD_TERMS = new Set(['善良', '镇民', '外来者', 'Good', 'Townsfolk', 'Outsider'])
const EVIL_TERMS = new Set(['邪恶', '爪牙', '恶魔', 'Evil', 'Minion', 'Demon'])
const STATUS_TERMS = new Set(['中毒', '醉酒', '疯狂', '死亡', '处决', 'poisoned', 'drunk', 'mad', 'dies', 'executed'])

/**
 * Pure zero-DOM tokenizer highlighting setup brackets, timing phrases, alignments,
 * and key status effects inside Blood on the Clocktower role ability text.
 */
export function tokenizeAbilityText(text: string): AbilityTextToken[] {
  if (!text) return []
  const tokens: AbilityTextToken[] = []
  let lastIndex = 0
  TOKEN_RE.lastIndex = 0

  for (let match = TOKEN_RE.exec(text); match !== null; match = TOKEN_RE.exec(text)) {
    const seg = match[0]
    if (match.index > lastIndex) {
      tokens.push({ text: text.slice(lastIndex, match.index), tone: 'plain' })
    }
    let tone: AbilityTextTone = 'plain'
    if (seg.startsWith('[') && seg.endsWith(']')) {
      tone = 'setup'
    } else if (NIGHT_TERMS.has(seg)) {
      tone = 'night'
    } else if (GOOD_TERMS.has(seg)) {
      tone = 'good'
    } else if (EVIL_TERMS.has(seg)) {
      tone = 'evil'
    } else if (STATUS_TERMS.has(seg)) {
      tone = 'status'
    }
    tokens.push({ text: seg, tone })
    lastIndex = match.index + seg.length
  }

  if (lastIndex < text.length) {
    tokens.push({ text: text.slice(lastIndex), tone: 'plain' })
  }
  return tokens
}
