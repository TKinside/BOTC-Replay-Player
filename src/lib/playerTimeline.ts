import type { Match, RoleDef } from '@/domain'
import { getCurrentLocale, type AppLocale } from '@/i18n'
import {
  customAlignmentName,
  defaultAlignmentForFaction,
  normalizeCustomAlignmentLabel,
  parseLogText,
  stripTextColorMarkup,
  type GainedAbility,
  type PlayerAlignment,
  type PlayerWithAlignment,
} from './customTextCompose'
import {
  CLAIM_PREFIX_TAG,
  CLAIM_PREFIX_TAG_EN,
  collectPlayerGroupRange,
  isClaimedClauseText,
  PLAYER_GROUP_LABELS,
  resolveGroupLabelMemberIds,
  resolveSubjectClauses,
} from './logSubjectParse'
import { getRoleMentionSearchNames, localizeRoleName } from './roleLocalization'

export type ClaimedRole = {
  roleId: string
  roleName: string
}

export type EffectivePlayer = PlayerWithAlignment & {
  claimedRoles?: ClaimedRole[]
  /** True while the player's own native role ability is disabled (cleared by restore or role change). */
  lostOwnAbility?: boolean
}

export type PlayerStateChange = {
  playerId: string
  roleId?: string
  cognitiveOverrideRoleId?: string
  alignment?: PlayerAlignment
  gainedAbility?: GainedAbility
  lostAbility?: GainedAbility
  lostAllGainedAbilities?: boolean
  ownAbilityState?: 'lost' | 'restored'
  claimedRole?: ClaimedRole
}

export type GainedAbilityDisplayTag = {
  key: string
  label: string
  role?: RoleDef
}

export function gainedAbilityKey(ability: GainedAbility): string {
  return ability.kind === 'role' ? `role:${ability.roleId}` : 'custom'
}

/**
 * Resolve chronological gained abilities into deduplicated display tags
 * (`投毒者`, `自定义能力`, etc.) for logs, export preview, and Canvas PNG.
 */
export function resolveGainedAbilityTags(
  gainedAbilities: readonly GainedAbility[] | undefined,
  roles: readonly RoleDef[],
  locale?: AppLocale,
): GainedAbilityDisplayTag[] {
  if (!gainedAbilities || gainedAbilities.length === 0) return []
  const roleById = new Map(roles.map((r) => [r.id, r]))
  const seen = new Set<string>()
  const tags: GainedAbilityDisplayTag[] = []
  for (const item of gainedAbilities) {
    const key = gainedAbilityKey(item)
    if (seen.has(key)) continue
    seen.add(key)
    if (item.kind === 'role') {
      const role = roleById.get(item.roleId)
      tags.push({
        key,
        label: role ? localizeRoleName(role, locale) : item.roleName,
        role,
      })
    } else {
      tags.push({
        key,
        label:
          (locale ?? getCurrentLocale()) === 'en'
            ? 'Custom ability'
            : '自定义能力',
      })
    }
  }
  return tags
}

/**
 * Curated CSS variable palette for custom alignments, kept distinct from
 * good (`--good`, blue) and evil (`--evil`, red) in both dark & light themes.
 */
export const CUSTOM_ALIGNMENT_COLOR_VARS: readonly string[] = [
  'var(--align-custom-1)',
  'var(--align-custom-2)',
  'var(--align-custom-3)',
  'var(--align-custom-4)',
  'var(--align-custom-5)',
  'var(--align-custom-6)',
  'var(--align-custom-7)',
  'var(--align-custom-8)',
]

/**
 * Deterministic fallback color when a match uses more than 8 custom alignments.
 * Avoids blue (~195-245deg) and red (~345-20deg) hue bands.
 */
function fallbackUnusedCustomColor(extraIndex: number): string {
  const safeBands: [number, number][] = [
    [25, 190],
    [250, 340],
  ]
  const totalSpan = safeBands.reduce((acc, [a, b]) => acc + (b - a), 0)
  // Golden-ratio progression spreads hues evenly across safe bands.
  const pos = ((extraIndex * 137.508) % totalSpan + totalSpan) % totalSpan
  let acc = 0
  let hue = 120
  for (const [start, end] of safeBands) {
    const span = end - start
    if (pos < acc + span) {
      hue = Math.round(start + (pos - acc))
      break
    }
    acc += span
  }
  return `hsl(${hue} 62% 44%)`
}

/**
 * Resolve or allocate a unique unused color for a custom alignment name
 * within a match's `customAlignmentColors` registry.
 */
export function resolveCustomAlignmentColor(
  label: string,
  colorMap: Map<string, string>,
): string {
  const normalized = normalizeCustomAlignmentLabel(label)
  const existing = colorMap.get(normalized)
  if (existing) return existing
  const index = colorMap.size
  const color =
    index < CUSTOM_ALIGNMENT_COLOR_VARS.length
      ? CUSTOM_ALIGNMENT_COLOR_VARS[index]
      : fallbackUnusedCustomColor(index - CUSTOM_ALIGNMENT_COLOR_VARS.length)
  colorMap.set(normalized, color)
  return color
}

