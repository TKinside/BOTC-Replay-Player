import { LayoutGroup, motion } from 'motion/react'
import { setAppLocaleAsync, SUPPORTED_LOCALES } from '@/i18n'
import { useLocale } from '../../hooks/useLocale'
import type { AppSettings } from '../../lib/appSettings'
import {
  MOTION_LEVELS,
  MOTION_SPRINGS,
  motionSpring,
  type MotionLevel,
} from '../../lib/motionPrefs'
import { requestOpeningPlayback } from '../../lib/openingIntro'
import {
  SettingSwitchRow,
  SettingsSectionFrame,
} from './SettingsPrimitives'

export function MotionSettingsPanel({
  settings,
  effectiveMotionLevel,
  prefersReducedMotion,
  onUpdate,
}: {
  settings: AppSettings
  effectiveMotionLevel: MotionLevel
  prefersReducedMotion: boolean
  onUpdate: (patch: Partial<AppSettings>) => void
}) {
  const { locale, t } = useLocale()
  const motionOn = effectiveMotionLevel !== 'off'

  return (
    <SettingsSectionFrame
      testId="settings-motion-section"
      headingId="settings-motion-heading"
      title={t('settings:motion.title')}
      description={t('settings:motion.description')}
    >
      <div className="mt-4 flex flex-col justify-between gap-3 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/45 p-4 sm:flex-row sm:items-center">
        <div className="min-w-0">
          <h4 className="text-sm font-medium text-[var(--ink)]">
            {t('settings:motion.languageTitle')}
          </h4>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            {t('settings:motion.languageDesc')}
          </p>
        </div>
        <LayoutGroup id="settings-locale-selector">
          <div
            role="radiogroup"
            aria-label={t('common:locale.ariaLabel')}
            className="inline-flex shrink-0 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5"
          >
            {SUPPORTED_LOCALES.map((loc) => {
              const active = locale === loc
              return (
                <button
                  key={loc}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  data-testid={`setting-locale-${loc}`}
                  onClick={() => {
                    void setAppLocaleAsync(loc)
                  }}
                  className={`relative min-h-8 rounded-[2px] px-3 py-1 text-xs transition-colors touch-manipulation ${
                    active
                      ? 'font-medium text-[var(--accent)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="settings-locale-pill"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)] bg-[var(--bg-elevated)] shadow-xs"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                    />
                  ) : null}
                  <span className="relative z-10">
                    {loc === 'zh-CN'
                      ? t('common:locale.zhFull')
                      : t('common:locale.enFull')}
                  </span>
                </button>
              )
            })}
          </div>
        </LayoutGroup>
      </div>

      <LayoutGroup id="settings-motion-level">
        <div
          role="radiogroup"
          aria-label={t('settings:motion.levelAria')}
          className="mt-4 inline-flex rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/50 p-0.5"
        >
          {MOTION_LEVELS.map((level) => {
            const active = settings.motionLevel === level
            return (
              <button
                key={level}
                type="button"
                role="radio"
                aria-checked={active}
                data-testid={`setting-motion-${level}`}
                onClick={() => onUpdate({ motionLevel: level })}
                className={`relative min-h-9 rounded-[2px] px-4 py-1.5 text-sm transition-colors touch-manipulation ${
                  active
                    ? 'font-medium text-[var(--accent)]'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {active ? (
                  <motion.span
                    layoutId="settings-motion-level-pill"
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)] bg-[var(--bg-elevated)] shadow-xs"
                    transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                  />
                ) : null}
                <span className="relative z-10">
                  {t(`settings:motion.levels.${level}`)}
                </span>
              </button>
            )
          })}
        </div>
      </LayoutGroup>

      {prefersReducedMotion && (
        <p
          data-testid="setting-motion-os-reduced"
          className="mt-2 text-xs text-[var(--accent-soft)]"
        >
          {t('settings:motion.osReducedNotice')}
        </p>
      )}

      <div className="mt-4 divide-y divide-[var(--line)]/70 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/45">
        <SettingSwitchRow
          id="setting-opening-animation"
          title={t('settings:motion.openingTitle')}
          description={t('settings:motion.openingDesc')}
          checked={settings.openingAnimationEnabled}
          srLabel={t('settings:motion.openingSr')}
          onToggle={() =>
            onUpdate({
              openingAnimationEnabled: !settings.openingAnimationEnabled,
            })
          }
        />
        <div className="flex flex-col justify-between gap-3 p-4 sm:flex-row sm:items-center">
          <p className="min-w-0 text-sm font-medium text-[var(--ink)]">
            {t('settings:motion.openingPreviewTitle')}
          </p>
          <button
            type="button"
            data-testid="setting-opening-preview"
            disabled={effectiveMotionLevel === 'off'}
            onClick={() => requestOpeningPlayback()}
            className="btn-secondary min-h-9 shrink-0 self-end px-4 py-1.5 text-xs disabled:cursor-not-allowed disabled:opacity-50 sm:self-center"
          >
            {t('settings:motion.openingPreviewBtn')}
          </button>
        </div>
      </div>
    </SettingsSectionFrame>
  )
}
