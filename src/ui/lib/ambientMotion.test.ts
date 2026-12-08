import { describe, expect, it } from 'vitest'
import {
  AMBIENT_DESKTOP_MIN_WIDTH,
  AMBIENT_DUST_COUNT,
  createDustMotes,
  resolveAmbientFlags,
  stepDustMote,
} from './ambientMotion'

describe('ambientMotion', () => {
  describe('resolveAmbientFlags', () => {
    it('enables all desktop ambient layers when immersive, visible, and no modal is open', () => {
      expect(
        resolveAmbientFlags({
          motionLevel: 'immersive',
          pageHidden: false,
          modalOpen: false,
          viewportWidth: 1680,
        }),
      ).toEqual({
        ambientEnabled: true,
        paused: false,
        showDesktopAtmosphere: true,
        runConstellations: true,
        runDustCanvas: true,
        runCandleVignette: true,
        runCrystalMist: true,
        runTitleShimmer: true,
      })
    })

    it('disables dust canvas and candle vignette below 1024px desktop threshold', () => {
      const mobile = resolveAmbientFlags({
        motionLevel: 'immersive',
        pageHidden: false,
        modalOpen: false,
        viewportWidth: AMBIENT_DESKTOP_MIN_WIDTH - 1,
      })
      expect(mobile.showDesktopAtmosphere).toBe(false)
      expect(mobile.runDustCanvas).toBe(false)
      expect(mobile.runCandleVignette).toBe(false)
      expect(mobile.runConstellations).toBe(true)
      expect(mobile.runCrystalMist).toBe(true)
    })

    it('pauses looping ambient layers when a modal opens or page is hidden', () => {
      const onModal = resolveAmbientFlags({
        motionLevel: 'immersive',
        pageHidden: false,
        modalOpen: true,
        viewportWidth: 1680,
      })
      expect(onModal.ambientEnabled).toBe(true)
      expect(onModal.paused).toBe(true)
      expect(onModal.showDesktopAtmosphere).toBe(true)
      expect(onModal.runConstellations).toBe(false)
      expect(onModal.runDustCanvas).toBe(false)
      expect(onModal.runCandleVignette).toBe(false)
      expect(onModal.runCrystalMist).toBe(false)

      const onHidden = resolveAmbientFlags({
        motionLevel: 'immersive',
        pageHidden: true,
        modalOpen: false,
        viewportWidth: 1680,
      })
      expect(onHidden.paused).toBe(true)
      expect(onHidden.runDustCanvas).toBe(false)
    })

    it('turns off all ambient layers in narrative and off modes', () => {
      for (const motionLevel of ['narrative', 'off'] as const) {
        expect(
          resolveAmbientFlags({
            motionLevel,
            pageHidden: false,
            modalOpen: false,
            viewportWidth: 1680,
          }),
        ).toEqual({
          ambientEnabled: false,
          paused: true,
          showDesktopAtmosphere: false,
          runConstellations: false,
          runDustCanvas: false,
          runCandleVignette: false,
          runCrystalMist: false,
          runTitleShimmer: false,
        })
      }
    })
  })

  describe('createDustMotes & stepDustMote', () => {
    it('creates deterministic particles within bounds and physical ranges', () => {
      const a = createDustMotes(AMBIENT_DUST_COUNT, 1600, 900)
      const b = createDustMotes(AMBIENT_DUST_COUNT, 1600, 900)
      expect(a).toEqual(b)
      expect(a).toHaveLength(AMBIENT_DUST_COUNT)
      for (const m of a) {
        expect(m.x).toBeGreaterThanOrEqual(0)
        expect(m.x).toBeLessThanOrEqual(1600)
        expect(m.y).toBeGreaterThanOrEqual(0)
        expect(m.y).toBeLessThanOrEqual(900)
        expect(m.radius).toBeGreaterThanOrEqual(1.1)
        expect(m.radius).toBeLessThanOrEqual(2.4)
        expect(m.vy).toBeLessThan(0)
      }
    })

    it('clamps large delta times and wraps particles cleanly across edges', () => {
      const mote = {
        x: 100,
        y: 100,
        radius: 2,
        vx: 400,
        vy: -200,
        baseAlpha: 0.3,
        phase: 0,
        twinkleSpeed: 1,
      }
      // dt=10s is clamped to 0.05s: dx=20, dy=-10
      const clamped = stepDustMote(mote, 10, 500, 500)
      expect(clamped.x).toBeCloseTo(120)
      expect(clamped.y).toBeCloseTo(90)

      // Wraps top edge cleanly
      const atTop = { ...mote, y: -7.5, vx: 0, vy: -100 }
      const wrapped = stepDustMote(atTop, 0.05, 500, 500)
      expect(wrapped.y).toBeGreaterThan(500)
    })
  })
})
