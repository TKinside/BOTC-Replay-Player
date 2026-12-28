import { afterEach, describe, expect, it, vi } from 'vitest'
import { enResources } from './enResources'
import {
  DEFAULT_LOCALE,
  I18N_NAMESPACES,
  detectBrowserLocale,
  ensureLocaleLoaded,
  getCurrentLocale,
  i18n,
  isEnglishLocale,
  isLocaleLoaded,
  normalizeLocale,
  resources,
  resolveInitialLocale,
  setAppLocale,
  setAppLocaleAsync,
  tStatic,
} from './index'

function collectLeafKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = []
  for (const key of Object.keys(obj).sort()) {
    const val = obj[key]
    const path = prefix ? `${prefix}.${key}` : key
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      keys.push(...collectLeafKeys(val as Record<string, unknown>, path))
    } else {
      keys.push(path)
    }
  }
  return keys
}

describe('i18n runtime & resource parity', () => {
  afterEach(() => {
    setAppLocale('zh-CN', { persist: false })
  })

  it('normalizes BCP-47 locale variants cleanly', () => {
    expect(normalizeLocale('zh')).toBe('zh-CN')
    expect(normalizeLocale('zh-CN')).toBe('zh-CN')
    expect(normalizeLocale('zh-TW')).toBe('zh-CN')
    expect(normalizeLocale('en')).toBe('en')
    expect(normalizeLocale('en-US')).toBe('en')
    expect(normalizeLocale('en_GB')).toBe('en')
    expect(normalizeLocale('fr-FR')).toBeNull()
    expect(normalizeLocale('')).toBeNull()
  })

  it('defaults to zh-CN in Node/Vitest environment without navigator or window', () => {
    expect(DEFAULT_LOCALE).toBe('zh-CN')
    expect(detectBrowserLocale()).toBe('zh-CN')
    expect(resolveInitialLocale()).toBe('zh-CN')
    expect(getCurrentLocale()).toBe('zh-CN')
    expect(isEnglishLocale()).toBe(false)
  })

  it('ignores Node globalThis.navigator when window is undefined', () => {
    vi.stubGlobal('navigator', { language: 'en-US', languages: ['en-US'] })
    try {
      expect(detectBrowserLocale()).toBe('zh-CN')
      expect(resolveInitialLocale()).toBe('zh-CN')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('switches locale synchronously via setAppLocale and asynchronously via setAppLocaleAsync', async () => {
    await ensureLocaleLoaded('en')
    expect(isLocaleLoaded('zh-CN')).toBe(true)
    expect(isLocaleLoaded('en')).toBe(true)

    setAppLocale('en', { persist: false })
    expect(getCurrentLocale()).toBe('en')
    expect(isEnglishLocale()).toBe(true)
    expect(tStatic('common:app.title')).toBe("Storyteller's Folio")

    const switchedBack = await setAppLocaleAsync('zh-CN', { persist: false })
    expect(switchedBack).toBe('zh-CN')
    expect(getCurrentLocale()).toBe('zh-CN')
    expect(isEnglishLocale()).toBe(false)
    expect(tStatic('common:app.title')).toBe('说书人手札')
    expect(tStatic('stats:kpi.playersUnit', undefined, 'en')).toBe('')

    const switchedEn = await setAppLocaleAsync('en', { persist: false })
    expect(switchedEn).toBe('en')
    expect(tStatic('common:app.title')).toBe("Storyteller's Folio")
  })

  it('maintains identical leaf keys across zh-CN and en in every namespace', async () => {
    await ensureLocaleLoaded('en')
    for (const ns of I18N_NAMESPACES) {
      const zhKeys = collectLeafKeys(
        resources['zh-CN'][ns] as unknown as Record<string, unknown>,
      )
      const enKeys = collectLeafKeys(
        enResources[ns] as unknown as Record<string, unknown>,
      )
      expect(enKeys, `key parity mismatch in namespace "${ns}"`).toEqual(zhKeys)
      expect(i18n.hasResourceBundle('en', ns)).toBe(true)
      expect(i18n.hasResourceBundle('zh-CN', ns)).toBe(true)
    }
  })
})
