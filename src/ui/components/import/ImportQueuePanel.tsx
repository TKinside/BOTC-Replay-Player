import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { ImportedSourceFileMeta } from '@/lib/importWorkspace'
import type { ImageSlice } from '@/lib/longImageSlicer'
import type { ImportedReplayDraft } from '@/lib/replayImportParser'
import type { ResolvedImportScript } from '@/lib/replayImportScriptResolver'
import { useLocale } from '../../hooks/useLocale'
import { ProcessProgressCard } from '../motion/ProcessProgressCard'

export type QueueStatusFilter =
  | 'all'
  | 'ready'
  | 'warnings'
  | 'error'
  | 'pending'
  | 'saved'

export interface ImportQueueViewItem {
  id: string
  label: string
  files: File[]
  slices: ImageSlice[]
  status: 'pending' | 'slicing' | 'recognizing' | 'ready' | 'error' | 'saved'
  progressText?: string
  error?: string
  draft?: ImportedReplayDraft
  resolvedScript?: ResolvedImportScript
  selected: boolean
  dirty?: boolean
  savedMatchId?: string
  sourceFiles?: ImportedSourceFileMeta[]
}

export type QueuePersistState = 'idle' | 'saved' | 'quota-text-only' | 'error'

export interface ImportQueuePanelProps {
  queue: readonly ImportQueueViewItem[]
  activeItemId: string | null
  runningByok: boolean
  saving: boolean
  autoSaveClean: boolean
  autoSavedCount: number
  quotaPausedReason: string | null
  savedNotice: { count: number; lastId?: string } | null
  persistState?: QueuePersistState
  restoredCount?: number
  onDismissRestored?: () => void
  onChangeAutoSaveClean: (next: boolean) => void
  onSelectActive: (id: string) => void
  onToggleSelected: (id: string, selected: boolean) => void
  onRemoveItem: (id: string) => void
  onRetryItems: (ids: string[]) => void
  onStartOrResume: () => void
  onPause: () => void
  onSaveCurrent: () => void
  onSaveSelected: () => void
  onSaveAllClean: () => void
  onClearSaved?: () => void
  onClearQueue: () => void
  onEnterQuickReview?: () => void
  onOpenLastMatch: (id: string) => void
  onNavigateHome: (e: React.MouseEvent<HTMLAnchorElement>) => void
}

function getWarningCount(item: ImportQueueViewItem): number {
  return item.draft?.issues.filter((i) => i.severity === 'warning').length ?? 0
}

