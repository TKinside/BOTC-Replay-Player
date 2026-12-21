import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, useIsPresent } from 'motion/react'
import type { MatchSnapshotSummary } from '@/lib/syncContent'
import { useCloudSync } from '../../hooks/useCloudSync'
import { useLocale } from '../../hooks/useLocale'
import { DraftingEmptyEmblem } from '../DraftingEmptyEmblem'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireConfirmDialog } from '../motion/GrimoireConfirmDialog'
import { GrimoireDialogSurface } from '../motion/GrimoireDialog'

function formatTime(iso: string): string {
  const d = new Date(iso)
  return Number.isFinite(d.getTime()) ? d.toLocaleString() : iso
}

function MatchSnapshotsModalBody({
  matchId,
  onClose,
}: {
  matchId: string
  onClose: () => void
}) {
  const { t } = useLocale()
  const sync = useCloudSync()
  const { listSnapshots } = sync
  const isPresent = useIsPresent()

  const [items, setItems] = useState<MatchSnapshotSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [pendingRestore, setPendingRestore] = useState<MatchSnapshotSummary | null>(null)

  const reload = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const next = await listSnapshots(matchId)
      setItems(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('editor:snapshots.loadFailed'))
    } finally {
      setLoading(false)
    }
  }, [listSnapshots, matchId, t])

  useEffect(() => {
    queueMicrotask(() => {
      void reload()
    })
  }, [reload])

  useEffect(() => {
    if (!isPresent) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !pendingRestore && !busy) {
        e.preventDefault()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [busy, isPresent, onClose, pendingRestore])

  async function handleCreateCheckpoint() {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const next = await sync.createManualSnapshot(matchId)
      setItems(next)
      setNotice(t('editor:snapshots.savedNotice'))
    } catch (err) {
      setError(err instanceof Error ? err.message : t('editor:snapshots.saveFailed'))
    } finally {
      setBusy(false)
    }
  }

  async function handleRestoreConfirmed() {
    if (!pendingRestore) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const next = await sync.restoreSnapshot(matchId, pendingRestore.id)
      setItems(next)
      setPendingRestore(null)
      setNotice(t('editor:snapshots.restoredNotice'))
    } catch (err) {
      setError(err instanceof Error ? err.message : t('editor:snapshots.restoreFailed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <GrimoireDialogSurface
        variant="center"
        zIndexClass="z-50"
        ariaLabel={t('editor:snapshots.title')}
        testId="match-snapshots-modal"
        onBackdropClick={() => {
          if (!pendingRestore && !busy) onClose()
        }}
        panelClassName="relative max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)] p-5 shadow-lg"
      >
        <TarotCornerBrackets className="z-10" />
        <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] pb-3">
          <div>
            <p className="font-manuscript text-[10px] tracking-[0.16em] text-[var(--brass)]">
              {t('editor:snapshots.eyebrow')}
            </p>
            <h2 className="heading-section mt-0.5">{t('editor:snapshots.title')}</h2>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label={t('common:actions.close')}
            className="btn-ghost px-2 py-1 text-xs"
          >
            ✕
          </button>
        </div>

        <p className="mt-2.5 text-xs leading-relaxed text-[var(--ink-muted)]">
          {t('editor:snapshots.desc')}
        </p>

        <div className="mt-3 flex items-center justify-between gap-2">
          <button
            type="button"
            disabled={busy}
            data-testid="snapshot-create-manual-btn"
            onClick={() => void handleCreateCheckpoint()}
            className="btn-primary px-3 py-1.5 text-xs"
          >
            {busy ? '…' : t('editor:snapshots.createBtn')}
          </button>
          <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
            {t('editor:snapshots.countHint', { count: items.length })}
          </span>
        </div>

        {notice ? (
          <p className="mt-3 rounded-[2px] border border-[#166534]/30 bg-[#EAF4ED] px-3 py-1.5 text-xs text-[#166534]">
            {notice}
          </p>
        ) : null}

        {error ? (
          <p className="mt-3 rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-1.5 text-xs text-[var(--danger)]">
            {error}
          </p>
        ) : null}

        <div className="mt-3">
          {loading ? (
            <p className="py-8 text-center text-xs text-[var(--ink-muted)]">
              {t('editor:snapshots.loading')}
            </p>
          ) : items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 py-8 text-center">
              <DraftingEmptyEmblem variant="scroll" className="size-10 opacity-75" />
              <p className="text-xs text-[var(--ink-muted)]">
                {t('editor:snapshots.empty')}
              </p>
            </div>
          ) : (
            <ul className="space-y-2">
              {items.map((snap) => (
                <li
                  key={snap.id}
                  data-testid={`snapshot-item-${snap.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--brass)]">
                        {t(`editor:snapshots.reasons.${snap.reason}`)}
                      </span>
                      <span className="font-mono text-[10px] text-[var(--ink-muted)]">
                        v{snap.matchVersion}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-medium text-[var(--ink)] tabular-nums">
                      {formatTime(snap.createdAt)}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[var(--ink-muted)] tabular-nums">
                      {t('editor:snapshots.meta', {
                        players: snap.playerCount,
                        events: snap.eventCount,
                      })}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    data-testid={`snapshot-restore-${snap.id}`}
                    onClick={() => setPendingRestore(snap)}
                    className="btn-secondary shrink-0 px-2.5 py-1.5 text-xs"
                  >
                    {t('editor:snapshots.restoreBtn')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </GrimoireDialogSurface>

      <GrimoireConfirmDialog
        open={Boolean(pendingRestore)}
        dialogKey="restore-snapshot-confirm"
        title={t('editor:snapshots.restoreConfirmTitle')}
        description={t('editor:snapshots.restoreConfirmDesc', {
          time: pendingRestore ? formatTime(pendingRestore.createdAt) : '',
        })}
        confirmLabel={t('editor:snapshots.restoreBtn')}
        busy={busy}
        onCancel={() => setPendingRestore(null)}
        onConfirm={() => void handleRestoreConfirmed()}
      />
    </>
  )
}

export function MatchSnapshotsModal({
  open,
  matchId,
  onClose,
}: {
  open: boolean
  matchId: string
  onClose: () => void
}) {
  return (
    <AnimatePresence>
      {open ? (
        <MatchSnapshotsModalBody
          key={`match-snapshots-${matchId}`}
          matchId={matchId}
          onClose={onClose}
        />
      ) : null}
    </AnimatePresence>
  )
}
