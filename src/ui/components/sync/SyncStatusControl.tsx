import { useEffect, useRef, useState } from 'react'
import { motion } from 'motion/react'
import { useCloudSync } from '../../hooks/useCloudSync'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { MOTION_SPRINGS, motionSpring } from '../../lib/motionPrefs'
import { GrimoirePopover } from '../motion/GrimoirePopover'

const STATUS_DOT: Record<string, string> = {
  synced: 'bg-[#166534]',
  syncing: 'bg-[var(--brass)]',
  offline: 'bg-[var(--ink-muted)]',
  conflict: 'bg-[var(--accent)]',
  error: 'bg-[var(--danger)]',
  'awaiting-merge': 'bg-[var(--brass)]',
  idle: 'bg-[var(--line)]',
}

function formatShortTime(iso: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (!Number.isFinite(date.getTime())) return '—'
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function QuotaBar({ used, limit }: { used: number; limit: number }) {
  const ratio = limit > 0 ? Math.min(1, Math.max(0, used / limit)) : 0
  return (
    <div className="mt-1 h-1.5 w-full overflow-hidden rounded-[2px] bg-[var(--bg-deep)]">
      <div
        className={`h-full w-full origin-left ${ratio > 0.9 ? 'bg-[var(--accent)]' : 'bg-[var(--brass)]'}`}
        style={{ transform: `scaleX(${ratio})` }}
      />
    </div>
  )
}

function SyncStatusGlyph({
  status,
  flashSynced,
  motionOn,
  dotClass,
}: {
  status: string
  flashSynced: boolean
  motionOn: boolean
  dotClass: string
}) {
  if (status === 'syncing') {
    return (
      <motion.svg
        aria-hidden="true"
        data-testid="sync-status-orbit"
        width="14"
        height="14"
        viewBox="0 0 14 14"
        fill="none"
        className="shrink-0 text-[var(--brass)]"
        style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
        animate={motionOn ? { rotate: 360 } : { rotate: 0 }}
        transition={
          motionOn
            ? { duration: 1.6, repeat: Infinity, ease: 'linear' }
            : { duration: 0 }
        }
      >
        <circle cx="7" cy="7" r="6.5" fill="none" stroke="none" />
        <circle
          cx="7"
          cy="7"
          r="5"
          stroke="currentColor"
          strokeWidth="1"
          strokeDasharray="19 8"
          strokeLinecap="round"
        />
        <circle cx="7" cy="2" r="1.15" fill="currentColor" />
      </motion.svg>
    )
  }

  if (flashSynced) {
    return (
      <motion.svg
        aria-hidden="true"
        data-testid="sync-status-checkmark"
        width="14"
        height="14"
        viewBox="0 0 14 14"
        fill="none"
        className="shrink-0 text-[#166534]"
        initial={motionOn ? { scale: 0.75, opacity: 0 } : false}
        animate={{ scale: 1, opacity: 1 }}
        transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
      >
        <path
          d="M2.6 7.3L5.6 10.2L11.4 4.1"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </motion.svg>
    )
  }

  return (
    <span
      aria-hidden="true"
      className={`size-2 shrink-0 rotate-45 ${dotClass}`}
    />
  )
}

/** Header sync indicator + popover for cloud-authenticated users. */
export function SyncStatusControl({ compact = false }: { compact?: boolean }) {
  const { t } = useLocale()
  const sync = useCloudSync()
  const motionOn = useMotionEnabled()
  const [open, setOpen] = useState(false)
  const [flashSynced, setFlashSynced] = useState(false)
  const prevStatusRef = useRef(sync.status)
  const triggerRef = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    const prev = prevStatusRef.current
    prevStatusRef.current = sync.status
    if (prev === 'syncing' && sync.status === 'synced') {
      const showTimer = window.setTimeout(() => setFlashSynced(true), 0)
      const hideTimer = window.setTimeout(() => setFlashSynced(false), 650)
      return () => {
        window.clearTimeout(showTimer)
        window.clearTimeout(hideTimer)
      }
    }
    if (sync.status !== 'synced') {
      const resetTimer = window.setTimeout(() => setFlashSynced(false), 0)
      return () => window.clearTimeout(resetTimer)
    }
  }, [sync.status])

  if (!sync.syncEnabled) return null

  const dotClass = STATUS_DOT[sync.status] ?? STATUS_DOT.idle
  const statusLabel = t(`common:sync.status.${sync.status}` as 'common:sync.status.synced')

  return (
    <div className="relative shrink-0">
      <button
        ref={triggerRef}
        type="button"
        data-testid={compact ? 'mobile-header-sync-btn' : 'header-sync-btn'}
        aria-label={t('common:sync.popoverAria')}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/90 px-2.5 py-1 text-[11px] text-[var(--ink)] transition-colors hover:border-[var(--brass)] touch-manipulation ${
          compact ? 'px-2' : ''
        }`}
      >
        <SyncStatusGlyph
          status={sync.status}
          flashSynced={flashSynced}
          motionOn={motionOn}
          dotClass={dotClass}
        />
        {!compact ? (
          <span className="whitespace-nowrap">
            {sync.status === 'conflict'
              ? t('common:sync.badgeConflict', { count: sync.conflicts.length })
              : sync.pendingCount > 0 && sync.status === 'syncing'
                ? t('common:sync.badgeSyncing', { count: sync.pendingCount })
                : statusLabel}
          </span>
        ) : null}
      </button>

      <GrimoirePopover
        open={open}
        onOpenChange={setOpen}
        triggerRef={triggerRef}
        align="right"
        widthClassName="w-72"
        ariaLabel={t('common:sync.popoverAria')}
        testId="sync-status-popover"
      >
        <div className="space-y-3 p-3">
          <div className="flex items-start justify-between gap-2 border-b border-[var(--line)] pb-2">
            <div>
              <p className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                <span aria-hidden="true" className={`size-2 rotate-45 ${dotClass}`} />
                {statusLabel}
              </p>
              <p className="mt-0.5 text-[11px] text-[var(--ink-muted)] tabular-nums">
                {t('common:sync.lastSynced', { time: formatShortTime(sync.lastSyncedAt) })}
                {sync.pendingCount > 0
                  ? ` · ${t('common:sync.pendingCount', { count: sync.pendingCount })}`
                  : ''}
              </p>
            </div>
          </div>

          {sync.errorMessage ? (
            <p className="rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-2.5 py-1.5 text-[11px] text-[var(--danger)]">
              {sync.errorMessage}
            </p>
          ) : null}

          {sync.usage ? (
            <div className="space-y-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 p-2.5 text-[11px] text-[var(--ink)]">
              <div>
                <div className="flex justify-between tabular-nums">
                  <span>{t('common:sync.usageMatches')}</span>
                  <span>
                    {sync.usage.usedMatches} / {sync.usage.quotaMatches}
                  </span>
                </div>
                <QuotaBar used={sync.usage.usedMatches} limit={sync.usage.quotaMatches} />
              </div>
              <div>
                <div className="flex justify-between tabular-nums">
                  <span>{t('common:sync.usageScripts')}</span>
                  <span>
                    {sync.usage.usedScripts} / {sync.usage.quotaScripts}
                  </span>
                </div>
                <QuotaBar used={sync.usage.usedScripts} limit={sync.usage.quotaScripts} />
              </div>
            </div>
          ) : null}

          {sync.mergeWizard && !sync.mergeWizard.open ? (
            <button
              type="button"
              data-testid="sync-reopen-merge-btn"
              onClick={() => {
                setOpen(false)
                sync.reopenMergeWizard()
              }}
              className="btn-primary w-full px-3 py-1.5 text-xs"
            >
              {t('common:sync.finishFirstSyncBtn')}
            </button>
          ) : null}

          {sync.conflicts.length > 0 ? (
            <button
              type="button"
              data-testid="open-sync-conflicts-btn"
              onClick={() => {
                setOpen(false)
                sync.setConflictModalOpen(true)
              }}
              className="w-full rounded-[2px] border border-[var(--accent)]/50 bg-[#F4E6E3] px-3 py-1.5 text-xs font-medium text-[var(--accent)] hover:bg-[#EDD8D4]"
            >
              {t('common:sync.resolveConflictsBtn', { count: sync.conflicts.length })}
            </button>
          ) : null}

          <div className="flex gap-2">
            <button
              type="button"
              data-testid="sync-now-btn"
              disabled={sync.status === 'syncing'}
              onClick={() => void sync.triggerSyncNow()}
              className="btn-primary flex-1 px-2.5 py-1.5 text-xs disabled:opacity-50"
            >
              {sync.status === 'syncing'
                ? t('common:sync.status.syncing')
                : t('common:sync.syncNowBtn')}
            </button>
            <button
              type="button"
              data-testid="open-cloud-trash-btn"
              onClick={() => {
                setOpen(false)
                sync.setTrashModalOpen(true)
              }}
              className="btn-secondary flex-1 px-2.5 py-1.5 text-xs"
            >
              {t('common:sync.trashBtn', { count: sync.trashCount })}
            </button>
          </div>
        </div>
      </GrimoirePopover>
    </div>
  )
}
