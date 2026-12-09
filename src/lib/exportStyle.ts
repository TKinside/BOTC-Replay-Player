export type ExportWidth = 640 | 720 | 960
export type ExportScale = 1 | 2 | 3
export type ExportTheme = 'classic' | 'parchment'
export type WatermarkMode = 'none' | 'footer' | 'tiled' | 'both'
export type LogDensity = 'compact' | 'standard' | 'relaxed'
export type DeathMarkerStyle = 'shroud-and-strike' | 'strike-only' | 'none'

export const EXPORT_WIDTH_OPTIONS = [640, 720, 960] as const
export const EXPORT_SCALE_OPTIONS = [1, 2, 3] as const
export const MAX_WATERMARK_TEXT_LENGTH = 40
export const MAX_STORYTELLER_NAME_LENGTH = 24
export const DEFAULT_WATERMARK_TEXT = '由《血染钟楼复盘器》生成'

export interface LogDisplayStyleConfig {
  logDensity: LogDensity
  showPhaseEnLabel: boolean
  showInlineRoleIcons: boolean
  showPlayerStatusTags: boolean
  deathMarkerStyle: DeathMarkerStyle
}

export interface LongImageStyleConfig extends LogDisplayStyleConfig {
  exportWidth: ExportWidth
  exportScale: ExportScale
  exportTheme: ExportTheme
  watermarkMode: WatermarkMode
  watermarkText: string
  storytellerName: string
}

export const DEFAULT_LOG_DISPLAY_STYLE: LogDisplayStyleConfig = {
  logDensity: 'standard',
  showPhaseEnLabel: true,
  showInlineRoleIcons: true,
  showPlayerStatusTags: true,
  deathMarkerStyle: 'shroud-and-strike',
}

export const DEFAULT_LONG_IMAGE_STYLE: LongImageStyleConfig = {
  ...DEFAULT_LOG_DISPLAY_STYLE,
  exportWidth: 720,
  exportScale: 2,
  exportTheme: 'classic',
  watermarkMode: 'none',
  watermarkText: '',
  storytellerName: '',
}

export interface ExportPalette {
  tableBg: string
  tableBgInner: string
  tableBgOuter: string
  tableNameText: string
  tableLogoFallback: string
  phaseWhite: string
  phaseNightGray: string
  phaseTitle: string
  phaseSubtitle: string
  bodyText: string
  mutedText: string
  goodBlue: string
  evilRed: string
  travelerPurple: string
  fabledGold: string
  loricTeal: string
  statusBracket: string
  gainedAbilityBracket: string
  customAbilityInk: string
  imageBorder: string
  footerBg: string
  footerBorder: string
  footerText: string
  tiledWatermark: string
  signatureLabel: string
  signatureRule: string
  signatureInk: string
}

/** Classic white/gray palette preserving historical replay long-image appearance. */
export const CLASSIC_EXPORT_PALETTE: ExportPalette = {
  tableBg: '#2b2d30',
  tableBgInner: '#36383d',
  tableBgOuter: '#242629',
  tableNameText: '#ffffff',
  tableLogoFallback: '#f5efe6',
  phaseWhite: '#ffffff',
  phaseNightGray: '#f2f2f2',
  phaseTitle: '#1f2328',
  phaseSubtitle: '#aeb4bc',
  bodyText: '#222529',
  mutedText: '#7d838c',
  goodBlue: '#2b6fd6',
  evilRed: '#c93b3b',
  travelerPurple: '#9333ea',
  fabledGold: '#d99b00',
  loricTeal: '#0d9488',
  statusBracket: '#525866',
  gainedAbilityBracket: '#525866',
  customAbilityInk: '#92400e',
  imageBorder: '#dfe3e8',
  footerBg: '#f7f8fa',
  footerBorder: '#e2e6ec',
  footerText: '#7d838c',
  tiledWatermark: 'rgba(31, 35, 40, 0.055)',
  signatureLabel: 'rgba(245, 239, 230, 0.62)',
  signatureRule: 'rgba(201, 169, 110, 0.45)',
  signatureInk: '#f5efe6',
}

