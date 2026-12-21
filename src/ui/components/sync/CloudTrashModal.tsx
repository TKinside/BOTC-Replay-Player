import { useCallback, useEffect, useState } from 'react'
import { AnimatePresence, LayoutGroup, motion, useIsPresent } from 'motion/react'
import {
  computeTrashRemainingDays,
  type CloudTrashItem,
  type SyncTrashKind,
} from '@/lib/syncContent'
import { useCloudSync } from '../../hooks/useCloudSync'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import {
  MOTION_DURATION,
  MOTION_EASE,
  MOTION_EASE_IN,
  MOTION_SPRINGS,
  motionSpring,
} from '../../lib/motionPrefs'
import { DraftingEmptyEmblem } from '../DraftingEmptyEmblem'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireConfirmDialog } from '../motion/GrimoireConfirmDialog'
import { GrimoireDialogSurface } from '../motion/GrimoireDialog'

function CloudTrashModalBody() {
  const { t } = useLocale()
  const sync = useCloudSync()
  const { listTrash } = sync
  const motionOn = useMotionEnabled()
  const isPresent = useIsPresent()

  const [tab, setTab] = useState<SyncTrashKind>('matches')
  const [items, setItems] = useState<CloudTrashItem[]>([])
  const [loading, setLoading] = useState(true)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pendingPurge, setPendingPurge] = useState<CloudTrashItem | null>(null)
  const [confirmEmptyOpen, setConfirmEmptyOpen] = useState(false)

  const reload = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const next = await listTrash()
      setItems(next)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common:sync.trash.loadFailed'))
    } finally {
      setLoading(false)
    }
  }, [listTrash, t])

  useEffect(() => {
    queueMicrotask(() => {
      void reload()
    })
  }, [reload])

  useEffect(() => {
    if (!isPresent) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === 'Escape' &&
        !e.defaultPrevented &&
        !pendingPurge &&
        !confirmEmptyOpen &&
        !busyKey
      ) {
        e.preventDefault()
        sync.setTrashModalOpen(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [busyKey, confirmEmptyOpen, isPresent, pendingPurge, sync])

  const matchItems = items.filter((i) => i.kind === 'matches')
  const scriptItems = items.filter((i) => i.kind === 'scripts')
  const visible = tab === 'matches' ? matchItems : scriptItems

  async function handleRestore(item: CloudTrashItem) {
    const key = `${item.kind}:${item.clientId}`
    setBusyKey(key)
    setError(null)
    try {
      await sync.restoreTrash(item.kind, item.clientId)
      setItems((prev) => prev.filter((x) => `${x.kind}:${x.clientId}` !== key))
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common:sync.trash.actionFailed'))
    } finally {
      setBusyKey(null)
    }
  }

  async function handlePurgeConfirmed() {
    if (!pendingPurge) return
    const item = pendingPurge
    const key = `${item.kind}:${item.clientId}`
    setBusyKey(key)
    setError(null)
    try {
      await sync.purgeTrash(item.kind, item.clientId)
      setItems((prev) => prev.filter((x) => `${x.kind}:${x.clientId}` !== key))
      setPendingPurge(null)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common:sync.trash.actionFailed'))
    } finally {
      setBusyKey(null)
    }
  }

  async function handleEmptyConfirmed() {
    setBusyKey('empty-all')
    setError(null)
    try {
      await sync.emptyTrash()
      setItems([])
      setConfirmEmptyOpen(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common:sync.trash.actionFailed'))
    } finally {
      setBusyKey(null)
    }
  }

  return (
    <>
      <GrimoireDialogSurface
        variant="center"
        zIndexClass="z-50"
        ariaLabel={t('common:sync.trash.title')}
        testId="cloud-trash-modal"
        onBackdropClick={() => {
          if (!pendingPurge && !confirmEmptyOpen && !busyKey) {
            sync.setTrashModalOpen(false)
          }
        }}
        panelClassName="relative max-h-[88vh] w-full max-w-xl overflow-y-auto rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)] p-5 shadow-lg"
      >
        <TarotCornerBrackets className="z-10" />
        <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] pb-3">
          <div>
            <p className="font-manuscript text-[10px] tracking-[0.16em] text-[var(--brass)]">
              {t('common:sync.trash.eyebrow')}
            </p>
            <h2 className="heading-section mt-0.5">{t('common:sync.trash.title')}</h2>
          </div>
          <div className="flex items-center gap-2">
            {items.length > 0 ? (
              <button
                type="button"
                disabled={Boolean(busyKey)}
                data-testid="trash-empty-btn"
                onClick={() => setConfirmEmptyOpen(true)}
                className="btn-secondary px-2.5 py-1 text-xs text-[var(--danger)]"
              >
                {t('common:sync.trash.emptyBtn')}
              </button>
            ) : null}
            <button
              type="button"
              disabled={Boolean(busyKey)}
              onClick={() => sync.setTrashModalOpen(false)}
              aria-label={t('common:actions.close')}
              className="btn-ghost px-2 py-1 text-xs"
            >
              ✕
            </button>
          </div>
        </div>

        <p className="mt-2.5 text-xs text-[var(--ink-muted)]">
          {t('common:sync.trash.desc')}
        </p>

        <LayoutGroup id="cloud-trash-tabs">
          <div
            role="tablist"
            aria-label={t('common:sync.trash.title')}
            className="mt-3 grid grid-cols-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5"
          >
            {(
              [
                ['matches', t('common:sync.trash.tabMatches', { count: matchItems.length })],
                ['scripts', t('common:sync.trash.tabScripts', { count: scriptItems.length })],
              ] as const
            ).map(([id, label]) => {
              const active = tab === id
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`trash-tab-${id}`}
                  onClick={() => setTab(id)}
                  className={`relative min-h-8 px-2 py-1 text-xs transition-colors touch-manipulation ${
                    active
                      ? 'font-semibold text-[var(--accent)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="cloud-trash-tab-pill"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/65 bg-[var(--bg-elevated)]"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                    />
                  ) : null}
                  <span className="relative z-10">{label}</span>
                </button>
              )
            })}
          </div>
        </LayoutGroup>

        {error ? (
          <p className="mt-3 rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-3 py-2 text-xs text-[var(--danger)]">
            {error}
          </p>
        ) : null}

        <div className="mt-3 min-h-[160px]">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.div
              key={tab}
              data-testid={`trash-panel-${tab}`}
              initial={motionOn ? { opacity: 0, y: 6 } : false}
              animate={{
                opacity: 1,
                y: 0,
                transition: { duration: MOTION_DURATION.enter, ease: MOTION_EASE },
              }}
              exit={
                motionOn
                  ? {
                      opacity: 0,
                      y: -4,
                      pointerEvents: 'none',
                      transition: { duration: 0.13, ease: MOTION_EASE_IN },
                    }
                  : undefined
              }
            >
              {loading ? (
                <p className="py-10 text-center text-xs text-[var(--ink-muted)]">
                  {t('common:sync.trash.loading')}
                </p>
              ) : visible.length === 0 ? (
                <div className="flex flex-col items-center gap-2 py-10 text-center">
                  <DraftingEmptyEmblem variant="folio" className="size-10 opacity-75" />
                  <p className="text-xs text-[var(--ink-muted)]">
                    {t('common:sync.trash.empty')}
                  </p>
                </div>
              ) : (
                <ul className="space-y-2">
                  {visible.map((item) => {
                    const key = `${item.kind}:${item.clientId}`
                    const daysLeft = computeTrashRemainingDays(item.expiresAt)
                    const rowBusy = busyKey === key
                    return (
                      <li
                        key={key}
                        data-testid={`trash-item-${item.clientId}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-2.5"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-[var(--ink)]">
                            {item.title}
                          </p>
                          <p className="mt-0.5 text-[11px] text-[var(--ink-muted)] tabular-nums">
                            {item.subtitle ? `${item.subtitle} · ` : ''}
                            {t('common:sync.trash.daysLeft', { days: daysLeft })}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={Boolean(busyKey)}
                            data-testid={`trash-restore-${item.clientId}`}
                            onClick={() => void handleRestore(item)}
                            className="btn-primary px-2.5 py-1 text-xs"
                          >
                            {rowBusy ? '…' : t('common:sync.trash.restoreBtn')}
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(busyKey)}
                            data-testid={`trash-purge-${item.clientId}`}
                            onClick={() => setPendingPurge(item)}
                            className="btn-secondary px-2.5 py-1 text-xs text-[var(--danger)]"
                          >
                            {t('common:sync.trash.purgeBtn')}
                          </button>
                        </div>
                      </li>
                    )
                  })}
                </ul>
              )}
            </motion.div>
          </AnimatePresence>
        </div>
      </GrimoireDialogSurface>

      <GrimoireConfirmDialog
        open={Boolean(pendingPurge)}
        dialogKey="trash-purge-confirm"
        title={t('common:sync.trash.purgeConfirmTitle')}
        description={t('common:sync.trash.purgeConfirmDesc', {
          name: pendingPurge?.title ?? '',
        })}
        confirmLabel={t('common:sync.trash.purgeBtn')}
        tone="danger"
        busy={Boolean(busyKey)}
        onCancel={() => setPendingPurge(null)}
        onConfirm={() => void handlePurgeConfirmed()}
      />

      <GrimoireConfirmDialog
        open={confirmEmptyOpen}
        dialogKey="trash-empty-confirm"
        title={t('common:sync.trash.emptyConfirmTitle')}
        description={t('common:sync.trash.emptyConfirmDesc', { count: items.length })}
        confirmLabel={t('common:sync.trash.emptyBtn')}
        tone="danger"
        busy={busyKey === 'empty-all'}
        onCancel={() => setConfirmEmptyOpen(false)}
        onConfirm={() => void handleEmptyConfirmed()}
      />
    </>
  )
}

export function CloudTrashModal() {
  const sync = useCloudSync()
  return (
    <AnimatePresence>
      {sync.syncEnabled && sync.trashModalOpen ? (
        <CloudTrashModalBody key="cloud-trash-modal" />
      ) : null}
    </AnimatePresence>
  )
}
