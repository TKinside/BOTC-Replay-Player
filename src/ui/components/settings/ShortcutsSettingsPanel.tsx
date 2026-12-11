import { useLocale } from '../../hooks/useLocale'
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
  const { locale, t } = useLocale()
  return (
    <SettingsSectionFrame
      testId="settings-shortcuts-section"
      headingId="settings-shortcuts-heading"
      title={t('settings:shortcuts.title')}
      description={t('settings:shortcuts.description')}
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
          {t('settings:shortcuts.resetDefault')}
        </button>
      }
    >
      {shortcutConflicts.length > 0 && (
        <div
          data-testid="shortcuts-conflict-alert"
          className="mt-3 rounded-[2px] border border-[#B45309]/45 bg-[#FEF3C7]/70 px-3 py-2 text-xs text-[#92400E]"
        >
          {t('settings:shortcuts.conflictAlert', {
            combos: shortcutConflicts
              .map((c) => formatShortcutLabel(c.combo, isMac))
              .join(locale === 'en' ? ', ' : '、'),
          })}
        </div>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {(
          [
            ['page', t('settings:shortcuts.scopePage')],
            ['composer', t('settings:shortcuts.scopeComposer')],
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
                  const itemLabel = t(`settings:shortcuts.items.${item.id}.label`)
                  const itemDesc = t(`settings:shortcuts.items.${item.id}.description`)
                  return (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-[var(--ink)]">
                          {itemLabel}
                        </p>
                        <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
                          {itemDesc}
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
                            ? t('settings:shortcuts.pressKey')
                            : formatShortcutLabel(currentCombo, isMac)}
                        </button>
                        {currentCombo ? (
                          <button
                            type="button"
                            data-testid={`shortcut-clear-${item.id}`}
                            aria-label={t('settings:shortcuts.clearAria', {
                              label: itemLabel,
                            })}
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
                            {t('settings:shortcuts.clear')}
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
