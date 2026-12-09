import { describe, expect, it } from 'vitest'
import {
  APP_SETTINGS_STORAGE_KEY,
  DEFAULT_APP_SETTINGS,
  getPlayerNameFormatConfig,
  hasCustomNewMatchDefaults,
  loadAppSettings,
  resetAppSettings,
  saveAppSettings,
  updateAppSettings,
  type StorageLike,
} from './appSettings'

function createMemoryStorage(): StorageLike & { store: Map<string, string> } {
  const store = new Map<string, string>()
  return {
    store,
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value)
    },
  }
}

describe('appSettings persistence', () => {
  it('returns default settings when storage is empty or unavailable', () => {
    const storage = createMemoryStorage()
    expect(loadAppSettings(storage)).toEqual(DEFAULT_APP_SETTINGS)
    expect(loadAppSettings(null)).toEqual(DEFAULT_APP_SETTINGS)
    expect(DEFAULT_APP_SETTINGS.autoCommitRecordOnClose).toBe(true)
    expect(DEFAULT_APP_SETTINGS.nightGuidedAutoAdvance).toBe(true)
    expect(DEFAULT_APP_SETTINGS.lastNominateVoterMode).toBe('none')
    expect(DEFAULT_APP_SETTINGS.enableQuickPickDigits).toBe(true)
  })

  it('persists settings across reloads and supports partial updates', () => {
    const storage = createMemoryStorage()
    const saved = saveAppSettings(
      {
        ...DEFAULT_APP_SETTINGS,
        autoCommitRecordOnClose: false,
        lastNominateVoterMode: 'stats-only',
      },
      storage,
    )
    expect(saved.autoCommitRecordOnClose).toBe(false)
    expect(saved.lastNominateVoterMode).toBe('stats-only')
    expect(loadAppSettings(storage).autoCommitRecordOnClose).toBe(false)
    expect(loadAppSettings(storage).lastNominateVoterMode).toBe('stats-only')

    const updated = updateAppSettings(
      {
        autoCommitRecordOnClose: true,
        nightGuidedAutoAdvance: false,
        shortcuts: { ...DEFAULT_APP_SETTINGS.shortcuts, openRecord: 'q' },
      },
      storage,
    )
    expect(updated.autoCommitRecordOnClose).toBe(true)
    expect(updated.nightGuidedAutoAdvance).toBe(false)
    expect(updated.shortcuts.openRecord).toBe('q')
    expect(loadAppSettings(storage)).toEqual(updated)
  })

  it('gracefully upgrades legacy v1 stored settings and recovers from malformed JSON', () => {
    const storage = createMemoryStorage()
    storage.setItem(
      APP_SETTINGS_STORAGE_KEY,
      JSON.stringify({ autoCommitRecordOnClose: false }),
    )
    expect(loadAppSettings(storage)).toEqual({
      ...DEFAULT_APP_SETTINGS,
      autoCommitRecordOnClose: false,
    })

    storage.setItem(APP_SETTINGS_STORAGE_KEY, '{broken json')
    expect(loadAppSettings(storage)).toEqual(DEFAULT_APP_SETTINGS)

    storage.setItem(
      APP_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        autoCommitRecordOnClose: 'yes',
        lastNominateVoterMode: 'invalid',
      }),
    )
    expect(loadAppSettings(storage)).toEqual(DEFAULT_APP_SETTINGS)

    storage.setItem(APP_SETTINGS_STORAGE_KEY, JSON.stringify([]))
    expect(loadAppSettings(storage)).toEqual(DEFAULT_APP_SETTINGS)
  })

  it('resets settings back to defaults', () => {
    const storage = createMemoryStorage()
    updateAppSettings(
      {
        autoCommitRecordOnClose: false,
        enableQuickPickDigits: false,
        shortcuts: { ...DEFAULT_APP_SETTINGS.shortcuts, advancePhase: 'm' },
      },
      storage,
    )
    expect(loadAppSettings(storage).autoCommitRecordOnClose).toBe(false)
    expect(loadAppSettings(storage).shortcuts.advancePhase).toBe('m')

    const reset = resetAppSettings(storage)
    expect(reset).toEqual(DEFAULT_APP_SETTINGS)
    expect(loadAppSettings(storage)).toEqual(DEFAULT_APP_SETTINGS)
  })

  it('normalizes seating & phase defaults (clamping, affixes, templates) and reports custom status', () => {
    const storage = createMemoryStorage()
    expect(hasCustomNewMatchDefaults(DEFAULT_APP_SETTINGS)).toBe(false)

    const updated = updateAppSettings(
      {
        defaultSeatCount: 99,
        defaultPlayerNameTemplate: 'custom',
        defaultPlayerNamePrefix: '  座位前缀超长截断测试123  ',
        defaultPlayerNameSuffix: '位',
        initialPhaseMode: 'setup-and-night1',
      },
      storage,
    )
    expect(updated.defaultSeatCount).toBe(20)
    expect(updated.defaultPlayerNameTemplate).toBe('custom')
    expect(updated.defaultPlayerNamePrefix).toBe('座位前缀超长截断测试12')
    expect(updated.defaultPlayerNameSuffix).toBe('位')
    expect(updated.initialPhaseMode).toBe('setup-and-night1')
    expect(hasCustomNewMatchDefaults(updated)).toBe(true)
    expect(getPlayerNameFormatConfig(updated)).toEqual({
      template: 'custom',
      prefix: '座位前缀超长截断测试12',
      suffix: '位',
    })

    // Invalid stored values fall back cleanly
    storage.setItem(
      APP_SETTINGS_STORAGE_KEY,
      JSON.stringify({
        defaultSeatCount: -5,
        defaultPlayerNameTemplate: 'bogus',
        initialPhaseMode: 'bad',
      }),
    )
    const fallback = loadAppSettings(storage)
    expect(fallback.defaultSeatCount).toBe(0)
    expect(fallback.defaultPlayerNameTemplate).toBe('x-hao-player')
    expect(fallback.initialPhaseMode).toBe('setup-only')
  })
})
