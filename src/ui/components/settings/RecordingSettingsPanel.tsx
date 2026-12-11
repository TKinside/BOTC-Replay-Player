import type { AppSettings } from '../../lib/appSettings'
import { useLocale } from '../../hooks/useLocale'
import {
  SettingSwitchRow,
  SettingsSectionFrame,
} from './SettingsPrimitives'

export function RecordingSettingsPanel({
  settings,
  onUpdate,
  onReset,
}: {
  settings: AppSettings
  onUpdate: (patch: Partial<AppSettings>) => void
  onReset: () => void
}) {
  const { t } = useLocale()
  return (
    <SettingsSectionFrame
      headingId="settings-recording-heading"
      title={t('settings:recording.title')}
      headerAction={
        <button
          type="button"
          onClick={onReset}
          className="btn-ghost min-h-9 px-3 py-1.5 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
        >
          {t('settings:recording.resetDefault')}
        </button>
      }
    >
      <div className="mt-4 divide-y divide-[var(--line)]/70 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/45">
        <SettingSwitchRow
          id="setting-auto-commit-record"
          title={t('settings:recording.autoCommitTitle')}
          description={t('settings:recording.autoCommitDesc')}
          checked={settings.autoCommitRecordOnClose}
          srLabel={t('settings:recording.autoCommitSr')}
          onToggle={() =>
            onUpdate({
              autoCommitRecordOnClose: !settings.autoCommitRecordOnClose,
            })
          }
        />
        <SettingSwitchRow
          id="setting-night-guided-advance"
          title={t('settings:recording.nightAdvanceTitle')}
          checked={settings.nightGuidedAutoAdvance}
          srLabel={t('settings:recording.nightAdvanceSr')}
          onToggle={() =>
            onUpdate({
              nightGuidedAutoAdvance: !settings.nightGuidedAutoAdvance,
            })
          }
        />
        <SettingSwitchRow
          id="setting-quick-pick-digits"
          title={t('settings:recording.quickPickTitle')}
          checked={settings.enableQuickPickDigits}
          srLabel={t('settings:recording.quickPickSr')}
          onToggle={() =>
            onUpdate({
              enableQuickPickDigits: !settings.enableQuickPickDigits,
            })
          }
        />
      </div>
    </SettingsSectionFrame>
  )
}
