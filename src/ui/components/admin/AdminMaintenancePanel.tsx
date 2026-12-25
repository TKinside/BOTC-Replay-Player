import { useCallback, useEffect, useState } from 'react'
import { useLocale } from '../../hooks/useLocale'
import {
  AuthApiError,
  fetchAdminMaintenance,
  updateAdminMaintenance,
  type AdminMaintenanceState,
} from '../../lib/authApi'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireConfirmDialog } from '../motion/GrimoireConfirmDialog'

function toDateTimeLocalValue(iso: string | null): string {
  if (!iso) return ''
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  const d = new Date(ms)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function fromDateTimeLocalValue(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const ms = Date.parse(trimmed)
  if (!Number.isFinite(ms)) return null
  return new Date(ms).toISOString()
}

export interface AdminMaintenancePanelProps {
  onUnauthorized: () => void
  onStatusChange?: (enabled: boolean) => void
}

/** Admin control card for toggling manual maintenance mode without container restarts. */
export function AdminMaintenancePanel({
  onUnauthorized,
  onStatusChange,
}: AdminMaintenancePanelProps) {
  const { t } = useLocale()
  const [state, setState] = useState<AdminMaintenanceState | null>(null)
  const [message, setMessage] = useState('')
  const [expectedLocal, setExpectedLocal] = useState('')
  const [busy, setBusy] = useState(false)
  const [savedFlag, setSavedFlag] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirmMode, setConfirmMode] = useState<'enable' | 'disable' | null>(null)

  const applyLoaded = useCallback(
    (next: AdminMaintenanceState) => {
      setState(next)
      setMessage(next.message)
      setExpectedLocal(toDateTimeLocalValue(next.expectedEndAt))
      onStatusChange?.(next.enabled)
    },
    [onStatusChange],
  )

  const load = useCallback(async () => {
    try {
      const res = await fetchAdminMaintenance()
      applyLoaded(res.maintenance)
      setError(null)
    } catch (err) {
      if (err instanceof AuthApiError && err.status === 401) {
        onUnauthorized()
        return
      }
      setError(err instanceof Error ? err.message : t('admin:maintenance.errLoad'))
    }
  }, [applyLoaded, onUnauthorized, t])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void load()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [load])

  const submit = useCallback(
    async (enabled: boolean) => {
      setBusy(true)
      setError(null)
      setSavedFlag(false)
      try {
        const res = await updateAdminMaintenance({
          enabled,
          message: enabled ? message.trim() : '',
          expectedEndAt: enabled ? fromDateTimeLocalValue(expectedLocal) : null,
        })
        applyLoaded(res.maintenance)
        setConfirmMode(null)
        setSavedFlag(true)
        window.setTimeout(() => setSavedFlag(false), 2600)
      } catch (err) {
        if (err instanceof AuthApiError && err.status === 401) {
          onUnauthorized()
          return
        }
        setError(
          err instanceof Error ? err.message : t('admin:maintenance.errSave'),
        )
      } finally {
        setBusy(false)
      }
    },
    [applyLoaded, expectedLocal, message, onUnauthorized, t],
  )

  const enabled = state?.enabled === true

  return (
    <section
      data-testid="admin-maintenance-panel"
      className="grimoire-card relative mb-0 p-4 sm:p-5"
    >
      <TarotCornerBrackets className="z-10" />
      <div className="relative z-10 flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              aria-hidden="true"
              className={`size-2 rounded-full ${
                enabled ? 'bg-[var(--accent)]' : 'bg-[var(--good)]'
              }`}
            />
            <h3 className="heading-card">{t('admin:maintenance.title')}</h3>
            <span
              data-testid="admin-maintenance-status"
              className={`rounded-[2px] border px-2 py-0.5 text-[11px] font-medium ${
                enabled
                  ? 'border-[var(--accent)]/45 bg-[#F4E6E3] text-[var(--accent)]'
                  : 'border-[var(--good)]/35 bg-[#E7F0E9] text-[var(--good)]'
              }`}
            >
              {enabled
                ? t('admin:maintenance.statusOn')
                : t('admin:maintenance.statusOff')}
            </span>
          </div>
          {savedFlag ? (
            <span className="text-xs text-[var(--good)]">
              {t('admin:maintenance.saved')}
            </span>
          ) : null}
        </div>

        <p className="text-xs leading-relaxed text-[var(--ink-muted)]">
          {t('admin:maintenance.hint')}
        </p>

        {error ? (
          <p className="rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]">
            {error}
          </p>
        ) : null}

        <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_240px]">
          <div className="flex flex-col gap-1">
            <div className="flex items-center justify-between text-xs">
              <label
                htmlFor="admin-maint-message"
                className="font-medium text-[var(--ink)]"
              >
                {t('admin:maintenance.messageLabel')}
              </label>
              <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                {message.length} / 200
              </span>
            </div>
            <textarea
              id="admin-maint-message"
              data-testid="admin-maintenance-message"
              rows={2}
              maxLength={200}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder={t('admin:maintenance.messagePlaceholder')}
              className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs text-[var(--ink)] outline-none transition-colors focus:border-[var(--brass)]"
            />
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor="admin-maint-eta"
              className="text-xs font-medium text-[var(--ink)]"
            >
              {t('admin:maintenance.etaLabel')}
            </label>
            <input
              id="admin-maint-eta"
              data-testid="admin-maintenance-eta"
              type="datetime-local"
              value={expectedLocal}
              onChange={(e) => setExpectedLocal(e.target.value)}
              className="min-h-9 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--ink)] outline-none transition-colors focus:border-[var(--brass)] tabular-nums"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 pt-1">
          {enabled ? (
            <>
              <button
                type="button"
                disabled={busy}
                data-testid="admin-maintenance-save-btn"
                onClick={() => void submit(true)}
                className="btn-secondary min-h-8 px-3 text-xs disabled:opacity-50"
              >
                {t('admin:maintenance.saveBtn')}
              </button>
              <button
                type="button"
                disabled={busy}
                data-testid="admin-maintenance-disable-btn"
                onClick={() => setConfirmMode('disable')}
                className="btn-primary min-h-8 px-3.5 text-xs disabled:opacity-50"
              >
                {t('admin:maintenance.disableBtn')}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={busy}
              data-testid="admin-maintenance-enable-btn"
              onClick={() => setConfirmMode('enable')}
              className="btn-primary min-h-8 px-3.5 text-xs disabled:opacity-50"
            >
              {t('admin:maintenance.enableBtn')}
            </button>
          )}
        </div>
      </div>

      <GrimoireConfirmDialog
        open={confirmMode !== null}
        dialogKey={`admin-maint-confirm-${confirmMode ?? 'none'}`}
        title={
          confirmMode === 'disable'
            ? t('admin:maintenance.confirmDisableTitle')
            : t('admin:maintenance.confirmEnableTitle')
        }
        description={
          confirmMode === 'disable'
            ? t('admin:maintenance.confirmDisableDesc')
            : t('admin:maintenance.confirmEnableDesc')
        }
        confirmLabel={
          confirmMode === 'disable'
            ? t('admin:maintenance.disableBtn')
            : t('admin:maintenance.enableBtn')
        }
        tone={confirmMode === 'disable' ? 'primary' : 'danger'}
        busy={busy}
        testId="admin-maintenance-confirm-dialog"
        onConfirm={() => void submit(confirmMode !== 'disable')}
        onCancel={() => {
          if (!busy) setConfirmMode(null)
        }}
      />
    </section>
  )
}
