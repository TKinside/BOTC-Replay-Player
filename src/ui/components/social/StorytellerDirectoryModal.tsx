import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion, useIsPresent } from 'motion/react'
import {
  buildProfilePath,
  type StorytellerDirectoryItem,
} from '@/lib/socialContent'
import { requestAuthModal } from '../../lib/authApi'
import {
  addBookmark,
  fetchBookmarks,
  removeBookmark,
  searchStorytellerProfiles,
} from '../../lib/socialApi'
import { useAuth } from '../../hooks/useAuth'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import {
  MOTION_DURATION,
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
  motionTransition,
} from '../../lib/motionPrefs'
import { DraftingEmptyEmblem } from '../DraftingEmptyEmblem'
import { TarotCornerBrackets } from '../GrimoireOrnaments'
import { GrimoireDialogSurface } from '../motion/GrimoireDialog'
import { UserAvatar } from './UserAvatar'
import { UserGroupBadge } from './UserGroupBadge'

export interface StorytellerDirectoryModalProps {
  open: boolean
  onClose: () => void
}

type DirectoryTab = 'search' | 'bookmarks'

function StorytellerCard({
  item,
  isBookmarked,
  busy,
  onToggleBookmark,
  onNavigate,
}: {
  item: StorytellerDirectoryItem
  isBookmarked: boolean
  busy: boolean
  onToggleBookmark: (handle: string, nextBookmarked: boolean) => void
  onNavigate: () => void
}) {
  const { t } = useLocale()
  const profilePath = buildProfilePath(item.handle)

  return (
    <li className="flex items-start justify-between gap-3 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] p-3 transition-colors hover:border-[var(--line-ornament)]">
      <Link
        to={profilePath}
        onClick={onNavigate}
        className="flex min-w-0 flex-1 items-start gap-3"
      >
        <UserAvatar
          avatarUrl={item.avatarUrl}
          displayName={item.displayName}
          handle={item.handle}
          size="md"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className="truncate text-sm font-semibold text-[var(--ink)]">
              {item.displayName}
            </span>
            <UserGroupBadge badge={item.groupBadge} />
            <span className="truncate font-mono text-[11px] text-[var(--ink-muted)]">
              @{item.handle}
            </span>
          </div>
          <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-[var(--ink-muted)]">
            {item.bio.trim() || t('common:social.noBio')}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-[var(--ink-muted)] tabular-nums">
            <span>{t('common:social.matchCount', { count: item.publicMatchCount })}</span>
            <span>{t('common:social.scriptCount', { count: item.publicScriptCount })}</span>
          </div>
        </div>
      </Link>

      <div className="flex shrink-0 flex-col items-end gap-1.5">
        <button
          type="button"
          disabled={busy}
          data-testid={`directory-bookmark-btn-${item.handle}`}
          onClick={() => onToggleBookmark(item.handle, !isBookmarked)}
          className={`min-h-8 rounded-[2px] border px-2.5 text-[11px] font-medium transition-colors ${
            isBookmarked
              ? 'border-[var(--brass)] bg-[var(--bg-deep)] text-[var(--ink)]'
              : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:border-[var(--brass)] hover:text-[var(--ink)]'
          }`}
        >
          {isBookmarked ? t('common:social.bookmarked') : t('common:social.bookmarkAdd')}
        </button>
        <Link
          to={profilePath}
          onClick={onNavigate}
          className="text-[11px] text-[var(--crystal)] hover:underline"
        >
          {t('common:social.visitProfile')}
        </Link>
      </div>
    </li>
  )
}

