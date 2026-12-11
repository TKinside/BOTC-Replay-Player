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
      title="记录录入体验"
      description="控制添加行动记录时的窗口交互与自动保存行为"
      headerAction={
        <button
          type="button"
          onClick={onReset}
          className="btn-ghost min-h-9 px-3 py-1.5 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
        >
          恢复默认设置
        </button>
      }
    >
      <div className="mt-4 divide-y divide-[var(--line)]/70 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/45">
        <SettingSwitchRow
          id="setting-auto-commit-record"
          title="关闭「添加记录」时自动写入记录"
          description="开启后，在「添加记录」窗口中填写或选好内容后（例如玩家 A 选择玩家 B），即使未点击「写入记录」而直接点击右上角「关闭」或窗口外部，也会自动将当前记录写入日志，防止误触退出导致记录丢失。"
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
          title="夜序顺位写完自动跳下一位"
          description="从夜晚顺位条或「下一位待唤醒」进入夜序连录后，每次点击「写入记录」自动无缝切换至下一位未记录且存活的玩家，像清单一样一路录完整个夜晚。"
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
          title="桌面弹窗数字键 1–9 速选"
          description="开启后，在电脑端打开「添加记录」弹窗时（未聚焦输入框），可直接按数字键 1–9 快速点选对应的动作、选项或座位网格项。"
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
