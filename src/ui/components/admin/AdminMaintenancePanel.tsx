import { useCallback, useEffect, useState } from 'react'
import type { MaintenanceMode } from '@/lib/accountContent'
import { useLocale } from '../../hooks/useLocale'
import {
  AuthApiError,
  buildMaintenancePreviewUrl,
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

const MODE_OPTIONS: readonly MaintenanceMode[] = ['off', 'cloud', 'full']

export interface AdminMaintenancePanelProps {
  onUnauthorized: () => void
  onStatusChange?: (enabled: boolean, mode: MaintenanceMode) => void
}

/** Admin control card for switching between operational, cloud maintenance, and full-site shutdown. */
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
  const [confirmMode, setConfirmMode] = useState<MaintenanceMode | null>(null)

  const applyLoaded = useCallback(
    (next: AdminMaintenanceState) => {
      const normalizedMode: MaintenanceMode =
        next.mode === 'full' || next.mode === 'cloud' || next.mode === 'off'
          ? next.mode
          : next.enabled
            ? 'cloud'
            : 'off'
      const normalized: AdminMaintenanceState = {
        ...next,
        mode: normalizedMode,
        enabled: normalizedMode !== 'off',
      }
      setState(normalized)
      setMessage(normalized.message)
      setExpectedLocal(toDateTimeLocalValue(normalized.expectedEndAt))
      onStatusChange?.(normalized.enabled, normalized.mode)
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
    async (mode: MaintenanceMode) => {
      setBusy(true)
      setError(null)
      setSavedFlag(false)
      try {
        const res = await updateAdminMaintenance({
          mode,
          message: mode === 'off' ? '' : message.trim(),
          expectedEndAt:
            mode === 'off' ? null : fromDateTimeLocalValue(expectedLocal),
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

  const currentMode: MaintenanceMode = state?.mode ?? 'off'
  const isFull = currentMode === 'full'
  const isCloud = currentMode === 'cloud'
  const isActive = currentMode !== 'off'

  const handleOpenPreview = () => {
    const url = buildMaintenancePreviewUrl({
      message,
      expectedEndAt: fromDateTimeLocalValue(expectedLocal),
    })
    window.open(url, '_blank', 'noopener,noreferrer')
  }

  return (
    <section
      data-testid="admin-maintenance-panel"
      className={`grimoire-card relative mb-0 p-4 sm:p-5 ${
        isFull ? 'border-[var(--accent)]/55' : ''
      }`}
    >
      <TarotCornerBrackets className="z-10" />
      <div className="relative z-10 flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span
              aria-hidden="true"
              className={`size-2 rounded-full ${
                isFull
                  ? 'bg-[var(--accent)]'
                  : isCloud
                    ? 'bg-[var(--brass)]'
                    : 'bg-[var(--good)]'
              }`}
            />
            <h3 className="heading-card">{t('admin:maintenance.title')}</h3>
            <span
              data-testid="admin-maintenance-status"
              data-mode={currentMode}
              className={`rounded-[2px] border px-2 py-0.5 text-[11px] font-medium ${
                isFull
                  ? 'border-[var(--accent)]/50 bg-[#F4E6E3] text-[var(--accent)]'
                  : isCloud
                    ? 'border-[var(--brass)]/50 bg-[#F2EBDC] text-[var(--ink)]'
                    : 'border-[var(--good)]/35 bg-[#E7F0E9] text-[var(--good)]'
              }`}
            >
              {isFull
                ? t('admin:maintenance.statusFull')
                : isCloud
                  ? t('admin:maintenance.statusCloud')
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

        {/* Three-state mode selector */}
        <div
          role="radiogroup"
          aria-label={t('admin:maintenance.modesAria')}
          className="grid grid-cols-1 gap-2.5 md:grid-cols-3"
        >
          {MODE_OPTIONS.map((opt) => {
            const selected = currentMode === opt
            const optTone =
              opt === 'full'
                ? selected
                  ? 'border-[var(--accent)] bg-[#F4E6E3]/80'
                  : 'border-[var(--line)] bg-[var(--bg-elevated)] hover:border-[var(--accent)]/55'
                : opt === 'cloud'
                  ? selected
                    ? 'border-[var(--brass)] bg-[#F2EBDC]/90'
                    : 'border-[var(--line)] bg-[var(--bg-elevated)] hover:border-[var(--brass)]/65'
                  : selected
                    ? 'border-[var(--good)] bg-[#E7F0E9]/80'
                    : 'border-[var(--line)] bg-[var(--bg-elevated)] hover:border-[var(--good)]/55'
            const dotTone =
              opt === 'full'
                ? 'bg-[var(--accent)]'
                : opt === 'cloud'
                  ? 'bg-[var(--brass)]'
                  : 'bg-[var(--good)]'
            return (
              <button
                key={opt}
                type="button"
                role="radio"
                aria-checked={selected}
                disabled={busy || selected}
                data-testid={`admin-maintenance-mode-${opt}`}
                onClick={() => setConfirmMode(opt)}
                className={`flex flex-col items-start gap-1 rounded-[2px] border p-3 text-left transition-colors disabled:cursor-default ${optTone}`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                    <span
                      aria-hidden="true"
                      className={`size-2 shrink-0 rounded-full ${dotTone}`}
                    />
                    {t(`admin:maintenance.modes.${opt}.label`)}
                  </span>
                  {selected ? (
                    <span className="rounded-[2px] border border-current/25 px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                      {t('admin:maintenance.currentTag')}
                    </span>
                  ) : null}
                </div>
                <span className="text-[11px] leading-relaxed text-[var(--ink-muted)]">
                  {t(`admin:maintenance.modes.${opt}.desc`)}
                </span>
              </button>
            )
          })}
        </div>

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
          {isActive ? (
            <button
              type="button"
              disabled={busy}
              data-testid="admin-maintenance-save-btn"
              onClick={() => void submit(currentMode)}
              className="btn-primary min-h-8 px-3.5 text-xs disabled:opacity-50"
            >
              {t('admin:maintenance.saveBtn')}
            </button>
          ) : null}

          <button
            type="button"
            disabled={busy}
            data-testid="admin-maintenance-preview-btn"
            onClick={handleOpenPreview}
            className="btn-secondary min-h-8 px-3 text-xs disabled:opacity-50"
          >
            {t('admin:maintenance.previewBtn')}
          </button>

          {isActive ? (
            <button
              type="button"
              disabled={busy}
              data-testid="admin-maintenance-disable-btn"
              onClick={() => setConfirmMode('off')}
              className="btn-secondary min-h-8 px-3 text-xs disabled:opacity-50"
            >
              {t('admin:maintenance.disableBtn')}
            </button>
          ) : null}
        </div>
      </div>

      <GrimoireConfirmDialog
        open={confirmMode !== null}
        dialogKey={`admin-maint-confirm-${confirmMode ?? 'none'}`}
        title={
          confirmMode === 'full'
            ? t('admin:maintenance.confirmFullTitle')
            : confirmMode === 'cloud'
              ? t('admin:maintenance.confirmCloudTitle')
              : t('admin:maintenance.confirmDisableTitle')
        }
        description={
          confirmMode === 'full'
            ? t('admin:maintenance.confirmFullDesc')
            : confirmMode === 'cloud'
              ? t('admin:maintenance.confirmCloudDesc')
              : t('admin:maintenance.confirmDisableDesc')
        }
        confirmLabel={
          confirmMode === 'full'
            ? t('admin:maintenance.modes.full.label')
            : confirmMode === 'cloud'
              ? t('admin:maintenance.modes.cloud.label')
              : t('admin:maintenance.disableBtn')
        }
        tone={confirmMode === 'off' ? 'primary' : 'danger'}
        busy={busy}
        testId="admin-maintenance-confirm-dialog"
        onConfirm={() => {
          if (confirmMode !== null) void submit(confirmMode)
        }}
        onCancel={() => {
          if (!busy) setConfirmMode(null)
        }}
      />
    </section>
  )
}
