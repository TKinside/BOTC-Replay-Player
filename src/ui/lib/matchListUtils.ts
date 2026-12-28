import { resolveMatchOutcome, type Match, type PhaseKind } from '@/domain'
import { getCurrentLocale, tStatic, type AppLocale } from '@/i18n'
import { expandLogTextPlain, stripTextColorMarkup } from '@/lib/customTextCompose'
import type { MatchSummary } from '@/lib/matchSummary'
import { getRoleMentionSearchNames, localizeScriptName } from '@/lib/roleLocalization'
import {
  resolveMatchStatusBadge,
  type MatchStatusBadge,
} from './matchStatusBadge'

/**
 * Pure filtering, status counting, phase summary, and log-snippet extraction
 * helpers for the Home match archive workbench.
 *
 * Supports both full `Match` objects and lightweight `MatchSummary` records.
 * Pure module: no React, no DOM access.
 */

export type MatchListItem = Match | MatchSummary

export type MatchStatusFilter = 'all' | 'ongoing' | 'finished'

export type MatchGroupMode = 'script' | 'month' | 'flat'

export interface MatchArchiveGroup<T extends MatchListItem = MatchListItem> {
  key: string
  label: string
  sublabel?: string
  editionId?: string
  matches: T[]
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

/** Type guard distinguishing lightweight `MatchSummary` from full `Match`. */
export function isMatchSummary(item: MatchListItem): item is MatchSummary {
  return 'scriptNameZh' in item && 'seatRolePreviews' in item
}

/** Resolve localized script display name for either `Match` or `MatchSummary`. */
export function resolveMatchListScriptName(
  match: MatchListItem,
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  if (isMatchSummary(match)) {
    const localized = lng === 'en' ? match.scriptNameEn : match.scriptNameZh
    return localized || match.scriptName
  }
  return localizeScriptName(match.script, lng)
}

/** Derive status badge for either `Match` or `MatchSummary`. */
export function resolveMatchListStatusBadge(
  match: MatchListItem,
  locale?: AppLocale,
): MatchStatusBadge {
  if (!isMatchSummary(match)) {
    return resolveMatchStatusBadge(match, locale)
  }
  const lng = locale ?? getCurrentLocale()
  if (match.isFinished) {
    if (match.outcomeKind === 'good') {
      return {
        kind: 'good',
        label: tStatic('common:outcomeBadge.good', undefined, lng),
        className:
          'border-[var(--good)]/35 bg-[var(--good)]/10 text-[var(--good)]',
      }
    }
    if (match.outcomeKind === 'evil') {
      return {
        kind: 'evil',
        label: tStatic('common:outcomeBadge.evil', undefined, lng),
        className:
          'border-[var(--evil)]/35 bg-[var(--evil)]/10 text-[var(--evil)]',
      }
    }
    if (match.outcomeKind === 'draw') {
      return {
        kind: 'draw',
        label: tStatic('common:outcomeBadge.draw', undefined, lng),
        className:
          'border-[var(--crystal)]/35 bg-[var(--crystal)]/10 text-[var(--crystal)]',
      }
    }
    if (match.outcomeKind === 'custom' && match.outcomeCustomLabel) {
      const text =
        lng === 'en'
          ? /win/i.test(match.outcomeCustomLabel)
            ? match.outcomeCustomLabel
            : tStatic(
                'common:outcomeBadge.custom',
                { label: match.outcomeCustomLabel },
                lng,
              )
          : match.outcomeCustomLabel.endsWith('胜')
            ? match.outcomeCustomLabel
            : `${match.outcomeCustomLabel}胜`
      return {
        kind: 'custom',
        label: text,
        className:
          'border-[var(--align-custom-3)]/35 bg-[var(--align-custom-3)]/10 text-[var(--align-custom-3)]',
      }
    }
    const fallbackEnded = tStatic('common:outcomeBadge.ended', undefined, lng)
    const noteLabel =
      lng === 'en' && match.outcomeNote === '已终止'
        ? fallbackEnded
        : match.outcomeNote
    return {
      kind: 'ended',
      label: noteLabel || fallbackEnded,
      className:
        'border-[var(--ink-muted)]/35 bg-[var(--bg-deep)] text-[var(--ink)]',
    }
  }

  if (match.playerCount === 0) {
    return {
      kind: 'no-players',
      label: tStatic('common:outcomeBadge.noPlayers', undefined, lng),
      className:
        'border-[var(--line)] bg-[var(--bg-deep)]/80 text-[var(--ink-muted)]',
    }
  }

  return {
    kind: 'ongoing',
    label: tStatic('common:outcomeBadge.ongoing', undefined, lng),
    className:
      'border-[var(--brass)]/40 bg-[var(--brass)]/10 text-[var(--brass)]',
  }
}

/** True when a match has reached a resolved conclusion (log or manual override). */
export function isMatchFinished(
  match:
    | MatchSummary
    | (Pick<Match, 'phases' | 'events' | 'outcome' | 'players'> & {
        meta?: Match['meta']
      }),
): boolean {
  if ('scriptNameZh' in match && 'seatRolePreviews' in match) {
    return match.isFinished
  }
  return resolveMatchOutcome(match) !== null
}

/** Counts total, ongoing, and finished matches for the segmented filter bar. */
export function countMatchStatuses(
  matches: readonly MatchListItem[],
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

function matchesSearchQuery(match: MatchListItem, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true
  if (isMatchSummary(match)) {
    return match.searchText.includes(normalizedQuery)
  }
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
export function filterMatches<T extends MatchListItem>(
  matches: readonly T[],
  query: string,
  statusFilter: MatchStatusFilter,
): T[] {
  const q = query.trim().toLowerCase()
  return matches.filter((match) => {
    if (statusFilter === 'ongoing' && isMatchFinished(match)) return false
    if (statusFilter === 'finished' && !isMatchFinished(match)) return false
    return matchesSearchQuery(match, q)
  })
}

const STANDARD_PHASE_LABEL_RE =
  /^(?:准备阶段|终局|结束阶段|第\s*\d+\s*[夜天]|Setup|End|Night\s+\d+|Day\s+\d+)$/i

function formatPhaseByKindIndex(
  kind: PhaseKind,
  index: number,
  label: string | undefined,
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  if (label && !STANDARD_PHASE_LABEL_RE.test(label.trim())) {
    return label
  }
  if (kind === 'setup') return tStatic('common:phase.setup', undefined, lng)
  if (kind === 'night') {
    return tStatic('common:phase.night', { index }, lng)
  }
  if (kind === 'day') {
    return tStatic('common:phase.day', { index }, lng)
  }
  return tStatic('common:phase.end', undefined, lng)
}

function formatFallbackPhaseLabel(
  phase: Match['phases'][number],
  locale?: AppLocale,
): string {
  return formatPhaseByKindIndex(phase.kind, phase.index, phase.label, locale)
}

/** Resolves the latest non-empty phase label, falling back to the final phase. */
export function resolveCurrentPhaseLabel(
  match: MatchListItem,
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  if (isMatchSummary(match)) {
    return formatPhaseByKindIndex(
      match.currentPhaseKind,
      match.currentPhaseIndex,
      match.currentPhaseLabel,
      lng,
    )
  }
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
  match: MatchListItem,
  maxChars = 96,
  locale?: AppLocale,
): string | null {
  const lng = locale ?? getCurrentLocale()
  if (isMatchSummary(match)) {
    if (match.latestLogIsImageOnly) {
      return tStatic('home:card.imageAttachmentPreview', undefined, lng)
    }
    const raw =
      lng === 'en'
        ? (match.latestLogPreviewEn ?? match.latestLogPreview)
        : match.latestLogPreview
    if (!raw) return null
    if (raw.length <= maxChars) return raw
    return `${raw.slice(0, Math.max(1, maxChars - 1))}…`
  }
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

function resolveMatchOfficialEditionId(match: MatchListItem): string | undefined {
  if (isMatchSummary(match)) {
    return match.scriptEditionId
  }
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
export function groupMatchesForArchive<T extends MatchListItem>(
  matches: readonly T[],
  mode: 'script' | 'month',
  locale: AppLocale,
): MatchArchiveGroup<T>[] {
  const buckets = new Map<
    string,
    {
      key: string
      label: string
      editionId?: string
      matches: T[]
    }
  >()

  for (const match of matches) {
    if (mode === 'script') {
      const label = resolveMatchListScriptName(match, locale)
      const fallbackId = isMatchSummary(match) ? match.scriptId : match.script.id
      const key = label.trim().toLowerCase() || fallbackId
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

  const groups: MatchArchiveGroup<T>[] = []
  for (const bucket of buckets.values()) {
    const sorted = [...bucket.matches].sort((a, b) =>
      compareIsoDesc(a.updatedAt, b.updatedAt),
    )
    let goodWins = 0
    let evilWins = 0
    let ongoingCount = 0
    const outcomeDots: Array<'good' | 'evil' | 'ongoing'> = []

    for (let i = 0; i < sorted.length; i += 1) {
      const item = sorted[i]!
      let dot: 'good' | 'evil' | 'ongoing' = 'ongoing'
      if (isMatchSummary(item)) {
        if (item.outcomeKind === 'good') {
          goodWins += 1
          dot = 'good'
        } else if (item.outcomeKind === 'evil') {
          evilWins += 1
          dot = 'evil'
        } else if (!item.isFinished) {
          ongoingCount += 1
          dot = 'ongoing'
        }
      } else {
        const outcome = resolveMatchOutcome(item)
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
