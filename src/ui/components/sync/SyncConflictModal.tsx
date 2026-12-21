import { useEffect, useState } from 'react'
import { AnimatePresence, useIsPresent } from 'motion/react'
import { useCloudSync, type ConflictResolution } from '../../hooks/useCloudSync'
import { useLocale } from '../../hooks/useLocale'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireDialogSurface } from '../motion/GrimoireDialog'

function formatTs(iso: string): string {
  const d = new Date(iso)
  return Number.isFinite(d.getTime()) ? d.toLocaleString() : iso
}

function SyncConflictModalBody() {
  const { t } = useLocale()
  const sync = useCloudSync()
  const isPresent = useIsPresent()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isPresent) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !busyId) {
        e.preventDefault()
        sync.setConflictModalOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [busyId, isPresent, sync])

  async function handleResolve(conflictId: string, resolution: ConflictResolution) {
    setBusyId(conflictId)
    setError(null)
    try {
      await sync.resolveConflict(conflictId, resolution)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common:sync.conflict.failed'))
    } finally {
      setBusyId(null)
    }
  }

  return (
    <GrimoireDialogSurface
      variant="center"
      zIndexClass="z-50"
      ariaLabel={t('common:sync.conflict.title')}
      testId="sync-conflict-modal"
      onBackdropClick={() => {
        if (!busyId) sync.setConflictModalOpen(false)
      }}
      panelClassName="relative max-h-[88vh] w-full max-w-xl overflow-y-auto rounded-[2px] border border-[var(--accent)]/60 bg-[var(--bg-elevated)] p-5 shadow-lg"
    >
      <TarotCornerBrackets className="z-10" />
      <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] pb-3">
        <div>
          <p className="font-manuscript text-[10px] tracking-[0.16em] text-[var(--accent)]">
            {t('common:sync.conflict.eyebrow')}
          </p>
          <h2 className="heading-section mt-0.5">{t('common:sync.conflict.title')}</h2>
        </div>
        <button
          type="button"
          disabled={Boolean(busyId)}
          onClick={() => sync.setConflictModalOpen(false)}
          aria-label={t('common:actions.close')}
          className="btn-ghost px-2 py-1 text-xs"
        >
          ✕
        </button>
      </div>

      <p className="mt-3 text-xs leading-relaxed text-[var(--ink-muted)]">
        {t('common:sync.conflict.desc')}
      </p>

      {error ? (
        <p className="mt-3 rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]">
          {error}
        </p>
      ) : null}

      <div className="mt-4 space-y-3">
        {sync.conflicts.map((item) => {
          const isMatch = item.kind === 'match'
          const title = isMatch
            ? item.localMatch.title || item.localMatch.script.name
            : item.localScript.name
          const isBusy = busyId === item.conflictId

          return (
            <div
              key={item.conflictId}
              data-testid={`sync-conflict-item-${item.clientId}`}
              className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-3"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-[var(--ink)]">{title}</p>
                {item.deletedOnServer ? (
                  <span className="rounded-[2px] border border-[var(--accent)]/40 bg-[#F4E6E3] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                    {t('common:sync.conflict.deletedBadge')}
                  </span>
                ) : (
                  <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink-muted)]">
                    v{item.serverVersion}
                  </span>
                )}
              </div>

              <div className="mt-2 grid gap-2 text-[11px] sm:grid-cols-2">
                <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-2">
                  <p className="font-medium text-[var(--ink)]">
                    {t('common:sync.conflict.localLabel')}
                  </p>
                  <p className="mt-0.5 text-[var(--ink-muted)] tabular-nums">
                    {formatTs(item.localUpdatedAt)}
                  </p>
                  {isMatch ? (
                    <p className="mt-0.5 text-[var(--ink-muted)] tabular-nums">
                      {t('common:sync.conflict.matchMeta', {
                        players: item.localMatch.players.length,
                        events: item.localMatch.events.length,
                      })}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-[var(--ink-muted)] tabular-nums">
                      {t('common:sync.conflict.scriptMeta', {
                        roles: item.localScript.snapshot.roles.length,
                      })}
                    </p>
                  )}
                </div>
                <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-2">
                  <p className="font-medium text-[var(--ink)]">
                    {t('common:sync.conflict.cloudLabel')}
                  </p>
                  <p className="mt-0.5 text-[var(--ink-muted)] tabular-nums">
                    {formatTs(item.serverUpdatedAt)}
                  </p>
                  {isMatch ? (
                    <p className="mt-0.5 text-[var(--ink-muted)] tabular-nums">
                      {t('common:sync.conflict.matchMeta', {
                        players: item.serverMatch.players.length,
                        events: item.serverMatch.events.length,
                      })}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-[var(--ink-muted)] tabular-nums">
                      {t('common:sync.conflict.scriptMeta', {
                        roles: item.serverScript.snapshot.roles.length,
                      })}
                    </p>
                  )}
                </div>
              </div>

              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={isBusy}
                  data-testid={`conflict-keep-cloud-${item.clientId}`}
                  onClick={() => void handleResolve(item.conflictId, 'keep-cloud')}
                  className="btn-secondary flex-1 px-2.5 py-1.5 text-xs"
                >
                  {t('common:sync.conflict.keepCloudBtn')}
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  data-testid={`conflict-overwrite-cloud-${item.clientId}`}
                  onClick={() => void handleResolve(item.conflictId, 'overwrite-cloud')}
                  className="btn-secondary flex-1 px-2.5 py-1.5 text-xs"
                >
                  {t('common:sync.conflict.overwriteBtn')}
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  data-testid={`conflict-save-copy-${item.clientId}`}
                  onClick={() => void handleResolve(item.conflictId, 'save-copy')}
                  className="btn-primary flex-1 px-2.5 py-1.5 text-xs"
                >
                  {t('common:sync.conflict.saveCopyBtn')}
                </button>
              </div>
            </div>
          )
        })}
      </div>
    </GrimoireDialogSurface>
  )
}

export function SyncConflictModal() {
  const sync = useCloudSync()
  return (
    <AnimatePresence>
      {sync.syncEnabled && sync.conflictModalOpen && sync.conflicts.length > 0 ? (
        <SyncConflictModalBody key="sync-conflict-modal" />
      ) : null}
    </AnimatePresence>
  )
}
