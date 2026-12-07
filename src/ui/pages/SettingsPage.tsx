import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { getMatchService } from '@/application'
import {
  buildBackupPayload,
  formatBackupFilename,
  parseBackupPayload,
  serializeBackupPayload,
  type MatchImportConflictMode,
} from '@/lib/matchBackup'
import { useAppSettings } from '../hooks/useAppSettings'
import {
  loadPlayerAliases,
  savePlayerAliases,
  sanitizeAliasMap,
} from '../lib/playerAliasStorage'
import {
  ClocktowerArcWatermark,
  StarDiamondDivider,
  TarotCornerBrackets,
} from '../components/GrimoireOrnaments'

const PLACEHOLDER_SECTIONS = [
  {
    id: 'seating-defaults',
    title: '圆桌与阶段偏好',
    description:
      '后续可配置默认座次人数、阶段命名格式以及快速建局偏好。',
  },
  {
    id: 'export-display',
    title: '日志预览与导出样式',
    description:
      '后续可配置长图导出尺寸、水印显示以及日志文案展示风格。',
  },
] as const

/** Top-level application settings page (`/settings`). */
export function SettingsPage() {
  const { settings, updateSettings, resetSettings } = useAppSettings()
  const importInputRef = useRef<HTMLInputElement | null>(null)
  const [matchCount, setMatchCount] = useState<number | null>(null)
  const [aliasCount, setAliasCount] = useState<number>(() =>
    Object.keys(loadPlayerAliases()).length,
  )
  const [importMode, setImportMode] = useState<MatchImportConflictMode>('skip')
  const [mergePrefs, setMergePrefs] = useState(true)
  const [backupBusy, setBackupBusy] = useState(false)
  const [backupStatus, setBackupStatus] = useState<string | null>(null)
  const [backupError, setBackupError] = useState<string | null>(null)

  const refreshCounts = useCallback(async () => {
    try {
      const list = await getMatchService().list()
      setMatchCount(list.length)
      setAliasCount(Object.keys(loadPlayerAliases()).length)
    } catch {
      // Keep nullable fallback on read error
    }
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      try {
        const list = await getMatchService().list()
        if (!cancelled) {
          setMatchCount(list.length)
          setAliasCount(Object.keys(loadPlayerAliases()).length)
        }
      } catch {
        // Keep nullable fallback on read error
      }
    })()
    return () => {
      cancelled = true
    }
  }, [])

  async function handleExportBackup() {
    setBackupBusy(true)
    setBackupError(null)
    setBackupStatus(null)
    try {
      const matches = await getMatchService().list()
      const playerAliases = loadPlayerAliases()
      const payload = buildBackupPayload({
        matches,
        playerAliases,
        appSettings: settings,
      })
      const jsonText = serializeBackupPayload(payload)
      const blob = new Blob([jsonText], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      try {
        const a = document.createElement('a')
        a.href = url
        a.download = formatBackupFilename()
        document.body.appendChild(a)
        a.click()
        document.body.removeChild(a)
      } finally {
        URL.revokeObjectURL(url)
      }
      setMatchCount(matches.length)
      setAliasCount(Object.keys(playerAliases).length)
      setBackupStatus(`已导出 ${matches.length} 场对局与 ${Object.keys(playerAliases).length} 条别名规则。`)
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : '导出备份失败')
    } finally {
      setBackupBusy(false)
    }
  }

  async function handleImportFile(file: File) {
    setBackupBusy(true)
    setBackupError(null)
    setBackupStatus(null)
    try {
      const rawText = await file.text()
      const parsed = parseBackupPayload(rawText)
      if (!parsed.ok) {
        setBackupError(parsed.error)
        return
      }
      const result = await getMatchService().importMatches(
        parsed.value.matches,
        importMode,
      )
      let aliasAdded = 0
      if (mergePrefs) {
        if (parsed.value.playerAliases) {
          const currentAliases = loadPlayerAliases()
          const merged = sanitizeAliasMap({
            ...currentAliases,
            ...parsed.value.playerAliases,
          })
          savePlayerAliases(merged)
          aliasAdded = Object.keys(parsed.value.playerAliases).length
        }
        if (
          parsed.value.appSettings &&
          typeof parsed.value.appSettings.autoCommitRecordOnClose === 'boolean'
        ) {
          updateSettings({
            autoCommitRecordOnClose:
              parsed.value.appSettings.autoCommitRecordOnClose,
          })
        }
      }
      await refreshCounts()
      const parts = [
        `新增 ${result.addedCount} 局`,
        `覆盖 ${result.overwrittenCount} 局`,
        `跳过 ${result.skippedCount} 局`,
      ]
      if (mergePrefs && aliasAdded > 0) {
        parts.push(`合并 ${aliasAdded} 条别名`)
      }
      setBackupStatus(`导入完成：${parts.join('，')}。`)
    } catch (err) {
      setBackupError(err instanceof Error ? err.message : '导入备份失败')
    } finally {
      setBackupBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <section className="relative flex flex-col justify-between gap-4 overflow-hidden pt-1 sm:flex-row sm:items-end">
        <ClocktowerArcWatermark className="pointer-events-none absolute -top-3 right-6 hidden size-36 sm:block" />
        <div className="relative z-10 min-w-0">
          <p className="font-manuscript text-xs tracking-[0.08em] text-[var(--brass)]">
            个人偏好 · 本地持久化保存
          </p>
          <h2 className="heading-page mt-1">设置</h2>
          <p className="mt-1 text-sm text-[var(--ink-muted)]">
            自定义复盘录入交互与通用偏好，所有设置自动保存在本地浏览器中，刷新网页不会丢失。
          </p>
        </div>

        <Link
          to="/"
          className="btn-secondary relative z-10 min-h-10 shrink-0 px-4 py-2 text-xs"
        >
          ← 返回对局列表
        </Link>
      </section>

      <StarDiamondDivider />

      <section
        aria-labelledby="settings-recording-heading"
        className="grimoire-card relative p-5 sm:p-6"
      >
        <TarotCornerBrackets />
        <div className="relative z-10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 id="settings-recording-heading" className="heading-section">
                记录录入体验
              </h3>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                控制添加行动记录时的窗口交互与自动保存行为
              </p>
            </div>
            <button
              type="button"
              onClick={() => resetSettings()}
              className="btn-ghost min-h-9 px-3 py-1.5 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              恢复默认设置
            </button>
          </div>

          <div className="mt-4 divide-y divide-[var(--line)]/70 rounded-lg border border-[var(--line)] bg-[var(--bg-deep)]/50">
            <div className="flex flex-col justify-between gap-4 p-4 sm:flex-row sm:items-center">
              <div className="min-w-0">
                <label
                  htmlFor="setting-auto-commit-record"
                  className="block text-sm font-medium text-[var(--ink)]"
                >
                  关闭「添加记录」时自动写入记录
                </label>
                <p
                  id="setting-auto-commit-record-desc"
                  className="mt-1 text-xs leading-relaxed text-[var(--ink-muted)]"
                >
                  开启后，在「添加记录」窗口中填写或选好内容后（例如玩家 A 选择玩家 B），即使未点击「写入记录」而直接点击右上角「关闭」或窗口外部，也会自动将当前记录写入日志，防止误触退出导致记录丢失。
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-2.5 self-end sm:self-center">
                <span className="text-xs font-medium text-[var(--ink-muted)]">
                  {settings.autoCommitRecordOnClose ? '已开启' : '已关闭'}
                </span>
                <button
                  id="setting-auto-commit-record"
                  type="button"
                  role="switch"
                  aria-checked={settings.autoCommitRecordOnClose}
                  aria-describedby="setting-auto-commit-record-desc"
                  onClick={() =>
                    updateSettings({
                      autoCommitRecordOnClose: !settings.autoCommitRecordOnClose,
                    })
                  }
                  className={`relative inline-flex h-7 w-12 shrink-0 cursor-pointer items-center rounded-full border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] ${
                    settings.autoCommitRecordOnClose
                      ? 'border-[var(--accent)] bg-[var(--accent)]'
                      : 'border-[var(--line)] bg-[var(--bg-panel)]'
                  }`}
                >
                  <span className="sr-only">
                    切换关闭添加记录时自动写入记录
                  </span>
                  <span
                    aria-hidden="true"
                    className={`pointer-events-none inline-block size-5 rounded-full bg-[var(--bg-elevated)] shadow-xs transition-transform ${
                      settings.autoCommitRecordOnClose
                        ? 'translate-x-6'
                        : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section
        aria-labelledby="settings-backup-heading"
        className="grimoire-card relative p-5 sm:p-6"
      >
        <TarotCornerBrackets />
        <div className="relative z-10">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 id="settings-backup-heading" className="heading-section">
                本地数据与备份管理
              </h3>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                对局记录存放在当前域名的浏览器 IndexedDB 中。更换访问域名（如从 vercel.app 迁移至新域名）或切换设备时，可导出 JSON 备份并在新地址一键恢复。
              </p>
              <p
                data-testid="backup-summary-count"
                className="mt-1.5 text-xs font-medium text-[var(--ink)]"
              >
                当前本地保存 {matchCount ?? '…'} 场对局 · {aliasCount} 条玩家别名规则
              </p>
            </div>

            <button
              type="button"
              disabled={backupBusy}
              data-testid="backup-export-btn"
              onClick={() => void handleExportBackup()}
              className="btn-primary min-h-10 shrink-0 px-4 py-2 text-xs"
            >
              {backupBusy ? '处理中…' : '导出全部本地备份 (.json)'}
            </button>
          </div>

          <div className="mt-4 rounded-lg border border-[var(--line)] bg-[var(--bg-deep)]/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex items-center gap-1.5 text-xs text-[var(--ink)]">
                  <span>冲突策略：</span>
                  <select
                    data-testid="backup-import-mode"
                    value={importMode}
                    onChange={(e) =>
                      setImportMode(e.target.value as MatchImportConflictMode)
                    }
                    className="rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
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
                    onChange={(e) => setMergePrefs(e.target.checked)}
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
                    if (file) {
                      void handleImportFile(file)
                    }
                  }}
                />
              </div>
            </div>

            {backupStatus ? (
              <p
                data-testid="backup-status-msg"
                className="mt-3 rounded border border-[#166534]/30 bg-[#EAF4ED] px-3 py-2 text-xs text-[#166534]"
              >
                {backupStatus}
              </p>
            ) : null}

            {backupError ? (
              <p
                data-testid="backup-error-msg"
                className="mt-3 rounded border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]"
              >
                {backupError}
              </p>
            ) : null}
          </div>
        </div>
      </section>

      <section
        aria-labelledby="settings-placeholder-heading"
        className="grimoire-card relative p-5 sm:p-6"
      >
        <TarotCornerBrackets />
        <div className="relative z-10">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h3 id="settings-placeholder-heading" className="heading-section">
                更多设置
              </h3>
              <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                以下分组暂作占位，后续可根据实际复盘需要继续扩展
              </p>
            </div>
            <span className="font-manuscript text-[11px] tracking-[0.08em] text-[var(--brass)]">
              预留扩展区
            </span>
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            {PLACEHOLDER_SECTIONS.map((item) => (
              <div
                key={item.id}
                className="flex flex-col justify-between rounded-lg border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/35 p-4"
              >
                <div>
                  <h4 className="heading-card text-sm">{item.title}</h4>
                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-muted)]">
                    {item.description}
                  </p>
                </div>
                <p className="mt-3 text-[11px] text-[var(--ink-muted)]/80">
                  敬请期待
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}
