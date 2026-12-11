import { resolveMatchOutcome, type Match } from '@/domain'
import { getCurrentLocale, tStatic, type AppLocale } from '@/i18n'

export interface MatchStatusBadge {
  label: string
  className: string
  kind: 'good' | 'evil' | 'draw' | 'custom' | 'ended' | 'no-players' | 'ongoing'
}

/**
 * Derive the display badge for a match card or editor header from its replay log
 * (with fallback to persisted `match.outcome` when present).
 */
export function resolveMatchStatusBadge(
  match: Pick<Match, 'phases' | 'events' | 'outcome' | 'players'> & {
    meta?: Match['meta']
  },
  locale?: AppLocale,
): MatchStatusBadge {
  const lng = locale ?? getCurrentLocale()
  const outcome = resolveMatchOutcome(match)
  if (outcome) {
    if (outcome.kind === 'good') {
      return {
        kind: 'good',
        label: tStatic('common:outcomeBadge.good', undefined, lng),
        className:
          'border-[var(--good)]/35 bg-[var(--good)]/10 text-[var(--good)]',
      }
    }
    if (outcome.kind === 'evil') {
      return {
        kind: 'evil',
        label: tStatic('common:outcomeBadge.evil', undefined, lng),
        className:
          'border-[var(--evil)]/35 bg-[var(--evil)]/10 text-[var(--evil)]',
      }
    }
    if (outcome.kind === 'draw') {
      return {
        kind: 'draw',
        label: tStatic('common:outcomeBadge.draw', undefined, lng),
        className:
          'border-[var(--crystal)]/35 bg-[var(--crystal)]/10 text-[var(--crystal)]',
      }
    }
    if (outcome.kind === 'custom' && outcome.customLabel) {
      const text =
        lng === 'en'
          ? /win/i.test(outcome.customLabel)
            ? outcome.customLabel
            : tStatic('common:outcomeBadge.custom', { label: outcome.customLabel }, lng)
          : outcome.customLabel.endsWith('胜')
            ? outcome.customLabel
            : `${outcome.customLabel}胜`
      return {
        kind: 'custom',
        label: text,
        className:
          'border-[var(--align-custom-3)]/35 bg-[var(--align-custom-3)]/10 text-[var(--align-custom-3)]',
      }
    }
    const fallbackEnded = tStatic('common:outcomeBadge.ended', undefined, lng)
    const noteLabel =
      lng === 'en' && outcome.note === '已终止' ? fallbackEnded : outcome.note
    return {
      kind: 'ended',
      label: noteLabel || fallbackEnded,
      className:
        'border-[var(--ink-muted)]/35 bg-[var(--bg-deep)] text-[var(--ink)]',
    }
  }

  if (match.players.length === 0) {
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
