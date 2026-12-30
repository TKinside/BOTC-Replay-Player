import { useEffect, useState } from 'react'
import {
  MAKER_FONTS,
  ensureMakerFontLoaded,
  resolveFontFamilyCss,
  type MakerFontCategory,
} from '@/lib/maker/fontRegistry'
import { MAKER_FRAME_ARTS, resolveFrameThumbUrl } from '@/lib/maker/frames'
import {
  MAKER_ILLUSTRATED_ORNAMENTS,
  MAKER_NIGHT_STRIP_SWATCHES,
  MAKER_PAPER_PRESETS,
  MAKER_PATTERN_OPTIONS,
  MAKER_THEME_CATEGORIES,
  MAKER_THEMES,
  getMakerTheme,
  resolveEffectiveFrontVeilOpacity,
  resolveOrnamentImageUrl,
  resolveThemeImageUrl,
  type MakerThemeSpec,
} from '@/lib/maker/themes'
import {
  MAKER_FORMATS,
  hydrateMakerDesign,
  type ColumnBalanceMode,
  type MakerCanvasFormatId,
  type MakerCornerOrnamentId,
  type MakerCustomFontAsset,
  type MakerDesignConfig,
  type MakerDesignPatternChoice,
  type MakerDividerStyle,
  type MakerRoleCardStyle,
  type MakerThemeCategoryId,
  type TitleBannerId,
  type TitleEffectId,
  type TitleTextureId,
} from '@/lib/maker/types'
import { TITLE_WORD_ART_PRESETS } from '../canvas/TitleWordArtSvg'
import { IconPalette, IconSliders, IconType, IconUpload } from '../MakerIcons'
import { MakerAccordion, MakerSwitch } from '../MakerPrimitives'

export type ThemeSubTab = 'themes' | 'title' | 'layout'

export interface ThemeLayoutTabProps {
  design: MakerDesignConfig
  customFonts: readonly MakerCustomFontAsset[]
  locale: 'zh-CN' | 'en'
  activeSubTab?: ThemeSubTab
  onSubTabChange?: (next: ThemeSubTab) => void
  onUpdateDesign: (updater: (prev: MakerDesignConfig) => MakerDesignConfig) => void
  onAddCustomFont: (asset: MakerCustomFontAsset) => Promise<void>
  onNotify: (msg: string) => void
}

const STRIP_SWATCHES = MAKER_NIGHT_STRIP_SWATCHES.map((s) => s.hex)

const TEXTURES: readonly { id: TitleTextureId; label: string }[] = [
  { id: 'none', label: '无' },
  { id: 'gold-foil', label: '烫金' },
  { id: 'ink-wash', label: '水墨' },
  { id: 'parchment', label: '羊皮' },
  { id: 'crimson-lacquer', label: '朱漆' },
  { id: 'celadon', label: '青瓷' },
  { id: 'starlight', label: '星辉' },
]

const BANNERS: readonly { id: TitleBannerId; label: string }[] = [
  { id: 'none', label: '无' },
  { id: 'double-rule', label: '双线菱' },
  { id: 'scroll-ribbon', label: '绶带' },
  { id: 'gothic-arch', label: '尖拱' },
  { id: 'cloud-frame', label: '云框' },
  { id: 'compass-seal', label: '罗盘线' },
  { id: 'wax-crest', label: '虚框' },
]

const EFFECTS: readonly { id: TitleEffectId; label: string }[] = [
  { id: 'none', label: '无' },
  { id: 'drop-shadow', label: '轻投影' },
  { id: '3d-extrude', label: '立体' },
  { id: 'emboss', label: '浮雕' },
  { id: 'gold-outline', label: '金边' },
  { id: 'double-stroke', label: '双描边' },
  { id: 'glow', label: '柔光' },
  { id: 'engraved', label: '凹刻' },
  { id: 'vintage-stamp', label: '印戳' },
  { id: 'ink-blur', label: '晕墨' },
]

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

/** Miniature A4 schematic preview for procedural themes (or real WebP artwork thumbnail). */
function ThemeThumbnail({ theme }: { theme: MakerThemeSpec }) {
  const imgUrl = resolveThemeImageUrl(theme)
  if (imgUrl) {
    return (
      <div className="relative h-24 w-full overflow-hidden bg-[var(--bg-desk)]">
        <img
          src={imgUrl}
          alt=""
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
        />
      </div>
    )
  }
  return (
    <div
      className="relative flex h-24 w-full overflow-hidden"
      style={{ backgroundColor: theme.paperBgColor }}
    >
      <div className="h-full w-2.5 shrink-0" style={{ backgroundColor: theme.nightStripBgColor }} />
      <div
        className="flex flex-1 flex-col items-center justify-center gap-1.5 px-2"
        style={{ borderTop: `1px solid ${theme.borderColor}44`, borderBottom: `1px solid ${theme.borderColor}44` }}
      >
        <div className="h-1 w-10 rounded-full" style={{ backgroundColor: theme.accentColor }} />
        <div className="w-full space-y-1 opacity-45">
          <div className="h-0.5 w-3/4 rounded" style={{ backgroundColor: theme.inkColor }} />
          <div className="h-0.5 w-full rounded" style={{ backgroundColor: theme.inkColor }} />
          <div className="h-0.5 w-2/3 rounded" style={{ backgroundColor: theme.inkColor }} />
          <div className="h-0.5 w-5/6 rounded" style={{ backgroundColor: theme.inkColor }} />
        </div>
      </div>
      <div className="h-full w-2.5 shrink-0" style={{ backgroundColor: theme.nightStripBgColor }} />
    </div>
  )
}

