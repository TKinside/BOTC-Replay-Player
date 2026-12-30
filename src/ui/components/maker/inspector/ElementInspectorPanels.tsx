import { useState } from 'react'
import { resolveSheetFrameLayout } from '@/lib/maker/frameLayout'
import { MAKER_FRAME_ARTS, resolveFrameThumbUrl } from '@/lib/maker/frames'
import {
  alignNightOrderToOfficial,
  computeAllNightOrderCandidates,
  diagnoseNightOrderMismatches,
} from '@/lib/maker/nightOrder'
import {
  MAKER_ILLUSTRATED_ORNAMENTS,
  getMakerTheme,
  isIllustratedCornerOrnament,
  resolveOrnamentImageUrl,
  resolveThemeDefaultOrnament,
} from '@/lib/maker/themes'
import {
  MAKER_TEAM_ORDER,
  hydrateMakerDesign,
  resolveCanvasDimensions,
  type MakerBorderLineStyle,
  type MakerCornerOrnamentId,
  type MakerDividerAlign,
  type MakerDividerColorMode,
  type MakerDividerLabelPreset,
  type MakerDividerLineStyle,
  type MakerDividerStyle,
  type MakerDraft,
  type MakerFrontQrPosition,
  type MakerLogoFrame,
  type MakerLogoPosition,
  type MakerMechanicsCardStyle,
  type MakerMechanicsMode,
  type MakerMetaBadgePosition,
  type MakerMetaBadgeStyle,
  type MakerNightIconShape,
  type MakerNightStripStyle,
  type MakerNoticePosition,
  type MakerNoticeStyle,
  type MakerRoleIconFilter,
  type MakerRoleIconFrame,
  type MakerRoleTeam,
  type MakerSelection,
} from '@/lib/maker/types'
import { IconArrowDown, IconArrowUp, IconUpload } from '../MakerIcons'
import { MakerAccordion, MakerSwitch } from '../MakerPrimitives'

const ORNAMENT_VECTOR_OPTIONS: readonly { id: MakerCornerOrnamentId; zh: string; en: string }[] = [
  { id: 'filigree', zh: '卷草雕花', en: 'Filigree' },
  { id: 'brass-gear', zh: '黄铜齿轮', en: 'Brass Gear' },
  { id: 'gothic-arch', zh: '哥特尖拱', en: 'Gothic' },
  { id: 'chinese-cloud', zh: '中式祥云', en: 'Cloud' },
  { id: 'botanical', zh: '月桂枝叶', en: 'Laurel' },
  { id: 'astral-compass', zh: '星盘刻度', en: 'Astrolabe' },
  { id: 'art-deco', zh: '几何折角', en: 'Art Deco' },
]

const DIVIDER_OPTIONS: readonly { id: MakerDividerStyle; zh: string; en: string }[] = [
  { id: 'diamond', zh: '菱形', en: 'Diamond' },
  { id: 'double-rule', zh: '双线', en: 'Double' },
  { id: 'pill', zh: '色带', en: 'Pill' },
  { id: 'crest', zh: '花饰', en: 'Crest' },
  { id: 'banner-ribbon', zh: '燕尾幅', en: 'Ribbon' },
  { id: 'bracket', zh: '雕版括', en: 'Bracket' },
  { id: 'minimal', zh: '极简', en: 'Minimal' },
]

const TEAM_NAME_ZH: Readonly<Record<MakerRoleTeam, string>> = {
  townsfolk: '镇民',
  outsider: '外来者',
  minion: '爪牙',
  demon: '恶魔',
  traveler: '旅行者',
  fabled: '传奇',
  loric: '奇遇',
}

const ORNAMENT_SWATCHES = ['#9C7A3C', '#8E3B36', '#35536B', '#282018', '#D8BC7A', '#C9CDD6', '#3A6B5C']
const STRIP_BG_SWATCHES = ['#3E3328', '#262020', '#5B1A16', '#1E2A38', '#254743', '#3D2B1A', '#283052', '#070B14']
const STRIP_TEXT_SWATCHES = ['#FBF8F0', '#E8D6B0', '#C9CDD6', '#282018', '#8E3B36', '#9CC8D4']

function readImageFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(file)
  })
}