function StorytellerDirectoryModalBody({ onClose }: { onClose: () => void }) {
  const { t } = useLocale()
  const motionOn = useMotionEnabled()
  const isPresent = useIsPresent()
  const { user } = useAuth()
  const isLoggedIn = Boolean(user)

  const [activeTab, setActiveTab] = useState<DirectoryTab>('search')
  const [query, setQuery] = useState('')
  const [searchResults, setSearchResults] = useState<StorytellerDirectoryItem[]>([])
  const [bookmarks, setBookmarks] = useState<StorytellerDirectoryItem[]>([])
  const [bookmarkedHandles, setBookmarkedHandles] = useState<Set<string>>(() => new Set())
  const [loadingSearch, setLoadingSearch] = useState(true)
  const [loadingBookmarks, setLoadingBookmarks] = useState(false)
  const [busyHandle, setBusyHandle] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isPresent) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => window.removeEventListener('keydown', onKeyDown, true)
  }, [isPresent, onClose])

  useEffect(() => {
    if (!isLoggedIn) return
    const controller = new AbortController()
    queueMicrotask(() => {
      if (!controller.signal.aborted) setLoadingBookmarks(true)
    })
    void fetchBookmarks(controller.signal)
      .then((items) => {
        if (!controller.signal.aborted) {
          setBookmarks(items)
          setBookmarkedHandles(new Set(items.map((item) => item.handle)))
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : '加载收藏失败')
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingBookmarks(false)
      })
    return () => controller.abort()
  }, [isLoggedIn])

  useEffect(() => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => {
      if (controller.signal.aborted) return
      setLoadingSearch(true)
      setError(null)
      void searchStorytellerProfiles(query, 24, controller.signal)
        .then((items) => {
          if (!controller.signal.aborted) {
            setSearchResults(items)
          }
        })
        .catch((err: unknown) => {
          if (!controller.signal.aborted) {
            setError(err instanceof Error ? err.message : '搜索说书人失败')
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoadingSearch(false)
        })
    }, 180)
    return () => {
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [query])

  const activeBookmarks = isLoggedIn ? bookmarks : []
  const activeBookmarkedHandles = isLoggedIn ? bookmarkedHandles : new Set<string>()

  const handleToggleBookmark = useCallback(
    async (handle: string, nextBookmarked: boolean) => {
      if (!isLoggedIn) {
        onClose()
        requestAuthModal()
        return
      }
      if (busyHandle) return
      setBusyHandle(handle)
      setError(null)
      try {
        if (nextBookmarked) {
          await addBookmark(handle)
          setBookmarkedHandles((prev) => new Set(prev).add(handle))
          const matchItem = searchResults.find((item) => item.handle === handle)
          if (matchItem) {
            setBookmarks((prev) =>
              prev.some((item) => item.handle === handle) ? prev : [matchItem, ...prev],
            )
          }
        } else {
          await removeBookmark(handle)
          setBookmarkedHandles((prev) => {
            const next = new Set(prev)
            next.delete(handle)
            return next
          })
          setBookmarks((prev) => prev.filter((item) => item.handle !== handle))
        }
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : '操作收藏失败')
      } finally {
        setBusyHandle(null)
      }
    },
    [isLoggedIn, busyHandle, onClose, searchResults],
  )

  return (
    <div className="relative p-4 sm:p-6">
      <TarotCornerBrackets />
      <div className="relative z-10 flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] pb-3">
          <h3 className="heading-card flex items-center gap-2 text-[var(--ink)]">
            <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--brass)]" />
            <span>{t('common:social.directoryTitle')}</span>
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('common:actions.close')}
            className="btn-ghost px-2 py-1 text-xs"
          >
            ✕
          </button>
        </div>

        <LayoutGroup id="storyteller-directory-tabs">
          <div
            role="tablist"
            className="inline-flex w-full items-center gap-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-1"
          >
            {(
              [
                { id: 'search', testId: 'directory-tab-search', label: t('common:social.tabSearch') },
                {
                  id: 'bookmarks',
                  testId: 'directory-tab-bookmarks',
                  label: t('common:social.tabBookmarks'),
                  count: isLoggedIn ? activeBookmarks.length : undefined,
                },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.id
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={tab.testId}
                  onClick={() => setActiveTab(tab.id)}
                  className={`relative flex-1 rounded-[2px] px-3 py-1.5 text-xs transition-colors ${
                    active
                      ? 'font-semibold text-[var(--ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {active ? (
                    <motion.span
                      layoutId="storyteller-directory-tab-pill"
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)] shadow-xs"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                    />
                  ) : null}
                  <span className="relative z-10 inline-flex items-center justify-center gap-1.5">
                    <span>{tab.label}</span>
                    {'count' in tab && tab.count !== undefined ? (
                      <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                        {tab.count}
                      </span>
                    ) : null}
                  </span>
                </button>
              )
            })}
          </div>
        </LayoutGroup>

        {error ? (
          <div
            role="alert"
            className="rounded-[2px] border border-[var(--danger)]/45 bg-[#F4E6E3]/80 px-3 py-2 text-xs text-[var(--danger)]"
          >
            {error}
          </div>
        ) : null}

        <div className="relative min-h-[260px]">
          <AnimatePresence mode="popLayout" initial={false}>
            {activeTab === 'search' ? (
              <motion.div
                key="directory-panel-search"
                role="tabpanel"
                initial={motionOn ? { opacity: 0, y: 4 } : false}
                animate={{ opacity: 1, y: 0 }}
                exit={{
                  opacity: 0,
                  pointerEvents: 'none',
                  transition: motionExitTransition(motionOn, MOTION_DURATION.exit),
                }}
                transition={motionTransition(motionOn, MOTION_DURATION.enter)}
                className="space-y-3"
              >
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  data-testid="directory-search-input"
                  placeholder={t('common:social.searchPlaceholder')}
                  className="w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
                />

                {loadingSearch ? (
                  <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] py-10 text-center text-xs text-[var(--ink-muted)]">
                    …
                  </div>
                ) : searchResults.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-panel)]/70 px-4 py-10 text-center">
                    <DraftingEmptyEmblem variant="lens" className="size-9" />
                    <p className="text-xs text-[var(--ink-muted)]">
                      {t('common:social.searchEmpty')}
                    </p>
                  </div>
                ) : (
                  <ul className="max-h-[380px] space-y-2 overflow-y-auto pr-0.5">
                    {searchResults.map((item) => (
                      <StorytellerCard
                        key={item.handle}
                        item={item}
                        isBookmarked={Boolean(
                          activeBookmarkedHandles.has(item.handle) || item.isBookmarked,
                        )}
                        busy={busyHandle === item.handle}
                        onToggleBookmark={(h, next) => void handleToggleBookmark(h, next)}
                        onNavigate={onClose}
                      />
                    ))}
                  </ul>
                )}
              </motion.div>
            ) : (
              <motion.div
                key="directory-panel-bookmarks"
                role="tabpanel"
                initial={motionOn ? { opacity: 0, y: 4 } : false}
                animate={{ opacity: 1, y: 0 }}
                exit={{
                  opacity: 0,
                  pointerEvents: 'none',
                  transition: motionExitTransition(motionOn, MOTION_DURATION.exit),
                }}
                transition={motionTransition(motionOn, MOTION_DURATION.enter)}
                className="space-y-3"
              >
                {!isLoggedIn ? (
                  <div className="flex flex-col items-center gap-3 rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-panel)]/70 px-4 py-10 text-center">
                    <DraftingEmptyEmblem variant="folio" className="size-9" />
                    <p className="text-xs text-[var(--ink-muted)]">
                      {t('common:social.bookmarksLoginHint')}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        onClose()
                        requestAuthModal()
                      }}
                      className="btn-primary min-h-9 px-4 text-xs"
                    >
                      {t('common:profile.loginNowBtn')}
                    </button>
                  </div>
                ) : loadingBookmarks ? (
                  <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] py-10 text-center text-xs text-[var(--ink-muted)]">
                    …
                  </div>
                ) : activeBookmarks.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-panel)]/70 px-4 py-10 text-center">
                    <DraftingEmptyEmblem variant="folio" className="size-9" />
                    <p className="text-xs text-[var(--ink-muted)]">
                      {t('common:social.bookmarksEmpty')}
                    </p>
                  </div>
                ) : (
                  <ul className="max-h-[420px] space-y-2 overflow-y-auto pr-0.5">
                    {activeBookmarks.map((item) => (
                      <StorytellerCard
                        key={item.handle}
                        item={item}
                        isBookmarked
                        busy={busyHandle === item.handle}
                        onToggleBookmark={(h, next) => void handleToggleBookmark(h, next)}
                        onNavigate={onClose}
                      />
                    ))}
                  </ul>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  )
}

/** Modal for searching opted-in storytellers and managing bookmarked storytellers. */
export function StorytellerDirectoryModal({
  open,
  onClose,
}: StorytellerDirectoryModalProps) {
  return (
    <AnimatePresence>
      {open ? (
        <GrimoireDialogSurface
          key="storyteller-directory-surface"
          variant="center"
          zIndexClass="z-40"
          testId="storyteller-directory-modal"
          ariaLabel="Storyteller Directory"
          panelClassName="w-full max-w-xl max-h-[90dvh] overflow-y-auto"
          onBackdropClick={onClose}
        >
          <StorytellerDirectoryModalBody onClose={onClose} />
        </GrimoireDialogSurface>
      ) : null}
    </AnimatePresence>
  )
}
