import { useCallback, useEffect, useState } from 'react'
import {
  formatByteSize,
  type AdminOverviewStats,
  type AdminShareItem,
} from '@/lib/accountContent'
import {
  AuthApiError,
  fetchAdminOverview,
  fetchAdminShares,
  revokeAdminShare,
} from '../../lib/authApi'
import { useLocale } from '../../hooks/useLocale'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireConfirmDialog } from '../motion/GrimoireConfirmDialog'
import { UserGroupBadge } from '../social/UserGroupBadge'

function formatRatioPercent(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return '—'
  return `${Math.round(ratio * 100)}%`
}

/** Admin tab panel displaying server metrics, threshold alerts, and share link moderation. */
export function AdminOverviewAndModerationPanel({
  onUnauthorized,
}: {
  onUnauthorized: () => void
}) {
  const { locale, t } = useLocale()
  const [stats, setStats] = useState<AdminOverviewStats | null>(null)
  const [shares, setShares] = useState<AdminShareItem[]>([])
  const [sharesTotal, setSharesTotal] = useState(0)
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'active' | 'all'>('active')
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [pendingRevoke, setPendingRevoke] = useState<AdminShareItem | null>(null)
  const [revoking, setRevoking] = useState(false)

  const handleErr = useCallback(
    (err: unknown) => {
      if (err instanceof AuthApiError && err.status === 401) {
        onUnauthorized()
        return
      }
      setError(err instanceof Error ? err.message : t('admin:overview.loadFailed'))
    },
    [onUnauthorized, t],
  )

  const loadAll = useCallback(async () => {
    setError(null)
    setLoading(true)
    try {
      const [ov, sh] = await Promise.all([
        fetchAdminOverview(),
        fetchAdminShares({ q: query, status: statusFilter }),
      ])
      setStats(ov)
      setShares(sh.items)
      setSharesTotal(sh.total)
    } catch (err) {
      handleErr(err)
    } finally {
      setLoading(false)
    }
  }, [query, statusFilter, handleErr])

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAll()
    }, 0)
    return () => clearTimeout(timer)
  }, [loadAll])

  async function handleConfirmRevoke() {
    if (!pendingRevoke) return
    setRevoking(true)
    try {
      await revokeAdminShare(pendingRevoke.slug)
      setPendingRevoke(null)
      await loadAll()
    } catch (err) {
      setPendingRevoke(null)
      handleErr(err)
    } finally {
      setRevoking(false)
    }
  }

  return (
    <div className="space-y-4 sm:space-y-5" data-testid="admin-overview-panel">
      {error ? (
        <p className="rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]">
          {error}
        </p>
      ) : null}

      {/* Threshold alerts */}
      {stats && stats.alerts.length > 0 ? (
        <section
          data-testid="admin-overview-alerts"
          className="space-y-2"
        >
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

      {/* Key metrics */}
      <section className="grimoire-card relative space-y-4 p-4 pb-6 sm:p-5 sm:pb-6">
        <TarotCornerBrackets className="z-10" />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="heading-card">{t('admin:tabs.overview')}</h3>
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

        <div className="grid grid-cols-2 gap-2.5 lg:grid-cols-5">
          <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-3">
            <p className="text-[11px] text-[var(--ink-muted)]">{t('admin:overview.usersTitle')}</p>
            <p className="font-manuscript mt-1 text-xl font-semibold text-[var(--ink)] tabular-nums">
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
          <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-3">
            <p className="text-[11px] text-[var(--ink-muted)]">{t('admin:overview.matchesTitle')}</p>
            <p className="font-manuscript mt-1 text-xl font-semibold text-[var(--ink)] tabular-nums">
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
          <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-3">
            <p className="text-[11px] text-[var(--ink-muted)]">{t('admin:overview.scriptsTitle')}</p>
            <p className="font-manuscript mt-1 text-xl font-semibold text-[var(--ink)] tabular-nums">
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
          <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-3">
            <p className="text-[11px] text-[var(--ink-muted)]">{t('admin:overview.sharesTitle')}</p>
            <p className="font-manuscript mt-1 text-xl font-semibold text-[var(--ink)] tabular-nums">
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
          <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-3">
            <p className="text-[11px] text-[var(--ink-muted)]">{t('admin:overview.sqliteTitle')}</p>
            <p className="font-manuscript mt-1 text-xl font-semibold text-[var(--ink)] tabular-nums">
              {stats ? formatByteSize(stats.storage.sqliteBytes) : '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
              {t('admin:overview.sqliteSub')}
            </p>
          </div>
        </div>

        {/* Group distribution */}
        {stats && stats.users.groups.length > 0 ? (
          <div className="border-t border-[var(--line)]/65 pt-3">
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

        {/* Disk & COS meters */}
        {stats ? (
          <div className="grid grid-cols-1 gap-3 border-t border-[var(--line)]/65 pt-3 sm:grid-cols-2">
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
        ) : null}
      </section>

      {/* Share moderation */}
      <section className="grimoire-card relative space-y-3 p-4" data-testid="admin-shares-section">
        <TarotCornerBrackets className="z-10" />
        <div>
          <h3 className="heading-card">
            {t('admin:overview.moderationTitle')} ({sharesTotal})
          </h3>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            {t('admin:overview.moderationHint')}
          </p>
        </div>

        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="search"
            data-testid="admin-shares-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('admin:overview.searchPlaceholder')}
            className="min-w-0 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
          />
          <select
            data-testid="admin-shares-status-filter"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'active' | 'all')}
            className="min-h-8 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-xs text-[var(--ink)]"
          >
            <option value="active">{t('admin:overview.filterActive')}</option>
            <option value="all">{t('admin:overview.filterAll')}</option>
          </select>
        </div>

        {shares.length === 0 ? (
          <p className="py-4 text-center text-xs text-[var(--ink-muted)]">
            {t('admin:overview.emptyShares')}
          </p>
        ) : (
          <div className="space-y-2">
            {shares.map((item) => {
              const expired = Boolean(
                !item.revokedAt && item.expiresAt && item.expiresAt <= new Date().toISOString(),
              )
              return (
                <div
                  key={item.id}
                  data-testid={`admin-share-row-${item.slug}`}
                  className="flex flex-col gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
                        {item.kind === 'script'
                          ? t('admin:overview.kindScript')
                          : t('admin:overview.kindMatch')}
                      </span>
                      <span className="truncate text-xs font-semibold text-[var(--ink)]">
                        {item.title?.trim() || item.scriptName}
                      </span>
                      <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                        @{item.authorHandle}
                      </span>
                      {item.hasPasscode ? (
                        <span className="rounded-[2px] border border-[var(--brass)]/45 bg-[#F5EDD8] px-1.5 py-0.5 text-[10px] text-[#7A5C22]">
                          {t('admin:overview.passcodeTag')}
                        </span>
                      ) : null}
                      {item.defaultBlind ? (
                        <span className="rounded-[2px] border border-[var(--crystal)]/35 bg-[#E8EEF2] px-1.5 py-0.5 text-[10px] text-[var(--crystal)]">
                          {t('admin:overview.blindTag')}
                        </span>
                      ) : null}
                      {item.revokedAt ? (
                        <span className="rounded-[2px] border border-[var(--accent)]/35 bg-[#F4E6E3] px-1.5 py-0.5 text-[10px] text-[var(--accent)]">
                          {t('admin:overview.revokedTag')}
                        </span>
                      ) : expired ? (
                        <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
                          {t('admin:overview.expiredTag')}
                        </span>
                      ) : null}
                    </div>
                    <p className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                      /s/{item.slug} · {t('admin:overview.viewsCount', { count: item.viewCount })} ·{' '}
                      {new Intl.DateTimeFormat(locale, {
                        month: '2-digit',
                        day: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      }).format(new Date(item.createdAt))}
                    </p>
                  </div>

                  {!item.revokedAt ? (
                    <button
                      type="button"
                      data-testid={`admin-share-revoke-${item.slug}`}
                      onClick={() => setPendingRevoke(item)}
                      className="btn-secondary min-h-8 shrink-0 self-start px-3 text-[11px] text-[var(--danger)] sm:self-auto"
                    >
                      {t('admin:overview.revokeBtn')}
                    </button>
                  ) : null}
                </div>
              )
            })}
          </div>
        )}
      </section>

      <GrimoireConfirmDialog
        open={Boolean(pendingRevoke)}
        dialogKey="admin-revoke-share-confirm"
        title={t('admin:overview.revokeConfirmTitle')}
        description={t('admin:overview.revokeConfirmDesc', {
          slug: pendingRevoke?.slug ?? '',
          author: pendingRevoke?.authorHandle ?? '',
        })}
        tone="danger"
        busy={revoking}
        onCancel={() => {
          if (!revoking) setPendingRevoke(null)
        }}
        onConfirm={() => void handleConfirmRevoke()}
      />
    </div>
  )
}
