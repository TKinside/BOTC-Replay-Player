import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_MIN_LOADING_MS,
  computeRemainingHoldMs,
  useMinimumLoadingDuration,
} from './useMinimumLoadingDuration'
import { MotionLevelContext } from './useMotionLevel'

describe('useMinimumLoadingDuration', () => {
  it('exports the expected default minimum duration constant', () => {
    expect(DEFAULT_MIN_LOADING_MS).toBe(320)
  })

  describe('computeRemainingHoldMs', () => {
    it('returns full duration when elapsed time is zero', () => {
      expect(computeRemainingHoldMs(1000, 1000, 320)).toBe(320)
    })

    it('returns ceiling of remaining duration mid-cycle', () => {
      expect(computeRemainingHoldMs(1000, 1120, 320)).toBe(200)
      expect(computeRemainingHoldMs(1000, 1120.4, 320)).toBe(200)
      expect(computeRemainingHoldMs(1000, 1319.1, 320)).toBe(1)
    })

    it('returns 0 when elapsed time meets or exceeds minDurationMs', () => {
      expect(computeRemainingHoldMs(1000, 1320, 320)).toBe(0)
      expect(computeRemainingHoldMs(1000, 2000, 320)).toBe(0)
    })

    it('clamps backward clock drift to full minDurationMs', () => {
      expect(computeRemainingHoldMs(1000, 900, 320)).toBe(320)
    })

    it('returns 0 when startedAtMs is null', () => {
      expect(computeRemainingHoldMs(null, 1500, 320)).toBe(0)
    })

    it('returns 0 when minDurationMs is zero or negative', () => {
      expect(computeRemainingHoldMs(1000, 1050, 0)).toBe(0)
      expect(computeRemainingHoldMs(1000, 1050, -50)).toBe(0)
    })

    it('returns 0 when any numeric input is non-finite', () => {
      expect(computeRemainingHoldMs(Number.NaN, 1000, 320)).toBe(0)
      expect(computeRemainingHoldMs(1000, Number.NaN, 320)).toBe(0)
      expect(computeRemainingHoldMs(1000, 1050, Number.NaN)).toBe(0)
      expect(computeRemainingHoldMs(Number.POSITIVE_INFINITY, 1000, 320)).toBe(0)
      expect(computeRemainingHoldMs(1000, Number.POSITIVE_INFINITY, 320)).toBe(0)
      expect(computeRemainingHoldMs(1000, 1050, Number.POSITIVE_INFINITY)).toBe(0)
      expect(computeRemainingHoldMs(Number.NEGATIVE_INFINITY, 1000, 320)).toBe(0)
      expect(computeRemainingHoldMs(1000, 1050, Number.NEGATIVE_INFINITY)).toBe(0)
    })
  })

  describe('initial render contract', () => {
    function Probe({ loading, minMs }: { loading: boolean; minMs?: number }) {
      const visible = useMinimumLoadingDuration(loading, minMs)
      return createElement('span', null, visible ? 'loading' : 'ready')
    }

    it('reflects loading state cleanly under immersive and reduced motion', () => {
      const immersiveLoading = renderToStaticMarkup(
        createElement(
          MotionLevelContext.Provider,
          { value: 'immersive' },
          createElement(Probe, { loading: true }),
        ),
      )
      const immersiveReady = renderToStaticMarkup(
        createElement(
          MotionLevelContext.Provider,
          { value: 'immersive' },
          createElement(Probe, { loading: false }),
        ),
      )
      const reducedLoading = renderToStaticMarkup(
        createElement(
          MotionLevelContext.Provider,
          { value: 'off' },
          createElement(Probe, { loading: true }),
        ),
      )
      const zeroMinReady = renderToStaticMarkup(
        createElement(
          MotionLevelContext.Provider,
          { value: 'immersive' },
          createElement(Probe, { loading: false, minMs: 0 }),
        ),
      )

      expect(immersiveLoading).toBe('<span>loading</span>')
      expect(immersiveReady).toBe('<span>ready</span>')
      expect(reducedLoading).toBe('<span>loading</span>')
      expect(zeroMinReady).toBe('<span>ready</span>')
    })
  })
})
