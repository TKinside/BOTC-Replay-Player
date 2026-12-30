import type {
  MakerBorderLineStyle,
  MakerCornerOrnamentId,
  MakerDesignPatternChoice,
  MakerIllustratedCornerId,
  MakerThemeCategoryId,
} from './types'

export type MakerPatternId =
  | 'none'
  | 'parchment'
  | 'linen'
  | 'diamond-grid'
  | 'starfield'
  | 'ink-clouds'
  | 'botanical-dots'
  | 'gothic-arch'
  | 'art-deco'
  | 'waves'
  | 'hex-grid'
  | 'ledger-lines'

export type MakerFrameId =
  | 'none'
  | 'single'
  | 'double'
  | 'filigree'
  | 'corner-ticks'
  | 'scroll-edge'
  | 'ornate-brass'

export interface MakerThemeInset {
  top: number
  right: number
  bottom: number
  left: number
}

export interface MakerThemeVeil {
  inset: MakerThemeInset
  opacity: number
  feather: number
  radius: number
}

export type MakerThemeImageFit = 'cover' | 'fill'

export interface MakerThemeSpec {
  id: string
  nameZh: string
  nameEn: string
  category: Exclude<MakerThemeCategoryId, 'all'>
  /** Optional local WebP backdrop relative to `public/maker-themes/` */
  imageFile?: string
  /** Optional dedicated CSS/SVG background pattern for procedural themes */
  pattern: MakerPatternId
  frame: MakerFrameId
  /** How illustrated artwork maps inside the sheet body (`fill` keeps 4-edge framed borders intact). */
  imageFit: MakerThemeImageFit
  /** Calibrated front-sheet illustration opacity (0–100) so artwork never overpowers role text. */
  frontIllustrationOpacity: number
  /** Calibrated back-cover illustration opacity (0–100) keeping covers vibrant. */
  backIllustrationOpacity: number
  /** Safe padding inside the sheet body (A4 baseline px) keeping text clear of ornate edges. */
  frontContentInset: MakerThemeInset
  /** Optional feathered paper reading veil rendered between illustration and role text on Front sheet. */
  frontVeil: MakerThemeVeil | null
  /** High-contrast default title lettering gradient applied when switching to this theme. */
  titleColors: { start: string; end: string }
  isDark?: boolean
  paperBgColor: string
  inkColor: string
  mutedColor: string
  accentColor: string
  nightStripBgColor: string
  nightStripTextColor: string
  borderColor: string
  factionColors: {
    townsfolk: string
    outsider: string
    minion: string
    demon: string
    traveler: string
    fabled: string
    loric: string
  }
  previewGradient: string
}

const DEFAULT_CONTENT_INSET: MakerThemeInset = { top: 28, right: 32, bottom: 24, left: 32 }

