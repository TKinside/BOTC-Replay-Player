export type MakerRoleTeam =
  | 'townsfolk'
  | 'outsider'
  | 'minion'
  | 'demon'
  | 'traveler'
  | 'fabled'
  | 'loric'

export interface MakerJinxEntry {
  targetId?: string
  targetName: string
  reason: string
  official?: boolean
}

export interface MakerRoleItem {
  id: string
  name: string
  enName?: string
  team: MakerRoleTeam
  edition?: string
  ability: string
  setup?: boolean
  imageUrl?: string
  imageDataUrl?: string
  firstNight?: number
  firstNightReminder?: string
  otherNight?: number
  otherNightReminder?: string
  reminders?: string[]
  jinxes?: MakerJinxEntry[]
  isCustom?: boolean
  sourcePack?: string
  movedToTopNotice?: boolean
}

export type MakerCanvasFormatId =
  | 'a4'
  | 'b5'
  | 'letter'
  | 'mobile'
  | 'wide'
  | 'teensyville'
  | 'custom'

export interface MakerFormatSpec {
  id: MakerCanvasFormatId
  labelZh: string
  labelEn: string
  widthPx: number
  heightPx: number
  pdfWidthPt: number
  pdfHeightPt: number
  singleColumn?: boolean
}

export const MAKER_FORMATS: readonly MakerFormatSpec[] = [
  { id: 'a4', labelZh: 'A4 标准 (210×297mm)', labelEn: 'A4 Standard', widthPx: 794, heightPx: 1123, pdfWidthPt: 595.28, pdfHeightPt: 841.89 },
  { id: 'b5', labelZh: 'B5 便携 (176×250mm)', labelEn: 'B5 Portable', widthPx: 665, heightPx: 945, pdfWidthPt: 498.9, pdfHeightPt: 708.66 },
  { id: 'letter', labelZh: 'Letter 信纸', labelEn: 'US Letter', widthPx: 816, heightPx: 1056, pdfWidthPt: 612, pdfHeightPt: 792 },
  { id: 'teensyville', labelZh: '汀希维尔精简版', labelEn: 'Teensyville Compact', widthPx: 794, heightPx: 1123, pdfWidthPt: 595.28, pdfHeightPt: 841.89, singleColumn: true },
  { id: 'mobile', labelZh: '手机长图', labelEn: 'Mobile Long', widthPx: 750, heightPx: 1620, pdfWidthPt: 562.5, pdfHeightPt: 1215, singleColumn: true },
  { id: 'wide', labelZh: '宽幅展示', labelEn: 'Wide Showcase', widthPx: 1400, heightPx: 900, pdfWidthPt: 1050, pdfHeightPt: 675 },
  { id: 'custom', labelZh: '自定义像素', labelEn: 'Custom Pixels', widthPx: 794, heightPx: 1123, pdfWidthPt: 595.28, pdfHeightPt: 841.89 },
]

export type MakerThemeCategoryId =
  | 'all'
  | 'classic'
  | 'gothic'
  | 'guofeng'
  | 'astral'
  | 'fantasy'
  | 'cyber'
  | 'minimal'

export type TitleTextureId =
  | 'none'
  | 'gold-foil'
  | 'ink-wash'
  | 'parchment'
  | 'crimson-lacquer'
  | 'celadon'
  | 'starlight'

export type TitleBannerId =
  | 'none'
  | 'scroll-ribbon'
  | 'gothic-arch'
  | 'cloud-frame'
  | 'compass-seal'
  | 'double-rule'
  | 'wax-crest'

export type TitleEffectId =
  | 'none'
  | 'drop-shadow'
  | '3d-extrude'
  | 'emboss'
  | 'gold-outline'
  | 'double-stroke'
  | 'glow'
  | 'engraved'
  | 'vintage-stamp'
  | 'ink-blur'

export type ColumnBalanceMode = 'left_first' | 'strict_left' | 'height_balanced'
export type PlayerTablePreset = 'standard' | 'teensyville' | 'full' | 'large' | 'custom'
export type MakerPageTab = 'front' | 'back' | 'night-order'

export interface PlayerCountRow {
  players: string
  townsfolk: string
  outsiders: string
  minions: string
  demons: string
}

export interface MakerTitleArtConfig {
  mode: 'text' | 'image'
  imageUrl: string
  presetId: string
  fontId: string
  customFontName: string
  align: 'left' | 'center' | 'right'
  target: 'front' | 'back' | 'both'
  colorMode: 'solid' | 'gradient'
  color: string
  gradientStart: string
  gradientEnd: string
  gradientAngle: number
  textureId: TitleTextureId
  bannerId: TitleBannerId
  effectId: TitleEffectId
  fontSize: number
  fontWeight: number
  italic: boolean
  letterSpacing: number
}

