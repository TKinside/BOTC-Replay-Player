import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { LayoutGroup, motion } from 'motion/react'
import type { FactionId, Match } from '@/domain'
import {
  formatSeatNumber,
  type ClaimedMatchItem,
  type ClaimedMatchesResponse,
  type IncomingClaimItem,
  type IncomingClaimsResponse,
} from '@/lib/communityContent'
import type {
  PublicMatchWinnerFilter,
  PublicStorytellerFolioItem,
  PublicStorytellersFeedResponse,
} from '@/lib/socialContent'
import {
  actOnSeatClaim,
  fetchIncomingClaims,
  fetchMyClaimedMatches,
} from '../lib/communityApi'
import { FACTION_COLOR } from '../lib/factionColor'
import {
  addBookmark,
  fetchPublicProfileMatch,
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
import { DraftingEmptyEmblem } from '../components/DraftingEmptyEmblem'
import { DraftingRuleDivider, TarotCornerBrackets } from '../components/GrimoireOrnaments'
import { GrimoireSkeleton } from '../components/GrimoireSkeleton'
import { ClaimedPlayerStatsCard } from '../components/community/ClaimedPlayerStatsCard'
import {
  PublicMatchViewerModal,
  type PublicMatchViewerAuthor,
} from '../components/social/PublicMatchViewerModal'
import { UserAvatar } from '../components/social/UserAvatar'
import { UserGroupBadge } from '../components/social/UserGroupBadge'
import { MyPublicMatchesTab } from '../components/social/public/MyPublicMatchesTab'
import { PublicMatchesFeedTab } from '../components/social/public/PublicMatchesFeedTab'
import { PublicPlazaAuthGate } from '../components/social/public/PublicPlazaAuthGate'
import { StorytellerFolioShelf } from '../components/social/public/StorytellerFolioShelf'
import { StorytellerFolioSpread } from '../components/social/public/StorytellerFolioSpread'

type PlazaTab = 'feed' | 'participated' | 'mine'
type FeedViewMode = 'storytellers' | 'timeline'
type MatchFocusSection = 'comments' | 'claims' | null

const VALID_FACTIONS: ReadonlySet<string> = new Set<FactionId>([
  'townsfolk',
  'outsider',
  'minion',
  'demon',
  'traveler',
  'fabled',
  'loric',
  'unknown',
])

function toFactionId(raw: string | null | undefined): FactionId {
  return raw && VALID_FACTIONS.has(raw) ? (raw as FactionId) : 'unknown'
}

const PLAZA_TABS = [
  { id: 'feed', labelKey: 'common:publicPlaza.tabFeed' },
  { id: 'participated', labelKey: 'common:publicPlaza.tabParticipated' },
  { id: 'mine', labelKey: 'common:publicPlaza.tabMine' },
] as const satisfies ReadonlyArray<{ id: PlazaTab; labelKey: string }>

function parseTab(raw: string | null): PlazaTab {
  if (raw === 'mine') return 'mine'
  if (raw === 'participated') return 'participated'
  return 'feed'
}

function parseViewMode(raw: string | null): FeedViewMode {
  if (raw === 'timeline') return 'timeline'
  return 'storytellers'
}

function parseFocusSection(raw: string | null): MatchFocusSection {
  if (raw === 'comments' || raw === 'claims') return raw
  return null
}

function claimedOutcomeSpineColor(won: boolean | null): string {
  if (won === true) return '#35536B'
  if (won === false) return '#8E3B36'
  return '#9C7A3C'
}

/** Dedicated `/public` plaza page aggregating storyteller folios, timeline feed, and owner publishing controls. */
export function PublicMatchesPage() {
  const { loading, authAvailable, user } = useAuth()
  const { locale, t } = useLocale()
  const motionOn = useMotionEnabled()
  const [searchParams, setSearchParams] = useSearchParams()

  const activeTab = parseTab(searchParams.get('tab'))
  const viewMode = parseViewMode(searchParams.get('view'))
  const selectedHandle = (searchParams.get('st') ?? '').trim().toLowerCase() || null
  const selectedAuthorHandle = (searchParams.get('au') ?? '').trim().toLowerCase() || null
  const selectedMatchId = (searchParams.get('m') ?? '').trim() || null
  const directOwnerHandle =
    (searchParams.get('owner') ?? searchParams.get('handle') ?? '')
      .trim()
      .replace(/^@+/, '')
      .toLowerCase() || null
  const directMatchParam = (searchParams.get('match') ?? '').trim() || null
  const directFocusSection = parseFocusSection(searchParams.get('focus'))
  const urlModalHandle =
    directOwnerHandle ??
    (directFocusSection && selectedMatchId
      ? (selectedAuthorHandle ?? selectedHandle)
      : null)
  const urlModalMatchId = urlModalHandle ? (directMatchParam ?? selectedMatchId) : null
  const urlModalKey =
    urlModalHandle && urlModalMatchId ? `${urlModalHandle}:${urlModalMatchId}` : ''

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

  // Direct URL & card-triggered match viewer modal state
  const [urlViewerState, setUrlViewerState] = useState<{
    key: string
    match: Match | null
    author: PublicMatchViewerAuthor | null
    error: string | null
  }>({ key: '', match: null, author: null, error: null })
  const [manualModal, setManualModal] = useState<{
    clientId: string
    match: Match
    author: PublicMatchViewerAuthor | null
    initialSection: MatchFocusSection
  } | null>(null)
  const [openingModalKey, setOpeningModalKey] = useState<string | null>(null)
  const [modalActionError, setModalActionError] = useState<string | null>(null)

  // Participated (claimed) matches state
  const [participatedData, setParticipatedData] = useState<ClaimedMatchesResponse | null>(null)
  const [participatedLoading, setParticipatedLoading] = useState(false)
  const [participatedError, setParticipatedError] = useState<string | null>(null)
  const [participatedReloadTick, setParticipatedReloadTick] = useState(0)

  // Storyteller incoming seat claims state
  const [incomingData, setIncomingData] = useState<IncomingClaimsResponse | null>(null)
  const [incomingLoading, setIncomingLoading] = useState(false)
  const [incomingError, setIncomingError] = useState<string | null>(null)
  const [incomingBusyId, setIncomingBusyId] = useState<string | null>(null)
  const [incomingReloadTick, setIncomingReloadTick] = useState(0)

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

  // Direct URL query match viewer fetch (`?m=<id>&owner=<handle>&focus=...` or `?match=<id>&handle=<handle>`)
  useEffect(() => {
    if (loading || !authAvailable || !user || !urlModalHandle || !urlModalMatchId) return
    const controller = new AbortController()
    const key = `${urlModalHandle}:${urlModalMatchId}`
    void fetchPublicProfileMatch(urlModalHandle, urlModalMatchId, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setUrlViewerState({
            key,
            match: res.match,
            author: res.author,
            error: null,
          })
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setUrlViewerState({
            key,
            match: null,
            author: null,
            error: err instanceof Error ? err.message : t('common:publicPlaza.loadFailed'),
          })
        }
      })
    return () => controller.abort()
  }, [loading, authAvailable, user, urlModalHandle, urlModalMatchId, t])

  // Fetch user's participated (claimed) matches when the Participated tab is active
  useEffect(() => {
    if (loading || !authAvailable || !user || activeTab !== 'participated') return
    const controller = new AbortController()
    queueMicrotask(() => {
      if (controller.signal.aborted) return
      setParticipatedLoading(true)
      setParticipatedError(null)
      void fetchMyClaimedMatches(controller.signal)
        .then((res) => {
          if (!controller.signal.aborted) {
            setParticipatedData(res)
          }
        })
        .catch((err: unknown) => {
          if (!controller.signal.aborted) {
            setParticipatedError(
              err instanceof Error ? err.message : t('common:publicPlaza.loadFailed'),
            )
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setParticipatedLoading(false)
        })
    })
    return () => controller.abort()
  }, [loading, authAvailable, user, activeTab, participatedReloadTick, t])

  // Fetch incoming storyteller seat claim requests whenever signed in (drives badge + mine tab section)
  useEffect(() => {
    if (loading || !authAvailable || !user) return
    const controller = new AbortController()
    queueMicrotask(() => {
      if (controller.signal.aborted) return
      setIncomingLoading(true)
      setIncomingError(null)
      void fetchIncomingClaims(controller.signal)
        .then((res) => {
          if (!controller.signal.aborted) {
            setIncomingData(res)
          }
        })
        .catch((err: unknown) => {
          if (!controller.signal.aborted) {
            setIncomingError(
              err instanceof Error ? err.message : t('common:community.claims.loadFailed'),
            )
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setIncomingLoading(false)
        })
    })
    return () => controller.abort()
  }, [loading, authAvailable, user, activeTab, incomingReloadTick, t])

  const incomingPendingCount = incomingData?.pendingCount ?? 0
  const incomingItems = useMemo(() => incomingData?.items ?? [], [incomingData?.items])
  const participatedItems = useMemo(
    () => participatedData?.items ?? [],
    [participatedData?.items],
  )

  const handleOpenMatchInModal = useCallback(
    async (
      ownerHandle: string,
      clientId: string,
      initialSection: MatchFocusSection,
      busyKey: string,
    ) => {
      if (openingModalKey) return
      setOpeningModalKey(busyKey)
      setModalActionError(null)
      try {
        const res = await fetchPublicProfileMatch(ownerHandle, clientId)
        setManualModal({
          clientId,
          match: res.match,
          author: res.author,
          initialSection,
        })
      } catch (err: unknown) {
        setModalActionError(
          err instanceof Error ? err.message : t('common:publicPlaza.loadFailed'),
        )
      } finally {
        setOpeningModalKey(null)
      }
    },
    [openingModalKey, t],
  )

  const handleCloseViewerModal = useCallback(() => {
    if (manualModal) {
      setManualModal(null)
      if (activeTab === 'mine') {
        setIncomingReloadTick((n) => n + 1)
      }
      return
    }
    if (urlModalKey) {
      const next = new URLSearchParams(searchParams)
      next.delete('m')
      next.delete('match')
      next.delete('owner')
      next.delete('handle')
      next.delete('focus')
      next.delete('comment')
      next.delete('claim')
      setSearchParams(next, { replace: true })
    }
  }, [manualModal, activeTab, urlModalKey, searchParams, setSearchParams])

  const handleIncomingClaimAction = useCallback(
    async (item: IncomingClaimItem, action: 'approve' | 'reject') => {
      if (incomingBusyId) return
      setIncomingBusyId(item.id)
      setIncomingError(null)
      try {
        await actOnSeatClaim(item.id, action)
        setIncomingData((prev) => {
          if (!prev) return prev
          const nextItems = prev.items.filter((x) => x.id !== item.id)
          return {
            pendingCount: Math.max(0, nextItems.length),
            items: nextItems,
          }
        })
        setIncomingReloadTick((n) => n + 1)
      } catch (err: unknown) {
        setIncomingError(
          err instanceof Error ? err.message : t('common:community.claims.actionFailed'),
        )
      } finally {
        setIncomingBusyId(null)
      }
    },
    [incomingBusyId, t],
  )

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
    next.delete('match')
    next.delete('owner')
    next.delete('handle')
    next.delete('focus')
    next.delete('comment')
    next.delete('claim')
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
                    <span className="relative z-10 inline-flex items-center gap-1.5">
                      <span>{t(item.labelKey)}</span>
                      {item.id === 'mine' && incomingPendingCount > 0 ? (
                        <span
                          data-testid="public-plaza-incoming-badge"
                          className="inline-flex h-4 min-w-4 items-center justify-center rounded-[2px] bg-[var(--accent)] px-1 text-[10px] font-semibold leading-none text-[#FBF8F0] tabular-nums"
                        >
                          {incomingPendingCount > 99 ? '99+' : incomingPendingCount}
                        </span>
                      ) : null}
                    </span>
                  </button>
                )
              })}
            </div>
          </LayoutGroup>

          {modalActionError ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--danger)]/40 bg-[#F4E6E3]/80 px-3 py-2 text-xs text-[var(--danger)]"
            >
              <span>{modalActionError}</span>
              <button
                type="button"
                onClick={() => setModalActionError(null)}
                className="btn-ghost min-h-7 px-2 text-xs text-[var(--danger)]"
              >
                {t('common:actions.close')}
              </button>
            </div>
          ) : null}

          {urlModalKey && urlViewerState.key === urlModalKey && urlViewerState.error ? (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--danger)]/40 bg-[#F4E6E3]/80 px-3 py-2 text-xs text-[var(--danger)]"
            >
              <span>{urlViewerState.error}</span>
              <button
                type="button"
                onClick={handleCloseViewerModal}
                className="btn-ghost min-h-7 px-2 text-xs text-[var(--danger)]"
              >
                {t('common:actions.close')}
              </button>
            </div>
          ) : null}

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
                  selectedAuthorHandle={urlModalKey ? null : selectedAuthorHandle}
                  selectedMatchId={urlModalKey ? null : selectedMatchId}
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
                  selectedMatchId={urlModalKey ? null : selectedMatchId}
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
            ) : activeTab === 'participated' ? (
              <div
                data-testid="public-plaza-participated-panel"
                className="space-y-4"
              >
                <ClaimedPlayerStatsCard
                  stats={participatedData?.stats}
                  loading={participatedLoading && !participatedData}
                />

                {participatedError ? (
                  <p
                    role="alert"
                    className="rounded-[2px] border border-[var(--danger)]/40 bg-[#F4E6E3]/80 px-3 py-2 text-xs text-[var(--danger)]"
                  >
                    {participatedError}
                  </p>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-medium text-[var(--ink-muted)] tabular-nums">
                    {t('common:publicPlaza.participatedCount', {
                      count: participatedItems.length,
                    })}
                  </p>
                  <button
                    type="button"
                    disabled={participatedLoading}
                    onClick={() => setParticipatedReloadTick((n) => n + 1)}
                    className="btn-secondary min-h-8 px-3 text-xs"
                  >
                    {t('common:community.claims.refreshBtn')}
                  </button>
                </div>

                {participatedLoading && !participatedData ? (
                  <GrimoireSkeleton
                    variant="panel"
                    label={t('common:loading.public')}
                  />
                ) : participatedItems.length === 0 ? (
                  <div className="grimoire-sheet relative px-6 py-12 text-center">
                    <TarotCornerBrackets />
                    <div className="relative z-10 flex flex-col items-center gap-2">
                      <DraftingEmptyEmblem variant="scroll" className="size-10 opacity-75" />
                      <p className="font-manuscript text-sm text-[var(--ink)]">
                        {t('common:publicPlaza.participatedEmpty')}
                      </p>
                      <p className="max-w-md text-xs text-[var(--ink-muted)]">
                        {t('common:publicPlaza.participatedEmptyHint')}
                      </p>
                    </div>
                  </div>
                ) : (
                  <ul className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {participatedItems.map((item: ClaimedMatchItem) => {
                      const faction = toFactionId(item.faction)
                      const busyKey = `participated-${item.claimId}`
                      const busy = openingModalKey === busyKey
                      return (
                        <li
                          key={item.claimId}
                          data-testid={`public-participated-match-${item.matchClientId}`}
                          className="folio-dossier-card relative flex flex-col justify-between gap-3 overflow-hidden py-3.5 pr-4 pl-5"
                        >
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
                            style={{ backgroundColor: claimedOutcomeSpineColor(item.won) }}
                          />
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-start justify-between gap-2">
                              <h4 className="font-manuscript min-w-0 flex-1 truncate text-base font-semibold text-[var(--ink)]">
                                {item.matchTitle || item.scriptName}
                              </h4>
                              <span
                                className={`shrink-0 rounded-[2px] border px-1.5 py-0.5 text-[10px] font-medium ${
                                  item.won === true
                                    ? 'border-[#35536B]/35 bg-[#35536B]/8 text-[#35536B]'
                                    : item.won === false
                                      ? 'border-[#8E3B36]/35 bg-[#8E3B36]/8 text-[#8E3B36]'
                                      : 'border-[#9C7A3C]/35 bg-[#9C7A3C]/8 text-[#8A692F]'
                                }`}
                              >
                                {item.won === true
                                  ? t('common:profile.claimedWin')
                                  : item.won === false
                                    ? t('common:profile.claimedLoss')
                                    : t('common:profile.claimedDraw')}
                              </span>
                            </div>
                            <p className="flex flex-wrap items-center gap-1.5 text-xs text-[var(--ink-muted)] tabular-nums">
                              <span>{item.scriptName}</span>
                              {item.scriptVersion ? (
                                <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1 font-mono text-[10px]">
                                  {item.scriptVersion}
                                </span>
                              ) : null}
                              <span>· {item.playerCount}P</span>
                              <span>·</span>
                              <span
                                className="font-medium"
                                style={{ color: FACTION_COLOR[faction] }}
                              >
                                {item.roleName
                                  ? t('common:profile.claimedSeatMeta', {
                                      seat: item.seatIndex + 1,
                                      role: item.roleName,
                                    })
                                  : `${formatSeatNumber(item.seatIndex, locale)} · ${item.seatName}`}
                              </span>
                            </p>
                          </div>
                          <div className="flex items-center justify-between gap-2 border-t border-[var(--line)]/60 pt-2">
                            <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-[var(--ink-muted)]">
                              <UserAvatar
                                avatarUrl={item.ownerAvatarUrl}
                                displayName={item.ownerDisplayName}
                                handle={item.ownerHandle}
                                size="xs"
                              />
                              <span className="truncate">
                                {t('common:profile.claimedByStoryteller', {
                                  name: item.ownerDisplayName,
                                })}
                              </span>
                              <span className="shrink-0 tabular-nums">
                                · {item.playedAt.slice(0, 10)}
                              </span>
                            </div>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void handleOpenMatchInModal(
                                  item.ownerHandle,
                                  item.matchClientId,
                                  null,
                                  busyKey,
                                )
                              }
                              className="btn-secondary min-h-8 shrink-0 px-3 text-xs"
                            >
                              {busy
                                ? t('common:loading.generic')
                                : t('common:publicPlaza.openReplayBtn')}
                            </button>
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </div>
            ) : (
              <div className="space-y-4">
                <section
                  data-testid="public-incoming-claims-section"
                  className="grimoire-card relative space-y-3 p-4"
                >
                  <TarotCornerBrackets className="z-10" />
                  <div className="relative z-10 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="heading-card text-[var(--ink)]">
                        {t('common:publicPlaza.tabIncomingClaims')}
                      </h3>
                      {incomingPendingCount > 0 ? (
                        <span
                          data-testid="public-incoming-claims-count"
                          className="inline-flex h-5 min-w-5 items-center justify-center rounded-[2px] bg-[var(--accent)] px-1.5 text-[11px] font-semibold leading-none text-[#FBF8F0] tabular-nums"
                        >
                          {incomingPendingCount}
                        </span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      disabled={incomingLoading}
                      onClick={() => setIncomingReloadTick((n) => n + 1)}
                      className="btn-secondary min-h-7 px-2.5 text-[11px]"
                    >
                      {t('common:community.claims.refreshBtn')}
                    </button>
                  </div>

                  {incomingError ? (
                    <p
                      role="alert"
                      className="relative z-10 rounded-[2px] border border-[var(--danger)]/40 bg-[#F4E6E3]/80 px-3 py-1.5 text-xs text-[var(--danger)]"
                    >
                      {incomingError}
                    </p>
                  ) : null}

                  {incomingLoading && !incomingData ? (
                    <p className="relative z-10 py-3 text-xs text-[var(--ink-muted)]">
                      {t('common:loading.generic')}
                    </p>
                  ) : incomingItems.length === 0 ? (
                    <p className="relative z-10 text-xs text-[var(--ink-muted)]">
                      {t('common:publicPlaza.incomingClaimsEmpty')}
                    </p>
                  ) : (
                    <div className="relative z-10 space-y-2">
                      {incomingItems.map((item) => {
                        const actionBusy = incomingBusyId === item.id
                        const openBusyKey = `incoming-${item.id}`
                        const openBusy = openingModalKey === openBusyKey
                        return (
                          <div
                            key={item.id}
                            data-testid={`incoming-claim-row-${item.id}`}
                            className="flex flex-col gap-2.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/75 p-3 sm:flex-row sm:items-center sm:justify-between"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                                <UserAvatar
                                  avatarUrl={item.claimer.avatarUrl}
                                  displayName={item.claimer.displayName}
                                  handle={item.claimer.handle}
                                  size="xs"
                                />
                                <span className="font-semibold text-[var(--ink)]">
                                  {item.claimer.displayName}
                                </span>
                                <UserGroupBadge badge={item.claimer.groupBadge} />
                                <span className="font-mono text-[11px] text-[var(--ink-muted)]">
                                  @{item.claimer.handle}
                                </span>
                              </div>
                              <p className="text-xs text-[var(--ink)]">
                                <span className="font-manuscript font-medium">
                                  {item.matchTitle || item.scriptName}
                                </span>
                                <span className="mx-1.5 text-[var(--ink-muted)]">·</span>
                                <span className="tabular-nums text-[var(--ink-muted)]">
                                  {formatSeatNumber(item.seatIndex, locale)} ({item.seatName})
                                  {item.roleName ? ` · ${item.roleName}` : ''}
                                </span>
                              </p>
                              {item.note.trim() ? (
                                <p className="text-[11px] text-[var(--ink-muted)]">
                                  “{item.note.trim()}”
                                </p>
                              ) : null}
                            </div>

                            <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                disabled={actionBusy || incomingBusyId !== null}
                                data-testid={`incoming-claim-approve-${item.id}`}
                                onClick={() => void handleIncomingClaimAction(item, 'approve')}
                                className="btn-primary min-h-8 px-2.5 text-xs"
                              >
                                {t('common:community.claims.approveBtn')}
                              </button>
                              <button
                                type="button"
                                disabled={actionBusy || incomingBusyId !== null}
                                data-testid={`incoming-claim-reject-${item.id}`}
                                onClick={() => void handleIncomingClaimAction(item, 'reject')}
                                className="btn-secondary min-h-8 px-2.5 text-xs"
                              >
                                {t('common:community.claims.rejectBtn')}
                              </button>
                              <button
                                type="button"
                                disabled={openBusy}
                                data-testid={`incoming-claim-open-${item.id}`}
                                onClick={() =>
                                  void handleOpenMatchInModal(
                                    item.ownerHandle,
                                    item.matchClientId,
                                    'claims',
                                    openBusyKey,
                                  )
                                }
                                className="btn-ghost min-h-8 border border-[var(--line)] px-2.5 text-xs"
                              >
                                {openBusy
                                  ? t('common:loading.generic')
                                  : t('common:publicPlaza.openReplayBtn')}
                              </button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </section>

                <MyPublicMatchesTab />
              </div>
            )}
          </motion.div>

          <PublicMatchViewerModal
            match={
              manualModal
                ? manualModal.match
                : urlModalKey && urlViewerState.key === urlModalKey
                  ? urlViewerState.match
                  : null
            }
            author={
              manualModal
                ? manualModal.author
                : urlModalKey && urlViewerState.key === urlModalKey
                  ? urlViewerState.author
                  : null
            }
            matchClientId={
              manualModal
                ? manualModal.clientId
                : urlModalKey
                  ? (urlModalMatchId ?? undefined)
                  : undefined
            }
            initialSection={
              manualModal
                ? manualModal.initialSection
                : urlModalKey
                  ? directFocusSection
                  : null
            }
            onClose={handleCloseViewerModal}
          />
        </>
      )}
    </div>
  )
}

export default PublicMatchesPage
