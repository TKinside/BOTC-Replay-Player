/**
 * Persistent application preferences stored in browser `localStorage`.
 * Survives page refreshes and syncs across components and tabs.
 */

export const APP_SETTINGS_STORAGE_KEY = 'botc-replay-player:app-settings:v1'
export const APP_SETTINGS_CHANGE_EVENT = 'botc:app-settings-changed'

export interface AppSettings {
  /**
   * When enabled, closing the "添加记录" modal while record content has been
   * filled or selected automatically commits it into the phase log instead of
   * discarding it.
   */
  autoCommitRecordOnClose: boolean
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  autoCommitRecordOnClose: true,
}

export interface StorageLike {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage
    }
  } catch {
    // Ignore storage access errors in restricted browser contexts.
  }
  return null
}

function normalizeAppSettings(raw: unknown): AppSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_APP_SETTINGS }
  }
  const obj = raw as Record<string, unknown>
  return {
    autoCommitRecordOnClose:
      typeof obj.autoCommitRecordOnClose === 'boolean'
        ? obj.autoCommitRecordOnClose
        : DEFAULT_APP_SETTINGS.autoCommitRecordOnClose,
  }
}

export function loadAppSettings(storage?: StorageLike | null): AppSettings {
  const target = storage === undefined ? getDefaultStorage() : storage
  if (!target) return { ...DEFAULT_APP_SETTINGS }
  try {
    const raw = target.getItem(APP_SETTINGS_STORAGE_KEY)
    if (!raw) return { ...DEFAULT_APP_SETTINGS }
    return normalizeAppSettings(JSON.parse(raw))
  } catch {
    return { ...DEFAULT_APP_SETTINGS }
  }
}

export function saveAppSettings(
  settings: AppSettings,
  storage?: StorageLike | null,
): AppSettings {
  const normalized = normalizeAppSettings(settings)
  const target = storage === undefined ? getDefaultStorage() : storage
  if (target) {
    try {
      target.setItem(APP_SETTINGS_STORAGE_KEY, JSON.stringify(normalized))
    } catch {
      // Ignore quota / security storage errors gracefully.
    }
  }
  if (storage === undefined && typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent<AppSettings>(APP_SETTINGS_CHANGE_EVENT, {
        detail: normalized,
      }),
    )
  }
  return normalized
}

export function updateAppSettings(
  patch: Partial<AppSettings>,
  storage?: StorageLike | null,
): AppSettings {
  const current = loadAppSettings(storage)
  return saveAppSettings({ ...current, ...patch }, storage)
}

export function resetAppSettings(storage?: StorageLike | null): AppSettings {
  return saveAppSettings({ ...DEFAULT_APP_SETTINGS }, storage)
}