export interface MakerCustomImagesConfig {
  headerUrl: string
  footerUrl: string
  frontBgUrl: string
  backBgUrl: string
}

export interface MakerLayoutConfig {
  format: MakerCanvasFormatId
  customWidth: number
  customHeight: number
  autoFit: boolean
  fontSize: number
  iconScale: number
  lineHeight: number
  rowGap: number
  colGap: number
  columnBalance: ColumnBalanceMode
  showTravelersOnFront: boolean
  centerSingleSpecial: boolean
  topNoticeAlign: 'left' | 'center'
  iconWhiteBlend: boolean
}

export interface MakerComponentsConfig {
  showTopNotice: boolean
  topNoticeTitle: string
  topNoticeText: string
  showAuthorBadge: boolean
  showNightStrips: boolean
  showBottomHints: boolean
  bottomHintTags: string[]
  bottomHintCustomText: string
  showFooterCredit: boolean
  footerCreditText: string
  showNightOrderPage: boolean
  backPlayerTablePreset: PlayerTablePreset
  backPlayerTableRows: PlayerCountRow[]
  showBackQrCode: boolean
  backQrMode: 'published' | 'custom'
  backQrCustomUrl: string
  backQrLabel: string
}

export interface MakerNightOrderConfig {
  minionInfoPos: number
  demonInfoPos: number
  customFirstNightOrder: string[]
  customOtherNightOrder: string[]
}

export interface MakerDesignConfig {
  themeId: string
  paperBgColor: string
  nightStripBgColor: string
  nightStripTextColor: string
  illustrationOpacity: number
  customImages: MakerCustomImagesConfig
  titleArt: MakerTitleArtConfig
  layout: MakerLayoutConfig
  components: MakerComponentsConfig
  nightOrder: MakerNightOrderConfig
}

export interface MakerDraft {
  id: string
  title: string
  subtitle: string
  author: string
  logoUrl: string
  almanacUrl: string
  playerCountLabel: string
  roles: MakerRoleItem[]
  design: MakerDesignConfig
  publishedSlug?: string
  publishedId?: string
  createdAt: string
  updatedAt: string
}

export interface MakerRolePack {
  id: string
  slug: string
  name: string
  description: string
  source: 'admin' | 'personal'
  roles: MakerRoleItem[]
  enabled?: boolean
  sortOrder?: number
}

export interface MakerCustomFontAsset {
  id: string
  name: string
  format: 'woff2' | 'ttf' | 'otf'
  mime: string
  buffer: ArrayBuffer
  createdAt: string
}

export type MakerSelection =
  | { kind: 'script' }
  | { kind: 'role'; roleId: string }
  | { kind: 'night-strips' }
  | { kind: 'top-notice' }
  | { kind: 'bottom-hints' }
  | { kind: 'back-cover' }
  | { kind: 'footer-credit' }

export const PLAYER_TABLE_PRESETS: Readonly<Record<Exclude<PlayerTablePreset, 'custom'>, PlayerCountRow[]>> = {
  teensyville: [
    { players: '5', townsfolk: '3', outsiders: '0', minions: '1', demons: '1' },
    { players: '6', townsfolk: '3', outsiders: '1', minions: '1', demons: '1' },
  ],
  standard: [
    { players: '7', townsfolk: '5', outsiders: '0', minions: '1', demons: '1' },
    { players: '8', townsfolk: '5', outsiders: '1', minions: '1', demons: '1' },
    { players: '9', townsfolk: '5', outsiders: '2', minions: '1', demons: '1' },
    { players: '10', townsfolk: '7', outsiders: '0', minions: '2', demons: '1' },
    { players: '11', townsfolk: '7', outsiders: '1', minions: '2', demons: '1' },
    { players: '12', townsfolk: '7', outsiders: '2', minions: '2', demons: '1' },
    { players: '13', townsfolk: '9', outsiders: '0', minions: '3', demons: '1' },
    { players: '14', townsfolk: '9', outsiders: '1', minions: '3', demons: '1' },
    { players: '15+', townsfolk: '9', outsiders: '2', minions: '3', demons: '1' },
  ],
  full: [
    { players: '5', townsfolk: '3', outsiders: '0', minions: '1', demons: '1' },
    { players: '6', townsfolk: '3', outsiders: '1', minions: '1', demons: '1' },
    { players: '7', townsfolk: '5', outsiders: '0', minions: '1', demons: '1' },
    { players: '8', townsfolk: '5', outsiders: '1', minions: '1', demons: '1' },
    { players: '9', townsfolk: '5', outsiders: '2', minions: '1', demons: '1' },
    { players: '10', townsfolk: '7', outsiders: '0', minions: '2', demons: '1' },
    { players: '11', townsfolk: '7', outsiders: '1', minions: '2', demons: '1' },
    { players: '12', townsfolk: '7', outsiders: '2', minions: '2', demons: '1' },
    { players: '13', townsfolk: '9', outsiders: '0', minions: '3', demons: '1' },
    { players: '14', townsfolk: '9', outsiders: '1', minions: '3', demons: '1' },
    { players: '15+', townsfolk: '9', outsiders: '2', minions: '3', demons: '1' },
  ],
  large: [
    { players: '15', townsfolk: '9', outsiders: '2', minions: '3', demons: '1' },
    { players: '16', townsfolk: '9', outsiders: '3', minions: '3', demons: '1' },
    { players: '17', townsfolk: '11', outsiders: '1', minions: '4', demons: '1' },
    { players: '18', townsfolk: '11', outsiders: '2', minions: '4', demons: '1' },
    { players: '19', townsfolk: '11', outsiders: '3', minions: '4', demons: '1' },
    { players: '20+', townsfolk: '13', outsiders: '2', minions: '4', demons: '1' },
  ],
}

