import { useCallback, useEffect, useState } from 'react'
import {
  buildFeedbackUploadUrl,
  FEEDBACK_CATEGORIES,
  FEEDBACK_STATUSES,
  formatFeedbackContextSummary,
  getFeedbackCategoryLabel,
  getFeedbackStatusLabel,
  MAX_FEEDBACK_ADMIN_NOTE_LENGTH,
  type FeedbackCategory,
  type FeedbackCounts,
  type FeedbackItem,
  type FeedbackStatus,
} from '@/lib/feedbackContent'
import { useLocale } from '../../hooks/useLocale'
import {
  deleteAdminFeedback,
  FeedbackApiError,
  fetchAdminFeedback,
  updateAdminFeedback,
} from '../../lib/feedbackApi'
import { DraftingEmptyEmblem } from '../DraftingEmptyEmblem'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireSkeleton } from '../GrimoireSkeleton'
import { GrimoireConfirmDialog } from '../motion/GrimoireConfirmDialog'
import { GrimoireDialog } from '../motion/GrimoireDialog'

const STATUS_BADGE_STYLE: Record<FeedbackStatus, string> = {
  new: 'border-[var(--accent)]/35 bg-[#F4E6E3] text-[var(--accent)]',
  reviewing: 'border-[var(--crystal)]/35 bg-[#E6EDF2] text-[var(--crystal)]',
  planned: 'border-[var(--brass)]/45 bg-[#F4ECE0] text-[var(--brass)]',
  resolved: 'border-[#166534]/30 bg-[#EAF4ED] text-[#166534]',
  closed: 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)]',
}

