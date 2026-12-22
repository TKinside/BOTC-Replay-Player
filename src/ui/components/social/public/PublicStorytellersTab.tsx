import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { buildProfilePath, type StorytellerDirectoryItem } from '@/lib/socialContent'
import {
  addBookmark,
  fetchBookmarks,
  removeBookmark,
  searchStorytellerProfiles,
} from '../../../lib/socialApi'
import { useLocale } from '../../../hooks/useLocale'
import { DraftingEmptyEmblem } from '../../DraftingEmptyEmblem'
import { TarotCornerBrackets } from '../../GrimoireOrnaments'
import { UserAvatar } from '../UserAvatar'
import { UserGroupBadge } from '../UserGroupBadge'

type SubTab = 'search' | 'bookmarks'

/** Full-width storyteller search and bookmarks tab inside `/public`. */
export function PublicStorytellersTab() {
  const { t } = useLocale()
  const [subTab, setSubTab] = useState<SubTab>('search')
  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [items, setItems] = useState<StorytellerDirectoryItem[]>([])
  const [bookmarks, setBookmarks] = useState<StorytellerDirectoryItem[]>([])
  const [busyHandle, setBusyHandle] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadedKey, setLoadedKey] = useState('')
  const reqKey = `${subTab}:${debouncedQ}`
  const loading = loadedKey !== reqKey

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(q.trim()), 200)
    return () => window.clearTimeout(timer)
  }, [q])

  const loadData = useCallback(
    (signal?: AbortSignal) => {
      if (subTab === 'bookmarks') {
        return fetchBookmarks(signal)
          .then((list) => {
            if (!signal?.aborted) {
              setBookmarks(list)
              setError(null)
              setLoadedKey(reqKey)
            }
          })
          .catch((err: unknown) => {
            if (!signal?.aborted) {
              setError(err instanceof Error ? err.message : t('common:publicPlaza.loadFailed'))
              setLoadedKey(reqKey)
            }
          })
      }
      return searchStorytellerProfiles(debouncedQ, 30, signal)
        .then((list) => {
          if (!signal?.aborted) {
            setItems(list)
            setError(null)
            setLoadedKey(reqKey)
          }
        })
        .catch((err: unknown) => {
          if (!signal?.aborted) {
            setError(err instanceof Error ? err.message : t('common:publicPlaza.loadFailed'))
            setLoadedKey(reqKey)
          }
        })
    },
    [subTab, debouncedQ, reqKey, t],
  )

  useEffect(() => {
    const controller = new AbortController()
    void loadData(controller.signal)
    return () => controller.abort()
  }, [loadData])

  const handleToggleBookmark = async (handle: string, nextBookmarked: boolean) => {
    if (busyHandle) return
    setBusyHandle(handle)
    setError(null)
    try {
      if (nextBookmarked) await addBookmark(handle)
      else await removeBookmark(handle)
      setItems((prev) =>
        prev.map((x) => (x.handle === handle ? { ...x, isBookmarked: nextBookmarked } : x)),
      )
      setBookmarks((prev) =>
        nextBookmarked ? prev : prev.filter((x) => x.handle !== handle),
      )
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : t('common:publicPlaza.loadFailed'))
    } finally {
      setBusyHandle(null)
    }
  }

  const list = subTab === 'bookmarks' ? bookmarks : items

  return (
    <div className="space-y-4">
      <div className="grimoire-sheet flex flex-wrap items-center justify-between gap-2.5 px-3 py-2.5 sm:px-4">
        <div className="inline-flex rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5">
          {(
            [
              { id: 'search', label: t('common:social.tabSearch') },
              { id: 'bookmarks', label: t('common:social.tabBookmarks') },
            ] as const
          ).map((opt) => (
            <button
              key={opt.id}
              type="button"
              data-testid={`plaza-storytellers-${opt.id}`}
              onClick={() => setSubTab(opt.id)}
              className={`min-h-8 rounded-[2px] px-3 text-xs font-medium transition-colors ${
                subTab === opt.id
                  ? 'border border-[var(--brass)]/60 bg-[var(--bg-elevated)] text-[var(--accent)]'
                  : 'border border-transparent text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {subTab === 'search' ? (
          <input
            type="search"
            value={q}
            data-testid="plaza-storytellers-search-input"
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('common:social.searchPlaceholder')}
            className="min-h-9 min-w-[200px] flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)] sm:max-w-sm"
          />
        ) : null}
      </div>

      {error ? (
        <p className="rounded-[2px] border border-[var(--danger)]/40 bg-[#F4E6E3]/80 px-3 py-2 text-xs text-[var(--danger)]">
          {error}
        </p>
      ) : null}

      {loading && list.length === 0 ? (
        <p className="py-10 text-center text-xs text-[var(--ink-muted)]">
          {t('common:loading.generic')}
        </p>
      ) : list.length === 0 ? (
        <div className="grimoire-sheet relative px-6 py-12 text-center">
          <TarotCornerBrackets />
          <div className="relative z-10 flex flex-col items-center gap-2.5">
            <DraftingEmptyEmblem variant="folio" className="size-10 opacity-75" />
            <p className="text-xs text-[var(--ink-muted)]">
              {subTab === 'bookmarks'
                ? t('common:social.bookmarksEmpty')
                : t('common:social.searchEmpty')}
            </p>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {list.map((item) => {
            const profilePath = buildProfilePath(item.handle)
            return (
              <div
                key={item.handle}
                className="grimoire-card relative flex items-start justify-between gap-3 p-3.5"
              >
                <TarotCornerBrackets className="z-10" />
                <Link
                  to={profilePath}
                  className="relative z-10 flex min-w-0 flex-1 items-start gap-3"
                >
                  <UserAvatar
                    avatarUrl={item.avatarUrl}
                    displayName={item.displayName}
                    handle={item.handle}
                    size="md"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-semibold text-[var(--ink)]">
                        {item.displayName}
                      </span>
                      <UserGroupBadge badge={item.groupBadge} />
                      <span className="truncate font-mono text-[11px] text-[var(--ink-muted)]">
                        @{item.handle}
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-xs text-[var(--ink-muted)]">
                      {item.bio.trim() || t('common:social.noBio')}
                    </p>
                    <p className="mt-1.5 text-[11px] text-[var(--ink-muted)] tabular-nums">
                      {t('common:social.matchCount', { count: item.publicMatchCount })} ·{' '}
                      {t('common:social.scriptCount', { count: item.publicScriptCount })}
                    </p>
                  </div>
                </Link>
                <div className="relative z-10 flex shrink-0 flex-col items-end gap-1.5">
                  <button
                    type="button"
                    disabled={busyHandle === item.handle}
                    onClick={() => void handleToggleBookmark(item.handle, !item.isBookmarked)}
                    className={`min-h-8 rounded-[2px] border px-2.5 text-[11px] font-medium transition-colors ${
                      item.isBookmarked
                        ? 'border-[var(--brass)] bg-[var(--bg-deep)] text-[var(--ink)]'
                        : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:border-[var(--brass)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {item.isBookmarked
                      ? t('common:social.bookmarked')
                      : t('common:social.bookmarkAdd')}
                  </button>
                  <Link to={profilePath} className="text-[11px] text-[var(--crystal)] hover:underline">
                    {t('common:social.visitProfile')}
                  </Link>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
