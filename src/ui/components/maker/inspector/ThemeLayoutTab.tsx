import { useState } from 'react'
import { MAKER_FONTS } from '@/lib/maker/fontRegistry'
import { MAKER_THEME_CATEGORIES, MAKER_THEMES } from '@/lib/maker/themes'
import {
  MAKER_FORMATS,
  type ColumnBalanceMode,
  type MakerCanvasFormatId,
  type MakerCustomFontAsset,
  type MakerDesignConfig,
  type MakerThemeCategoryId,
  type TitleBannerId,
  type TitleEffectId,
  type TitleTextureId,
} from '@/lib/maker/types'
import { TITLE_WORD_ART_PRESETS } from '../canvas/TitleWordArtSvg'

type ThemeSubTab = 'themes' | 'title' | 'layout'

export interface ThemeLayoutTabProps {
  design: MakerDesignConfig
  customFonts: readonly MakerCustomFontAsset[]
  locale: 'zh-CN' | 'en'
  onUpdateDesign: (updater: (prev: MakerDesignConfig) => MakerDesignConfig) => void
  onAddCustomFont: (asset: MakerCustomFontAsset) => Promise<void>
  onNotify: (msg: string) => void
}

const PAPER_SWATCHES = ['#FFFFFF', '#FCFAF5', '#F6F1E5', '#F2E7D0', '#EDF3F0', '#EEF1F6', '#1B1A1E', '#0E1525']
const STRIP_SWATCHES = ['#3E3328', '#262020', '#5B1A16', '#1E2A38', '#254743', '#3D2B1A', '#283052', '#070B14']

