import type { RoleDef } from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import {
  defaultAlignmentForFaction,
  type LogTextSegment,
  type PlayerWithAlignment,
} from './customTextCompose'

export const CLAIM_PREFIX_TAG = '【声称】'
export const CLAIM_PREFIX_TAG_EN = '[Claimed]'
export const PROXY_REPORT_PREFIX_TAG = '【代报】'
export const PROXY_REPORT_PREFIX_TAG_EN = '[Proxy]'

export function getClaimPrefixTag(locale?: AppLocale): string {
  return (locale ?? getCurrentLocale()) === 'en'
    ? CLAIM_PREFIX_TAG_EN
    : CLAIM_PREFIX_TAG
}

export function getProxyReportPrefixTag(locale?: AppLocale): string {
  return (locale ?? getCurrentLocale()) === 'en'
    ? PROXY_REPORT_PREFIX_TAG_EN
    : PROXY_REPORT_PREFIX_TAG
}

export const PLAYER_GROUP_LABELS_ZH = [
  '全体玩家',
  '镇民们',
  '外来者们',
  '爪牙们',
  '恶魔们',
  '善良玩家',
  '邪恶玩家',
] as const

export const PLAYER_GROUP_LABELS_EN = [
  'All players',
  'Townsfolk',
  'Outsiders',
  'Minions',
  'Demons',
  'Good players',
  'Evil players',
] as const

export const PLAYER_GROUP_LABELS = [
  ...PLAYER_GROUP_LABELS_ZH,
  ...PLAYER_GROUP_LABELS_EN,
] as const

export type PlayerGroupLabel = (typeof PLAYER_GROUP_LABELS)[number]

