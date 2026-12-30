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
  iconScale?: number
  iconOffsetX?: number
  iconOffsetY?: number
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

export type MakerLogoPosition = 'left' | 'top' | 'right' | 'logo-only'
export type MakerLogoFrame = 'none' | 'circle' | 'crest'
export type MakerMetaBadgePosition = 'top-right' | 'under-title' | 'top-left' | 'footer'
export type MakerMetaBadgeStyle = 'plain' | 'pill' | 'seal'
export type MakerNoticePosition = 'top' | 'top-right' | 'bottom'
export type MakerNoticeStyle = 'engraved' | 'parchment' | 'banner'
export type MakerMechanicsMode = 'tags' | 'card'
export type MakerMechanicsCardStyle = 'engraved' | 'tinted' | 'minimal'
export type MakerFrontQrPosition = 'top-right' | 'top-left' | 'bottom-right'
export type MakerRoleCardStyle = 'none' | 'soft-tint' | 'framed-card' | 'ribbon'
export type MakerDividerStyle =
  | 'diamond'
  | 'double-rule'
  | 'pill'
  | 'crest'
  | 'banner-ribbon'
  | 'bracket'
  | 'minimal'

export type MakerIllustratedCornerId =
  | 'art-rust-clockwork'
  | 'art-crimson-rose'
  | 'art-astral-compass'
  | 'art-winter-plum'
  | 'art-merlin-laurel'
  | 'art-pine-cloud'
  | 'art-baroque-gold'
  | 'art-gothic-spire'
  | 'art-cyber-neon'
  | 'art-fairytale-vine'
  | 'art-abyss-tentacle'
  | 'art-plague-herb'

export type MakerFrameArtId =
  | 'frame-fog-clocktower'
  | 'frame-rust-gearway'
  | 'frame-jade-mountains'
  | 'frame-misty-lighthouse'
  | 'frame-baroque-gilt'
  | 'frame-astral-codex'
  | 'frame-plum-scroll'
  | 'frame-laurel-crest'

export type MakerFrameMode = 'auto' | 'frame' | 'corners' | 'none'

export interface MakerFrameConfig {
  mode: MakerFrameMode
  frameId: MakerFrameArtId | null
  /** Border thickness scale percentage (100–120), expanding inward while keeping outer edges flush. */
  thickness: number
  /** Full-page frame opacity percentage (0–100). */
  opacity: number
}

export type MakerVectorCornerId =
  | 'filigree'
  | 'brass-gear'
  | 'gothic-arch'
  | 'chinese-cloud'
  | 'botanical'
  | 'astral-compass'
  | 'art-deco'

export type MakerCornerOrnamentId =
  | 'auto'
  | 'none'
  | MakerIllustratedCornerId
  | MakerVectorCornerId

export type MakerBorderLineStyle = 'auto' | 'none' | 'single' | 'double'

export type MakerDesignPatternChoice =
  | 'auto'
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

export interface MakerCornerOrnamentConfig {
  cornerId: MakerCornerOrnamentId
  borderLine: MakerBorderLineStyle
  /** Vector SVG corner size in px (A4 baseline, 24–80). */
  size: number
  /** Illustrated RGBA WebP / custom corner image size in px (A4 baseline, 100–280). */
  artSize: number
  /** Vector SVG frame/corner edge inset in px (-12–24). */
  inset: number
  /** Illustrated corner / custom corner image edge offset in px (-24–24); 0 flushes directly to corners. */
  artInset: number
  opacity: number
  color: string
  applyToBack: boolean
  /** When true, illustrated corners and custom header/footer bleed OVER left & right night-order strips. */
  bleedOverNightStrips: boolean
  /** Optional custom single top-left transparent PNG/WebP corner data URL or URL (auto-mirrored to 4 corners). */
  customCornerUrl: string
  /** Optional custom full-sheet transparent PNG/WebP overlay frame data URL or URL. */
  customOverlayUrl: string
}

export type MakerRoleIconFrame = 'none' | 'circle-disc' | 'ring' | 'diamond' | 'square'
export type MakerRoleIconFilter = 'none' | 'sepia' | 'ink'
export type MakerDividerAlign = 'left' | 'center' | 'right'
export type MakerDividerLineStyle = 'solid' | 'dashed' | 'gradient' | 'none'
export type MakerDividerColorMode = 'faction' | 'accent' | 'ink' | 'custom'
export type MakerDividerLabelPreset = 'full' | 'short' | 'en' | 'custom'