/** Preview the color a custom alignment name will get without mutating the map. */
export function previewCustomAlignmentColor(
  label: string,
  existingColors: ReadonlyMap<string, string>,
): string {
  const normalized = normalizeCustomAlignmentLabel(label)
  if (!normalized) return CUSTOM_ALIGNMENT_COLOR_VARS[0]
  const lower = normalized.toLowerCase()
  if (normalized === '善良阵营' || lower === 'good' || lower === 'good team') {
    return 'var(--good)'
  }
  if (normalized === '邪恶阵营' || lower === 'evil' || lower === 'evil team') {
    return 'var(--evil)'
  }
  const existing = existingColors.get(normalized)
  if (existing) return existing
  const index = existingColors.size
  return index < CUSTOM_ALIGNMENT_COLOR_VARS.length
    ? CUSTOM_ALIGNMENT_COLOR_VARS[index]
    : fallbackUnusedCustomColor(index - CUSTOM_ALIGNMENT_COLOR_VARS.length)
}

export type PlayerTimeline = {
  /** Initial player states derived from round-table assignments + default alignments. */
  initialPlayers: EffectivePlayer[]
  /** Effective player state snapshot immediately BEFORE each event renders. */
  playersBeforeEvent: Map<string, EffectivePlayer[]>
  /** Effective player state snapshot at the end of each phase (for composer preview). */
  playersAfterPhase: Map<string, EffectivePlayer[]>
  /** Effective player state snapshot after all events in the match. */
  latestPlayers: EffectivePlayer[]
  /** Unique assigned color for each custom alignment encountered in this match. */
  customAlignmentColors: Map<string, string>
}

const CHANGE_PREFIX = '现在是'
const ZH_INLINE_CHANGE_PREFIX_RE =
  /^(?:现在是|变成了?|变为了?|变回了?|转变为?|转为|成为了?|改成了?)\s*/
const ZH_HAS_ANY_CHANGE_RE =
  /(?:现在是|变成了?|变为了?|变回了?|转变为?|转为|成为了?|改成了?)/
const GAIN_PREFIX = '获得了'
const EN_GAIN_PREFIX_RE = /\bgained\s+(?:the\s+|a\s+)?/i
const LOSE_PREFIX = '失去了'
const EN_LOSE_PREFIX_RE = /\blost\s+(?:the\s+|a\s+)?/i
const LOSE_ALL_GAINED_RE =
  /^(?:失去了?(?:所有|全部)额外(?:的)?能力|lost\s+all\s+(?:gained|extra)\s+abilities\b)/i
const LOSE_OWN_ABILITY_RE =
  /^(?:失去了?自身(?:的)?能力|得知了?被.+?选中并失去(?:了)?能力|lost\s+(?:their\s+|his\s+|her\s+)?own\s+ability\b|learned\s+they\s+were\s+chosen\s+by\s+.+?\s+and\s+lost\s+their\s+ability\b)/i
const RESTORE_OWN_ABILITY_RE =
  /^(?:(?:恢复|重新获得)了?自身(?:的)?能力|(?:regained|restored)\s+(?:their\s+|his\s+|her\s+)?own\s+ability\b)/i
const CLAIM_SELF_PREFIX = '声称自己是'
const EN_CLAIM_SELF_PREFIX_RE = /^(?:claimed\s+to\s+be|claimed\s+role|claimed)\s+/i
const SENTENCE_BREAK_RE = /[。，,；;！？!?\n]/
const HARD_SENTENCE_BREAK_RE = /[。；;！？!?\n]/

export const LOSE_ALL_GAINED_TEST_RE =
  /失去了?(?:所有|全部)额外(?:的)?能力|\blost\s+all\s+(?:gained|extra)\s+abilities\b/i
export const LOSE_OWN_ABILITY_TEST_RE =
  /失去了?自身(?:的)?能力|得知了?被.+?选中并失去(?:了)?能力|\blost\s+(?:their\s+|his\s+|her\s+)?own\s+ability\b|\blearned\s+they\s+were\s+chosen\s+by\s+.+?\s+and\s+lost\s+their\s+ability\b/i
export const RESTORE_OWN_ABILITY_TEST_RE =
  /(?:恢复|重新获得)了?自身(?:的)?能力|\b(?:regained|restored)\s+(?:their\s+|his\s+|her\s+)?own\s+ability\b/i

/** Detect Preacher-style multi-segment clause: `@#pA得知了被@#pB选中并失去能力`. */
export function isPreacherLoseOwnAbilityClause(
  predicateText: string,
  nextSegIndex: number,
  segments: ReturnType<typeof parseLogText>,
): boolean {
  const head = predicateText.replace(/^\s+/, '')
  const nextSeg = segments[nextSegIndex]
  const afterPlayerSeg = segments[nextSegIndex + 1]
  if (nextSeg?.kind !== 'player' || afterPlayerSeg?.kind !== 'text') {
    return false
  }
  const tail = afterPlayerSeg.value.replace(/^\s+/, '')
  if (/^得知了?被\s*$/.test(head) && /^选中并失去(?:了)?能力/.test(tail)) {
    return true
  }
  if (
    /^learned\s+they\s+were\s+chosen\s+by\s*$/i.test(head) &&
    /^and\s+lost\s+their\s+ability\b/i.test(tail)
  ) {
    return true
  }
  return false
}

