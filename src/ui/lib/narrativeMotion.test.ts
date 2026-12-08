import { describe, expect, it } from 'vitest'
import {
  getOutcomeStampTheme,
  isConcludedOutcomeKind,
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