export type MakerNightStripStyle = 'solid' | 'translucent' | 'floating' | 'minimal'
export type MakerNightIconShape = 'circle' | 'rounded' | 'bare'

export interface MakerElementOffset {
  offsetX: number
  offsetY: number
}

export interface MakerLogoElementConfig extends MakerElementOffset {
  position: MakerLogoPosition
  size: number
  frame: MakerLogoFrame
}

export interface MakerMetaBadgeElementConfig extends MakerElementOffset {
  position: MakerMetaBadgePosition
  style: MakerMetaBadgeStyle
  fontSize: number
  showVersion: boolean
}

export interface MakerNoticeElementConfig extends MakerElementOffset {
  position: MakerNoticePosition
  style: MakerNoticeStyle
  fontSize: number
}

export interface MakerMechanicsElementConfig extends MakerElementOffset {
  mode: MakerMechanicsMode
  fontSize: number
  cardStyle: MakerMechanicsCardStyle
}

export interface MakerFrontQrElementConfig extends MakerElementOffset {
  enabled: boolean
  position: MakerFrontQrPosition
  size: number
  label: string
}

export interface MakerElementsConfig {
  logo: MakerLogoElementConfig
  titleOffset: MakerElementOffset
  metaBadge: MakerMetaBadgeElementConfig
  topNotice: MakerNoticeElementConfig
  mechanics: MakerMechanicsElementConfig
  frontQr: MakerFrontQrElementConfig
}

export interface MakerRoleStyleConfig {
  cardStyle: MakerRoleCardStyle
  dividerStyle: MakerDividerStyle
  semanticHighlight: boolean
  nameSizeDelta: number
  abilitySizeDelta: number
  cardPadY: number
  // Role icon controls
  showIcons: boolean
  iconFrame: MakerRoleIconFrame
  iconBgColor: string
  iconBorderColor: string
  iconGap: number
  iconAlign: 'top' | 'center'
  iconShadow: boolean
  iconFilter: MakerRoleIconFilter
  // Faction divider controls
  dividerAlign: MakerDividerAlign
  dividerLineStyle: MakerDividerLineStyle
  dividerThickness: number
  dividerFontSize: number | null
  dividerLetterSpacing: number
  dividerShowCount: boolean
  dividerColorMode: MakerDividerColorMode
  dividerCustomColor: string
  dividerLabelPreset: MakerDividerLabelPreset
  dividerCustomLabels: Partial<Record<MakerRoleTeam, string>>
  factionColorOverrides: Partial<Record<MakerRoleTeam, string>>
  sectionGapDelta: number
  dividerBottomGap: number
}

export interface MechanicsGlossaryEntry {
  tag: string
  titleZh: string
  titleEn: string
  bodyZh: string
  bodyEn: string
}

export const MECHANICS_GLOSSARY_ENTRIES: readonly MechanicsGlossaryEntry[] = [
  {
    tag: '可能',
    titleZh: '可能',
    titleEn: 'Might',
    bodyZh: '由说书人决定是否发生，并非必然触发。',
    bodyEn: 'The Storyteller chooses whether this happens.',
  },
  {
    tag: '中毒·醉酒',
    titleZh: '中毒与醉酒',
    titleEn: 'Poison & Drunk',
    bodyZh: '玩家不知情，但自身能力失效，且可能获得错误信息。',
    bodyEn: 'The player has no ability and may get false info without knowing.',
  },
  {
    tag: '疯狂',
    titleZh: '疯狂',
    titleEn: 'Madness',
    bodyZh: '须努力表现得像某件事是真的，否则可能受到惩罚。',
    bodyEn: 'Try earnestly to convince others something is true, or face penalty.',
  },
  {
    tag: '处决',
    titleZh: '处决',
    titleEn: 'Execution',
    bodyZh: '通常每个白天至多处决一名被提名票数最高的存活玩家。',
    bodyEn: 'Normally at most one player dies by execution each day.',
  },
  {
    tag: '* 首个夜晚',
    titleZh: '* 除首夜外',
    titleEn: '* Not First Night',
    bodyZh: '能力说明带 * 的角色在首个夜晚不会行动。',
    bodyEn: 'Abilities marked with * do not act on the first night.',
  },
]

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
  strokeColor: string
  strokeWidth: number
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
  showFirstNightStrip: boolean
  showOtherNightStrip: boolean
  stripStyle: MakerNightStripStyle
  stripWidth: number
  stripOpacity: number
  iconSize: number
  iconGap: number
  iconShape: MakerNightIconShape
  showHeader: boolean
  firstNightTitle: string
  otherNightTitle: string
  showOrderNumbers: boolean
  showDusk: boolean
  showDawn: boolean
  showMinionInfo: boolean
  showDemonInfo: boolean
  hiddenFirstNightIds: string[]
  hiddenOtherNightIds: string[]
  stripPlacement: 'auto' | 'manual'
  stripOffsetX: number
  stripTop: number
  stripBottom: number
  stripLayer: 'above-frame' | 'below-frame'
}

