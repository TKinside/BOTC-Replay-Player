import { resolveMatchOutcome, type Match } from '@/domain'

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
): MatchStatusBadge {
  const outcome = resolveMatchOutcome(match)
  if (outcome) {
    if (outcome.kind === 'good') {
      return {
        kind: 'good',
        label: '善良阵营胜',
        className:
          'border-[var(--good)]/35 bg-[var(--good)]/10 text-[var(--good)]',
      }
    }
    if (outcome.kind === 'evil') {
      return {
        kind: 'evil',
        label: '邪恶阵营胜',
        className:
          'border-[var(--evil)]/35 bg-[var(--evil)]/10 text-[var(--evil)]',
      }
    }
    if (outcome.kind === 'draw') {
      return {
        kind: 'draw',
        label: '本局平局',
        className:
          'border-[var(--crystal)]/35 bg-[var(--crystal)]/10 text-[var(--crystal)]',
      }
    }
    if (outcome.kind === 'custom' && outcome.customLabel) {
      const text = outcome.customLabel.endsWith('胜')
        ? outcome.customLabel
        : `${outcome.customLabel}胜`
      return {
        kind: 'custom',
        label: text,
        className:
          'border-[var(--align-custom-3)]/35 bg-[var(--align-custom-3)]/10 text-[var(--align-custom-3)]',
      }
    }
    return {
      kind: 'ended',
      label: outcome.note || '已结束',
      className:
        'border-[var(--ink-muted)]/35 bg-[var(--bg-deep)] text-[var(--ink)]',
    }
  }

  if (match.players.length === 0) {
    return {
      kind: 'no-players',
      label: '未添加玩家',
      className:
        'border-[var(--line)] bg-[var(--bg-deep)]/80 text-[var(--ink-muted)]',
    }
  }

  return {
    kind: 'ongoing',
    label: '进行中',
    className:
      'border-[var(--brass)]/40 bg-[var(--brass)]/10 text-[var(--brass)]',
  }
}