/** Restrained medieval vellum grimoire palette using concrete hex/rgba colors for Canvas 2D. */
export const PARCHMENT_EXPORT_PALETTE: ExportPalette = {
  tableBg: '#2a231d',
  tableBgInner: '#3a3027',
  tableBgOuter: '#211b16',
  tableNameText: '#fbf6ec',
  tableLogoFallback: '#f5ebd8',
  phaseWhite: '#f6f1e5',
  phaseNightGray: '#ece3d0',
  phaseTitle: '#2b241d',
  phaseSubtitle: '#7c6e5c',
  bodyText: '#2b241d',
  mutedText: '#776a59',
  goodBlue: '#255387',
  evilRed: '#9e2a2b',
  travelerPurple: '#6d3f8c',
  fabledGold: '#9c7a3c',
  loricTeal: '#115e59',
  statusBracket: '#5f5344',
  gainedAbilityBracket: '#5f5344',
  customAbilityInk: '#92400e',
  imageBorder: '#cfc4ae',
  footerBg: '#eae1cd',
  footerBorder: '#cfc4ae',
  footerText: '#6b6052',
  tiledWatermark: 'rgba(43, 36, 29, 0.06)',
  signatureLabel: 'rgba(235, 223, 200, 0.68)',
  signatureRule: 'rgba(201, 169, 110, 0.55)',
  signatureInk: '#f7ecd6',
}

export function getExportPalette(theme: ExportTheme): ExportPalette {
  return theme === 'parchment'
    ? PARCHMENT_EXPORT_PALETTE
    : CLASSIC_EXPORT_PALETTE
}

export interface ExportMetrics {
  width: ExportWidth
  padX: number
  contentWidth: number
  phasePadTop: number
  phasePadBottom: number
  phaseTitleSize: number
  phaseSubtitleSize: number
  phaseHeaderGap: number
  bodyFontSize: number
  bodyLineHeight: number
  inlineIconSize: number
  eventGap: number
}

/** Resolve layout & typography metrics for Canvas 2D and preview synchronization. */
export function getExportMetrics(
  style: Pick<LongImageStyleConfig, 'exportWidth' | 'logDensity'>,
): ExportMetrics {
  const width = normalizeExportWidth(style.exportWidth)
  const density = normalizeLogDensity(style.logDensity)
  const padX = width === 640 ? 20 : width === 960 ? 32 : 24
  const contentWidth = width - padX * 2

  if (density === 'compact') {
    return {
      width,
      padX,
      contentWidth,
      phasePadTop: 18,
      phasePadBottom: 20,
      phaseTitleSize: 22,
      phaseSubtitleSize: 13,
      phaseHeaderGap: 12,
      bodyFontSize: 14,
      bodyLineHeight: 23,
      inlineIconSize: 17,
      eventGap: 9,
    }
  }

  if (density === 'relaxed') {
    return {
      width,
      padX,
      contentWidth,
      phasePadTop: 28,
      phasePadBottom: 30,
      phaseTitleSize: 27,
      phaseSubtitleSize: 15,
      phaseHeaderGap: 18,
      bodyFontSize: 17,
      bodyLineHeight: 32,
      inlineIconSize: 21,
      eventGap: 18,
    }
  }

  return {
    width,
    padX,
    contentWidth,
    phasePadTop: 24,
    phasePadBottom: 26,
    phaseTitleSize: 25,
    phaseSubtitleSize: 14,
    phaseHeaderGap: 16,
    bodyFontSize: 16,
    bodyLineHeight: 28,
    inlineIconSize: 20,
    eventGap: 14,
  }
}

export function normalizeExportWidth(raw: unknown): ExportWidth {
  if (raw === 640 || raw === 720 || raw === 960) return raw
  return DEFAULT_LONG_IMAGE_STYLE.exportWidth
}

export function normalizeExportScale(raw: unknown): ExportScale {
  if (raw === 1 || raw === 2 || raw === 3) return raw
  return DEFAULT_LONG_IMAGE_STYLE.exportScale
}

export function normalizeExportTheme(raw: unknown): ExportTheme {
  if (raw === 'classic' || raw === 'parchment') return raw
  return DEFAULT_LONG_IMAGE_STYLE.exportTheme
}

export function normalizeWatermarkMode(raw: unknown): WatermarkMode {
  if (
    raw === 'none' ||
    raw === 'footer' ||
    raw === 'tiled' ||
    raw === 'both'
  ) {
    return raw
  }
  return DEFAULT_LONG_IMAGE_STYLE.watermarkMode
}

export function normalizeWatermarkText(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_LONG_IMAGE_STYLE.watermarkText
  return raw.replace(/\r?\n/g, ' ').trim().slice(0, MAX_WATERMARK_TEXT_LENGTH)
}

