import { useCallback, useEffect, useState } from 'react'
import {
  APP_SETTINGS_CHANGE_EVENT,
  APP_SETTINGS_STORAGE_KEY,
  loadAppSettings,
  resetAppSettings,
  updateAppSettings,
  type AppSettings,
} from '../lib/appSettings'

/**
 * React hook for reading and mutating persistent application settings.
 * Automatically stays in sync across components in the same tab and across browser tabs.
 */
export function useAppSettings() {
  const [settings, setSettings] = useState<AppSettings>(() => loadAppSettings())

  useEffect(() => {
    const handleSameTabChange = (event: Event) => {
      const detail = (event as CustomEvent<AppSettings>).detail
      if (detail) {
        setSettings(detail)
      } else {
        setSettings(loadAppSettings())
      }
    }

    const handleCrossTabChange = (event: StorageEvent) => {
      if (event.key === null || event.key === APP_SETTINGS_STORAGE_KEY) {
        setSettings(loadAppSettings())
      }
    }

    window.addEventListener(APP_SETTINGS_CHANGE_EVENT, handleSameTabChange)
    window.addEventListener('storage', handleCrossTabChange)
    return () => {
      window.removeEventListener(APP_SETTINGS_CHANGE_EVENT, handleSameTabChange)
      window.removeEventListener('storage', handleCrossTabChange)
    }
  }, [])

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    const next = updateAppSettings(patch)
    setSettings(next)
    return next
  }, [])

  const resetSettings = useCallback(() => {
    const next = resetAppSettings()
    setSettings(next)
    return next
  }, [])

  return {
    settings,
    updateSettings,
    resetSettings,
  }
}