function scriptSourceLabelKey(source: ResolvedImportScript['source']) {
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

/** High-density queue manager designed for 100+ imported replay images. */
export function ImportQueuePanel({
  queue,
  activeItemId,
  runningByok,
  saving,
  autoSaveClean,
  autoSavedCount,
  quotaPausedReason,
  savedNotice,
  persistState = 'idle',
  restoredCount = 0,
  onDismissRestored,
  onChangeAutoSaveClean,
  onSelectActive,
  onToggleSelected,
  onRemoveItem,
  onRetryItems,
  onStartOrResume,
  onPause,
  onSaveCurrent,
  onSaveSelected,
  onSaveAllClean,
  onClearSaved,
  onClearQueue,
  onEnterQuickReview,
  onOpenLastMatch,
  onNavigateHome,
}: ImportQueuePanelProps) {
  const { t } = useLocale('import')
  const [filter, setFilter] = useState<QueueStatusFilter>('all')

  const counts = useMemo(() => {
    let saved = 0
    let ready = 0
    let warnings = 0
    let error = 0
    let pending = 0
    let cleanReady = 0
    let selectedReady = 0

    for (const item of queue) {
      const warnCount = getWarningCount(item)
      if (item.status === 'saved') {
        saved += 1
      } else if (item.status === 'ready') {
        ready += 1
        if (warnCount > 0) warnings += 1
        else cleanReady += 1
        if (item.selected && item.draft) selectedReady += 1
      } else if (item.status === 'error') {
        error += 1
      } else {
        pending += 1
      }
    }
    return {
      all: queue.length,
      saved,
      ready,
      warnings,
      error,
      pending,
      cleanReady,
      selectedReady,
      done: saved + ready,
    }
  }, [queue])

  const failedIds = useMemo(
    () => queue.filter((q) => q.status === 'error').map((q) => q.id),
    [queue],
  )
  const pendingOrErrorCount = counts.pending + counts.error

  const filteredQueue = useMemo(() => {
    return queue.filter((item) => {
      if (filter === 'all') return true
      if (filter === 'saved') return item.status === 'saved'
      if (filter === 'ready') return item.status === 'ready'
      if (filter === 'warnings') return item.status === 'ready' && getWarningCount(item) > 0
      if (filter === 'error') return item.status === 'error'
      return item.status === 'pending' || item.status === 'slicing' || item.status === 'recognizing'
    })
  }, [filter, queue])

  const activeItem = queue.find((item) => item.id === activeItemId) ?? null
  const reviewableCount = queue.filter(
    (q) => q.draft && (q.status === 'ready' || q.status === 'saved'),
  ).length
  const cleanSavedCount = queue.filter((q) => q.status === 'saved' && !q.dirty).length
  const progressPct =
    counts.all > 0 ? Math.min(100, Math.round(((counts.saved + counts.ready + counts.error) / counts.all) * 100)) : 0
  const processingItem =
    queue.find((item) => item.status === 'slicing' || item.status === 'recognizing') ?? null
  const showProcessCard = runningByok || processingItem !== null
  const activeProcessStageIndex =
    processingItem?.status === 'slicing'
      ? 0
      : processingItem?.status === 'recognizing'
        ? 1
        : 2
  const processDetail = processingItem
    ? processingItem.progressText
      ? `${processingItem.label} · ${processingItem.progressText}`
      : processingItem.label
    : undefined

  return (
    <div className="grimoire-sheet p-3">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="heading-card flex items-center gap-1.5">
            <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--crystal)]" />
            {t('steps.s3')} · {t('queue.title', { count: queue.length })}
          </h3>
          <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
            {t('queue.selectedCount', { count: counts.selectedReady })}
          </span>
          {autoSavedCount > 0 && (
            <span
              data-testid="import-auto-saved-badge"
              className="rounded-[2px] border border-[var(--good)]/40 bg-[var(--good)]/10 px-1.5 py-0.5 text-[10px] text-[var(--good)] tabular-nums"
            >
              {t('queue.autoSavedCounter', { count: autoSavedCount })}
            </span>
          )}
          {persistState !== 'idle' && (
            <span
              data-testid="import-persist-status"
              className={`rounded-[2px] border px-1.5 py-0.5 text-[10px] ${
                persistState === 'saved'
                  ? 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)]'
                  : 'border-[var(--accent)]/45 bg-[var(--accent)]/10 text-[var(--accent)]'
              }`}
            >
              {persistState === 'saved'
                ? t('queue.persistSaved')
                : persistState === 'quota-text-only'
                  ? t('queue.persistQuotaTextOnly')
                  : t('queue.persistError')}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <label className="mr-1 flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--ink)] select-none">
            <input
              type="checkbox"
              data-testid="import-auto-save-toggle"
              checked={autoSaveClean}
              onChange={(e) => onChangeAutoSaveClean(e.target.checked)}
              className="accent-[var(--good)]"
            />
            <span>{t('queue.autoSaveClean')}</span>
          </label>

          {runningByok ? (
            <button
              type="button"
              onClick={onPause}
              className="btn-secondary min-h-8 px-2.5 text-xs text-[var(--accent)]"
            >
              {t('byok.cancelBtn')}
            </button>
          ) : (
            pendingOrErrorCount > 0 && (
              <button
                type="button"
                onClick={onStartOrResume}
                className="btn-secondary min-h-8 px-2.5 text-xs text-[var(--crystal)]"
              >
                {t('byok.resumeBtn', { count: pendingOrErrorCount })}
              </button>
            )
          )}

          {failedIds.length > 0 && !runningByok && (
            <button
              type="button"
              data-testid="import-retry-failed-btn"
              onClick={() => onRetryItems(failedIds)}
              className="btn-secondary min-h-8 px-2.5 text-xs"
            >
              {t('queue.retryAllFailed', { count: failedIds.length })}
            </button>
          )}

          {onEnterQuickReview && reviewableCount > 0 && (
            <button
              type="button"
              data-testid="import-enter-quick-review-btn"
              onClick={onEnterQuickReview}
              className="btn-secondary min-h-8 px-2.5 text-xs text-[var(--brass)]"
            >
              {t('queue.enterQuickReview', { count: reviewableCount })}
            </button>
          )}

          {counts.cleanReady > 0 && (
            <button
              type="button"
              disabled={saving}
              data-testid="import-save-clean-btn"
              onClick={onSaveAllClean}
              className="btn-primary min-h-8 px-3 text-xs disabled:opacity-50"
            >
              {saving ? t('queue.importing') : t('queue.saveAllClean', { count: counts.cleanReady })}
            </button>
          )}

          {activeItem?.draft && (activeItem.status !== 'saved' || activeItem.dirty) && (
            <button
              type="button"
              disabled={saving}
              data-testid="import-save-current-btn"
              onClick={onSaveCurrent}
              className="btn-primary min-h-8 px-3 text-xs disabled:opacity-50"
            >
              {saving
                ? t('queue.importing')
                : activeItem.status === 'saved'
                  ? t('queue.updateCurrent')
                  : t('queue.importCurrent')}
            </button>
          )}

          {counts.selectedReady > 1 && (
            <button
              type="button"
              disabled={saving}
              data-testid="import-save-selected-btn"
              onClick={onSaveSelected}
              className="btn-primary min-h-8 px-3 text-xs disabled:opacity-50"
            >
              {saving
                ? t('queue.importing')
                : t('queue.importSelected', { count: counts.selectedReady })}
            </button>
          )}

          {cleanSavedCount > 0 && onClearSaved && (
            <button
              type="button"
              data-testid="import-clear-saved-btn"
              onClick={onClearSaved}
              className="btn-secondary min-h-8 px-2.5 text-xs"
            >
              {t('queue.clearSavedBtn', { count: cleanSavedCount })}
            </button>
          )}

          <button
            type="button"
            onClick={onClearQueue}
            className="btn-secondary min-h-8 px-2.5 text-xs"
          >
            {t('queue.clearBtn')}
          </button>
        </div>
      </div>

      {/* Summary & progress bar */}
      <div className="mb-2.5 flex flex-col gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--ink-muted)] tabular-nums">
          <span>
            {t('queue.progressSummary', {
              saved: counts.saved,
              ready: counts.ready,
              error: counts.error,
              pending: counts.pending,
            })}
          </span>
          <span>{progressPct}%</span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-[2px] bg-[var(--bg-deep)]">
          <div
            className="h-full bg-[var(--crystal)] transition-[width] duration-300"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </div>

      {restoredCount > 0 && (
        <div
          data-testid="import-restored-banner"
          className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--brass)]/50 bg-[var(--brass)]/10 px-3 py-1.5 text-xs text-[var(--ink)]"
        >
          <span>{t('queue.restoredBanner', { count: restoredCount })}</span>
          {onDismissRestored && (
            <button
              type="button"
              aria-label={t('queue.dismissRestoredAria')}
              onClick={onDismissRestored}
              className="px-1 text-[var(--ink-muted)] hover:text-[var(--accent)]"
            >
              ×
            </button>
          )}
        </div>
      )}

      {quotaPausedReason && (
        <div
          data-testid="import-quota-paused-banner"
          className="mb-2.5 rounded-[2px] border border-[var(--accent)]/45 bg-[var(--accent)]/10 px-3 py-2 text-xs text-[var(--ink)]"
        >
          <p className="font-medium text-[var(--accent)]">{t('byok.quotaPausedTitle')}</p>
          <p className="mt-0.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
            {t('byok.quotaPausedDesc')}
          </p>
          <p className="mt-1 break-words font-mono text-[10px] text-[var(--accent)]">
            {quotaPausedReason}
          </p>
        </div>
      )}

      {savedNotice && (
        <div
          data-testid="import-saved-banner"
          className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--good)]/45 bg-[var(--good)]/10 px-3 py-2 text-xs text-[var(--good)]"
        >
          <span>{t('queue.savedBanner', { count: savedNotice.count })}</span>
          <div className="flex items-center gap-2">
            {savedNotice.lastId && (
              <button
                type="button"
                data-testid="import-open-saved-match-btn"
                onClick={() => onOpenLastMatch(savedNotice.lastId!)}
                className="font-medium underline underline-offset-2"
              >
                {t('queue.openLastMatch')}
              </button>
            )}
            <Link
              to="/"
              onClick={onNavigateHome}
              className="underline underline-offset-2"
            >
              {t('queue.goMatches')}
            </Link>
          </div>
        </div>
      )}

      {/* Status filter pills */}
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        {(['all', 'ready', 'warnings', 'error', 'pending', 'saved'] as const).map((key) => {
          const active = filter === key
          const count = counts[key]
          return (
            <button
              key={key}
              type="button"
              data-testid={`import-queue-filter-${key}`}
              onClick={() => setFilter(key)}
              className={`min-h-7 rounded-[2px] border px-2 text-[11px] tabular-nums transition-colors ${
                active
                  ? 'border-[var(--brass)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                  : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:border-[var(--brass)]/50'
              }`}
            >
              {t(`queue.filters.${key}`)} ({count})
            </button>
          )
        })}
      </div>

      {/* Active AI import process card */}
      {showProcessCard ? (
        <div className="mb-2.5">
          <ProcessProgressCard
            testId="import-byok-process-card"
            title={t('queue.processTitle')}
            detail={processDetail}
            stages={[
              { id: 'slice', label: t('queue.stageSlice') },
              { id: 'recognize', label: t('queue.stageRecognize') },
              { id: 'assemble', label: t('queue.stageAssemble') },
            ]}
            activeStageIndex={activeProcessStageIndex}
            ratio={counts.all > 0 ? progressPct / 100 : undefined}
            accent="crystal"
            onCancel={runningByok ? onPause : undefined}
            cancelLabel={t('byok.cancelBtn')}
            compact
          />
        </div>
      ) : null}

      {/* Compact vertical scrollable list */}
      {filteredQueue.length === 0 ? (
        <p className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/35 px-3 py-4 text-center text-xs text-[var(--ink-muted)]">
          {t('queue.emptyFilter')}
        </p>
      ) : (
        <ul
          data-testid="import-queue-list"
          className="flex max-h-72 flex-col divide-y divide-[var(--line)]/65 overflow-y-auto rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)]/60"
        >
          {filteredQueue.map((item) => {
            const isCurrent = activeItemId === item.id
            const warnCount = getWarningCount(item)
            return (
              <li
                key={item.id}
                data-testid={`import-queue-row-${item.id}`}
                className={`flex flex-col gap-1 px-2.5 py-2 text-xs transition-colors ${
                  isCurrent ? 'bg-[var(--bg-panel)] ring-1 ring-inset ring-[var(--brass)]/70' : ''
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="checkbox"
                    checked={item.selected}
                    disabled={!item.draft || item.status === 'saved'}
                    onChange={(e) => onToggleSelected(item.id, e.target.checked)}
                    className="shrink-0 accent-[var(--brass)]"
                  />
                  <button
                    type="button"
                    onClick={() => onSelectActive(item.id)}
                    className="min-w-0 flex-1 truncate text-left font-medium text-[var(--ink)] hover:text-[var(--accent)]"
                  >
                    {item.label}
                  </button>
                  {item.resolvedScript && (
                    <span
                      data-testid={`import-queue-script-badge-${item.id}`}
                      className={`shrink-0 rounded-[2px] border px-1.5 py-0.5 text-[10px] ${
                        item.resolvedScript.source === 'auto-assembled'
                          ? 'border-[var(--brass)]/55 bg-[var(--brass)]/10 text-[var(--ink)]'
                          : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)]'
                      }`}
                    >
                      {t(scriptSourceLabelKey(item.resolvedScript.source))} · {item.resolvedScript.snapshot.name}
                    </span>
                  )}
                  <span
                    className={`shrink-0 rounded-[2px] border px-1.5 py-0.5 text-[10px] ${
                      item.status === 'saved'
                        ? 'border-[var(--good)]/45 bg-[var(--good)]/10 text-[var(--good)]'
                        : item.status === 'error'
                          ? 'border-[var(--accent)]/45 bg-[var(--accent)]/10 text-[var(--accent)]'
                          : item.status === 'ready'
                            ? 'border-[var(--crystal)]/45 bg-[var(--crystal)]/10 text-[var(--crystal)]'
                            : 'border-[var(--line)] text-[var(--ink-muted)]'
                    }`}
                  >
                    {t(`queue.status.${item.status}`)}
                  </span>
                  {item.status === 'saved' && item.dirty && (
                    <span className="shrink-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--brass)]/10 px-1.5 py-0.5 text-[10px] text-[var(--ink)]">
                      {t('queue.dirtyBadge')}
                    </span>
                  )}
                  {warnCount > 0 && (
                    <span className="shrink-0 rounded-[2px] border border-amber-600/45 bg-amber-50 px-1.5 py-0.5 text-[10px] text-amber-900">
                      {t('queue.issuesBadge', { count: warnCount })}
                    </span>
                  )}
                  {item.status === 'error' && !runningByok && (
                    <button
                      type="button"
                      onClick={() => onRetryItems([item.id])}
                      className="shrink-0 text-[11px] font-medium text-[var(--crystal)] underline"
                    >
                      {t('queue.retryBtn')}
                    </button>
                  )}
                  <button
                    type="button"
                    aria-label={t('queue.removeBtn')}
                    onClick={() => onRemoveItem(item.id)}
                    className="shrink-0 px-1 text-[var(--ink-muted)] hover:text-[var(--accent)]"
                  >
                    ×
                  </button>
                </div>
                {item.progressText && (
                  <p className="pl-5 text-[11px] text-[var(--crystal)]">{item.progressText}</p>
                )}
                {item.error && (
                  <p className="break-words pl-5 text-[11px] leading-relaxed text-[var(--accent)]">
                    {item.error}
                  </p>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
