import { useEffect, useRef } from 'react'
import {
  formatMaintenanceEta,
  isMaintenanceOverdue,
  shouldShowMaintenanceNotice,
  writeMaintenanceAck,
} from '@/lib/siteMaintenance'
import type { SiteMaintenanceState } from '@/lib/accountContent'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireDialog } from '../motion/GrimoireDialog'
import { MaintenanceOrrery } from './MaintenanceOrrery'

export interface MaintenanceNoticeDialogProps {
  maintenance: SiteMaintenanceState | null
  ackStartedAt: string | null
  onAcknowledge: (startedAt: string) => void
}

/**
 * One-time full-screen maintenance explanation dialog shown once per `startedAt`.
 * Uses the compact celestial orrery visual and immediately yields to local-only usage.
 */
export function MaintenanceNoticeDialog({
  maintenance,
  ackStartedAt,
  onAcknowledge,
}: MaintenanceNoticeDialogProps) {
  const { locale, t } = useLocale()
  const motionOn = useMotionEnabled()
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const open = shouldShowMaintenanceNotice(maintenance, ackStartedAt)

  const handleClose = () => {
    if (!maintenance) return
    writeMaintenanceAck(maintenance.startedAt)
    onAcknowledge(maintenance.startedAt)
  }

  useEffect(() => {
    if (!open) return
    const raf = window.requestAnimationFrame(() => {
      buttonRef.current?.focus()
    })
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        if (maintenance) {
          writeMaintenanceAck(maintenance.startedAt)
          onAcknowledge(maintenance.startedAt)
        }
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      window.cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [maintenance, onAcknowledge, open])

  const eta = maintenance
    ? formatMaintenanceEta(maintenance.expectedEndAt, locale)
    : null
  const overdue = isMaintenanceOverdue(maintenance)

  return (
    <GrimoireDialog
      open={open}
      dialogKey={`maintenance-notice-${maintenance?.startedAt ?? 'none'}`}
      variant="center"
      zIndexClass="z-50"
      testId="maintenance-notice-dialog"
      ariaLabelledBy="maintenance-notice-title"
      panelClassName="relative w-full max-w-[440px] p-6 sm:p-7"
      onBackdropClick={handleClose}
    >
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col items-center text-center">
        <div className="mb-3 h-[220px] w-[220px] sm:h-[260px] sm:w-[260px]">
          <MaintenanceOrrery
            variant="compact"
            animated={motionOn}
            className="h-full w-full"
          />
        </div>

        <h2
          id="maintenance-notice-title"
          className="font-manuscript text-xl font-semibold tracking-wide text-[var(--ink)]"
        >
          {t('common:maintenance.dialogTitle')}
        </h2>

        <p className="mt-2 max-w-[340px] text-sm leading-relaxed text-[var(--ink-muted)]">
          {maintenance?.message || t('common:maintenance.dialogDefaultDesc')}
        </p>

        <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
          {overdue ? (
            <span className="rounded-[2px] border border-[var(--brass)]/50 bg-[var(--brass)]/10 px-2.5 py-1 text-xs text-[var(--ink)]">
              {t('common:maintenance.overdueLabel')}
            </span>
          ) : eta ? (
            <span className="rounded-[2px] border border-[var(--brass)]/50 bg-[var(--brass)]/10 px-2.5 py-1 text-xs text-[var(--ink)] tabular-nums">
              {t('common:maintenance.etaChip', { time: eta })}
            </span>
          ) : null}
        </div>

        <button
          ref={buttonRef}
          type="button"
          data-testid="maintenance-notice-continue-btn"
          onClick={handleClose}
          className="btn-primary mt-5 min-h-10 w-full max-w-[260px] px-5 text-sm touch-manipulation"
        >
          {t('common:maintenance.continueLocalBtn')}
        </button>

        <p className="mt-2.5 text-xs text-[var(--ink-muted)]">
          {t('common:maintenance.localSafeHint')}
        </p>
      </div>
    </GrimoireDialog>
  )
}
