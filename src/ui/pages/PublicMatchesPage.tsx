import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { LayoutGroup, motion } from 'motion/react'
import type {
  PublicMatchWinnerFilter,
  PublicStorytellerFolioItem,
  PublicStorytellersFeedResponse,
} from '@/lib/socialContent'
import {
  addBookmark,
  fetchPublicStorytellersFeed,
  removeBookmark,
} from '../lib/socialApi'
import { useAuth } from '../hooks/useAuth'
import { useLocale } from '../hooks/useLocale'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import {
  MOTION_SPRINGS,
  motionSpring,
  motionTransition,
} from '../lib/motionPrefs'
import { DraftingRuleDivider } from '../components/GrimoireOrnaments'
import { GrimoireSkeleton } from '../components/GrimoireSkeleton'
import { MyPublicMatchesTab } from '../components/social/public/MyPublicMatchesTab'
import { PublicMatchesFeedTab } from '../components/social/public/PublicMatchesFeedTab'
import { PublicPlazaAuthGate } from '../components/social/public/PublicPlazaAuthGate'
import { StorytellerFolioShelf } from '../components/social/public/StorytellerFolioShelf'
import { StorytellerFolioSpread } from '../components/social/public/StorytellerFolioSpread'

type PlazaTab = 'feed' | 'mine'
type FeedViewMode = 'storytellers' | 'timeline'

const PLAZA_TABS = [
  { id: 'feed', labelKey: 'common:publicPlaza.tabFeed' },
  { id: 'mine', labelKey: 'common:publicPlaza.tabMine' },
] as const satisfies ReadonlyArray<{ id: PlazaTab; labelKey: string }>

function parseTab(raw: string | null): PlazaTab {
  if (raw === 'mine') return 'mine'
  return 'feed'
}

function parseViewMode(raw: string | null): FeedViewMode {
  if (raw === 'timeline') return 'timeline'
  return 'storytellers'
}

