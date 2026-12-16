import { useEffect, useId, useState, type ReactNode } from 'react'
import { useLocale } from '../hooks/useLocale'
import { GrimoireDialog } from './motion/GrimoireDialog'

export type ScriptImportFeedback = {
  /** One-line result for the chip / status. */
  summary: string
  /** Soft warnings; shown only after tapping the tip. */
  warnings?: string[]
  /** True when import failed (errors in details or summary). */
  failed?: boolean
}

type Props = {
  disabled?: boolean
  onImportJson: (text: string) => Promise<ScriptImportFeedback>
  /** Optional leading actions shown beside 「导入剧本 JSON」. */
  leadingActions?: ReactNode
  /** Optional extra toolbar controls shown on the right side. */
  headerActions?: ReactNode
  /** Optional custom toolbar renderer keeping the hidden file input mounted outside popovers. */
  renderToolbar?: (ctx: {
    openFilePicker: () => void
    busy: boolean
    feedbackChip: ReactNode
  }) => ReactNode
  /** Seating circle (or other table content) below the import control. */
  children: ReactNode
}

/**
 * 「导入」at the top-left of the 圆桌 tab content.
 * Import tips/warnings surface as a chip beside the button (no screen flood).
 */
export function ScriptJsonImport({
  disabled,
  onImportJson,
  leadingActions,
  headerActions,
  renderToolbar,
  children,
}: Props) {
  const { t } = useLocale()
  const [feedback, setFeedback] = useState<ScriptImportFeedback | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const fileInputId = useId()

  const warningCount = feedback?.warnings?.length ?? 0
  const showTip =
    feedback != null && (feedback.failed || warningCount > 0)

  useEffect(() => {
    if (!detailOpen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDetailOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [detailOpen])

  async function importFile(file: File) {
    setBusy(true)
    setFeedback(null)
    setDetailOpen(false)
    try {
      const text = await file.text()
      setFeedback(await onImportJson(text))
    } catch (e) {
      setFeedback({
        summary: e instanceof Error ? e.message : t('editor:scriptImport.importFailed'),
        failed: true,
      })
    } finally {
      setBusy(false)
    }
  }

  const openFilePicker = () => {
    setFeedback(null)
    setDetailOpen(false)
    const el = document.getElementById(fileInputId) as HTMLInputElement | null
    el?.click()
  }

  const feedbackChip = showTip ? (
    <button
      type="button"
      onClick={() => setDetailOpen(true)}
      className={`min-h-8 shrink-0 rounded border px-2 py-1 text-[11px] leading-none shadow-xs touch-manipulation ${
        feedback?.failed
          ? 'border-[var(--danger)]/70 bg-[var(--bg-elevated)] text-[var(--danger)]'
          : 'border-[var(--brass)]/70 bg-[var(--bg-elevated)] text-[var(--accent-soft)]'
      }`}
      aria-label={
        feedback?.failed
          ? t('editor:scriptImport.viewErrorsAria')
          : t('editor:scriptImport.viewWarningsAria', { count: warningCount })
      }
      title={feedback?.summary}
    >
      {feedback?.failed
        ? t('editor:scriptImport.chipFail', {
            detail: String(
              warningCount || t('editor:scriptImport.chipFailView'),
            ),
          })
        : t('editor:scriptImport.chipTip', { count: warningCount })}
    </button>
  ) : null

  return (
    <div className="flex flex-col gap-2.5 sm:gap-3">
      <input
        id={fileInputId}
        type="file"
        accept="application/json,.json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0]
          e.target.value = ''
          if (!file) return
          void importFile(file)
        }}
      />

      {renderToolbar ? (
        renderToolbar({ openFilePicker, busy, feedbackChip })
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-2">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            {leadingActions}
            <button
              type="button"
              disabled={disabled || busy}
              aria-label={t('editor:scriptImport.importJsonAria')}
              title={t('editor:scriptImport.importJsonTitle')}
              onClick={openFilePicker}
              className="btn-secondary min-h-8 shrink-0 px-2.5 py-1 text-xs font-medium leading-none shadow-xs sm:min-h-9 sm:px-3 sm:py-1.5"
            >
              {busy
                ? t('editor:scriptImport.importing')
                : t('editor:scriptImport.importJson')}
            </button>
            {feedbackChip}
          </div>

          {headerActions && (
            <div className="flex flex-wrap items-center gap-2">
              {headerActions}
            </div>
          )}
        </div>
      )}

      {children}

      {feedback && !showTip && (
        <p
          role="status"
          className="w-full text-sm text-[var(--ink-muted)]"
        >
          {feedback.summary}
        </p>
      )}

      <GrimoireDialog
        open={Boolean(detailOpen && feedback)}
        dialogKey="script-import-detail-dialog"
        variant="center"
        zIndexClass="z-40"
        ariaLabelledBy="import-tip-title"
        onBackdropClick={() => setDetailOpen(false)}
        panelClassName="max-h-[80dvh] w-full max-w-md overflow-hidden"
      >
        {feedback ? (
          <>
            <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] px-4 py-3">
              <div className="min-w-0">
                <h3 id="import-tip-title" className="heading-card">
                  {feedback.failed
                    ? t('editor:scriptImport.dialogFail')
                    : t('editor:scriptImport.dialogTip')}
                </h3>
                <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
                  {feedback.summary}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailOpen(false)}
                className="btn-ghost min-h-10 shrink-0 px-2 text-sm"
                aria-label={t('editor:scriptImport.close')}
              >
                {t('editor:scriptImport.close')}
              </button>
            </div>
            <div className="max-h-[min(60dvh,28rem)] overflow-y-auto overscroll-contain px-4 py-3">
              {warningCount > 0 ? (
                <ul className="flex flex-col gap-2 text-sm leading-snug text-[var(--accent-soft)]">
                  {feedback.warnings!.map((line, i) => (
                    <li key={`${i}-${line.slice(0, 24)}`}>{line}</li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-[var(--ink-muted)]">
                  {feedback.summary}
                </p>
              )}
            </div>
          </>
        ) : null}
      </GrimoireDialog>
    </div>
  )
}