function formatDate(iso: string, locale: string): string {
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

function FeedbackFilterToolbar({
  statusFilter,
  categoryFilter,
  query,
  counts,
  loading,
  onStatusChange,
  onCategoryChange,
  onQueryChange,
  onRefresh,
}: {
  statusFilter: FeedbackStatus | 'all'
  categoryFilter: FeedbackCategory | 'all'
  query: string
  counts: FeedbackCounts
  loading: boolean
  onStatusChange: (next: FeedbackStatus | 'all') => void
  onCategoryChange: (next: FeedbackCategory | 'all') => void
  onQueryChange: (next: string) => void
  onRefresh: () => void
}) {
  const { locale, t } = useLocale()
  const statusItems: Array<{ id: FeedbackStatus | 'all'; label: string; count: number }> = [
    { id: 'all', label: t('admin:filterAll'), count: counts.total },
    ...FEEDBACK_STATUSES.map((s) => ({
      id: s,
      label: getFeedbackStatusLabel(s, locale),
      count: counts[s],
    })),
  ]

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap gap-1.5">
        {statusItems.map((st) => {
          const active = statusFilter === st.id
          return (
            <button
              key={st.id}
              type="button"
              data-testid={`admin-feedback-filter-${st.id}`}
              onClick={() => onStatusChange(st.id)}
              className={`rounded-[2px] border px-2.5 py-1 text-xs font-medium transition-colors tabular-nums ${
                active
                  ? 'border-[var(--brass)] bg-[var(--bg-elevated)] text-[var(--accent)] shadow-2xs'
                  : 'border-[var(--line)]/70 bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {st.label} · {st.count}
            </button>
          )
        })}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <select
          aria-label={t('admin:feedback.categoryFilterAria')}
          value={categoryFilter}
          onChange={(e) => onCategoryChange(e.target.value as FeedbackCategory | 'all')}
          className="min-h-8 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
        >
          <option value="all">{t('admin:feedback.allCategories')}</option>
          {FEEDBACK_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {getFeedbackCategoryLabel(c, locale)}
            </option>
          ))}
        </select>

        <input
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={t('admin:feedback.searchPlaceholder')}
          className="min-h-8 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--brass)] focus:outline-none sm:max-w-xs"
        />

        <button
          type="button"
          disabled={loading}
          onClick={onRefresh}
          className="btn-secondary min-h-8 px-3 text-xs"
        >
          {t('admin:feedback.refreshBtn')}
        </button>
      </div>
    </div>
  )
}

function FeedbackListColumn({
  items,
  selectedId,
  onSelect,
  className = '',
}: {
  items: readonly FeedbackItem[]
  selectedId: string | null
  onSelect: (item: FeedbackItem) => void
  className?: string
}) {
  const { locale, t } = useLocale()
  return (
    <div className={`flex-col gap-2 ${className || 'flex'}`}>
      {items.map((item) => {
        const active = item.id === selectedId
        return (
          <button
            key={item.id}
            type="button"
            data-testid={`admin-feedback-item-${item.id}`}
            onClick={() => onSelect(item)}
            className={`w-full rounded-[2px] border p-3 text-left transition-colors ${
              active
                ? 'border-[var(--brass)] bg-[var(--bg-elevated)] shadow-xs'
                : 'border-[var(--line)] bg-[var(--bg-panel)]/70 hover:border-[var(--line-ornament)]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5">
                <span className={`rounded-[2px] border px-1.5 py-0.5 text-[10px] font-medium ${STATUS_BADGE_STYLE[item.status]}`}>
                  {getFeedbackStatusLabel(item.status, locale)}
                </span>
                <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
                  {getFeedbackCategoryLabel(item.category, locale)}
                </span>
              </div>
              <span className="text-[10px] text-[var(--ink-muted)] tabular-nums">
                {formatDate(item.createdAt, locale)}
              </span>
            </div>
            <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[var(--ink)]">
              {item.content}
            </p>
            {item.attachments.length > 0 ? (
              <p className="mt-1 text-[10px] text-[var(--crystal)]">
                {t('admin:feedback.attachmentCount', { count: item.attachments.length })}
              </p>
            ) : null}
          </button>
        )
      })}
    </div>
  )
}

function FeedbackDetailTriageForm({
  item,
  busy,
  onSave,
}: {
  item: FeedbackItem
  busy: boolean
  onSave: (id: string, status: FeedbackStatus, adminNote: string | null) => Promise<void>
}) {
  const { locale, t } = useLocale()
  const [status, setStatus] = useState<FeedbackStatus>(item.status)
  const [note, setNote] = useState(item.adminNote ?? '')
  const [savedFlag, setSavedFlag] = useState(false)

  return (
    <div className="relative z-10 flex flex-col gap-2.5 border-t border-[var(--line)] pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="admin-fb-status" className="text-xs font-medium text-[var(--ink)]">
          {t('admin:feedback.statusField')}
        </label>
        <select
          id="admin-fb-status"
          data-testid="admin-feedback-status-select"
          disabled={busy}
          value={status}
          onChange={(e) => setStatus(e.target.value as FeedbackStatus)}
          className="min-h-8 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
        >
          {FEEDBACK_STATUSES.map((s) => (
            <option key={s} value={s}>
              {getFeedbackStatusLabel(s, locale)}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="admin-fb-note" className="mb-1 block text-xs font-medium text-[var(--ink)]">
          {t('admin:feedback.noteField')}
        </label>
        <textarea
          id="admin-fb-note"
          data-testid="admin-feedback-note-input"
          rows={2}
          maxLength={MAX_FEEDBACK_ADMIN_NOTE_LENGTH}
          disabled={busy}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t('admin:feedback.notePlaceholder')}
          className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-2 text-xs text-[var(--ink)] focus:border-[var(--brass)] focus:outline-none"
        />
      </div>
      <div className="flex items-center justify-end gap-2">
        {savedFlag ? (
          <span className="text-xs text-[#166534]">{t('admin:feedback.savedHint')}</span>
        ) : null}
        <button
          type="button"
          disabled={busy}
          data-testid="admin-feedback-save-btn"
          onClick={() => {
            void onSave(item.id, status, note.trim() || null).then(() => {
              setSavedFlag(true)
              window.setTimeout(() => setSavedFlag(false), 1800)
            })
          }}
          className="btn-primary min-h-8 px-4 text-xs"
        >
          {t('common:actions.save')}
        </button>
      </div>
    </div>
  )
}

function FeedbackDetailPane({
  item,
  busy,
  onSave,
  onDeleteRequest,
  onOpenImage,
}: {
  item: FeedbackItem
  busy: boolean
  onSave: (id: string, status: FeedbackStatus, adminNote: string | null) => Promise<void>
  onDeleteRequest: (item: FeedbackItem) => void
  onOpenImage: (url: string) => void
}) {
  const { locale, t } = useLocale()
  const [copied, setCopied] = useState(false)
  const ctxSummary = formatFeedbackContextSummary(item.context)

  const handleCopyContact = async () => {
    if (!item.contact) return
    try {
      await navigator.clipboard.writeText(item.contact)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      // Ignore clipboard failures
    }
  }

  return (
    <article
      data-testid="admin-feedback-detail"
      className="grimoire-card relative flex flex-col gap-4 p-4 sm:p-5"
    >
      <TarotCornerBrackets className="z-0" />
      <div className="relative z-10 flex items-start justify-between gap-2 border-b border-[var(--line)] pb-3">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
          <span className={`rounded-[2px] border px-2 py-0.5 text-[11px] font-medium ${STATUS_BADGE_STYLE[item.status]}`}>
            {getFeedbackStatusLabel(item.status, locale)}
          </span>
          <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-0.5 text-[11px] text-[var(--ink-muted)]">
            {getFeedbackCategoryLabel(item.category, locale)}
          </span>
          <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
            #{item.id.slice(0, 8)} · {formatDate(item.createdAt, locale)}
          </span>
        </div>
        <button
          type="button"
          disabled={busy}
          data-testid="admin-feedback-delete-btn"
          onClick={() => onDeleteRequest(item)}
          className="btn-ghost-danger shrink-0 whitespace-nowrap px-2.5 py-1 text-xs"
        >
          {t('common:actions.delete')}
        </button>
      </div>
      <p className="relative z-10 whitespace-pre-wrap text-sm leading-relaxed text-[var(--ink)]">{item.content}</p>
      <div className="relative z-10 grid gap-2 rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-panel)]/70 p-3 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[var(--ink-muted)]">
            {t('admin:feedback.contactField')}：<strong className="font-medium text-[var(--ink)]">{item.contact ?? t('admin:feedback.noContact')}</strong>
          </span>
          {item.contact ? (
            <button type="button" onClick={() => void handleCopyContact()} className="btn-secondary min-h-6 px-2 text-[11px]">
              {copied ? t('admin:feedback.copied') : t('admin:feedback.copyContact')}
            </button>
          ) : null}
        </div>
        <p className="text-[11px] text-[var(--ink-muted)]">{t('admin:feedback.contextField')}：{ctxSummary || t('admin:feedback.noContext')}</p>
      </div>
      {item.attachments.length > 0 ? (
        <div className="relative z-10 flex flex-wrap gap-2">
          {item.attachments.map((att) => {
            const url = buildFeedbackUploadUrl(att.filename)
            return (
              <button key={att.filename} type="button" onClick={() => onOpenImage(url)} className="h-24 w-28 overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]">
                <img src={url} alt={att.filename} className="size-full object-cover" />
              </button>
            )
          })}
        </div>
      ) : null}
      <FeedbackDetailTriageForm item={item} busy={busy} onSave={onSave} />
    </article>
  )
}

function useAdminFeedbackController(
  onUnauthorized: () => void,
  onCountsChange: (counts: FeedbackCounts) => void,
) {
  const { t } = useLocale()
  const [statusFilter, setStatusFilter] = useState<FeedbackStatus | 'all'>('all')
  const [categoryFilter, setCategoryFilter] = useState<FeedbackCategory | 'all'>('all')
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<FeedbackItem[]>([])
  const [counts, setCounts] = useState<FeedbackCounts>({
    total: 0, new: 0, reviewing: 0, planned: 0, resolved: 0, closed: 0,
  })
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const runFetch = useCallback(async () => {
    try {
      const res = await fetchAdminFeedback({
        status: statusFilter === 'all' ? undefined : statusFilter,
        category: categoryFilter === 'all' ? undefined : categoryFilter,
        q: query.trim() || undefined,
      })
      setItems(res.items)
      setCounts(res.counts)
      onCountsChange(res.counts)
      setSelectedId((prev) =>
        prev && res.items.some((i) => i.id === prev) ? prev : res.items[0]?.id ?? null,
      )
    } catch (err) {
      if (err instanceof FeedbackApiError && err.status === 401) {
        onUnauthorized()
        return
      }
      setErrorMsg(err instanceof Error ? err.message : t('admin:feedback.errLoad'))
    } finally {
      setLoading(false)
    }
  }, [categoryFilter, onCountsChange, onUnauthorized, query, statusFilter, t])

  const loadList = useCallback(async () => {
    setLoading(true)
    setErrorMsg(null)
    await runFetch()
  }, [runFetch])

  useEffect(() => {
    let active = true
    queueMicrotask(() => {
      if (active) void loadList()
    })
    return () => {
      active = false
    }
  }, [loadList])

  return {
    statusFilter, setStatusFilter, categoryFilter, setCategoryFilter, query, setQuery,
    items, setItems, counts, setCounts, selectedId, setSelectedId,
    loading, busy, setBusy, errorMsg, setErrorMsg, loadList,
  }
}

/** Admin feedback triage & screenshot viewer panel inside `/admin`. */
export function AdminFeedbackPanel({
  onUnauthorized,
  onCountsChange,
}: {
  onUnauthorized: () => void
  onCountsChange: (counts: FeedbackCounts) => void
}) {
  const { t } = useLocale()
  const ctrl = useAdminFeedbackController(onUnauthorized, onCountsChange)
  const [pendingDelete, setPendingDelete] = useState<FeedbackItem | null>(null)
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null)
  const [mobileView, setMobileView] = useState<'list' | 'detail'>('list')
  const activeItem = ctrl.items.find((i) => i.id === ctrl.selectedId) ?? ctrl.items[0] ?? null

  const handleSave = async (id: string, status: FeedbackStatus, adminNote: string | null) => {
    ctrl.setBusy(true)
    ctrl.setErrorMsg(null)
    try {
      const res = await updateAdminFeedback(id, { status, adminNote })
      ctrl.setItems((prev) => prev.map((it) => (it.id === id ? res.item : it)))
      ctrl.setCounts(res.counts)
      onCountsChange(res.counts)
    } catch (err) {
      if (err instanceof FeedbackApiError && err.status === 401) return onUnauthorized()
      ctrl.setErrorMsg(err instanceof Error ? err.message : t('admin:feedback.errSave'))
    } finally {
      ctrl.setBusy(false)
    }
  }

  const handleConfirmDelete = async () => {
    if (!pendingDelete || ctrl.busy) return
    const targetId = pendingDelete.id
    ctrl.setBusy(true)
    try {
      const res = await deleteAdminFeedback(targetId)
      setPendingDelete(null)
      setMobileView('list')
      ctrl.setCounts(res.counts)
      onCountsChange(res.counts)
      await ctrl.loadList()
    } catch (err) {
      setPendingDelete(null)
      if (err instanceof FeedbackApiError && err.status === 401) return onUnauthorized()
      ctrl.setErrorMsg(err instanceof Error ? err.message : t('admin:feedback.errDelete'))
    } finally {
      ctrl.setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <FeedbackFilterToolbar
        statusFilter={ctrl.statusFilter}
        categoryFilter={ctrl.categoryFilter}
        query={ctrl.query}
        counts={ctrl.counts}
        loading={ctrl.loading}
        onStatusChange={ctrl.setStatusFilter}
        onCategoryChange={ctrl.setCategoryFilter}
        onQueryChange={ctrl.setQuery}
        onRefresh={() => void ctrl.loadList()}
      />

      {ctrl.errorMsg ? (
        <p className="rounded border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]">
          {ctrl.errorMsg}
        </p>
      ) : null}

      {ctrl.loading ? (
        <GrimoireSkeleton variant="panel" label={t('admin:feedback.loading')} />
      ) : ctrl.items.length === 0 ? (
        <div className="grimoire-card px-6 py-12 text-center text-sm text-[var(--ink-muted)]">
          <DraftingEmptyEmblem variant="scroll" className="mx-auto mb-3 size-11 opacity-75" />
          <p>{t('admin:feedback.empty')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(19rem,0.85fr)_minmax(0,1.55fr)]">
          <FeedbackListColumn
            items={ctrl.items}
            selectedId={activeItem?.id ?? null}
            onSelect={(item) => {
              ctrl.setSelectedId(item.id)
              setMobileView('detail')
            }}
            className={mobileView === 'detail' ? 'hidden lg:flex' : 'flex'}
          />
          {activeItem ? (
            <div
              className={`min-w-0 flex-col gap-2.5 ${
                mobileView === 'list' ? 'hidden lg:flex' : 'flex'
              }`}
            >
              <button
                type="button"
                data-testid="admin-feedback-mobile-back"
                onClick={() => setMobileView('list')}
                className="btn-secondary inline-flex min-h-8 w-fit items-center gap-1.5 px-3 text-xs lg:hidden"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.5}
                  className="size-3.5"
                >
                  <path d="M10 3.5 5.5 8 10 12.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span>{t('admin:feedback.backToList')}</span>
              </button>
              <FeedbackDetailPane
                key={`${activeItem.id}-${activeItem.updatedAt}`}
                item={activeItem}
                busy={ctrl.busy}
                onSave={handleSave}
                onDeleteRequest={setPendingDelete}
                onOpenImage={setLightboxUrl}
              />
            </div>
          ) : null}
        </div>
      )}

      <GrimoireConfirmDialog
        open={pendingDelete !== null}
        dialogKey="delete-feedback-confirm"
        title={t('admin:feedback.deleteTitle')}
        description={t('admin:feedback.deleteDesc', { id: pendingDelete?.id.slice(0, 8) ?? '' })}
        confirmLabel={ctrl.busy ? t('admin:deleting') : t('admin:feedback.deleteTitle')}
        cancelLabel={t('common:actions.cancel')}
        busy={ctrl.busy}
        testId="delete-feedback-confirm-dialog"
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => void handleConfirmDelete()}
      />

      <GrimoireDialog
        open={lightboxUrl !== null}
        dialogKey="admin-feedback-lightbox"
        variant="lightbox"
        zIndexClass="z-50"
        testId="admin-feedback-lightbox"
        ariaLabel={t('admin:feedback.lightboxAria')}
        barePanel
        onBackdropClick={() => setLightboxUrl(null)}
      >
        {lightboxUrl ? (
          <img
            src={lightboxUrl}
            alt={t('admin:feedback.lightboxAria')}
            onClick={() => setLightboxUrl(null)}
            className="max-h-[85vh] max-w-[92vw] rounded-[2px] border border-[var(--brass)] bg-[var(--bg-elevated)] object-contain shadow-xl"
          />
        ) : null}
      </GrimoireDialog>
    </div>
  )
}
