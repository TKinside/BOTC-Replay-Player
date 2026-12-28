import { useCallback, useEffect, useState } from 'react'
import {
  formatByteSize,
  type AdminOverviewStats,
  type BackupRunSummary,
  type BackupStatusSummary,
  type MaintenanceMode,
} from '@/lib/accountContent'
import {
  AuthApiError,
  fetchAdminBackups,
  fetchAdminOverview,
  runAdminBackupNow,
} from '../../lib/authApi'
import { useLocale } from '../../hooks/useLocale'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { DiskAndCosMeters, StorageBreakdownGrid } from './AdminOverviewSection'

function formatTimeShort(iso: string | null, locale: string): string {
  if (!iso) return '—'
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return iso
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms))
}

export interface AdminBackupsSectionProps {
  onUnauthorized: () => void
  onTelemetryUpdate?: (telemetry: {
    alertCount: number
    maintenanceEnabled?: boolean
    maintenanceMode?: MaintenanceMode
  }) => void
}

/** `/admin/backups`: COS hot-backup status, manual trigger, run ledger, and disk breakdown. */
export function AdminBackupsSection({
  onUnauthorized,
  onTelemetryUpdate,
}: AdminBackupsSectionProps) {
  const { locale, t } = useLocale()
  const [backupStatus, setBackupStatus] = useState<BackupStatusSummary | null>(null)
  const [backupRuns, setBackupRuns] = useState<BackupRunSummary[]>([])
  const [overview, setOverview] = useState<AdminOverviewStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [backupBusy, setBackupBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleErr = useCallback(
    (err: unknown) => {
      if (err instanceof AuthApiError && err.status === 401) {
        onUnauthorized()
        return
      }
      setError(err instanceof Error ? err.message : t('admin:accounts.errAction'))
    },
    [onUnauthorized, t],
  )

  const loadAll = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [bkp, ov] = await Promise.all([
        fetchAdminBackups(),
        fetchAdminOverview(),
      ])
      setBackupStatus(bkp.status)
      setBackupRuns(bkp.runs)
      setOverview(ov)
      onTelemetryUpdate?.({
        alertCount: ov.alerts.length,
        maintenanceEnabled: ov.runtime?.maintenanceEnabled,
        maintenanceMode: ov.runtime?.maintenanceMode,
      })
    } catch (err) {
      handleErr(err)
    } finally {
      setLoading(false)
    }
  }, [handleErr, onTelemetryUpdate])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadAll()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadAll])

  async function handleRunBackup() {
    setBackupBusy(true)
    setError(null)
    try {
      const res = await runAdminBackupNow()
      setBackupStatus(res.status)
      setBackupRuns(res.runs)
      if (!res.ok && res.error) setError(res.error)
      const ov = await fetchAdminOverview().catch(() => null)
      if (ov) {
        setOverview(ov)
        onTelemetryUpdate?.({
          alertCount: ov.alerts.length,
          maintenanceEnabled: ov.runtime?.maintenanceEnabled,
          maintenanceMode: ov.runtime?.maintenanceMode,
        })
      }
    } catch (err) {
      handleErr(err)
    } finally {
      setBackupBusy(false)
    }
  }

  return (
    <div className="space-y-5" data-testid="admin-backups-page">
      {error ? (
        <p className="rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]">
          {error}
        </p>
      ) : null}

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
        {/* COS backup panel */}
        <section
          className="grimoire-card relative space-y-4 p-4 sm:p-5"
          data-testid="admin-backup-section"
        >
          <TarotCornerBrackets className="z-10" />
          <div className="relative z-10 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 space-y-1">
              <h2 className="heading-card">{t('admin:accounts.backupTitle')}</h2>
              <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
                {backupStatus?.configured
                  ? t('admin:accounts.backupConfigured', {
                      bucket: backupStatus.bucket ?? '',
                      region: backupStatus.region,
                      hour: backupStatus.targetHourUtc8,
                    })
                  : t('admin:accounts.backupUnconfigured')}
              </p>
              <p className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                {backupStatus?.lastSuccessAt
                  ? t('admin:accounts.backupLastSuccess', {
                      time: formatTimeShort(backupStatus.lastSuccessAt, locale),
                    })
                  : t('admin:accounts.backupNever')}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadAll()}
                className="btn-secondary min-h-8 px-3 text-xs"
              >
                {t('admin:overview.refreshBtn')}
              </button>
              <button
                type="button"
                disabled={backupBusy}
                data-testid="admin-run-backup-btn"
                onClick={() => void handleRunBackup()}
                className="btn-primary min-h-8 px-3.5 text-xs"
              >
                {backupBusy
                  ? t('admin:accounts.backupRunning')
                  : t('admin:accounts.backupRunBtn')}
              </button>
            </div>
          </div>

          <div className="relative z-10 border-t border-[var(--line)]/65 pt-3">
            {backupRuns.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
                {t('admin:accounts.backupEmpty')}
              </p>
            ) : (
              <div className="space-y-1.5">
                {backupRuns.map((run) => (
                  <div
                    key={run.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/65 px-3 py-2 text-[11px]"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-[2px] border px-1.5 py-0.5 font-medium ${
                          run.status === 'success'
                            ? 'border-[#166534]/30 bg-[#EAF4ED] text-[#166534]'
                            : run.status === 'failed'
                              ? 'border-[var(--accent)]/35 bg-[#F4E6E3] text-[var(--accent)]'
                              : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)]'
                        }`}
                      >
                        {t(`admin:accounts.backupStatus.${run.status}`)}
                      </span>
                      <span className="text-[var(--ink-muted)]">
                        {t(`admin:accounts.backupTrigger.${run.trigger}`)}
                      </span>
                      {run.cosKey ? (
                        <span className="break-all font-mono text-[var(--ink)]">{run.cosKey}</span>
                      ) : null}
                      {run.byteSize !== null ? (
                        <span className="text-[var(--ink-muted)] tabular-nums">
                          {formatByteSize(run.byteSize)}
                        </span>
                      ) : null}
                      {run.errorMessage ? (
                        <span className="text-[var(--danger)]">{run.errorMessage}</span>
                      ) : null}
                    </div>
                    <span className="text-[var(--ink-muted)] tabular-nums">
                      {formatTimeShort(run.createdAt, locale)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* Disk & directory breakdown side panel */}
        <section className="grimoire-card relative space-y-4 p-4 sm:p-5">
          <TarotCornerBrackets className="z-10" />
          <div className="relative z-10 space-y-3">
            <h2 className="heading-card">{t('admin:overview.storageTitle')}</h2>
            {overview ? <DiskAndCosMeters stats={overview} columns={1} /> : null}
          </div>
          {overview ? (
            <div className="relative z-10 border-t border-[var(--line)]/65 pt-4">
              <StorageBreakdownGrid stats={overview} columns={1} />
            </div>
          ) : null}
        </section>
      </div>
    </div>
  )
}
