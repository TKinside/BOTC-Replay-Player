import { useCallback, useEffect, useState } from 'react'
import {
  formatByteSize,
  type AdminOverviewStats,
  type MaintenanceMode,
} from '@/lib/accountContent'
import { formatUptimeDuration } from '../../lib/adminNav'
import { AuthApiError, fetchAdminOverview } from '../../lib/authApi'
import { useLocale } from '../../hooks/useLocale'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { UserGroupBadge } from '../social/UserGroupBadge'

function formatRatioPercent(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return '—'
  return `${Math.round(ratio * 100)}%`
}

function formatDateTime(iso: string, locale: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return iso
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(ms))
}

export interface StorageBreakdownGridProps {
  stats: AdminOverviewStats
  columns?: 1 | 2
}

/** Shared storage breakdown block rendered on Overview and Backups & Disk views. */
export function StorageBreakdownGrid({ stats, columns = 2 }: StorageBreakdownGridProps) {
  const { t } = useLocale()
  const rows: Array<{ key: string; label: string; value: string; muted?: boolean; spanFull?: boolean }> = [
    {
      key: 'sqlite',
      label: t('admin:storageBreakdown.sqlite'),
      value: formatByteSize(stats.storage.sqliteBytes),
    },
    {
      key: 'uploads',
      label: t('admin:storageBreakdown.announcementUploads'),
      value: formatByteSize(stats.storage.announcementUploadsBytes ?? 0),
    },
    {
      key: 'feedback',
      label: t('admin:storageBreakdown.feedbackUploads'),
      value: formatByteSize(stats.storage.feedbackUploadsBytes ?? 0),
    },
    {
      key: 'other',
      label: t('admin:storageBreakdown.dataDirOther'),
      value: formatByteSize(stats.storage.dataDirOtherBytes ?? 0),
    },
    {
      key: 'host',
      label: t('admin:storageBreakdown.hostNonApp'),
      value:
        stats.storage.hostNonAppBytes !== undefined
          ? formatByteSize(stats.storage.hostNonAppBytes)
          : '—',
      muted: true,
      spanFull: columns === 2,
    },
  ]

  return (
    <div className="space-y-2.5" data-testid="admin-storage-breakdown">
      <div className="space-y-0.5">
        <h3 className="text-xs font-semibold text-[var(--ink)]">
          {t('admin:storageBreakdown.title')}
        </h3>
        <p className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
          {t('admin:storageBreakdown.hint')}
        </p>
      </div>
      <div className={`grid grid-cols-1 gap-2 ${columns === 2 ? 'sm:grid-cols-2' : ''}`}>
        {rows.map((row) => (
          <div
            key={row.key}
            data-testid={`admin-storage-row-${row.key}`}
            className={`flex items-center justify-between gap-3 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 px-3 py-2 text-xs ${
              row.spanFull ? 'sm:col-span-2' : ''
            }`}
          >
            <span className={`min-w-0 ${row.muted ? 'text-[var(--ink-muted)]' : 'text-[var(--ink)]'}`}>
              {row.label}
            </span>
            <span className="shrink-0 whitespace-nowrap font-mono font-semibold text-[var(--ink)] tabular-nums">
              {row.value}
            </span>
          </div>
        ))}
      </div>
      <p className="rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-panel)]/55 px-3 py-2 font-mono text-[11px] text-[var(--ink-muted)]">
        {t('admin:storageBreakdown.dockerHint')}
      </p>
    </div>
  )
}

export interface DiskAndCosMetersProps {
  stats: AdminOverviewStats
  columns?: 1 | 2
}

/** Shared horizontal capacity bars for server disk and COS media usage (GPU scaleX only). */
export function DiskAndCosMeters({ stats, columns = 2 }: DiskAndCosMetersProps) {
  const { t } = useLocale()
  return (
    <div
      className={`grid grid-cols-1 gap-3 ${columns === 2 ? 'sm:grid-cols-2' : ''}`}
    >
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs tabular-nums">
          <span className="font-medium text-[var(--ink)]">{t('admin:overview.diskLabel')}</span>
          <span className="text-[var(--ink-muted)]">
            {formatRatioPercent(stats.storage.diskUsedRatio)}
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]">
          <div
            className={`h-full w-full origin-left transition-transform duration-200 ease-out ${
              (stats.storage.diskUsedRatio ?? 0) >= 0.8
                ? 'bg-[var(--accent)]'
                : 'bg-[var(--crystal)]'
            }`}
            style={{
              transform: `scaleX(${Math.max(0, Math.min(1, stats.storage.diskUsedRatio ?? 0))})`,
            }}
          />
        </div>
        <p className="text-[11px] text-[var(--ink-muted)] tabular-nums">
          {stats.storage.diskTotalBytes !== null &&
          stats.storage.diskUsedBytes !== null &&
          stats.storage.diskFreeBytes !== null
            ? t('admin:overview.diskDetail', {
                used: formatByteSize(stats.storage.diskUsedBytes),
                total: formatByteSize(stats.storage.diskTotalBytes),
                free: formatByteSize(stats.storage.diskFreeBytes),
              })
            : t('admin:overview.diskUnavailable')}
        </p>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs tabular-nums">
          <span className="font-medium text-[var(--ink)]">{t('admin:overview.cosLabel')}</span>
          <span className="text-[var(--ink-muted)]">
            {formatRatioPercent(stats.storage.cosMediaRatio)}
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]">
          <div
            className={`h-full w-full origin-left transition-transform duration-200 ease-out ${
              stats.storage.cosMediaRatio >= 0.8
                ? 'bg-[var(--accent)]'
                : 'bg-[var(--brass)]'
            }`}
            style={{
              transform: `scaleX(${Math.max(0, Math.min(1, stats.storage.cosMediaRatio))})`,
            }}
          />
        </div>
        <p className="text-[11px] text-[var(--ink-muted)] tabular-nums">
          {t('admin:overview.cosDetail', {
            used: formatByteSize(stats.storage.cosMediaUsedBytes),
            limit: formatByteSize(stats.storage.cosMediaSoftCapBytes),
          })}
        </p>
      </div>
    </div>
  )
}

