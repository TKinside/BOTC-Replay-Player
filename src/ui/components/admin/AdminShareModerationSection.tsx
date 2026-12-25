import { useCallback, useEffect, useState } from 'react'
import type { AdminShareItem } from '@/lib/accountContent'
import { AuthApiError, fetchAdminShares, revokeAdminShare } from '../../lib/authApi'
import { useLocale } from '../../hooks/useLocale'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireConfirmDialog } from '../motion/GrimoireConfirmDialog'

/** Share link moderation table used inside `/admin/accounts?sub=shares`. */
export function AdminShareModerationSection({
  onUnauthorized,
}: {
  onUnauthorized: () => void
}) {
  const { locale, t } = useLocale()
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

  const loadShares = useCallback(async () => {
    setError(null)
    setLoading(true)
    try {
      const sh = await fetchAdminShares({ q: query, status: statusFilter })
      setShares(sh.items)
      setSharesTotal(sh.total)
    } catch (err) {
      handleErr(err)
    } finally {
      setLoading(false)
    }
  }, [handleErr, query, statusFilter])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadShares()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [loadShares])

  async function handleConfirmRevoke() {
    if (!pendingRevoke) return
    setRevoking(true)
    try {
      await revokeAdminShare(pendingRevoke.slug)
      setPendingRevoke(null)
      await loadShares()
    } catch (err) {
      setPendingRevoke(null)
      handleErr(err)
    } finally {
      setRevoking(false)
    }
  }

  return (
    <section
      className="grimoire-card relative space-y-3 p-4 sm:p-5"
      data-testid="admin-shares-section"
    >
      <TarotCornerBrackets className="z-10" />
      <div className="relative z-10 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="heading-card">
            {t('admin:overview.moderationTitle')} ({sharesTotal})
          </h2>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            {t('admin:overview.moderationHint')}
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadShares()}
          className="btn-secondary min-h-8 px-3 text-xs"
        >
          {t('admin:overview.refreshBtn')}
        </button>
      </div>

      {error ? (
        <p className="relative z-10 rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]">
          {error}
        </p>
      ) : null}

      <div className="relative z-10 flex flex-col gap-2 sm:flex-row">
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
        <p className="relative z-10 py-6 text-center text-xs text-[var(--ink-muted)]">
          {t('admin:overview.emptyShares')}
        </p>
      ) : (
        <div className="relative z-10 space-y-2">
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
    </section>
  )
}
