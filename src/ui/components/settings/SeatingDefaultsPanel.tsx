import {
  MAX_PLAYER_NAME_AFFIX_LENGTH,
  MAX_QUICK_ADD_BATCH,
  previewPlayerNames,
  type PlayerNameTemplate,
} from '@/lib/quickAddPlayers'
import { useLocale } from '../../hooks/useLocale'
import {
  getPlayerNameFormatConfig,
  SEAT_COUNT_PRESETS,
  type AppSettings,
  type InitialPhaseMode,
} from '../../lib/appSettings'
import { SettingsSectionFrame } from './SettingsPrimitives'

const INITIAL_PHASE_VALUES: readonly InitialPhaseMode[] = [
  'setup-only',
  'setup-and-night1',
  'night1-only',
]

const PLAYER_NAME_TEMPLATE_VALUES: readonly PlayerNameTemplate[] = [
  'x-hao-player',
  'x-hao',
  'player-x',
  'custom',
]

function DefaultSeatCountBlock({
  defaultSeatCount,
  onChange,
}: {
  defaultSeatCount: number
  onChange: (count: number) => void
}) {
  const { t } = useLocale()
  return (
    <div className="p-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <h4 className="text-sm font-medium text-[var(--ink)]">
            {t('settings:seating.seatCountTitle')}
          </h4>
          <p className="mt-0.5 text-xs leading-relaxed text-[var(--ink-muted)]">
            {t('settings:seating.seatCountDesc')}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-[var(--ink-muted)]">
            <span>{t('settings:seating.seatCountUnit')}</span>
            <input
              type="number"
              min={0}
              max={MAX_QUICK_ADD_BATCH}
              inputMode="numeric"
              aria-label={t('settings:seating.seatCountAria')}
              data-testid="setting-default-seat-count-input"
              value={defaultSeatCount}
              onChange={(e) => {
                const n = Number.parseInt(e.target.value, 10)
                onChange(
                  Number.isFinite(n)
                    ? Math.min(MAX_QUICK_ADD_BATCH, Math.max(0, n))
                    : 0,
                )
              }}
              className="min-h-9 w-16 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1 text-center text-sm text-[var(--ink)] tabular-nums focus:border-[var(--brass)] focus:outline-none"
            />
          </label>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {SEAT_COUNT_PRESETS.map((preset) => {
          const selected = defaultSeatCount === preset
          return (
            <button
              key={preset}
              type="button"
              data-testid={`setting-seat-preset-${preset}`}
              onClick={() => onChange(preset)}
              className={`min-h-8 rounded-[2px] border px-3 py-1 text-xs font-medium tabular-nums transition-colors ${
                selected
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)] text-[var(--accent)] shadow-xs'
                  : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {preset === 0
                ? t('settings:seating.seatPresetZero')
                : t('settings:seating.seatPresetN', { count: preset })}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function DefaultPlayerNamingBlock({
  settings,
  onUpdate,
}: {
  settings: AppSettings
  onUpdate: (patch: Partial<AppSettings>) => void
}) {
  const { locale, t } = useLocale()
  const format = getPlayerNameFormatConfig(settings)

  return (
    <div className="p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-sm font-medium text-[var(--ink)]">
          {t('settings:seating.nameFormatTitle')}
        </h4>
        <span
          data-testid="setting-name-preview"
          className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1 text-xs text-[var(--crystal)]"
        >
          {t('settings:seating.namePreview', {
            names: previewPlayerNames(format, 3, locale).join(
              locale === 'en' ? ', ' : '、',
            ),
          })}
        </span>
      </div>

      <div
        role="radiogroup"
        aria-label={t('settings:seating.nameFormatAria')}
        className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4"
      >
        {PLAYER_NAME_TEMPLATE_VALUES.map((tpl) => {
          const selected = settings.defaultPlayerNameTemplate === tpl
          return (
            <button
              key={tpl}
              type="button"
              role="radio"
              aria-checked={selected}
              data-testid={`setting-name-template-${tpl}`}
              onClick={() =>
                onUpdate({ defaultPlayerNameTemplate: tpl })
              }
              className={`rounded-[2px] border px-3 py-2 text-left transition-colors ${
                selected
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)] shadow-xs'
                  : 'border-[var(--line)] bg-[var(--bg-panel)]/70 hover:bg-[var(--bg-elevated)]/60'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-xs font-semibold text-[var(--ink)]">
                  {t(`settings:seating.templates.${tpl}.label`)}
                </span>
                {selected ? (
                  <span className="size-1.5 rotate-45 bg-[var(--accent)]" />
                ) : null}
              </div>
              <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
                {t(`settings:seating.templates.${tpl}.sample`)}
              </p>
            </button>
          )
        })}
      </div>

      {settings.defaultPlayerNameTemplate === 'custom' && (
        <div className="mt-3 grid gap-2.5 sm:grid-cols-2">
          <label className="block text-xs text-[var(--ink-muted)]">
            {t('settings:seating.prefixLabel')}
            <input
              type="text"
              maxLength={MAX_PLAYER_NAME_AFFIX_LENGTH}
              data-testid="setting-name-prefix"
              placeholder={t('settings:seating.prefixPlaceholder')}
              value={settings.defaultPlayerNamePrefix}
              onChange={(e) =>
                onUpdate({
                  defaultPlayerNamePrefix: e.target.value.slice(
                    0,
                    MAX_PLAYER_NAME_AFFIX_LENGTH,
                  ),
                })
              }
              className="mt-1 min-h-9 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-sm text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
            />
          </label>
          <label className="block text-xs text-[var(--ink-muted)]">
            {t('settings:seating.suffixLabel')}
            <input
              type="text"
              maxLength={MAX_PLAYER_NAME_AFFIX_LENGTH}
              data-testid="setting-name-suffix"
              placeholder={t('settings:seating.suffixPlaceholder')}
              value={settings.defaultPlayerNameSuffix}
              onChange={(e) =>
                onUpdate({
                  defaultPlayerNameSuffix: e.target.value.slice(
                    0,
                    MAX_PLAYER_NAME_AFFIX_LENGTH,
                  ),
                })
              }
              className="mt-1 min-h-9 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-sm text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
            />
          </label>
        </div>
      )}
    </div>
  )
}

