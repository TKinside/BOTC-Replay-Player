import type { PhaseKind } from '@/domain'
import type { MatchStatusBadge } from './matchStatusBadge'

/**
 * Pure helpers and timing tokens for narrative animations:
 * shroud drops, day/night transitions, log ink reveal, outcome seal stamp,
 * status pill spring-in, and night-order active actor highlight glide.
 *
 * Pure module: no React, no DOM access.
 */

export type PhaseTransitionDirection = 'to-day' | 'to-night'

export interface OutcomeStampTheme {
  badgeClass: string
  rippleColor: string
  fleckColor: string
  iconColor: string
}

/** Durations (in seconds) for narrative animation sequences. */
export const NARRATIVE_DURATION = {
  shroudDrop: 0.72,
  phaseTransition: 0.62,
  phaseStampEnter: 0.2,
  phaseStampExit: 0.15,
  inkReveal: 0.45,
  inkHighlight: 0.75,
  outcomeStamp: 0.52,
} as const

/** Spring presets for status capsules and night-order highlight glide. */
export const NARRATIVE_SPRING = {
  statusPill: { type: 'spring', stiffness: 460, damping: 24, mass: 0.6 } as const,
  nightNext: { type: 'spring', stiffness: 420, damping: 32 } as const,
} as const

/**
 * Resolves whether moving between two phases warrants a day/night sweep overlay.
 * Returns `null` when either side is missing, unchanged, or transitions into `setup`/`end`.
 */
export function resolvePhaseTransitionDirection(
  prevKind?: PhaseKind,
  nextKind?: PhaseKind,
): PhaseTransitionDirection | null {
  if (!prevKind || !nextKind || prevKind === nextKind || nextKind === 'setup') {
    return null
  }
  if (nextKind === 'day') return 'to-day'
  if (nextKind === 'night') return 'to-night'
  return null
}

/**
 * Triggers a day/night stamp ONLY when advancing into a newly appended phase,
 * never when browsing existing history phases or falling back after phase deletion.
 */
export function resolveAdvancePhaseTransition(input: {
  prevPhaseKind?: PhaseKind
  nextPhase?: { id: string; kind: PhaseKind }
  knownPhaseIds: readonly string[]
  phases: readonly { id: string; kind: PhaseKind }[]
}): PhaseTransitionDirection | null {
  const { prevPhaseKind, nextPhase, knownPhaseIds, phases } = input
  if (!nextPhase || knownPhaseIds.includes(nextPhase.id)) {
    return null
  }
  const idx = phases.findIndex((p) => p.id === nextPhase.id)
  const originKind = idx > 0 ? phases[idx - 1]?.kind : prevPhaseKind
  return resolvePhaseTransitionDirection(originKind, nextPhase.kind)
}

/**
 * Returns only newly inserted event IDs that were absent from `knownEventIds`.
 */
export function diffFreshEventIds(
  knownEventIds: ReadonlySet<string>,
  currentEventIds: readonly string[],
): Set<string> {
  const added = new Set<string>()
  for (const id of currentEventIds) {
    if (!knownEventIds.has(id)) {
      added.add(id)
    }
  }
  return added
}

/** Returns true only when the match has reached a concluded/outcome-stamped state. */
export function isConcludedOutcomeKind(
  kind: MatchStatusBadge['kind'],
): boolean {
  return (
    kind === 'good' ||
    kind === 'evil' ||
    kind === 'draw' ||
    kind === 'custom' ||
    kind === 'ended'
  )
}

/**
 * Mineral ink & wax-seal styling for concluded outcome stamps, aligned with
 * NightOrderBadge mineral colors (smoked sapphire for good, matte carmine for evil).
 */
export function getOutcomeStampTheme(
  kind: MatchStatusBadge['kind'],
): OutcomeStampTheme {
  if (kind === 'good') {
    return {
      badgeClass: 'border-[#35536B] bg-[#35536B]/12 text-[#294256]',
      rippleColor: '#35536B',
      fleckColor: '#35536B',
      iconColor: '#35536B',
    }
  }
  if (kind === 'evil') {
    return {
      badgeClass: 'border-[#8E3B36] bg-[#8E3B36]/12 text-[#772F2B]',
      rippleColor: '#8E3B36',
      fleckColor: '#8E3B36',
      iconColor: '#8E3B36',
    }
  }
  if (kind === 'draw') {
    return {
      badgeClass: 'border-[#9C7A3C] bg-[#9C7A3C]/12 text-[#6e5526]',
      rippleColor: '#9C7A3C',
      fleckColor: '#9C7A3C',
      iconColor: '#9C7A3C',
    }
  }
  if (kind === 'custom') {
    return {
      badgeClass:
        'border-[var(--align-custom-3)] bg-[var(--align-custom-3)]/10 text-[var(--align-custom-3)]',
      rippleColor: 'var(--align-custom-3)',
      fleckColor: 'var(--align-custom-3)',
      iconColor: 'var(--align-custom-3)',
    }
  }
  return {
    badgeClass:
      'border-[var(--ink-muted)]/60 bg-[var(--bg-deep)] text-[var(--ink)]',
    rippleColor: 'var(--ink-muted)',
    fleckColor: 'var(--ink-muted)',
    iconColor: 'var(--ink-muted)',
  }
}
