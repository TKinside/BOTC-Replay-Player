import { useEffect } from 'react'
import type {
  QuickReviewScope,
  QuickReviewScopeCounts,
} from '@/lib/importQuickReview'
import { useLocale } from '../../hooks/useLocale'
import type { ImportQueueViewItem } from './ImportQueuePanel'

export interface QuickReviewBarProps {
  scope: QuickReviewScope
  counts: QuickReviewScopeCounts
  currentIndex: number
  totalInScope: number
  currentItem: ImportQueueViewItem | null
  saving: boolean
  onChangeScope: (scope: QuickReviewScope) => void
  onPrev: () => void
  onNext: () => void
  onSaveAndNext: () => void
  onRemoveAndNext: () => void
  onExit: () => void
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  )
}

function getScriptSourceKey(
  source: NonNullable<ImportQueueViewItem['resolvedScript']>['source'],
) {
  switch (source) {
    case 'official-match':
      return 'queue.scriptSource.official' as const
    case 'library-match':
      return 'queue.scriptSource.library' as const
    case 'auto-assembled':
      return 'queue.scriptSource.auto' as const
    default:
      return 'queue.scriptSource.manual' as const
  }
}

/** Sticky focused review toolbar for rapid match-by-match tweaks and saving. */
export function QuickReviewBar({
  scope,
  counts,
  currentIndex,
  totalInScope,
  currentItem,
  saving,
  onChangeScope,
  onPrev,
  onNext,
  onSaveAndNext,
  onRemoveAndNext,
  onExit,
}: QuickReviewBarProps) {
  const { t } = useLocale('import')

  const hasPrev = currentIndex > 0
  const hasNext = currentIndex >= 0 && currentIndex < totalInScope - 1
  const warnCount =
    currentItem?.draft?.issues.filter((i) => i.severity === 'warning').length ?? 0
  const isSavedClean =
    currentItem?.status === 'saved' && !currentItem.dirty

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key === 'Enter') {
        if (currentItem?.draft && !saving) {
          e.preventDefault()
          onSaveAndNext()
        }
        return
      }
      if (isEditableTarget(e.target)) return
      if (e.key === '[' || (e.altKey && e.key === 'ArrowLeft')) {
        if (hasPrev) {
          e.preventDefault()
          onPrev()
        }
      } else if (e.key === ']' || (e.altKey && e.key === 'ArrowRight')) {
        if (hasNext) {
          e.preventDefault()
          onNext()
        }
      } else if (e.key === 'Escape') {
        e.preventDefault()
        onExit()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    currentItem?.draft,
    hasNext,
    hasPrev,
    onExit,
    onNext,
    onPrev,
    onSaveAndNext,
    saving,
  ])

  const primaryLabel = saving
    ? t('queue.importing')
    : currentItem?.status === 'saved'
      ? currentItem.dirty
        ? t('quickReview.saveEditAndNext')
        : t('quickReview.savedSkipNext')
      : t('quickReview.saveAndNext')

  return (
    <div
      data-testid="quick-review-bar"
      className="grimoire-sheet sticky top-2 z-20 flex flex-col gap-2.5 border-[var(--brass)]/75 bg-[var(--bg-elevated)]/95 p-3 shadow-sm backdrop-blur-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span
            data-testid="quick-review-progress"
            className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)] tabular-nums"
          >
            <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--accent)]" />
            {totalInScope > 0 && currentIndex >= 0
              ? t('quickReview.progress', {
                  current: currentIndex + 1,
                  total: totalInScope,
                })
              : t('quickReview.progressEmpty')}
          </span>
          <div className="flex flex-wrap items-center gap-1">
            {(['unsaved', 'warnings', 'all'] as const).map((s) => {
              const active = scope === s
              return (
                <button
                  key={s}
                  type="button"
                  data-testid={`quick-review-scope-${s}`}
                  onClick={() => onChangeScope(s)}
                  className={`min-h-7 rounded-[2px] border px-2 text-[11px] tabular-nums transition-colors ${
                    active
                      ? 'border-[var(--brass)] bg-[var(--bg-panel)] font-medium text-[var(--ink)]'
                      : 'border-[var(--line)] bg-transparent text-[var(--ink-muted)] hover:border-[var(--brass)]/50'
                  }`}
                >
                  {t(`quickReview.scopes.${s}`)} ({counts[s]})
                </button>
              )
            })}
          </div>
        </div>

        <button
          type="button"
          data-testid="quick-review-exit-btn"
          onClick={onExit}
          className="btn-secondary min-h-8 px-2.5 text-xs"
        >
          {t('quickReview.exitBtn')}
        </button>
      </div>

      {totalInScope === 0 || !currentItem ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--good)]/40 bg-[var(--good)]/10 px-3 py-2 text-xs text-[var(--good)]">
          <span>{t('quickReview.scopeComplete')}</span>
          <div className="flex flex-wrap items-center gap-2">
            {scope !== 'all' && counts.all > 0 && (
              <button
                type="button"
                onClick={() => onChangeScope('all')}
                className="font-medium underline underline-offset-2"
              >
                {t('quickReview.switchToAllBtn', { count: counts.all })}
              </button>
            )}
            <button
              type="button"
              onClick={onExit}
              className="font-medium underline underline-offset-2"
            >
              {t('quickReview.exitBtn')}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
            <span className="max-w-xs truncate font-medium text-[var(--ink)]">
              {currentItem.label}
            </span>
            {currentItem.resolvedScript && (
              <span className="shrink-0 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)]">
                {t(getScriptSourceKey(currentItem.resolvedScript.source))} ·{' '}
                {currentItem.resolvedScript.snapshot.name}
              </span>
            )}
            {currentItem.status === 'saved' && (
              <span className="shrink-0 rounded-[2px] border border-[var(--good)]/45 bg-[var(--good)]/10 px-1.5 py-0.5 text-[10px] text-[var(--good)]">
                {t('queue.status.saved')}
              </span>
            )}
            {currentItem.status === 'saved' && currentItem.dirty && (
              <span
                data-testid="quick-review-dirty-badge"
                className="shrink-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--brass)]/10 px-1.5 py-0.5 text-[10px] text-[var(--ink)]"
              >
                {t('queue.dirtyBadge')}
              </span>
            )}
            {warnCount > 0 && (
              <span className="shrink-0 rounded-[2px] border border-amber-600/45 bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-900">
                {t('queue.issuesBadge', { count: warnCount })}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={!hasPrev || saving}
              data-testid="quick-review-prev-btn"
              onClick={onPrev}
              className="btn-secondary min-h-8 px-2.5 text-xs disabled:opacity-45"
            >
              {t('quickReview.prevBtn')}
            </button>
            <button
              type="button"
              disabled={!hasNext || saving}
              data-testid="quick-review-next-btn"
              onClick={onNext}
              className="btn-secondary min-h-8 px-2.5 text-xs disabled:opacity-45"
            >
              {t('quickReview.nextBtn')}
            </button>
            <button
              type="button"
              disabled={saving || (isSavedClean && !hasNext)}
              data-testid="quick-review-save-next-btn"
              onClick={onSaveAndNext}
              className="btn-primary min-h-8 px-3 text-xs disabled:opacity-50"
            >
              {primaryLabel}
            </button>
            <button
              type="button"
              disabled={saving}
              data-testid="quick-review-remove-btn"
              onClick={onRemoveAndNext}
              className="btn-secondary min-h-8 px-2.5 text-xs text-[var(--accent)] disabled:opacity-50"
            >
              {t('quickReview.removeBtn')}
            </button>
          </div>
        </div>
      )}

      <p className="text-[10px] text-[var(--ink-muted)]">
        {t('quickReview.shortcutHint')}
      </p>
    </div>
  )
}