function InitialPhaseBlock({
  initialPhaseMode,
  onChange,
}: {
  initialPhaseMode: InitialPhaseMode
  onChange: (mode: InitialPhaseMode) => void
}) {
  const { t } = useLocale()
  return (
    <div className="p-4">
      <h4 className="text-sm font-medium text-[var(--ink)]">
        {t('settings:seating.initialPhaseTitle')}
      </h4>
      <div
        role="radiogroup"
        aria-label={t('settings:seating.initialPhaseAria')}
        className="mt-3 grid gap-2.5 sm:grid-cols-3"
      >
        {INITIAL_PHASE_VALUES.map((val) => {
          const selected = initialPhaseMode === val
          return (
            <button
              key={val}
              type="button"
              role="radio"
              aria-checked={selected}
              data-testid={`setting-initial-phase-${val}`}
              onClick={() => onChange(val)}
              className={`rounded-[2px] border px-3.5 py-2.5 text-left transition-colors ${
                selected
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)] shadow-xs'
                  : 'border-[var(--line)] bg-[var(--bg-panel)]/70 hover:bg-[var(--bg-elevated)]/60'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-[var(--ink)]">
                  {t(`settings:seating.phases.${val}.label`)}
                </span>
                {selected ? (
                  <span className="size-1.5 rotate-45 bg-[var(--accent)]" />
                ) : null}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]">
                {t(`settings:seating.phases.${val}.desc`)}
              </p>
            </button>
          )
        })}
      </div>
    </div>
  )
}

export function SeatingDefaultsPanel({
  settings,
  onUpdate,
}: {
  settings: AppSettings
  onUpdate: (patch: Partial<AppSettings>) => void
}) {
  const { t } = useLocale()
  return (
    <SettingsSectionFrame
      id="seating-defaults"
      testId="settings-seating-section"
      headingId="settings-seating-heading"
      title={t('settings:seating.title')}
    >
      <div className="mt-4 divide-y divide-[var(--line)]/70 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/45">
        <DefaultSeatCountBlock
          defaultSeatCount={settings.defaultSeatCount}
          onChange={(defaultSeatCount) => onUpdate({ defaultSeatCount })}
        />
        <DefaultPlayerNamingBlock settings={settings} onUpdate={onUpdate} />
        <InitialPhaseBlock
          initialPhaseMode={settings.initialPhaseMode}
          onChange={(initialPhaseMode) => onUpdate({ initialPhaseMode })}
        />
      </div>
    </SettingsSectionFrame>
  )
}
