import { useCallback, useEffect, useState, type FormEvent } from 'react'
import type { AdminCommentItem } from '@/lib/communityContent'
import {
  CommunityApiError,
  deleteAdminComment,
  fetchAdminComments,
} from '../../lib/communityApi'
import { useLocale } from '../../hooks/useLocale'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireConfirmDialog } from '../motion/GrimoireConfirmDialog'

export interface AdminCommentsModerationSectionProps {
  onUnauthorized: () => void
}

const PAGE_SIZE = 20

/** Admin comment moderation table supporting keyword/handle search, pagination, and soft-delete. */
export function AdminCommentsModerationSection({
  onUnauthorized,
}: AdminCommentsModerationSectionProps) {
  const { locale, t } = useLocale()

  const [qInput, setQInput] = useState('')
  const [handleInput, setHandleInput] = useState('')
  const [appliedQ, setAppliedQ] = useState('')
  const [appliedHandle, setAppliedHandle] = useState('')
  const [page, setPage] = useState(1)

  const [items, setItems] = useState<AdminCommentItem[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [pendingDelete, setPendingDelete] = useState<AdminCommentItem | null>(null)
  const [deleting, setDeleting] = useState(false)

  const handleErr = useCallback(
    (err: unknown, fallbackKey: 'admin:comments.loadFailed' | 'admin:comments.deleteFailed') => {
      if (err instanceof CommunityApiError && err.status === 401) {
        onUnauthorized()
        return
      }
      setError(err instanceof Error ? err.message : t(fallbackKey))
    },
    [onUnauthorized, t],
  )

  const loadComments = useCallback(
    async (signal?: AbortSignal) => {
      setError(null)
      setLoading(true)
      try {
        const res = await fetchAdminComments(
          {
            q: appliedQ || undefined,
            handle: appliedHandle || undefined,
            limit: PAGE_SIZE,
            offset: (page - 1) * PAGE_SIZE,
          },
          signal,
        )
        if (!signal?.aborted) {
          setItems(res.items ?? [])
          setTotal(res.total ?? 0)
        }
      } catch (err: unknown) {
        if (!signal?.aborted) {
          handleErr(err, 'admin:comments.loadFailed')
        }
      } finally {
        if (!signal?.aborted) {
          setLoading(false)
        }
      }
    },
    [appliedQ, appliedHandle, page, handleErr],
  )

  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      void loadComments(controller.signal)
    }, 0)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [loadComments])

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault()
    setPage(1)
    setAppliedQ(qInput.trim())
    setAppliedHandle(handleInput.trim().replace(/^@+/, '').toLowerCase())
  }

  const handleReset = () => {
    setQInput('')
    setHandleInput('')
    setAppliedQ('')
    setAppliedHandle('')
    setPage(1)
  }

  const handleConfirmDelete = async () => {
    if (!pendingDelete) return
    setDeleting(true)
    try {
      await deleteAdminComment(pendingDelete.id)
      const wasLastOnPage = items.length <= 1 && page > 1
      setPendingDelete(null)
      if (wasLastOnPage) {
        setPage((p) => Math.max(1, p - 1))
      } else {
        await loadComments()
      }
    } catch (err: unknown) {
      setPendingDelete(null)
      handleErr(err, 'admin:comments.deleteFailed')
    } finally {
      setDeleting(false)
    }
  }

  return (
    <section
      className="grimoire-card relative space-y-3 p-4 sm:p-5"
      data-testid="admin-comments-section"
    >
      <TarotCornerBrackets className="z-10" />

      <div className="relative z-10 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="heading-card">
            {t('admin:comments.title')} ({total})
          </h2>
          <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
            {t('admin:comments.hint')}
          </p>
        </div>
        <button
          type="button"
          disabled={loading}
          onClick={() => void loadComments()}
          className="btn-secondary min-h-8 px-3 text-xs"
        >
          {t('admin:comments.refreshBtn')}
        </button>
      </div>

      {error ? (
        <p className="relative z-10 rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]">
          {error}
        </p>
      ) : null}

      <form
        onSubmit={handleSearchSubmit}
        className="relative z-10 flex flex-col gap-2 sm:flex-row"
      >
        <input
          type="search"
          data-testid="admin-comments-search-q"
          value={qInput}
          onChange={(e) => setQInput(e.target.value)}
          placeholder={t('admin:comments.searchKeywordPlaceholder')}
          className="min-w-0 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
        />
        <input
          type="search"
          data-testid="admin-comments-search-handle"
          value={handleInput}
          onChange={(e) => setHandleInput(e.target.value)}
          placeholder={t('admin:comments.searchHandlePlaceholder')}
          className="min-w-0 sm:w-52 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
        />
        <div className="flex items-center gap-1.5">
          <button
            type="submit"
            data-testid="admin-comments-search-btn"
            className="btn-primary min-h-8 px-3 text-xs"
          >
            {t('admin:comments.searchBtn')}
          </button>
          {appliedQ || appliedHandle || qInput || handleInput ? (
            <button
              type="button"
              onClick={handleReset}
              className="btn-secondary min-h-8 px-2.5 text-xs"
            >
              {t('admin:comments.clearBtn')}
            </button>
          ) : null}
        </div>
      </form>

      {loading && items.length === 0 ? (
        <p className="relative z-10 py-6 text-center text-xs text-[var(--ink-muted)]">
          {t('admin:comments.loading')}
        </p>
      ) : items.length === 0 ? (
        <p className="relative z-10 py-6 text-center text-xs text-[var(--ink-muted)]">
          {t('admin:comments.empty')}
        </p>
      ) : (
        <div className="relative z-10 space-y-2">
          {items.map((item) => {
            const authorHandle = item.author?.handle ?? item.authorHandle ?? ''
            const authorDisplay = item.author?.displayName ?? item.authorDisplayName ?? authorHandle
            const matchDisplay = item.matchTitle?.trim() || item.scriptName
            return (
              <div
                key={item.id}
                data-testid={`admin-comment-row-${item.id}`}
                className="flex flex-col gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-3 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-xs font-semibold text-[var(--ink)]">
                      {authorDisplay}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                      @{authorHandle}
                    </span>
                    {item.parentCommentId ? (
                      <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
                        {t('admin:comments.replyTag')}
                      </span>
                    ) : null}
                    {item.isPinned ? (
                      <span className="rounded-[2px] border border-[var(--brass)]/45 bg-[#F5EDD8] px-1.5 py-0.5 text-[10px] text-[#7A5C22]">
                        {t('admin:comments.pinnedTag')}
                      </span>
                    ) : null}
                    <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                      · {t('admin:comments.likesCount', { count: item.likeCount })}
                    </span>
                  </div>

                  <p className="whitespace-pre-wrap break-words text-xs leading-relaxed text-[var(--ink)]">
                    {item.body}
                  </p>

                  <p className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
                    {t('admin:comments.matchLabel', {
                      title: matchDisplay,
                      owner: item.ownerHandle,
                    })}{' '}
                    ·{' '}
                    {new Intl.DateTimeFormat(locale, {
                      year: 'numeric',
                      month: '2-digit',
                      day: '2-digit',
                      hour: '2-digit',
                      minute: '2-digit',
                    }).format(new Date(item.createdAt))}
                  </p>
                </div>

                <button
                  type="button"
                  data-testid={`admin-comment-delete-${item.id}`}
                  onClick={() => setPendingDelete(item)}
                  className="btn-secondary min-h-8 shrink-0 self-start px-3 text-[11px] text-[var(--danger)] sm:self-auto"
                >
                  {t('admin:comments.deleteBtn')}
                </button>
              </div>
            )
          })}
        </div>
      )}

      {/* Pagination */}
      {total > PAGE_SIZE ? (
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-2.5 text-xs">
          <span className="font-mono text-[11px] text-[var(--ink-muted)] tabular-nums">
            {t('admin:comments.pageSummary', {
              page,
              totalPages,
              total,
            })}
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              data-testid="admin-comments-prev-page"
              disabled={loading || page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="btn-secondary min-h-7 px-2.5 text-[11px]"
            >
              {t('admin:comments.prevPage')}
            </button>
            <button
              type="button"
              data-testid="admin-comments-next-page"
              disabled={loading || page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="btn-secondary min-h-7 px-2.5 text-[11px]"
            >
              {t('admin:comments.nextPage')}
            </button>
          </div>
        </div>
      ) : null}

      <GrimoireConfirmDialog
        open={Boolean(pendingDelete)}
        dialogKey="admin-delete-comment-confirm"
        title={t('admin:comments.deleteConfirmTitle')}
        description={t('admin:comments.deleteConfirmDesc', {
          author: pendingDelete?.author?.handle ?? pendingDelete?.authorHandle ?? '',
          match: pendingDelete?.matchTitle?.trim() || pendingDelete?.scriptName || '',
        })}
        tone="danger"
        busy={deleting}
        onCancel={() => {
          if (!deleting) setPendingDelete(null)
        }}
        onConfirm={() => void handleConfirmDelete()}
      />
    </section>
  )
}
