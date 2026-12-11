import {
  DEFAULT_LOG_SHORTCUTS,
  formatShortcutLabel,
  LOG_SHORTCUT_META,
  type LogShortcutActionId,
  type ShortcutConflict,
} from '../../lib/logShortcuts'
import type { AppSettings } from '../../lib/appSettings'
import { SettingsSectionFrame } from './SettingsPrimitives'

export function ShortcutsSettingsPanel({
  settings,
  isMac,
  shortcutConflicts,
  conflictedActionIds,
  capturingActionId,
  onSetCapturing,
  onUpdate,
}: {
  settings: AppSettings
  isMac: boolean
  shortcutConflicts: readonly ShortcutConflict[]
  conflictedActionIds: ReadonlySet<LogShortcutActionId>
  capturingActionId: LogShortcutActionId | null
  onSetCapturing: (id: LogShortcutActionId | null) => void
  onUpdate: (patch: Partial<AppSettings>) => void
}) {
  return (
    <SettingsSectionFrame
      testId="settings-shortcuts-section"
      headingId="settings-shortcuts-heading"
      title="桌面端日志快捷键"
      description="点击任意键位按钮后直接按下想要绑定的组合键（Esc 取消，点「清除」可停用）；焦点在输入框或中文输入法组字期间自动避让。"
      headerAction={
        <button
          type="button"
          data-testid="shortcuts-reset-btn"
          onClick={() => {
            onSetCapturing(null)
            onUpdate({ shortcuts: { ...DEFAULT_LOG_SHORTCUTS } })
          }}
          className="btn-ghost min-h-9 px-3 py-1.5 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
        >
          恢复默认快捷键
        </button>
      }
    >
      {shortcutConflicts.length > 0 && (
        <div
          data-testid="shortcuts-conflict-alert"
          className="mt-3 rounded-[2px] border border-[#B45309]/45 bg-[#FEF3C7]/70 px-3 py-2 text-xs text-[#92400E]"
        >
          检测到同作用域键位冲突（
          {shortcutConflicts
            .map((c) => formatShortcutLabel(c.combo, isMac))
            .join('、')}
          ），建议修改或清除其中一项，避免按键触发不明确。
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {(
          [
            ['page', '日志页全局快捷键'],
            ['composer', '录单弹窗内快捷键'],
          ] as const
        ).map(([scope, groupTitle]) => (
          <div
            key={scope}
            className="overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/45"
          >
            <div className="border-b border-[var(--line)]/70 bg-[var(--bg-elevated)]/70 px-3.5 py-2 text-xs font-semibold text-[var(--ink)]">
              {groupTitle}
            </div>
            <ul className="divide-y divide-[var(--line)]/60">
              {LOG_SHORTCUT_META.filter((item) => item.scope === scope).map(
                (item) => {
                  const isCapturing = capturingActionId === item.id
                  const hasConflict = conflictedActionIds.has(item.id)
                  const currentCombo = settings.shortcuts[item.id]
                  return (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-[var(--ink)]">
                          {item.label}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                          {item.description}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          data-testid={`shortcut-capture-${item.id}`}
                          onClick={() =>
                            onSetCapturing(isCapturing ? null : item.id)
                          }
                          className={`min-h-8 min-w-[5.25rem] rounded-[2px] border px-2.5 py-1 font-mono text-xs transition-colors ${
                            isCapturing
                              ? 'border-[var(--accent)] bg-[var(--accent)]/10 font-semibold text-[var(--accent)]'
                              : hasConflict
                                ? 'border-[#B45309] bg-[#FEF3C7]/70 text-[#92400E]'
                                : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink)] hover:border-[var(--brass)]'
                          }`}
                        >
                          {isCapturing
                            ? '请按键…'
                            : formatShortcutLabel(currentCombo, isMac)}
                        </button>
                        {currentCombo ? (
                          <button
                            type="button"
                            data-testid={`shortcut-clear-${item.id}`}
                            aria-label={`清除「${item.label}」快捷键`}
                            onClick={() => {
                              onSetCapturing(null)
                              onUpdate({
                                shortcuts: {
                                  ...settings.shortcuts,
                                  [item.id]: '',
                                },
                              })
                            }}
                            className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-1 text-[11px] text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
                          >
                            清除
                          </button>
                        ) : null}
                      </div>
                    </li>
                  )
                },
              )}
            </ul>
          </div>
        ))}
      </div>
    </SettingsSectionFrame>
  )
}