export function normalizeStorytellerName(raw: unknown): string {
  if (typeof raw !== 'string') return DEFAULT_LONG_IMAGE_STYLE.storytellerName
  return raw
    .replace(/\r?\n/g, ' ')
    .trim()
    .slice(0, MAX_STORYTELLER_NAME_LENGTH)
}

export function normalizeLogDensity(raw: unknown): LogDensity {
  if (raw === 'compact' || raw === 'standard' || raw === 'relaxed') return raw
  return DEFAULT_LOG_DISPLAY_STYLE.logDensity
}

export function normalizeDeathMarkerStyle(raw: unknown): DeathMarkerStyle {
  if (
    raw === 'shroud-and-strike' ||
    raw === 'strike-only' ||
    raw === 'none'
  ) {
    return raw
  }
  return DEFAULT_LOG_DISPLAY_STYLE.deathMarkerStyle
}

export function normalizeLogDisplayStyle(
  raw?: Partial<LogDisplayStyleConfig> | null,
): LogDisplayStyleConfig {
  if (!raw) return { ...DEFAULT_LOG_DISPLAY_STYLE }
  return {
    logDensity: normalizeLogDensity(raw.logDensity),
    showPhaseEnLabel:
      typeof raw.showPhaseEnLabel === 'boolean'
        ? raw.showPhaseEnLabel
        : DEFAULT_LOG_DISPLAY_STYLE.showPhaseEnLabel,
    showInlineRoleIcons:
      typeof raw.showInlineRoleIcons === 'boolean'
        ? raw.showInlineRoleIcons
        : DEFAULT_LOG_DISPLAY_STYLE.showInlineRoleIcons,
    showPlayerStatusTags:
      typeof raw.showPlayerStatusTags === 'boolean'
        ? raw.showPlayerStatusTags
        : DEFAULT_LOG_DISPLAY_STYLE.showPlayerStatusTags,
    deathMarkerStyle: normalizeDeathMarkerStyle(raw.deathMarkerStyle),
  }
}

export function normalizeLongImageStyle(
  raw?: Partial<LongImageStyleConfig> | null,
): LongImageStyleConfig {
  const display = normalizeLogDisplayStyle(raw)
  if (!raw) return { ...DEFAULT_LONG_IMAGE_STYLE }
  return {
    ...display,
    exportWidth: normalizeExportWidth(raw.exportWidth),
    exportScale: normalizeExportScale(raw.exportScale),
    exportTheme: normalizeExportTheme(raw.exportTheme),
    watermarkMode: normalizeWatermarkMode(raw.watermarkMode),
    watermarkText: normalizeWatermarkText(raw.watermarkText),
    storytellerName: normalizeStorytellerName(raw.storytellerName),
  }
}

export function resolveWatermarkText(raw: string): string {
  const clean = raw.replace(/\r?\n/g, ' ').trim()
  return clean.length > 0
    ? clean.slice(0, MAX_WATERMARK_TEXT_LENGTH)
    : DEFAULT_WATERMARK_TEXT
}

export function formatExportStyleSummary(style: LongImageStyleConfig): string {
  const themeLabel = style.exportTheme === 'parchment' ? '古卷羊皮纸' : '经典白灰'
  return `${style.exportWidth}px · ${style.exportScale}x · ${themeLabel}`
}

export function hasNonDefaultExportStyle(
  style: LongImageStyleConfig,
): boolean {
  return (
    style.exportWidth !== DEFAULT_LONG_IMAGE_STYLE.exportWidth ||
    style.exportScale !== DEFAULT_LONG_IMAGE_STYLE.exportScale ||
    style.exportTheme !== DEFAULT_LONG_IMAGE_STYLE.exportTheme ||
    style.watermarkMode !== DEFAULT_LONG_IMAGE_STYLE.watermarkMode ||
    style.watermarkText !== DEFAULT_LONG_IMAGE_STYLE.watermarkText ||
    style.storytellerName !== DEFAULT_LONG_IMAGE_STYLE.storytellerName ||
    style.logDensity !== DEFAULT_LONG_IMAGE_STYLE.logDensity ||
    style.showPhaseEnLabel !== DEFAULT_LONG_IMAGE_STYLE.showPhaseEnLabel ||
    style.showInlineRoleIcons !== DEFAULT_LONG_IMAGE_STYLE.showInlineRoleIcons ||
    style.showPlayerStatusTags !== DEFAULT_LONG_IMAGE_STYLE.showPlayerStatusTags ||
    style.deathMarkerStyle !== DEFAULT_LONG_IMAGE_STYLE.deathMarkerStyle
  )
}
