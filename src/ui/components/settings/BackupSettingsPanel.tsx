import { useRef } from 'react'
import type { MatchImportConflictMode } from '@/lib/matchBackup'
import { useCloudSync } from '../../hooks/useCloudSync'
import { useLocale } from '../../hooks/useLocale'
import { SettingsSectionFrame } from './SettingsPrimitives'

export function BackupSettingsPanel({
  matchCount,
  aliasCount,
  customScriptCount,
  customAwardCount,
  backupBusy,
  importMode,
  mergePrefs,
  backupStatus,
  backupError,
  onExportBackup,
  onImportModeChange,
  onMergePrefsChange,
  onImportFile,
}: {
  matchCount: number | null
  aliasCount: number
  customScriptCount: number
  customAwardCount: number
  backupBusy: boolean
  importMode: MatchImportConflictMode
  mergePrefs: boolean
  backupStatus: string | null
  backupError: string | null
  onExportBackup: () => void
  onImportModeChange: (mode: MatchImportConflictMode) => void
  onMergePrefsChange: (checked: boolean) => void
  onImportFile: (file: File) => void
}) {
  const { t } = useLocale()
  const sync = useCloudSync()
  const importInputRef = useRef<HTMLInputElement | null>(null)

  return (
    <SettingsSectionFrame
      headingId="settings-backup-heading"
      title={t('settings:backup.title')}
      description={t('settings:backup.description')}
      headerAction={
        <button
          type="button"
          disabled={backupBusy}
          data-testid="backup-export-btn"
          onClick={onExportBackup}
          className="btn-primary min-h-10 shrink-0 px-4 py-2 text-xs"
        >
          {backupBusy ? t('settings:backup.busy') : t('settings:backup.exportBtn')}
        </button>
      }
    >
      {sync.syncEnabled ? (
        <div
          data-testid="settings-cloud-sync-card"
          className="mb-4 rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-panel)] p-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-semibold text-[var(--ink)]">
                {t('settings:backup.cloudTitle')}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--ink-muted)] tabular-nums">
                {t(`common:sync.status.${sync.status}` as 'common:sync.status.synced')}
                {sync.usage
                  ? ` · ${t('settings:backup.cloudUsage', {
                      matches: sync.usage.usedMatches,
                      quotaMatches: sync.usage.quotaMatches,
                      scripts: sync.usage.usedScripts,
                      quotaScripts: sync.usage.quotaScripts,
                    })}`
                  : ''}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={sync.status === 'syncing'}
                onClick={() => void sync.triggerSyncNow()}
                className="btn-secondary px-3 py-1.5 text-xs"
              >
                {t('common:sync.syncNowBtn')}
              </button>
              <button
                type="button"
                onClick={() => sync.setTrashModalOpen(true)}
                className="btn-secondary px-3 py-1.5 text-xs"
              >
                {t('common:sync.trashBtn', { count: sync.trashCount })}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      <p
        data-testid="backup-summary-count"
        className="mt-2 inline-flex items-center gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] tabular-nums"
      >
        {t('settings:backup.summaryCount', {
          matches: matchCount ?? '…',
          scripts: customScriptCount,
          awards: customAwardCount,
          aliases: aliasCount,
        })}
      </p>

      <div className="mt-4 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/45 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs text-[var(--ink)]">
              <span>{t('settings:backup.conflictLabel')}</span>
              <select
                data-testid="backup-import-mode"
                value={importMode}
                onChange={(e) =>
                  onImportModeChange(e.target.value as MatchImportConflictMode)
                }
                className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              >
                <option value="skip">{t('settings:backup.modeSkip')}</option>
                <option value="overwrite">{t('settings:backup.modeOverwrite')}</option>
              </select>
            </label>

            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--ink)]">
              <input
                type="checkbox"
                data-testid="backup-merge-prefs"
                checked={mergePrefs}
                onChange={(e) => onMergePrefsChange(e.target.checked)}
              />
              {t('settings:backup.mergePrefs')}
            </label>
          </div>

          <div>
            <button
              type="button"
              disabled={backupBusy}
              data-testid="backup-import-btn"
              onClick={() => importInputRef.current?.click()}
              className="btn-secondary min-h-9 px-3.5 py-1.5 text-xs"
            >
              {t('settings:backup.importBtn')}
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              data-testid="backup-import-input"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (file) onImportFile(file)
              }}
            />
          </div>
        </div>

        {backupStatus ? (
          <p
            data-testid="backup-status-msg"
            className="mt-3 rounded-[2px] border border-[#166534]/30 bg-[#EAF4ED] px-3 py-2 text-xs text-[#166534]"
          >
            {backupStatus}
          </p>
        ) : null}

        {backupError ? (
          <p
            data-testid="backup-error-msg"
            className="mt-3 rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]"
          >
            {backupError}
          </p>
        ) : null}
      </div>
    </SettingsSectionFrame>
  )
}
