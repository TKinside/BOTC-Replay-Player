import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  buildSharePath,
  formatShareExpiry,
  isShareActive,
  type ShareRecordSummary,
} from '@/lib/socialContent'
import { fetchAllMyShares, updateShareLink } from '../../lib/socialApi'
import { useLocale } from '../../hooks/useLocale'
import { GrimoireConfirmDialog } from '../motion/GrimoireConfirmDialog'

type ShareFilter = 'all' | 'active' | 'inactive'

/** Unified "My Shares" manager embedded inside `AuthModal`. */
export function MySharesTab() {
  const { locale, t } = useLocale()
  const [items, setItems] = useState<ShareRecordSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<ShareFilter>('all')
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null)
  const [revokeTarget, setRevokeTarget] = useState<ShareRecordSummary | null>(null)
  const [revoking, setRevoking] = useState(false)

  const loadShares = useCallback(async (signal?: AbortSignal) => {
    setLoading(true)
    setError(null)
    try {
      const list = await fetchAllMyShares(signal)
      if (!signal?.aborted) setItems(list)
    } catch (err) {
      if (!signal?.aborted) {
        setError(err instanceof Error ? err.message : t('common:myShares.loadFailed'))
      }
    } finally {
      if (!signal?.aborted) setLoading(false)
    }
  }, [t])

  useEffect(() => {
    const controller = new AbortController()
    queueMicrotask(() => {
      if (!controller.signal.aborted) {
        void loadShares(controller.signal)
      }
    })
    return () => controller.abort()
  }, [loadShares])

  const filtered = useMemo(() => {
    if (filter === 'all') return items
    return items.filter((item) => {
      const active = isShareActive(item)
      return filter === 'active' ? active : !active
    })
  }, [items, filter])

  async function handleCopy(slug: string) {
    const fullUrl = `${window.location.origin}${buildSharePath(slug)}`
    try {
      await navigator.clipboard.writeText(fullUrl)
      setCopiedSlug(slug)
      window.setTimeout(() => {
        setCopiedSlug((curr) => (curr === slug ? null : curr))
      }, 1800)
    } catch {
      // ignore clipboard restrictions
    }
  }

  async function handleConfirmRevoke() {
    if (!revokeTarget) return
    setRevoking(true)
    setError(null)
    try {
      const res = await updateShareLink(revokeTarget.slug, { revoked: true })
      setItems((prev) =>
        prev.map((row) => (row.slug === res.share.slug ? res.share : row)),
      )
      setRevokeTarget(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common:myShares.actionFailed'))
      setRevokeTarget(null)
    } finally {
      setRevoking(false)
    }
  }

  return (
    <div className="space-y-3" data-testid="my-shares-tab">
      <div className="flex flex-wrap items-center gap-1.5">
        {(['all', 'active', 'inactive'] as const).map((id) => {
          const active = filter === id
          return (
            <button
              key={id}
              type="button"
              aria-pressed={active}
              data-testid={`my-shares-filter-${id}`}
              onClick={() => setFilter(id)}
              className={`min-h-8 rounded-[2px] border px-2.5 py-1 text-xs transition-colors ${
                active
                  ? 'border-[var(--accent)] bg-[var(--bg-elevated)] font-medium text-[var(--accent)]'
                  : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:border-[var(--brass)] hover:text-[var(--ink)]'
              }`}
            >
              {t(
                id === 'all'
                  ? 'common:myShares.filterAll'
                  : id === 'active'
                    ? 'common:myShares.filterActive'
                    : 'common:myShares.filterInactive',
              )}
            </button>
          )
        })}
      </div>

      {error ? (
        <p className="rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
          {t('common:loading.generic')}
        </p>
      ) : filtered.length === 0 ? (
        <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/55 px-4 py-6 text-center">
          <p className="text-xs font-medium text-[var(--ink)]">
            {t('common:myShares.empty')}
          </p>
          <p className="mt-1 text-[11px] text-[var(--ink-muted)]">
            {t('common:myShares.emptyHint')}
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {filtered.map((item) => {
            const active = isShareActive(item)
            const expired = !item.revokedAt && !active
            const sharePath = buildSharePath(item.slug)
            const displayTitle = item.title?.trim() || item.scriptName
            return (
              <div
                key={item.id}
                data-testid={`my-share-row-${item.slug}`}
                className="space-y-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
                        {item.kind === 'script'
                          ? t('common:myShares.kindScript')
                          : t('common:myShares.kindMatch')}
                      </span>
                      <span className="truncate text-xs font-semibold text-[var(--ink)]">
                        {displayTitle}
                      </span>
                      {item.hasPasscode ? (
                        <span className="rounded-[2px] border border-[var(--brass)]/45 bg-[#F5EDD8] px-1.5 py-0.5 text-[10px] text-[#7A5C22]">
                          {t('common:myShares.tagPasscode')}
                        </span>
                      ) : null}
                      {item.defaultBlind ? (
                        <span className="rounded-[2px] border border-[var(--crystal)]/35 bg-[#E8EEF2] px-1.5 py-0.5 text-[10px] text-[var(--crystal)]">
                          {t('common:myShares.tagBlind')}
                        </span>
                      ) : null}
                      {item.revokedAt ? (
                        <span className="rounded-[2px] border border-[var(--accent)]/35 bg-[#F4E6E3] px-1.5 py-0.5 text-[10px] text-[var(--accent)]">
                          {t('common:myShares.tagRevoked')}
                        </span>
                      ) : expired ? (
                        <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
                          {t('common:myShares.tagExpired')}
                        </span>
                      ) : null}
                    </div>
                    <p className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                      /s/{item.slug} · {t('common:myShares.views', { count: item.viewCount })} ·{' '}
                      {formatShareExpiry(item.expiresAt, locale)}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--line)]/60 pt-2">
                  <button
                    type="button"
                    data-testid={`my-share-copy-${item.slug}`}
                    onClick={() => void handleCopy(item.slug)}
                    className="btn-secondary min-h-8 px-2.5 text-[11px]"
                  >
                    {copiedSlug === item.slug
                      ? t('common:myShares.copiedBtn')
                      : t('common:myShares.copyBtn')}
                  </button>
                  {active ? (
                    <a
                      href={sharePath}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="btn-secondary inline-flex min-h-8 items-center px-2.5 text-[11px]"
                    >
                      {t('common:myShares.openBtn')}
                    </a>
                  ) : null}
                  {!item.revokedAt ? (
                    <button
                      type="button"
                      data-testid={`my-share-revoke-${item.slug}`}
                      onClick={() => setRevokeTarget(item)}
                      className="btn-ghost ml-auto min-h-8 px-2 text-[11px] text-[var(--danger)]"
                    >
                      {t('common:myShares.revokeBtn')}
                    </button>
                  ) : null}
                </div>
              </div>
            )
          })}
        </div>
      )}

      <GrimoireConfirmDialog
        open={Boolean(revokeTarget)}
        dialogKey="my-shares-revoke-confirm"
        title={t('common:myShares.revokeTitle')}
        description={t('common:myShares.revokeDesc', {
          title: revokeTarget?.title?.trim() || revokeTarget?.scriptName || '',
        })}
        tone="danger"
        busy={revoking}
        onCancel={() => {
          if (!revoking) setRevokeTarget(null)
        }}
        onConfirm={() => void handleConfirmRevoke()}
      />
    </div>
  )
}