export interface MakerDesignConfig {
  themeId: string
  paperBgColor: string
  patternId: MakerDesignPatternChoice
  nightStripBgColor: string
  nightStripTextColor: string
  illustrationOpacity: number
  /** Overrides theme default front reading veil opacity (0–100). `null` follows active theme preset. */
  veilOpacity: number | null
  /** Scales the front reading veil margin & safe content inset (0.6–1.3). */
  veilMarginScale: number
  frame: MakerFrameConfig
  ornament: MakerCornerOrnamentConfig
  customImages: MakerCustomImagesConfig
  titleArt: MakerTitleArtConfig
  layout: MakerLayoutConfig
  components: MakerComponentsConfig
  nightOrder: MakerNightOrderConfig
  elements: MakerElementsConfig
  roleStyle: MakerRoleStyleConfig
}

export interface MakerDraft {
  id: string
  title: string
  subtitle: string
  author: string
  version?: string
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
  | { kind: 'ornament' }
  | { kind: 'logo' }
  | { kind: 'title' }
  | { kind: 'author-badge' }
  | { kind: 'role-list' }
  | { kind: 'role-icons' }
  | { kind: 'divider' }
  | { kind: 'role'; roleId: string }
  | { kind: 'night-strips' }
  | { kind: 'top-notice' }
  | { kind: 'bottom-hints' }
  | { kind: 'front-qr' }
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
  patternId: 'auto',
  nightStripBgColor: '#3E3328',
  nightStripTextColor: '#FBF8F0',
  illustrationOpacity: 34,
  veilOpacity: null,
  veilMarginScale: 1,
  frame: {
    mode: 'auto',
    frameId: null,
    thickness: 100,
    opacity: 100,
  },
  ornament: {
    cornerId: 'auto',
    borderLine: 'auto',
    size: 42,
    artSize: 188,
    inset: 10,
    artInset: 0,
    opacity: 96,
    color: '',
    applyToBack: true,
    bleedOverNightStrips: true,
    customCornerUrl: '',
    customOverlayUrl: '',
  },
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
    strokeColor: '',
    strokeWidth: 0,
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
    showFirstNightStrip: true,
    showOtherNightStrip: true,
    stripStyle: 'solid',
    stripWidth: 50,
    stripOpacity: 100,
    iconSize: 28,
    iconGap: 4,
    iconShape: 'circle',
    showHeader: true,
    firstNightTitle: '',
    otherNightTitle: '',
    showOrderNumbers: false,
    showDusk: true,
    showDawn: true,
    showMinionInfo: true,
    showDemonInfo: true,
    hiddenFirstNightIds: [],
    hiddenOtherNightIds: [],
    stripPlacement: 'auto',
    stripOffsetX: 0,
    stripTop: 0,
    stripBottom: 0,
    stripLayer: 'above-frame',
  },
  elements: {
    logo: {
      position: 'left',
      size: 62,
      frame: 'none',
      offsetX: 0,
      offsetY: 0,
    },
    titleOffset: {
      offsetX: 0,
      offsetY: 0,
    },
    metaBadge: {
      position: 'top-right',
      style: 'pill',
      fontSize: 10,
      offsetX: 0,
      offsetY: 0,
      showVersion: true,
    },
    topNotice: {
      position: 'top',
      style: 'engraved',
      fontSize: 10,
      offsetX: 0,
      offsetY: 0,
    },
    mechanics: {
      mode: 'tags',
      fontSize: 9.5,
      cardStyle: 'engraved',
      offsetX: 0,
      offsetY: 0,
    },
    frontQr: {
      enabled: false,
      position: 'top-right',
      size: 54,
      label: '扫码查看',
      offsetX: 0,
      offsetY: 0,
    },
  },
  roleStyle: {
    cardStyle: 'soft-tint',
    dividerStyle: 'diamond',
    semanticHighlight: true,
    nameSizeDelta: 1.4,
    abilitySizeDelta: 0,
    cardPadY: 3,
    showIcons: true,
    iconFrame: 'none',
    iconBgColor: '',
    iconBorderColor: '',
    iconGap: 7,
    iconAlign: 'top',
    iconShadow: false,
    iconFilter: 'none',
    dividerAlign: 'left',
    dividerLineStyle: 'solid',
    dividerThickness: 1,
    dividerFontSize: null,
    dividerLetterSpacing: 2,
    dividerShowCount: true,
    dividerColorMode: 'faction',
    dividerCustomColor: '',
    dividerLabelPreset: 'full',
    dividerCustomLabels: {},
    factionColorOverrides: {},
    sectionGapDelta: 0,
    dividerBottomGap: 5,
  },
}

