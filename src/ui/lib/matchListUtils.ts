import { resolveMatchOutcome, type Match } from '@/domain'
import { expandLogTextPlain, stripTextColorMarkup } from '@/lib/customTextCompose'

/**
 * Pure filtering, status counting, phase summary, and log-snippet extraction
 * helpers for the Home match archive workbench.
 *
 * Pure module: no React, no DOM access.
 */

export type MatchStatusFilter = 'all' | 'ongoing' | 'finished'

export interface MatchStatusCounts {
  all: number
  ongoing: number
  finished: number
}

/** True when a match has reached a resolved conclusion (log or manual override). */
export function isMatchFinished(
  match: Pick<Match, 'phases' | 'events' | 'outcome' | 'players'> & {
    meta?: Match['meta']
  },
): boolean {
  return resolveMatchOutcome(match) !== null
}

/** Counts total, ongoing, and finished matches for the segmented filter bar. */
export function countMatchStatuses(
  matches: readonly Match[],
): MatchStatusCounts {
  let finished = 0
  for (const match of matches) {
    if (isMatchFinished(match)) finished += 1
  }
  return {
    all: matches.length,
    ongoing: matches.length - finished,
    finished,
  }
}

function matchesSearchQuery(match: Match, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true
  if ((match.title ?? '').toLowerCase().includes(normalizedQuery)) return true
  if (match.script.name.toLowerCase().includes(normalizedQuery)) return true

  const roleById = new Map(
    match.script.roles.map((role) => [role.id, role.name.toLowerCase()]),
  )
  return match.players.some((player) => {
    if (player.name.toLowerCase().includes(normalizedQuery)) return true
    if (
      player.roleId &&
      roleById.get(player.roleId)?.includes(normalizedQuery)
    ) {
      return true
    }
    if (
      player.cognitiveOverrideRoleId &&
      roleById.get(player.cognitiveOverrideRoleId)?.includes(normalizedQuery)
    ) {
      return true
    }
    return false
  })
}

/** Filters matches by status bucket and case-insensitive search query. */
export function filterMatches(
  matches: readonly Match[],
  query: string,
  statusFilter: MatchStatusFilter,
): Match[] {
  const q = query.trim().toLowerCase()
  return matches.filter((match) => {
    if (statusFilter === 'ongoing' && isMatchFinished(match)) return false
    if (statusFilter === 'finished' && !isMatchFinished(match)) return false
    return matchesSearchQuery(match, q)
  })
}

function formatFallbackPhaseLabel(phase: Match['phases'][number]): string {
  if (phase.label) return phase.label
  if (phase.kind === 'setup') return '准备阶段'
  if (phase.kind === 'night') return `第 ${phase.index} 夜`
  if (phase.kind === 'day') return `第 ${phase.index} 天`
  return '结束阶段'
}

/** Resolves the latest non-empty phase label, falling back to the final phase. */
export function resolveCurrentPhaseLabel(match: Match): string {
  if (match.phases.length === 0) return '准备阶段'
  const populatedPhaseIds = new Set(match.events.map((ev) => ev.phaseId))
  for (let i = match.phases.length - 1; i >= 0; i -= 1) {
    const phase = match.phases[i]!
    if (populatedPhaseIds.has(phase.id)) return formatFallbackPhaseLabel(phase)
  }
  const tail = match.phases[match.phases.length - 1]
  return tail ? formatFallbackPhaseLabel(tail) : '准备阶段'
}

/**
 * Extracts a clean single-line plain Chinese summary of the latest log entry
 * without leaking `@#id` tokens or inline `[#HEX|...]` color tags.
 */
export function extractLatestLogPreview(
  match: Match,
  maxChars = 96,
): string | null {
  for (let i = match.events.length - 1; i >= 0; i -= 1) {
    const ev = match.events[i]!
    const rawText = (ev.text ?? '').trim()
    if (!rawText) {
      if (ev.images && ev.images.length > 0) return '［附图记录］'
      continue
    }
    const expanded = stripTextColorMarkup(
      expandLogTextPlain(rawText, {
        players: match.players,
        roles: match.script.roles,
      }),
    )
      .replace(/\s+/g, ' ')
      .trim()
    if (!expanded) {
      if (ev.images && ev.images.length > 0) return '［附图记录］'
      continue
    }
    if (expanded.length <= maxChars) return expanded
    return `${expanded.slice(0, Math.max(1, maxChars - 1))}…`
  }
  return null
}
