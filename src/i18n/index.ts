import i18next from 'i18next'
import './types'
import {
  DEFAULT_LOCALE,
  LOCALE_CHANGE_EVENT,
  normalizeLocale,
  resolveInitialLocale,
  saveStoredLocale,
  type AppLocale,
} from './locale'

import zhCommon from './locales/zh-CN/common.json'
import zhHome from './locales/zh-CN/home.json'
import zhStats from './locales/zh-CN/stats.json'
import zhSettings from './locales/zh-CN/settings.json'
import zhAdmin from './locales/zh-CN/admin.json'
import zhEditor from './locales/zh-CN/editor.json'
import zhComposer from './locales/zh-CN/composer.json'
import zhExport from './locales/zh-CN/export.json'
import zhImport from './locales/zh-CN/import.json'
import zhMaker from './locales/zh-CN/maker.json'

export * from './locale'
export type { AppI18nResources } from './types'

export const I18N_NAMESPACES = [
  'common',
  'home',
  'stats',
  'settings',
  'admin',
  'editor',
  'composer',
  'export',
  'import',
  'maker',
] as const

export type I18nNamespace = (typeof I18N_NAMESPACES)[number]

export const zhResources = {
  common: zhCommon,
  home: zhHome,
  stats: zhStats,
  settings: zhSettings,
  admin: zhAdmin,
  editor: zhEditor,
  composer: zhComposer,
  export: zhExport,
  import: zhImport,
  maker: zhMaker,
} as const

export const resources = {
  'zh-CN': zhResources,
} as const

export const i18n = i18next.createInstance()

const initialLocale = resolveInitialLocale()

void i18n.init({
  resources: {
    'zh-CN': zhResources,
  },
  lng: initialLocale === 'en' ? DEFAULT_LOCALE : initialLocale,
  fallbackLng: DEFAULT_LOCALE,
  defaultNS: 'common',
  ns: [...I18N_NAMESPACES],
  initAsync: false,
  returnEmptyString: true,
  interpolation: {
    escapeValue: false,
  },
})

let enLoaded = false
let enLoadPromise: Promise<void> | null = null
let localeSwitchSeq = 0

/** Returns true when all translation namespaces for `locale` are loaded in i18next. */
export function isLocaleLoaded(locale: AppLocale): boolean {
  if (locale === 'zh-CN') return true
  return enLoaded
}

/**
 * Idempotently lazy-load all 9 namespaces for the given locale.
 * `zh-CN` is bundled statically; `en` is dynamically imported on demand.
 */
export function ensureLocaleLoaded(locale: AppLocale): Promise<void> {
  if (locale !== 'en' || enLoaded) {
    return Promise.resolve()
  }
  if (!enLoadPromise) {
    enLoadPromise = import('./enResources')
      .then(({ enResources }) => {
        for (const ns of I18N_NAMESPACES) {
          i18n.addResourceBundle('en', ns, enResources[ns], true, true)
        }
        enLoaded = true
      })
      .catch((err) => {
        enLoadPromise = null
        throw err
      })
  }
  return enLoadPromise
}

/** Sync `<html lang>` and `document.title` to match the active locale. */
export function syncDocumentLocale(locale: AppLocale): void {
  if (typeof document === 'undefined') return
  document.documentElement.lang = locale
  document.title = i18n.t('common:app.documentTitle', { lng: locale })
}

syncDocumentLocale(initialLocale === 'en' && !enLoaded ? DEFAULT_LOCALE : initialLocale)

/** Return the currently active AppLocale (guaranteed `'zh-CN' | 'en'`). */
export function getCurrentLocale(): AppLocale {
  return normalizeLocale(i18n.language) ?? DEFAULT_LOCALE
}

/** Convenience helper checking whether the given (or current) locale is English. */
export function isEnglishLocale(locale?: AppLocale): boolean {
  return (locale ?? getCurrentLocale()) === 'en'
}

function applyLocaleSync(
  normalized: AppLocale,
  options?: { persist?: boolean },
): AppLocale {
  if (i18n.language !== normalized) {
    void i18n.changeLanguage(normalized)
  }
  if (options?.persist !== false) {
    saveStoredLocale(normalized)
  }
  syncDocumentLocale(normalized)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(LOCALE_CHANGE_EVENT, { detail: normalized }),
    )
  }
  return normalized
}

/**
 * Switch the active interface locale synchronously when already loaded.
 * If switching to `'en'` before its chunk is loaded, triggers dynamic loading
 * and completes the switch once the bundle arrives.
 */
export function setAppLocale(
  next: AppLocale,
  options?: { persist?: boolean },
): AppLocale {
  const normalized = normalizeLocale(next) ?? DEFAULT_LOCALE
  const seq = ++localeSwitchSeq
  if (normalized === 'en' && !enLoaded) {
    if (options?.persist !== false) {
      saveStoredLocale(normalized)
    }
    void ensureLocaleLoaded('en').then(() => {
      if (seq !== localeSwitchSeq) return
      applyLocaleSync(normalized, options)
    })
    return normalized
  }
  return applyLocaleSync(normalized, options)
}

/**
 * Ensure the target locale's resource bundle is loaded, then switch to it.
 */
export async function setAppLocaleAsync(
  next: AppLocale,
  options?: { persist?: boolean },
): Promise<AppLocale> {
  const normalized = normalizeLocale(next) ?? DEFAULT_LOCALE
  await ensureLocaleLoaded(normalized)
  return setAppLocale(normalized, options)
}

/**
 * Pure-TS translation helper for `domain`, `lib`, and `adapters` modules
 * without React dependencies.
 */
export function tStatic(
  key: string,
  options?: Record<string, unknown>,
  locale?: AppLocale,
): string {
  const lng = locale ?? getCurrentLocale()
  const raw = i18n.t(key as never, { ...(options ?? {}), lng } as never)
  return typeof raw === 'string' ? raw : String(raw)
}