export interface AdminOverviewSectionProps {
  onUnauthorized: () => void
  onTelemetryUpdate?: (telemetry: {
    alertCount: number
    maintenanceEnabled?: boolean
    maintenanceMode?: MaintenanceMode
  }) => void
  refreshSignal?: number
}

/** `/admin/overview`: threshold alerts, runtime ribbon, KPIs, group distribution, and storage breakdown. */
export function AdminOverviewSection({
  onUnauthorized,
  onTelemetryUpdate,
  refreshSignal = 0,
}: AdminOverviewSectionProps) {
  const { locale, t } = useLocale()
  const [stats, setStats] = useState<AdminOverviewStats | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const loadAll = useCallback(async () => {
    setError(null)
    setLoading(true)
    try {
      const ov = await fetchAdminOverview()
      setStats(ov)
      onTelemetryUpdate?.({
        alertCount: ov.alerts.length,
        maintenanceEnabled: ov.runtime?.maintenanceEnabled,
        maintenanceMode: ov.runtime?.maintenanceMode,
      })
    } catch (err) {
      if (err instanceof AuthApiError && err.status === 401) {
        onUnauthorized()
        return
      }
      setError(err instanceof Error ? err.message : t('admin:overview.loadFailed'))
    } finally {
      setLoading(false)
    }
  }, [onTelemetryUpdate, onUnauthorized, t])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadAll()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadAll, refreshSignal])

  return (
    <div className="space-y-4 sm:space-y-5" data-testid="admin-overview-panel">
      {error ? (
        <p className="rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]">
          {error}
        </p>
      ) : null}

      {/* Threshold alerts */}
      {stats && stats.alerts.length > 0 ? (
        <section data-testid="admin-overview-alerts" className="space-y-2">
          {stats.alerts.map((alert) => (
            <div
              key={alert.id}
              className={`rounded-[2px] border px-3 py-2 text-xs ${
                alert.level === 'danger'
                  ? 'border-[var(--danger)]/45 bg-[#F4E6E3] text-[var(--danger)]'
                  : 'border-[var(--brass)]/55 bg-[#F7F0DE] text-[#7A5C22]'
              }`}
            >
              {alert.message}
            </div>
          ))}
        </section>
      ) : null}

      {/* Runtime telemetry ribbon */}
      {stats?.runtime ? (
        <section
          data-testid="admin-runtime-ribbon"
          className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-4 py-2.5 text-xs"
        >
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5">
            <span className="inline-flex items-center gap-1.5 text-[var(--ink-muted)]">
              <span>{t('admin:runtime.uptime')}:</span>
              <strong className="font-mono font-semibold text-[var(--ink)] tabular-nums">
                {formatUptimeDuration(stats.runtime.uptimeSec, locale)}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1.5 text-[var(--ink-muted)]">
              <span>{t('admin:runtime.nodeVersion')}:</span>
              <strong className="font-mono font-semibold text-[var(--ink)] tabular-nums">
                {stats.runtime.nodeVersion}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1.5 text-[var(--ink-muted)]">
              <span>{t('admin:runtime.env')}:</span>
              <strong className="font-mono font-semibold text-[var(--ink)]">
                {stats.runtime.nodeEnv}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1.5 text-[var(--ink-muted)]">
              <span>{t('admin:runtime.maintenance')}:</span>
              <strong
                className={`font-semibold ${
                  stats.runtime.maintenanceMode === 'full'
                    ? 'text-[var(--accent)]'
                    : stats.runtime.maintenanceEnabled
                      ? 'text-[var(--brass)]'
                      : 'text-[var(--good)]'
                }`}
              >
                {stats.runtime.maintenanceMode === 'full'
                  ? t('admin:maintenance.statusFull')
                  : stats.runtime.maintenanceEnabled
                    ? t('admin:maintenance.statusCloud')
                    : t('admin:runtime.maintenanceOff')}
              </strong>
            </span>
          </div>
          <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
            {t('admin:runtime.generatedAt', {
              time: formatDateTime(stats.generatedAt, locale),
            })}
          </span>
        </section>
      ) : null}

      {/* Core KPI cards & group distribution */}
      <section className="grimoire-card relative space-y-4 p-4 sm:p-5">
        <TarotCornerBrackets className="z-10" />
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
          <h2 className="heading-card">{t('admin:tabs.overview')}</h2>
          <button
            type="button"
            disabled={loading}
            data-testid="admin-overview-refresh-btn"
            onClick={() => void loadAll()}
            className="btn-secondary min-h-8 px-3 text-xs"
          >
            {t('admin:overview.refreshBtn')}
          </button>
        </div>

        <div className="relative z-10 grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-3.5">
            <p className="text-[11px] text-[var(--ink-muted)]">{t('admin:overview.usersTitle')}</p>
            <p className="font-manuscript mt-1 text-2xl font-semibold text-[var(--ink)] tabular-nums">
              {stats?.users.total ?? '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--ink-muted)] tabular-nums">
              {stats
                ? t('admin:overview.usersSub', {
                    active: stats.users.active,
                    suspended: stats.users.suspended,
                  })
                : '—'}
            </p>
          </div>
          <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-3.5">
            <p className="text-[11px] text-[var(--ink-muted)]">{t('admin:overview.matchesTitle')}</p>
            <p className="font-manuscript mt-1 text-2xl font-semibold text-[var(--ink)] tabular-nums">
              {stats?.content.matches ?? '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--ink-muted)] tabular-nums">
              {stats
                ? t('admin:overview.matchesSub', {
                    trash: stats.content.trashMatches,
                    snapshots: stats.content.snapshots,
                  })
                : '—'}
            </p>
          </div>
          <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-3.5">
            <p className="text-[11px] text-[var(--ink-muted)]">{t('admin:overview.scriptsTitle')}</p>
            <p className="font-manuscript mt-1 text-2xl font-semibold text-[var(--ink)] tabular-nums">
              {stats?.content.scripts ?? '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--ink-muted)] tabular-nums">
              {stats
                ? t('admin:overview.scriptsSub', {
                    trash: stats.content.trashScripts,
                    snapshots: stats.content.scriptSnapshots,
                  })
                : '—'}
            </p>
          </div>
          <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-3.5">
            <p className="text-[11px] text-[var(--ink-muted)]">{t('admin:overview.sharesTitle')}</p>
            <p className="font-manuscript mt-1 text-2xl font-semibold text-[var(--ink)] tabular-nums">
              {stats?.content.activeShares ?? '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--ink-muted)] tabular-nums">
              {stats
                ? t('admin:overview.sharesSub', {
                    total: stats.content.totalShares,
                    views: stats.content.totalShareViews,
                  })
                : '—'}
            </p>
          </div>
          <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-3.5">
            <p className="text-[11px] text-[var(--ink-muted)]">{t('admin:overview.sqliteTitle')}</p>
            <p className="font-manuscript mt-1 text-2xl font-semibold text-[var(--ink)] tabular-nums">
              {stats ? formatByteSize(stats.storage.sqliteBytes) : '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
              {t('admin:overview.sqliteSub')}
            </p>
          </div>
        </div>

        {stats && stats.users.groups.length > 0 ? (
          <div className="relative z-10 border-t border-[var(--line)]/65 pt-3">
            <p className="mb-2 text-[11px] font-medium text-[var(--ink-muted)]">
              {t('admin:overview.groupsDistTitle')}
            </p>
            <div className="flex flex-wrap gap-2">
              {stats.users.groups.map((grp) => (
                <div
                  key={grp.id}
                  className="inline-flex items-center gap-1.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/65 px-2.5 py-1 text-xs tabular-nums"
                >
                  <UserGroupBadge badge={{ label: grp.name, tone: grp.badgeTone }} />
                  <span className="font-semibold text-[var(--ink)]">{grp.count}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </section>

      {/* Capacity meters + directory breakdown */}
      {stats ? (
        <section className="grimoire-card relative space-y-5 p-4 sm:p-5">
          <TarotCornerBrackets className="z-10" />
          <div className="relative z-10 space-y-3">
            <h2 className="heading-card">{t('admin:overview.storageTitle')}</h2>
            <DiskAndCosMeters stats={stats} columns={2} />
          </div>
          <div className="relative z-10 border-t border-[var(--line)]/65 pt-4">
            <StorageBreakdownGrid stats={stats} />
          </div>
        </section>
      ) : null}
    </div>
  )
}