/** Dedicated `/public` plaza page aggregating storyteller folios, timeline feed, and owner publishing controls. */
export function PublicMatchesPage() {
  const { loading, authAvailable, user } = useAuth()
  const { t } = useLocale()
  const motionOn = useMotionEnabled()
  const [searchParams, setSearchParams] = useSearchParams()

  const activeTab = parseTab(searchParams.get('tab'))
  const viewMode = parseViewMode(searchParams.get('view'))
  const selectedHandle = (searchParams.get('st') ?? '').trim().toLowerCase() || null
  const selectedAuthorHandle = (searchParams.get('au') ?? '').trim().toLowerCase() || null
  const selectedMatchId = (searchParams.get('m') ?? '').trim() || null

  // Shared shelf filter state
  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [scriptName, setScriptName] = useState('')
  const [winner, setWinner] = useState<PublicMatchWinnerFilter>('all')
  const [bookmarkedOnly, setBookmarkedOnly] = useState(false)

  const [storytellersData, setStorytellersData] =
    useState<PublicStorytellersFeedResponse | null>(null)
  const [storytellersError, setStorytellersError] = useState<string | null>(null)
  const [loadedKey, setLoadedKey] = useState('')
  const [focusedHandle, setFocusedHandle] = useState<string | null>(null)
  const [bookmarkBusyHandle, setBookmarkBusyHandle] = useState<string | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQ(q.trim()), 200)
    return () => window.clearTimeout(timer)
  }, [q])

  const shouldFetchStorytellers =
    !loading && authAvailable && Boolean(user) && activeTab === 'feed' && viewMode === 'storytellers'
  const reqKey = `${debouncedQ}|${scriptName}|${winner}|${bookmarkedOnly ? '1' : '0'}`
  const storytellersLoading = shouldFetchStorytellers && loadedKey !== reqKey

  useEffect(() => {
    if (!shouldFetchStorytellers) return
    const controller = new AbortController()
    void fetchPublicStorytellersFeed(
      {
        q: debouncedQ || undefined,
        scriptName: scriptName || undefined,
        winner,
        bookmarkedOnly,
      },
      controller.signal,
    )
      .then((res) => {
        if (!controller.signal.aborted) {
          setStorytellersData(res)
          setStorytellersError(null)
          setLoadedKey(reqKey)
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setStorytellersError(
            err instanceof Error ? err.message : t('common:publicPlaza.loadFailed'),
          )
          setLoadedKey(reqKey)
        }
      })
    return () => controller.abort()
  }, [shouldFetchStorytellers, debouncedQ, scriptName, winner, bookmarkedOnly, reqKey, t])

  const storytellers = useMemo(
    () => storytellersData?.items ?? [],
    [storytellersData?.items],
  )

  const selectedStoryteller = useMemo<PublicStorytellerFolioItem | null>(() => {
    if (!selectedHandle) return null
    return storytellers.find((x) => x.handle.toLowerCase() === selectedHandle) ?? null
  }, [selectedHandle, storytellers])

  const handleSelectTab = (tab: PlazaTab) => {
    const next = new URLSearchParams(searchParams)
    next.delete('st')
    next.delete('au')
    next.delete('m')
    if (tab === 'feed') next.delete('tab')
    else next.set('tab', tab)
    setSearchParams(next, { replace: true })
  }

  const handleSelectViewMode = useCallback(
    (mode: FeedViewMode) => {
      const next = new URLSearchParams(searchParams)
      next.delete('st')
      next.delete('au')
      next.delete('m')
      if (mode === 'storytellers') next.delete('view')
      else next.set('view', mode)
      setSearchParams(next, { replace: true })
    },
    [searchParams, setSearchParams],
  )

  const handleOpenStoryteller = useCallback(
    (item: PublicStorytellerFolioItem) => {
      setFocusedHandle(item.handle)
      const next = new URLSearchParams(searchParams)
      next.delete('tab')
      next.delete('view')
      next.delete('au')
      next.delete('m')
      next.set('st', item.handle)
      setSearchParams(next)
    },
    [searchParams, setSearchParams],
  )

  const handleSwitchStorytellerInSpread = useCallback(
    (item: PublicStorytellerFolioItem) => {
      setFocusedHandle(item.handle)
      const next = new URLSearchParams(searchParams)
      next.delete('au')
      next.delete('m')
      next.set('st', item.handle)
      setSearchParams(next, { replace: true })
    },
    [searchParams, setSearchParams],
  )

  const handleCloseSpread = useCallback(() => {
    const next = new URLSearchParams(searchParams)
    next.delete('st')
    next.delete('au')
    next.delete('m')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  const handleOpenSpreadMatch = useCallback(
    (clientId: string, replace = false) => {
      const next = new URLSearchParams(searchParams)
      next.delete('au')
      next.set('m', clientId)
      setSearchParams(next, replace ? { replace: true } : undefined)
    },
    [searchParams, setSearchParams],
  )

  const handleCloseSpreadMatch = useCallback(() => {
    const next = new URLSearchParams(searchParams)
    next.delete('m')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  const handleOpenTimelineMatch = useCallback(
    (authorHandle: string, clientId: string, replace = false) => {
      const next = new URLSearchParams(searchParams)
      next.delete('tab')
      next.delete('st')
      next.set('view', 'timeline')
      next.set('au', authorHandle.trim().toLowerCase())
      next.set('m', clientId)
      setSearchParams(next, replace ? { replace: true } : undefined)
    },
    [searchParams, setSearchParams],
  )

  const handleCloseTimelineMatch = useCallback(() => {
    const next = new URLSearchParams(searchParams)
    next.delete('au')
    next.delete('m')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  const handleToggleBookmark = useCallback(
    async (handle: string, nextBookmarked: boolean) => {
      if (bookmarkBusyHandle) return
      setBookmarkBusyHandle(handle)
      setStorytellersError(null)
      // Optimistic state update
      setStorytellersData((prev) => {
        if (!prev) return prev
        const nextItems = prev.items
          .map((item) =>
            item.handle === handle ? { ...item, isBookmarked: nextBookmarked } : item,
          )
          .filter((item) => (!bookmarkedOnly ? true : item.isBookmarked))
        return {
          ...prev,
          items: nextItems,
          totalStorytellers: bookmarkedOnly ? nextItems.length : prev.totalStorytellers,
        }
      })
      try {
        if (nextBookmarked) await addBookmark(handle)
        else await removeBookmark(handle)
      } catch (err: unknown) {
        // Revert optimistic update on failure
        setStorytellersData((prev) => {
          if (!prev) return prev
          return {
            ...prev,
            items: prev.items.map((item) =>
              item.handle === handle ? { ...item, isBookmarked: !nextBookmarked } : item,
            ),
          }
        })
        setStorytellersError(
          err instanceof Error ? err.message : t('common:publicPlaza.loadFailed'),
        )
      } finally {
        setBookmarkBusyHandle(null)
      }
    },
    [bookmarkBusyHandle, bookmarkedOnly, t],
  )

  const handleResetFilters = useCallback(() => {
    setQ('')
    setDebouncedQ('')
    setScriptName('')
    setWinner('all')
    setBookmarkedOnly(false)
  }, [])

  return (
    <div className="flex flex-col gap-3.5 sm:gap-5">
      <header className="flex flex-col justify-between gap-2 pt-0.5 sm:flex-row sm:items-end sm:gap-3 sm:pt-1">
        <div className="min-w-0">
          <h2 className="heading-page">{t('common:publicPlaza.title')}</h2>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            {t('common:publicPlaza.subtitle')}
          </p>
        </div>
      </header>

      <DraftingRuleDivider />

      {loading ? (
        <GrimoireSkeleton variant="panel" label={t('common:loading.public')} />
      ) : !authAvailable || !user ? (
        <PublicPlazaAuthGate />
      ) : (
        <>
          <LayoutGroup id="public-plaza-tabs">
            <div
              role="tablist"
              aria-label={t('common:publicPlaza.tabsAria')}
              className="inline-flex w-fit flex-wrap rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5"
            >
              {PLAZA_TABS.map((item) => {
                const active = activeTab === item.id
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`public-plaza-tab-${item.id}`}
                    onClick={() => handleSelectTab(item.id)}
                    className={`relative min-h-8 px-3.5 py-1 text-xs font-medium transition-colors ${
                      active
                        ? 'text-[var(--accent)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {active ? (
                      <motion.span
                        layoutId="public-plaza-active-tab"
                        aria-hidden="true"
                        transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                        className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)]"
                      />
                    ) : null}
                    <span className="relative z-10">{t(item.labelKey)}</span>
                  </button>
                )
              })}
            </div>
          </LayoutGroup>

          <motion.div
            key={activeTab}
            role="tabpanel"
            initial={motionOn ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            transition={motionTransition(motionOn, 0.18)}
          >
            {activeTab === 'feed' ? (
              viewMode === 'timeline' ? (
                <PublicMatchesFeedTab
                  selectedAuthorHandle={selectedAuthorHandle}
                  selectedMatchId={selectedMatchId}
                  onOpenMatch={handleOpenTimelineMatch}
                  onCloseMatch={handleCloseTimelineMatch}
                  onSwitchToStorytellers={() => handleSelectViewMode('storytellers')}
                />
              ) : selectedStoryteller ? (
                <StorytellerFolioSpread
                  storyteller={selectedStoryteller}
                  storytellers={storytellers}
                  initialScriptName={scriptName}
                  initialWinner={winner}
                  selectedMatchId={selectedMatchId}
                  onOpenMatch={handleOpenSpreadMatch}
                  onCloseMatch={handleCloseSpreadMatch}
                  onSelectStoryteller={handleSwitchStorytellerInSpread}
                  onClose={handleCloseSpread}
                  onToggleBookmark={handleToggleBookmark}
                  bookmarkBusyHandle={bookmarkBusyHandle}
                />
              ) : (
                <StorytellerFolioShelf
                  data={storytellersData}
                  loading={storytellersLoading}
                  error={storytellersError}
                  q={q}
                  scriptName={scriptName}
                  winner={winner}
                  bookmarkedOnly={bookmarkedOnly}
                  focusedHandle={focusedHandle}
                  bookmarkBusyHandle={bookmarkBusyHandle}
                  onChangeQ={setQ}
                  onChangeScriptName={setScriptName}
                  onChangeWinner={setWinner}
                  onToggleBookmarkedOnly={() => setBookmarkedOnly((v) => !v)}
                  onResetFilters={handleResetFilters}
                  onSwitchToTimeline={() => handleSelectViewMode('timeline')}
                  onFocusHandleChange={setFocusedHandle}
                  onOpenStoryteller={handleOpenStoryteller}
                  onToggleBookmark={handleToggleBookmark}
                />
              )
            ) : (
              <MyPublicMatchesTab />
            )}
          </motion.div>
        </>
      )}
    </div>
  )
}

export default PublicMatchesPage