function alignmentFromCustomLabel(raw: string): PlayerAlignment | undefined {
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  const lower = trimmed.toLowerCase()
  if (lower === 'good' || lower === 'good team' || trimmed === '善良阵营') {
    return 'good'
  }
  if (lower === 'evil' || lower === 'evil team' || trimmed === '邪恶阵营') {
    return 'evil'
  }
  const normalized = normalizeCustomAlignmentLabel(trimmed)
  if (!normalized) return undefined
  if (normalized === '善良阵营') return 'good'
  if (normalized === '邪恶阵营') return 'evil'
  return `custom:${normalized}`
}

function buildRoleSearchIndex(
  roles: readonly RoleDef[],
): Array<{ name: string; role: RoleDef }> {
  const entries: Array<{ name: string; role: RoleDef }> = []
  const seen = new Set<string>()
  for (const role of roles) {
    for (const candidate of getRoleMentionSearchNames(role)) {
      const trimmed = candidate.trim()
      if (!trimmed) continue
      const key = `${role.id}::${trimmed}`
      if (seen.has(key)) continue
      seen.add(key)
      entries.push({ name: trimmed, role })
    }
  }
  entries.sort((a, b) => b.name.length - a.name.length)
  return entries
}

function matchLeadingRole(
  text: string,
  roleEntries: readonly { name: string; role: RoleDef }[],
): { role: RoleDef; matchedLength: number } | undefined {
  const trimmed = text.replace(/^\s+/, '')
  if (!trimmed) return undefined
  for (const entry of roleEntries) {
    if (/[A-Za-z]/.test(entry.name)) {
      if (
        trimmed.slice(0, entry.name.length).toLowerCase() ===
          entry.name.toLowerCase() &&
        !/[A-Za-z0-9]/.test(trimmed[entry.name.length] ?? '')
      ) {
        return { role: entry.role, matchedLength: entry.name.length }
      }
    } else if (trimmed.startsWith(entry.name)) {
      return { role: entry.role, matchedLength: entry.name.length }
    }
  }
  return undefined
}

type ParsedRoleChangeResult = Omit<PlayerStateChange, 'playerId'> & {
  /** Whether the parsed role came from the immediately following `role` segment (vs plain text). */
  usedNextRoleSegment?: boolean
  /** Trailing text inside the same text segment right after a plain-text role match. */
  remainingText?: string
}