export function hexToRgba(hex: string, alpha: number): string {
  const clamped = Math.max(0, Math.min(1, alpha))
  const clean = hex.trim().replace(/^#/, '')
  if (/^[0-9a-f]{3}$/i.test(clean)) {
    const r = Number.parseInt(clean[0]! + clean[0]!, 16)
    const g = Number.parseInt(clean[1]! + clean[1]!, 16)
    const b = Number.parseInt(clean[2]! + clean[2]!, 16)
    return `rgba(${r}, ${g}, ${b}, ${clamped})`
  }
  if (/^[0-9a-f]{6}$/i.test(clean)) {
    const r = Number.parseInt(clean.slice(0, 2), 16)
    const g = Number.parseInt(clean.slice(2, 4), 16)
    const b = Number.parseInt(clean.slice(4, 6), 16)
    return `rgba(${r}, ${g}, ${b}, ${clamped})`
  }
  return `rgba(246, 241, 229, ${clamped})`
}

export function scaleInsetForDimensions(
  inset: MakerThemeInset,
  widthPx: number,
  heightPx: number,
): MakerThemeInset {
  const sx = Math.max(0.68, Math.min(1.1, widthPx / 794))
  const sy = Math.max(0.72, Math.min(1.1, heightPx / 1123))
  return {
    top: Math.round(inset.top * sy),
    right: Math.round(inset.right * sx),
    bottom: Math.round(inset.bottom * sy),
    left: Math.round(inset.left * sx),
  }
}

export function resolveBackIllustrationOpacity(
  theme: MakerThemeSpec,
  sliderPct: number,
  hasCustomBackImage: boolean,
): number {
  const clampedPct = Math.max(0, Math.min(100, sliderPct))
  if (clampedPct <= 0) return 0
  if (hasCustomBackImage) return clampedPct / 100
  const ratio = Math.min(1, clampedPct / Math.max(1, theme.frontIllustrationOpacity))
  return Math.min(0.95, Math.max(clampedPct / 100, (theme.backIllustrationOpacity / 100) * ratio))
}

export function resolveEffectiveFrontVeilOpacity(
  theme: MakerThemeSpec,
  veilOpacityOverride: number | null | undefined,
): number {
  if (typeof veilOpacityOverride === 'number' && Number.isFinite(veilOpacityOverride)) {
    return Math.max(0, Math.min(1, veilOpacityOverride / 100))
  }
  return theme.frontVeil?.opacity ?? 0
}

export const MAKER_ASSET_VERSION = '20261230'

const BASE = typeof import.meta !== 'undefined' && import.meta.env?.BASE_URL
  ? import.meta.env.BASE_URL
  : '/'

export function resolveThemeImageUrl(theme: MakerThemeSpec): string | null {
  if (!theme.imageFile) return null
  const cleanBase = BASE.endsWith('/') ? BASE : `${BASE}/`
  return `${cleanBase}maker-themes/${theme.imageFile}`
}

const DEFAULT_LIGHT_FACTIONS = {
  townsfolk: '#26547C',
  outsider: '#2D6B66',
  minion: '#9B4828',
  demon: '#8E2A2A',
  traveler: '#6B4C7A',
  fabled: '#8F6A1E',
  loric: '#3B6E4C',
}

const DEFAULT_DARK_FACTIONS = {
  townsfolk: '#7FB7E8',
  outsider: '#72CFC6',
  minion: '#E99B6B',
  demon: '#EE7B7B',
  traveler: '#C4A0DF',
  fabled: '#E6C16E',
  loric: '#8FD4A4',
}

function makeLight(
  id: string,
  nameZh: string,
  nameEn: string,
  category: Exclude<MakerThemeCategoryId, 'all'>,
  opts: {
    imageFile?: string
    pattern?: MakerPatternId
    frame?: MakerFrameId
    imageFit?: MakerThemeImageFit
    frontIllustrationOpacity?: number
    backIllustrationOpacity?: number
    frontContentInset?: MakerThemeInset
    frontVeil?: MakerThemeVeil | null
    titleColors?: { start: string; end: string }
    paperBgColor: string
    inkColor?: string
    mutedColor?: string
    accentColor: string
    nightStripBgColor: string
    nightStripTextColor?: string
    borderColor?: string
    previewGradient: string
  },
): MakerThemeSpec {
  return {
    id,
    nameZh,
    nameEn,
    category,
    imageFile: opts.imageFile,
    pattern: opts.pattern ?? 'parchment',
    frame: opts.frame ?? 'double',
    imageFit: opts.imageFit ?? 'cover',
    frontIllustrationOpacity: opts.frontIllustrationOpacity ?? (opts.imageFile ? 52 : 80),
    backIllustrationOpacity: opts.backIllustrationOpacity ?? (opts.imageFile ? 90 : 85),
    frontContentInset: opts.frontContentInset ?? DEFAULT_CONTENT_INSET,
    frontVeil: opts.frontVeil ?? null,
    titleColors: opts.titleColors ?? { start: opts.inkColor ?? '#2E231B', end: '#17110D' },
    isDark: false,
    paperBgColor: opts.paperBgColor,
    inkColor: opts.inkColor ?? '#282018',
    mutedColor: opts.mutedColor ?? '#625648',
    accentColor: opts.accentColor,
    nightStripBgColor: opts.nightStripBgColor,
    nightStripTextColor: opts.nightStripTextColor ?? '#FBF8F0',
    borderColor: opts.borderColor ?? opts.accentColor,
    factionColors: DEFAULT_LIGHT_FACTIONS,
    previewGradient: opts.previewGradient,
  }
}

function makeDark(
  id: string,
  nameZh: string,
  nameEn: string,
  category: Exclude<MakerThemeCategoryId, 'all'>,
  opts: {
    imageFile?: string
    pattern?: MakerPatternId
    frame?: MakerFrameId
    imageFit?: MakerThemeImageFit
    frontIllustrationOpacity?: number
    backIllustrationOpacity?: number
    frontContentInset?: MakerThemeInset
    frontVeil?: MakerThemeVeil | null
    titleColors?: { start: string; end: string }
    paperBgColor: string
    inkColor?: string
    mutedColor?: string
    accentColor: string
    nightStripBgColor: string
    nightStripTextColor?: string
    borderColor?: string
    previewGradient: string
    factionColors?: MakerThemeSpec['factionColors']
  },
): MakerThemeSpec {
  return {
    id,
    nameZh,
    nameEn,
    category,
    imageFile: opts.imageFile,
    pattern: opts.pattern ?? 'starfield',
    frame: opts.frame ?? 'filigree',
    imageFit: opts.imageFit ?? 'cover',
    frontIllustrationOpacity: opts.frontIllustrationOpacity ?? (opts.imageFile ? 72 : 80),
    backIllustrationOpacity: opts.backIllustrationOpacity ?? (opts.imageFile ? 92 : 85),
    frontContentInset: opts.frontContentInset ?? DEFAULT_CONTENT_INSET,
    frontVeil: opts.frontVeil ?? null,
    titleColors: opts.titleColors ?? { start: '#F2E5C6', end: opts.accentColor },
    isDark: true,
    paperBgColor: opts.paperBgColor,
    inkColor: opts.inkColor ?? '#F2ECE0',
    mutedColor: opts.mutedColor ?? '#B8AFA0',
    accentColor: opts.accentColor,
    nightStripBgColor: opts.nightStripBgColor,
    nightStripTextColor: opts.nightStripTextColor ?? '#F7F2E8',
    borderColor: opts.borderColor ?? opts.accentColor,
    factionColors: opts.factionColors ?? DEFAULT_DARK_FACTIONS,
    previewGradient: opts.previewGradient,
  }
}

/** 50 curated zero-external-link themes across 7 categories (15 original WebP backdrops + 35 procedural SVG themes). */
export const MAKER_THEMES: readonly MakerThemeSpec[] = [
  // === 1. classic 钟楼·经典羊皮 (8) ===
  makeLight('vellum-grimoire', '古卷羊皮手札', 'Vellum Grimoire', 'classic', {
    imageFile: 'vellum-grimoire.webp', pattern: 'none', frame: 'ornate-brass',
    imageFit: 'fill', frontIllustrationOpacity: 34, backIllustrationOpacity: 92,
    frontContentInset: { top: 44, right: 36, bottom: 40, left: 36 },
    frontVeil: { inset: { top: 34, right: 28, bottom: 32, left: 28 }, opacity: 0.84, feather: 30, radius: 12 },
    titleColors: { start: '#3B2618', end: '#1F1610' },
    paperBgColor: '#F6F1E5', accentColor: '#8E3B36', nightStripBgColor: '#3E3328',
    previewGradient: 'linear-gradient(135deg,#EDE3CD,#FBF7EE)',
  }),
  makeLight('vellum-botanical', '炼金草药典籍', 'Apothecary Botanical', 'classic', {
    imageFile: 'vellum-botanical.webp', pattern: 'none', frame: 'filigree',
    imageFit: 'fill', frontIllustrationOpacity: 32, backIllustrationOpacity: 90,
    frontContentInset: { top: 44, right: 38, bottom: 42, left: 38 },
    frontVeil: { inset: { top: 34, right: 30, bottom: 32, left: 30 }, opacity: 0.84, feather: 30, radius: 12 },
    titleColors: { start: '#2D4529', end: '#1B2C19' },
    paperBgColor: '#F4F1E4', accentColor: '#4E6B47', nightStripBgColor: '#344632',
    previewGradient: 'linear-gradient(135deg,#E2E6D5,#FAF7ED)',
  }),
  makeLight('classic-folio', '说书人经典米纸', 'Classic Folio', 'classic', {
    pattern: 'parchment', frame: 'double',
    paperBgColor: '#F5EFE0', accentColor: '#8E3B36', nightStripBgColor: '#44352A',
    previewGradient: 'linear-gradient(135deg,#EAE0C9,#FAF5E9)',
  }),
  makeLight('classic-oak-ledger', '橡木古账本', 'Oak Ledger', 'classic', {
    pattern: 'ledger-lines', frame: 'single',
    paperBgColor: '#F1E8D5', accentColor: '#7A5428', nightStripBgColor: '#4B3726',
    previewGradient: 'linear-gradient(135deg,#DFCFAF,#F6EFE1)',
  }),
  makeLight('classic-rose-wax', '封蜡玫瑰手稿', 'Rose Wax Seal', 'classic', {
    pattern: 'linen', frame: 'filigree',
    paperBgColor: '#F6ECE9', accentColor: '#8A3138', nightStripBgColor: '#4C2529',
    previewGradient: 'linear-gradient(135deg,#EAD5D1,#FCF5F3)',
  }),
  makeLight('classic-slate-ink', '烟青石板档案', 'Slate Archive', 'classic', {
    pattern: 'linen', frame: 'corner-ticks',
    paperBgColor: '#ECEFF1', accentColor: '#35536B', nightStripBgColor: '#263848',
    previewGradient: 'linear-gradient(135deg,#D6DFE5,#F5F8FA)',
  }),
  makeLight('classic-brass-compass', '黄铜罗盘手记', 'Brass Compass', 'classic', {
    pattern: 'diamond-grid', frame: 'ornate-brass',
    paperBgColor: '#F4ECDA', accentColor: '#9C7A3C', nightStripBgColor: '#3C3325',
    previewGradient: 'linear-gradient(135deg,#E7D7B5,#FAF4E7)',
  }),
  makeLight('classic-ivory-press', '象牙活字印刷', 'Ivory Letterpress', 'classic', {
    pattern: 'parchment', frame: 'double',
    paperBgColor: '#FAF7F0', accentColor: '#2E2A26', nightStripBgColor: '#2B2520',
    previewGradient: 'linear-gradient(135deg,#ECE7DB,#FFFFFF)',
  }),

  // === 2. gothic 哥特·暗夜教堂 (8) ===
  makeLight('gothic-cathedral', '哥特暗影教堂', 'Gothic Cathedral', 'gothic', {
    imageFile: 'gothic-cathedral.webp', pattern: 'none', frame: 'filigree',
    imageFit: 'cover', frontIllustrationOpacity: 28, backIllustrationOpacity: 88,
    frontContentInset: { top: 46, right: 36, bottom: 44, left: 36 },
    frontVeil: { inset: { top: 36, right: 28, bottom: 34, left: 28 }, opacity: 0.86, feather: 34, radius: 14 },
    titleColors: { start: '#332925', end: '#191412' },
    paperBgColor: '#EFECE6', accentColor: '#4B3C36', nightStripBgColor: '#262020',
    previewGradient: 'linear-gradient(135deg,#C8BFB5,#F3EFE9)',
  }),
  makeLight('gothic-clocktower', '午夜维多利亚钟楼', 'Midnight Clocktower', 'gothic', {
    imageFile: 'gothic-clocktower.webp', pattern: 'none', frame: 'ornate-brass',
    imageFit: 'cover', frontIllustrationOpacity: 28, backIllustrationOpacity: 88,
    frontContentInset: { top: 46, right: 34, bottom: 44, left: 34 },
    frontVeil: { inset: { top: 36, right: 26, bottom: 36, left: 26 }, opacity: 0.86, feather: 34, radius: 14 },
    titleColors: { start: '#1E2E40', end: '#101A26' },
    paperBgColor: '#EDF0F4', accentColor: '#2F4358', nightStripBgColor: '#1E2A38',
    previewGradient: 'linear-gradient(135deg,#B8C5D4,#F2F5F8)',
  }),
  makeLight('gothic-crimson-velvet', '绯红暗夜丝绒', 'Crimson Velvet', 'gothic', {
    imageFile: 'gothic-crimson-velvet.webp', pattern: 'none', frame: 'filigree',
    imageFit: 'fill', frontIllustrationOpacity: 30, backIllustrationOpacity: 90,
    frontContentInset: { top: 48, right: 38, bottom: 44, left: 38 },
    frontVeil: { inset: { top: 38, right: 30, bottom: 34, left: 30 }, opacity: 0.86, feather: 32, radius: 14 },
    titleColors: { start: '#6E1B22', end: '#360D11' },
    paperBgColor: '#F5ECEA', accentColor: '#7A1F28', nightStripBgColor: '#3D1419',
    previewGradient: 'linear-gradient(135deg,#6A2029,#F2E6E4)',
  }),
  makeDark('gothic-obsidian', '黑曜石墓园', 'Obsidian Crypt', 'gothic', {
    pattern: 'gothic-arch', frame: 'filigree',
    titleColors: { start: '#EFE0BE', end: '#B89B63' },
    paperBgColor: '#1B1A1E', accentColor: '#B89B63', nightStripBgColor: '#0F0E12',
    previewGradient: 'linear-gradient(135deg,#121116,#2C2930)',
  }),
  makeDark('gothic-blood-moon', '猩红血月夜', 'Blood Moon', 'gothic', {
    pattern: 'starfield', frame: 'double',
    titleColors: { start: '#F8CFCB', end: '#D46A6E' },
    paperBgColor: '#201316', accentColor: '#C95A5E', nightStripBgColor: '#130A0C',
    previewGradient: 'linear-gradient(135deg,#2B0E14,#4E1F25)',
  }),
  makeDark('gothic-crypt-fog', '幽雾古堡', 'Castle Fog', 'gothic', {
    pattern: 'diamond-grid', frame: 'corner-ticks',
    titleColors: { start: '#E8EEF4', end: '#A6B8C8' },
    paperBgColor: '#1F2429', accentColor: '#98A8B8', nightStripBgColor: '#13181C',
    previewGradient: 'linear-gradient(135deg,#171B1F,#363F48)',
  }),
  makeLight('gothic-silver-candle', '银烛修道院', 'Silver Abbey', 'gothic', {
    pattern: 'gothic-arch', frame: 'single',
    paperBgColor: '#F0EFF0', accentColor: '#4E4A56', nightStripBgColor: '#2A2730',
    previewGradient: 'linear-gradient(135deg,#D4D1D8,#F7F6F8)',
  }),
  makeDark('gothic-violet-mass', '紫曜午夜弥撒', 'Violet Mass', 'gothic', {
    pattern: 'gothic-arch', frame: 'ornate-brass',
    titleColors: { start: '#EFE4FA', end: '#BC9CD4' },
    paperBgColor: '#1F1826', accentColor: '#B494CC', nightStripBgColor: '#120D18',
    previewGradient: 'linear-gradient(135deg,#1A1224,#3E2D4C)',
  }),

  // === 3. guofeng 国风·水墨青瓷 (8) ===
  makeLight('guofeng-ink-mountain', '水墨烟岚远山', 'Ink Mountains', 'guofeng', {
    imageFile: 'guofeng-ink-mountain.webp', pattern: 'none', frame: 'scroll-edge',
    imageFit: 'cover', frontIllustrationOpacity: 32, backIllustrationOpacity: 88,
    frontContentInset: { top: 42, right: 34, bottom: 44, left: 34 },
    frontVeil: { inset: { top: 32, right: 24, bottom: 34, left: 24 }, opacity: 0.84, feather: 34, radius: 14 },
    titleColors: { start: '#242220', end: '#0F0E0D' },
    paperBgColor: '#F5F3EC', accentColor: '#3A3A3A', nightStripBgColor: '#2B2B2B',
    previewGradient: 'linear-gradient(135deg,#C8C6BE,#F8F6F0)',
  }),
  makeLight('guofeng-celadon', '青瓷烟雨江南', 'Celadon Rain', 'guofeng', {
    imageFile: 'guofeng-celadon.webp', pattern: 'none', frame: 'scroll-edge',
    imageFit: 'cover', frontIllustrationOpacity: 34, backIllustrationOpacity: 88,
    frontContentInset: { top: 42, right: 34, bottom: 44, left: 34 },
    frontVeil: { inset: { top: 32, right: 24, bottom: 34, left: 24 }, opacity: 0.82, feather: 32, radius: 14 },
    titleColors: { start: '#244C47', end: '#142D2A' },
    paperBgColor: '#EFF5F2', accentColor: '#3B6E68', nightStripBgColor: '#254743',
    previewGradient: 'linear-gradient(135deg,#BFD8D2,#F4F8F6)',
  }),
  makeLight('guofeng-huadeng', '华灯初上古街', 'Lantern Street', 'guofeng', {
    imageFile: 'guofeng-huadeng.webp', pattern: 'none', frame: 'scroll-edge',
    imageFit: 'cover', frontIllustrationOpacity: 30, backIllustrationOpacity: 88,
    frontContentInset: { top: 42, right: 34, bottom: 44, left: 34 },
    frontVeil: { inset: { top: 32, right: 24, bottom: 34, left: 24 }, opacity: 0.86, feather: 34, radius: 14 },
    titleColors: { start: '#7E2C1B', end: '#42170E' },
    paperBgColor: '#F8EFE0', accentColor: '#A8422D', nightStripBgColor: '#4A241A',
    previewGradient: 'linear-gradient(135deg,#E6BF8D,#FAF2E4)',
  }),
  makeLight('guofeng-crimson-scroll', '朱砂宫廷古卷', 'Cinnabar Scroll', 'guofeng', {
    imageFile: 'guofeng-crimson-scroll.webp', pattern: 'none', frame: 'ornate-brass',
    imageFit: 'fill', frontIllustrationOpacity: 36, backIllustrationOpacity: 94,
    frontContentInset: { top: 52, right: 44, bottom: 48, left: 44 },
    frontVeil: { inset: { top: 42, right: 36, bottom: 38, left: 36 }, opacity: 0.84, feather: 28, radius: 10 },
    titleColors: { start: '#7D1E1A', end: '#420F0D' },
    paperBgColor: '#F7EFE5', accentColor: '#9E2B25', nightStripBgColor: '#5B1A16',
    previewGradient: 'linear-gradient(135deg,#B84639,#F7EFE4)',
  }),
  makeLight('guofeng-xuan-jade', '宣纸玉竹', 'Xuan Jade', 'guofeng', {
    pattern: 'ink-clouds', frame: 'scroll-edge',
    paperBgColor: '#F4F3EB', accentColor: '#4F6B54', nightStripBgColor: '#2D3F31',
    previewGradient: 'linear-gradient(135deg,#DCE3D6,#F7F6EF)',
  }),
  makeLight('guofeng-blue-porcelain', '青花瓷韵', 'Blue Porcelain', 'guofeng', {
    pattern: 'waves', frame: 'double',
    paperBgColor: '#F3F6FA', accentColor: '#244A7C', nightStripBgColor: '#1B365A',
    previewGradient: 'linear-gradient(135deg,#C4D5EA,#F7FAFD)',
  }),
  makeLight('guofeng-amber-tea', '秋茗松烟', 'Amber Tea', 'guofeng', {
    pattern: 'linen', frame: 'scroll-edge',
    paperBgColor: '#F5ECE0', accentColor: '#8A5226', nightStripBgColor: '#4A2D18',
    previewGradient: 'linear-gradient(135deg,#E2C6A5,#FAF3EA)',
  }),
  makeDark('guofeng-midnight-silk', '玄青织金', 'Midnight Silk', 'guofeng', {
    pattern: 'ink-clouds', frame: 'ornate-brass',
    titleColors: { start: '#F4E0AE', end: '#C7A258' },
    paperBgColor: '#141B24', accentColor: '#D2B16E', nightStripBgColor: '#0B1016',
    previewGradient: 'linear-gradient(135deg,#101722,#25364A)',
  }),

  // === 4. astral 星象·炼金秘典 (7) ===
  makeLight('astral-orrery', '浑天星象仪', 'Celestial Orrery', 'astral', {
    imageFile: 'astral-orrery.webp', pattern: 'none', frame: 'ornate-brass',
    imageFit: 'fill', frontIllustrationOpacity: 32, backIllustrationOpacity: 92,
    frontContentInset: { top: 44, right: 36, bottom: 42, left: 36 },
    frontVeil: { inset: { top: 34, right: 28, bottom: 32, left: 28 }, opacity: 0.84, feather: 30, radius: 12 },
    titleColors: { start: '#223652', end: '#131F30' },
    paperBgColor: '#F2F1EC', accentColor: '#2E4362', nightStripBgColor: '#1D2B40',
    previewGradient: 'linear-gradient(135deg,#CFD7E2,#F6F5F0)',
  }),
  makeLight('astral-tarot', '秘术金色星盘', 'Golden Tarot', 'astral', {
    imageFile: 'astral-tarot.webp', pattern: 'none', frame: 'filigree',
    imageFit: 'fill', frontIllustrationOpacity: 34, backIllustrationOpacity: 94,
    frontContentInset: { top: 46, right: 40, bottom: 44, left: 40 },
    frontVeil: { inset: { top: 36, right: 32, bottom: 34, left: 32 }, opacity: 0.84, feather: 30, radius: 10 },
    titleColors: { start: '#252C48', end: '#14192B' },
    paperBgColor: '#EEF0F4', accentColor: '#8F6B28', nightStripBgColor: '#202640',
    previewGradient: 'linear-gradient(135deg,#2E3659,#E9EBF0)',
  }),
  makeDark('astral-deep-cosmos', '深空星图', 'Deep Cosmos', 'astral', {
    pattern: 'starfield', frame: 'ornate-brass',
    titleColors: { start: '#F6E4B0', end: '#C9A858' },
    paperBgColor: '#121829', accentColor: '#D7B971', nightStripBgColor: '#0A0E1A',
    previewGradient: 'linear-gradient(135deg,#0B1120,#212F54)',
  }),
  makeDark('astral-eclipse', '日蚀曜金', 'Solar Eclipse', 'astral', {
    pattern: 'art-deco', frame: 'double',
    titleColors: { start: '#FBE09E', end: '#D49E3B' },
    paperBgColor: '#181619', accentColor: '#E0AE4B', nightStripBgColor: '#0E0D0F',
    previewGradient: 'linear-gradient(135deg,#1A1614,#42331E)',
  }),
  makeLight('astral-moon-pearl', '月华银霜', 'Moon Pearl', 'astral', {
    pattern: 'starfield', frame: 'filigree',
    paperBgColor: '#F2F3F8', accentColor: '#4A5580', nightStripBgColor: '#283052',
    previewGradient: 'linear-gradient(135deg,#D5DAEE,#F7F8FC)',
  }),
  makeLight('astral-alchemy', '炼金阵典籍', 'Alchemy Codex', 'astral', {
    pattern: 'art-deco', frame: 'ornate-brass',
    paperBgColor: '#F6F0E4', accentColor: '#946224', nightStripBgColor: '#3B2814',
    previewGradient: 'linear-gradient(135deg,#E7D2B1,#FBF6EC)',
  }),
  makeDark('astral-nebula', '紫晶星云', 'Amethyst Nebula', 'astral', {
    pattern: 'starfield', frame: 'corner-ticks',
    titleColors: { start: '#F2E7FE', end: '#BD9CE8' },
    paperBgColor: '#1A152C', accentColor: '#BFA1EC', nightStripBgColor: '#100C1C',
    previewGradient: 'linear-gradient(135deg,#1C1536,#3E2A5C)',
  }),

  // === 5. fantasy 奇幻·绘本蒸汽 (7) ===
  makeLight('fantasy-enchanted-forest', '迷雾精灵古林', 'Enchanted Forest', 'fantasy', {
    imageFile: 'fantasy-enchanted-forest.webp', pattern: 'none', frame: 'filigree',
    imageFit: 'cover', frontIllustrationOpacity: 32, backIllustrationOpacity: 88,
    frontContentInset: { top: 44, right: 34, bottom: 44, left: 34 },
    frontVeil: { inset: { top: 34, right: 24, bottom: 34, left: 24 }, opacity: 0.84, feather: 34, radius: 14 },
    titleColors: { start: '#264830', end: '#15291B' },
    paperBgColor: '#F0F4EE', accentColor: '#3E6B4B', nightStripBgColor: '#24402C',
    previewGradient: 'linear-gradient(135deg,#C4DAC6,#F4F8F2)',
  }),
  makeLight('fantasy-steampunk', '蒸汽黄铜齿轮', 'Steampunk Brass', 'fantasy', {
    imageFile: 'fantasy-steampunk.webp', pattern: 'none', frame: 'ornate-brass',
    imageFit: 'fill', frontIllustrationOpacity: 32, backIllustrationOpacity: 90,
    frontContentInset: { top: 44, right: 36, bottom: 42, left: 36 },
    frontVeil: { inset: { top: 34, right: 28, bottom: 32, left: 28 }, opacity: 0.86, feather: 32, radius: 12 },
    titleColors: { start: '#5E3A19', end: '#2E1C0B' },
    paperBgColor: '#F3ECE0', accentColor: '#8B5A2B', nightStripBgColor: '#3D2B1A',
    previewGradient: 'linear-gradient(135deg,#D7B98E,#F7F1E6)',
  }),
  makeLight('storybook-fairytale', '暮光童话小镇', 'Twilight Fairytale', 'fantasy', {
    imageFile: 'storybook-fairytale.webp', pattern: 'none', frame: 'double',
    imageFit: 'cover', frontIllustrationOpacity: 30, backIllustrationOpacity: 88,
    frontContentInset: { top: 44, right: 34, bottom: 44, left: 34 },
    frontVeil: { inset: { top: 34, right: 24, bottom: 34, left: 24 }, opacity: 0.85, feather: 34, radius: 14 },
    titleColors: { start: '#4E3452', end: '#2A1B2C' },
    paperBgColor: '#F6F0E8', accentColor: '#6D4C6E', nightStripBgColor: '#362B45',
    previewGradient: 'linear-gradient(135deg,#D5C5DC,#FAF4EC)',
  }),
  makeLight('fantasy-ocean-chart', '深海航海图', 'Ocean Chart', 'fantasy', {
    pattern: 'waves', frame: 'corner-ticks',
    paperBgColor: '#ECF4F6', accentColor: '#1F5C70', nightStripBgColor: '#143A47',
    previewGradient: 'linear-gradient(135deg,#B8D8E0,#F2F8FA)',
  }),
  makeLight('fantasy-amber-desert', '沙海遗迹', 'Desert Ruins', 'fantasy', {
    pattern: 'diamond-grid', frame: 'double',
    paperBgColor: '#F8EFE0', accentColor: '#A66424', nightStripBgColor: '#523114',
    previewGradient: 'linear-gradient(135deg,#E7C89C,#FCF6EC)',
  }),
  makeLight('fantasy-frost-pine', '凛冬霜松', 'Frost Pine', 'fantasy', {
    pattern: 'botanical-dots', frame: 'single',
    paperBgColor: '#F1F6FA', accentColor: '#3B6487', nightStripBgColor: '#213B52',
    previewGradient: 'linear-gradient(135deg,#CBE0F0,#F7FAFD)',
  }),
  makeDark('fantasy-emerald-wood', '翡翠幽林', 'Emerald Glade', 'fantasy', {
    pattern: 'botanical-dots', frame: 'filigree',
    titleColors: { start: '#D4F0DC', end: '#84BF9A' },
    paperBgColor: '#13221C', accentColor: '#8FC8A4', nightStripBgColor: '#0A1410',
    previewGradient: 'linear-gradient(135deg,#0E1E18,#264438)',
  }),

  // === 6. cyber 现代·赛博霓虹 (6) ===
  makeDark('modern-cyber-neon', '赛博霓虹夜城', 'Cyber Neon', 'cyber', {
    imageFile: 'modern-cyber-neon.webp', pattern: 'none', frame: 'corner-ticks',
    imageFit: 'fill', frontIllustrationOpacity: 36, backIllustrationOpacity: 92,
    frontContentInset: { top: 46, right: 38, bottom: 44, left: 38 },
    frontVeil: { inset: { top: 36, right: 30, bottom: 34, left: 30 }, opacity: 0.80, feather: 28, radius: 10 },
    titleColors: { start: '#6CE8F7', end: '#38A9CC' },
    paperBgColor: '#0E1525', accentColor: '#3DD9EB', nightStripBgColor: '#070B14',
    previewGradient: 'linear-gradient(135deg,#0F1A38,#2B1842)',
    factionColors: {
      townsfolk: '#54D2FF', outsider: '#6EE7B7', minion: '#F9A8D4',
      demon: '#FB7185', traveler: '#C084FC', fabled: '#FDE047', loric: '#86EFAC',
    },
  }),
  makeDark('cyber-matrix', '暗绿终端', 'Matrix Terminal', 'cyber', {
    pattern: 'hex-grid', frame: 'corner-ticks',
    titleColors: { start: '#B8F7CC', end: '#4ADE80' },
    paperBgColor: '#0C1612', accentColor: '#4ADE80', nightStripBgColor: '#060B09',
    previewGradient: 'linear-gradient(135deg,#091811,#163828)',
  }),
  makeDark('cyber-amber-noir', '银翼琥珀', 'Amber Noir', 'cyber', {
    pattern: 'hex-grid', frame: 'double',
    titleColors: { start: '#FDE2A0', end: '#E59718' },
    paperBgColor: '#161412', accentColor: '#F59E0B', nightStripBgColor: '#0B0A09',
    previewGradient: 'linear-gradient(135deg,#1C1814,#47341B)',
  }),
  makeLight('cyber-blueprint', '工程蓝图', 'Blueprint', 'cyber', {
    pattern: 'diamond-grid', frame: 'corner-ticks',
    paperBgColor: '#EAF2FB', accentColor: '#1D4ED8', nightStripBgColor: '#1E3A8A',
    previewGradient: 'linear-gradient(135deg,#BFDBFE,#EFF6FF)',
  }),
  makeLight('cyber-swiss-poster', '瑞士海报红黑', 'Swiss Poster', 'cyber', {
    pattern: 'ledger-lines', frame: 'single',
    paperBgColor: '#FAFAFA', accentColor: '#DC2626', nightStripBgColor: '#18181B',
    previewGradient: 'linear-gradient(135deg,#E4E4E7,#FFFFFF)',
  }),
  makeDark('cyber-synthwave', '合成波落日', 'Synthwave', 'cyber', {
    pattern: 'art-deco', frame: 'single',
    titleColors: { start: '#FCC8E4', end: '#EA6DAE' },
    paperBgColor: '#1D1230', accentColor: '#F472B6', nightStripBgColor: '#10091B',
    previewGradient: 'linear-gradient(135deg,#2A154A,#64265D)',
  }),

  // === 7. minimal 极简·省墨打印 (6) ===
  makeLight('minimal-ink-saver', '省墨纯白', 'Ink-Saver White', 'minimal', {
    pattern: 'none', frame: 'single',
    paperBgColor: '#FFFFFF', accentColor: '#2C2C2C', nightStripBgColor: '#2C2C2C',
    previewGradient: 'linear-gradient(135deg,#F3F4F6,#FFFFFF)',
  }),
  makeLight('minimal-warm-print', '护眼暖白打印', 'Warm Print', 'minimal', {
    pattern: 'none', frame: 'single',
    paperBgColor: '#FCFAF5', accentColor: '#52483F', nightStripBgColor: '#3D352E',
    previewGradient: 'linear-gradient(135deg,#F2EDE3,#FFFFFF)',
  }),
  makeLight('minimal-newsprint', '复古报纸灰', 'Newsprint', 'minimal', {
    pattern: 'linen', frame: 'double',
    paperBgColor: '#F2F1EE', accentColor: '#3B3B3B', nightStripBgColor: '#222222',
    previewGradient: 'linear-gradient(135deg,#DEDCD7,#F6F5F3)',
  }),
  makeLight('minimal-sage-line', '极简苔绿', 'Sage Line', 'minimal', {
    pattern: 'none', frame: 'corner-ticks',
    paperBgColor: '#F8FAF8', accentColor: '#3F6249', nightStripBgColor: '#2C4433',
    previewGradient: 'linear-gradient(135deg,#DCE6DE,#FFFFFF)',
  }),
  makeLight('minimal-crimson-rule', '朱线极简', 'Crimson Rule', 'minimal', {
    pattern: 'none', frame: 'double',
    paperBgColor: '#FFFFFF', accentColor: '#8E3B36', nightStripBgColor: '#6B2A26',
    previewGradient: 'linear-gradient(135deg,#F2DDD9,#FFFFFF)',
  }),
  makeLight('minimal-navy-rule', '藏青线框', 'Navy Frame', 'minimal', {
    pattern: 'none', frame: 'corner-ticks',
    paperBgColor: '#F9FBFD', accentColor: '#234066', nightStripBgColor: '#1B314F',
    previewGradient: 'linear-gradient(135deg,#D6E1EE,#FFFFFF)',
  }),
]

export const MAKER_THEME_CATEGORIES: readonly {
  id: MakerThemeCategoryId
  labelZh: string
  labelEn: string
}[] = [
  { id: 'all', labelZh: '全部', labelEn: 'All' },
  { id: 'classic', labelZh: '钟楼·经典', labelEn: 'Classic' },
  { id: 'gothic', labelZh: '哥特·暗夜', labelEn: 'Gothic' },
  { id: 'guofeng', labelZh: '国风·水墨', labelEn: 'Guofeng' },
  { id: 'astral', labelZh: '星象·秘典', labelEn: 'Astral' },
  { id: 'fantasy', labelZh: '奇幻·蒸汽', labelEn: 'Fantasy' },
  { id: 'cyber', labelZh: '现代·赛博', labelEn: 'Cyber' },
  { id: 'minimal', labelZh: '极简·省墨', labelEn: 'Minimal' },
]

export function getMakerTheme(themeId: string): MakerThemeSpec {
  const fixedId = themeId === 'gothic-cathedral' ? 'gothic-cathedral' : themeId
  return MAKER_THEMES.find((t) => t.id === fixedId) ?? MAKER_THEMES[0]!
}

export interface MakerIllustratedOrnamentSpec {
  id: MakerIllustratedCornerId
  nameZh: string
  nameEn: string
  file: string
  categoryHint: string
}

/** 12 full-color transparent RGBA WebP corner ornament sets under `public/maker-ornaments/`. */
export const MAKER_ILLUSTRATED_ORNAMENTS: readonly MakerIllustratedOrnamentSpec[] = [
  { id: 'art-rust-clockwork', nameZh: '锈钟齿轮', nameEn: 'Clockwork', file: 'rust-clockwork.webp', categoryHint: '蒸汽' },
  { id: 'art-crimson-rose', nameZh: '绯月玫瑰', nameEn: 'Crimson Rose', file: 'crimson-rose.webp', categoryHint: '哥特' },
  { id: 'art-astral-compass', nameZh: '群星罗盘', nameEn: 'Astrolabe', file: 'astral-compass.webp', categoryHint: '星象' },
  { id: 'art-winter-plum', nameZh: '寒梅红梅', nameEn: 'Winter Plum', file: 'winter-plum.webp', categoryHint: '国风' },
  { id: 'art-merlin-laurel', nameZh: '梅林月桂', nameEn: 'Laurel', file: 'merlin-laurel.webp', categoryHint: '经典' },
  { id: 'art-pine-cloud', nameZh: '青松云纹', nameEn: 'Pine Cloud', file: 'pine-cloud.webp', categoryHint: '国风' },
  { id: 'art-baroque-gold', nameZh: '巴洛克金叶', nameEn: 'Baroque Gold', file: 'baroque-gold.webp', categoryHint: '典籍' },
  { id: 'art-gothic-spire', nameZh: '哥特尖塔', nameEn: 'Gothic Spire', file: 'gothic-spire.webp', categoryHint: '哥特' },
  { id: 'art-cyber-neon', nameZh: '赛博霓虹', nameEn: 'Cyber Neon', file: 'cyber-neon.webp', categoryHint: '赛博' },
  { id: 'art-fairytale-vine', nameZh: '童话花藤', nameEn: 'Fairytale Vine', file: 'fairytale-vine.webp', categoryHint: '奇幻' },
  { id: 'art-abyss-tentacle', nameZh: '深海触手', nameEn: 'Abyss Kraken', file: 'abyss-tentacle.webp', categoryHint: '航海' },
  { id: 'art-plague-herb', nameZh: '瘟疫草药', nameEn: 'Apothecary', file: 'plague-herb.webp', categoryHint: '炼金' },
]

export function isIllustratedCornerOrnament(id: string): id is MakerIllustratedCornerId {
  return id.startsWith('art-') && MAKER_ILLUSTRATED_ORNAMENTS.some((o) => o.id === id)
}

export function resolveOrnamentImageUrl(id: string): string | null {
  const spec = MAKER_ILLUSTRATED_ORNAMENTS.find((o) => o.id === id)
  if (!spec) return null
  const cleanBase = BASE.endsWith('/') ? BASE : `${BASE}/`
  return `${cleanBase}maker-ornaments/${spec.file}?v=${MAKER_ASSET_VERSION}`
}

export interface MakerPaperPreset {
  id: string
  labelZh: string
  labelEn: string
  hex: string | null
}

/** 9 quick paper base color presets (matching Dogyupi & Merlin ink-saving / tinted paper options). */
export const MAKER_PAPER_PRESETS: readonly MakerPaperPreset[] = [
  { id: 'auto', labelZh: '跟随主题', labelEn: 'Follow Theme', hex: null },
  { id: 'white', labelZh: '纯白 · 极简省墨', labelEn: 'Pure White', hex: '#FFFFFF' },
  { id: 'ivory', labelZh: '象牙白 · 柔和护眼', labelEn: 'Soft Ivory', hex: '#FCFAF5' },
  { id: 'xuan', labelZh: '宣纸米白 · 国风温润', labelEn: 'Xuan Paper', hex: '#F7F2E7' },
  { id: 'parchment', labelZh: '羊皮暖米 · 复古纸感', labelEn: 'Warm Parchment', hex: '#F2E7D0' },
  { id: 'tea', labelZh: '古卷茶黄 · 手稿质感', labelEn: 'Aged Tea', hex: '#EAE0C8' },
  { id: 'celadon-grey', labelZh: '月白青灰 · 清冷素雅', labelEn: 'Mist Slate', hex: '#EEF2F5' },
  { id: 'sage', labelZh: '雾霭浅绿 · 清新自然', labelEn: 'Pale Sage', hex: '#EDF3EE' },
  { id: 'obsidian', labelZh: '暗夜炭墨 · 深色秘典', labelEn: 'Night Ink', hex: '#1B1A1E' },
]

export const MAKER_PATTERN_OPTIONS: readonly {
  id: MakerDesignPatternChoice
  labelZh: string
  labelEn: string
}[] = [
  { id: 'auto', labelZh: '跟随主题底纹', labelEn: 'Follow Theme' },
  { id: 'none', labelZh: '无底纹（纯净省墨）', labelEn: 'None' },
  { id: 'parchment', labelZh: '羊皮肌理', labelEn: 'Parchment' },
  { id: 'linen', labelZh: '亚麻织纹', labelEn: 'Linen' },
  { id: 'diamond-grid', labelZh: '西式菱格', labelEn: 'Diamond Grid' },
  { id: 'starfield', labelZh: '秘典星点', labelEn: 'Starfield' },
  { id: 'ink-clouds', labelZh: '中式云波', labelEn: 'Ink Clouds' },
  { id: 'botanical-dots', labelZh: '草木点纹', labelEn: 'Botanical Dots' },
  { id: 'gothic-arch', labelZh: '哥特拱廊', labelEn: 'Gothic Arch' },
  { id: 'art-deco', labelZh: '放射几何', labelEn: 'Art Deco' },
  { id: 'waves', labelZh: '青海波浪', labelEn: 'Waves' },
  { id: 'hex-grid', labelZh: '赛博蜂巢', labelEn: 'Hex Grid' },
  { id: 'ledger-lines', labelZh: '古账横线', labelEn: 'Ledger Lines' },
]

export const MAKER_NIGHT_STRIP_SWATCHES: readonly { hex: string; labelZh: string }[] = [
  { hex: '#EFE8DA', labelZh: '米白省墨' },
  { hex: '#E4EDF5', labelZh: '冰雾浅蓝' },
  { hex: '#9C1C1E', labelZh: '宫灯御红' },
  { hex: '#781F2B', labelZh: '血月酒红' },
  { hex: '#6B4423', labelZh: '古铜胡桃' },
  { hex: '#2E5C42', labelZh: '森野苔绿' },
  { hex: '#1E6668', labelZh: '仙侠玉青' },
  { hex: '#254678', labelZh: '江户靛蓝' },
  { hex: '#4A2D82', labelZh: '奥术星紫' },
  { hex: '#38343C', labelZh: '经典炭灰' },
]

/**
 * Resolve each theme's default corner ornament & border line style.
 * Non-minimal themes default to vivid full-color RGBA illustrated corners (`art-*`, opacity 96)
 * that break over the side night-order strips; minimal ink-saver themes keep crisp vector frames.
 */
export function resolveThemeDefaultOrnament(
  theme: MakerThemeSpec,
  hasBgImage: boolean,
): {
  cornerId: Exclude<MakerCornerOrnamentId, 'auto'>
  borderLine: Exclude<MakerBorderLineStyle, 'auto'>
  defaultOpacity: number
} {
  let cornerId: Exclude<MakerCornerOrnamentId, 'auto'>
  if (theme.id === 'fantasy-steampunk') {
    cornerId = 'art-rust-clockwork'
  } else if (theme.id === 'gothic-crimson-velvet' || theme.id === 'gothic-blood-moon') {
    cornerId = 'art-crimson-rose'
  } else if (theme.category === 'gothic') {
    cornerId = 'art-gothic-spire'
  } else if (theme.category === 'astral') {
    cornerId = 'art-astral-compass'
  } else if (
    theme.id === 'guofeng-crimson-scroll' ||
    theme.id === 'guofeng-huadeng' ||
    theme.id === 'guofeng-amber-tea'
  ) {
    cornerId = 'art-winter-plum'
  } else if (theme.category === 'guofeng') {
    cornerId = 'art-pine-cloud'
  } else if (theme.id === 'vellum-botanical') {
    cornerId = 'art-merlin-laurel'
  } else if (theme.id === 'classic-slate-ink' || theme.id === 'classic-ivory-press') {
    cornerId = 'art-merlin-laurel'
  } else if (theme.category === 'classic') {
    cornerId = 'art-baroque-gold'
  } else if (theme.id === 'storybook-fairytale' || theme.id === 'fantasy-enchanted-forest') {
    cornerId = 'art-fairytale-vine'
  } else if (theme.id === 'fantasy-ocean-chart' || theme.id === 'fantasy-frost-pine') {
    cornerId = 'art-abyss-tentacle'
  } else if (theme.id === 'fantasy-emerald-wood' || theme.id === 'fantasy-amber-desert') {
    cornerId = 'art-plague-herb'
  } else if (theme.category === 'cyber') {
    cornerId = 'art-cyber-neon'
  } else if (theme.category === 'minimal') {
    cornerId = theme.frame === 'none' ? 'none' : 'art-deco'
  } else {
    cornerId = 'art-baroque-gold'
  }

  const isMinimal = theme.category === 'minimal'
  const borderLine: Exclude<MakerBorderLineStyle, 'auto'> = !isMinimal
    ? 'none'
    : theme.frame === 'none'
      ? 'none'
      : theme.frame === 'single' || theme.frame === 'corner-ticks'
        ? 'single'
        : 'double'

  return {
    cornerId,
    borderLine,
    defaultOpacity: isMinimal ? (hasBgImage ? 52 : 74) : 96,
  }
}

/** Generate CSS backgroundImage data URI for procedural themes (zero external requests). */
export function buildProceduralPatternCss(pattern: MakerPatternId, color: string, isDark: boolean): string {
  const op = isDark ? '0.14' : '0.09'
  const enc = encodeURIComponent(color)
  switch (pattern) {
    case 'none':
      return 'none'
    case 'parchment':
      return `radial-gradient(ellipse at 18% 12%, rgba(156,122,60,0.08), transparent 46%), radial-gradient(ellipse at 85% 90%, rgba(110,80,45,0.07), transparent 48%)`
    case 'linen':
      return `repeating-linear-gradient(0deg, rgba(120,100,70,0.03) 0 1px, transparent 1px 4px), repeating-linear-gradient(90deg, rgba(120,100,70,0.03) 0 1px, transparent 1px 4px)`
    case 'diamond-grid':
      return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='32' height='32' viewBox='0 0 32 32'%3E%3Cpath d='M16 0L32 16L16 32L0 16Z' fill='none' stroke='${enc}' stroke-opacity='${op}' stroke-width='0.7'/%3E%3C/svg%3E")`
    case 'starfield':
      return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='80' height='80' viewBox='0 0 80 80'%3E%3Ccircle cx='12' cy='18' r='1' fill='${enc}' fill-opacity='${isDark ? '0.35' : '0.16'}'/%3E%3Ccircle cx='54' cy='28' r='0.8' fill='${enc}' fill-opacity='${isDark ? '0.3' : '0.12'}'/%3E%3Ccircle cx='35' cy='62' r='1.1' fill='${enc}' fill-opacity='${isDark ? '0.28' : '0.14'}'/%3E%3Cpath d='M66 56l1.5 3.5L71 61l-3.5 1.5L66 66l-1.5-3.5L61 61l3.5-1.5Z' fill='${enc}' fill-opacity='${isDark ? '0.28' : '0.13'}'/%3E%3C/svg%3E")`
    case 'ink-clouds':
      return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='96' height='48' viewBox='0 0 96 48'%3E%3Cpath d='M0 32c16-14 32-14 48 0s32 14 48 0' fill='none' stroke='${enc}' stroke-opacity='${op}' stroke-width='0.9'/%3E%3Cpath d='M0 16c16-10 32-10 48 0s32 10 48 0' fill='none' stroke='${enc}' stroke-opacity='0.06' stroke-width='0.7'/%3E%3C/svg%3E")`
    case 'botanical-dots':
      return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='36' height='36' viewBox='0 0 36 36'%3E%3Ccircle cx='18' cy='18' r='1.2' fill='${enc}' fill-opacity='${op}'/%3E%3Ccircle cx='4' cy='4' r='0.7' fill='${enc}' fill-opacity='${op}'/%3E%3C/svg%3E")`
    case 'gothic-arch':
      return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='64' viewBox='0 0 48 64'%3E%3Cpath d='M0 64V30C0 14 14 4 24 0c10 4 24 14 24 30v34' fill='none' stroke='${enc}' stroke-opacity='${op}' stroke-width='0.7'/%3E%3C/svg%3E")`
    case 'art-deco':
      return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='48' height='48' viewBox='0 0 48 48'%3E%3Cpath d='M24 0L48 24M0 24L24 0M0 48L48 0M24 48L48 24' stroke='${enc}' stroke-opacity='${op}' stroke-width='0.6'/%3E%3C/svg%3E")`
    case 'waves':
      return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='60' height='30' viewBox='0 0 60 30'%3E%3Cpath d='M0 15Q15 3 30 15T60 15' fill='none' stroke='${enc}' stroke-opacity='${op}' stroke-width='0.8'/%3E%3C/svg%3E")`
    case 'hex-grid':
      return `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='35' viewBox='0 0 40 35'%3E%3Cpath d='M10 0h20l10 17.5L30 35H10L0 17.5Z' fill='none' stroke='${enc}' stroke-opacity='${op}' stroke-width='0.7'/%3E%3C/svg%3E")`
    case 'ledger-lines':
      return `repeating-linear-gradient(180deg, transparent 0 27px, rgba(120,100,80,0.08) 27px 28px)`
  }
}
