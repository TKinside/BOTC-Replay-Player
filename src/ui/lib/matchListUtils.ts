import { resolveMatchOutcome, type Match } from '@/domain'
import { getCurrentLocale, tStatic, type AppLocale } from '@/i18n'
import { expandLogTextPlain, stripTextColorMarkup } from '@/lib/customTextCompose'
import { getRoleMentionSearchNames, localizeScriptName } from '@/lib/roleLocalization'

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
  if (
    localizeScriptName(match.script, 'zh-CN').toLowerCase().includes(normalizedQuery) ||
    localizeScriptName(match.script, 'en').toLowerCase().includes(normalizedQuery)
  ) {
    return true
  }

  const roleNamesById = new Map(
    match.script.roles.map((role) => [
      role.id,
      getRoleMentionSearchNames(role).map((n) => n.toLowerCase()),
    ]),
  )
  return match.players.some((player) => {
    if (player.name.toLowerCase().includes(normalizedQuery)) return true
    if (
      player.roleId &&
      roleNamesById.get(player.roleId)?.some((n) => n.includes(normalizedQuery))
    ) {
      return true
    }
    if (
      player.cognitiveOverrideRoleId &&
      roleNamesById
        .get(player.cognitiveOverrideRoleId)
        ?.some((n) => n.includes(normalizedQuery))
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

const STANDARD_PHASE_LABEL_RE =
  /^(?:准备阶段|终局|结束阶段|第\s*\d+\s*[夜天]|Setup|End|Night\s+\d+|Day\s+\d+)$/i

function formatFallbackPhaseLabel(
  phase: Match['phases'][number],
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  if (phase.label && !STANDARD_PHASE_LABEL_RE.test(phase.label.trim())) {
    return phase.label
  }
  if (phase.kind === 'setup') return tStatic('common:phase.setup', undefined, lng)
  if (phase.kind === 'night') {
    return tStatic('common:phase.night', { index: phase.index }, lng)
  }
  if (phase.kind === 'day') {
    return tStatic('common:phase.day', { index: phase.index }, lng)
  }
  return tStatic('common:phase.end', undefined, lng)
}

/** Resolves the latest non-empty phase label, falling back to the final phase. */
export function resolveCurrentPhaseLabel(
  match: Match,
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  if (match.phases.length === 0) {
    return tStatic('common:phase.setup', undefined, lng)
  }
  const populatedPhaseIds = new Set(match.events.map((ev) => ev.phaseId))
  for (let i = match.phases.length - 1; i >= 0; i -= 1) {
    const phase = match.phases[i]!
    if (populatedPhaseIds.has(phase.id)) return formatFallbackPhaseLabel(phase, lng)
  }
  const tail = match.phases[match.phases.length - 1]
  return tail
    ? formatFallbackPhaseLabel(tail, lng)
    : tStatic('common:phase.setup', undefined, lng)
}

/**
 * Extracts a clean single-line plain summary of the latest log entry
 * without leaking `@#id` tokens or inline `[#HEX|...]` color tags.
 */
export function extractLatestLogPreview(
  match: Match,
  maxChars = 96,
  locale?: AppLocale,
): string | null {
  const lng = locale ?? getCurrentLocale()
  for (let i = match.events.length - 1; i >= 0; i -= 1) {
    const ev = match.events[i]!
    const rawText = (ev.text ?? '').trim()
    if (!rawText) {
      if (ev.images && ev.images.length > 0) {
        return tStatic('home:card.imageAttachmentPreview', undefined, lng)
      }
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
      if (ev.images && ev.images.length > 0) {
        return tStatic('home:card.imageAttachmentPreview', undefined, lng)
      }
      continue
    }
    if (expanded.length <= maxChars) return expanded
    return `${expanded.slice(0, Math.max(1, maxChars - 1))}…`
  }
  return null
}
