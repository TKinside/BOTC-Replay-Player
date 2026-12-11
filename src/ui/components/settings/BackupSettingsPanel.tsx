import { useRef } from 'react'
import type { MatchImportConflictMode } from '@/lib/matchBackup'
import { SettingsSectionFrame } from './SettingsPrimitives'

export function BackupSettingsPanel({
  matchCount,
  aliasCount,
  customScriptCount,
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
  const importInputRef = useRef<HTMLInputElement | null>(null)

  return (
    <SettingsSectionFrame
      headingId="settings-backup-heading"
      title="本地数据与备份管理"
      description="对局记录存放在当前域名的浏览器 IndexedDB 中。更换访问域名（如从 vercel.app 迁移至新域名）或切换设备时，可导出 JSON 备份并在新地址一键恢复。"
      headerAction={
        <button
          type="button"
          disabled={backupBusy}
          data-testid="backup-export-btn"
          onClick={onExportBackup}
          className="btn-primary min-h-10 shrink-0 px-4 py-2 text-xs"
        >
          {backupBusy ? '处理中…' : '导出全部本地备份 (.json)'}
        </button>
      }
    >
      <p
        data-testid="backup-summary-count"
        className="mt-2 inline-flex items-center gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] tabular-nums"
      >
        当前本地保存 {matchCount ?? '…'} 场对局 · {customScriptCount} 套自定义剧本 · {aliasCount} 条玩家别名规则
      </p>

      <div className="mt-4 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/45 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-1.5 text-xs text-[var(--ink)]">
              <span>冲突策略：</span>
              <select
                data-testid="backup-import-mode"
                value={importMode}
                onChange={(e) =>
                  onImportModeChange(e.target.value as MatchImportConflictMode)
                }
                className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              >
                <option value="skip">跳过同 ID 已存在对局（推荐）</option>
                <option value="overwrite">覆盖同 ID 对局</option>
              </select>
            </label>

            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-[var(--ink)]">
              <input
                type="checkbox"
                data-testid="backup-merge-prefs"
                checked={mergePrefs}
                onChange={(e) => onMergePrefsChange(e.target.checked)}
              />
              同时合并玩家别名与偏好设置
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
              选择备份文件导入…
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
