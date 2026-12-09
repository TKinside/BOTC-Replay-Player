import {
  DEFAULT_PLAYER_NAME_FORMAT,
  MAX_PLAYER_NAME_AFFIX_LENGTH,
  MAX_QUICK_ADD_BATCH,
  normalizePlayerNameAffix,
  type PlayerNameFormatConfig,
  type PlayerNameTemplate,
} from '@/lib/quickAddPlayers'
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

export type InitialPhaseMode = 'setup-only' | 'setup-and-night1' | 'night1-only'

export const SEAT_COUNT_PRESETS = [0, 7, 10, 12, 15] as const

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
  /** Default number of placeholder seats generated when creating a new match (0 = empty table). */
  defaultSeatCount: number
  /** Default player naming template for new matches and quick-add seats. */
  defaultPlayerNameTemplate: PlayerNameTemplate
  /** Custom prefix used when `defaultPlayerNameTemplate === 'custom'`. */
  defaultPlayerNamePrefix: string
  /** Custom suffix used when `defaultPlayerNameTemplate === 'custom'`. */
  defaultPlayerNameSuffix: string
  /** Initial phases generated when creating a new match. */
  initialPhaseMode: InitialPhaseMode
}

export const DEFAULT_APP_SETTINGS: AppSettings = {
  autoCommitRecordOnClose: true,
  nightGuidedAutoAdvance: true,
  lastNominateVoterMode: 'none',
  enableQuickPickDigits: true,
  shortcuts: { ...DEFAULT_LOG_SHORTCUTS },
  motionLevel: DEFAULT_MOTION_LEVEL,
  defaultSeatCount: 0,
  defaultPlayerNameTemplate: DEFAULT_PLAYER_NAME_FORMAT.template,
  defaultPlayerNamePrefix: '',
  defaultPlayerNameSuffix: '',
  initialPhaseMode: 'setup-only',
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

export function normalizeDefaultSeatCount(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) {
    return DEFAULT_APP_SETTINGS.defaultSeatCount
  }
  return Math.min(MAX_QUICK_ADD_BATCH, Math.max(0, Math.floor(raw)))
}

export function normalizePlayerNameTemplate(raw: unknown): PlayerNameTemplate {
  if (
    raw === 'x-hao-player' ||
    raw === 'x-hao' ||
    raw === 'player-x' ||
    raw === 'custom'
  ) {
    return raw
  }
  return DEFAULT_APP_SETTINGS.defaultPlayerNameTemplate
}

export function normalizeInitialPhaseMode(raw: unknown): InitialPhaseMode {
  if (
    raw === 'setup-only' ||
    raw === 'setup-and-night1' ||
    raw === 'night1-only'
  ) {
    return raw
  }
  return DEFAULT_APP_SETTINGS.initialPhaseMode
}

export function getPlayerNameFormatConfig(
  settings: Pick<
    AppSettings,
    | 'defaultPlayerNameTemplate'
    | 'defaultPlayerNamePrefix'
    | 'defaultPlayerNameSuffix'
  >,
): PlayerNameFormatConfig {
  return {
    template: settings.defaultPlayerNameTemplate,
    prefix: settings.defaultPlayerNamePrefix,
    suffix: settings.defaultPlayerNameSuffix,
  }
}

export function hasCustomNewMatchDefaults(settings: AppSettings): boolean {
  return (
    settings.defaultSeatCount > 0 ||
    settings.defaultPlayerNameTemplate !==
      DEFAULT_APP_SETTINGS.defaultPlayerNameTemplate ||
    settings.initialPhaseMode !== DEFAULT_APP_SETTINGS.initialPhaseMode ||
    (settings.defaultPlayerNameTemplate === 'custom' &&
      (Boolean(settings.defaultPlayerNamePrefix) ||
        Boolean(settings.defaultPlayerNameSuffix)))
  )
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
    defaultSeatCount: normalizeDefaultSeatCount(obj.defaultSeatCount),
    defaultPlayerNameTemplate: normalizePlayerNameTemplate(
      obj.defaultPlayerNameTemplate,
    ),
    defaultPlayerNamePrefix:
      typeof obj.defaultPlayerNamePrefix === 'string'
        ? normalizePlayerNameAffix(obj.defaultPlayerNamePrefix).slice(
            0,
            MAX_PLAYER_NAME_AFFIX_LENGTH,
          )
        : DEFAULT_APP_SETTINGS.defaultPlayerNamePrefix,
    defaultPlayerNameSuffix:
      typeof obj.defaultPlayerNameSuffix === 'string'
        ? normalizePlayerNameAffix(obj.defaultPlayerNameSuffix).slice(
            0,
            MAX_PLAYER_NAME_AFFIX_LENGTH,
          )
        : DEFAULT_APP_SETTINGS.defaultPlayerNameSuffix,
    initialPhaseMode: normalizeInitialPhaseMode(obj.initialPhaseMode),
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
