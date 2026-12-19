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

import enCommon from './locales/en/common.json'
import enHome from './locales/en/home.json'
import enStats from './locales/en/stats.json'
import enSettings from './locales/en/settings.json'
import enAdmin from './locales/en/admin.json'
import enEditor from './locales/en/editor.json'
import enComposer from './locales/en/composer.json'
import enExport from './locales/en/export.json'
import enImport from './locales/en/import.json'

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
] as const

export type I18nNamespace = (typeof I18N_NAMESPACES)[number]

export const resources = {
  'zh-CN': {
    common: zhCommon,
    home: zhHome,
    stats: zhStats,
    settings: zhSettings,
    admin: zhAdmin,
    editor: zhEditor,
    composer: zhComposer,
    export: zhExport,
    import: zhImport,
  },
  en: {
    common: enCommon,
    home: enHome,
    stats: enStats,
    settings: enSettings,
    admin: enAdmin,
    editor: enEditor,
    composer: enComposer,
    export: enExport,
    import: enImport,
  },
} as const

export const i18n = i18next.createInstance()

const initialLocale = resolveInitialLocale()

void i18n.init({
  resources,
  lng: initialLocale,
  fallbackLng: DEFAULT_LOCALE,
  defaultNS: 'common',
  ns: [...I18N_NAMESPACES],
  initAsync: false,
  returnEmptyString: true,
  interpolation: {
    escapeValue: false,
  },
})

/** Sync `<html lang>` and `document.title` to match the active locale. */
export function syncDocumentLocale(locale: AppLocale): void {
  if (typeof document === 'undefined') return
  document.documentElement.lang = locale
  document.title = i18n.t('common:app.documentTitle', { lng: locale })
}

syncDocumentLocale(initialLocale)

/** Return the currently active AppLocale (guaranteed `'zh-CN' | 'en'`). */
export function getCurrentLocale(): AppLocale {
  return normalizeLocale(i18n.language) ?? DEFAULT_LOCALE
}

/** Convenience helper checking whether the given (or current) locale is English. */
export function isEnglishLocale(locale?: AppLocale): boolean {
  return (locale ?? getCurrentLocale()) === 'en'
}

/**
 * Switch the active interface locale synchronously, optionally persisting to
 * `localStorage` (true by default) and syncing document metadata.
 */
export function setAppLocale(
  next: AppLocale,
  options?: { persist?: boolean },
): AppLocale {
  const normalized = normalizeLocale(next) ?? DEFAULT_LOCALE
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
