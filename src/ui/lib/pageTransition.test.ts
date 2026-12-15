import { describe, expect, it } from 'vitest'
import {
  EDITOR_TAB_ORDER,
  resolveEditorTabDirection,
  resolveRouteOrder,
  resolveRouteTransitionDirection,
  shouldUsePageViewTransition,
} from './pageTransition'

describe('resolveRouteOrder', () => {
  it('orders top-level nav routes and ignores hash/query', () => {
    expect(resolveRouteOrder('/')).toBe(0)
    expect(resolveRouteOrder('/stats')).toBe(1)
    expect(resolveRouteOrder('/settings#seating-defaults')).toBe(2)
    expect(resolveRouteOrder('/admin')).toBe(3)
    expect(resolveRouteOrder('/matches/m-1')).toBeNull()
  })
})

describe('resolveRouteTransitionDirection', () => {
  it('uses nav order across top-level routes', () => {
    expect(resolveRouteTransitionDirection('/', '/stats')).toBe('forward')
    expect(resolveRouteTransitionDirection('/stats', '/settings')).toBe('forward')
    expect(resolveRouteTransitionDirection('/settings', '/')).toBe('backward')
    expect(resolveRouteTransitionDirection('/stats', '/')).toBe('backward')
    expect(resolveRouteTransitionDirection('/', '/')).toBe('none')
    expect(resolveRouteTransitionDirection('/settings', '/settings#export-style')).toBe('none')
  })

  it('moves forward into a match and backward when leaving it', () => {
    expect(resolveRouteTransitionDirection('/', '/matches/123')).toBe('forward')
    expect(resolveRouteTransitionDirection('/stats', '/matches/123')).toBe('forward')
    expect(resolveRouteTransitionDirection('/matches/123', '/')).toBe('backward')
    expect(resolveRouteTransitionDirection('/matches/123', '/stats')).toBe('backward')
  })
})

describe('resolveEditorTabDirection', () => {
  it('tracks workbench tab progression cleanly', () => {
    expect(EDITOR_TAB_ORDER).toEqual(['table', 'log', 'replay', 'export'])
    expect(resolveEditorTabDirection('table', 'log')).toBe('forward')
    expect(resolveEditorTabDirection('log', 'replay')).toBe('forward')
    expect(resolveEditorTabDirection('replay', 'export')).toBe('forward')
    expect(resolveEditorTabDirection('table', 'export')).toBe('forward')
    expect(resolveEditorTabDirection('export', 'replay')).toBe('backward')
    expect(resolveEditorTabDirection('replay', 'log')).toBe('backward')
    expect(resolveEditorTabDirection('log', 'table')).toBe('backward')
    expect(resolveEditorTabDirection('log', 'log')).toBe('none')
  })
})

describe('shouldUsePageViewTransition', () => {
  const base = {
    motionLevel: 'immersive' as const,
    supportsViewTransition: true,
    fromPathname: '/',
    toPathname: '/stats',
  }

  it('enables View Transitions across routes whenever motion and API are available', () => {
    expect(shouldUsePageViewTransition(base)).toBe(true)
    expect(shouldUsePageViewTransition({ ...base, motionLevel: 'narrative' })).toBe(true)
  })

  it('disables when motion is off, API unsupported, or navigating to the same pathname', () => {
    expect(shouldUsePageViewTransition({ ...base, motionLevel: 'off' })).toBe(false)
    expect(shouldUsePageViewTransition({ ...base, supportsViewTransition: false })).toBe(false)
    expect(shouldUsePageViewTransition({ ...base, toPathname: '/' })).toBe(false)
    expect(shouldUsePageViewTransition({ ...base, fromPathname: '/settings', toPathname: '/settings#anchor' })).toBe(false)
  })
})
