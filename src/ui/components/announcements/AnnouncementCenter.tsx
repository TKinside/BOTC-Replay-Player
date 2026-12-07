import { useEffect, useMemo, useState } from 'react'
import {
  ANNOUNCEMENT_KIND_LABEL,
  type AnnouncementItem,
  type AnnouncementKind,
} from '@/lib/announcementContent'
import { TiptapJsonView } from './TiptapJsonView'

interface AnnouncementBellButtonProps {
  unreadCount: number
  onClick: () => void
}

/** Header bell button displaying an unread indicator badge when new announcements exist. */
export function AnnouncementBellButton({
  unreadCount,
  onClick,
}: AnnouncementBellButtonProps) {
  const hasUnread = unreadCount > 0
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="announcement-bell"
      aria-label={hasUnread ? `公告中心（${unreadCount} 条未读）` : '公告中心'}
      title={hasUnread ? `公告中心（${unreadCount} 条未读）` : '公告中心'}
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
      </svg>
      <span className="hidden sm:inline">公告</span>
      {hasUnread ? (
        <span
          data-testid="announcement-unread-dot"
          className="flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[10px] font-semibold leading-none text-[#FBF8F0]"
        >
          {unreadCount > 9 ? '9+' : unreadCount}
        </span>
      ) : null}
    </button>
  )
}

interface AnnouncementCenterModalProps {
  items: readonly AnnouncementItem[]
  focusAnnouncementId?: string | null
  onClose: () => void
}

type FilterTab = 'all' | AnnouncementKind

const FILTER_TABS: readonly { id: FilterTab; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'changelog', label: '更新日志' },
  { id: 'maintenance', label: '停机维护' },
  { id: 'notice', label: '普通通知' },
]

function formatAnnouncementTime(iso: string | null): string {
  if (!iso) return ''
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  return new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms))
}

function getKindBadgeClass(kind: AnnouncementKind): string {
  if (kind === 'maintenance') {
    return 'border-[var(--accent)]/35 bg-[#F4E6E3] text-[var(--accent)]'
  }
  if (kind === 'changelog') {
    return 'border-[var(--crystal)]/35 bg-[#E6EDF2] text-[var(--crystal)]'
  }
  return 'border-[var(--brass)]/40 bg-[#F4ECE0] text-[var(--brass)]'
}

/** Scrollable parchment modal listing published announcements and changelogs. */
export function AnnouncementCenterModal({
  items,
  focusAnnouncementId,
  onClose,
}: AnnouncementCenterModalProps) {
  const [filter, setFilter] = useState<FilterTab>('all')

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const filteredItems = useMemo(() => {
    if (filter === 'all') return items
    return items.filter((item) => item.kind === filter)
  }, [items, filter])

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-3"
      style={{ background: 'var(--overlay)' }}
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="announcement-center-title"
        data-testid="announcement-center-modal"
        className="flex max-h-[90dvh] w-full max-w-2xl flex-col rounded-xl border border-[var(--line)] bg-[var(--bg-panel)] p-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h3 id="announcement-center-title" className="heading-card">
              公告与更新日志
            </h3>
            <p className="mt-0.5 text-xs text-[var(--ink-muted)]">
              按置顶与生效时间排序，仅展示当前生效的站点通知与版本变更。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            data-testid="announcement-center-close"
            className="btn-ghost min-h-9 shrink-0 px-2.5 text-xs"
            aria-label="关闭公告中心"
          >
            关闭
          </button>
        </div>

        <div className="mb-3 flex flex-wrap gap-1.5 border-b border-[var(--line)] pb-2.5">
          {FILTER_TABS.map((tab) => {
            const active = filter === tab.id
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  active
                    ? 'border border-[var(--brass)] bg-[var(--bg-elevated)] text-[var(--accent)] shadow-2xs'
                    : 'border border-transparent text-[var(--ink-muted)] hover:bg-[var(--bg-deep)] hover:text-[var(--ink)]'
                }`}
              >
                {tab.label}
              </button>
            )
          })}
        </div>

        <div className="flex-1 space-y-3 overflow-y-auto pr-1">
          {filteredItems.length === 0 ? (
            <div className="grimoire-card px-4 py-8 text-center text-sm text-[var(--ink-muted)]">
              当前分类下暂无公告。
            </div>
          ) : (
            filteredItems.map((item) => {
              const isFocused = focusAnnouncementId === item.id
              const publishTime = formatAnnouncementTime(
                item.startsAt ?? item.createdAt,
              )
              return (
                <article
                  key={item.id}
                  data-testid={`announcement-item-${item.id}`}
                  className={`grimoire-card p-4 ${
                    isFocused
                      ? 'border-[var(--brass)] ring-1 ring-[var(--brass)]/35'
                      : ''
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded border px-1.5 py-0.5 text-[11px] font-medium ${getKindBadgeClass(item.kind)}`}
                      >
                        {ANNOUNCEMENT_KIND_LABEL[item.kind]}
                      </span>
                      {item.version ? (
                        <span className="rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--ink)]">
                          {item.version}
                        </span>
                      ) : null}
                      {item.pinned ? (
                        <span className="rounded border border-[var(--brass)]/40 bg-[#F4ECE0] px-1.5 py-0.5 text-[11px] font-medium text-[var(--brass)]">
                          置顶
                        </span>
                      ) : null}
                    </div>
                    {publishTime ? (
                      <time className="text-[11px] text-[var(--ink-muted)]">
                        {publishTime}
                      </time>
                    ) : null}
                  </div>

                  <h4 className="font-manuscript mt-2 text-base font-semibold text-[var(--ink)]">
                    {item.title}
                  </h4>

                  <TiptapJsonView doc={item.body} className="mt-2" />
                </article>
              )
            })
          )}
        </div>
      </div>
    </div>
  )
}