const VALID_FRAME_IDS: ReadonlySet<string> = new Set<MakerFrameArtId>([
  'frame-fog-clocktower',
  'frame-rust-gearway',
  'frame-jade-mountains',
  'frame-misty-lighthouse',
  'frame-baroque-gilt',
  'frame-astral-codex',
  'frame-plum-scroll',
  'frame-laurel-crest',
])

const VALID_FRAME_MODES: ReadonlySet<string> = new Set<MakerFrameMode>([
  'auto',
  'frame',
  'corners',
  'none',
])

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback
  return Math.max(min, Math.min(max, Math.round(value)))
}

/** Deep-merge legacy/partial design objects so saved IndexedDB drafts never miss newer fields. */
export function hydrateMakerDesign(raw?: Partial<MakerDesignConfig> | null): MakerDesignConfig {
  const base = DEFAULT_MAKER_DESIGN
  if (!raw || typeof raw !== 'object') {
    return JSON.parse(JSON.stringify(base)) as MakerDesignConfig
  }
  const el = raw.elements
  const rawRs = raw.roleStyle
  const rawNo = raw.nightOrder
  const rawFrame = raw.frame
  const hasExplicitLegacyOrnament =
    (typeof raw.ornament?.cornerId === 'string' && raw.ornament.cornerId !== 'auto') ||
    Boolean(raw.ornament?.customCornerUrl?.trim()) ||
    Boolean(raw.ornament?.customOverlayUrl?.trim())
  const frameMode: MakerFrameMode =
    rawFrame && typeof rawFrame.mode === 'string' && VALID_FRAME_MODES.has(rawFrame.mode)
      ? rawFrame.mode
      : hasExplicitLegacyOrnament
        ? 'corners'
        : 'auto'
  const frameId: MakerFrameArtId | null =
    rawFrame && typeof rawFrame.frameId === 'string' && VALID_FRAME_IDS.has(rawFrame.frameId)
      ? (rawFrame.frameId as MakerFrameArtId)
      : null
  return {
    ...base,
    ...raw,
    veilOpacity:
      typeof raw.veilOpacity === 'number' && Number.isFinite(raw.veilOpacity)
        ? Math.max(0, Math.min(100, raw.veilOpacity))
        : null,
    veilMarginScale:
      typeof raw.veilMarginScale === 'number' && Number.isFinite(raw.veilMarginScale)
        ? Math.max(0.6, Math.min(1.3, raw.veilMarginScale))
        : base.veilMarginScale,
    patternId:
      typeof raw.patternId === 'string' ? raw.patternId : base.patternId,
    frame: {
      mode: frameMode,
      frameId,
      thickness: clampInt(rawFrame?.thickness, 100, 120, base.frame.thickness),
      opacity: clampInt(rawFrame?.opacity, 0, 100, base.frame.opacity),
    },
    ornament: {
      ...base.ornament,
      ...(raw.ornament ?? {}),
      artSize:
        typeof raw.ornament?.artSize === 'number' && Number.isFinite(raw.ornament.artSize)
          ? Math.max(100, Math.min(280, Math.round(raw.ornament.artSize)))
          : base.ornament.artSize,
      artInset:
        typeof raw.ornament?.artInset === 'number' && Number.isFinite(raw.ornament.artInset)
          ? Math.max(-24, Math.min(24, Math.round(raw.ornament.artInset)))
          : 0,
      bleedOverNightStrips:
        typeof raw.ornament?.bleedOverNightStrips === 'boolean'
          ? raw.ornament.bleedOverNightStrips
          : base.ornament.bleedOverNightStrips,
      customCornerUrl:
        typeof raw.ornament?.customCornerUrl === 'string' ? raw.ornament.customCornerUrl : '',
      customOverlayUrl:
        typeof raw.ornament?.customOverlayUrl === 'string' ? raw.ornament.customOverlayUrl : '',
    },
    customImages: { ...base.customImages, ...(raw.customImages ?? {}) },
    titleArt: { ...base.titleArt, ...(raw.titleArt ?? {}) },
    layout: { ...base.layout, ...(raw.layout ?? {}) },
    components: {
      ...base.components,
      ...(raw.components ?? {}),
      bottomHintTags: Array.isArray(raw.components?.bottomHintTags)
        ? [...raw.components.bottomHintTags]
        : [...base.components.bottomHintTags],
      backPlayerTableRows: Array.isArray(raw.components?.backPlayerTableRows)
        ? raw.components.backPlayerTableRows.map((r) => ({ ...r }))
        : base.components.backPlayerTableRows.map((r) => ({ ...r })),
    },
    nightOrder: {
      ...base.nightOrder,
      ...(rawNo ?? {}),
      customFirstNightOrder: Array.isArray(rawNo?.customFirstNightOrder)
        ? [...rawNo.customFirstNightOrder]
        : [],
      customOtherNightOrder: Array.isArray(rawNo?.customOtherNightOrder)
        ? [...rawNo.customOtherNightOrder]
        : [],
      hiddenFirstNightIds: Array.isArray(rawNo?.hiddenFirstNightIds)
        ? [...rawNo.hiddenFirstNightIds]
        : [],
      hiddenOtherNightIds: Array.isArray(rawNo?.hiddenOtherNightIds)
        ? [...rawNo.hiddenOtherNightIds]
        : [],
      stripPlacement: rawNo?.stripPlacement === 'manual' ? 'manual' : 'auto',
      stripOffsetX: clampInt(rawNo?.stripOffsetX, 0, 160, base.nightOrder.stripOffsetX),
      stripTop: clampInt(rawNo?.stripTop, 0, 480, base.nightOrder.stripTop),
      stripBottom: clampInt(rawNo?.stripBottom, 0, 480, base.nightOrder.stripBottom),
      stripLayer: rawNo?.stripLayer === 'below-frame' ? 'below-frame' : 'above-frame',
    },
    elements: {
      logo: { ...base.elements.logo, ...(el?.logo ?? {}) },
      titleOffset: { ...base.elements.titleOffset, ...(el?.titleOffset ?? {}) },
      metaBadge: { ...base.elements.metaBadge, ...(el?.metaBadge ?? {}) },
      topNotice: { ...base.elements.topNotice, ...(el?.topNotice ?? {}) },
      mechanics: { ...base.elements.mechanics, ...(el?.mechanics ?? {}) },
      frontQr: { ...base.elements.frontQr, ...(el?.frontQr ?? {}) },
    },
    roleStyle: {
      ...base.roleStyle,
      ...(rawRs ?? {}),
      dividerCustomLabels:
        rawRs?.dividerCustomLabels && typeof rawRs.dividerCustomLabels === 'object'
          ? { ...rawRs.dividerCustomLabels }
          : {},
      factionColorOverrides:
        rawRs?.factionColorOverrides && typeof rawRs.factionColorOverrides === 'object'
          ? { ...rawRs.factionColorOverrides }
          : {},
    },
  }
}

export function hydrateMakerDraft(raw: MakerDraft): MakerDraft {
  return {
    ...raw,
    version: typeof raw.version === 'string' ? raw.version : '',
    design: hydrateMakerDesign(raw.design),
  }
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
