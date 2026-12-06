import { describe, expect, it } from 'vitest'
import {
  APP_SETTINGS_STORAGE_KEY,
  DEFAULT_APP_SETTINGS,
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
  })

  it('persists settings across reloads and supports partial updates', () => {
    const storage = createMemoryStorage()
    const saved = saveAppSettings({ autoCommitRecordOnClose: false }, storage)
    expect(saved).toEqual({ autoCommitRecordOnClose: false })
    expect(loadAppSettings(storage)).toEqual({ autoCommitRecordOnClose: false })

    const updated = updateAppSettings({ autoCommitRecordOnClose: true }, storage)
    expect(updated).toEqual({ autoCommitRecordOnClose: true })
    expect(loadAppSettings(storage)).toEqual({ autoCommitRecordOnClose: true })
  })

  it('gracefully recovers from malformed or partial JSON in storage', () => {
    const storage = createMemoryStorage()
    storage.setItem(APP_SETTINGS_STORAGE_KEY, '{broken json')
    expect(loadAppSettings(storage)).toEqual(DEFAULT_APP_SETTINGS)

    storage.setItem(APP_SETTINGS_STORAGE_KEY, JSON.stringify({ autoCommitRecordOnClose: 'yes' }))
    expect(loadAppSettings(storage)).toEqual(DEFAULT_APP_SETTINGS)

    storage.setItem(APP_SETTINGS_STORAGE_KEY, JSON.stringify([]))
    expect(loadAppSettings(storage)).toEqual(DEFAULT_APP_SETTINGS)
  })

  it('resets settings back to defaults', () => {
    const storage = createMemoryStorage()
    saveAppSettings({ autoCommitRecordOnClose: false }, storage)
    expect(loadAppSettings(storage).autoCommitRecordOnClose).toBe(false)

    const reset = resetAppSettings(storage)
    expect(reset).toEqual(DEFAULT_APP_SETTINGS)
    expect(loadAppSettings(storage)).toEqual(DEFAULT_APP_SETTINGS)
  })
})
