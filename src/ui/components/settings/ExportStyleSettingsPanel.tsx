import {
  DEFAULT_WATERMARK_TEXT,
  EXPORT_SCALE_OPTIONS,
  EXPORT_WIDTH_OPTIONS,
  getExportPalette,
  MAX_STORYTELLER_NAME_LENGTH,
  MAX_WATERMARK_TEXT_LENGTH,
  type DeathMarkerStyle,
  type ExportTheme,
  type LogDensity,
  type WatermarkMode,
} from '@/lib/exportStyle'
import { SIGNATURE_FONT_STACK } from '@/adapters/export/signatureFont'
import type { AppSettings } from '../../lib/appSettings'
import { ShroudBadge } from '../ShroudBadge'
import {
  SettingSwitchRow,
  SettingsSectionFrame,
} from './SettingsPrimitives'

export const STORYTELLER_SAMPLE_NAME = '甘竹豆豉鲮鱼 · tKinside'

const EXPORT_THEME_OPTIONS: ReadonlyArray<{
  value: ExportTheme
  label: string
  description: string
}> = [
  {
    value: 'classic',
    label: '经典白灰（默认）',
    description: '深灰圆桌配纯白昼 / 浅灰夜阶段条，对比利落，还原经典复盘图版式。',
  },
  {
    value: 'parchment',
    label: '古卷羊皮纸',
    description: '暖褐暗桌配浅羊皮纸昼 / 麦秸夜底色，视觉与站内古卷手稿统一。',
  },
]

const WATERMARK_MODE_OPTIONS: ReadonlyArray<{
  value: WatermarkMode
  label: string
  description: string
}> = [
  { value: 'none', label: '关闭（默认）', description: '保持纯净长图，不附加落款与水印' },
  { value: 'footer', label: '仅底部落款条', description: '长图最底端居中显示克制署名栏' },
  { value: 'tiled', label: '仅斜向平铺水印', description: '日志阶段区铺设低透明防伪斜纹' },
  { value: 'both', label: '底部落款 + 斜向水印', description: '同时保留底部署名栏与阶段区防伪斜纹' },
]

const LOG_DENSITY_OPTIONS: ReadonlyArray<{
  value: LogDensity
  label: string
  description: string
}> = [
  { value: 'compact', label: '紧凑', description: '缩小字号与行距，适合长局密集浏览' },
  { value: 'standard', label: '标准（默认）', description: '与现版一致的均衡阅读节奏' },
  { value: 'relaxed', label: '宽松', description: '放大字号与行距，适合大屏/投屏查看' },
]

const DEATH_MARKER_STYLE_OPTIONS: ReadonlyArray<{
  value: DeathMarkerStyle
  label: string
  description: string
}> = [
  {
    value: 'shroud-and-strike',
    label: '帷幕 + 删除线（默认）',
    description: '死亡玩家前加挂死亡帷幕并用删除线划去昵称',
  },
  {
    value: 'strike-only',
    label: '仅删除线',
    description: '不占行内高度，仅通过删除线标识死亡状态',
  },
  {
    value: 'none',
    label: '隐藏死亡标记',
    description: '仅保留纯文字阵营着色（防误判，请按需开启）',
  },
]