export function ThemeLayoutTab({
  design: rawDesign,
  customFonts,
  locale,
  activeSubTab,
  onSubTabChange,
  onUpdateDesign,
  onAddCustomFont,
  onNotify,
}: ThemeLayoutTabProps) {
  const design = hydrateMakerDesign(rawDesign)
  const activeTheme = getMakerTheme(design.themeId)
  const effectiveVeilPct = Math.round(
    resolveEffectiveFrontVeilOpacity(activeTheme, design.veilOpacity) * 100,
  )
  const [localSubTab, setLocalSubTab] = useState<ThemeSubTab>('themes')
  const [fontCat, setFontCat] = useState<'all' | MakerFontCategory | 'custom'>('all')
  const subTab = activeSubTab ?? localSubTab
  const setSubTab = (next: ThemeSubTab) => {
    setLocalSubTab(next)
    onSubTabChange?.(next)
  }
  const [cat, setCat] = useState<MakerThemeCategoryId>('all')

  // Preload lightweight Latin decorative fonts (<100KB) when opening Title tab
  useEffect(() => {
    if (subTab !== 'title') return
    for (const id of ['unifraktur-maguntia', 'cinzel-decorative', 'pirata-one', 'almendra-display']) {
      void ensureMakerFontLoaded(id).catch(() => {})
    }
  }, [subTab])

  const filteredThemes = MAKER_THEMES.filter((t) => cat === 'all' || t.category === cat)

  const handleUploadCustomFont = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() ?? 'ttf'
      const format: 'woff2' | 'ttf' | 'otf' =
        ext === 'woff2' ? 'woff2' : ext === 'otf' ? 'otf' : 'ttf'
      const mime =
        format === 'woff2' ? 'font/woff2' : format === 'otf' ? 'font/otf' : 'font/ttf'
      const buffer = await file.arrayBuffer()
      const asset: MakerCustomFontAsset = {
        id: `font_${Date.now().toString(36)}`,
        name: file.name.replace(/\.(ttf|otf|woff2)$/i, '').slice(0, 28),
        format,
        mime,
        buffer,
        createdAt: new Date().toISOString(),
      }
      await onAddCustomFont(asset)
      onUpdateDesign((prev) => ({
        ...prev,
        titleArt: { ...prev.titleArt, fontId: `custom:${asset.id}`, customFontName: asset.name },
      }))
      onNotify(locale === 'en' ? `Loaded font ${asset.name}` : `已加载字体「${asset.name}」`)
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '加载字体失败')
    } finally {
      e.target.value = ''
    }
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Quiet Sub-Tab Strip */}
      <div className="flex shrink-0 items-center gap-1 border-b border-[var(--line)] px-3 pb-2">
        {([
          ['themes', locale === 'en' ? 'Themes' : '主题', <IconPalette key="p" size={14} />],
          ['title', locale === 'en' ? 'Title' : '标题', <IconType key="t" size={14} />],
          ['layout', locale === 'en' ? 'Layout' : '版式', <IconSliders key="l" size={14} />],
        ] as const).map(([id, label, icon]) => (
          <button
            key={id}
            type="button"
            data-testid={`maker-style-subtab-${id}`}
            onClick={() => setSubTab(id)}
            className={`flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-[12px] font-medium transition-colors ${
              subTab === id
                ? 'bg-[var(--bg-elevated)] text-[var(--accent)] ring-1 ring-[var(--line)]'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {icon}
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* Themes Gallery + Merlin-style Independent Layer Mixer */}
      {subTab === 'themes' ? (
        <div className="flex-1 space-y-4 overflow-y-auto p-3 text-[12px]">
          {/* Independent Layer Mixer */}
          <div className="space-y-3 rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold text-[var(--ink)]">
                {locale === 'en' ? 'Layer Mixer (Paper · Pattern · Strips · Corners)' : '独立图层拼接'}
              </span>
              <button
                type="button"
                onClick={() =>
                  onUpdateDesign((prev) => ({
                    ...prev,
                    paperBgColor: activeTheme.paperBgColor,
                    patternId: 'auto',
                    nightStripBgColor: activeTheme.nightStripBgColor,
                    nightStripTextColor: activeTheme.nightStripTextColor,
                    illustrationOpacity: activeTheme.frontIllustrationOpacity,
                    veilOpacity: null,
                    frame: {
                      mode: 'auto',
                      frameId: null,
                      thickness: 100,
                      opacity: 100,
                    },
                    nightOrder: {
                      ...prev.nightOrder,
                      stripPlacement: 'auto',
                    },
                    ornament: {
                      ...prev.ornament,
                      cornerId: 'auto',
                      borderLine: 'auto',
                      artSize: 188,
                      inset: activeTheme.category === 'minimal' ? 10 : 0,
                      artInset: 0,
                      opacity: 96,
                      color: '',
                      bleedOverNightStrips: true,
                      customCornerUrl: '',
                      customOverlayUrl: '',
                    },
                  }))
                }
                className="text-[10px] text-[var(--accent)] hover:underline"
              >
                {locale === 'en' ? 'Follow Theme' : '全部随主题'}
              </button>
            </div>

            {/* 9 Paper Base Presets */}
            <div className="space-y-1">
              <span className="text-[11px] text-[var(--ink-muted)]">
                {locale === 'en' ? 'Paper Base Color' : '纸面底色（9 款快捷纸底）'}
              </span>
              <div className="flex items-center gap-1.5">
                <select
                  data-testid="maker-paper-preset-select"
                  value={
                    MAKER_PAPER_PRESETS.find((p) => p.hex?.toLowerCase() === design.paperBgColor.toLowerCase())?.id ??
                    (design.paperBgColor.toLowerCase() === activeTheme.paperBgColor.toLowerCase() ? 'auto' : 'custom')
                  }
                  onChange={(e) => {
                    const found = MAKER_PAPER_PRESETS.find((p) => p.id === e.target.value)
                    if (!found) return
                    const nextPaper = found.hex ?? activeTheme.paperBgColor
                    onUpdateDesign((prev) => ({ ...prev, paperBgColor: nextPaper }))
                  }}
                  className="input-field h-8 min-w-0 flex-1 rounded-md text-[11px]"
                >
                  {MAKER_PAPER_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {locale === 'en' ? p.labelEn : p.labelZh}
                    </option>
                  ))}
                  <option value="custom">{locale === 'en' ? 'Custom Color' : '自定义颜色'}</option>
                </select>
                <input
                  type="color"
                  aria-label="自定义纸底色"
                  value={design.paperBgColor}
                  onChange={(e) => onUpdateDesign((prev) => ({ ...prev, paperBgColor: e.target.value }))}
                  className="h-7 w-8 shrink-0 cursor-pointer rounded border border-[var(--line)] bg-transparent p-0.5"
                />
              </div>
            </div>

            {/* 13 Independent Pattern Options */}
            <div className="space-y-1">
              <span className="text-[11px] text-[var(--ink-muted)]">
                {locale === 'en' ? 'Paper Pattern' : '纸面底纹（独立混搭）'}
              </span>
              <select
                data-testid="maker-pattern-select"
                value={design.patternId}
                onChange={(e) =>
                  onUpdateDesign((prev) => ({
                    ...prev,
                    patternId: e.target.value as MakerDesignPatternChoice,
                  }))
                }
                className="input-field h-8 w-full rounded-md text-[11px]"
              >
                {MAKER_PATTERN_OPTIONS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {locale === 'en' ? p.labelEn : p.labelZh}
                  </option>
                ))}
              </select>
            </div>

            {/* Night Strip Color Swatches */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] text-[var(--ink-muted)]">
                  {locale === 'en' ? 'Night Strips Color' : '左右夜序条配色'}
                </span>
                <button
                  type="button"
                  onClick={() =>
                    onUpdateDesign((prev) => ({
                      ...prev,
                      nightStripBgColor: activeTheme.nightStripBgColor,
                      nightStripTextColor: activeTheme.nightStripTextColor,
                    }))
                  }
                  className="text-[10px] text-[var(--accent)] hover:underline"
                >
                  {locale === 'en' ? 'Theme' : '随主题'}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {MAKER_NIGHT_STRIP_SWATCHES.map((sw) => {
                  const isLight = sw.hex.toLowerCase().startsWith('#e') || sw.hex.toLowerCase().startsWith('#f')
                  return (
                    <button
                      key={sw.hex}
                      type="button"
                      title={sw.labelZh}
                      onClick={() =>
                        onUpdateDesign((prev) => ({
                          ...prev,
                          nightStripBgColor: sw.hex,
                          nightStripTextColor: isLight ? '#282018' : '#FBF8F0',
                        }))
                      }
                      className={`size-5 rounded-full border ${
                        design.nightStripBgColor.toLowerCase() === sw.hex.toLowerCase()
                          ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/35'
                          : 'border-[var(--line)]'
                      }`}
                      style={{ backgroundColor: sw.hex }}
                    />
                  )
                })}
                <input
                  type="color"
                  aria-label="自定义夜序条色"
                  value={design.nightStripBgColor}
                  onChange={(e) => onUpdateDesign((prev) => ({ ...prev, nightStripBgColor: e.target.value }))}
                  className="h-5 w-7 cursor-pointer border-0 bg-transparent p-0"
                />
              </div>
            </div>

            {/* Full-Page Continuous Frames (8 Sets) */}
            <div className="space-y-2 border-t border-[var(--line)] pt-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-[var(--ink)]">
                  {locale === 'en' ? 'Full-Page Frames (8 Sets)' : '整页连续边框（8 套）'}
                </span>
                <div className="flex items-center gap-1">
                  {([
                    ['auto', locale === 'en' ? 'Theme' : '随主题'],
                    ['none', locale === 'en' ? 'None' : '无'],
                  ] as const).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      data-testid={`maker-frame-mode-${mode}`}
                      onClick={() =>
                        onUpdateDesign((prev) => ({
                          ...prev,
                          frame: {
                            ...prev.frame,
                            mode,
                            frameId: mode === 'auto' ? null : prev.frame.frameId,
                          },
                          ornament: {
                            ...prev.ornament,
                            customOverlayUrl: '',
                          },
                        }))
                      }
                      className={`rounded border px-1.5 py-0.5 text-[10px] transition-colors ${
                        design.frame.mode === mode && !design.ornament.customOverlayUrl
                          ? 'border-[var(--accent)] bg-[var(--accent)]/10 font-medium text-[var(--accent)]'
                          : 'border-[var(--line)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {MAKER_FRAME_ARTS.map((item) => {
                  const active =
                    design.frame.mode === 'frame' &&
                    design.frame.frameId === item.id &&
                    !design.ornament.customOverlayUrl
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`maker-frame-${item.id}`}
                      onClick={() =>
                        onUpdateDesign((prev) => ({
                          ...prev,
                          frame: {
                            ...prev.frame,
                            mode: 'frame',
                            frameId: item.id,
                          },
                          ornament: {
                            ...prev.ornament,
                            customCornerUrl: '',
                            customOverlayUrl: '',
                          },
                        }))
                      }
                      className={`overflow-hidden rounded-md border text-left transition-colors ${
                        active
                          ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]'
                          : 'border-[var(--line)] hover:border-[var(--brass)]'
                      }`}
                    >
                      <div className="relative h-20 w-full overflow-hidden bg-[#F6F1E5]">
                        <img
                          src={resolveFrameThumbUrl(item.id)}
                          alt=""
                          loading="lazy"
                          className="h-full w-full object-contain"
                        />
                      </div>
                      <div className="truncate bg-[var(--bg-panel)] px-1.5 py-0.5 text-center text-[10px] text-[var(--ink)]">
                        {locale === 'en' ? item.nameEn : item.nameZh}
                      </div>
                    </button>
                  )
                })}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <div className="flex justify-between text-[10px] text-[var(--ink-muted)] tabular-nums">
                    <span>{locale === 'en' ? 'Thickness' : '边框粗细'}</span>
                    <span>{design.frame.thickness}%</span>
                  </div>
                  <input
                    data-testid="maker-frame-thickness-slider"
                    type="range"
                    min={100}
                    max={120}
                    step={1}
                    value={design.frame.thickness}
                    onChange={(e) =>
                      onUpdateDesign((prev) => ({
                        ...prev,
                        frame: { ...prev.frame, thickness: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[var(--accent)]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[10px] text-[var(--ink-muted)] tabular-nums">
                    <span>{locale === 'en' ? 'Opacity' : '边框浓度'}</span>
                    <span>{design.frame.opacity}%</span>
                  </div>
                  <input
                    data-testid="maker-frame-opacity-slider"
                    type="range"
                    min={0}
                    max={100}
                    step={2}
                    value={design.frame.opacity}
                    onChange={(e) =>
                      onUpdateDesign((prev) => ({
                        ...prev,
                        frame: { ...prev.frame, opacity: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[var(--accent)]"
                  />
                </label>
              </div>
            </div>

            {/* Legacy 12 Corner Ornaments tucked inside collapsible panel */}
            <div className="border-t border-[var(--line)] pt-2">
              <MakerAccordion title={locale === 'en' ? 'Corner Ornaments (Fallback)' : '四角角饰（备选）'}>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      {locale === 'en' ? '12 Illustrated Sets' : '12 套彩绘角饰'}
                    </span>
                    <div className="flex items-center gap-1">
                      {([
                        ['auto', '随主题'],
                        ['none', '无'],
                      ] as const).map(([id, label]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() =>
                            onUpdateDesign((prev) => ({
                              ...prev,
                              frame: { ...prev.frame, mode: 'corners' },
                              ornament: {
                                ...prev.ornament,
                                cornerId: id,
                                customCornerUrl: '',
                                customOverlayUrl: '',
                              },
                            }))
                          }
                          className={`rounded border px-1.5 py-0.5 text-[10px] transition-colors ${
                            design.frame.mode === 'corners' &&
                            design.ornament.cornerId === id &&
                            !design.ornament.customCornerUrl &&
                            !design.ornament.customOverlayUrl
                              ? 'border-[var(--accent)] bg-[var(--accent)]/10 font-medium text-[var(--accent)]'
                              : 'border-[var(--line)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>

              <div className="grid grid-cols-3 gap-1.5">
                {MAKER_ILLUSTRATED_ORNAMENTS.map((item) => {
                  const active =
                    design.ornament.cornerId === item.id &&
                    !design.ornament.customCornerUrl &&
                    !design.ornament.customOverlayUrl
                  const url = resolveOrnamentImageUrl(item.id)
                  return (
                    <button
                      key={item.id}
                      type="button"
                      data-testid={`maker-ornament-art-${item.id}`}
                      onClick={() =>
                        onUpdateDesign((prev) => ({
                          ...prev,
                          frame: { ...prev.frame, mode: 'corners' },
                          ornament: {
                            ...prev.ornament,
                            cornerId: item.id,
                            borderLine: prev.ornament.borderLine === 'auto' ? 'none' : prev.ornament.borderLine,
                            artInset: 0,
                            opacity: prev.ornament.opacity < 40 ? 96 : prev.ornament.opacity,
                            customCornerUrl: '',
                            customOverlayUrl: '',
                          },
                        }))
                      }
                      className={`overflow-hidden rounded-md border text-left transition-colors ${
                        active
                          ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]'
                          : 'border-[var(--line)] hover:border-[var(--brass)]'
                      }`}
                    >
                      <div
                        className="relative h-14 w-full overflow-hidden"
                        style={{ background: 'linear-gradient(90deg, #2E221B 0 28%, #F8F3E6 28% 100%)' }}
                      >
                        {url ? (
                          <img
                            src={url}
                            alt=""
                            loading="lazy"
                            className="absolute top-0 left-0 h-14 w-14 object-contain object-top-left"
                          />
                        ) : null}
                      </div>
                      <div className="truncate bg-[var(--bg-panel)] px-1 py-0.5 text-center text-[10px] text-[var(--ink)]">
                        {locale === 'en' ? item.nameEn : item.nameZh}
                      </div>
                    </button>
                  )
                })}
              </div>

              <MakerSwitch
                testId="maker-ornament-bleed-switch"
                label={locale === 'en' ? 'Bleed Over Night Strips' : '破界花饰跨越夜序条'}
                description={locale === 'en' ? 'Corner art overlaps left & right night strips' : '角饰压过两侧夜序条，图标自动留白避让'}
                checked={design.ornament.bleedOverNightStrips}
                onChange={(bleedOverNightStrips) =>
                  onUpdateDesign((prev) => ({
                    ...prev,
                    ornament: { ...prev.ornament, bleedOverNightStrips },
                  }))
                }
              />

              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <div className="flex justify-between text-[10px] text-[var(--ink-muted)] tabular-nums">
                    <span>{locale === 'en' ? 'Corner Size' : '角饰尺寸'}</span>
                    <span>{design.ornament.artSize}px</span>
                  </div>
                  <input
                    type="range"
                    min={100}
                    max={280}
                    step={4}
                    value={design.ornament.artSize}
                    onChange={(e) =>
                      onUpdateDesign((prev) => ({
                        ...prev,
                        ornament: { ...prev.ornament, artSize: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[var(--accent)]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[10px] text-[var(--ink-muted)] tabular-nums">
                    <span>{locale === 'en' ? 'Opacity' : '角饰浓度'}</span>
                    <span>{design.ornament.opacity}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={2}
                    value={design.ornament.opacity}
                    onChange={(e) =>
                      onUpdateDesign((prev) => ({
                        ...prev,
                        ornament: { ...prev.ornament, opacity: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[var(--accent)]"
                  />
                </label>
              </div>

              <MakerAccordion title={locale === 'en' ? 'Vector Ink-Saver & Custom Corner PNG' : '极简矢量线框（省墨）与自定义角饰图'}>
                <div className="grid grid-cols-4 gap-1">
                  {([
                    ['filigree', '卷草'],
                    ['brass-gear', '齿轮'],
                    ['gothic-arch', '哥特'],
                    ['chinese-cloud', '祥云'],
                    ['botanical', '枝叶'],
                    ['astral-compass', '星盘'],
                    ['art-deco', '折角'],
                  ] as readonly [MakerCornerOrnamentId, string][]).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() =>
                        onUpdateDesign((prev) => ({
                          ...prev,
                          frame: { ...prev.frame, mode: 'corners' },
                          ornament: {
                            ...prev.ornament,
                            cornerId: id,
                            customCornerUrl: '',
                            customOverlayUrl: '',
                          },
                        }))
                      }
                      className={`h-7 rounded border text-[10px] transition-colors ${
                        design.frame.mode === 'corners' &&
                        design.ornament.cornerId === id &&
                        !design.ornament.customCornerUrl &&
                        !design.ornament.customOverlayUrl
                          ? 'border-[var(--accent)] bg-[var(--accent)]/10 font-medium text-[var(--accent)]'
                          : 'border-[var(--line)] bg-[var(--bg-panel)]/70 text-[var(--ink-muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="space-y-1.5 pt-1">
                  {([
                    ['customCornerUrl', locale === 'en' ? 'Single Corner PNG' : '自定义单角透明 PNG'],
                    ['customOverlayUrl', locale === 'en' ? 'Full-Sheet Frame PNG' : '自定义整页透明边框 PNG'],
                  ] as const).map(([field, label]) => (
                    <div key={field} className="flex items-center gap-1.5">
                      <span className="min-w-0 flex-1 truncate text-[11px] text-[var(--ink-muted)]">{label}</span>
                      {design.ornament[field] ? (
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateDesign((prev) => ({
                              ...prev,
                              ornament: { ...prev.ornament, [field]: '' },
                            }))
                          }
                          className="text-[10px] text-[var(--accent)] hover:underline"
                        >
                          清除
                        </button>
                      ) : null}
                      <label className="flex h-7 shrink-0 cursor-pointer items-center gap-1 rounded border border-[var(--line)] bg-[var(--bg-panel)] px-2 text-[10px] text-[var(--ink)] hover:bg-[var(--bg-desk)]/60">
                        <IconUpload size={11} />
                        <span>上传</span>
                        <input
                          type="file"
                          accept="image/png,image/webp,image/*"
                          className="hidden"
                          onChange={async (e) => {
                            const file = e.target.files?.[0]
                            if (!file) return
                            const dataUrl = await fileToDataUrl(file)
                            onUpdateDesign((prev) => ({
                              ...prev,
                              frame: { ...prev.frame, mode: field === 'customCornerUrl' ? 'corners' : prev.frame.mode },
                              ornament: {
                                ...prev.ornament,
                                [field]: dataUrl,
                                artInset: 0,
                                opacity: Math.max(prev.ornament.opacity, 92),
                              },
                            }))
                            e.target.value = ''
                          }}
                        />
                      </label>
                    </div>
                  ))}
                </div>
              </MakerAccordion>
                </div>
              </MakerAccordion>
            </div>
          </div>

          <div className="flex flex-wrap gap-1">
            {MAKER_THEME_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCat(c.id)}
                className={`rounded-md px-2 py-1 text-[11px] transition-colors ${
                  cat === c.id
                    ? 'bg-[var(--bg-elevated)] font-medium text-[var(--ink)] ring-1 ring-[var(--line)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {locale === 'en' ? c.labelEn : c.labelZh}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {filteredThemes.map((theme) => {
              const active = design.themeId === theme.id
              return (
                <button
                  key={theme.id}
                  type="button"
                  data-testid={`maker-theme-${theme.id}`}
                  onClick={() =>
                    onUpdateDesign((prev) => ({
                      ...prev,
                      themeId: theme.id,
                      paperBgColor: theme.paperBgColor,
                      patternId: 'auto',
                      nightStripBgColor: theme.nightStripBgColor,
                      nightStripTextColor: theme.nightStripTextColor,
                      illustrationOpacity: theme.frontIllustrationOpacity,
                      veilOpacity: null,
                      frame: {
                        mode: 'auto',
                        frameId: null,
                        thickness: 100,
                        opacity: 100,
                      },
                      nightOrder: {
                        ...prev.nightOrder,
                        stripPlacement: 'auto',
                      },
                      ornament: {
                        ...prev.ornament,
                        cornerId: 'auto',
                        borderLine: 'auto',
                        inset: theme.category === 'minimal' ? 10 : 0,
                        artInset: 0,
                        color: '',
                        customCornerUrl: '',
                        customOverlayUrl: '',
                      },
                      titleArt: {
                        ...prev.titleArt,
                        colorMode: 'gradient',
                        color: theme.titleColors.start,
                        gradientStart: theme.titleColors.start,
                        gradientEnd: theme.titleColors.end,
                        textureId: 'none',
                      },
                    }))
                  }
                  className={`group overflow-hidden rounded-lg border text-left transition-colors ${
                    active
                      ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]'
                      : 'border-[var(--line)] hover:border-[var(--brass)]'
                  }`}
                >
                  <ThemeThumbnail theme={theme} />
                  <div className="truncate border-t border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-1.5 text-[11px] text-[var(--ink)]">
                    {locale === 'en' ? theme.nameEn : theme.nameZh}
                  </div>
                </button>
              )
            })}
          </div>

          {/* Always-visible backdrop & reading veil balance controls */}
          <div className="space-y-2.5 rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] p-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[var(--ink)]">
                {locale === 'en' ? 'Backdrop & Veil' : '底图浓度与阅读护底'}
              </span>
              {design.veilOpacity !== null ? (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateDesign((prev) => ({
                      ...prev,
                      veilOpacity: null,
                      veilMarginScale: 1,
                    }))
                  }
                  className="text-[11px] text-[var(--accent)] hover:underline"
                >
                  {locale === 'en' ? 'Reset' : '恢复预设'}
                </button>
              ) : null}
            </div>
            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
                <span>{locale === 'en' ? 'Front Backdrop' : '正面插画浓度'}</span>
                <span>{design.illustrationOpacity}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={design.illustrationOpacity}
                onChange={(e) => onUpdateDesign((prev) => ({ ...prev, illustrationOpacity: Number(e.target.value) }))}
                className="w-full accent-[var(--accent)]"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
                <span>{locale === 'en' ? 'Reading Veil' : '阅读护底浓淡'}</span>
                <span>{effectiveVeilPct}%</span>
              </div>
              <input
                data-testid="maker-veil-opacity-slider"
                type="range"
                min={0}
                max={100}
                value={effectiveVeilPct}
                onChange={(e) => onUpdateDesign((prev) => ({ ...prev, veilOpacity: Number(e.target.value) }))}
                className="w-full accent-[var(--accent)]"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
                <span>{locale === 'en' ? 'Margin Scale' : '护底留边缩放'}</span>
                <span>{design.veilMarginScale.toFixed(2)}×</span>
              </div>
              <input
                type="range"
                min={0.6}
                max={1.3}
                step={0.05}
                value={design.veilMarginScale}
                onChange={(e) => onUpdateDesign((prev) => ({ ...prev, veilMarginScale: Number(e.target.value) }))}
                className="w-full accent-[var(--accent)]"
              />
            </label>
          </div>

          <MakerAccordion title={locale === 'en' ? 'Custom Banners & Front/Back Images' : '自定义顶/底氛围图与正反面底图'}>
            <div className="space-y-1.5">
              <div className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Night Strips' : '夜序条色'}</div>
              <div className="flex flex-wrap items-center gap-1.5">
                {STRIP_SWATCHES.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    onClick={() => onUpdateDesign((prev) => ({ ...prev, nightStripBgColor: hex }))}
                    className={`size-5 rounded-full border ${
                      design.nightStripBgColor === hex ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/35' : 'border-[var(--line)]'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-1">
              {([
                ['headerUrl', locale === 'en' ? 'Header Banner' : '页眉横幅（软羽化破界）'],
                ['footerUrl', locale === 'en' ? 'Footer Banner' : '页脚氛围（软羽化破界）'],
                ['frontBgUrl', locale === 'en' ? 'Front Background' : '正面整页底图'],
                ['backBgUrl', locale === 'en' ? 'Back Background' : '背面封底底图'],
              ] as const).map(([key, label]) => (
                <div key={key} className="flex items-center gap-1.5">
                  <input
                    value={design.customImages[key]}
                    onChange={(e) =>
                      onUpdateDesign((prev) => ({
                        ...prev,
                        customImages: { ...prev.customImages, [key]: e.target.value },
                      }))
                    }
                    placeholder={`${label} URL`}
                    className="input-field h-8 min-w-0 flex-1 rounded-md text-[11px]"
                  />
                  {design.customImages[key] ? (
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateDesign((prev) => ({
                          ...prev,
                          customImages: { ...prev.customImages, [key]: '' },
                        }))
                      }
                      className="shrink-0 text-[10px] text-[var(--accent)] hover:underline"
                    >
                      清除
                    </button>
                  ) : null}
                  <label className="flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--ink)] hover:bg-[var(--bg-desk)]/60">
                    <IconUpload size={12} />
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0]
                        if (!file) return
                        const dataUrl = await fileToDataUrl(file)
                        onUpdateDesign((prev) => ({
                          ...prev,
                          customImages: { ...prev.customImages, [key]: dataUrl },
                        }))
                        e.target.value = ''
                      }}
                    />
                  </label>
                </div>
              ))}
            </div>
          </MakerAccordion>
        </div>
      ) : null}

      {/* Title Art */}
      {subTab === 'title' ? (
        <div className="flex-1 space-y-4 overflow-y-auto p-3 text-[12px]">
          <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--bg-desk)]/45 p-0.5">
            <button
              type="button"
              onClick={() => onUpdateDesign((prev) => ({ ...prev, titleArt: { ...prev.titleArt, mode: 'text' } }))}
              className={`h-7 rounded-md text-[12px] font-medium transition-colors ${
                design.titleArt.mode === 'text' ? 'bg-[var(--bg-elevated)] text-[var(--ink)] shadow-2xs' : 'text-[var(--ink-muted)]'
              }`}
            >
              {locale === 'en' ? 'Lettering' : '文字标题'}
            </button>
            <label className={`flex h-7 cursor-pointer items-center justify-center rounded-md text-[12px] font-medium transition-colors ${
              design.titleArt.mode === 'image' ? 'bg-[var(--bg-elevated)] text-[var(--ink)] shadow-2xs' : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}>
              {locale === 'en' ? 'PNG Image' : 'PNG 艺术字'}
              <input
                type="file"
                accept="image/png,image/webp"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  const dataUrl = await fileToDataUrl(file)
                  onUpdateDesign((prev) => ({
                    ...prev,
                    titleArt: { ...prev.titleArt, mode: 'image', imageUrl: dataUrl },
                  }))
                  e.target.value = ''
                }}
              />
            </label>
          </div>

          <div className="space-y-1.5">
            <div className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Style Presets' : '风格预设'}</div>
            <div className="grid grid-cols-2 gap-1.5">
              {TITLE_WORD_ART_PRESETS.map((p) => {
                const active = design.titleArt.presetId === p.id
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      onUpdateDesign((prev) => ({
                        ...prev,
                        titleArt: { ...prev.titleArt, presetId: p.id, ...p.patch },
                      }))
                    }
                    className={`rounded-lg border px-2.5 py-2 text-left text-[12px] transition-colors ${
                      active
                        ? 'border-[var(--accent)] bg-[var(--bg-elevated)] font-medium text-[var(--accent)]'
                        : 'border-[var(--line)] bg-[var(--bg-elevated)]/70 text-[var(--ink)] hover:border-[var(--brass)]'
                    }`}
                  >
                    {locale === 'en' ? p.labelEn : p.labelZh}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Decorative Fonts (18 Offline OFL)' : '标题花字（18款本地开源）'}</span>
              <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-[var(--accent)] hover:underline">
                <IconUpload size={12} />
                <span>{locale === 'en' ? 'Upload' : '上传字体'}</span>
                <input
                  type="file"
                  accept=".ttf,.otf,.woff2"
                  className="hidden"
                  onChange={handleUploadCustomFont}
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-1">
              {([
                ['all', '全部'],
                ['calligraphy', '书法'],
                ['ornamental', '花饰古籍'],
                ['poster', '潮流像素'],
                ['gothic-latin', '西文哥特'],
                ['system', '系统'],
                ...(customFonts.length > 0 ? [['custom', '自定义'] as const] : []),
              ] as const).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setFontCat(id)}
                  className={`rounded-md px-2 py-0.5 text-[11px] transition-colors ${
                    fontCat === id
                      ? 'bg-[var(--bg-elevated)] font-medium text-[var(--accent)] ring-1 ring-[var(--accent)]/40'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="grid max-h-60 grid-cols-2 gap-1.5 overflow-y-auto pr-0.5">
              {fontCat !== 'custom'
                ? MAKER_FONTS.filter((f) => fontCat === 'all' || f.category === fontCat).map((f) => {
                    const active = design.titleArt.fontId === f.id
                    return (
                      <button
                        key={f.id}
                        type="button"
                        data-testid={`maker-font-card-${f.id}`}
                        onClick={() => {
                          void ensureMakerFontLoaded(f.id).catch(() => {})
                          onUpdateDesign((prev) => ({
                            ...prev,
                            titleArt: { ...prev.titleArt, fontId: f.id },
                          }))
                        }}
                        className={`flex flex-col items-start rounded-lg border px-2 py-1.5 text-left transition-colors ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent)]/8 text-[var(--accent)]'
                            : 'border-[var(--line)] bg-[var(--bg-elevated)]/70 text-[var(--ink)] hover:border-[var(--brass)]'
                        }`}
                      >
                        <span
                          className="w-full truncate text-[12px] font-medium"
                          style={{
                            fontFamily:
                              f.category === 'gothic-latin'
                                ? resolveFontFamilyCss(f.id)
                                : undefined,
                          }}
                        >
                          {locale === 'en' ? f.labelEn : f.labelZh}
                        </span>
                        <span className="text-[10px] text-[var(--ink-muted)]">
                          {locale === 'en' ? f.tagEn : f.tagZh}
                        </span>
                      </button>
                    )
                  })
                : null}
              {(fontCat === 'all' || fontCat === 'custom')
                ? customFonts.map((f) => {
                    const fid = `custom:${f.id}`
                    const active = design.titleArt.fontId === fid
                    return (
                      <button
                        key={fid}
                        type="button"
                        onClick={() =>
                          onUpdateDesign((prev) => ({
                            ...prev,
                            titleArt: { ...prev.titleArt, fontId: fid, customFontName: f.name },
                          }))
                        }
                        className={`flex flex-col items-start rounded-lg border px-2 py-1.5 text-left transition-colors ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent)]/8 text-[var(--accent)]'
                            : 'border-[var(--line)] bg-[var(--bg-elevated)]/70 text-[var(--ink)] hover:border-[var(--brass)]'
                        }`}
                      >
                        <span className="w-full truncate text-[12px] font-medium">{f.name}</span>
                        <span className="text-[10px] text-[var(--ink-muted)]">自定义上传</span>
                      </button>
                    )
                  })
                : null}
            </div>
          </div>

          <div className="space-y-3">
            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
                <span>{locale === 'en' ? 'Font Size' : '字号'}</span>
                <span>{design.titleArt.fontSize}px</span>
              </div>
              <input
                type="range"
                min={26}
                max={82}
                value={design.titleArt.fontSize}
                onChange={(e) =>
                  onUpdateDesign((prev) => ({
                    ...prev,
                    titleArt: { ...prev.titleArt, fontSize: Number(e.target.value) },
                  }))
                }
                className="w-full accent-[var(--accent)]"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
                <span>{locale === 'en' ? 'Letter Spacing' : '字间距'}</span>
                <span>{design.titleArt.letterSpacing}px</span>
              </div>
              <input
                type="range"
                min={0}
                max={20}
                value={design.titleArt.letterSpacing}
                onChange={(e) =>
                  onUpdateDesign((prev) => ({
                    ...prev,
                    titleArt: { ...prev.titleArt, letterSpacing: Number(e.target.value) },
                  }))
                }
                className="w-full accent-[var(--accent)]"
              />
            </label>
          </div>

          <MakerAccordion title={locale === 'en' ? 'Frames, Textures & Effects' : '进阶装饰与特效'}>
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Apply To' : '应用范围'}</span>
                <select
                  value={design.titleArt.target}
                  onChange={(e) =>
                    onUpdateDesign((prev) => ({
                      ...prev,
                      titleArt: { ...prev.titleArt, target: e.target.value as 'front' | 'back' | 'both' },
                    }))
                  }
                  className="input-field h-8 w-full rounded-md text-[12px]"
                >
                  <option value="both">{locale === 'en' ? 'Front & Back' : '正反面'}</option>
                  <option value="front">{locale === 'en' ? 'Front Only' : '仅正面'}</option>
                  <option value="back">{locale === 'en' ? 'Back Only' : '仅背面'}</option>
                </select>
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Align' : '对齐'}</span>
                <select
                  value={design.titleArt.align}
                  onChange={(e) =>
                    onUpdateDesign((prev) => ({
                      ...prev,
                      titleArt: { ...prev.titleArt, align: e.target.value as 'left' | 'center' | 'right' },
                    }))
                  }
                  className="input-field h-8 w-full rounded-md text-[12px]"
                >
                  <option value="center">居中</option>
                  <option value="left">左对齐</option>
                  <option value="right">右对齐</option>
                </select>
              </label>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Color & Outline' : '填充色与描边'}</span>
              <div className="grid grid-cols-2 gap-1 rounded-md border border-[var(--line)] bg-[var(--bg-desk)]/45 p-0.5">
                {([
                  ['solid', '纯色'],
                  ['gradient', '渐变'],
                ] as const).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() =>
                      onUpdateDesign((prev) => ({
                        ...prev,
                        titleArt: { ...prev.titleArt, colorMode: m },
                      }))
                    }
                    className={`h-7 rounded text-[11px] transition-colors ${
                      design.titleArt.colorMode === m
                        ? 'bg-[var(--bg-elevated)] font-medium text-[var(--ink)] shadow-2xs'
                        : 'text-[var(--ink-muted)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              {design.titleArt.colorMode === 'solid' ? (
                <input
                  type="color"
                  value={design.titleArt.color || activeTheme.inkColor}
                  onChange={(e) =>
                    onUpdateDesign((prev) => ({
                      ...prev,
                      titleArt: { ...prev.titleArt, color: e.target.value, textureId: 'none' },
                    }))
                  }
                  className="h-7 w-full cursor-pointer rounded border border-[var(--line)] bg-transparent p-0.5"
                />
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="color"
                    title="渐变起色"
                    value={design.titleArt.gradientStart}
                    onChange={(e) =>
                      onUpdateDesign((prev) => ({
                        ...prev,
                        titleArt: { ...prev.titleArt, gradientStart: e.target.value, textureId: 'none' },
                      }))
                    }
                    className="h-7 w-full cursor-pointer rounded border border-[var(--line)] bg-transparent p-0.5"
                  />
                  <input
                    type="color"
                    title="渐变止色"
                    value={design.titleArt.gradientEnd}
                    onChange={(e) =>
                      onUpdateDesign((prev) => ({
                        ...prev,
                        titleArt: { ...prev.titleArt, gradientEnd: e.target.value, textureId: 'none' },
                      }))
                    }
                    className="h-7 w-full cursor-pointer rounded border border-[var(--line)] bg-transparent p-0.5"
                  />
                </div>
              )}
              <div className="flex items-center gap-2 pt-1">
                <input
                  type="color"
                  title="描边颜色"
                  value={design.titleArt.strokeColor || '#C9A24E'}
                  onChange={(e) =>
                    onUpdateDesign((prev) => ({
                      ...prev,
                      titleArt: {
                        ...prev.titleArt,
                        strokeColor: e.target.value,
                        strokeWidth: prev.titleArt.strokeWidth > 0 ? prev.titleArt.strokeWidth : 1.4,
                      },
                    }))
                  }
                  className="h-7 w-8 shrink-0 cursor-pointer rounded border border-[var(--line)] bg-transparent p-0.5"
                />
                <label className="flex-1 space-y-0.5">
                  <div className="flex justify-between text-[10px] text-[var(--ink-muted)] tabular-nums">
                    <span>{locale === 'en' ? 'Stroke Width' : '描边粗细'}</span>
                    <span>{(design.titleArt.strokeWidth || 0).toFixed(1)}px</span>
                  </div>
                  <input
                    data-testid="maker-title-stroke-slider"
                    type="range"
                    min={0}
                    max={5}
                    step={0.2}
                    value={design.titleArt.strokeWidth || 0}
                    onChange={(e) =>
                      onUpdateDesign((prev) => ({
                        ...prev,
                        titleArt: { ...prev.titleArt, strokeWidth: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[var(--accent)]"
                  />
                </label>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Texture' : '填充纹理'}</span>
              <div className="flex flex-wrap gap-1">
                {TEXTURES.map((tx) => (
                  <button
                    key={tx.id}
                    type="button"
                    onClick={() =>
                      onUpdateDesign((prev) => ({
                        ...prev,
                        titleArt: { ...prev.titleArt, textureId: tx.id },
                      }))
                    }
                    className={`rounded-md border px-2 py-1 text-[11px] transition-colors ${
                      design.titleArt.textureId === tx.id
                        ? 'border-[var(--accent)]/50 bg-[var(--accent)]/10 font-medium text-[var(--accent)]'
                        : 'border-[var(--line)] bg-[var(--bg-elevated)]/60 text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {tx.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Banner Frame' : '标题框饰'}</span>
              <div className="flex flex-wrap gap-1">
                {BANNERS.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() =>
                      onUpdateDesign((prev) => ({
                        ...prev,
                        titleArt: { ...prev.titleArt, bannerId: b.id },
                      }))
                    }
                    className={`rounded-md border px-2 py-1 text-[11px] transition-colors ${
                      design.titleArt.bannerId === b.id
                        ? 'border-[var(--accent)]/50 bg-[var(--accent)]/10 font-medium text-[var(--accent)]'
                        : 'border-[var(--line)] bg-[var(--bg-elevated)]/60 text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {b.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Effect' : '文字质感'}</span>
              <div className="flex flex-wrap gap-1">
                {EFFECTS.map((ef) => (
                  <button
                    key={ef.id}
                    type="button"
                    onClick={() =>
                      onUpdateDesign((prev) => ({
                        ...prev,
                        titleArt: { ...prev.titleArt, effectId: ef.id },
                      }))
                    }
                    className={`rounded-md border px-2 py-1 text-[11px] transition-colors ${
                      design.titleArt.effectId === ef.id
                        ? 'border-[var(--accent)]/50 bg-[var(--accent)]/10 font-medium text-[var(--accent)]'
                        : 'border-[var(--line)] bg-[var(--bg-elevated)]/60 text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {ef.label}
                  </button>
                ))}
              </div>
            </div>
          </MakerAccordion>
        </div>
      ) : null}

      {/* Layout & Spacing */}
      {subTab === 'layout' ? (
        <div className="flex-1 space-y-4 overflow-y-auto p-3 text-[12px]">
          <label className="block space-y-1.5">
            <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Canvas Format' : '画幅尺寸'}</span>
            <select
              data-testid="maker-format-select"
              value={design.layout.format}
              onChange={(e) =>
                onUpdateDesign((prev) => ({
                  ...prev,
                  layout: { ...prev.layout, format: e.target.value as MakerCanvasFormatId },
                }))
              }
              className="input-field h-9 w-full rounded-lg text-[12px]"
            >
              {MAKER_FORMATS.map((f) => (
                <option key={f.id} value={f.id}>
                  {locale === 'en' ? f.labelEn : f.labelZh}
                </option>
              ))}
            </select>
          </label>

          {design.layout.format === 'custom' ? (
            <div className="grid grid-cols-2 gap-2">
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--ink-muted)]">宽 (px)</span>
                <input
                  type="number"
                  value={design.layout.customWidth}
                  onChange={(e) =>
                    onUpdateDesign((prev) => ({
                      ...prev,
                      layout: { ...prev.layout, customWidth: Number(e.target.value) || 794 },
                    }))
                  }
                  className="input-field h-8 w-full rounded-md text-[12px] tabular-nums"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-[var(--ink-muted)]">高 (px)</span>
                <input
                  type="number"
                  value={design.layout.customHeight}
                  onChange={(e) =>
                    onUpdateDesign((prev) => ({
                      ...prev,
                      layout: { ...prev.layout, customHeight: Number(e.target.value) || 1123 },
                    }))
                  }
                  className="input-field h-8 w-full rounded-md text-[12px] tabular-nums"
                />
              </label>
            </div>
          ) : null}

          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Column Balance' : '双栏分布方式'}</span>
            <select
              value={design.layout.columnBalance}
              onChange={(e) =>
                onUpdateDesign((prev) => ({
                  ...prev,
                  layout: { ...prev.layout, columnBalance: e.target.value as ColumnBalanceMode },
                }))
              }
              className="input-field h-9 w-full rounded-lg text-[12px]"
            >
              <option value="left_first">{locale === 'en' ? 'Smart Left-First' : '智能左优先'}</option>
              <option value="strict_left">{locale === 'en' ? 'Strict Left Heavy' : '严格左多右少'}</option>
              <option value="height_balanced">{locale === 'en' ? 'Height Balanced' : '按高度自动均衡'}</option>
            </select>
          </label>

          {/* Role Card & Divider Styles */}
          <div className="space-y-2.5 border-t border-[var(--line)] pt-3">
            <div className="space-y-1">
              <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Role Card Style' : '角色卡片底纹'}</span>
              <div className="grid grid-cols-4 gap-1 rounded-lg border border-[var(--line)] bg-[var(--bg-desk)]/45 p-0.5">
                {([
                  ['none', '无底纹'],
                  ['soft-tint', '柔底条'],
                  ['framed-card', '细边卡'],
                  ['ribbon', '纸带'],
                ] as readonly [MakerRoleCardStyle, string][]).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    data-testid={`maker-card-style-${id}`}
                    onClick={() =>
                      onUpdateDesign((prev) => ({
                        ...prev,
                        roleStyle: { ...prev.roleStyle, cardStyle: id },
                      }))
                    }
                    className={`h-7 rounded-md text-[11px] transition-colors ${
                      design.roleStyle.cardStyle === id
                        ? 'bg-[var(--bg-elevated)] font-medium text-[var(--ink)] shadow-2xs'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Faction Divider' : '阵营分割样式'}</span>
              <div className="grid grid-cols-4 gap-1 rounded-lg border border-[var(--line)] bg-[var(--bg-desk)]/45 p-0.5">
                {([
                  ['diamond', '菱形'],
                  ['double-rule', '双线'],
                  ['pill', '色带'],
                  ['crest', '花饰'],
                  ['banner-ribbon', '燕尾幅'],
                  ['bracket', '雕版括'],
                  ['minimal', '极简'],
                ] as readonly [MakerDividerStyle, string][]).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    data-testid={`maker-divider-style-${id}`}
                    onClick={() =>
                      onUpdateDesign((prev) => ({
                        ...prev,
                        roleStyle: { ...prev.roleStyle, dividerStyle: id },
                      }))
                    }
                    className={`h-7 rounded-md text-[11px] transition-colors ${
                      design.roleStyle.dividerStyle === id
                        ? 'bg-[var(--bg-elevated)] font-medium text-[var(--ink)] shadow-2xs'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <MakerSwitch
              label={locale === 'en' ? 'Semantic Keyword Coloring' : '能力关键词着色'}
              checked={design.roleStyle.semanticHighlight}
              onChange={(v) =>
                onUpdateDesign((prev) => ({
                  ...prev,
                  roleStyle: { ...prev.roleStyle, semanticHighlight: v },
                }))
              }
            />
          </div>

          {/* Always-visible Role Typography & Spacing controls */}
          <div className="space-y-2.5 border-t border-[var(--line)] pt-3">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[var(--ink)]">
                {locale === 'en' ? 'Typography & Spacing' : '字号与间距微调'}
              </span>
              <button
                type="button"
                data-testid="maker-reset-autofit-btn"
                onClick={() =>
                  onUpdateDesign((prev) => ({
                    ...prev,
                    layout: { ...prev.layout, autoFit: true, iconScale: 1, colGap: 22 },
                    roleStyle: { ...prev.roleStyle, nameSizeDelta: 1.4, abilitySizeDelta: 0, cardPadY: 3 },
                  }))
                }
                className="text-[11px] text-[var(--accent)] hover:underline"
              >
                {locale === 'en' ? 'Reset Auto-fit' : '恢复自动适配'}
              </button>
            </div>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
                <span>{locale === 'en' ? 'Role Name Delta' : '角色名字号增量'}</span>
                <span>+{design.roleStyle.nameSizeDelta.toFixed(1)}px</span>
              </div>
              <input
                type="range"
                min={-1}
                max={5}
                step={0.2}
                value={design.roleStyle.nameSizeDelta}
                onChange={(e) =>
                  onUpdateDesign((prev) => ({
                    ...prev,
                    roleStyle: { ...prev.roleStyle, nameSizeDelta: Number(e.target.value) },
                  }))
                }
                className="w-full accent-[var(--accent)]"
              />
            </label>

            {design.layout.autoFit ? (
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
                  <span>{locale === 'en' ? 'Ability Size Adjust' : '能力正文字号微调'}</span>
                  <span>{design.roleStyle.abilitySizeDelta >= 0 ? '+' : ''}{design.roleStyle.abilitySizeDelta.toFixed(1)}px</span>
                </div>
                <input
                  data-testid="maker-ability-size-delta-slider"
                  type="range"
                  min={-2.5}
                  max={4.5}
                  step={0.2}
                  value={design.roleStyle.abilitySizeDelta}
                  onChange={(e) =>
                    onUpdateDesign((prev) => ({
                      ...prev,
                      roleStyle: { ...prev.roleStyle, abilitySizeDelta: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-[var(--accent)]"
                />
              </label>
            ) : (
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
                  <span>{locale === 'en' ? 'Ability Font Size' : '能力正文字号'}</span>
                  <span>{design.layout.fontSize.toFixed(1)}px</span>
                </div>
                <input
                  type="range"
                  min={7.5}
                  max={16}
                  step={0.2}
                  value={design.layout.fontSize}
                  onChange={(e) =>
                    onUpdateDesign((prev) => ({
                      ...prev,
                      layout: { ...prev.layout, fontSize: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-[var(--accent)]"
                />
              </label>
            )}

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
                <span>{locale === 'en' ? 'Icon Scale' : '图标缩放'}</span>
                <span>{design.layout.iconScale.toFixed(2)}×</span>
              </div>
              <input
                type="range"
                min={0.7}
                max={1.4}
                step={0.05}
                value={design.layout.iconScale}
                onChange={(e) =>
                  onUpdateDesign((prev) => ({
                    ...prev,
                    layout: { ...prev.layout, iconScale: Number(e.target.value) },
                  }))
                }
                className="w-full accent-[var(--accent)]"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
                <span>{locale === 'en' ? 'Card Padding' : '卡片内边距'}</span>
                <span>{design.roleStyle.cardPadY}px</span>
              </div>
              <input
                type="range"
                min={1}
                max={8}
                step={0.5}
                value={design.roleStyle.cardPadY}
                onChange={(e) =>
                  onUpdateDesign((prev) => ({
                    ...prev,
                    roleStyle: { ...prev.roleStyle, cardPadY: Number(e.target.value) },
                  }))
                }
                className="w-full accent-[var(--accent)]"
              />
            </label>

            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
                <span>{locale === 'en' ? 'Column Gap' : '列间距'}</span>
                <span>{design.layout.colGap}px</span>
              </div>
              <input
                type="range"
                min={10}
                max={32}
                step={2}
                value={design.layout.colGap}
                onChange={(e) =>
                  onUpdateDesign((prev) => ({
                    ...prev,
                    layout: { ...prev.layout, colGap: Number(e.target.value) },
                  }))
                }
                className="w-full accent-[var(--accent)]"
              />
            </label>

            <MakerSwitch
              label={locale === 'en' ? 'Auto-fit Base Size' : '自动适配基准字号'}
              checked={design.layout.autoFit}
              onChange={(v) =>
                onUpdateDesign((prev) => ({
                  ...prev,
                  layout: { ...prev.layout, autoFit: v },
                }))
              }
            />
            {!design.layout.autoFit ? (
              <div className="grid grid-cols-2 gap-2">
                <label className="block space-y-1">
                  <div className="flex justify-between text-[10px] text-[var(--ink-muted)] tabular-nums">
                    <span>{locale === 'en' ? 'Line Height' : '行距'}</span>
                    <span>{design.layout.lineHeight.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={1.15}
                    max={1.7}
                    step={0.02}
                    value={design.layout.lineHeight}
                    onChange={(e) =>
                      onUpdateDesign((prev) => ({
                        ...prev,
                        layout: { ...prev.layout, lineHeight: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[var(--accent)]"
                  />
                </label>
                <label className="block space-y-1">
                  <div className="flex justify-between text-[10px] text-[var(--ink-muted)] tabular-nums">
                    <span>{locale === 'en' ? 'Row Gap' : '行间距'}</span>
                    <span>{design.layout.rowGap}px</span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={14}
                    step={0.5}
                    value={design.layout.rowGap}
                    onChange={(e) =>
                      onUpdateDesign((prev) => ({
                        ...prev,
                        layout: { ...prev.layout, rowGap: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-[var(--accent)]"
                  />
                </label>
              </div>
            ) : null}

            <MakerSwitch
              label={locale === 'en' ? 'Travellers on Front' : '正面显示旅行者'}
              checked={design.layout.showTravelersOnFront}
              onChange={(v) =>
                onUpdateDesign((prev) => ({
                  ...prev,
                  layout: { ...prev.layout, showTravelersOnFront: v },
                }))
              }
            />
            <MakerSwitch
              label={locale === 'en' ? 'Center Single Special' : '单个传奇/奇遇居中'}
              checked={design.layout.centerSingleSpecial}
              onChange={(v) =>
                onUpdateDesign((prev) => ({
                  ...prev,
                  layout: { ...prev.layout, centerSingleSpecial: v },
                }))
              }
            />
            <MakerSwitch
              label={locale === 'en' ? 'Blend White Icon BG' : '图标白底融合'}
              checked={design.layout.iconWhiteBlend}
              onChange={(v) =>
                onUpdateDesign((prev) => ({
                  ...prev,
                  layout: { ...prev.layout, iconWhiteBlend: v },
                }))
              }
            />
          </div>
        </div>
      ) : null}
    </div>
  )
}