const PLAYER_LIST_CONNECTOR_RE = /^(?:[、和与及]|\s*(?:和|与|,|and|&)\s*)$/i
const TOGETHER_PREFIX_RE = /^(?:(?:一起|共同)\s*|(?:together|jointly)\s+)/i
const CLAUSE_BOUNDARY_BEFORE_RE = /(?:^|[，,。；;！!？?\n\s：:（(])$/

export function isProxyClauseText(text: string): boolean {
  const trimmed = text.replace(/^\s+/, '')
  return (
    trimmed.startsWith(PROXY_REPORT_PREFIX_TAG) ||
    trimmed.startsWith(PROXY_REPORT_PREFIX_TAG_EN)
  )
}

export function isClaimedClauseText(text: string): boolean {
  const trimmed = text.replace(/^\s+/, '')
  return (
    trimmed.startsWith(CLAIM_PREFIX_TAG) ||
    trimmed.startsWith(CLAIM_PREFIX_TAG_EN) ||
    isProxyClauseText(trimmed)
  )
}

export function stripOptionalTogetherPrefix(text: string): string {
  const trimmed = text.replace(/^\s+/, '')
  if (isClaimedClauseText(trimmed)) return trimmed
  return trimmed.replace(TOGETHER_PREFIX_RE, '')
}

/**
 * Collect contiguous `@#player` mentions joined by `、` / `和` / `与` / `及`
 * ending at `anchorIdx`, and return the earliest segment index in the group.
 */
export function collectPlayerGroupRange(
  segments: readonly LogTextSegment[],
  anchorIdx: number,
): { playerIds: string[]; startIdx: number } {
  const ids: string[] = []
  const anchor = segments[anchorIdx]
  if (anchor?.kind === 'player') {
    ids.unshift(anchor.player.id)
  }
  let idx = anchorIdx
  while (idx >= 2) {
    const conn = segments[idx - 1]
    const prevPlayer = segments[idx - 2]
    if (
      conn?.kind !== 'text' ||
      prevPlayer?.kind !== 'player' ||
      !PLAYER_LIST_CONNECTOR_RE.test(conn.value)
    ) {
      break
    }
    if (!ids.includes(prevPlayer.player.id)) {
      ids.unshift(prevPlayer.player.id)
    }
    idx -= 2
  }
  return { playerIds: ids, startIdx: idx }
}

/** Check whether `segments[idx]` continues immediately into another `player` via list connector. */
function continuesIntoAnotherPlayer(
  segments: readonly LogTextSegment[],
  idx: number,
): boolean {
  const conn = segments[idx + 1]
  const nextPlayer = segments[idx + 2]
  return (
    conn?.kind === 'text' &&
    nextPlayer?.kind === 'player' &&
    PLAYER_LIST_CONNECTOR_RE.test(conn.value)
  )
}

function playerTrueRoleFaction(
  player: PlayerWithAlignment,
  roles: readonly RoleDef[],
): RoleDef['faction'] | undefined {
  const trueRoleId = player.cognitiveOverrideRoleId ?? player.roleId
  if (!trueRoleId) return undefined
  return roles.find((r) => r.id === trueRoleId)?.faction
}

function playerEffectiveAlignment(
  player: PlayerWithAlignment,
  roles: readonly RoleDef[],
): 'good' | 'evil' | undefined {
  if (player.alignment === 'good' || player.alignment === 'evil') {
    return player.alignment
  }
  if (player.alignment) return undefined
  return defaultAlignmentForFaction(playerTrueRoleFaction(player, roles))
}

/** Resolve all seated player IDs belonging to a Chinese or English player-group label. */
export function resolveGroupLabelMemberIds(
  groupLabel: string,
  players: readonly PlayerWithAlignment[],
  roles: readonly RoleDef[],
): string[] {
  const sorted = players.slice().sort((a, b) => a.seatIndex - b.seatIndex)
  switch (groupLabel) {
    case '全体玩家':
    case 'All players':
      return sorted.map((p) => p.id)
    case '镇民们':
    case 'Townsfolk':
      return sorted
        .filter((p) => playerTrueRoleFaction(p, roles) === 'townsfolk')
        .map((p) => p.id)
    case '外来者们':
    case 'Outsiders':
      return sorted
        .filter((p) => playerTrueRoleFaction(p, roles) === 'outsider')
        .map((p) => p.id)
    case '爪牙们':
    case 'Minions':
      return sorted
        .filter((p) => playerTrueRoleFaction(p, roles) === 'minion')
        .map((p) => p.id)
    case '恶魔们':
    case 'Demons':
      return sorted
        .filter((p) => playerTrueRoleFaction(p, roles) === 'demon')
        .map((p) => p.id)
    case '善良玩家':
    case 'Good players':
      return sorted
        .filter((p) => playerEffectiveAlignment(p, roles) === 'good')
        .map((p) => p.id)
    case '邪恶玩家':
    case 'Evil players':
      return sorted
        .filter((p) => playerEffectiveAlignment(p, roles) === 'evil')
        .map((p) => p.id)
    default:
      return []
  }
}

export interface ResolvedSubjectClause {
  playerIds: string[]
  /** Unwrapped predicate text (after stripping group parens, optional `一起`, and `因X的能力(而)`). */
  predicateText: string
  /** Segment index where `predicateText` starts, and the segment index immediately following it. */
  nextSegIndex: number
  /** Segment index containing `predicateText` (useful when inspecting remaining segments). */
  predicateSegIndex: number
  /** Character offset within `segments[predicateSegIndex].value` where `predicateText` starts (approx / relative to original text segment). */
  causePlayerId?: string
  /** True when the clause begins with `【声称】` or `【代报】` (strictly isolated from real status/death/role sync). */
  isClaimedAction: boolean
  /** Highest segment index consumed by this clause (including unwrapped cause player segment). */
  consumedUpToSegIndex: number
}

const CAUSE_PREFIX_RE = /^(?:因为|由于|因|受)\s*$/
const EN_CAUSE_PREFIX_RE = /^(?:due\s+to|because\s+of|from)\s*$/i
const ZH_ABILITY_TAIL_RE = /^(?:的能力|的技能|的效果)(?:而)?\s*[，,]?\s*/
const ZH_ER_ACTION_TAIL_RE =
  /^而(?=\s*(?:死亡|被处决|死于|复活|中毒|醉酒|疯狂|失去|恢复|现在是|变成|变为|变回|转为|成为|陷入|处于))/
const INLINE_NON_PLAYER_CAUSE_ZH_RE =
  /^(?:因为|由于|因)\s*(?:自身|自己|本身|说书人|恶魔|爪牙)?(?:的)?(?:能力|技能|效果)(?:而)?\s*[，,]?\s*(.+)$/
const INLINE_NON_PLAYER_CAUSE_EN_RE =
  /^(?:due\s+to|because\s+of|from)\s+(?:their\s+own|own|storyteller(?:'s|’s))\s+(?:ability|power|effect)(?:,|\s)+(.+)$/i
const PASSIVE_BEI_ABILITY_RE = /^(?:的能力|的技能|的效果)\s*/
const PASSIVE_BEI_VERB_RE =
  /^(?:杀死|杀害|击杀|刀杀|刀了|斩杀|带走|毒死|炸死|处决|复活|投毒|下毒|毒了|毒到|灌醉|致疯)/

function unwrapCauseAndPrefix(
  segments: readonly LogTextSegment[],
  rawPredicate: string,
  predicateSegIdx: number,
): {
  predicateText: string
  predicateSegIndex: number
  nextSegIndex: number
  causePlayerId?: string
  isClaimedAction: boolean
  consumedUpToSegIndex: number
} {
  const trimmed = rawPredicate.replace(/^\s+/, '')
  if (isClaimedClauseText(trimmed)) {
    return {
      predicateText: trimmed,
      predicateSegIndex: predicateSegIdx,
      nextSegIndex: predicateSegIdx + 1,
      isClaimedAction: true,
      consumedUpToSegIndex: predicateSegIdx,
    }
  }

  const withoutTogether = trimmed.replace(TOGETHER_PREFIX_RE, '')

  // Inline non-player cause inside same text segment: `因自身能力死亡了` / `因为说书人的能力死亡了`
  const inlineCauseZh = withoutTogether.match(INLINE_NON_PLAYER_CAUSE_ZH_RE)
  if (inlineCauseZh?.[1]) {
    return {
      predicateText: inlineCauseZh[1].replace(/^\s+/, ''),
      predicateSegIndex: predicateSegIdx,
      nextSegIndex: predicateSegIdx + 1,
      isClaimedAction: false,
      consumedUpToSegIndex: predicateSegIdx,
    }
  }
  const inlineCauseEn = withoutTogether.match(INLINE_NON_PLAYER_CAUSE_EN_RE)
  if (inlineCauseEn?.[1]) {
    return {
      predicateText: inlineCauseEn[1].replace(/^\s+/, ''),
      predicateSegIndex: predicateSegIdx,
      nextSegIndex: predicateSegIdx + 1,
      isClaimedAction: false,
      consumedUpToSegIndex: predicateSegIdx,
    }
  }

  if (CAUSE_PREFIX_RE.test(withoutTogether) || EN_CAUSE_PREFIX_RE.test(withoutTogether)) {
    const causeSeg = segments[predicateSegIdx + 1]
    const afterCauseSeg = segments[predicateSegIdx + 2]
    if (
      (causeSeg?.kind === 'player' || causeSeg?.kind === 'role') &&
      afterCauseSeg?.kind === 'text'
    ) {
      const causePlayerId =
        causeSeg.kind === 'player' ? causeSeg.player.id : undefined
      const tail = afterCauseSeg.value.replace(/^\s+/, '')
      if (tail.startsWith('而不会死亡')) {
        const causeLabel =
          causeSeg.kind === 'player' ? causeSeg.player.name : causeSeg.role.name
        return {
          predicateText: `因${causeLabel}${tail}`,
          predicateSegIndex: predicateSegIdx + 2,
          nextSegIndex: predicateSegIdx + 3,
          causePlayerId,
          isClaimedAction: false,
          consumedUpToSegIndex: predicateSegIdx + 1,
        }
      }
      const abilityTail = tail.match(ZH_ABILITY_TAIL_RE)
      if (abilityTail) {
        const unwrapped = tail.slice(abilityTail[0].length).replace(/^\s+/, '')
        const subSeg = segments[predicateSegIdx + 3]
        const afterSubSeg = segments[predicateSegIdx + 4]
        const isSubstituteDeath =
          unwrapped === '代替' &&
          subSeg?.kind === 'player' &&
          afterSubSeg?.kind === 'text' &&
          afterSubSeg.value.replace(/^\s+/, '').startsWith('死亡')
        return {
          predicateText: unwrapped,
          predicateSegIndex: predicateSegIdx + 2,
          nextSegIndex: predicateSegIdx + 3,
          causePlayerId,
          isClaimedAction: false,
          consumedUpToSegIndex: isSubstituteDeath
            ? predicateSegIdx + 3
            : predicateSegIdx + 1,
        }
      }
      if (ZH_ER_ACTION_TAIL_RE.test(tail)) {
        return {
          predicateText: tail.slice(1).replace(/^\s+/, ''),
          predicateSegIndex: predicateSegIdx + 2,
          nextSegIndex: predicateSegIdx + 3,
          causePlayerId,
          isClaimedAction: false,
          consumedUpToSegIndex: predicateSegIdx + 1,
        }
      }
      const enAbilityMatch = tail.match(/^(?:'s|’s)\s+(?:ability|power|effect)(?:,|\s)*(.*)$/i)
      if (enAbilityMatch) {
        const unwrapped = (enAbilityMatch[1] ?? '').replace(/^\s+/, '')
        const subSeg = segments[predicateSegIdx + 3]
        const afterSubSeg = segments[predicateSegIdx + 4]
        const isSubstituteDeath =
          /^died\s+(?:instead\s+of|in\s+place\s+of)\s*$/i.test(unwrapped) &&
          subSeg?.kind === 'player' &&
          (!afterSubSeg || afterSubSeg.kind === 'text')
        return {
          predicateText: unwrapped,
          predicateSegIndex: predicateSegIdx + 2,
          nextSegIndex: predicateSegIdx + 3,
          causePlayerId,
          isClaimedAction: false,
          consumedUpToSegIndex: isSubstituteDeath
            ? predicateSegIdx + 3
            : predicateSegIdx + 1,
        }
      }
    }
  }

  // Passive `被` + player/role + optional `的能力` + state/life verb: `A被B杀死了`, `A被B的能力杀死了`
  if (/^被\s*$/.test(withoutTogether)) {
    const causeSeg = segments[predicateSegIdx + 1]
    const afterCauseSeg = segments[predicateSegIdx + 2]
    if (
      (causeSeg?.kind === 'player' || causeSeg?.kind === 'role') &&
      afterCauseSeg?.kind === 'text'
    ) {
      const causePlayerId =
        causeSeg.kind === 'player' ? causeSeg.player.id : undefined
      const rawTail = afterCauseSeg.value.replace(/^\s+/, '')
      const stripped = rawTail.replace(PASSIVE_BEI_ABILITY_RE, '')
      if (PASSIVE_BEI_VERB_RE.test(stripped)) {
        return {
          predicateText: `被${stripped}`,
          predicateSegIndex: predicateSegIdx + 2,
          nextSegIndex: predicateSegIdx + 3,
          causePlayerId,
          isClaimedAction: false,
          consumedUpToSegIndex: predicateSegIdx + 1,
        }
      }
    }
  }

  // `A死于B的能力` / `A死于B`
  if (/^死于\s*$/.test(withoutTogether)) {
    const causeSeg = segments[predicateSegIdx + 1]
    const afterCauseSeg = segments[predicateSegIdx + 2]
    if (causeSeg?.kind === 'player' || causeSeg?.kind === 'role') {
      const causePlayerId =
        causeSeg.kind === 'player' ? causeSeg.player.id : undefined
      const tailText =
        afterCauseSeg?.kind === 'text' ? afterCauseSeg.value : ''
      return {
        predicateText: `死于${tailText}`,
        predicateSegIndex:
          afterCauseSeg?.kind === 'text' ? predicateSegIdx + 2 : predicateSegIdx + 1,
        nextSegIndex:
          afterCauseSeg?.kind === 'text' ? predicateSegIdx + 3 : predicateSegIdx + 2,
        causePlayerId,
        isClaimedAction: false,
        consumedUpToSegIndex: predicateSegIdx + 1,
      }
    }
  }

  if (withoutTogether === '代替') {
    const subSeg = segments[predicateSegIdx + 1]
    const afterSubSeg = segments[predicateSegIdx + 2]
    if (
      subSeg?.kind === 'player' &&
      afterSubSeg?.kind === 'text' &&
      afterSubSeg.value.replace(/^\s+/, '').startsWith('死亡')
    ) {
      return {
        predicateText: withoutTogether,
        predicateSegIndex: predicateSegIdx,
        nextSegIndex: predicateSegIdx + 1,
        isClaimedAction: false,
        consumedUpToSegIndex: predicateSegIdx + 1,
      }
    }
  }

  if (/^died\s+(?:instead\s+of|in\s+place\s+of)\s*$/i.test(withoutTogether)) {
    const subSeg = segments[predicateSegIdx + 1]
    if (subSeg?.kind === 'player') {
      return {
        predicateText: withoutTogether,
        predicateSegIndex: predicateSegIdx,
        nextSegIndex: predicateSegIdx + 1,
        isClaimedAction: false,
        consumedUpToSegIndex: predicateSegIdx + 1,
      }
    }
  }

  return {
    predicateText: withoutTogether,
    predicateSegIndex: predicateSegIdx,
    nextSegIndex: predicateSegIdx + 1,
    isClaimedAction: false,
    consumedUpToSegIndex: predicateSegIdx,
  }
}

/**
 * Check whether the player group starting at `startIdx` is inside a parenthesized
 * faction group header like `镇民们（@#p1、@#p2）...`.
 */
function isParenthesizedGroupAfterHeader(
  segments: readonly LogTextSegment[],
  startIdx: number,
  endPlayerIdx: number,
): boolean {
  if (startIdx <= 0) return false
  const prevSeg = segments[startIdx - 1]
  const nextSeg = segments[endPlayerIdx + 1]
  if (prevSeg?.kind !== 'text' || nextSeg?.kind !== 'text') return false
  const nextTrimmed = nextSeg.value.replace(/^\s+/, '')
  if (!nextTrimmed.startsWith('）') && !nextTrimmed.startsWith(')')) {
    return false
  }
  const prevText = prevSeg.value
  return PLAYER_GROUP_LABELS.some(
    (label) =>
      prevText.endsWith(`${label}（`) || prevText.endsWith(`${label}(`),
  )
}

const CLAIM_SENTENCE_END_RE = /[。；;！!？?\n]|\.(?=\s|$)/
const STANDALONE_CLAIMED_PREFIX_RE =
  /(?:【声称】|\[Claimed\]|【代报】|\[Proxy\])/

/**
 * Resolve all normalized actor clauses from parsed log segments:
 * - Single player (`@#p1...`)
 * - Multi-player list (`@#p1、@#p2一起...`)
 * - Parenthesized faction groups (`镇民们（@#p1、@#p2）...`)
 * - Plain group labels (`全体玩家...`, `善良玩家...`, `邪恶玩家...`, etc.)
 * - Unwraps `一起` / `共同` and `因@#pX的能力(而)` without letting the cause player act as the subject
 * - Flags `【声称】` / `【代报】` clauses with `isClaimedAction: true` and isolates all mentions until sentence end
 */
export function resolveSubjectClauses(
  segments: readonly LogTextSegment[],
  roles: readonly RoleDef[],
  players: readonly PlayerWithAlignment[],
): ResolvedSubjectClause[] {
  const results: ResolvedSubjectClause[] = []
  let skipPlayerIndex = -1
  let inClaimedSentence = false

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!

    if (seg.kind === 'player') {
      if (inClaimedSentence) continue
      if (i <= skipPlayerIndex) continue
      if (continuesIntoAnotherPlayer(segments, i)) continue

      const nextSeg = segments[i + 1]
      if (nextSeg?.kind !== 'text') continue

      const { playerIds, startIdx } = collectPlayerGroupRange(segments, i)
      if (playerIds.length === 0) continue

      let rawPredicate = nextSeg.value.replace(/^\s+/, '')
      if (isParenthesizedGroupAfterHeader(segments, startIdx, i)) {
        rawPredicate = rawPredicate.slice(1)
      }
      if (!rawPredicate.trim()) continue

      const unwrapped = unwrapCauseAndPrefix(segments, rawPredicate, i + 1)
      if (unwrapped.consumedUpToSegIndex > skipPlayerIndex) {
        skipPlayerIndex = unwrapped.consumedUpToSegIndex
      }
      if (unwrapped.isClaimedAction) {
        inClaimedSentence = true
      }
      results.push({
        playerIds,
        predicateText: unwrapped.predicateText,
        predicateSegIndex: unwrapped.predicateSegIndex,
        nextSegIndex: unwrapped.nextSegIndex,
        causePlayerId: unwrapped.causePlayerId,
        isClaimedAction: unwrapped.isClaimedAction,
        consumedUpToSegIndex: unwrapped.consumedUpToSegIndex,
      })
      continue
    }

    if (seg.kind === 'text') {
      const textVal = seg.value
      let scanPos = 0
      if (inClaimedSentence) {
        const endMatch = CLAIM_SENTENCE_END_RE.exec(textVal)
        if (!endMatch) {
          continue
        }
        scanPos = endMatch.index + endMatch[0].length
        inClaimedSentence = false
      }
      while (scanPos < textVal.length) {
        const tailFromScan = textVal.slice(scanPos)
        const claimedTagMatch = STANDALONE_CLAIMED_PREFIX_RE.exec(tailFromScan)
        const claimedTagAbsIdx = claimedTagMatch
          ? scanPos + claimedTagMatch.index
          : -1

        let bestIdx = -1
        let bestLabel: PlayerGroupLabel | null = null
        for (const label of PLAYER_GROUP_LABELS) {
          const hit = textVal.indexOf(label, scanPos)
          if (hit === -1) continue
          const before = textVal.slice(0, hit)
          if (!CLAUSE_BOUNDARY_BEFORE_RE.test(before)) continue
          const after = textVal.slice(hit + label.length)
          // Skip parenthesized headers followed by player segments (`镇民们（@#p1）` is handled via Case A).
          if (
            (after.startsWith('（') || after.startsWith('(')) &&
            segments[i + 1]?.kind === 'player'
          ) {
            continue
          }
          if (bestIdx === -1 || hit < bestIdx) {
            bestIdx = hit
            bestLabel = label
          }
        }

        if (
          claimedTagAbsIdx !== -1 &&
          (bestIdx === -1 || claimedTagAbsIdx < bestIdx)
        ) {
          const beforeTag = textVal.slice(0, claimedTagAbsIdx)
          if (CLAUSE_BOUNDARY_BEFORE_RE.test(beforeTag)) {
            const afterTagStart = claimedTagAbsIdx + claimedTagMatch![0].length
            const endAfterTag = CLAIM_SENTENCE_END_RE.exec(
              textVal.slice(afterTagStart),
            )
            if (!endAfterTag) {
              inClaimedSentence = true
              break
            }
            scanPos = afterTagStart + endAfterTag.index + endAfterTag[0].length
            continue
          }
        }

        if (bestIdx === -1 || !bestLabel) break

        const memberIds = resolveGroupLabelMemberIds(bestLabel, players, roles)
        const afterRaw = textVal.slice(bestIdx + bestLabel.length)
        const nextBreak = afterRaw.search(/[。；;！!？?\n]/)
        const clauseTail =
          nextBreak === -1 ? afterRaw : afterRaw.slice(0, nextBreak)

        if (memberIds.length > 0 && clauseTail.trim().length > 0) {
          const unwrapped = unwrapCauseAndPrefix(segments, clauseTail, i)
          if (unwrapped.consumedUpToSegIndex > skipPlayerIndex) {
            skipPlayerIndex = unwrapped.consumedUpToSegIndex
          }
          results.push({
            playerIds: memberIds,
            predicateText: unwrapped.predicateText,
            predicateSegIndex: unwrapped.predicateSegIndex,
            nextSegIndex: unwrapped.nextSegIndex,
            causePlayerId: unwrapped.causePlayerId,
            isClaimedAction: unwrapped.isClaimedAction,
            consumedUpToSegIndex: unwrapped.consumedUpToSegIndex,
          })
        }

        scanPos = bestIdx + bestLabel.length
      }
    }
  }

  return results
}
