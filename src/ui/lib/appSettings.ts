import {
  DEFAULT_LOG_SHORTCUTS,
  normalizeLogShortcuts,
  type LogShortcutMap,
} from './logShortcuts'
import {
  DEFAULT_MOTION_LEVEL,
  normalizeMotionLevel,
  type MotionLevel,
} from './motionPrefs'
import type { NominateVoterRecordMode } from './recordFlowHistory'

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
  /**
   * When enabled in Night-Order guided recording, committing a player's log
   * automatically switches to the next unlogged alive actor in night order.
   */
  nightGuidedAutoAdvance: boolean
  /** Remembers the last selected nomination voter-recording radio mode. */
  lastNominateVoterMode: NominateVoterRecordMode
  /** Enables 1-9 digit quick picking inside desktop record modals. */
  enableQuickPickDigits: boolean
  /** Configurable desktop keyboard shortcuts for log toolbar and composer. */
  shortcuts: LogShortcutMap
  /** Animation intensity: immersive / narrative-only / off. */
  motionLevel: MotionLevel
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  autoCommitRecordOnClose: true,
  nightGuidedAutoAdvance: true,
  lastNominateVoterMode: 'none',
  enableQuickPickDigits: true,
  shortcuts: { ...DEFAULT_LOG_SHORTCUTS },
  motionLevel: DEFAULT_MOTION_LEVEL,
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

function normalizeNominateVoterMode(raw: unknown): NominateVoterRecordMode {
  if (raw === 'none' || raw === 'show' || raw === 'stats-only') {
    return raw
  }
  return DEFAULT_APP_SETTINGS.lastNominateVoterMode
}

function normalizeAppSettings(raw: unknown): AppSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ...DEFAULT_APP_SETTINGS,
      shortcuts: { ...DEFAULT_LOG_SHORTCUTS },
    }
  }
  const obj = raw as Record<string, unknown>
  return {
    autoCommitRecordOnClose:
      typeof obj.autoCommitRecordOnClose === 'boolean'
        ? obj.autoCommitRecordOnClose
        : DEFAULT_APP_SETTINGS.autoCommitRecordOnClose,
    nightGuidedAutoAdvance:
      typeof obj.nightGuidedAutoAdvance === 'boolean'
        ? obj.nightGuidedAutoAdvance
        : DEFAULT_APP_SETTINGS.nightGuidedAutoAdvance,
    lastNominateVoterMode: normalizeNominateVoterMode(obj.lastNominateVoterMode),
    enableQuickPickDigits:
      typeof obj.enableQuickPickDigits === 'boolean'
        ? obj.enableQuickPickDigits
        : DEFAULT_APP_SETTINGS.enableQuickPickDigits,
    shortcuts: normalizeLogShortcuts(obj.shortcuts),
    motionLevel: normalizeMotionLevel(obj.motionLevel),
  }
}

export function loadAppSettings(storage?: StorageLike | null): AppSettings {
  const target = storage === undefined ? getDefaultStorage() : storage
  if (!target) {
    return {
      ...DEFAULT_APP_SETTINGS,
      shortcuts: { ...DEFAULT_LOG_SHORTCUTS },
    }
  }
  try {
    const raw = target.getItem(APP_SETTINGS_STORAGE_KEY)
    if (!raw) {
      return {
        ...DEFAULT_APP_SETTINGS,
        shortcuts: { ...DEFAULT_LOG_SHORTCUTS },
      }
    }
    return normalizeAppSettings(JSON.parse(raw))
  } catch {
    return {
      ...DEFAULT_APP_SETTINGS,
      shortcuts: { ...DEFAULT_LOG_SHORTCUTS },
    }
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
  return saveAppSettings(
    {
      ...current,
      ...patch,
      shortcuts: patch.shortcuts
        ? normalizeLogShortcuts(patch.shortcuts)
        : current.shortcuts,
    },
    storage,
  )
}

export function resetAppSettings(storage?: StorageLike | null): AppSettings {
  return saveAppSettings(
    {
      ...DEFAULT_APP_SETTINGS,
      shortcuts: { ...DEFAULT_LOG_SHORTCUTS },
    },
    storage,
  )
}