export const MAKER_TEAM_ORDER: readonly MakerRoleTeam[] = [
  'townsfolk',
  'outsider',
  'minion',
  'demon',
  'traveler',
  'fabled',
  'loric',
]

export const DEFAULT_MAKER_DESIGN: MakerDesignConfig = {
  themeId: 'vellum-grimoire',
  paperBgColor: '#F6F1E5',
  nightStripBgColor: '#3E3328',
  nightStripTextColor: '#FBF8F0',
  illustrationOpacity: 68,
  customImages: {
    headerUrl: '',
    footerUrl: '',
    frontBgUrl: '',
    backBgUrl: '',
  },
  titleArt: {
    mode: 'text',
    imageUrl: '',
    presetId: 'brass-engraved',
    fontId: 'ma-shan-zheng',
    customFontName: '',
    align: 'center',
    target: 'both',
    colorMode: 'gradient',
    color: '#2D1F16',
    gradientStart: '#3B2618',
    gradientEnd: '#1F1610',
    gradientAngle: 180,
    textureId: 'none',
    bannerId: 'double-rule',
    effectId: 'drop-shadow',
    fontSize: 54,
    fontWeight: 700,
    italic: false,
    letterSpacing: 6,
  },
  layout: {
    format: 'a4',
    customWidth: 794,
    customHeight: 1123,
    autoFit: true,
    fontSize: 12,
    iconScale: 1,
    lineHeight: 1.38,
    rowGap: 6,
    colGap: 22,
    columnBalance: 'left_first',
    showTravelersOnFront: false,
    centerSingleSpecial: true,
    topNoticeAlign: 'center',
    iconWhiteBlend: true,
  },
  components: {
    showTopNotice: false,
    topNoticeTitle: '特别规则',
    topNoticeText: '',
    showAuthorBadge: true,
    showNightStrips: true,
    showBottomHints: true,
    bottomHintTags: ['可能', '中毒·醉酒', '疯狂'],
    bottomHintCustomText: '',
    showFooterCredit: true,
    footerCreditText: '由说书人手札制图 · botc-replayer.top',
    showNightOrderPage: false,
    backPlayerTablePreset: 'standard',
    backPlayerTableRows: PLAYER_TABLE_PRESETS.standard.map((r) => ({ ...r })),
    showBackQrCode: false,
    backQrMode: 'published',
    backQrCustomUrl: '',
    backQrLabel: '扫码查看剧本详情',
  },
  nightOrder: {
    minionInfoPos: 1,
    demonInfoPos: 2,
    customFirstNightOrder: [],
    customOtherNightOrder: [],
  },
}

export function resolveCanvasDimensions(layout: MakerLayoutConfig): {
  widthPx: number
  heightPx: number
  pdfWidthPt: number
  pdfHeightPt: number
  singleColumn: boolean
} {
  const spec = MAKER_FORMATS.find((f) => f.id === layout.format) ?? MAKER_FORMATS[0]!
  if (layout.format === 'custom') {
    const w = Math.max(400, Math.min(2400, Math.round(layout.customWidth || 794)))
    const h = Math.max(400, Math.min(3600, Math.round(layout.customHeight || 1123)))
    return { widthPx: w, heightPx: h, pdfWidthPt: w * 0.75, pdfHeightPt: h * 0.75, singleColumn: w < 620 }
  }
  return {
    widthPx: spec.widthPx,
    heightPx: spec.heightPx,
    pdfWidthPt: spec.pdfWidthPt,
    pdfHeightPt: spec.pdfHeightPt,
    singleColumn: Boolean(spec.singleColumn),
  }
}

export function cloneMakerDraft(draft: MakerDraft): MakerDraft {
  return JSON.parse(JSON.stringify(draft)) as MakerDraft
}
