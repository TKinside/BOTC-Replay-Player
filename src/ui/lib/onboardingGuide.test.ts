import { describe, expect, it } from 'vitest'
import {
  computeTourCardPlacement,
  EDITOR_TOUR_STEPS,
  isEditorTourDismissed,
  markEditorTourDismissed,
  resetEditorTourDismissed,
} from './onboardingGuide'

describe('onboardingGuide state and placement math', () => {
  it('defines 8 cross-tab steps covering all 4 workspace tabs, grimoire import, and custom quick actions', () => {
    expect(EDITOR_TOUR_STEPS).toHaveLength(8)
    expect(new Set(EDITOR_TOUR_STEPS.map((s) => s.tab))).toEqual(
      new Set(['table', 'log', 'replay', 'export']),
    )
    for (const step of EDITOR_TOUR_STEPS) {
      expect(step.selectors.length).toBeGreaterThan(0)
    }

    const grimoireStep = EDITOR_TOUR_STEPS.find((s) => s.id === 'grimoire-import')
    expect(grimoireStep?.link?.url).toBe('https://botcgrimoire.top/')
    expect(grimoireStep?.selectors).toContain('[data-testid="open-grimoire-import-btn"]')

    const customActionStep = EDITOR_TOUR_STEPS.find(
      (s) => s.id === 'custom-quick-actions',
    )
    expect(customActionStep?.tab).toBe('log')
    expect(customActionStep?.selectors).toContain('[data-testid="desktop-record-btn"]')
  })

  it('safely handles localStorage helpers in Node environment', () => {
    expect(isEditorTourDismissed()).toBe(false)
    expect(() => markEditorTourDismissed()).not.toThrow()
    expect(() => resetEditorTourDismissed()).not.toThrow()
  })

  it('places card bottom, top, right, left, and centered fallback inside viewport bounds', () => {
    const vp = { width: 1280, height: 800 }
    const card = { width: 340, height: 210 }

    expect(
      computeTourCardPlacement({ left: 400, top: 80, width: 220, height: 44 }, vp, card),
    ).toMatchObject({ placement: 'bottom', y: 138 })

    expect(
      computeTourCardPlacement({ left: 400, top: 700, width: 220, height: 44 }, vp, card),
    ).toMatchObject({ placement: 'top', y: 476 })

    expect(
      computeTourCardPlacement({ left: 40, top: 60, width: 420, height: 680 }, vp, card),
    ).toMatchObject({ placement: 'right', x: 474 })

    expect(
      computeTourCardPlacement({ left: 760, top: 60, width: 460, height: 680 }, vp, card),
    ).toMatchObject({ placement: 'left', x: 406 })

    const centered = computeTourCardPlacement(null, vp, card)
    expect(centered.placement).toBe('center')
    expect(centered.x).toBe(470)
    expect(centered.y).toBe(295)

    // Clamps horizontally near right edge
    const edge = computeTourCardPlacement({ left: 1180, top: 80, width: 80, height: 40 }, vp, card)
    expect(edge.x).toBe(1280 - 340 - 16)
  })
})