const TEXTURES: readonly { id: TitleTextureId; label: string }[] = [
  { id: 'none', label: '无纹理' },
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
  { id: 'drop-shadow', label: '投影' },
  { id: '3d-extrude', label: '3D 立体' },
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

export function ThemeLayoutTab({
  design,
  customFonts,
  locale,
  onUpdateDesign,
  onAddCustomFont,
  onNotify,
}: ThemeLayoutTabProps) {
  const [subTab, setSubTab] = useState<ThemeSubTab>('themes')
  const [cat, setCat] = useState<MakerThemeCategoryId>('all')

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
      onNotify(locale === 'en' ? `Loaded font ${asset.name}` : `已加载自定义字体「${asset.name}」`)
    } catch (err) {
      onNotify(err instanceof Error ? err.message : '加载字体失败')
    } finally {
      e.target.value = ''
    }
  }

  return (
    <div className="flex h-full flex-col overflow-hidden">
      <div className="grid grid-cols-3 gap-1 border-b border-[var(--line)] p-2">
        {([
          ['themes', locale === 'en' ? 'Themes' : '主题背景'],
          ['title', locale === 'en' ? 'Title Art' : '标题艺术'],
          ['layout', locale === 'en' ? 'Layout' : '排版间距'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            data-testid={`maker-style-subtab-${id}`}
            onClick={() => setSubTab(id)}
            className={`rounded py-1 text-[11px] font-medium transition-colors ${
              subTab === id
                ? 'bg-[var(--accent)] text-[#FBF8F0]'
                : 'bg-[var(--bg-elevated)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {subTab === 'themes' ? (
        <div className="flex-1 space-y-3 overflow-y-auto p-3 text-xs">
          <div className="flex flex-wrap gap-1">
            {MAKER_THEME_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCat(c.id)}
                className={`rounded px-1.5 py-0.5 text-[10px] ${
                  cat === c.id ? 'bg-[var(--ink)] text-[#FBF8F0]' : 'bg-[var(--bg-desk)]/70 text-[var(--ink-muted)]'
                }`}
              >
                {locale === 'en' ? c.labelEn : c.labelZh}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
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
                      nightStripBgColor: theme.nightStripBgColor,
                      nightStripTextColor: theme.nightStripTextColor,
                    }))
                  }
                  className={`flex flex-col overflow-hidden rounded border text-left transition-colors ${
                    active ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]' : 'border-[var(--line)] hover:border-[var(--brass)]'
                  }`}
                >
                  <div
                    className="h-10 w-full"
                    style={{
                      background: theme.previewGradient,
                    }}
                  />
                  <div className="truncate bg-[var(--bg-elevated)] px-1.5 py-1 text-[10px] text-[var(--ink)]">
                    {theme.imageFile ? '✦ ' : ''}{locale === 'en' ? theme.nameEn : theme.nameZh}
                  </div>
                </button>
              )
            })}
          </div>

          <div className="space-y-1.5 border-t border-[var(--line)] pt-2">
            <div className="text-[var(--ink-muted)]">{locale === 'en' ? 'Paper Color' : '纸底配色'}</div>
            <div className="flex flex-wrap items-center gap-1.5">
              {PAPER_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onUpdateDesign((prev) => ({ ...prev, paperBgColor: hex }))}
                  className={`size-5 rounded-full border ${
                    design.paperBgColor === hex ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]' : 'border-[var(--line)]'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
              <input
                type="color"
                value={design.paperBgColor}
                onChange={(e) => onUpdateDesign((prev) => ({ ...prev, paperBgColor: e.target.value }))}
                className="h-5 w-7 cursor-pointer border-0 bg-transparent p-0"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <div className="text-[var(--ink-muted)]">{locale === 'en' ? 'Night Strip Color' : '夜序条配色'}</div>
            <div className="flex flex-wrap items-center gap-1.5">
              {STRIP_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => onUpdateDesign((prev) => ({ ...prev, nightStripBgColor: hex }))}
                  className={`size-5 rounded-full border ${
                    design.nightStripBgColor === hex ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]' : 'border-[var(--line)]'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
              <input
                type="color"
                value={design.nightStripBgColor}
                onChange={(e) => onUpdateDesign((prev) => ({ ...prev, nightStripBgColor: e.target.value }))}
                className="h-5 w-7 cursor-pointer border-0 bg-transparent p-0"
              />
            </div>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-[var(--ink-muted)]">
              <span>{locale === 'en' ? 'Backdrop Opacity' : '氛围插画透明度'}</span>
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

          <div className="space-y-2 border-t border-[var(--line)] pt-2">
            <div className="font-semibold text-[var(--ink)]">{locale === 'en' ? 'Custom Images' : '自定义上传图片'}</div>
            {([
              ['headerUrl', locale === 'en' ? 'Header Banner' : '页眉横幅'],
              ['footerUrl', locale === 'en' ? 'Footer Banner' : '页脚氛围'],
              ['frontBgUrl', locale === 'en' ? 'Front Background' : '正面底图'],
              ['backBgUrl', locale === 'en' ? 'Back Background' : '背面底图'],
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
                  className="input-field min-w-0 flex-1 py-0.5 text-[11px]"
                />
                <label className="btn-secondary shrink-0 cursor-pointer px-2 py-0.5 text-[10px]">
                  {locale === 'en' ? 'Up' : '上传'}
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
        </div>
      ) : null}

      {subTab === 'title' ? (
        <div className="flex-1 space-y-3 overflow-y-auto p-3 text-xs">
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => onUpdateDesign((prev) => ({ ...prev, titleArt: { ...prev.titleArt, mode: 'text' } }))}
              className={`btn-secondary flex-1 py-1 text-[11px] ${design.titleArt.mode === 'text' ? 'border-[var(--accent)] text-[var(--accent)]' : ''}`}
            >
              {locale === 'en' ? 'Word Art' : '花字标题'}
            </button>
            <label className="btn-secondary flex-1 cursor-pointer py-1 text-center text-[11px]">
              {locale === 'en' ? 'PNG Title' : '上传 PNG 标题'}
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

          <div className="grid grid-cols-3 gap-1">
            {TITLE_WORD_ART_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() =>
                  onUpdateDesign((prev) => ({
                    ...prev,
                    titleArt: { ...prev.titleArt, presetId: p.id, ...p.patch },
                  }))
                }
                className={`rounded border px-1.5 py-1 text-[10px] ${
                  design.titleArt.presetId === p.id
                    ? 'border-[var(--accent)] bg-[var(--accent)]/10 font-semibold text-[var(--accent)]'
                    : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)]'
                }`}
              >
                {locale === 'en' ? p.labelEn : p.labelZh}
              </button>
            ))}
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Font' : '标题字体'}</span>
              <label className="cursor-pointer text-[10px] text-[var(--accent)] hover:underline">
                {locale === 'en' ? '+ Upload font' : '+ 上传字体'}
                <input
                  type="file"
                  accept=".ttf,.otf,.woff2"
                  className="hidden"
                  onChange={handleUploadCustomFont}
                />
              </label>
            </div>
            <select
              data-testid="maker-font-select"
              value={design.titleArt.fontId}
              onChange={(e) =>
                onUpdateDesign((prev) => ({
                  ...prev,
                  titleArt: { ...prev.titleArt, fontId: e.target.value },
                }))
              }
              className="input-field w-full py-1 text-xs"
            >
              <optgroup label={locale === 'en' ? 'Self-hosted OFL Fonts' : '内置开源艺术字体'}>
                {MAKER_FONTS.filter((f) => f.kind === 'self-hosted').map((f) => (
                  <option key={f.id} value={f.id}>
                    {locale === 'en' ? f.labelEn : f.labelZh}
                  </option>
                ))}
              </optgroup>
              <optgroup label={locale === 'en' ? 'System Fonts' : '经典系统字体'}>
                {MAKER_FONTS.filter((f) => f.kind === 'system').map((f) => (
                  <option key={f.id} value={f.id}>
                    {locale === 'en' ? f.labelEn : f.labelZh}
                  </option>
                ))}
              </optgroup>
              {customFonts.length > 0 ? (
                <optgroup label={locale === 'en' ? 'Custom Uploaded' : '我上传的字体'}>
                  {customFonts.map((f) => (
                    <option key={f.id} value={`custom:${f.id}`}>
                      {f.name}
                    </option>
                  ))}
                </optgroup>
              ) : null}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-1">
              <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Apply To' : '应用范围'}</span>
              <select
                value={design.titleArt.target}
                onChange={(e) =>
                  onUpdateDesign((prev) => ({
                    ...prev,
                    titleArt: { ...prev.titleArt, target: e.target.value as 'front' | 'back' | 'both' },
                  }))
                }
                className="input-field w-full py-1 text-xs"
              >
                <option value="both">{locale === 'en' ? 'Front & Back' : '正反面'}</option>
                <option value="front">{locale === 'en' ? 'Front Only' : '仅正面'}</option>
                <option value="back">{locale === 'en' ? 'Back Only' : '仅背面'}</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Align' : '对齐'}</span>
              <select
                value={design.titleArt.align}
                onChange={(e) =>
                  onUpdateDesign((prev) => ({
                    ...prev,
                    titleArt: { ...prev.titleArt, align: e.target.value as 'left' | 'center' | 'right' },
                  }))
                }
                className="input-field w-full py-1 text-xs"
              >
                <option value="center">居中</option>
                <option value="left">左对齐</option>
                <option value="right">右对齐</option>
              </select>
            </label>
          </div>

          <div className="space-y-1">
            <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Fill Texture' : '填充纹理'}</span>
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
                  className={`rounded px-1.5 py-0.5 text-[10px] ${
                    design.titleArt.textureId === tx.id
                      ? 'bg-[var(--accent)] text-[#FBF8F0]'
                      : 'bg-[var(--bg-desk)]/70 text-[var(--ink-muted)]'
                  }`}
                >
                  {tx.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Banner Frame' : '横幅装饰框'}</span>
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
                  className={`rounded px-1.5 py-0.5 text-[10px] ${
                    design.titleArt.bannerId === b.id
                      ? 'bg-[#35536B] text-[#FBF8F0]'
                      : 'bg-[var(--bg-desk)]/70 text-[var(--ink-muted)]'
                  }`}
                >
                  {b.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1">
            <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Text Effect' : '文字特效'}</span>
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
                  className={`rounded px-1.5 py-0.5 text-[10px] ${
                    design.titleArt.effectId === ef.id
                      ? 'bg-[var(--ink)] text-[#FBF8F0]'
                      : 'bg-[var(--bg-desk)]/70 text-[var(--ink-muted)]'
                  }`}
                >
                  {ef.label}
                </button>
              ))}
            </div>
          </div>

          <label className="block space-y-1">
            <div className="flex justify-between text-[var(--ink-muted)]">
              <span>{locale === 'en' ? 'Font Size' : '标题字号'}</span>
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
            <div className="flex justify-between text-[var(--ink-muted)]">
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
      ) : null}

      {subTab === 'layout' ? (
        <div className="flex-1 space-y-3 overflow-y-auto p-3 text-xs">
          <label className="block space-y-1">
            <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Canvas Format' : '画幅尺寸'}</span>
            <select
              data-testid="maker-format-select"
              value={design.layout.format}
              onChange={(e) =>
                onUpdateDesign((prev) => ({
                  ...prev,
                  layout: { ...prev.layout, format: e.target.value as MakerCanvasFormatId },
                }))
              }
              className="input-field w-full py-1 text-xs"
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
                <span className="text-[var(--ink-muted)]">宽 (px)</span>
                <input
                  type="number"
                  value={design.layout.customWidth}
                  onChange={(e) =>
                    onUpdateDesign((prev) => ({
                      ...prev,
                      layout: { ...prev.layout, customWidth: Number(e.target.value) || 794 },
                    }))
                  }
                  className="input-field w-full py-1 text-xs"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[var(--ink-muted)]">高 (px)</span>
                <input
                  type="number"
                  value={design.layout.customHeight}
                  onChange={(e) =>
                    onUpdateDesign((prev) => ({
                      ...prev,
                      layout: { ...prev.layout, customHeight: Number(e.target.value) || 1123 },
                    }))
                  }
                  className="input-field w-full py-1 text-xs"
                />
              </label>
            </div>
          ) : null}

          <label className="flex items-center justify-between rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-2">
            <span>{locale === 'en' ? 'Auto-fit Typography' : '自动适配字号与间距'}</span>
            <input
              type="checkbox"
              checked={design.layout.autoFit}
              onChange={(e) =>
                onUpdateDesign((prev) => ({
                  ...prev,
                  layout: { ...prev.layout, autoFit: e.target.checked },
                }))
              }
              className="accent-[var(--accent)]"
            />
          </label>

          {!design.layout.autoFit ? (
            <div className="space-y-2 rounded border border-[var(--line)] bg-[var(--bg-panel)] p-2">
              <label className="block space-y-0.5">
                <div className="flex justify-between text-[11px] text-[var(--ink-muted)]">
                  <span>{locale === 'en' ? 'Font Size' : '字号'}</span>
                  <span>{design.layout.fontSize}px</span>
                </div>
                <input
                  type="range"
                  min={8}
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
              <label className="block space-y-0.5">
                <div className="flex justify-between text-[11px] text-[var(--ink-muted)]">
                  <span>{locale === 'en' ? 'Line Height' : '行高'}</span>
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
            </div>
          ) : null}

          <label className="block space-y-0.5">
            <div className="flex justify-between text-[11px] text-[var(--ink-muted)]">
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
            <span className="text-[var(--ink-muted)]">{locale === 'en' ? 'Column Balance' : '双栏分布方式'}</span>
            <select
              value={design.layout.columnBalance}
              onChange={(e) =>
                onUpdateDesign((prev) => ({
                  ...prev,
                  layout: { ...prev.layout, columnBalance: e.target.value as ColumnBalanceMode },
                }))
              }
              className="input-field w-full py-1 text-xs"
            >
              <option value="left_first">{locale === 'en' ? 'Smart Left-First' : '智能左优先'}</option>
              <option value="strict_left">{locale === 'en' ? 'Strict Left Heavy' : '严格左多右少'}</option>
              <option value="height_balanced">{locale === 'en' ? 'Height Balanced' : '按高度自动均衡'}</option>
            </select>
          </label>

          <label className="flex items-center justify-between">
            <span>{locale === 'en' ? 'Show Travellers on Front' : '正面显示旅行者'}</span>
            <input
              type="checkbox"
              checked={design.layout.showTravelersOnFront}
              onChange={(e) =>
                onUpdateDesign((prev) => ({
                  ...prev,
                  layout: { ...prev.layout, showTravelersOnFront: e.target.checked },
                }))
              }
              className="accent-[var(--accent)]"
            />
          </label>

          <label className="flex items-center justify-between">
            <span>{locale === 'en' ? 'Center Single Special Role' : '单个传奇/奇遇居中显示'}</span>
            <input
              type="checkbox"
              checked={design.layout.centerSingleSpecial}
              onChange={(e) =>
                onUpdateDesign((prev) => ({
                  ...prev,
                  layout: { ...prev.layout, centerSingleSpecial: e.target.checked },
                }))
              }
              className="accent-[var(--accent)]"
            />
          </label>

          <label className="flex items-center justify-between">
            <span>{locale === 'en' ? 'Blend White Icon Backgrounds' : '图标白底融合'}</span>
            <input
              type="checkbox"
              checked={design.layout.iconWhiteBlend}
              onChange={(e) =>
                onUpdateDesign((prev) => ({
                  ...prev,
                  layout: { ...prev.layout, iconWhiteBlend: e.target.checked },
                }))
              }
              className="accent-[var(--accent)]"
            />
          </label>
        </div>
      ) : null}
    </div>
  )
}
