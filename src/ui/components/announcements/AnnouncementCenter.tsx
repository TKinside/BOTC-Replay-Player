import { useEffect, useMemo, useState } from 'react'
import { LayoutGroup, motion, useIsPresent } from 'motion/react'
import type { AnnouncementItem, AnnouncementKind } from '@/lib/announcementContent'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { MOTION_SPRINGS, motionSpring } from '../../lib/motionPrefs'
import { GrimoireDialogSurface } from '../motion/GrimoireDialog'
import { DraftingEmptyEmblem } from '../DraftingEmptyEmblem'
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
  const { t } = useLocale()
  const hasUnread = unreadCount > 0
  const label = hasUnread
    ? t('common:announcement.centerUnreadAria', { count: unreadCount })
    : t('common:announcement.centerAria')
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="announcement-bell"
      aria-label={label}
      title={label}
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
      <span className="hidden sm:inline">{t('common:announcement.bell')}</span>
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

const FILTER_TAB_IDS: readonly FilterTab[] = [
  'all',
  'changelog',
  'maintenance',
  'notice',
]

function formatAnnouncementTime(iso: string | null, locale: string): string {
  if (!iso) return ''
  const ms = Date.parse(iso)
  if (!Number.isFinite(ms)) return ''
  return new Intl.DateTimeFormat(locale, {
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
  const { locale, t } = useLocale()
  const [filter, setFilter] = useState<FilterTab>('all')
  const isPresent = useIsPresent()
  const motionOn = useMotionEnabled()

  useEffect(() => {
    if (!isPresent) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, isPresent])

  const filteredItems = useMemo(() => {
    if (filter === 'all') return items
    return items.filter((item) => item.kind === filter)
  }, [items, filter])

  return (
    <GrimoireDialogSurface
      variant="center"
      zIndexClass="z-40"
      ariaLabelledBy="announcement-center-title"
      testId="announcement-center-modal"
      onBackdropClick={onClose}
      panelClassName="flex max-h-[90dvh] w-full max-w-2xl flex-col p-4"
    >
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 id="announcement-center-title" className="heading-card">
          {t('common:announcement.centerTitle')}
        </h3>
        <button
          type="button"
          onClick={onClose}
          data-testid="announcement-center-close"
          className="btn-ghost min-h-9 shrink-0 px-2.5 text-xs"
          aria-label={t('common:announcement.closeCenter')}
        >
          {t('common:actions.close')}
        </button>
      </div>

      <LayoutGroup id="announcement-filter-tabs">
        <div className="mb-3 flex flex-wrap gap-1 border-b border-[var(--line)] pb-2.5">
          {FILTER_TAB_IDS.map((tabId) => {
            const active = filter === tabId
            const label =
              tabId === 'all'
                ? t('common:announcement.filterAll')
                : t(`common:announcement.kind.${tabId}`)
            return (
              <button
                key={tabId}
                type="button"
                onClick={() => setFilter(tabId)}
                className={`relative rounded-[2px] px-2.5 py-1 text-xs font-medium transition-colors touch-manipulation ${
                  active
                    ? 'text-[var(--accent)]'
                    : 'text-[var(--ink-muted)] hover:bg-[var(--bg-deep)] hover:text-[var(--ink)]'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="announcement-filter-pill"
                    layoutDependency={filter}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)] bg-[var(--bg-elevated)]"
                    transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                  />
                )}
                <span className="relative z-10">{label}</span>
              </button>
            )
          })}
        </div>
      </LayoutGroup>

        <div className="flex-1 space-y-3 overflow-y-auto pr-1">
          {filteredItems.length === 0 ? (
            <div className="grimoire-card px-4 py-8 text-center text-sm text-[var(--ink-muted)]">
              <DraftingEmptyEmblem
                variant="bell"
                className="mx-auto mb-2 size-9 opacity-75"
              />
              {t('common:announcement.empty')}
            </div>
          ) : (
            filteredItems.map((item) => {
              const isFocused = focusAnnouncementId === item.id
              const publishTime = formatAnnouncementTime(
                item.startsAt ?? item.createdAt,
                locale,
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
                        {t(`common:announcement.kind.${item.kind}`)}
                      </span>
                      {item.version ? (
                        <span className="rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--ink)]">
                          {item.version}
                        </span>
                      ) : null}
                      {item.pinned ? (
                        <span className="rounded border border-[var(--brass)]/40 bg-[#F4ECE0] px-1.5 py-0.5 text-[11px] font-medium text-[var(--brass)]">
                          {t('common:announcement.pinned')}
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
    </GrimoireDialogSurface>
  )
}
