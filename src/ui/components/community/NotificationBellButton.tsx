import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  buildNotificationTargetPath,
  formatNotificationText,
  type CommunityNotificationItem,
} from '@/lib/communityContent'
import {
  fetchCommunityNotifications,
  markAllCommunityNotificationsRead,
  markCommunityNotificationRead,
} from '../../lib/communityApi'
import { useLocale } from '../../hooks/useLocale'
import { GrimoirePopover } from '../motion/GrimoirePopover'
import { UserAvatar } from '../social/UserAvatar'

export interface NotificationBellButtonProps {
  /** Mounts and polls notifications only when the user is signed in with social enabled. */
  enabled?: boolean
  compact?: boolean
  className?: string
}

const POLL_INTERVAL_MS = 60_000
const VISIBILITY_REFRESH_MIN_GAP_MS = 30_000

function formatNotifyTime(iso: string, locale: string): string {
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  return new Intl.DateTimeFormat(locale, {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms))
}

/**
 * Compact header notification bell button with foreground 60s polling,
 * open-triggered refresh, unread count badge, and click-to-navigate popover.
 */
export function NotificationBellButton({
  enabled = true,
  compact = false,
  className = '',
}: NotificationBellButtonProps) {
  const { locale, t } = useLocale()
  const navigate = useNavigate()
  const triggerRef = useRef<HTMLButtonElement | null>(null)
  const lastFetchedAtRef = useRef(0)

  const [open, setOpen] = useState(false)
  const [items, setItems] = useState<CommunityNotificationItem[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [markingAll, setMarkingAll] = useState(false)

  const loadNotifications = useCallback(
    async (options?: { silent?: boolean; signal?: AbortSignal }) => {
      if (!enabled) return
      const silent = options?.silent ?? false
      if (!silent) {
        setLoading(true)
        setError(null)
      }
      try {
        const res = await fetchCommunityNotifications(options?.signal)
        if (!options?.signal?.aborted) {
          setItems(res.items ?? [])
          setUnreadCount(res.unreadCount ?? 0)
          lastFetchedAtRef.current = Date.now()
          setError(null)
        }
      } catch (err: unknown) {
        if (!options?.signal?.aborted && !silent) {
          setError(
            err instanceof Error
              ? err.message
              : t('common:community.notifications.loadFailed'),
          )
        }
      } finally {
        if (!options?.signal?.aborted && !silent) {
          setLoading(false)
        }
      }
    },
    [enabled, t],
  )

  // Initial fetch + foreground-only 60s polling + visibility resume refresh
  useEffect(() => {
    if (!enabled) return
    const controller = new AbortController()
    const initTimer = window.setTimeout(() => {
      void loadNotifications({ silent: true, signal: controller.signal })
    }, 0)

    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadNotifications({ silent: true })
      }
    }, POLL_INTERVAL_MS)

    const onVisibility = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastFetchedAtRef.current >= VISIBILITY_REFRESH_MIN_GAP_MS
      ) {
        void loadNotifications({ silent: true })
      }
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      window.clearTimeout(initTimer)
      controller.abort()
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [enabled, loadNotifications])

  if (!enabled) return null

  const hasUnread = unreadCount > 0
  const ariaLabel = hasUnread
    ? t('common:community.notifications.bellUnreadAria', { count: unreadCount })
    : t('common:community.notifications.bellAria')

  const handleMarkAllRead = async () => {
    if (markingAll || unreadCount === 0) return
    setMarkingAll(true)
    try {
      await markAllCommunityNotificationsRead()
      const nowIso = new Date().toISOString()
      setUnreadCount(0)
      setItems((prev) =>
        prev.map((item) => (item.readAt ? item : { ...item, readAt: nowIso })),
      )
    } catch (err: unknown) {
      setError(
        err instanceof Error
          ? err.message
          : t('common:community.notifications.loadFailed'),
      )
    } finally {
      setMarkingAll(false)
    }
  }

  const handleSelectItem = (item: CommunityNotificationItem) => {
    if (!item.readAt) {
      const nowIso = new Date().toISOString()
      setItems((prev) =>
        prev.map((row) => (row.id === item.id ? { ...row, readAt: nowIso } : row)),
      )
      setUnreadCount((c) => Math.max(0, c - 1))
      void markCommunityNotificationRead(item.id).catch(() => {})
    }
    setOpen(false)
    navigate(buildNotificationTargetPath(item))
  }

  return (
    <div className={`relative shrink-0 ${className}`.trim()}>
      <button
        ref={triggerRef}
        type="button"
        data-testid="community-notification-bell"
        aria-label={ariaLabel}
        aria-expanded={open}
        title={ariaLabel}
        onClick={() => {
          setOpen((v) => {
            const next = !v
            if (next) {
              void loadNotifications({ silent: false })
            }
            return next
          })
        }}
        className="btn-secondary relative min-h-9 px-2.5 py-1.5 text-xs"
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.75"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="size-4 text-[var(--ink)]"
          aria-hidden="true"
        >
          <path d="M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          <path d="M19.5 4.5l1.5-1.5" />
          <path d="M4.5 4.5L3 3" />
        </svg>
        {!compact ? (
          <span className="hidden sm:inline">
            {t('common:community.notifications.bellLabel')}
          </span>
        ) : null}
        {hasUnread ? (
          <span
            data-testid="community-notification-unread-badge"
            className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] leading-none font-semibold text-[#FBF8F0] tabular-nums"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        ) : null}
      </button>

      <GrimoirePopover
        open={open}
        onOpenChange={setOpen}
        triggerRef={triggerRef}
        align="right"
        widthClassName="w-80 sm:w-96"
        role="dialog"
        ariaLabel={t('common:community.notifications.popoverAria')}
        testId="community-notification-popover"
      >
        <div className="flex flex-col p-2">
          {/* Popover header */}
          <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-1.5 pb-2">
            <h3 className="text-xs font-semibold text-[var(--ink)]">
              {t('common:community.notifications.title')}
              {hasUnread ? (
                <span className="ml-1.5 font-mono text-[11px] font-normal text-[var(--accent)] tabular-nums">
                  ({unreadCount})
                </span>
              ) : null}
            </h3>
            <div className="flex items-center gap-1.5">
              {hasUnread ? (
                <button
                  type="button"
                  data-testid="notifications-mark-all-read-btn"
                  disabled={markingAll}
                  onClick={() => void handleMarkAllRead()}
                  className="text-[11px] text-[var(--crystal)] hover:underline disabled:opacity-50"
                >
                  {markingAll
                    ? t('common:community.notifications.markingAllBtn')
                    : t('common:community.notifications.markAllReadBtn')}
                </button>
              ) : null}
              <button
                type="button"
                disabled={loading}
                onClick={() => void loadNotifications({ silent: false })}
                className="text-[11px] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:underline disabled:opacity-50"
              >
                {t('common:community.notifications.refreshBtn')}
              </button>
            </div>
          </div>

          {error ? (
            <p className="mt-2 rounded-[2px] border border-[var(--danger)]/35 bg-[#F4E6E3] px-2.5 py-1.5 text-[11px] text-[var(--danger)]">
              {error}
            </p>
          ) : null}

          {/* List */}
          <div className="mt-1.5 max-h-[380px] space-y-1 overflow-y-auto">
            {loading && items.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
                {t('common:community.notifications.loading')}
              </p>
            ) : items.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--ink-muted)]">
                {t('common:community.notifications.empty')}
              </p>
            ) : (
              items.map((item) => {
                const isUnread = !item.readAt
                return (
                  <button
                    key={item.id}
                    type="button"
                    data-testid={`notification-item-${item.id}`}
                    data-unread={isUnread ? 'true' : 'false'}
                    onClick={() => handleSelectItem(item)}
                    className={`flex w-full items-start gap-2.5 rounded-[2px] border px-2.5 py-2 text-left transition-colors ${
                      isUnread
                        ? 'border-[var(--brass)]/45 bg-[#FBF6E8]/80 hover:border-[var(--brass)]'
                        : 'border-transparent bg-[var(--bg-panel)]/45 hover:border-[var(--line)] hover:bg-[var(--bg-panel)]'
                    }`}
                  >
                    <div className="relative mt-0.5 shrink-0">
                      <UserAvatar
                        avatarUrl={item.actor?.avatarUrl}
                        displayName={item.actor?.displayName}
                        handle={item.actor?.handle}
                        size="xs"
                      />
                      {isUnread ? (
                        <span
                          aria-label={t('common:community.notifications.unreadDotAria')}
                          className="absolute -top-0.5 -right-0.5 size-2 rounded-full bg-[var(--accent)] ring-1 ring-[var(--bg-elevated)]"
                        />
                      ) : null}
                    </div>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-xs leading-snug text-[var(--ink)]">
                        {formatNotificationText(item, locale)}
                      </p>
                      {item.excerpt ? (
                        <p className="line-clamp-2 text-[11px] text-[var(--ink-muted)]">
                          {item.excerpt}
                        </p>
                      ) : null}
                      <p className="font-mono text-[10px] text-[var(--ink-muted)] tabular-nums">
                        {formatNotifyTime(item.createdAt, locale)}
                      </p>
                    </div>
                  </button>
                )
              })
            )}
          </div>
        </div>
      </GrimoirePopover>
    </div>
  )
}
