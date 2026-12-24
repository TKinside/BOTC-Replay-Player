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

export type MatchGroupMode = 'script' | 'month' | 'flat'

export interface MatchArchiveGroup {
  key: string
  label: string
  sublabel?: string
  editionId?: string
  matches: Match[]
  goodWins: number
  evilWins: number
  ongoingCount: number
  latestUpdatedAt: string
  outcomeDots: Array<'good' | 'evil' | 'ongoing'>
}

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

const OFFICIAL_EDITION_IDS: ReadonlySet<string> = new Set([
  'tb',
  'bmr',
  'snv',
  'ngj',
  'luf',
  'all-roles',
])

const EN_MONTH_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const

function resolveMatchOfficialEditionId(match: Match): string | undefined {
  if (match.script.origin.kind === 'official-library') {
    if (
      match.script.origin.editionId &&
      OFFICIAL_EDITION_IDS.has(match.script.origin.editionId)
    ) {
      return match.script.origin.editionId
    }
    if (OFFICIAL_EDITION_IDS.has(match.script.id)) {
      return match.script.id
    }
  }
  if (OFFICIAL_EDITION_IDS.has(match.script.id)) {
    return match.script.id
  }
  return undefined
}

function compareIsoDesc(a: string, b: string): number {
  const ta = Date.parse(a)
  const tb = Date.parse(b)
  if (Number.isFinite(ta) && Number.isFinite(tb) && ta !== tb) {
    return tb - ta
  }
  return b.localeCompare(a)
}

function formatMonthBucket(
  updatedAt: string,
  locale: AppLocale,
): { key: string; label: string } {
  const d = new Date(updatedAt)
  if (Number.isNaN(d.getTime())) {
    return { key: '0000-00', label: '—' }
  }
  const year = d.getFullYear()
  const month = d.getMonth() + 1
  const key = `${year}-${String(month).padStart(2, '0')}`
  const label =
    locale === 'en'
      ? `${EN_MONTH_SHORT[month - 1]} ${year}`
      : `${year} 年 ${month} 月`
  return { key, label }
}

/**
 * Groups matches into vertical architectural index drawers by script name or month.
 * Pure helper: preserves newest-first ordering within each group and computes
 * Good / Evil / Ongoing tallies and up to 10 miniature outcome dots per group.
 */
export function groupMatchesForArchive(
  matches: readonly Match[],
  mode: 'script' | 'month',
  locale: AppLocale,
): MatchArchiveGroup[] {
  const buckets = new Map<
    string,
    {
      key: string
      label: string
      editionId?: string
      matches: Match[]
    }
  >()

  for (const match of matches) {
    if (mode === 'script') {
      const label = localizeScriptName(match.script, locale)
      const key = label.trim().toLowerCase() || match.script.id
      const editionId = resolveMatchOfficialEditionId(match)
      const existing = buckets.get(key)
      if (existing) {
        existing.matches.push(match)
        if (!existing.editionId && editionId) existing.editionId = editionId
      } else {
        buckets.set(key, { key, label, editionId, matches: [match] })
      }
    } else {
      const { key, label } = formatMonthBucket(match.updatedAt, locale)
      const existing = buckets.get(key)
      if (existing) {
        existing.matches.push(match)
      } else {
        buckets.set(key, { key, label, matches: [match] })
      }
    }
  }

  const groups: MatchArchiveGroup[] = []
  for (const bucket of buckets.values()) {
    const sorted = [...bucket.matches].sort((a, b) =>
      compareIsoDesc(a.updatedAt, b.updatedAt),
    )
    let goodWins = 0
    let evilWins = 0
    let ongoingCount = 0
    const outcomeDots: Array<'good' | 'evil' | 'ongoing'> = []

    for (let i = 0; i < sorted.length; i += 1) {
      const outcome = resolveMatchOutcome(sorted[i]!)
      let dot: 'good' | 'evil' | 'ongoing' = 'ongoing'
      if (outcome?.kind === 'good') {
        goodWins += 1
        dot = 'good'
      } else if (outcome?.kind === 'evil') {
        evilWins += 1
        dot = 'evil'
      } else if (outcome === null) {
        ongoingCount += 1
        dot = 'ongoing'
      }
      if (i < 10) outcomeDots.push(dot)
    }

    groups.push({
      key: bucket.key,
      label: bucket.label,
      editionId: bucket.editionId,
      matches: sorted,
      goodWins,
      evilWins,
      ongoingCount,
      latestUpdatedAt: sorted[0]?.updatedAt ?? '',
      outcomeDots,
    })
  }

  if (mode === 'month') {
    groups.sort((a, b) => b.key.localeCompare(a.key))
  } else {
    groups.sort((a, b) => compareIsoDesc(a.latestUpdatedAt, b.latestUpdatedAt))
  }

  return groups
}
