import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  getCurrentLocale,
  i18n,
  I18N_NAMESPACES,
  LOCALE_CHANGE_EVENT,
  LOCALE_STORAGE_KEY,
  normalizeLocale,
  setAppLocale,
  syncDocumentLocale,
  type AppLocale,
  type I18nNamespace,
} from '@/i18n'

/**
 * Subscribe React components to active locale changes (both in-app switches
 * and cross-tab localStorage updates).
 */
export function useLocale<
  const N extends I18nNamespace | readonly I18nNamespace[] = typeof I18N_NAMESPACES,
>(ns?: N) {
  const { t, i18n: i18nInstance } = useTranslation<N>(
    (ns ?? I18N_NAMESPACES) as N,
  )
  const [locale, setLocaleState] = useState<AppLocale>(() => getCurrentLocale())

  useEffect(() => {
    const sync = () => {
      const next = getCurrentLocale()
      setLocaleState(next)
      syncDocumentLocale(next)
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key !== LOCALE_STORAGE_KEY) return
      const next = normalizeLocale(e.newValue)
      if (next && next !== getCurrentLocale()) {
        setAppLocale(next, { persist: false })
      }
      sync()
    }

    i18nInstance.on('languageChanged', sync)
    window.addEventListener(LOCALE_CHANGE_EVENT, sync)
    window.addEventListener('storage', onStorage)
    return () => {
      i18nInstance.off('languageChanged', sync)
      window.removeEventListener(LOCALE_CHANGE_EVENT, sync)
      window.removeEventListener('storage', onStorage)
    }
  }, [i18nInstance])

  const setLocale = useCallback((next: AppLocale) => {
    const applied = setAppLocale(next, { persist: true })
    setLocaleState(applied)
  }, [])

  const toggleLocale = useCallback(() => {
    const next: AppLocale = getCurrentLocale() === 'zh-CN' ? 'en' : 'zh-CN'
    setLocale(next)
  }, [setLocale])

  return {
    locale,
    isEn: locale === 'en',
    setLocale,
    toggleLocale,
    t,
    i18n,
  }
}
