import { useEffect } from 'react'
import { useIsPresent } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireDialog } from './GrimoireDialog'

export interface GrimoireConfirmDialogProps {
  open: boolean
  dialogKey: string
  title: string
  description: string
  confirmLabel?: string
  cancelLabel?: string
  tone?: 'danger' | 'primary'
  busy?: boolean
  onConfirm: () => void
  onCancel: () => void
  testId?: string
}

function ConfirmDialogBody({
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone,
  busy,
  onConfirm,
  onCancel,
}: {
  title: string
  description: string
  confirmLabel: string
  cancelLabel: string
  tone: 'danger' | 'primary'
  busy: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  const isPresent = useIsPresent()

  useEffect(() => {
    if (!isPresent || busy) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onCancel()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [isPresent, busy, onCancel])

  return (
    <div className="relative p-5 sm:p-6">
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col gap-3">
        <h3 className="heading-card flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`size-1.5 rotate-45 ${
              tone === 'danger' ? 'bg-[var(--danger)]' : 'bg-[var(--accent)]'
            }`}
          />
          {title}
        </h3>
        <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
          {description}
        </p>
        <div className="mt-1 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            data-testid="confirm-dialog-cancel"
            onClick={onCancel}
            className="btn-secondary min-h-9 px-3.5 text-xs"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            data-testid="confirm-dialog-confirm"
            onClick={onConfirm}
            className={`${
              tone === 'danger' ? 'btn-danger' : 'btn-primary'
            } min-h-9 px-4 text-xs`}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )
}

/**
 * 1px copperplate confirmation modal backed by `GrimoireDialog`, replacing
 * native `window.confirm()` dialogs across desktop and mobile.
 */
export function GrimoireConfirmDialog({
  open,
  dialogKey,
  title,
  description,
  confirmLabel,
  cancelLabel,
  tone = 'danger',
  busy = false,
  onConfirm,
  onCancel,
  testId = 'confirm-dialog',
}: GrimoireConfirmDialogProps) {
  const { t } = useTranslation('common')
  return (
    <GrimoireDialog
      open={open}
      dialogKey={dialogKey}
      variant="center"
      zIndexClass="z-50"
      testId={testId}
      ariaLabel={title}
      panelClassName="w-full max-w-sm"
      onBackdropClick={() => {
        if (!busy) onCancel()
      }}
    >
      <ConfirmDialogBody
        title={title}
        description={description}
        confirmLabel={confirmLabel ?? t('actions.confirm')}
        cancelLabel={cancelLabel ?? t('actions.cancel')}
        tone={tone}
        busy={busy}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />
    </GrimoireDialog>
  )
}