function SegmentedRow<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: readonly { id: T; label: string }[]
  onChange: (next: T) => void
}) {
  return (
    <div className="space-y-1.5">
      <span className="text-[11px] text-[var(--ink-muted)]">{label}</span>
      <div
        className="grid gap-1 rounded-lg border border-[var(--line)] bg-[var(--bg-desk)]/45 p-0.5"
        style={{ gridTemplateColumns: `repeat(${Math.min(options.length, 4)}, minmax(0, 1fr))` }}
      >
        {options.map((opt) => {
          const active = value === opt.id
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => onChange(opt.id)}
              className={`h-7 rounded-md px-1 text-[11px] transition-colors ${
                active
                  ? 'bg-[var(--bg-elevated)] font-medium text-[var(--ink)] shadow-2xs'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {opt.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function OffsetControls({
  offsetX,
  offsetY,
  locale,
  onChange,
}: {
  offsetX: number
  offsetY: number
  locale: 'zh-CN' | 'en'
  onChange: (x: number, y: number) => void
}) {
  const dirty = offsetX !== 0 || offsetY !== 0
  return (
    <div className="space-y-2 border-t border-[var(--line)] pt-3">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-medium text-[var(--ink-muted)]">
          {locale === 'en' ? 'Position Offset' : '位置微调 (X / Y)'}
        </span>
        {dirty ? (
          <button
            type="button"
            onClick={() => onChange(0, 0)}
            className="text-[11px] text-[var(--accent)] hover:underline"
          >
            {locale === 'en' ? 'Reset' : '复位偏移'}
          </button>
        ) : null}
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <label className="block space-y-1">
          <div className="flex justify-between text-[10px] text-[var(--ink-muted)] tabular-nums">
            <span>X</span>
            <span>{offsetX}px</span>
          </div>
          <input
            type="range"
            min={-120}
            max={120}
            step={2}
            value={offsetX}
            onChange={(e) => onChange(Number(e.target.value), offsetY)}
            className="w-full accent-[var(--accent)]"
          />
        </label>
        <label className="block space-y-1">
          <div className="flex justify-between text-[10px] text-[var(--ink-muted)] tabular-nums">
            <span>Y</span>
            <span>{offsetY}px</span>
          </div>
          <input
            type="range"
            min={-120}
            max={120}
            step={2}
            value={offsetY}
            onChange={(e) => onChange(offsetX, Number(e.target.value))}
            className="w-full accent-[var(--accent)]"
          />
        </label>
      </div>
    </div>
  )
}

export function ElementInspectorPanel({
  draft,
  selection,
  locale,
  onUpdateDraft,
  onSelect,
  onJumpToTitleArt,
  onJumpToLayoutStyle,
  onNotify,
}: {
  draft: MakerDraft
  selection: MakerSelection
  locale: 'zh-CN' | 'en'
  onUpdateDraft: (updater: (prev: MakerDraft) => MakerDraft) => void
  onSelect?: (sel: MakerSelection) => void
  onJumpToTitleArt?: () => void
  onJumpToLayoutStyle?: () => void
  onNotify?: (msg: string) => void
}) {
  const [nightTab, setNightTab] = useState<'first' | 'other'>('first')
  const design = hydrateMakerDesign(draft.design)
  const theme = getMakerTheme(design.themeId)
  const { elements, roleStyle, ornament, nightOrder, frame } = design

  const updateFrame = (patch: Partial<typeof frame>) => {
    onUpdateDraft((prev) => {
      const hd = hydrateMakerDesign(prev.design)
      return { ...prev, design: { ...hd, frame: { ...hd.frame, ...patch } } }
    })
  }

  const updateElements = (
    updater: (prev: typeof elements) => typeof elements,
  ) => {
    onUpdateDraft((prev) => {
      const hd = hydrateMakerDesign(prev.design)
      return { ...prev, design: { ...hd, elements: updater(hd.elements) } }
    })
  }

  const updateRoleStyle = (patch: Partial<typeof roleStyle>) => {
    onUpdateDraft((prev) => {
      const hd = hydrateMakerDesign(prev.design)
      return { ...prev, design: { ...hd, roleStyle: { ...hd.roleStyle, ...patch } } }
    })
  }

  const updateOrnament = (patch: Partial<typeof ornament>) => {
    onUpdateDraft((prev) => {
      const hd = hydrateMakerDesign(prev.design)
      return { ...prev, design: { ...hd, ornament: { ...hd.ornament, ...patch } } }
    })
  }

  const updateNightOrder = (patch: Partial<typeof nightOrder>) => {
    onUpdateDraft((prev) => {
      const hd = hydrateMakerDesign(prev.design)
      return { ...prev, design: { ...hd, nightOrder: { ...hd.nightOrder, ...patch } } }
    })
  }

  if (selection.kind === 'ornament') {
    const defOrn = resolveThemeDefaultOrnament(theme, false)
    const effectiveCorner = ornament.cornerId === 'auto' ? defOrn.cornerId : ornament.cornerId
    const usingArt =
      Boolean(ornament.customCornerUrl) ||
      Boolean(ornament.customOverlayUrl) ||
      isIllustratedCornerOrnament(effectiveCorner)

    return (
      <div className="space-y-4 text-[12px]" data-testid="maker-inspector-ornament">
        <div className="flex items-center justify-between">
          <h3 className="text-[13px] font-medium text-[var(--ink)]">
            {locale === 'en' ? 'Page Frame & Corners' : '整页边框与角饰'}
          </h3>
          <button
            type="button"
            onClick={() => {
              onUpdateDraft((prev) => {
                const hd = hydrateMakerDesign(prev.design)
                return {
                  ...prev,
                  design: {
                    ...hd,
                    frame: { mode: 'auto', frameId: null, thickness: 100, opacity: 100 },
                    ornament: {
                      ...hd.ornament,
                      cornerId: 'auto',
                      borderLine: 'auto',
                      size: 42,
                      artSize: 188,
                      inset: theme.category === 'minimal' ? 10 : 0,
                      artInset: 0,
                      opacity: 96,
                      color: '',
                      applyToBack: true,
                      bleedOverNightStrips: true,
                      customCornerUrl: '',
                      customOverlayUrl: '',
                    },
                  },
                }
              })
            }}
            className="text-[11px] text-[var(--accent)] hover:underline"
          >
            {locale === 'en' ? 'Reset' : '恢复预设'}
          </button>
        </div>

        {/* Full-Page Continuous Frames (8 Sets) */}
        <div className="space-y-2">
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
                  data-testid={`maker-inspector-frame-mode-${mode}`}
                  onClick={() => {
                    updateFrame({ mode, frameId: mode === 'auto' ? null : frame.frameId })
                    if (ornament.customOverlayUrl) updateOrnament({ customOverlayUrl: '' })
                  }}
                  className={`rounded border px-2 py-0.5 text-[10px] transition-colors ${
                    frame.mode === mode && !ornament.customOverlayUrl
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
              const active = frame.mode === 'frame' && frame.frameId === item.id && !ornament.customOverlayUrl
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`maker-inspector-frame-${item.id}`}
                  onClick={() => {
                    onUpdateDraft((prev) => {
                      const hd = hydrateMakerDesign(prev.design)
                      return {
                        ...prev,
                        design: {
                          ...hd,
                          frame: { ...hd.frame, mode: 'frame', frameId: item.id },
                          ornament: { ...hd.ornament, customCornerUrl: '', customOverlayUrl: '' },
                        },
                      }
                    })
                  }}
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
                  <div className="truncate bg-[var(--bg-elevated)] px-1.5 py-0.5 text-center text-[10px] text-[var(--ink)]">
                    {locale === 'en' ? item.nameEn : item.nameZh}
                  </div>
                </button>
              )
            })}
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
                <span>{locale === 'en' ? 'Thickness' : '边框粗细'}</span>
                <span>{frame.thickness}%</span>
              </div>
              <input
                data-testid="maker-inspector-frame-thickness"
                type="range"
                min={100}
                max={120}
                step={1}
                value={frame.thickness}
                onChange={(e) => updateFrame({ thickness: Number(e.target.value) })}
                className="w-full accent-[var(--accent)]"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
                <span>{locale === 'en' ? 'Opacity' : '边框浓度'}</span>
                <span>{frame.opacity}%</span>
              </div>
              <input
                data-testid="maker-inspector-frame-opacity"
                type="range"
                min={0}
                max={100}
                step={2}
                value={frame.opacity}
                onChange={(e) => updateFrame({ opacity: Number(e.target.value) })}
                className="w-full accent-[var(--accent)]"
              />
            </label>
          </div>
        </div>

        <MakerAccordion title={locale === 'en' ? 'Corner Ornaments (Fallback)' : '四角角饰（备选）'}>
          <div className="space-y-3">
        <div className="grid grid-cols-2 gap-1.5">
          {([
            ['auto', locale === 'en' ? 'Follow Theme' : '随主题'],
            ['none', locale === 'en' ? 'None' : '无角饰'],
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              data-testid={`maker-ornament-${id}`}
              onClick={() => {
                onUpdateDraft((prev) => {
                  const hd = hydrateMakerDesign(prev.design)
                  return {
                    ...prev,
                    design: {
                      ...hd,
                      frame: { ...hd.frame, mode: 'corners' },
                      ornament: { ...hd.ornament, cornerId: id, customCornerUrl: '', customOverlayUrl: '' },
                    },
                  }
                })
              }}
              className={`h-8 rounded-md border px-2 text-[11px] transition-colors ${
                frame.mode === 'corners' && ornament.cornerId === id && !ornament.customCornerUrl && !ornament.customOverlayUrl
                  ? 'border-[var(--accent)] bg-[var(--accent)]/10 font-medium text-[var(--accent)]'
                  : 'border-[var(--line)] bg-[var(--bg-elevated)]/70 text-[var(--ink)] hover:border-[var(--brass)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="space-y-1.5">
          <span className="text-[11px] text-[var(--ink-muted)]">
            {locale === 'en' ? 'Illustrated Corners (12 Sets)' : '全彩手绘透明角饰（12 套）'}
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            {MAKER_ILLUSTRATED_ORNAMENTS.map((item) => {
              const active = ornament.cornerId === item.id && !ornament.customCornerUrl && !ornament.customOverlayUrl
              const url = resolveOrnamentImageUrl(item.id)
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`maker-ornament-${item.id}`}
                  onClick={() => {
                    onUpdateDraft((prev) => {
                      const hd = hydrateMakerDesign(prev.design)
                      return {
                        ...prev,
                        design: {
                          ...hd,
                          frame: { ...hd.frame, mode: 'corners' },
                          ornament: {
                            ...hd.ornament,
                            cornerId: item.id,
                            borderLine: hd.ornament.borderLine === 'auto' ? 'none' : hd.ornament.borderLine,
                            artInset: 0,
                            opacity: hd.ornament.opacity < 40 ? 96 : hd.ornament.opacity,
                            customCornerUrl: '',
                            customOverlayUrl: '',
                          },
                        },
                      }
                    })
                  }}
                  className={`group overflow-hidden rounded-md border text-left transition-colors ${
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
                  <div className="truncate bg-[var(--bg-elevated)] px-1.5 py-1 text-center text-[10px] text-[var(--ink)]">
                    {locale === 'en' ? item.nameEn : item.nameZh}
                  </div>
                </button>
              )
            })}
          </div>
        </div>

        <MakerAccordion title={locale === 'en' ? 'Vector Ink-Saver Corners' : '极简矢量线框（省墨）'}>
          <div className="grid grid-cols-3 gap-1.5">
            {ORNAMENT_VECTOR_OPTIONS.map((opt) => {
              const active = ornament.cornerId === opt.id && !ornament.customCornerUrl && !ornament.customOverlayUrl
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`maker-ornament-${opt.id}`}
                  onClick={() => {
                    onUpdateDraft((prev) => {
                      const hd = hydrateMakerDesign(prev.design)
                      return {
                        ...prev,
                        design: {
                          ...hd,
                          frame: { ...hd.frame, mode: 'corners' },
                          ornament: { ...hd.ornament, cornerId: opt.id, customCornerUrl: '', customOverlayUrl: '' },
                        },
                      }
                    })
                  }}
                  className={`h-7 rounded-md border px-1 text-[11px] transition-colors ${
                    active
                      ? 'border-[var(--accent)] bg-[var(--accent)]/10 font-medium text-[var(--accent)]'
                      : 'border-[var(--line)] bg-[var(--bg-elevated)]/70 text-[var(--ink)] hover:border-[var(--brass)]'
                  }`}
                >
                  {locale === 'en' ? opt.en : opt.zh}
                </button>
              )
            })}
          </div>
        </MakerAccordion>

        <MakerSwitch
          testId="maker-ornament-bleed-switch"
          label={locale === 'en' ? 'Bleed Over Night Strips' : '破界跨越夜序条'}
          description={locale === 'en' ? 'Corner art overlaps left & right strips' : '角饰压过两侧夜序条并自动避让图标'}
          checked={ornament.bleedOverNightStrips}
          onChange={(bleedOverNightStrips) => updateOrnament({ bleedOverNightStrips })}
        />

        <SegmentedRow<MakerBorderLineStyle>
          label={locale === 'en' ? 'Border Line' : '外框细线'}
          value={ornament.borderLine}
          options={[
            { id: 'auto', label: locale === 'en' ? 'Auto' : '随主题' },
            { id: 'none', label: locale === 'en' ? 'None' : '无' },
            { id: 'single', label: locale === 'en' ? 'Single' : '单线' },
            { id: 'double', label: locale === 'en' ? 'Double' : '双线' },
          ]}
          onChange={(borderLine) => updateOrnament({ borderLine })}
        />

        {usingArt ? (
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
              <span>{locale === 'en' ? 'Corner Art Size' : '彩绘角饰尺寸'}</span>
              <span>{ornament.artSize}px</span>
            </div>
            <input
              data-testid="maker-ornament-size-slider"
              type="range"
              min={100}
              max={280}
              step={4}
              value={ornament.artSize}
              onChange={(e) => updateOrnament({ artSize: Number(e.target.value) })}
              className="w-full accent-[var(--accent)]"
            />
          </label>
        ) : (
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
              <span>{locale === 'en' ? 'Vector Size' : '线框角饰大小'}</span>
              <span>{ornament.size}px</span>
            </div>
            <input
              data-testid="maker-ornament-size-slider"
              type="range"
              min={24}
              max={84}
              step={2}
              value={ornament.size}
              onChange={(e) => updateOrnament({ size: Number(e.target.value) })}
              className="w-full accent-[var(--accent)]"
            />
          </label>
        )}

        {usingArt ? (
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
              <span>{locale === 'en' ? 'Corner Art Offset' : '彩绘距边微调'}</span>
              <span>{ornament.artInset}px</span>
            </div>
            <input
              data-testid="maker-ornament-art-inset-slider"
              type="range"
              min={-24}
              max={24}
              step={1}
              value={ornament.artInset}
              onChange={(e) => updateOrnament({ artInset: Number(e.target.value) })}
              className="w-full accent-[var(--accent)]"
            />
          </label>
        ) : (
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
              <span>{locale === 'en' ? 'Frame Edge Inset' : '线框距边内缩'}</span>
              <span>{ornament.inset}px</span>
            </div>
            <input
              data-testid="maker-ornament-inset-slider"
              type="range"
              min={-12}
              max={24}
              step={1}
              value={ornament.inset}
              onChange={(e) => updateOrnament({ inset: Number(e.target.value) })}
              className="w-full accent-[var(--accent)]"
            />
          </label>
        )}

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Opacity' : '不透明度'}</span>
            <span>{ornament.opacity}%</span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={2}
            value={ornament.opacity}
            onChange={(e) => updateOrnament({ opacity: Number(e.target.value) })}
            className="w-full accent-[var(--accent)]"
          />
        </label>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-[var(--ink-muted)]">
              {locale === 'en' ? 'Vector / Line Color' : '矢量与细线配色'}
            </span>
            {ornament.color ? (
              <button
                type="button"
                onClick={() => updateOrnament({ color: '' })}
                className="text-[10px] text-[var(--accent)] hover:underline"
              >
                {locale === 'en' ? 'Theme' : '随主题'}
              </button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {ORNAMENT_SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                onClick={() => updateOrnament({ color: hex })}
                className={`size-5 rounded-full border ${
                  ornament.color === hex ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/35' : 'border-[var(--line)]'
                }`}
                style={{ backgroundColor: hex }}
              />
            ))}
            <input
              type="color"
              value={ornament.color || theme.borderColor}
              onChange={(e) => updateOrnament({ color: e.target.value })}
              className="h-5 w-7 cursor-pointer border-0 bg-transparent p-0"
            />
          </div>
        </div>

        <MakerAccordion title={locale === 'en' ? 'Custom Transparent PNG' : '自定义透明角饰 / 边框图'}>
          <div className="space-y-2">
            {([
              ['customCornerUrl', locale === 'en' ? 'Single Corner PNG (auto-mirrored)' : '单角透明 PNG（自动镜像四角）'],
              ['customOverlayUrl', locale === 'en' ? 'Full-Sheet Overlay PNG' : '整页透明边框 PNG'],
            ] as const).map(([field, label]) => (
              <div key={field} className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
                  <span>{label}</span>
                  {ornament[field] ? (
                    <button
                      type="button"
                      onClick={() => updateOrnament({ [field]: '' })}
                      className="text-[10px] text-[var(--accent)] hover:underline"
                    >
                      {locale === 'en' ? 'Clear' : '清除'}
                    </button>
                  ) : null}
                </div>
                <label className="flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--ink)] hover:bg-[var(--bg-desk)]/60">
                  <IconUpload size={12} />
                  <span>{ornament[field] ? (locale === 'en' ? 'Replace Image' : '替换图片') : (locale === 'en' ? 'Upload PNG/WebP' : '上传 PNG / WebP')}</span>
                  <input
                    type="file"
                    accept="image/png,image/webp,image/*"
                    className="hidden"
                    onChange={async (e) => {
                      const file = e.target.files?.[0]
                      if (!file) return
                      const dataUrl = await readImageFileAsDataUrl(file)
                      updateOrnament({ [field]: dataUrl, artInset: 0, opacity: Math.max(ornament.opacity, 92) })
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

        <MakerSwitch
          label={locale === 'en' ? 'Apply to Back Cover' : '同步应用于背面'}
          checked={ornament.applyToBack}
          onChange={(applyToBack) => updateOrnament({ applyToBack })}
        />
      </div>
    )
  }

  if (selection.kind === 'role-icons') {
    return (
      <div className="space-y-4 text-[12px]" data-testid="maker-inspector-role-icons">
        <h3 className="text-[13px] font-medium text-[var(--ink)]">
          {locale === 'en' ? 'Role Icon Styling' : '角色图标配置'}
        </h3>

        <MakerSwitch
          testId="maker-show-role-icons-switch"
          label={locale === 'en' ? 'Show Role Icons' : '显示角色图标'}
          checked={roleStyle.showIcons !== false}
          onChange={(showIcons) => updateRoleStyle({ showIcons })}
        />

        <div className="space-y-1.5">
          <span className="text-[11px] text-[var(--ink-muted)]">
            {locale === 'en' ? 'Icon Frame / Disc' : '底托框形'}
          </span>
          <div className="grid grid-cols-3 gap-1.5">
            {([
              ['none', '无框', 'None'],
              ['circle-disc', '圆形徽章', 'Disc'],
              ['ring', '细金圆环', 'Ring'],
              ['diamond', '菱形印托', 'Diamond'],
              ['square', '方框印章', 'Square'],
            ] as readonly [MakerRoleIconFrame, string, string][]).map(([id, zh, en]) => (
              <button
                key={id}
                type="button"
                data-testid={`maker-icon-frame-${id}`}
                onClick={() => updateRoleStyle({ iconFrame: id })}
                className={`h-8 rounded-md border px-1.5 text-[11px] transition-colors ${
                  roleStyle.iconFrame === id
                    ? 'border-[var(--accent)] bg-[var(--accent)]/10 font-medium text-[var(--accent)]'
                    : 'border-[var(--line)] bg-[var(--bg-elevated)]/70 text-[var(--ink)] hover:border-[var(--brass)]'
                }`}
              >
                {locale === 'en' ? en : zh}
              </button>
            ))}
          </div>
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Global Icon Scale' : '全局图标缩放'}</span>
            <span>{design.layout.iconScale.toFixed(2)}×</span>
          </div>
          <input
            type="range"
            min={0.65}
            max={1.5}
            step={0.05}
            value={design.layout.iconScale}
            onChange={(e) =>
              onUpdateDraft((prev) => {
                const hd = hydrateMakerDesign(prev.design)
                return { ...prev, design: { ...hd, layout: { ...hd.layout, iconScale: Number(e.target.value) } } }
              })
            }
            className="w-full accent-[var(--accent)]"
          />
        </label>

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Icon–Text Gap' : '图标与文字间距'}</span>
            <span>{roleStyle.iconGap}px</span>
          </div>
          <input
            type="range"
            min={2}
            max={18}
            step={1}
            value={roleStyle.iconGap}
            onChange={(e) => updateRoleStyle({ iconGap: Number(e.target.value) })}
            className="w-full accent-[var(--accent)]"
          />
        </label>

        <SegmentedRow<'top' | 'center'>
          label={locale === 'en' ? 'Vertical Align' : '垂直对齐'}
          value={roleStyle.iconAlign}
          options={[
            { id: 'top', label: locale === 'en' ? 'Top' : '顶对齐' },
            { id: 'center', label: locale === 'en' ? 'Center' : '居中' },
          ]}
          onChange={(iconAlign) => updateRoleStyle({ iconAlign })}
        />

        <SegmentedRow<MakerRoleIconFilter>
          label={locale === 'en' ? 'Color Tone' : '图标色调滤镜'}
          value={roleStyle.iconFilter}
          options={[
            { id: 'none', label: locale === 'en' ? 'Original' : '原色' },
            { id: 'sepia', label: locale === 'en' ? 'Sepia' : '复古褐' },
            { id: 'ink', label: locale === 'en' ? 'Ink' : '素墨' },
          ]}
          onChange={(iconFilter) => updateRoleStyle({ iconFilter })}
        />

        <MakerSwitch
          label={locale === 'en' ? 'Drop Shadow' : '轻投影立体感'}
          checked={roleStyle.iconShadow}
          onChange={(iconShadow) => updateRoleStyle({ iconShadow })}
        />
        <MakerSwitch
          label={locale === 'en' ? 'Blend White BG' : '图标白底融合'}
          checked={design.layout.iconWhiteBlend}
          onChange={(v) =>
            onUpdateDraft((prev) => {
              const hd = hydrateMakerDesign(prev.design)
              return { ...prev, design: { ...hd, layout: { ...hd.layout, iconWhiteBlend: v } } }
            })
          }
        />

        {roleStyle.iconFrame !== 'none' ? (
          <div className="grid grid-cols-2 gap-2 border-t border-[var(--line)] pt-3">
            <label className="block space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
                <span>{locale === 'en' ? 'Disc BG' : '底托底色'}</span>
                {roleStyle.iconBgColor ? (
                  <button
                    type="button"
                    onClick={() => updateRoleStyle({ iconBgColor: '' })}
                    className="text-[10px] text-[var(--accent)] hover:underline"
                  >
                    复位
                  </button>
                ) : null}
              </div>
              <input
                type="color"
                value={roleStyle.iconBgColor || '#FBF8F0'}
                onChange={(e) => updateRoleStyle({ iconBgColor: e.target.value })}
                className="h-7 w-full cursor-pointer rounded border border-[var(--line)] bg-transparent p-0.5"
              />
            </label>
            <label className="block space-y-1">
              <div className="flex items-center justify-between text-[11px] text-[var(--ink-muted)]">
                <span>{locale === 'en' ? 'Border' : '边框色'}</span>
                {roleStyle.iconBorderColor ? (
                  <button
                    type="button"
                    onClick={() => updateRoleStyle({ iconBorderColor: '' })}
                    className="text-[10px] text-[var(--accent)] hover:underline"
                  >
                    复位
                  </button>
                ) : null}
              </div>
              <input
                type="color"
                value={roleStyle.iconBorderColor || theme.borderColor}
                onChange={(e) => updateRoleStyle({ iconBorderColor: e.target.value })}
                className="h-7 w-full cursor-pointer rounded border border-[var(--line)] bg-transparent p-0.5"
              />
            </label>
          </div>
        ) : null}
        <p className="text-[11px] text-[var(--ink-muted)]">
          {locale === 'en'
            ? 'Tip: Click any role card on canvas to fine-tune its individual icon scale & offset.'
            : '提示：点击画布上任意角色，可在单角色面板微调该图标的缩放与偏移。'}
        </p>
      </div>
    )
  }

  if (selection.kind === 'divider') {
    const activeTeams = MAKER_TEAM_ORDER.filter((team) =>
      draft.roles.some((r) => r.team === team && !r.movedToTopNotice),
    )
    return (
      <div className="space-y-4 text-[12px]" data-testid="maker-inspector-divider">
        <div className="flex items-center justify-between">
          <h3 className="text-[13px] font-medium text-[var(--ink)]">
            {locale === 'en' ? 'Faction Dividers' : '阵营分割线与配色'}
          </h3>
          <button
            type="button"
            onClick={() =>
              updateRoleStyle({
                dividerStyle: 'diamond',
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
              })
            }
            className="text-[11px] text-[var(--accent)] hover:underline"
          >
            {locale === 'en' ? 'Reset' : '复位'}
          </button>
        </div>

        <div className="space-y-1.5">
          <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Divider Style' : '分割样式'}</span>
          <div className="grid grid-cols-4 gap-1">
            {DIVIDER_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`maker-divider-opt-${opt.id}`}
                onClick={() => updateRoleStyle({ dividerStyle: opt.id })}
                className={`h-7 rounded-md border px-1 text-[11px] transition-colors ${
                  roleStyle.dividerStyle === opt.id
                    ? 'border-[var(--accent)] bg-[var(--accent)]/10 font-medium text-[var(--accent)]'
                    : 'border-[var(--line)] bg-[var(--bg-elevated)]/70 text-[var(--ink)] hover:border-[var(--brass)]'
                }`}
              >
                {locale === 'en' ? opt.en : opt.zh}
              </button>
            ))}
          </div>
        </div>

        <SegmentedRow<MakerDividerAlign>
          label={locale === 'en' ? 'Alignment' : '标题对齐'}
          value={roleStyle.dividerAlign}
          options={[
            { id: 'left', label: locale === 'en' ? 'Left' : '居左' },
            { id: 'center', label: locale === 'en' ? 'Center' : '居中' },
            { id: 'right', label: locale === 'en' ? 'Right' : '居右' },
          ]}
          onChange={(dividerAlign) => updateRoleStyle({ dividerAlign })}
        />

        <SegmentedRow<MakerDividerLineStyle>
          label={locale === 'en' ? 'Line Style' : '线条形态'}
          value={roleStyle.dividerLineStyle}
          options={[
            { id: 'solid', label: locale === 'en' ? 'Solid' : '实线' },
            { id: 'dashed', label: locale === 'en' ? 'Dash' : '虚线' },
            { id: 'gradient', label: locale === 'en' ? 'Fade' : '渐隐' },
            { id: 'none', label: locale === 'en' ? 'None' : '无线' },
          ]}
          onChange={(dividerLineStyle) => updateRoleStyle({ dividerLineStyle })}
        />

        <div className="grid grid-cols-2 gap-2.5">
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
              <span>{locale === 'en' ? 'Line Weight' : '线宽'}</span>
              <span>{roleStyle.dividerThickness.toFixed(1)}px</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={3}
              step={0.5}
              value={roleStyle.dividerThickness}
              onChange={(e) => updateRoleStyle({ dividerThickness: Number(e.target.value) })}
              className="w-full accent-[var(--accent)]"
            />
          </label>
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
              <span>{locale === 'en' ? 'Tracking' : '字距'}</span>
              <span>{roleStyle.dividerLetterSpacing}px</span>
            </div>
            <input
              type="range"
              min={0}
              max={8}
              step={0.5}
              value={roleStyle.dividerLetterSpacing}
              onChange={(e) => updateRoleStyle({ dividerLetterSpacing: Number(e.target.value) })}
              className="w-full accent-[var(--accent)]"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Title Size' : '标题字号'}</span>
            <span>
              {roleStyle.dividerFontSize ? `${roleStyle.dividerFontSize.toFixed(1)}px` : (locale === 'en' ? 'Auto' : '跟随正文')}
            </span>
          </div>
          <input
            type="range"
            min={9}
            max={18}
            step={0.5}
            value={roleStyle.dividerFontSize ?? 11}
            onChange={(e) => updateRoleStyle({ dividerFontSize: Number(e.target.value) })}
            className="w-full accent-[var(--accent)]"
          />
        </label>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
              <span>{locale === 'en' ? 'Section Gap' : '段间距增减'}</span>
              <span>{roleStyle.sectionGapDelta >= 0 ? '+' : ''}{roleStyle.sectionGapDelta}px</span>
            </div>
            <input
              type="range"
              min={-6}
              max={16}
              step={1}
              value={roleStyle.sectionGapDelta}
              onChange={(e) => updateRoleStyle({ sectionGapDelta: Number(e.target.value) })}
              className="w-full accent-[var(--accent)]"
            />
          </label>
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
              <span>{locale === 'en' ? 'Bottom Gap' : '标题下距'}</span>
              <span>{roleStyle.dividerBottomGap}px</span>
            </div>
            <input
              type="range"
              min={2}
              max={16}
              step={1}
              value={roleStyle.dividerBottomGap}
              onChange={(e) => updateRoleStyle({ dividerBottomGap: Number(e.target.value) })}
              className="w-full accent-[var(--accent)]"
            />
          </label>
        </div>

        <MakerSwitch
          testId="maker-divider-count-switch"
          label={locale === 'en' ? 'Show Role Count' : '显示阵营角色数'}
          checked={roleStyle.dividerShowCount !== false}
          onChange={(dividerShowCount) => updateRoleStyle({ dividerShowCount })}
        />

        <SegmentedRow<MakerDividerColorMode>
          label={locale === 'en' ? 'Color Mode' : '分割线配色'}
          value={roleStyle.dividerColorMode}
          options={[
            { id: 'faction', label: locale === 'en' ? 'Faction' : '随阵营' },
            { id: 'accent', label: locale === 'en' ? 'Accent' : '主题色' },
            { id: 'ink', label: locale === 'en' ? 'Ink' : '墨色' },
            { id: 'custom', label: locale === 'en' ? 'Custom' : '自定义' },
          ]}
          onChange={(dividerColorMode) =>
            updateRoleStyle(
              dividerColorMode === 'custom' && !roleStyle.dividerCustomColor
                ? { dividerColorMode, dividerCustomColor: theme.accentColor }
                : { dividerColorMode },
            )
          }
        />
        {roleStyle.dividerColorMode === 'custom' ? (
          <input
            type="color"
            value={roleStyle.dividerCustomColor || theme.accentColor}
            onChange={(e) => updateRoleStyle({ dividerCustomColor: e.target.value })}
            className="h-7 w-full cursor-pointer rounded border border-[var(--line)] bg-transparent p-0.5"
          />
        ) : null}

        <SegmentedRow<MakerDividerLabelPreset>
          label={locale === 'en' ? 'Label Format' : '标题文案格式'}
          value={roleStyle.dividerLabelPreset}
          options={[
            { id: 'full', label: locale === 'en' ? 'Full' : '完整' },
            { id: 'short', label: locale === 'en' ? 'Short' : '精简' },
            { id: 'en', label: 'EN' },
            { id: 'custom', label: locale === 'en' ? 'Custom' : '自定义' },
          ]}
          onChange={(dividerLabelPreset) => updateRoleStyle({ dividerLabelPreset })}
        />

        <MakerAccordion title={locale === 'en' ? 'Per-Faction Labels & Colors' : '逐阵营文案与颜色覆盖'}>
          <div className="space-y-2">
            {activeTeams.map((team) => {
              const curColor = roleStyle.factionColorOverrides?.[team] || theme.factionColors[team]
              return (
                <div key={team} className="flex items-center gap-1.5">
                  <input
                    type="color"
                    title={`${TEAM_NAME_ZH[team]}配色`}
                    value={curColor}
                    onChange={(e) =>
                      updateRoleStyle({
                        factionColorOverrides: {
                          ...roleStyle.factionColorOverrides,
                          [team]: e.target.value,
                        },
                      })
                    }
                    className="h-7 w-7 shrink-0 cursor-pointer rounded border border-[var(--line)] bg-transparent p-0.5"
                  />
                  <input
                    data-testid={`maker-divider-label-${team}`}
                    value={roleStyle.dividerCustomLabels?.[team] ?? ''}
                    placeholder={`${TEAM_NAME_ZH[team]}自定义标题`}
                    onChange={(e) =>
                      updateRoleStyle({
                        dividerLabelPreset: 'custom',
                        dividerCustomLabels: {
                          ...roleStyle.dividerCustomLabels,
                          [team]: e.target.value,
                        },
                      })
                    }
                    className="input-field h-7 min-w-0 flex-1 rounded-md px-2 text-[11px]"
                  />
                </div>
              )
            })}
          </div>
        </MakerAccordion>
      </div>
    )
  }

  if (selection.kind === 'night-strips') {
    const candidates = computeAllNightOrderCandidates(draft.roles, nightOrder)
    const activeList = nightTab === 'first' ? candidates.firstNight : candidates.otherNight
    const mismatches = diagnoseNightOrderMismatches(draft.roles)
    const hiddenList = nightTab === 'first' ? nightOrder.hiddenFirstNightIds : nightOrder.hiddenOtherNightIds
    const hiddenSet = new Set(hiddenList)

    const moveNightItem = (roleId: string, dir: -1 | 1) => {
      const ids = activeList.map((e) => e.id)
      const idx = ids.indexOf(roleId)
      const target = idx + dir
      if (idx === -1 || target < 0 || target >= ids.length) return
      const nextIds = [...ids]
      const [moved] = nextIds.splice(idx, 1)
      nextIds.splice(target, 0, moved!)
      if (nightTab === 'first') {
        updateNightOrder({ customFirstNightOrder: nextIds })
      } else {
        updateNightOrder({ customOtherNightOrder: nextIds })
      }
    }

    const toggleNightHidden = (roleId: string) => {
      const nextHidden = hiddenSet.has(roleId)
        ? hiddenList.filter((id) => id !== roleId)
        : [...hiddenList, roleId]
      if (nightTab === 'first') {
        updateNightOrder({ hiddenFirstNightIds: nextHidden })
      } else {
        updateNightOrder({ hiddenOtherNightIds: nextHidden })
      }
    }

    return (
      <div className="space-y-4 text-[12px]" data-testid="maker-inspector-night-strips">
        <h3 className="text-[13px] font-medium text-[var(--ink)]">
          {locale === 'en' ? 'Night-Order Side Strips' : '两侧夜序竖条配置'}
        </h3>

        <div className="space-y-1">
          <MakerSwitch
            label={locale === 'en' ? 'Show Side Strips' : '显示夜序竖条（总开关）'}
            checked={design.components.showNightStrips}
            onChange={(v) =>
              onUpdateDraft((prev) => {
                const hd = hydrateMakerDesign(prev.design)
                return { ...prev, design: { ...hd, components: { ...hd.components, showNightStrips: v } } }
              })
            }
          />
          <MakerSwitch
            testId="maker-night-show-first-switch"
            label={locale === 'en' ? 'Left: First Night' : '左侧 · 首夜竖条'}
            checked={nightOrder.showFirstNightStrip !== false}
            onChange={(showFirstNightStrip) => updateNightOrder({ showFirstNightStrip })}
          />
          <MakerSwitch
            testId="maker-night-show-other-switch"
            label={locale === 'en' ? 'Right: Other Nights' : '右侧 · 其他夜竖条'}
            checked={nightOrder.showOtherNightStrip !== false}
            onChange={(showOtherNightStrip) => updateNightOrder({ showOtherNightStrip })}
          />
        </div>

        <SegmentedRow<MakerNightStripStyle>
          label={locale === 'en' ? 'Strip Style' : '竖条风格'}
          value={nightOrder.stripStyle}
          options={[
            { id: 'solid', label: locale === 'en' ? 'Solid' : '实色栏' },
            { id: 'translucent', label: locale === 'en' ? 'Glass' : '半透' },
            { id: 'floating', label: locale === 'en' ? 'Float' : '悬浮' },
            { id: 'minimal', label: locale === 'en' ? 'Min' : '极简' },
          ]}
          onChange={(stripStyle) =>
            updateNightOrder({
              stripStyle,
              stripOpacity:
                stripStyle === 'translucent' && nightOrder.stripOpacity === 100
                  ? 65
                  : stripStyle === 'floating' && nightOrder.stripOpacity === 100
                    ? 86
                    : stripStyle === 'solid'
                      ? 100
                      : nightOrder.stripOpacity,
            })
          }
        />

        <SegmentedRow<MakerNightIconShape>
          label={locale === 'en' ? 'Icon Backing' : '图标托形'}
          value={nightOrder.iconShape}
          options={[
            { id: 'circle', label: locale === 'en' ? 'Circle' : '圆托' },
            { id: 'rounded', label: locale === 'en' ? 'Square' : '方托' },
            { id: 'bare', label: locale === 'en' ? 'Bare' : '裸图' },
          ]}
          onChange={(iconShape) => updateNightOrder({ iconShape })}
        />

        <div className="space-y-2.5 border-t border-[var(--line)] pt-2.5">
          <div data-testid="maker-night-placement">
            <SegmentedRow<'auto' | 'manual'>
              label={locale === 'en' ? 'Strip Placement' : '位置'}
              value={nightOrder.stripPlacement}
              options={[
                { id: 'auto', label: locale === 'en' ? 'Edge Flush' : '默认贴边' },
                { id: 'manual', label: locale === 'en' ? 'Manual' : '手动' },
              ]}
              onChange={(stripPlacement) => {
                if (stripPlacement === 'manual' && nightOrder.stripPlacement !== 'manual') {
                  const cur = resolveSheetFrameLayout(design, resolveCanvasDimensions(design.layout)).strip
                  updateNightOrder({
                    stripPlacement: 'manual',
                    stripOffsetX: cur.x,
                    stripTop: cur.top,
                    stripBottom: cur.bottom,
                  })
                } else {
                  updateNightOrder({ stripPlacement })
                }
              }}
            />
          </div>

          {nightOrder.stripPlacement === 'manual' ? (
            <div className="space-y-2 rounded-md border border-[var(--line)] bg-[var(--bg-desk)]/30 p-2.5" data-testid="maker-night-manual-controls">
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
                  <span>{locale === 'en' ? 'Side Offset' : '距边距离'}</span>
                  <span>{nightOrder.stripOffsetX}px</span>
                </div>
                <input
                  data-testid="maker-night-offset-x"
                  type="range"
                  min={0}
                  max={160}
                  step={2}
                  value={nightOrder.stripOffsetX}
                  onChange={(e) => updateNightOrder({ stripOffsetX: Number(e.target.value) })}
                  className="w-full accent-[var(--accent)]"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
                  <span>{locale === 'en' ? 'Top Offset' : '起始高度'}</span>
                  <span>{nightOrder.stripTop}px</span>
                </div>
                <input
                  data-testid="maker-night-top"
                  type="range"
                  min={0}
                  max={480}
                  step={4}
                  value={nightOrder.stripTop}
                  onChange={(e) => updateNightOrder({ stripTop: Number(e.target.value) })}
                  className="w-full accent-[var(--accent)]"
                />
              </label>
              <label className="block space-y-1">
                <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
                  <span>{locale === 'en' ? 'Bottom Margin' : '底部留白'}</span>
                  <span>{nightOrder.stripBottom}px</span>
                </div>
                <input
                  data-testid="maker-night-bottom"
                  type="range"
                  min={0}
                  max={480}
                  step={4}
                  value={nightOrder.stripBottom}
                  onChange={(e) => updateNightOrder({ stripBottom: Number(e.target.value) })}
                  className="w-full accent-[var(--accent)]"
                />
              </label>
            </div>
          ) : null}

          <div data-testid="maker-night-layer">
            <SegmentedRow<'above-frame' | 'below-frame'>
              label={locale === 'en' ? 'Layer Order' : '层级'}
              value={nightOrder.stripLayer}
              options={[
                { id: 'above-frame', label: locale === 'en' ? 'Strips on Top' : '夜序条在上' },
                { id: 'below-frame', label: locale === 'en' ? 'Frame on Top' : '边框在上' },
              ]}
              onChange={(stripLayer) => updateNightOrder({ stripLayer })}
            />
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
              <span>{locale === 'en' ? 'Width' : '条宽'}</span>
              <span>{nightOrder.stripWidth}px</span>
            </div>
            <input
              type="range"
              min={36}
              max={72}
              step={2}
              value={nightOrder.stripWidth}
              onChange={(e) => updateNightOrder({ stripWidth: Number(e.target.value) })}
              className="w-full accent-[var(--accent)]"
            />
          </label>
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
              <span>{locale === 'en' ? 'Opacity' : '底色不透明'}</span>
              <span>{nightOrder.stripOpacity}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              step={5}
              value={nightOrder.stripOpacity}
              onChange={(e) => updateNightOrder({ stripOpacity: Number(e.target.value) })}
              className="w-full accent-[var(--accent)]"
            />
          </label>
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
              <span>{locale === 'en' ? 'Icon Size' : '图标大小'}</span>
              <span>{nightOrder.iconSize}px</span>
            </div>
            <input
              type="range"
              min={20}
              max={40}
              step={1}
              value={nightOrder.iconSize}
              onChange={(e) => updateNightOrder({ iconSize: Number(e.target.value) })}
              className="w-full accent-[var(--accent)]"
            />
          </label>
          <label className="block space-y-1">
            <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
              <span>{locale === 'en' ? 'Icon Gap' : '图标间距'}</span>
              <span>{nightOrder.iconGap}px</span>
            </div>
            <input
              type="range"
              min={2}
              max={12}
              step={1}
              value={nightOrder.iconGap}
              onChange={(e) => updateNightOrder({ iconGap: Number(e.target.value) })}
              className="w-full accent-[var(--accent)]"
            />
          </label>
        </div>

        <MakerAccordion title={locale === 'en' ? 'Colors & Titles' : '配色与标题文案'}>
          <div className="space-y-1.5">
            <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Strip Background' : '底色'}</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {STRIP_BG_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() =>
                    onUpdateDraft((prev) => ({ ...prev, design: { ...prev.design, nightStripBgColor: hex } }))
                  }
                  className={`size-5 rounded-full border ${
                    design.nightStripBgColor === hex ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/35' : 'border-[var(--line)]'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
              <input
                type="color"
                value={design.nightStripBgColor}
                onChange={(e) =>
                  onUpdateDraft((prev) => ({ ...prev, design: { ...prev.design, nightStripBgColor: e.target.value } }))
                }
                className="h-5 w-7 cursor-pointer border-0 bg-transparent p-0"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Text & Icons' : '文字与图标色'}</span>
            <div className="flex flex-wrap items-center gap-1.5">
              {STRIP_TEXT_SWATCHES.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() =>
                    onUpdateDraft((prev) => ({ ...prev, design: { ...prev.design, nightStripTextColor: hex } }))
                  }
                  className={`size-5 rounded-full border ${
                    design.nightStripTextColor === hex ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/35' : 'border-[var(--line)]'
                  }`}
                  style={{ backgroundColor: hex }}
                />
              ))}
              <input
                type="color"
                value={design.nightStripTextColor}
                onChange={(e) =>
                  onUpdateDraft((prev) => ({ ...prev, design: { ...prev.design, nightStripTextColor: e.target.value } }))
                }
                className="h-5 w-7 cursor-pointer border-0 bg-transparent p-0"
              />
            </div>
          </div>

          <MakerSwitch
            label={locale === 'en' ? 'Show Header Title' : '显示竖排标题'}
            checked={nightOrder.showHeader !== false}
            onChange={(showHeader) => updateNightOrder({ showHeader })}
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              value={nightOrder.firstNightTitle}
              onChange={(e) => updateNightOrder({ firstNightTitle: e.target.value })}
              placeholder="首个 · 夜晚"
              className="input-field h-8 rounded-md px-2 text-[11px]"
            />
            <input
              value={nightOrder.otherNightTitle}
              onChange={(e) => updateNightOrder({ otherNightTitle: e.target.value })}
              placeholder="其他 · 夜晚"
              className="input-field h-8 rounded-md px-2 text-[11px]"
            />
          </div>
        </MakerAccordion>

        <div className="space-y-1 border-t border-[var(--line)] pt-3">
          <MakerSwitch
            testId="maker-night-order-numbers-switch"
            label={locale === 'en' ? 'Show Order Numbers' : '显示行动序号角标'}
            checked={nightOrder.showOrderNumbers}
            onChange={(showOrderNumbers) => updateNightOrder({ showOrderNumbers })}
          />
          <MakerSwitch
            label={locale === 'en' ? 'Show Dusk Icon' : '显示黄昏标记'}
            checked={nightOrder.showDusk !== false}
            onChange={(showDusk) => updateNightOrder({ showDusk })}
          />
          <MakerSwitch
            label={locale === 'en' ? 'Show Dawn Icon' : '显示黎明标记'}
            checked={nightOrder.showDawn !== false}
            onChange={(showDawn) => updateNightOrder({ showDawn })}
          />
          <MakerSwitch
            label={locale === 'en' ? 'Show Minion Info' : '显示爪牙信息'}
            checked={nightOrder.showMinionInfo !== false}
            onChange={(showMinionInfo) => updateNightOrder({ showMinionInfo })}
          />
          <MakerSwitch
            label={locale === 'en' ? 'Show Demon Info' : '显示恶魔信息'}
            checked={nightOrder.showDemonInfo !== false}
            onChange={(showDemonInfo) => updateNightOrder({ showDemonInfo })}
          />
          <div className="grid grid-cols-2 gap-2 pt-1">
            <label className="block space-y-1">
              <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Minion Pos' : '爪牙信息位'}</span>
              <input
                type="number"
                min={1}
                max={40}
                value={nightOrder.minionInfoPos}
                onChange={(e) => updateNightOrder({ minionInfoPos: Number(e.target.value) || 1 })}
                className="input-field h-8 w-full rounded-md text-[12px] tabular-nums"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Demon Pos' : '恶魔信息位'}</span>
              <input
                type="number"
                min={1}
                max={40}
                value={nightOrder.demonInfoPos}
                onChange={(e) => updateNightOrder({ demonInfoPos: Number(e.target.value) || 2 })}
                className="input-field h-8 w-full rounded-md text-[12px] tabular-nums"
              />
            </label>
          </div>
        </div>

        {/* Interactive Role Order & Visibility Deck */}
        <div className="space-y-2 border-t border-[var(--line)] pt-3">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[var(--ink)]">
              {locale === 'en' ? 'Role Order & Visibility' : '夜序列表与显隐'}
            </span>
            <button
              type="button"
              onClick={() =>
                updateNightOrder(
                  nightTab === 'first'
                    ? { customFirstNightOrder: [], hiddenFirstNightIds: [] }
                    : { customOtherNightOrder: [], hiddenOtherNightIds: [] },
                )
              }
              className="text-[10px] text-[var(--accent)] hover:underline"
            >
              {locale === 'en' ? 'Reset' : '重置顺序'}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1 rounded-lg border border-[var(--line)] bg-[var(--bg-desk)]/45 p-0.5">
            {([
              ['first', locale === 'en' ? `First (${candidates.firstNight.length})` : `首夜 (${candidates.firstNight.length})`],
              ['other', locale === 'en' ? `Other (${candidates.otherNight.length})` : `其他夜 (${candidates.otherNight.length})`],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setNightTab(id)}
                className={`h-7 rounded-md text-[11px] transition-colors ${
                  nightTab === id
                    ? 'bg-[var(--bg-elevated)] font-medium text-[var(--ink)] shadow-2xs'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="max-h-52 space-y-1 overflow-y-auto pr-0.5">
            {activeList.map((entry, idx) => (
              <div
                key={entry.id}
                className={`flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] ${
                  entry.hidden
                    ? 'border-[var(--line)]/60 bg-[var(--bg-desk)]/40 opacity-55'
                    : 'border-[var(--line)] bg-[var(--bg-elevated)]'
                }`}
              >
                <span className="w-4 text-center text-[10px] text-[var(--ink-muted)] tabular-nums">
                  {idx + 1}
                </span>
                <span className="min-w-0 flex-1 truncate text-[var(--ink)]">{entry.label}</span>
                <button
                  type="button"
                  title="上移"
                  disabled={idx === 0}
                  onClick={() => moveNightItem(entry.id, -1)}
                  className="rounded p-0.5 text-[var(--ink-muted)] hover:bg-[var(--bg-panel)] hover:text-[var(--ink)] disabled:opacity-30"
                >
                  <IconArrowUp size={11} />
                </button>
                <button
                  type="button"
                  title="下移"
                  disabled={idx === activeList.length - 1}
                  onClick={() => moveNightItem(entry.id, 1)}
                  className="rounded p-0.5 text-[var(--ink-muted)] hover:bg-[var(--bg-panel)] hover:text-[var(--ink)] disabled:opacity-30"
                >
                  <IconArrowDown size={11} />
                </button>
                <button
                  type="button"
                  data-testid={`maker-night-toggle-${entry.id}`}
                  onClick={() => toggleNightHidden(entry.id)}
                  className="rounded border border-[var(--line)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)] hover:text-[var(--ink)]"
                >
                  {entry.hidden ? '显示' : '隐藏'}
                </button>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-[var(--line)] bg-[var(--bg-elevated)] p-3">
          {mismatches.length === 0 ? (
            <p className="text-[12px] text-[var(--ink-muted)]">
              {locale === 'en' ? 'Aligned with official night order.' : '已与官方标准夜序一致。'}
            </p>
          ) : (
            <div className="space-y-2.5">
              <p className="text-[12px] text-[var(--accent)] tabular-nums">
                {locale === 'en'
                  ? `${mismatches.length} mismatch(es) vs official order`
                  : `有 ${mismatches.length} 处与官方夜序不一致`}
              </p>
              <button
                type="button"
                onClick={() => {
                  const res = alignNightOrderToOfficial(draft.roles)
                  onUpdateDraft((prev) => ({ ...prev, roles: res.roles }))
                  onNotify?.(
                    locale === 'en'
                      ? `Aligned ${res.updatedCount} roles`
                      : `已对齐 ${res.updatedCount} 个官方角色的夜序`,
                  )
                }}
                className="btn-primary h-8 w-full rounded-lg text-[12px]"
              >
                {locale === 'en' ? 'Align to Official Order' : '一键对齐官方标准夜序'}
              </button>
            </div>
          )}
        </div>
      </div>
    )
  }

  if (selection.kind === 'logo') {
    const lg = elements.logo
    return (
      <div className="space-y-4 text-[12px]" data-testid="maker-inspector-logo">
        <h3 className="text-[13px] font-medium text-[var(--ink)]">
          {locale === 'en' ? 'Script Logo' : '剧本 Logo 设置'}
        </h3>
        <div className="space-y-1.5">
          <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Logo URL / Upload' : '图标地址或上传'}</span>
          <div className="flex items-center gap-1.5">
            <input
              value={draft.logoUrl}
              onChange={(e) => onUpdateDraft((prev) => ({ ...prev, logoUrl: e.target.value }))}
              placeholder="https://"
              className="input-field h-8 min-w-0 flex-1 rounded-md text-[11px]"
            />
            <label className="flex h-8 shrink-0 cursor-pointer items-center gap-1 rounded-md border border-[var(--line)] bg-[var(--bg-elevated)] px-2 text-[11px] text-[var(--ink)] hover:bg-[var(--bg-desk)]/60">
              <IconUpload size={12} />
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={async (e) => {
                  const file = e.target.files?.[0]
                  if (!file) return
                  const dataUrl = await readImageFileAsDataUrl(file)
                  onUpdateDraft((prev) => ({ ...prev, logoUrl: dataUrl }))
                  e.target.value = ''
                }}
              />
            </label>
          </div>
        </div>
        <SegmentedRow<MakerLogoPosition>
          label={locale === 'en' ? 'Position' : 'Logo 位置'}
          value={lg.position}
          options={[
            { id: 'left', label: locale === 'en' ? 'Left' : '左侧' },
            { id: 'top', label: locale === 'en' ? 'Top' : '上方' },
            { id: 'right', label: locale === 'en' ? 'Right' : '右侧' },
            { id: 'logo-only', label: locale === 'en' ? 'Only' : '仅Logo' },
          ]}
          onChange={(position) => updateElements((el) => ({ ...el, logo: { ...el.logo, position } }))}
        />
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Logo Size' : 'Logo 尺寸'}</span>
            <span>{lg.size}px</span>
          </div>
          <input
            type="range"
            min={36}
            max={140}
            step={2}
            value={lg.size}
            onChange={(e) => updateElements((el) => ({ ...el, logo: { ...el.logo, size: Number(e.target.value) } }))}
            className="w-full accent-[var(--accent)]"
          />
        </label>
        <SegmentedRow<MakerLogoFrame>
          label={locale === 'en' ? 'Frame Style' : '边框样式'}
          value={lg.frame}
          options={[
            { id: 'none', label: locale === 'en' ? 'None' : '无框' },
            { id: 'circle', label: locale === 'en' ? 'Circle' : '圆形徽章' },
            { id: 'crest', label: locale === 'en' ? 'Crest' : '雕版双框' },
          ]}
          onChange={(frame) => updateElements((el) => ({ ...el, logo: { ...el.logo, frame } }))}
        />
        <OffsetControls
          offsetX={lg.offsetX}
          offsetY={lg.offsetY}
          locale={locale}
          onChange={(offsetX, offsetY) => updateElements((el) => ({ ...el, logo: { ...el.logo, offsetX, offsetY } }))}
        />
      </div>
    )
  }

  if (selection.kind === 'title') {
    const tf = elements.titleOffset
    return (
      <div className="space-y-4 text-[12px]" data-testid="maker-inspector-title">
        <h3 className="text-[13px] font-medium text-[var(--ink)]">
          {locale === 'en' ? 'Title & Subtitle' : '标题与副标题'}
        </h3>
        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Title' : '剧本名称'}</span>
          <input
            value={draft.title}
            onChange={(e) => onUpdateDraft((prev) => ({ ...prev, title: e.target.value }))}
            className="input-field h-9 w-full rounded-lg text-[13px]"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Subtitle' : '副标题 / 英文名'}</span>
          <input
            value={draft.subtitle}
            onChange={(e) => onUpdateDraft((prev) => ({ ...prev, subtitle: e.target.value }))}
            className="input-field h-8 w-full rounded-md text-[12px]"
          />
        </label>
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Title Size' : '标题字号'}</span>
            <span>{design.titleArt.fontSize}px</span>
          </div>
          <input
            type="range"
            min={26}
            max={80}
            value={design.titleArt.fontSize}
            onChange={(e) =>
              onUpdateDraft((prev) => {
                const hd = hydrateMakerDesign(prev.design)
                return { ...prev, design: { ...hd, titleArt: { ...hd.titleArt, fontSize: Number(e.target.value) } } }
              })
            }
            className="w-full accent-[var(--accent)]"
          />
        </label>
        {onJumpToTitleArt ? (
          <button
            type="button"
            onClick={onJumpToTitleArt}
            className="btn-secondary h-8 w-full rounded-lg text-[12px]"
          >
            {locale === 'en' ? 'Open Title Fonts & Effects' : '前往标题字体与字效设置'}
          </button>
        ) : null}
        <OffsetControls
          offsetX={tf.offsetX}
          offsetY={tf.offsetY}
          locale={locale}
          onChange={(offsetX, offsetY) => updateElements((el) => ({ ...el, titleOffset: { offsetX, offsetY } }))}
        />
      </div>
    )
  }

  if (selection.kind === 'author-badge') {
    const mb = elements.metaBadge
    return (
      <div className="space-y-4 text-[12px]" data-testid="maker-inspector-meta-badge">
        <h3 className="text-[13px] font-medium text-[var(--ink)]">
          {locale === 'en' ? 'Author, Version & Players' : '作者、版本号与人数'}
        </h3>
        <div className="grid grid-cols-2 gap-2">
          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Author' : '作者署名'}</span>
            <input
              value={draft.author}
              onChange={(e) => onUpdateDraft((prev) => ({ ...prev, author: e.target.value }))}
              className="input-field h-8 w-full rounded-md text-[12px]"
            />
          </label>
          <label className="block space-y-1">
            <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Version' : '版本号'}</span>
            <input
              data-testid="maker-version-input"
              value={draft.version ?? ''}
              onChange={(e) => onUpdateDraft((prev) => ({ ...prev, version: e.target.value }))}
              placeholder="v1.0"
              className="input-field h-8 w-full rounded-md text-[12px] tabular-nums"
            />
          </label>
        </div>
        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Players Label' : '推荐人数'}</span>
          <input
            value={draft.playerCountLabel}
            onChange={(e) => onUpdateDraft((prev) => ({ ...prev, playerCountLabel: e.target.value }))}
            placeholder="7-15人"
            className="input-field h-8 w-full rounded-md text-[12px] tabular-nums"
          />
        </label>
        <MakerSwitch
          label={locale === 'en' ? 'Show Version Tag' : '显示版本号'}
          checked={mb.showVersion}
          onChange={(showVersion) => updateElements((el) => ({ ...el, metaBadge: { ...el.metaBadge, showVersion } }))}
        />
        <SegmentedRow<MakerMetaBadgePosition>
          label={locale === 'en' ? 'Slot Position' : '位置槽位'}
          value={mb.position}
          options={[
            { id: 'top-right', label: locale === 'en' ? 'Top-R' : '右上' },
            { id: 'under-title', label: locale === 'en' ? 'Center' : '题下' },
            { id: 'top-left', label: locale === 'en' ? 'Top-L' : '左上' },
            { id: 'footer', label: locale === 'en' ? 'Footer' : '页脚' },
          ]}
          onChange={(position) => updateElements((el) => ({ ...el, metaBadge: { ...el.metaBadge, position } }))}
        />
        <SegmentedRow<MakerMetaBadgeStyle>
          label={locale === 'en' ? 'Badge Style' : '徽章样式'}
          value={mb.style}
          options={[
            { id: 'plain', label: locale === 'en' ? 'Plain' : '纯文字' },
            { id: 'pill', label: locale === 'en' ? 'Pill' : '细框胶囊' },
            { id: 'seal', label: locale === 'en' ? 'Seal' : '雕版印章' },
          ]}
          onChange={(style) => updateElements((el) => ({ ...el, metaBadge: { ...el.metaBadge, style } }))}
        />
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Font Size' : '徽章字号'}</span>
            <span>{mb.fontSize}px</span>
          </div>
          <input
            type="range"
            min={8.5}
            max={18}
            step={0.5}
            value={mb.fontSize}
            onChange={(e) => updateElements((el) => ({ ...el, metaBadge: { ...el.metaBadge, fontSize: Number(e.target.value) } }))}
            className="w-full accent-[var(--accent)]"
          />
        </label>
        <OffsetControls
          offsetX={mb.offsetX}
          offsetY={mb.offsetY}
          locale={locale}
          onChange={(offsetX, offsetY) => updateElements((el) => ({ ...el, metaBadge: { ...el.metaBadge, offsetX, offsetY } }))}
        />
      </div>
    )
  }

  if (selection.kind === 'role-list') {
    return (
      <div className="space-y-4 text-[12px]" data-testid="maker-inspector-role-list">
        <h3 className="text-[13px] font-medium text-[var(--ink)]">
          {locale === 'en' ? 'Role Cards & Dividers' : '角色卡片与分割样式'}
        </h3>
        <SegmentedRow
          label={locale === 'en' ? 'Card Backing' : '角色卡片底纹'}
          value={roleStyle.cardStyle}
          options={[
            { id: 'none', label: locale === 'en' ? 'None' : '无' },
            { id: 'soft-tint', label: locale === 'en' ? 'Tint' : '柔底条' },
            { id: 'framed-card', label: locale === 'en' ? 'Card' : '细边卡' },
            { id: 'ribbon', label: locale === 'en' ? 'Ribbon' : '纸带' },
          ]}
          onChange={(cardStyle) => updateRoleStyle({ cardStyle })}
        />
        <SegmentedRow
          label={locale === 'en' ? 'Faction Divider' : '阵营分割样式'}
          value={roleStyle.dividerStyle}
          options={[
            { id: 'diamond', label: locale === 'en' ? 'Dia' : '菱形' },
            { id: 'double-rule', label: locale === 'en' ? 'Line' : '双线' },
            { id: 'pill', label: locale === 'en' ? 'Pill' : '色带' },
            { id: 'crest', label: locale === 'en' ? 'Crest' : '花饰' },
          ]}
          onChange={(dividerStyle) => updateRoleStyle({ dividerStyle })}
        />
        <MakerSwitch
          label={locale === 'en' ? 'Semantic Keyword Coloring' : '能力关键词着色'}
          description={locale === 'en' ? 'Highlights good/evil/night/status' : '轻高亮善良、邪恶、夜晚与状态词'}
          checked={roleStyle.semanticHighlight}
          onChange={(semanticHighlight) => updateRoleStyle({ semanticHighlight })}
        />
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Role Name Delta' : '角色名字号增量'}</span>
            <span>+{roleStyle.nameSizeDelta.toFixed(1)}px</span>
          </div>
          <input
            type="range"
            min={-1}
            max={5}
            step={0.2}
            value={roleStyle.nameSizeDelta}
            onChange={(e) => updateRoleStyle({ nameSizeDelta: Number(e.target.value) })}
            className="w-full accent-[var(--accent)]"
          />
        </label>
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Ability Size Adjust' : '能力正文字号微调'}</span>
            <span>{roleStyle.abilitySizeDelta >= 0 ? '+' : ''}{roleStyle.abilitySizeDelta.toFixed(1)}px</span>
          </div>
          <input
            type="range"
            min={-2.5}
            max={4.5}
            step={0.2}
            value={roleStyle.abilitySizeDelta}
            onChange={(e) => updateRoleStyle({ abilitySizeDelta: Number(e.target.value) })}
            className="w-full accent-[var(--accent)]"
          />
        </label>
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Card Padding' : '卡片上下内边距'}</span>
            <span>{roleStyle.cardPadY}px</span>
          </div>
          <input
            type="range"
            min={1}
            max={8}
            step={0.5}
            value={roleStyle.cardPadY}
            onChange={(e) => updateRoleStyle({ cardPadY: Number(e.target.value) })}
            className="w-full accent-[var(--accent)]"
          />
        </label>
        {onSelect ? (
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onSelect({ kind: 'role-icons' })}
              className="btn-secondary h-8 rounded-lg text-[11px]"
            >
              {locale === 'en' ? 'Icon Frame & Style' : '角色图标配置'}
            </button>
            <button
              type="button"
              onClick={() => onSelect({ kind: 'divider' })}
              className="btn-secondary h-8 rounded-lg text-[11px]"
            >
              {locale === 'en' ? 'Full Divider Options' : '阵营分割线精调'}
            </button>
          </div>
        ) : null}
        {onJumpToLayoutStyle ? (
          <button type="button" onClick={onJumpToLayoutStyle} className="btn-secondary h-8 w-full rounded-lg text-[12px]">
            {locale === 'en' ? 'Open Full Layout Controls' : '前往完整版式与护底调节'}
          </button>
        ) : null}
      </div>
    )
  }

  if (selection.kind === 'top-notice') {
    const nt = elements.topNotice
    return (
      <div className="space-y-4 text-[12px]" data-testid="maker-inspector-notice">
        <h3 className="text-[13px] font-medium text-[var(--ink)]">
          {locale === 'en' ? 'Custom Rule Plaque' : '自定义规则 / 私货牌'}
        </h3>
        <MakerSwitch
          label={locale === 'en' ? 'Show Rule Plaque' : '显示规则牌'}
          checked={design.components.showTopNotice}
          onChange={(v) =>
            onUpdateDraft((prev) => {
              const hd = hydrateMakerDesign(prev.design)
              return { ...prev, design: { ...hd, components: { ...hd.components, showTopNotice: v } } }
            })
          }
        />
        <input
          value={design.components.topNoticeTitle}
          onChange={(e) =>
            onUpdateDraft((prev) => {
              const hd = hydrateMakerDesign(prev.design)
              return { ...prev, design: { ...hd, components: { ...hd.components, topNoticeTitle: e.target.value } } }
            })
          }
          placeholder="规则牌标题"
          className="input-field h-8 w-full rounded-md text-[12px]"
        />
        <textarea
          rows={3}
          value={design.components.topNoticeText}
          onChange={(e) =>
            onUpdateDraft((prev) => {
              const hd = hydrateMakerDesign(prev.design)
              return { ...prev, design: { ...hd, components: { ...hd.components, topNoticeText: e.target.value } } }
            })
          }
          placeholder="填写剧本特别规则或私货商人说明"
          className="input-field w-full rounded-md text-[12px]"
        />
        <SegmentedRow<MakerNoticePosition>
          label={locale === 'en' ? 'Placement' : '摆放位置'}
          value={nt.position}
          options={[
            { id: 'top', label: locale === 'en' ? 'Top' : '顶部通栏' },
            { id: 'top-right', label: locale === 'en' ? 'Float-R' : '右上浮牌' },
            { id: 'bottom', label: locale === 'en' ? 'Bottom' : '角色下方' },
          ]}
          onChange={(position) => updateElements((el) => ({ ...el, topNotice: { ...el.topNotice, position } }))}
        />
        <SegmentedRow<MakerNoticeStyle>
          label={locale === 'en' ? 'Plaque Style' : '牌面风格'}
          value={nt.style}
          options={[
            { id: 'engraved', label: locale === 'en' ? 'Engraved' : '雕版框' },
            { id: 'parchment', label: locale === 'en' ? 'Paper' : '羊皮卡' },
            { id: 'banner', label: locale === 'en' ? 'Banner' : '横幅' },
          ]}
          onChange={(style) => updateElements((el) => ({ ...el, topNotice: { ...el.topNotice, style } }))}
        />
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Font Size' : '文字大小'}</span>
            <span>{nt.fontSize}px</span>
          </div>
          <input
            type="range"
            min={8.5}
            max={15}
            step={0.5}
            value={nt.fontSize}
            onChange={(e) => updateElements((el) => ({ ...el, topNotice: { ...el.topNotice, fontSize: Number(e.target.value) } }))}
            className="w-full accent-[var(--accent)]"
          />
        </label>
        <OffsetControls
          offsetX={nt.offsetX}
          offsetY={nt.offsetY}
          locale={locale}
          onChange={(offsetX, offsetY) => updateElements((el) => ({ ...el, topNotice: { ...el.topNotice, offsetX, offsetY } }))}
        />
      </div>
    )
  }

  if (selection.kind === 'bottom-hints') {
    const mc = elements.mechanics
    const tags = ['可能', '中毒·醉酒', '疯狂', '处决', '* 首个夜晚']
    return (
      <div className="space-y-4 text-[12px]" data-testid="maker-inspector-mechanics">
        <h3 className="text-[13px] font-medium text-[var(--ink)]">
          {locale === 'en' ? 'Mechanics Explanation' : '底部机制解释区'}
        </h3>
        <MakerSwitch
          label={locale === 'en' ? 'Show Mechanics Area' : '显示机制说明区'}
          checked={design.components.showBottomHints}
          onChange={(v) =>
            onUpdateDraft((prev) => {
              const hd = hydrateMakerDesign(prev.design)
              return { ...prev, design: { ...hd, components: { ...hd.components, showBottomHints: v } } }
            })
          }
        />
        <SegmentedRow<MakerMechanicsMode>
          label={locale === 'en' ? 'Display Mode' : '显示形式'}
          value={mc.mode}
          options={[
            { id: 'tags', label: locale === 'en' ? 'Tag Bar' : '精简标签' },
            { id: 'card', label: locale === 'en' ? 'Glossary' : '解释卡片' },
          ]}
          onChange={(mode) => updateElements((el) => ({ ...el, mechanics: { ...el.mechanics, mode } }))}
        />
        {mc.mode === 'card' ? (
          <SegmentedRow<MakerMechanicsCardStyle>
            label={locale === 'en' ? 'Card Style' : '卡片样式'}
            value={mc.cardStyle}
            options={[
              { id: 'engraved', label: locale === 'en' ? 'Engraved' : '雕版' },
              { id: 'tinted', label: locale === 'en' ? 'Tinted' : '淡染' },
              { id: 'minimal', label: locale === 'en' ? 'Minimal' : '细线' },
            ]}
            onChange={(cardStyle) => updateElements((el) => ({ ...el, mechanics: { ...el.mechanics, cardStyle } }))}
          />
        ) : null}
        <div className="space-y-1.5">
          <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Included Terms' : '显示词条'}</span>
          <div className="flex flex-wrap gap-1.5">
            {tags.map((tag) => {
              const active = design.components.bottomHintTags.includes(tag)
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() =>
                    onUpdateDraft((prev) => {
                      const hd = hydrateMakerDesign(prev.design)
                      const nextTags = active
                        ? hd.components.bottomHintTags.filter((t) => t !== tag)
                        : [...hd.components.bottomHintTags, tag]
                      return { ...prev, design: { ...hd, components: { ...hd.components, bottomHintTags: nextTags } } }
                    })
                  }
                  className={`rounded-md border px-2 py-0.5 text-[11px] transition-colors ${
                    active
                      ? 'border-[var(--accent)]/50 bg-[var(--accent)]/10 font-medium text-[var(--accent)]'
                      : 'border-[var(--line)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {tag}
                </button>
              )
            })}
          </div>
        </div>
        <input
          value={design.components.bottomHintCustomText}
          onChange={(e) =>
            onUpdateDraft((prev) => {
              const hd = hydrateMakerDesign(prev.design)
              return { ...prev, design: { ...hd, components: { ...hd.components, bottomHintCustomText: e.target.value } } }
            })
          }
          placeholder="自定义补充说明"
          className="input-field h-8 w-full rounded-md text-[12px]"
        />
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Font Size' : '文字大小'}</span>
            <span>{mc.fontSize.toFixed(1)}px</span>
          </div>
          <input
            type="range"
            min={8}
            max={13}
            step={0.5}
            value={mc.fontSize}
            onChange={(e) => updateElements((el) => ({ ...el, mechanics: { ...el.mechanics, fontSize: Number(e.target.value) } }))}
            className="w-full accent-[var(--accent)]"
          />
        </label>
        <OffsetControls
          offsetX={mc.offsetX}
          offsetY={mc.offsetY}
          locale={locale}
          onChange={(offsetX, offsetY) => updateElements((el) => ({ ...el, mechanics: { ...el.mechanics, offsetX, offsetY } }))}
        />
      </div>
    )
  }

  if (selection.kind === 'front-qr') {
    const qr = elements.frontQr
    return (
      <div className="space-y-4 text-[12px]" data-testid="maker-inspector-front-qr">
        <h3 className="text-[13px] font-medium text-[var(--ink)]">
          {locale === 'en' ? 'Front QR Stamp' : '正面二维码徽章'}
        </h3>
        <MakerSwitch
          label={locale === 'en' ? 'Show Front QR' : '在正面显示二维码'}
          checked={qr.enabled}
          onChange={(enabled) => updateElements((el) => ({ ...el, frontQr: { ...el.frontQr, enabled } }))}
        />
        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Target URL (Almanac)' : '扫码目标链接（历书/指南）'}</span>
          <input
            value={draft.almanacUrl}
            onChange={(e) => onUpdateDraft((prev) => ({ ...prev, almanacUrl: e.target.value }))}
            placeholder="https://..."
            className="input-field h-8 w-full rounded-md text-[12px]"
          />
        </label>
        <label className="block space-y-1">
          <span className="text-[11px] text-[var(--ink-muted)]">{locale === 'en' ? 'Caption' : '底部文字'}</span>
          <input
            value={qr.label}
            onChange={(e) => updateElements((el) => ({ ...el, frontQr: { ...el.frontQr, label: e.target.value } }))}
            className="input-field h-8 w-full rounded-md text-[12px]"
          />
        </label>
        <SegmentedRow<MakerFrontQrPosition>
          label={locale === 'en' ? 'Corner' : '摆放角落'}
          value={qr.position}
          options={[
            { id: 'top-right', label: locale === 'en' ? 'Top-R' : '右上' },
            { id: 'top-left', label: locale === 'en' ? 'Top-L' : '左上' },
            { id: 'bottom-right', label: locale === 'en' ? 'Bot-R' : '右下' },
          ]}
          onChange={(position) => updateElements((el) => ({ ...el, frontQr: { ...el.frontQr, position } }))}
        />
        <label className="block space-y-1">
          <div className="flex justify-between text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{locale === 'en' ? 'Size' : '二维码尺寸'}</span>
            <span>{qr.size}px</span>
          </div>
          <input
            type="range"
            min={38}
            max={96}
            step={2}
            value={qr.size}
            onChange={(e) => updateElements((el) => ({ ...el, frontQr: { ...el.frontQr, size: Number(e.target.value) } }))}
            className="w-full accent-[var(--accent)]"
          />
        </label>
        <OffsetControls
          offsetX={qr.offsetX}
          offsetY={qr.offsetY}
          locale={locale}
          onChange={(offsetX, offsetY) => updateElements((el) => ({ ...el, frontQr: { ...el.frontQr, offsetX, offsetY } }))}
        />
      </div>
    )
  }

  if (selection.kind === 'footer-credit') {
    return (
      <div className="space-y-4 text-[12px]">
        <h3 className="text-[13px] font-medium text-[var(--ink)]">
          {locale === 'en' ? 'Footer Credit' : '页脚署名'}
        </h3>
        <MakerSwitch
          label={locale === 'en' ? 'Show Footer Credit' : '显示页脚署名'}
          checked={design.components.showFooterCredit}
          onChange={(v) =>
            onUpdateDraft((prev) => {
              const hd = hydrateMakerDesign(prev.design)
              return { ...prev, design: { ...hd, components: { ...hd.components, showFooterCredit: v } } }
            })
          }
        />
        <input
          value={design.components.footerCreditText}
          onChange={(e) =>
            onUpdateDraft((prev) => {
              const hd = hydrateMakerDesign(prev.design)
              return { ...prev, design: { ...hd, components: { ...hd.components, footerCreditText: e.target.value } } }
            })
          }
          className="input-field h-8 w-full rounded-md text-[12px]"
        />
      </div>
    )
  }

  return null
}