function RadioGroupRow<T extends string | number>({
  ariaLabel,
  items,
  selected,
  testIdPrefix,
  onSelect,
}: {
  ariaLabel: string
  items: ReadonlyArray<{ value: T; label: string }>
  selected: T
  testIdPrefix: string
  onSelect: (value: T) => void
}) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className="mt-1.5 flex flex-wrap gap-2">
      {items.map((item) => {
        const active = selected === item.value
        return (
          <button
            key={String(item.value)}
            type="button"
            role="radio"
            aria-checked={active}
            data-testid={`${testIdPrefix}-${item.value}`}
            onClick={() => onSelect(item.value)}
            className={`min-h-9 rounded-[2px] border px-3 py-1.5 text-xs font-medium transition-colors ${
              active
                ? 'border-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--accent)] shadow-xs'
                : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {item.label}
          </button>
        )
      })}
    </div>
  )
}

function ExportDimensionsBlock({
  settings,
  onUpdate,
}: {
  settings: AppSettings
  onUpdate: (patch: Partial<AppSettings>) => void
}) {
  const widthItems = EXPORT_WIDTH_OPTIONS.map((w) => ({
    value: w,
    label: w === 640 ? '640px 紧凑' : w === 960 ? '960px 宽版' : '720px 标准',
  }))
  const scaleItems = EXPORT_SCALE_OPTIONS.map((s) => ({
    value: s,
    label: s === 1 ? '1x 标准' : s === 3 ? '3x 超清' : '2x 高清',
  }))

  return (
    <div className="p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h4 className="text-sm font-medium text-[var(--ink)]">
            长图导出尺寸与清晰度
          </h4>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
            版面宽度控制换行宽度与圆桌比例；清晰度决定 PNG 物理分辨率（受 16000px / 2200万像素防卡死封顶）。
          </p>
        </div>
        <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1 text-xs text-[var(--crystal)] tabular-nums">
          输出宽约 {settings.exportWidth * settings.exportScale}px
        </span>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <span className="block text-xs text-[var(--ink-muted)]">版面宽度</span>
          <RadioGroupRow
            ariaLabel="长图版面宽度"
            items={widthItems}
            selected={settings.exportWidth}
            testIdPrefix="setting-export-width"
            onSelect={(exportWidth) => onUpdate({ exportWidth })}
          />
        </div>
        <div>
          <span className="block text-xs text-[var(--ink-muted)]">清晰度倍率</span>
          <RadioGroupRow
            ariaLabel="长图清晰度倍率"
            items={scaleItems}
            selected={settings.exportScale}
            testIdPrefix="setting-export-scale"
            onSelect={(exportScale) => onUpdate({ exportScale })}
          />
        </div>
      </div>
    </div>
  )
}

function ExportThemeBlock({
  exportTheme,
  onChange,
}: {
  exportTheme: ExportTheme
  onChange: (theme: ExportTheme) => void
}) {
  return (
    <div className="p-4">
      <h4 className="text-sm font-medium text-[var(--ink)]">长图配色主题</h4>
      <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
        仅作用于长图预览与导出 PNG；可在导出页按单局临时切换。
      </p>
      <div
        role="radiogroup"
        aria-label="长图配色主题"
        className="mt-3 grid gap-2.5 sm:grid-cols-2"
      >
        {EXPORT_THEME_OPTIONS.map((opt) => {
          const selected = exportTheme === opt.value
          const pal = getExportPalette(opt.value)
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={selected}
              data-testid={`setting-export-theme-${opt.value}`}
              onClick={() => onChange(opt.value)}
              className={`rounded-[2px] border px-3.5 py-2.5 text-left transition-colors ${
                selected
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)] shadow-xs'
                  : 'border-[var(--line)] bg-[var(--bg-panel)]/70 hover:bg-[var(--bg-elevated)]/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[var(--ink)]">
                  {opt.label}
                </span>
                <span className="flex items-center gap-1" aria-hidden="true">
                  <span
                    className="size-3.5 rounded-full border border-black/15"
                    style={{ backgroundColor: pal.tableBgInner }}
                  />
                  <span
                    className="size-3.5 rounded-full border border-black/15"
                    style={{ backgroundColor: pal.phaseWhite }}
                  />
                  <span
                    className="size-3.5 rounded-full border border-black/15"
                    style={{ backgroundColor: pal.phaseNightGray }}
                  />
                </span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                {opt.description}
              </p>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function StorytellerSignatureBlock({
  settings,
  onUpdate,
}: {
  settings: AppSettings
  onUpdate: (patch: Partial<AppSettings>) => void
}) {
  const palette = getExportPalette(settings.exportTheme)
  const display = settings.storytellerName.trim() || STORYTELLER_SAMPLE_NAME

  return (
    <div className="p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0 flex-1">
          <label
            htmlFor="setting-storyteller-name"
            className="block text-sm font-medium text-[var(--ink)]"
          >
            默认说书人名字（圆桌右下角签名）
          </label>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
            留空则隐藏；支持中文、英文及混排，采用内置开源中英双语艺术签名体渲染于顶部圆桌头图右下角（长图导出页支持单局临时覆盖）。
          </p>
          <input
            id="setting-storyteller-name"
            type="text"
            data-testid="setting-storyteller-name"
            maxLength={MAX_STORYTELLER_NAME_LENGTH}
            placeholder={`如：${STORYTELLER_SAMPLE_NAME}（留空隐藏）`}
            value={settings.storytellerName}
            onChange={(e) =>
              onUpdate({
                storytellerName: e.target.value.slice(0, MAX_STORYTELLER_NAME_LENGTH),
              })
            }
            className="mt-2.5 min-h-9 w-full max-w-sm rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-1.5 text-sm text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
          />
        </div>

        <div
          data-testid="setting-storyteller-preview"
          className="flex min-w-[260px] shrink-0 flex-col items-end justify-end rounded-[2px] border border-[var(--line)] px-4 py-3 text-right select-none"
          style={{
            background: `radial-gradient(circle at 30% 25%, ${palette.tableBgInner}, ${palette.tableBgOuter})`,
          }}
        >
          <span
            className="text-[10px] font-medium tracking-[0.06em]"
            style={{ color: palette.signatureLabel }}
          >
            Storyteller · 说书人
          </span>
          <span
            aria-hidden="true"
            className="my-1 block h-px w-full min-w-[7rem]"
            style={{ backgroundColor: palette.signatureRule }}
          />
          <span
            className="max-w-[320px] truncate leading-tight"
            style={{
              fontFamily: SIGNATURE_FONT_STACK,
              fontSize: display.length > 10 ? '1.55rem' : '1.75rem',
              color: settings.storytellerName.trim()
                ? palette.signatureInk
                : palette.signatureLabel,
            }}
          >
            {display}
          </span>
        </div>
      </div>
    </div>
  )
}

function ExportWatermarkBlock({
  settings,
  onUpdate,
}: {
  settings: AppSettings
  onUpdate: (patch: Partial<AppSettings>) => void
}) {
  return (
    <div className="p-4">
      <h4 className="text-sm font-medium text-[var(--ink)]">水印与底部落款</h4>
      <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
        开启后在长图底部或日志阶段区叠加署名（自定义文案留空则显示「{DEFAULT_WATERMARK_TEXT}」）。
      </p>

      <div
        role="radiogroup"
        aria-label="水印显示模式"
        className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
      >
        {WATERMARK_MODE_OPTIONS.map((opt) => {
          const selected = settings.watermarkMode === opt.value
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={selected}
              data-testid={`setting-watermark-mode-${opt.value}`}
              onClick={() => onUpdate({ watermarkMode: opt.value })}
              className={`rounded-[2px] border px-3 py-2 text-left transition-colors ${
                selected
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)] shadow-xs'
                  : 'border-[var(--line)] bg-[var(--bg-panel)]/70 hover:bg-[var(--bg-elevated)]/60'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-semibold text-[var(--ink)]">
                  {opt.label}
                </span>
                {selected ? (
                  <span className="size-1.5 rotate-45 bg-[var(--accent)]" />
                ) : null}
              </div>
              <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                {opt.description}
              </p>
            </button>
          )
        })}
      </div>

      {settings.watermarkMode !== 'none' && (
        <label className="mt-3 block text-xs text-[var(--ink-muted)]">
          自定义水印 / 落款文案
          <input
            type="text"
            data-testid="setting-watermark-text"
            maxLength={MAX_WATERMARK_TEXT_LENGTH}
            placeholder={DEFAULT_WATERMARK_TEXT}
            value={settings.watermarkText}
            onChange={(e) =>
              onUpdate({
                watermarkText: e.target.value.slice(0, MAX_WATERMARK_TEXT_LENGTH),
              })
            }
            className="mt-1 min-h-9 w-full max-w-md rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-1.5 text-sm text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
          />
        </label>
      )}
    </div>
  )
}

function LogStylePreviewBox({ settings }: { settings: AppSettings }) {
  const palette = getExportPalette(settings.exportTheme)
  const densityClass =
    settings.logDensity === 'compact'
      ? 'text-[13px] leading-snug'
      : settings.logDensity === 'relaxed'
        ? 'text-[15px] leading-relaxed'
        : 'text-sm leading-normal'

  return (
    <div
      data-testid="setting-log-style-preview"
      className="mt-3 rounded-[2px] border border-[var(--line)] px-4 py-3"
      style={{ backgroundColor: palette.phaseNightGray }}
    >
      <div className="flex items-baseline gap-2">
        <span
          className="font-manuscript text-base font-semibold"
          style={{ color: palette.phaseTitle }}
        >
          第 1 夜
        </span>
        {settings.showPhaseEnLabel && (
          <span className="text-xs" style={{ color: palette.phaseSubtitle }}>
            Night 1
          </span>
        )}
        <span className="ml-auto text-[11px] text-[var(--ink-muted)]">
          样式样例预览
        </span>
      </div>
      <p
        className={`mt-2 flex flex-wrap items-center gap-1 ${densityClass}`}
        style={{ color: palette.bodyText }}
      >
        <span className="inline-flex items-center gap-0.5 font-medium text-[var(--evil)]">
          {settings.showInlineRoleIcons && (
            <span
              aria-hidden="true"
              className="inline-flex size-4 items-center justify-center rounded-full border border-[var(--line-ornament)] bg-[#efe4cc] text-[10px] text-[#3a2f28]"
            >
              恶
            </span>
          )}
          <span>小果(小恶魔)</span>
        </span>
        <span>攻击了</span>
        <span className="inline-flex items-center gap-0.5 font-medium text-[var(--good)]">
          {settings.deathMarkerStyle === 'shroud-and-strike' && (
            <ShroudBadge size="inline" className="shrink-0" />
          )}
          {settings.showInlineRoleIcons && (
            <span
              aria-hidden="true"
              className="inline-flex size-4 items-center justify-center rounded-full border border-[var(--line-ornament)] bg-[#efe4cc] text-[10px] text-[#3a2f28]"
            >
              洗
            </span>
          )}
          <span
            className={
              settings.deathMarkerStyle !== 'none'
                ? 'line-through decoration-[1.5px]'
                : undefined
            }
          >
            阿徒(洗衣妇)
          </span>
          {settings.showPlayerStatusTags && (
            <span className="text-[0.88em] text-[#525866]">
              [<span className="text-[#15803d]">中毒</span>]
            </span>
          )}
        </span>
        <span>。</span>
      </p>
    </div>
  )
}

function LogCardRadioGroup<T extends string>({
  title,
  ariaLabel,
  options,
  selected,
  testIdPrefix,
  onSelect,
}: {
  title: string
  ariaLabel: string
  options: ReadonlyArray<{ value: T; label: string; description: string }>
  selected: T
  testIdPrefix: string
  onSelect: (value: T) => void
}) {
  return (
    <div>
      <span className="block text-xs text-[var(--ink-muted)]">{title}</span>
      <div
        role="radiogroup"
        aria-label={ariaLabel}
        className="mt-1.5 grid gap-2 sm:grid-cols-3"
      >
        {options.map((opt) => {
          const active = selected === opt.value
          return (
            <button
              key={opt.value}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={`${testIdPrefix}-${opt.value}`}
              onClick={() => onSelect(opt.value)}
              className={`rounded-[2px] border px-3 py-2 text-left transition-colors ${
                active
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)] shadow-xs'
                  : 'border-[var(--line)] bg-[var(--bg-panel)]/70 hover:bg-[var(--bg-elevated)]/60'
              }`}
            >
              <div className="text-xs font-semibold text-[var(--ink)]">
                {opt.label}
              </div>
              <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                {opt.description}
              </p>
            </button>
          )
        })}
      </div>
    </div>
  )
}

function LogStyleDisplayBlock({
  settings,
  onUpdate,
}: {
  settings: AppSettings
  onUpdate: (patch: Partial<AppSettings>) => void
}) {
  return (
    <div className="p-4">
      <div>
        <h4 className="text-sm font-medium text-[var(--ink)]">日志文案展示风格</h4>
        <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
          同时作用于「编写日志」时间线与「长图预览 / 导出」，保持录入与导出所见即所得。
        </p>
      </div>

      <div className="mt-3 grid gap-4 lg:grid-cols-2">
        <LogCardRadioGroup
          title="排版密度"
          ariaLabel="日志排版密度"
          options={LOG_DENSITY_OPTIONS}
          selected={settings.logDensity}
          testIdPrefix="setting-log-density"
          onSelect={(logDensity) => onUpdate({ logDensity })}
        />
        <LogCardRadioGroup
          title="死亡标记风格"
          ariaLabel="死亡标记风格"
          options={DEATH_MARKER_STYLE_OPTIONS}
          selected={settings.deathMarkerStyle}
          testIdPrefix="setting-death-marker"
          onSelect={(deathMarkerStyle) => onUpdate({ deathMarkerStyle })}
        />
      </div>

      <div className="mt-4 divide-y divide-[var(--line)]/70 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/50">
        <SettingSwitchRow
          id="setting-show-phase-en"
          title="显示阶段英文副标题"
          description="在阶段标题旁附带淡色 Night 1 / Day 1 英文标签。"
          checked={settings.showPhaseEnLabel}
          srLabel="显示阶段英文副标题"
          onToggle={() =>
            onUpdate({ showPhaseEnLabel: !settings.showPhaseEnLabel })
          }
        />
        <SettingSwitchRow
          id="setting-show-inline-icons"
          title="显示行内角色小图标"
          description="在日志中玩家与角色提及旁绘制小号圆盘图标；关闭后仅保留阵营墨色文字。"
          checked={settings.showInlineRoleIcons}
          srLabel="显示行内角色小图标"
          onToggle={() =>
            onUpdate({ showInlineRoleIcons: !settings.showInlineRoleIcons })
          }
        />
        <SettingSwitchRow
          id="setting-show-status-tags"
          title="显示状态与获能标签"
          description="在玩家名称后展示实时 [中毒]/[醉酒] 状态括号与【获得能力】标签。"
          checked={settings.showPlayerStatusTags}
          srLabel="显示状态与获能标签"
          onToggle={() =>
            onUpdate({ showPlayerStatusTags: !settings.showPlayerStatusTags })
          }
        />
      </div>

      <LogStylePreviewBox settings={settings} />
    </div>
  )
}

export function ExportStyleSettingsPanel({
  settings,
  onUpdate,
}: {
  settings: AppSettings
  onUpdate: (patch: Partial<AppSettings>) => void
}) {
  return (
    <SettingsSectionFrame
      id="export-style"
      testId="settings-export-style-section"
      headingId="settings-export-style-heading"
      title="日志预览与导出样式"
      description="配置长图尺寸清晰度、主题配色、圆桌右下角说书人签名、水印及双端日志排版细节"
      headerAction={
        <span className="font-manuscript text-[11px] tracking-[0.08em] text-[var(--brass)]">
          双端同步 · 即时生效
        </span>
      }
    >
      <div className="mt-4 divide-y divide-[var(--line)] rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40">
        <ExportDimensionsBlock settings={settings} onUpdate={onUpdate} />
        <ExportThemeBlock
          exportTheme={settings.exportTheme}
          onChange={(exportTheme) => onUpdate({ exportTheme })}
        />
        <StorytellerSignatureBlock settings={settings} onUpdate={onUpdate} />
        <ExportWatermarkBlock settings={settings} onUpdate={onUpdate} />
        <LogStyleDisplayBlock settings={settings} onUpdate={onUpdate} />
      </div>
    </SettingsSectionFrame>
  )
}
