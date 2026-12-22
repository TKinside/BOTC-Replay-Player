import { describe, expect, it } from 'vitest'
import {
  CLASSIC_EXPORT_PALETTE,
  DEFAULT_LONG_IMAGE_STYLE,
  DEFAULT_WATERMARK_TEXT,
  DEFAULT_WATERMARK_TEXT_EN,
  formatExportStyleSummary,
  getExportMetrics,
  getExportPalette,
  hasNonDefaultExportStyle,
  MAX_SCRIPT_AUTHOR_LENGTH,
  MAX_STORYTELLER_NAME_LENGTH,
  MAX_WATERMARK_TEXT_LENGTH,
  normalizeLongImageStyle,
  normalizeScriptAuthor,
  PARCHMENT_EXPORT_PALETTE,
  resolveWatermarkText,
} from './exportStyle'

describe('exportStyle', () => {
  it('provides factory defaults aligned with legacy export behavior', () => {
    expect(DEFAULT_LONG_IMAGE_STYLE).toEqual({
      exportWidth: 720,
      exportScale: 2,
      exportTheme: 'classic',
      watermarkMode: 'none',
      watermarkText: '',
      storytellerName: '',
      showScriptAuthor: true,
      showDemonBluffs: true,
      showMatchAwards: true,
      logDensity: 'standard',
      showPhaseEnLabel: true,
      showInlineRoleIcons: true,
      showPlayerStatusTags: true,
      deathMarkerStyle: 'shroud-and-strike',
    })
    expect(hasNonDefaultExportStyle(DEFAULT_LONG_IMAGE_STYLE)).toBe(false)
    expect(formatExportStyleSummary(DEFAULT_LONG_IMAGE_STYLE)).toBe(
      '720px · 2x · 经典白灰',
    )
  })

  it('keeps concrete hex/rgba colors across both palettes with zero CSS variables', () => {
    for (const palette of [CLASSIC_EXPORT_PALETTE, PARCHMENT_EXPORT_PALETTE]) {
      for (const value of Object.values(palette)) {
        expect(value).not.toContain('var(')
      }
    }
    expect(getExportPalette('classic')).toBe(CLASSIC_EXPORT_PALETTE)
    expect(getExportPalette('parchment')).toBe(PARCHMENT_EXPORT_PALETTE)
  })

  it('preserves exact standard 720px metrics and scales compact/relaxed densities', () => {
    expect(
      getExportMetrics({ exportWidth: 720, logDensity: 'standard' }),
    ).toEqual({
      width: 720,
      padX: 24,
      contentWidth: 672,
      phasePadTop: 24,
      phasePadBottom: 26,
      phaseTitleSize: 25,
      phaseSubtitleSize: 14,
      phaseHeaderGap: 16,
      bodyFontSize: 16,
      bodyLineHeight: 28,
      inlineIconSize: 20,
      eventGap: 14,
    })

    const compact = getExportMetrics({ exportWidth: 640, logDensity: 'compact' })
    const relaxed = getExportMetrics({ exportWidth: 960, logDensity: 'relaxed' })
    expect(compact.contentWidth).toBe(600)
    expect(compact.bodyLineHeight).toBeLessThan(28)
    expect(relaxed.contentWidth).toBe(896)
    expect(relaxed.bodyLineHeight).toBeGreaterThan(28)
  })

  it('normalizes invalid fields, clamps text lengths, and resolves watermark fallback', () => {
    const longWatermark = '水'.repeat(MAX_WATERMARK_TEXT_LENGTH + 15)
    const longName = 'Story'.repeat(10)
    const normalized = normalizeLongImageStyle({
      exportWidth: 1080 as never,
      exportScale: 5 as never,
      exportTheme: 'dark' as never,
      watermarkMode: 'diagonal' as never,
      watermarkText: `  ${longWatermark}\n`,
      storytellerName: `  ${longName}\r\n`,
      logDensity: 'dense' as never,
      deathMarkerStyle: 'skull' as never,
      showPhaseEnLabel: 'nope' as never,
    })

    expect(normalized.exportWidth).toBe(720)
    expect(normalized.exportScale).toBe(2)
    expect(normalized.exportTheme).toBe('classic')
    expect(normalized.watermarkMode).toBe('none')
    expect(normalized.watermarkText.length).toBe(MAX_WATERMARK_TEXT_LENGTH)
    expect(normalized.storytellerName.length).toBe(MAX_STORYTELLER_NAME_LENGTH)
    expect(normalized.showScriptAuthor).toBe(true)
    expect(normalized.showMatchAwards).toBe(true)
    expect(normalized.showDemonBluffs).toBe(true)
    expect(normalized.logDensity).toBe('standard')
    expect(normalized.deathMarkerStyle).toBe('shroud-and-strike')
    expect(normalized.showPhaseEnLabel).toBe(true)

    expect(
      normalizeLongImageStyle({ showScriptAuthor: false }).showScriptAuthor,
    ).toBe(false)
    expect(
      normalizeLongImageStyle({ showDemonBluffs: false }).showDemonBluffs,
    ).toBe(false)
    expect(
      hasNonDefaultExportStyle({
        ...DEFAULT_LONG_IMAGE_STYLE,
        showScriptAuthor: false,
      }),
    ).toBe(true)
    expect(
      hasNonDefaultExportStyle({
        ...DEFAULT_LONG_IMAGE_STYLE,
        showDemonBluffs: false,
      }),
    ).toBe(true)

    const longAuthor = 'Author'.repeat(10)
    expect(normalizeScriptAuthor(`  ${longAuthor}\r\n`).length).toBe(
      MAX_SCRIPT_AUTHOR_LENGTH,
    )
    expect(normalizeScriptAuthor('  张三\n李四  ')).toBe('张三 李四')
    expect(normalizeScriptAuthor(123)).toBe('')

    expect(resolveWatermarkText('')).toBe(DEFAULT_WATERMARK_TEXT)
    expect(resolveWatermarkText('   \n  ')).toBe(DEFAULT_WATERMARK_TEXT)
    expect(resolveWatermarkText('  钟楼小馆复盘  ')).toBe('钟楼小馆复盘')
    expect(resolveWatermarkText('', 'en')).toBe(DEFAULT_WATERMARK_TEXT_EN)
    expect(resolveWatermarkText('   \n  ', 'en')).toBe(
      DEFAULT_WATERMARK_TEXT_EN,
    )
    expect(formatExportStyleSummary(DEFAULT_LONG_IMAGE_STYLE, 'en')).toBe(
      '720px · 2x · Classic',
    )
    expect(
      formatExportStyleSummary(
        { ...DEFAULT_LONG_IMAGE_STYLE, exportTheme: 'parchment' },
        'en',
      ),
    ).toBe('720px · 2x · Parchment')
  })
})
