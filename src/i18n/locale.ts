export type AppLocale = 'zh-CN' | 'en'

export const DEFAULT_LOCALE: AppLocale = 'zh-CN'
export const SUPPORTED_LOCALES: readonly AppLocale[] = ['zh-CN', 'en']
export const LOCALE_STORAGE_KEY = 'botc-replay-player:locale:v1'
export const LOCALE_CHANGE_EVENT = 'botc:locale-changed'

/** Map any BCP-47 / shorthand locale string to a supported AppLocale. */
export function normalizeLocale(raw: unknown): AppLocale | null {
  if (typeof raw !== 'string') return null
  const lower = raw.trim().toLowerCase()
  if (!lower) return null
  if (lower === 'zh' || lower.startsWith('zh-') || lower.startsWith('zh_')) {
    return 'zh-CN'
  }
  if (lower === 'en' || lower.startsWith('en-') || lower.startsWith('en_')) {
    return 'en'
  }
  return null
}

/** Detect browser UI language; defaults to `zh-CN` in non-browser/Node environments. */
export function detectBrowserLocale(): AppLocale {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return DEFAULT_LOCALE
  }
  const primary =
    Array.isArray(navigator.languages) && navigator.languages.length > 0
      ? navigator.languages[0]
      : navigator.language
  if (!primary || !primary.trim()) {
    return DEFAULT_LOCALE
  }
  return primary.trim().toLowerCase().startsWith('zh') ? 'zh-CN' : 'en'
}

/** Read manually persisted user locale from localStorage, returning null if unset or unavailable. */
export function loadStoredLocale(): AppLocale | null {
  if (typeof window === 'undefined') return null
  try {
    return normalizeLocale(window.localStorage.getItem(LOCALE_STORAGE_KEY))
  } catch {
    return null
  }
}

/** Persist selected locale into localStorage (silent no-op in Node/restricted contexts). */
export function saveStoredLocale(locale: AppLocale): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(LOCALE_STORAGE_KEY, locale)
  } catch {
    // Ignore storage quota or private-mode security errors
  }
}

/** Resolve initial startup locale: persisted user choice > browser language > zh-CN. */
export function resolveInitialLocale(): AppLocale {
  return loadStoredLocale() ?? detectBrowserLocale()
}
