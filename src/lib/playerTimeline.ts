import type { Match, RoleDef } from '@/domain'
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

export type EffectivePlayer = PlayerWithAlignment

export type PlayerStateChange = {
  playerId: string
  roleId?: string
  cognitiveOverrideRoleId?: string
  alignment?: PlayerAlignment
  gainedAbility?: GainedAbility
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
        label: role?.name ?? item.roleName,
        role,
      })
    } else {
      tags.push({
        key,
        label: '自定义能力',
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
  if (normalized === '善良阵营') return 'var(--good)'
  if (normalized === '邪恶阵营') return 'var(--evil)'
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
const GAIN_PREFIX = '获得了'
const SENTENCE_BREAK_RE = /[。，；！？\n]/
const HARD_SENTENCE_BREAK_RE = /[。；！？\n]/

function alignmentFromCustomLabel(raw: string): PlayerAlignment | undefined {
  const normalized = normalizeCustomAlignmentLabel(raw)
  if (!normalized) return undefined
  if (normalized === '善良阵营') return 'good'
  if (normalized === '邪恶阵营') return 'evil'
  return `custom:${normalized}`
}

function matchLeadingRole(
  text: string,
  rolesByNameLen: readonly RoleDef[],
): RoleDef | undefined {
  const trimmed = text.replace(/^\s+/, '')
  if (!trimmed) return undefined
  return rolesByNameLen.find((r) => trimmed.startsWith(r.name))
}

type ParsedRoleChangeResult = Omit<PlayerStateChange, 'playerId'> & {
  /** Whether the parsed role came from the immediately following `role` segment (vs plain text). */
  usedNextRoleSegment?: boolean
  /** Trailing text inside the same text segment right after a plain-text role match. */
  remainingText?: string
}

const PERCEIVED_CLAUSE_RE = /^[（(]\s*以为自己是\s*/

function parseChangeAfterPrefix(
  afterRaw: string,
  nextSegmentRole: RoleDef | undefined,
  rolesByNameLen: readonly RoleDef[],
): ParsedRoleChangeResult | null {
  const after = afterRaw.replace(/^\s+/, '')

  // Case 1: `@#p1现在是@沉思者。` (role segment immediately follows `现在是`)
  if (after.length === 0 && nextSegmentRole) {
    return { roleId: nextSegmentRole.id, usedNextRoleSegment: true }
  }

  // Case 2: `现在是善良阵营的@角色` / `现在是邪恶阵营的@角色` (or plain role name)
  if (after.startsWith('善良阵营的') || after.startsWith('邪恶阵营的')) {
    const alignment: PlayerAlignment = after.startsWith('善良阵营的')
      ? 'good'
      : 'evil'
    const rest = after.slice('善良阵营的'.length)
    if (rest.trim().length === 0 && nextSegmentRole) {
      return { roleId: nextSegmentRole.id, alignment, usedNextRoleSegment: true }
    }
    const plainRole = matchLeadingRole(rest, rolesByNameLen)
    if (plainRole) {
      const restTrimmed = rest.replace(/^\s+/, '')
      return {
        roleId: plainRole.id,
        alignment,
        remainingText: restTrimmed.slice(plainRole.name.length),
      }
    }
    return { alignment }
  }

  // Case 3: `现在是善良阵营` / `现在是邪恶阵营`
  if (after.startsWith('善良阵营')) {
    return { alignment: 'good' }
  }
  if (after.startsWith('邪恶阵营')) {
    return { alignment: 'evil' }
  }

  // Case 4: Custom alignment + `@角色` (e.g. `现在是中立阵营的@酒鬼`)
  if (nextSegmentRole && after.endsWith('的')) {
    const prefix = after.slice(0, -1).trim()
    if (prefix.length > 0 && !SENTENCE_BREAK_RE.test(prefix)) {
      const alignment = alignmentFromCustomLabel(prefix)
      return { roleId: nextSegmentRole.id, alignment, usedNextRoleSegment: true }
    }
  }

  // Case 5: Plain role name without `@` (e.g. `现在是沉思者。`)
  const directRole = matchLeadingRole(after, rolesByNameLen)
  if (directRole) {
    return {
      roleId: directRole.id,
      remainingText: after.slice(directRole.name.length),
    }
  }

  // Case 6: Custom alignment + plain role name (e.g. `现在是中立阵营的酒鬼。`)
  const deIndex = after.indexOf('的')
  if (deIndex > 0) {
    const prefix = after.slice(0, deIndex).trim()
    if (prefix.length > 0 && !SENTENCE_BREAK_RE.test(prefix)) {
      const restAfterDe = after.slice(deIndex + 1)
      const roleAfterDe = matchLeadingRole(restAfterDe, rolesByNameLen)
      if (roleAfterDe) {
        const restTrimmed = restAfterDe.replace(/^\s+/, '')
        return {
          roleId: roleAfterDe.id,
          alignment: alignmentFromCustomLabel(prefix),
          remainingText: restTrimmed.slice(roleAfterDe.name.length),
        }
      }
    }
  }

  // Case 7: Custom alignment only (e.g. `现在是中立阵营。`)
  const customOnly = after.match(/^([^。，；！？\n]+?阵营)/)
  if (customOnly?.[1]) {
    const alignment = alignmentFromCustomLabel(customOnly[1])
    if (alignment) return { alignment }
  }

  return null
}

/**
 * Resolve an optional trailing `（以为自己是@认知角色）` cognitive-override clause.
 * When present, the already-parsed role becomes `cognitiveOverrideRoleId` and
 * the perceived role becomes `roleId` (main disc).
 */
function resolvePerceivedRoleFromFollowing(
  trailingText: string,
  followingSegment: ReturnType<typeof parseLogText>[number] | undefined,
  rolesByNameLen: readonly RoleDef[],
): RoleDef | undefined {
  const match = trailingText.match(PERCEIVED_CLAUSE_RE)
  if (!match) return undefined
  const afterLead = trailingText.slice(match[0].length)
  if (afterLead.trim().length === 0 && followingSegment?.kind === 'role') {
    return followingSegment.role
  }
  return matchLeadingRole(afterLead, rolesByNameLen)
}

function parseGainedAbilityAt(
  segments: ReturnType<typeof parseLogText>,
  segIdx: number,
  afterGainRaw: string,
  rolesByNameLen: readonly RoleDef[],
): GainedAbility | null {
  const after = afterGainRaw.replace(/^\s+/, '')

  // Case 1: `获得了@角色的能力` / `获得了@角色能力` (role segment right after `获得了`)
  if (after.length === 0) {
    const nextSeg = segments[segIdx + 1]
    if (nextSeg?.kind === 'role') {
      const afterRoleSeg = segments[segIdx + 2]
      const afterRoleText =
        afterRoleSeg?.kind === 'text' ? afterRoleSeg.value.replace(/^\s+/, '') : ''
      if (afterRoleText.startsWith('的能力') || afterRoleText.startsWith('能力')) {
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

  const trimmedClause = clause.trim()
  if (!trimmedClause || !trimmedClause.endsWith('能力')) return null

  // Plain-text script role name: `获得了投毒者的能力`
  if (trimmedClause.endsWith('的能力')) {
    const roleCandidate = trimmedClause.slice(0, -'的能力'.length).trim()
    if (roleCandidate.length > 0) {
      const exactRole = rolesByNameLen.find((r) => r.name === roleCandidate)
      if (exactRole) {
        return {
          kind: 'role',
          roleId: exactRole.id,
          roleName: exactRole.name,
        }
      }
    }
  }

  return { kind: 'custom' }
}

/**
 * Dynamically detect role / alignment changes and gained abilities from an event's
 * log text. Supports `@#playerId` tokens, bare player names, `@角色名` mentions,
 * plain role names, cognitive-override clauses (`@酒鬼（以为自己是@图书管理员）`),
 * gained script role / custom abilities (`获得了@投毒者的能力`, `获得了...能力`),
 * and multiple changes chained in a single event.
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
  const hasRoleChange = Boolean(plainText && plainText.includes(CHANGE_PREFIX))
  const hasGainAbility = Boolean(plainText && plainText.includes(GAIN_PREFIX))
  if (!hasRoleChange && !hasGainAbility) return []

  const rolesByNameLen = ctx.roles
    .filter((r) => r.name.trim().length > 0)
    .slice()
    .sort((a, b) => b.name.length - a.name.length)

  const segments = parseLogText(plainText, ctx)
  const changes: PlayerStateChange[] = []

  // 1. Role / alignment changes (`现在是...`)
  if (hasRoleChange) {
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]
      if (seg.kind !== 'player') continue

      const next = segments[i + 1]
      if (next?.kind !== 'text') continue

      const trimmed = next.value.replace(/^\s+/, '')
      if (!trimmed.startsWith(CHANGE_PREFIX)) continue

      const afterPrefix = trimmed.slice(CHANGE_PREFIX.length)
      const afterNext = segments[i + 2]
      const nextRole = afterNext?.kind === 'role' ? afterNext.role : undefined

      const parsed = parseChangeAfterPrefix(
        afterPrefix,
        nextRole,
        rolesByNameLen,
      )
      if (parsed) {
        let roleId = parsed.roleId
        let cognitiveOverrideRoleId: string | undefined

        if (roleId) {
          let perceived: RoleDef | undefined
          if (parsed.usedNextRoleSegment) {
            const trailingSeg = segments[i + 3]
            if (trailingSeg?.kind === 'text') {
              perceived = resolvePerceivedRoleFromFollowing(
                trailingSeg.value.replace(/^\s+/, ''),
                segments[i + 4],
                rolesByNameLen,
              )
            }
          } else if (parsed.remainingText) {
            perceived = resolvePerceivedRoleFromFollowing(
              parsed.remainingText.replace(/^\s+/, ''),
              segments[i + 2],
              rolesByNameLen,
            )
          }

          if (perceived && perceived.id !== roleId) {
            cognitiveOverrideRoleId = roleId
            roleId = perceived.id
          }
        }

        changes.push({
          playerId: seg.player.id,
          roleId,
          cognitiveOverrideRoleId,
          alignment: parsed.alignment,
        })
      }
    }
  }

  // 2. Gained abilities (`获得了@角色的能力`, `选择了@角色，获得了@角色的能力`, `获得了...能力`)
  if (hasGainAbility) {
    let sentenceSubjectId: string | undefined
    let afterClauseBreak = true
    for (let i = 0; i < segments.length; i++) {
      const seg = segments[i]!
      if (seg.kind === 'player') {
        if (afterClauseBreak || !sentenceSubjectId) {
          sentenceSubjectId = seg.player.id
          afterClauseBreak = false
        }
        continue
      }
      if (seg.kind !== 'text') continue

      const val = seg.value
      let searchPos = 0
      while (searchPos < val.length) {
        const hitIdx = val.indexOf(GAIN_PREFIX, searchPos)
        if (hitIdx === -1) break

        const beforeHit = val.slice(0, hitIdx)
        const prevSeg = i > 0 ? segments[i - 1] : undefined
        let subjectId: string | undefined
        if (beforeHit.trim().length === 0 && prevSeg?.kind === 'player') {
          subjectId = prevSeg.player.id
        } else if (!HARD_SENTENCE_BREAK_RE.test(beforeHit)) {
          subjectId = sentenceSubjectId ?? ctx.fallbackActorPlayerId
        } else {
          subjectId = ctx.fallbackActorPlayerId
        }

        if (subjectId) {
          const afterGain = val.slice(hitIdx + GAIN_PREFIX.length)
          const ability = parseGainedAbilityAt(
            segments,
            i,
            afterGain,
            rolesByNameLen,
          )
          if (ability) {
            changes.push({
              playerId: subjectId,
              gainedAbility: ability,
            })
          }
        }

        searchPos = hitIdx + GAIN_PREFIX.length
      }

      if (HARD_SENTENCE_BREAK_RE.test(val)) {
        sentenceSubjectId = undefined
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

    if (change.gainedAbility) {
      const existing = target.gainedAbilities ?? []
      const newKey = gainedAbilityKey(change.gainedAbility)
      if (!existing.some((item) => gainedAbilityKey(item) === newKey)) {
        target.gainedAbilities = [...existing, change.gainedAbility]
      }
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
