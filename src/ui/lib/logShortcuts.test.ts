import { describe, expect, it } from 'vitest'
import {
  DEFAULT_LOG_SHORTCUTS,
  detectShortcutConflicts,
  eventToShortcutCombo,
  formatShortcutLabel,
  isEditableEventTarget,
  matchesShortcutEvent,
  normalizeLogShortcuts,
  normalizeShortcutCombo,
} from './logShortcuts'

describe('logShortcuts normalization, matching, and conflict detection', () => {
  it('normalizes canonical combos across case and modifier aliases', () => {
    expect(normalizeShortcutCombo('ctrl+enter')).toBe('Mod+Enter')
    expect(normalizeShortcutCombo('cmd+Z')).toBe('Mod+z')
    expect(normalizeShortcutCombo('R')).toBe('r')
    expect(normalizeShortcutCombo('/')).toBe('/')
    expect(normalizeShortcutCombo('alt+S')).toBe('Alt+s')
    expect(normalizeShortcutCombo('Escape')).toBe('')
    expect(normalizeShortcutCombo('')).toBe('')
  })

  it('merges partial user shortcut maps with defaults and preserves explicitly cleared keys', () => {
    const merged = normalizeLogShortcuts({
      openRecord: 'Q',
      openImage: '',
      unknownAction: 'x',
    })
    expect(merged.openRecord).toBe('q')
    expect(merged.openImage).toBe('')
    expect(merged.openCustom).toBe(DEFAULT_LOG_SHORTCUTS.openCustom)
  })

  it('ignores IME composing events and matches exact modifier combinations', () => {
    expect(
      eventToShortcutCombo({
        key: 'r',
        isComposing: true,
      }),
    ).toBeNull()
    expect(
      eventToShortcutCombo({
        key: 'Enter',
        keyCode: 229,
      }),
    ).toBeNull()

    expect(
      matchesShortcutEvent({ key: '/', shiftKey: false }, '/'),
    ).toBe(true)
    expect(
      matchesShortcutEvent({ key: 'Enter', ctrlKey: true }, 'Mod+Enter'),
    ).toBe(true)
    expect(
      matchesShortcutEvent({ key: 'Enter', metaKey: true }, 'Mod+Enter'),
    ).toBe(true)
    expect(
      matchesShortcutEvent({ key: 'r', ctrlKey: true }, 'r'),
    ).toBe(false)
  })

  it('formats shortcut labels cleanly for Windows/Linux and macOS', () => {
    expect(formatShortcutLabel('Mod+Enter', false)).toBe('Ctrl+↵')
    expect(formatShortcutLabel('Mod+Enter', true)).toBe('⌘↵')
    expect(formatShortcutLabel('Backspace', false)).toBe('⌫')
    expect(formatShortcutLabel('', false)).toBe('未绑定')
  })

  it('detects conflicts only within the same scope', () => {
    const noConflict = detectShortcutConflicts(DEFAULT_LOG_SHORTCUTS)
    expect(noConflict).toEqual([])

    const crossScopeSameKey = {
      ...DEFAULT_LOG_SHORTCUTS,
      stepBack: 'r', // composer scope vs page scope openRecord='r'
    }
    expect(detectShortcutConflicts(crossScopeSameKey)).toEqual([])

    const sameScopeConflict = {
      ...DEFAULT_LOG_SHORTCUTS,
      openCustom: 'r',
    }
    expect(detectShortcutConflicts(sameScopeConflict)).toEqual([
      {
        scope: 'page',
        combo: 'r',
        actionIds: ['openRecord', 'openCustom'],
      },
    ])
  })

  it('identifies editable DOM targets', () => {
    expect(isEditableEventTarget({ tagName: 'INPUT' } as unknown as EventTarget)).toBe(true)
    expect(isEditableEventTarget({ tagName: 'textarea' } as unknown as EventTarget)).toBe(true)
    expect(isEditableEventTarget({ tagName: 'SELECT' } as unknown as EventTarget)).toBe(true)
    expect(isEditableEventTarget({ tagName: 'DIV', isContentEditable: true } as unknown as EventTarget)).toBe(true)
    expect(isEditableEventTarget({ tagName: 'BUTTON' } as unknown as EventTarget)).toBe(false)
    expect(isEditableEventTarget(null)).toBe(false)
  })
})
