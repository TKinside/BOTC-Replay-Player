import { describe, expect, it } from 'vitest'
import {
  diffFreshEventIds,
  getOutcomeStampTheme,
  isConcludedOutcomeKind,
  resolveAdvancePhaseTransition,
  resolvePhaseTransitionDirection,
} from './narrativeMotion'
import type { MatchStatusBadge } from './matchStatusBadge'

describe('narrativeMotion', () => {
  describe('resolvePhaseTransitionDirection', () => {
    it('returns to-day and to-night for meaningful phase switches', () => {
      expect(resolvePhaseTransitionDirection('night', 'day')).toBe('to-day')
      expect(resolvePhaseTransitionDirection('day', 'night')).toBe('to-night')
      expect(resolvePhaseTransitionDirection('setup', 'night')).toBe('to-night')
      expect(resolvePhaseTransitionDirection('setup', 'day')).toBe('to-day')
    })

    it('returns null for missing, identical, setup, or end transitions', () => {
      expect(resolvePhaseTransitionDirection(undefined, 'day')).toBeNull()
      expect(resolvePhaseTransitionDirection('night', undefined)).toBeNull()
      expect(resolvePhaseTransitionDirection('night', 'night')).toBeNull()
      expect(resolvePhaseTransitionDirection('day', 'day')).toBeNull()
      expect(resolvePhaseTransitionDirection('night', 'setup')).toBeNull()
      expect(resolvePhaseTransitionDirection('day', 'setup')).toBeNull()
      expect(resolvePhaseTransitionDirection('day', 'end')).toBeNull()
    })
  })

  describe('resolveAdvancePhaseTransition', () => {
    const setup = { id: 'p-setup', kind: 'setup' as const }
    const night1 = { id: 'p-n1', kind: 'night' as const }
    const day1 = { id: 'p-d1', kind: 'day' as const }
    const night2 = { id: 'p-n2', kind: 'night' as const }

    it('returns direction only when moving into a newly appended day/night phase', () => {
      expect(
        resolveAdvancePhaseTransition({
          prevPhaseKind: 'setup',
          nextPhase: night1,
          knownPhaseIds: ['p-setup'],
          phases: [setup, night1],
        }),
      ).toBe('to-night')

      expect(
        resolveAdvancePhaseTransition({
          prevPhaseKind: 'night',
          nextPhase: day1,
          knownPhaseIds: ['p-setup', 'p-n1'],
          phases: [setup, night1, day1],
        }),
      ).toBe('to-day')

      expect(
        resolveAdvancePhaseTransition({
          prevPhaseKind: 'setup',
          nextPhase: night2,
          knownPhaseIds: ['p-setup', 'p-n1', 'p-d1'],
          phases: [setup, night1, day1, night2],
        }),
      ).toBe('to-night')
    })

    it('returns null when browsing existing phases or falling back after deletion', () => {
      expect(
        resolveAdvancePhaseTransition({
          prevPhaseKind: 'night',
          nextPhase: day1,
          knownPhaseIds: ['p-setup', 'p-n1', 'p-d1'],
          phases: [setup, night1, day1],
        }),
      ).toBeNull()

      expect(
        resolveAdvancePhaseTransition({
          prevPhaseKind: 'night',
          nextPhase: day1,
          knownPhaseIds: ['p-setup', 'p-n1', 'p-d1', 'p-n2'],
          phases: [setup, night1, day1],
        }),
      ).toBeNull()
    })
  })

  describe('diffFreshEventIds', () => {
    it('returns only newly added IDs and stays empty on reorder or removal', () => {
      const known = new Set(['e1', 'e2', 'e3'])
      expect(diffFreshEventIds(known, ['e1', 'e2', 'e3']).size).toBe(0)
      expect(diffFreshEventIds(known, ['e3', 'e1']).size).toBe(0)

      const added = diffFreshEventIds(known, ['e1', 'e2', 'e3', 'e4'])
      expect(Array.from(added)).toEqual(['e4'])
    })
  })

  describe('isConcludedOutcomeKind', () => {
    it('classifies concluded vs active match status kinds', () => {
      const expected: Record<MatchStatusBadge['kind'], boolean> = {
        good: true,
        evil: true,
        draw: true,
        custom: true,
        ended: true,
        'no-players': false,
        ongoing: false,
      }
      for (const [kind, flag] of Object.entries(expected) as [
        MatchStatusBadge['kind'],
        boolean,
      ][]) {
        expect(isConcludedOutcomeKind(kind)).toBe(flag)
      }
    })
  })

  describe('getOutcomeStampTheme', () => {
    it('uses smoked sapphire for good and matte carmine for evil', () => {
      const good = getOutcomeStampTheme('good')
      expect(good.rippleColor).toBe('#35536B')
      expect(good.iconColor).toBe('#35536B')
      expect(good.badgeClass).toContain('#35536B')

      const evil = getOutcomeStampTheme('evil')
      expect(evil.rippleColor).toBe('#8E3B36')
      expect(evil.iconColor).toBe('#8E3B36')
      expect(evil.badgeClass).toContain('#8E3B36')
    })

    it('provides mineral themes for draw, custom, and ended outcomes', () => {
      expect(getOutcomeStampTheme('draw').rippleColor).toBe('#9C7A3C')
      expect(getOutcomeStampTheme('custom').rippleColor).toBe(
        'var(--align-custom-3)',
      )
      expect(getOutcomeStampTheme('ended').rippleColor).toBe('var(--ink-muted)')
    })
  })
})
