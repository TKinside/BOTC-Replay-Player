import {
  DEFAULT_WATERMARK_TEXT,
  DEFAULT_WATERMARK_TEXT_EN,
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
import { useLocale } from '../../hooks/useLocale'
import type { AppSettings } from '../../lib/appSettings'
import { ShroudBadge } from '../ShroudBadge'
import {
  SettingSwitchRow,
  SettingsSectionFrame,
} from './SettingsPrimitives'

export const STORYTELLER_SAMPLE_NAME = '甘竹豆豉鲮鱼 · tKinside'

const EXPORT_THEME_VALUES: readonly ExportTheme[] = ['classic', 'parchment']

const WATERMARK_MODE_VALUES: readonly WatermarkMode[] = [
  'none',
  'footer',
  'tiled',
  'both',
]

const LOG_DENSITY_VALUES: readonly LogDensity[] = [
  'compact',
  'standard',
  'relaxed',
]

const DEATH_MARKER_STYLE_VALUES: readonly DeathMarkerStyle[] = [
  'shroud-and-strike',
  'strike-only',
  'none',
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
  const { t } = useLocale()
  const widthItems = EXPORT_WIDTH_OPTIONS.map((w) => ({
    value: w,
    label: t(`settings:exportStyle.widthLabels.${w}`),
  }))
  const scaleItems = EXPORT_SCALE_OPTIONS.map((s) => ({
    value: s,
    label: t(`settings:exportStyle.scaleLabels.${s}`),
  }))

  return (
    <div className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-medium text-[var(--ink)]">
          {t('settings:exportStyle.dimensionsTitle')}
        </h4>
        <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1 text-xs text-[var(--crystal)] tabular-nums">
          {t('settings:exportStyle.outputWidth', {
            px: settings.exportWidth * settings.exportScale,
          })}
        </span>
      </div>

      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <div>
          <span className="block text-xs text-[var(--ink-muted)]">
            {t('settings:exportStyle.boardWidth')}
          </span>
          <RadioGroupRow
            ariaLabel={t('settings:exportStyle.boardWidthAria')}
            items={widthItems}
            selected={settings.exportWidth}
            testIdPrefix="setting-export-width"
            onSelect={(exportWidth) => onUpdate({ exportWidth })}
          />
        </div>
        <div>
          <span className="block text-xs text-[var(--ink-muted)]">
            {t('settings:exportStyle.scaleLabel')}
          </span>
          <RadioGroupRow
            ariaLabel={t('settings:exportStyle.scaleAria')}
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
  const { t } = useLocale()
  return (
    <div className="p-4">
      <h4 className="text-sm font-medium text-[var(--ink)]">
        {t('settings:exportStyle.themeTitle')}
      </h4>
      <div
        role="radiogroup"
        aria-label={t('settings:exportStyle.themeAria')}
        className="mt-3 grid gap-2.5 sm:grid-cols-2"
      >
        {EXPORT_THEME_VALUES.map((themeId) => {
          const selected = exportTheme === themeId
          const pal = getExportPalette(themeId)
          return (
            <button
              key={themeId}
              type="button"
              role="radio"
              aria-checked={selected}
              data-testid={`setting-export-theme-${themeId}`}
              onClick={() => onChange(themeId)}
              className={`rounded-[2px] border px-3.5 py-2.5 text-left transition-colors ${
                selected
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)] shadow-xs'
                  : 'border-[var(--line)] bg-[var(--bg-panel)]/70 hover:bg-[var(--bg-elevated)]/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[var(--ink)]">
                  {t(`settings:exportStyle.themes.${themeId}.label`)}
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
                {t(`settings:exportStyle.themes.${themeId}.desc`)}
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
  const { t } = useLocale()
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
            {t('settings:exportStyle.signatureTitle')}
          </label>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
            {t('settings:exportStyle.signatureDesc')}
          </p>
          <input
            id="setting-storyteller-name"
            type="text"
            data-testid="setting-storyteller-name"
            maxLength={MAX_STORYTELLER_NAME_LENGTH}
            placeholder={t('settings:exportStyle.signaturePlaceholder', {
              sample: STORYTELLER_SAMPLE_NAME,
            })}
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
            {t('settings:exportStyle.signatureBadgeLabel')}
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
  const { locale, t } = useLocale()
  const watermarkFallback =
    locale === 'en' ? DEFAULT_WATERMARK_TEXT_EN : DEFAULT_WATERMARK_TEXT
  return (
    <div className="p-4">
      <h4 className="text-sm font-medium text-[var(--ink)]">
        {t('settings:exportStyle.watermarkTitle')}
      </h4>

      <div
        role="radiogroup"
        aria-label={t('settings:exportStyle.watermarkAria')}
        className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
      >
        {WATERMARK_MODE_VALUES.map((mode) => {
          const selected = settings.watermarkMode === mode
          return (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={selected}
              data-testid={`setting-watermark-mode-${mode}`}
              onClick={() => onUpdate({ watermarkMode: mode })}
              className={`rounded-[2px] border px-3 py-2 text-left transition-colors ${
                selected
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)] shadow-xs'
                  : 'border-[var(--line)] bg-[var(--bg-panel)]/70 hover:bg-[var(--bg-elevated)]/60'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-semibold text-[var(--ink)]">
                  {t(`settings:exportStyle.watermarkModes.${mode}`)}
                </span>
                {selected ? (
                  <span className="size-1.5 rotate-45 bg-[var(--accent)]" />
                ) : null}
              </div>
            </button>
          )
        })}
      </div>

      {settings.watermarkMode !== 'none' && (
        <label className="mt-3 block text-xs text-[var(--ink-muted)]">
          {t('settings:exportStyle.watermarkCustomLabel')}
          <input
            type="text"
            data-testid="setting-watermark-text"
            maxLength={MAX_WATERMARK_TEXT_LENGTH}
            placeholder={watermarkFallback}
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
  const { locale, t } = useLocale()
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
          {t('settings:exportStyle.previewPhase')}
        </span>
        {locale === 'zh-CN' && settings.showPhaseEnLabel && (
          <span className="text-xs" style={{ color: palette.phaseSubtitle }}>
            Night 1
          </span>
        )}
        <span className="ml-auto text-[11px] text-[var(--ink-muted)]">
          {t('settings:exportStyle.previewCaption')}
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
              {t('settings:exportStyle.previewImpGlyph')}
            </span>
          )}
          <span>{t('settings:exportStyle.previewImp')}</span>
        </span>
        <span>{t('settings:exportStyle.previewAction')}</span>
        <span className="inline-flex items-center gap-0.5 font-medium text-[var(--good)]">
          {settings.deathMarkerStyle === 'shroud-and-strike' && (
            <ShroudBadge size="inline" className="shrink-0" />
          )}
          {settings.showInlineRoleIcons && (
            <span
              aria-hidden="true"
              className="inline-flex size-4 items-center justify-center rounded-full border border-[var(--line-ornament)] bg-[#efe4cc] text-[10px] text-[#3a2f28]"
            >
              {t('settings:exportStyle.previewVictimGlyph')}
            </span>
          )}
          <span
            className={
              settings.deathMarkerStyle !== 'none'
                ? 'line-through decoration-[1.5px]'
                : undefined
            }
          >
            {t('settings:exportStyle.previewVictim')}
          </span>
          {settings.showPlayerStatusTags && (
            <span className="text-[0.88em] text-[#525866]">
              [<span className="text-[#15803d]">{t('settings:exportStyle.previewPoison')}</span>]
            </span>
          )}
        </span>
        <span>{t('settings:exportStyle.previewEnd')}</span>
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
  options: ReadonlyArray<{ value: T; label: string; description?: string }>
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
              {opt.description ? (
                <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                  {opt.description}
                </p>
              ) : null}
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
  const { t } = useLocale()
  const densityOptions = LOG_DENSITY_VALUES.map((v) => ({
    value: v,
    label: t(`settings:exportStyle.densities.${v}`),
  }))
  const deathStyleOptions = DEATH_MARKER_STYLE_VALUES.map((v) => ({
    value: v,
    label: t(`settings:exportStyle.deathStyles.${v}`),
  }))

  return (
    <div className="p-4">
      <h4 className="text-sm font-medium text-[var(--ink)]">
        {t('settings:exportStyle.logStyleTitle')}
      </h4>

      <div className="mt-3 grid gap-4 lg:grid-cols-2">
        <LogCardRadioGroup
          title={t('settings:exportStyle.densityTitle')}
          ariaLabel={t('settings:exportStyle.densityAria')}
          options={densityOptions}
          selected={settings.logDensity}
          testIdPrefix="setting-log-density"
          onSelect={(logDensity) => onUpdate({ logDensity })}
        />
        <LogCardRadioGroup
          title={t('settings:exportStyle.deathStyleTitle')}
          ariaLabel={t('settings:exportStyle.deathStyleAria')}
          options={deathStyleOptions}
          selected={settings.deathMarkerStyle}
          testIdPrefix="setting-death-marker"
          onSelect={(deathMarkerStyle) => onUpdate({ deathMarkerStyle })}
        />
      </div>

      <div className="mt-4 divide-y divide-[var(--line)]/70 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/50">
        <SettingSwitchRow
          id="setting-show-phase-en"
          title={t('settings:exportStyle.showPhaseEnTitle')}
          checked={settings.showPhaseEnLabel}
          srLabel={t('settings:exportStyle.showPhaseEnTitle')}
          onToggle={() =>
            onUpdate({ showPhaseEnLabel: !settings.showPhaseEnLabel })
          }
        />
        <SettingSwitchRow
          id="setting-show-inline-icons"
          title={t('settings:exportStyle.showInlineIconsTitle')}
          checked={settings.showInlineRoleIcons}
          srLabel={t('settings:exportStyle.showInlineIconsTitle')}
          onToggle={() =>
            onUpdate({ showInlineRoleIcons: !settings.showInlineRoleIcons })
          }
        />
        <SettingSwitchRow
          id="setting-show-status-tags"
          title={t('settings:exportStyle.showStatusTagsTitle')}
          checked={settings.showPlayerStatusTags}
          srLabel={t('settings:exportStyle.showStatusTagsTitle')}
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
  const { t } = useLocale()
  return (
    <SettingsSectionFrame
      id="export-style"
      testId="settings-export-style-section"
      headingId="settings-export-style-heading"
      title={t('settings:exportStyle.title')}
    >
      <div className="mt-4 divide-y divide-[var(--line)] rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40">
        <ExportDimensionsBlock settings={settings} onUpdate={onUpdate} />
        <ExportThemeBlock
          exportTheme={settings.exportTheme}
          onChange={(exportTheme) => onUpdate({ exportTheme })}
        />
        <StorytellerSignatureBlock settings={settings} onUpdate={onUpdate} />
        <div className="divide-y divide-[var(--line)] bg-[var(--bg-panel)]/35">
          <SettingSwitchRow
            id="setting-show-script-author"
            title={t('settings:exportStyle.showScriptAuthorTitle')}
            description={t('settings:exportStyle.showScriptAuthorDesc')}
            checked={settings.showScriptAuthor}
            srLabel={t('settings:exportStyle.showScriptAuthorTitle')}
            onToggle={() =>
              onUpdate({ showScriptAuthor: !settings.showScriptAuthor })
            }
          />
          <SettingSwitchRow
            id="setting-show-demon-bluffs"
            title={t('settings:exportStyle.showDemonBluffsTitle')}
            description={t('settings:exportStyle.showDemonBluffsDesc')}
            checked={settings.showDemonBluffs}
            srLabel={t('settings:exportStyle.showDemonBluffsTitle')}
            onToggle={() =>
              onUpdate({ showDemonBluffs: !settings.showDemonBluffs })
            }
          />
          <SettingSwitchRow
            id="setting-show-match-awards"
            title={t('settings:exportStyle.showMatchAwardsTitle')}
            description={t('settings:exportStyle.showMatchAwardsDesc')}
            checked={settings.showMatchAwards}
            srLabel={t('settings:exportStyle.showMatchAwardsTitle')}
            onToggle={() =>
              onUpdate({ showMatchAwards: !settings.showMatchAwards })
            }
          />
        </div>
        <ExportWatermarkBlock settings={settings} onUpdate={onUpdate} />
        <LogStyleDisplayBlock settings={settings} onUpdate={onUpdate} />
      </div>
    </SettingsSectionFrame>
  )
}
