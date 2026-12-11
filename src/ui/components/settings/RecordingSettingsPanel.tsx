import type { AppSettings } from '../../lib/appSettings'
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
  return (
    <SettingsSectionFrame
      headingId="settings-recording-heading"
      title="记录录入"
      headerAction={
        <button
          type="button"
          onClick={onReset}
          className="btn-ghost min-h-9 px-3 py-1.5 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
        >
          恢复默认
        </button>
      }
    >
      <div className="mt-4 divide-y divide-[var(--line)]/70 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/45">
        <SettingSwitchRow
          id="setting-auto-commit-record"
          title="关闭弹窗时自动写入"
          description="有内容时关闭不丢失"
          checked={settings.autoCommitRecordOnClose}
          srLabel="切换关闭添加记录时自动写入记录"
          onToggle={() =>
            onUpdate({
              autoCommitRecordOnClose: !settings.autoCommitRecordOnClose,
            })
          }
        />
        <SettingSwitchRow
          id="setting-night-guided-advance"
          title="夜序写完自动跳下一位"
          checked={settings.nightGuidedAutoAdvance}
          srLabel="切换夜序顺位写完自动跳下一位"
          onToggle={() =>
            onUpdate({
              nightGuidedAutoAdvance: !settings.nightGuidedAutoAdvance,
            })
          }
        />
        <SettingSwitchRow
          id="setting-quick-pick-digits"
          title="弹窗数字键 1–9 速选"
          checked={settings.enableQuickPickDigits}
          srLabel="切换桌面弹窗数字键 1–9 速选"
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