const PERCEIVED_CLAUSE_RE =
  /^(?:[（(]\s*以为自己是\s*|[（(]\s*(?:thinks?|believes?)\s+(?:they\s+are|s?he\s+is)\s+)/i

function parseChangeAfterPrefix(
  afterRaw: string,
  nextSegmentRole: RoleDef | undefined,
  roleEntries: readonly { name: string; role: RoleDef }[],
): ParsedRoleChangeResult | null {
  const after = afterRaw.replace(/^\s+/, '')

  // Case 1: `@#p1现在是@沉思者。` or `@#p1 became @Washerwoman.`
  if (after.length === 0 && nextSegmentRole) {
    return { roleId: nextSegmentRole.id, usedNextRoleSegment: true }
  }

  // Case 2: `现在是善良阵营的@角色` / `变成邪恶的@角色` / `转为好人的@角色`
  const zhAlignDeMatch = after.match(
    /^(善良阵营|善良|好人阵营|好人|邪恶阵营|邪恶|坏人阵营|坏人)的/,
  )
  if (zhAlignDeMatch) {
    const label = zhAlignDeMatch[1]!
    const alignment: PlayerAlignment =
      label.startsWith('善良') || label.startsWith('好人') ? 'good' : 'evil'
    const rest = after.slice(zhAlignDeMatch[0].length)
    if (rest.trim().length === 0 && nextSegmentRole) {
      return { roleId: nextSegmentRole.id, alignment, usedNextRoleSegment: true }
    }
    const plainHit = matchLeadingRole(rest, roleEntries)
    if (plainHit) {
      const restTrimmed = rest.replace(/^\s+/, '')
      return {
        roleId: plainHit.role.id,
        alignment,
        remainingText: restTrimmed.slice(plainHit.matchedLength),
      }
    }
    return { alignment }
  }

  // English alignment + optional role: `Good @Role` / `Evil`
  const enAlignMatch = after.match(
    /^(good(?:\s+team)?|evil(?:\s+team)?)(?:(?:\s+and\s+(?:is\s+now|became)\s*|\s+)(.*))?$/i,
  )
  if (enAlignMatch) {
    const alignment: PlayerAlignment = enAlignMatch[1]!.toLowerCase().startsWith('good')
      ? 'good'
      : 'evil'
    const rest = (enAlignMatch[2] ?? '').replace(/^\s+/, '')
    if (!rest && nextSegmentRole) {
      return { roleId: nextSegmentRole.id, alignment, usedNextRoleSegment: true }
    }
    if (rest) {
      const plainHit = matchLeadingRole(rest, roleEntries)
      if (plainHit) {
        return {
          roleId: plainHit.role.id,
          alignment,
          remainingText: rest.slice(plainHit.matchedLength),
        }
      }
    }
    return { alignment }
  }

  // Case 3: `现在是善良阵营` / `转为邪恶` / `变回了善良`
  if (/^(?:善良阵营|善良|好人阵营|好人)(?:$|[\s，,。；;！!？?(（])/.test(after)) {
    return { alignment: 'good' }
  }
  if (/^(?:邪恶阵营|邪恶|坏人阵营|坏人)(?:$|[\s，,。；;！!？?(（])/.test(after)) {
    return { alignment: 'evil' }
  }

  // Case 4: Custom alignment + `@角色` (e.g. `现在是中立阵营的@酒鬼` or `custom ...`)
  if (nextSegmentRole && after.endsWith('的')) {
    const prefix = after.slice(0, -1).trim()
    if (prefix.length > 0 && !SENTENCE_BREAK_RE.test(prefix)) {
      const alignment = alignmentFromCustomLabel(prefix)
      return { roleId: nextSegmentRole.id, alignment, usedNextRoleSegment: true }
    }
  }

  // Case 5: Plain role name without `@` (e.g. `现在是沉思者。` or `became Imp.`)
  const directHit = matchLeadingRole(after, roleEntries)
  if (directHit) {
    return {
      roleId: directHit.role.id,
      remainingText: after.slice(directHit.matchedLength),
    }
  }

  // Case 6: Custom alignment + plain role name (e.g. `现在是中立阵营的酒鬼。`)
  const deIndex = after.indexOf('的')
  if (deIndex > 0) {
    const prefix = after.slice(0, deIndex).trim()
    if (prefix.length > 0 && !SENTENCE_BREAK_RE.test(prefix)) {
      const restAfterDe = after.slice(deIndex + 1)
      const hitAfterDe = matchLeadingRole(restAfterDe, roleEntries)
      if (hitAfterDe) {
        const restTrimmed = restAfterDe.replace(/^\s+/, '')
        return {
          roleId: hitAfterDe.role.id,
          alignment: alignmentFromCustomLabel(prefix),
          remainingText: restTrimmed.slice(hitAfterDe.matchedLength),
        }
      }
    }
  }

  // Case 7: Custom alignment only (e.g. `现在是中立阵营。` or `Custom Cult team.`)
  const customOnly = after.match(/^([^。，,；;！？!?\n]+?(?:阵营|\b(?:team|faction)))/i)
  if (customOnly?.[1]) {
    const alignment = alignmentFromCustomLabel(customOnly[1])
    if (alignment) return { alignment }
  }

  return null
}

function resolvePerceivedRoleFromFollowing(
  trailingText: string,
  followingSegment: ReturnType<typeof parseLogText>[number] | undefined,
  roleEntries: readonly { name: string; role: RoleDef }[],
): RoleDef | undefined {
  const match = trailingText.match(PERCEIVED_CLAUSE_RE)
  if (!match) return undefined
  const afterLead = trailingText.slice(match[0].length)
  if (afterLead.trim().length === 0 && followingSegment?.kind === 'role') {
    return followingSegment.role
  }
  return matchLeadingRole(afterLead, roleEntries)?.role
}

function parseGainedAbilityAt(
  segments: ReturnType<typeof parseLogText>,
  segIdx: number,
  afterGainRaw: string,
  roleEntries: readonly { name: string; role: RoleDef }[],
): GainedAbility | null {
  const after = afterGainRaw.replace(/^\s+/, '')

  // Case 1: `获得了@角色的能力` / `获得了@角色能力` / `gained the @Role ability`
  if (after.length === 0) {
    const nextSeg = segments[segIdx + 1]
    if (nextSeg?.kind === 'role') {
      const afterRoleSeg = segments[segIdx + 2]
      const afterRoleText =
        afterRoleSeg?.kind === 'text' ? afterRoleSeg.value.replace(/^\s+/, '') : ''
      if (
        afterRoleText.startsWith('的能力') ||
        afterRoleText.startsWith('能力') ||
        /^(?:(?:'s|’s)\s+)?ability\b/i.test(afterRoleText)
      ) {
        return {
          kind: 'role',
          roleId: nextSeg.role.id,
          roleName: nextSeg.role.name,
        }
      }
      return null
    }
  }

  // Gather the full clause up to the next clause/sentence punctuation across segments.
  let clause = ''
  let hitBreak = false
  const appendUpToBreak = (raw: string) => {
    const match = raw.match(SENTENCE_BREAK_RE)
    if (match && match.index !== undefined) {
      clause += raw.slice(0, match.index)
      hitBreak = true
    } else {
      clause += raw
    }
  }

  appendUpToBreak(after)
  for (let j = segIdx + 1; !hitBreak && j < segments.length; j++) {
    const s = segments[j]!
    if (s.kind === 'text') {
      appendUpToBreak(s.value)
    } else if (s.kind === 'role') {
      clause += s.role.name
    } else {
      clause += s.player.name
    }
  }

  const trimmedClause = clause.trim().replace(/[.。!！?？]+$/, '').trim()
  if (
    !trimmedClause ||
    (!trimmedClause.endsWith('能力') &&
      !/\bability$/i.test(trimmedClause) &&
      !/^(?:the\s+|an?\s+)?ability\b/i.test(trimmedClause))
  ) {
    return null
  }

  // Plain-text script role name: `获得了投毒者的能力` or `gained Poisoner ability`
  if (trimmedClause.endsWith('的能力')) {
    const roleCandidate = trimmedClause.slice(0, -'的能力'.length).trim()
    if (roleCandidate.length > 0) {
      const exactEntry = roleEntries.find((e) => e.name === roleCandidate)
      if (exactEntry) {
        return {
          kind: 'role',
          roleId: exactEntry.role.id,
          roleName: exactEntry.role.name,
        }
      }
    }
  }
  const enAbilityMatch = trimmedClause.match(/^(?:the\s+)?(.+?)(?:'s|’s)?\s+ability$/i)
  if (enAbilityMatch?.[1]) {
    const candidate = enAbilityMatch[1].trim().toLowerCase()
    if (candidate && candidate !== 'custom' && candidate !== 'a custom') {
      const exactEntry = roleEntries.find(
        (e) => e.name.toLowerCase() === candidate,
      )
      if (exactEntry) {
        return {
          kind: 'role',
          roleId: exactEntry.role.id,
          roleName: exactEntry.role.name,
        }
      }
    }
  }

  return { kind: 'custom' }
}

function parseClaimedRoleAt(
  afterClaimRaw: string,
  nextSegmentRole: RoleDef | undefined,
  roleEntries: readonly { name: string; role: RoleDef }[],
): ClaimedRole | null {
  const after = afterClaimRaw.replace(/^\s+/, '')
  if (after.length === 0 && nextSegmentRole) {
    return {
      roleId: nextSegmentRole.id,
      roleName: nextSegmentRole.name,
    }
  }
  const hit = matchLeadingRole(after, roleEntries)
  if (hit) {
    return {
      roleId: hit.role.id,
      roleName: hit.role.name,
    }
  }
  return null
}

/**
 * Dynamically detect role / alignment changes, gained abilities, and claimed roles
 * from an event's log text. Supports single/multi-player, faction/camp groups,
 * cause attribution (`因@#pX的能力(而)...`), cognitive-override clauses, and
 * strict isolation of `【声称】` clauses so claimed actions never mutate real state.
 */
export function extractPlayerStateChanges(
  text: string,
  ctx: {
    roles: readonly RoleDef[]
    players: readonly EffectivePlayer[]
    fallbackActorPlayerId?: string
  },
): PlayerStateChange[] {
  const plainText = stripTextColorMarkup(text)
  const enInlineChangePrefixRe =
    /^(?:now\s+is|is\s+now|became(?:\s+a|\s+an)?|become(?:\s+a|\s+an)?|changed\s+role\s+to|turned\s+into|turned)\s+/i
  const enHasAnyChangeRe =
    /\b(?:now\s+is|is\s+now|became(?:\s+a|\s+an)?|become(?:\s+a|\s+an)?|changed\s+role\s+to|turned\s+into|turned)\s+/i

  const hasAnyRoleChange = Boolean(
    plainText &&
      (plainText.includes(CHANGE_PREFIX) ||
        ZH_HAS_ANY_CHANGE_RE.test(plainText) ||
        enHasAnyChangeRe.test(plainText)),
  )
  const hasGainAbility = Boolean(
    plainText &&
      (plainText.includes(GAIN_PREFIX) || EN_GAIN_PREFIX_RE.test(plainText)),
  )
  const hasLoseSpecificAbility = Boolean(
    plainText &&
      (plainText.includes(LOSE_PREFIX) || EN_LOSE_PREFIX_RE.test(plainText)),
  )
  const hasSpecialAbilityChange = Boolean(
    plainText &&
      (LOSE_ALL_GAINED_TEST_RE.test(plainText) ||
        LOSE_OWN_ABILITY_TEST_RE.test(plainText) ||
        /得知了?被/.test(plainText) ||
        /learned\s+they\s+were\s+chosen\s+by\b/i.test(plainText) ||
        RESTORE_OWN_ABILITY_TEST_RE.test(plainText)),
  )
  const hasClaimRole = Boolean(
    plainText &&
      (plainText.includes(CLAIM_SELF_PREFIX) ||
        /\bclaimed\b/i.test(plainText)),
  )
  if (
    !hasAnyRoleChange &&
    !hasGainAbility &&
    !hasLoseSpecificAbility &&
    !hasSpecialAbilityChange &&
    !hasClaimRole
  ) {
    return []
  }

  const roleEntries = buildRoleSearchIndex(ctx.roles)

  const segments = parseLogText(plainText, ctx)
  const changes: PlayerStateChange[] = []
  const clauses =
    hasAnyRoleChange || hasClaimRole || hasSpecialAbilityChange
      ? resolveSubjectClauses(segments, ctx.roles, ctx.players)
      : []

  // 1. Role / alignment changes (`现在是...` or `became ...` / `turned ...`), skipping `【声称】`/`[Claimed]`
  if (hasAnyRoleChange) {
    for (const clause of clauses) {
      if (clause.isClaimedAction) continue
      const trimmed = clause.predicateText.replace(/^\s+/, '')
      let afterPrefix: string | null = null
      const zhChangeMatch = trimmed.match(ZH_INLINE_CHANGE_PREFIX_RE)
      if (zhChangeMatch) {
        afterPrefix = trimmed.slice(zhChangeMatch[0].length)
      } else {
        const enMatch = trimmed.match(enInlineChangePrefixRe)
        if (enMatch) {
          afterPrefix = trimmed.slice(enMatch[0].length)
        }
      }
      if (afterPrefix === null) continue

      const afterNext = segments[clause.nextSegIndex]
      const nextRole = afterNext?.kind === 'role' ? afterNext.role : undefined

      const parsed = parseChangeAfterPrefix(
        afterPrefix,
        nextRole,
        roleEntries,
      )
      if (!parsed) continue

      let roleId = parsed.roleId
      let cognitiveOverrideRoleId: string | undefined

      if (roleId) {
        let perceived: RoleDef | undefined
        if (parsed.usedNextRoleSegment) {
          const trailingSeg = segments[clause.nextSegIndex + 1]
          if (trailingSeg?.kind === 'text') {
            perceived = resolvePerceivedRoleFromFollowing(
              trailingSeg.value.replace(/^\s+/, ''),
              segments[clause.nextSegIndex + 2],
              roleEntries,
            )
          }
        } else if (parsed.remainingText) {
          perceived = resolvePerceivedRoleFromFollowing(
            parsed.remainingText.replace(/^\s+/, ''),
            segments[clause.nextSegIndex],
            roleEntries,
          )
        }

        if (perceived && perceived.id !== roleId) {
          cognitiveOverrideRoleId = roleId
          roleId = perceived.id
        }
      }

      for (const pid of clause.playerIds) {
        changes.push({
          playerId: pid,
          roleId,
          cognitiveOverrideRoleId,
          alignment: parsed.alignment,
        })
      }
    }
  }

  // 2. Claimed roles (`声称自己是@角色` / `claimed @Role` / `claimed to be @Role`), ignoring `【声称】`/`[Claimed]`
  if (hasClaimRole) {
    for (const clause of clauses) {
      if (clause.isClaimedAction) continue
      const trimmed = clause.predicateText.replace(/^\s+/, '')
      let afterPrefix: string | null = null
      if (trimmed.startsWith(CLAIM_SELF_PREFIX)) {
        afterPrefix = trimmed.slice(CLAIM_SELF_PREFIX.length)
      } else {
        const enMatch = trimmed.match(EN_CLAIM_SELF_PREFIX_RE)
        if (enMatch) {
          afterPrefix = trimmed.slice(enMatch[0].length)
        }
      }
      if (afterPrefix === null) continue

      const afterNext = segments[clause.nextSegIndex]
      const nextRole = afterNext?.kind === 'role' ? afterNext.role : undefined
      const claimedRole = parseClaimedRoleAt(afterPrefix, nextRole, roleEntries)
      if (!claimedRole) continue

      for (const pid of clause.playerIds) {
        changes.push({
          playerId: pid,
          claimedRole,
        })
      }
    }
  }

  // 2b. Special ability loss / restore (all gained, own ability, Preacher, restore own)
  if (hasSpecialAbilityChange) {
    for (const clause of clauses) {
      if (clause.isClaimedAction) continue
      const trimmed = clause.predicateText.replace(/^\s+/, '')
      if (LOSE_ALL_GAINED_RE.test(trimmed)) {
        for (const pid of clause.playerIds) {
          changes.push({ playerId: pid, lostAllGainedAbilities: true })
        }
      } else if (
        LOSE_OWN_ABILITY_RE.test(trimmed) ||
        isPreacherLoseOwnAbilityClause(trimmed, clause.nextSegIndex, segments)
      ) {
        for (const pid of clause.playerIds) {
          changes.push({ playerId: pid, ownAbilityState: 'lost' })
        }
      } else if (RESTORE_OWN_ABILITY_RE.test(trimmed)) {
        for (const pid of clause.playerIds) {
          changes.push({ playerId: pid, ownAbilityState: 'restored' })
        }
      }
    }
  }

  // 3. Gained / lost specific abilities (`获得了/失去了@角色的能力`), supporting groups & `[Claimed]` isolation.
  if (hasGainAbility || hasLoseSpecificAbility) {
    const connectorRe = /^(?:[、和与及]|\s*(?:和|与|,|and|&)\s*)$/i
    let sentenceSubjectIds: string[] = []
    let afterClauseBreak = true
    let sentenceClaimed = false
    let skipCausePlayerSegIdx = -1

    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]!
      if (seg.kind === 'player') {
        if (i <= skipCausePlayerSegIdx) continue
        const nextSeg = segments[i + 1]
        const prevSeg = i > 0 ? segments[i - 1] : undefined
        const prevIsConnector =
          prevSeg?.kind === 'text' && connectorRe.test(prevSeg.value)

        if (!prevIsConnector && (afterClauseBreak || sentenceSubjectIds.length === 0)) {
          const isChainContinuation =
            nextSeg?.kind === 'text' &&
            segments[i + 2]?.kind === 'player' &&
            connectorRe.test(nextSeg.value)
          if (!isChainContinuation) {
            const { playerIds } = collectPlayerGroupRange(segments, i)
            sentenceSubjectIds = playerIds
            afterClauseBreak = false
          }
        } else if (prevIsConnector) {
          const isChainContinuation =
            nextSeg?.kind === 'text' &&
            segments[i + 2]?.kind === 'player' &&
            connectorRe.test(nextSeg.value)
          if (!isChainContinuation && (afterClauseBreak || sentenceSubjectIds.length <= 1)) {
            const { playerIds } = collectPlayerGroupRange(segments, i)
            sentenceSubjectIds = playerIds
            afterClauseBreak = false
          }
        }

        if (nextSeg?.kind === 'text') {
          const nextTrimmed = nextSeg.value.replace(/^\s+/, '')
          const afterCauseTextSeg = segments[i + 3]
          if (isClaimedClauseText(nextTrimmed)) {
            sentenceClaimed = true
          } else if (
            (nextTrimmed.replace(/^）|^\)/, '').trim() === '因' ||
              /^(?:due to|from)\s*$/i.test(
                nextTrimmed.replace(/^）|^\)/, '').trim(),
              )) &&
            segments[i + 2]?.kind === 'player' &&
            afterCauseTextSeg?.kind === 'text' &&
            (afterCauseTextSeg.value.replace(/^\s+/, '').startsWith('的能力') ||
              /^(?:'s|’s)\s+ability\b/i.test(
                afterCauseTextSeg.value.replace(/^\s+/, ''),
              ))
          ) {
            skipCausePlayerSegIdx = i + 2
          }
        }
        continue
      }
      if (seg.kind !== 'text') continue

      const val = seg.value
      for (const label of PLAYER_GROUP_LABELS) {
        if (val.includes(label)) {
          const nextIsParensPlayers =
            (val.includes(`${label}（`) || val.includes(`${label}(`)) &&
            segments[i + 1]?.kind === 'player'
          if (!nextIsParensPlayers) {
            const memberIds = resolveGroupLabelMemberIds(
              label,
              ctx.players,
              ctx.roles,
            )
            if (memberIds.length > 0 && (afterClauseBreak || sentenceSubjectIds.length === 0)) {
              sentenceSubjectIds = memberIds
              afterClauseBreak = false
            }
          }
        }
      }

      if (val.includes(CLAIM_PREFIX_TAG) || val.includes(CLAIM_PREFIX_TAG_EN)) {
        sentenceClaimed = true
      }

      const findNextVerbHit = (
        pos: number,
      ): { index: number; len: number; mode: 'gain' | 'lose' } | null => {
        const candidates: Array<{ index: number; len: number; mode: 'gain' | 'lose' }> = []
        if (hasGainAbility) {
          const zhIdx = val.indexOf(GAIN_PREFIX, pos)
          if (zhIdx !== -1) candidates.push({ index: zhIdx, len: GAIN_PREFIX.length, mode: 'gain' })
          const enMatch = EN_GAIN_PREFIX_RE.exec(val.slice(pos))
          if (enMatch) candidates.push({ index: pos + enMatch.index, len: enMatch[0].length, mode: 'gain' })
        }
        if (hasLoseSpecificAbility) {
          const zhIdx = val.indexOf(LOSE_PREFIX, pos)
          if (zhIdx !== -1) candidates.push({ index: zhIdx, len: LOSE_PREFIX.length, mode: 'lose' })
          const enMatch = EN_LOSE_PREFIX_RE.exec(val.slice(pos))
          if (enMatch) candidates.push({ index: pos + enMatch.index, len: enMatch[0].length, mode: 'lose' })
        }
        if (candidates.length === 0) return null
        candidates.sort((a, b) => a.index - b.index)
        return candidates[0]!
      }

      let searchPos = 0
      while (searchPos < val.length) {
        const hit = findNextVerbHit(searchPos)
        if (!hit) break

        const beforeHit = val.slice(0, hit.index)
        const hardBreakBefore = beforeHit.search(/[。；;！？!?\n][^。；;！？!?\n]*$/)
        const localBefore =
          hardBreakBefore === -1 ? beforeHit : beforeHit.slice(hardBreakBefore + 1)

        if (
          !sentenceClaimed &&
          !localBefore.includes(CLAIM_PREFIX_TAG) &&
          !localBefore.includes(CLAIM_PREFIX_TAG_EN)
        ) {
          const prevSeg = i > 0 ? segments[i - 1] : undefined
          let subjectIds: string[] = []
          if (beforeHit.trim().length === 0 && prevSeg?.kind === 'player') {
            subjectIds = collectPlayerGroupRange(segments, i - 1).playerIds
          } else if (!HARD_SENTENCE_BREAK_RE.test(beforeHit)) {
            subjectIds =
              sentenceSubjectIds.length > 0
                ? sentenceSubjectIds
                : ctx.fallbackActorPlayerId
                  ? [ctx.fallbackActorPlayerId]
                  : []
          } else if (ctx.fallbackActorPlayerId) {
            subjectIds = [ctx.fallbackActorPlayerId]
          }

          if (subjectIds.length > 0) {
            const afterVerb = val.slice(hit.index + hit.len)
            const fullPhrase = val.slice(hit.index)
            const isSpecialLose =
              hit.mode === 'lose' &&
              (LOSE_ALL_GAINED_RE.test(fullPhrase) || LOSE_OWN_ABILITY_RE.test(fullPhrase))
            if (!isSpecialLose) {
              const ability = parseGainedAbilityAt(
                segments,
                i,
                afterVerb,
                roleEntries,
              )
              if (ability) {
                for (const sid of subjectIds) {
                  changes.push(
                    hit.mode === 'gain'
                      ? { playerId: sid, gainedAbility: ability }
                      : { playerId: sid, lostAbility: ability },
                  )
                }
              }
            }
          }
        }

        searchPos = hit.index + hit.len
      }

      if (HARD_SENTENCE_BREAK_RE.test(val)) {
        sentenceSubjectIds = []
        sentenceClaimed = false
        afterClauseBreak = true
      } else if (SENTENCE_BREAK_RE.test(val)) {
        afterClauseBreak = true
      }
    }
  }

  return changes
}

export function applyPlayerStateChanges(
  players: readonly EffectivePlayer[],
  changes: readonly PlayerStateChange[],
  roleById: ReadonlyMap<string, RoleDef>,
  customAlignmentColors?: Map<string, string>,
): EffectivePlayer[] {
  if (changes.length === 0) return players.slice()

  const colorMap = customAlignmentColors ?? new Map<string, string>()
  const next = players.map((p) => ({ ...p }))
  const byId = new Map(next.map((p) => [p.id, p]))

  const applyAlignment = (
    target: EffectivePlayer,
    alignment: PlayerAlignment,
  ) => {
    target.alignment = alignment
    const customLabel = customAlignmentName(alignment)
    if (customLabel) {
      target.alignmentColor = resolveCustomAlignmentColor(customLabel, colorMap)
    } else {
      target.alignmentColor = undefined
    }
  }

  for (const change of changes) {
    const target = byId.get(change.playerId)
    if (!target) continue

    if (change.roleId !== undefined) {
      target.roleId = change.roleId
      target.cognitiveOverrideRoleId = change.cognitiveOverrideRoleId
      // Changing roles grants a fresh ability, so native ability-loss clears automatically
      // while explicitly gained extra abilities are preserved until removed.
      target.lostOwnAbility = undefined
      if (change.alignment !== undefined) {
        applyAlignment(target, change.alignment)
      } else if (target.alignment === undefined) {
        // When an unassigned/neutral player gains a role, adopt the true role's default alignment.
        const trueRoleId = change.cognitiveOverrideRoleId ?? change.roleId
        const fallback = defaultAlignmentForFaction(
          roleById.get(trueRoleId)?.faction,
        )
        if (fallback) applyAlignment(target, fallback)
      }
    } else if (change.alignment !== undefined) {
      applyAlignment(target, change.alignment)
    }

    if (change.lostAllGainedAbilities) {
      target.gainedAbilities = undefined
    } else if (change.lostAbility) {
      const existing = target.gainedAbilities ?? []
      const removeKey = gainedAbilityKey(change.lostAbility)
      const filtered = existing.filter(
        (item) => gainedAbilityKey(item) !== removeKey,
      )
      target.gainedAbilities = filtered.length > 0 ? filtered : undefined
    }

    if (change.gainedAbility) {
      const existing = target.gainedAbilities ?? []
      const newKey = gainedAbilityKey(change.gainedAbility)
      if (!existing.some((item) => gainedAbilityKey(item) === newKey)) {
        target.gainedAbilities = [...existing, change.gainedAbility]
      }
    }

    if (change.ownAbilityState === 'lost') {
      target.lostOwnAbility = true
    } else if (change.ownAbilityState === 'restored') {
      target.lostOwnAbility = undefined
    }

    if (change.claimedRole) {
      const existing = target.claimedRoles ?? []
      const filtered = existing.filter(
        (item) => item.roleId !== change.claimedRole!.roleId,
      )
      target.claimedRoles = [...filtered, change.claimedRole]
    }
  }

  return next
}

/**
 * Derive chronological player snapshots across all phases and events in a match.
 *
 * Each event renders with the snapshot immediately BEFORE that event runs
 * (so `C(码头工人)现在是沉思者。` displays `码头工人`, and all subsequent events
 * display `沉思者`). Reordering or deleting events automatically recalculates
 * all downstream roles, alignments, and assigned custom alignment colors.
 */
export function derivePlayerTimeline(match: Match): PlayerTimeline {
  const roleById = new Map(match.script.roles.map((r) => [r.id, r]))
  const customAlignmentColors = new Map<string, string>()

  const initialPlayers: EffectivePlayer[] = match.players.map((p) => {
    const overrideRole = p.cognitiveOverrideRoleId
      ? roleById.get(p.cognitiveOverrideRoleId)
      : undefined
    const role = p.roleId ? roleById.get(p.roleId) : undefined
    const trueRole = overrideRole ?? role
    return {
      ...p,
      alignment: defaultAlignmentForFaction(trueRole?.faction),
    }
  })

  const playersBeforeEvent = new Map<string, EffectivePlayer[]>()
  const playersAfterPhase = new Map<string, EffectivePlayer[]>()

  let current = initialPlayers
  const seenEventIds = new Set<string>()

  const processEvent = (event: Match['events'][number]) => {
    playersBeforeEvent.set(event.id, current)
    if (event.text) {
      const changes = extractPlayerStateChanges(event.text, {
        roles: match.script.roles,
        players: current,
        fallbackActorPlayerId: event.actorPlayerIds?.[0],
      })
      if (changes.length > 0) {
        current = applyPlayerStateChanges(
          current,
          changes,
          roleById,
          customAlignmentColors,
        )
      }
    }
  }

  for (const phase of match.phases) {
    const phaseEvents = match.events.filter((e) => e.phaseId === phase.id)
    for (const event of phaseEvents) {
      seenEventIds.add(event.id)
      processEvent(event)
    }
    playersAfterPhase.set(phase.id, current)
  }

  // Defensive fallback for any events whose phaseId is not in match.phases.
  for (const event of match.events) {
    if (seenEventIds.has(event.id)) continue
    processEvent(event)
  }

  return {
    initialPlayers,
    playersBeforeEvent,
    playersAfterPhase,
    latestPlayers: current,
    customAlignmentColors,
  }
}
