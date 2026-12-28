import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import type { Match } from '@/domain'
import { localizeScriptName } from '@/lib/roleLocalization'
import {
  buildProfilePath,
  type PublicMatchFeedItem,
  type PublicMatchesFeedResponse,
  type PublicMatchWinnerFilter,
  type PublicStorytellerFolioItem,
} from '@/lib/socialContent'
import { updateSelfProfile } from '../../../lib/authApi'
import { fetchPublicMatchesFeed, fetchPublicProfileMatch } from '../../../lib/socialApi'
import { resolveFolioBinding } from '../../../lib/folioTheme'
import { useAuth } from '../../../hooks/useAuth'
import { useLocale } from '../../../hooks/useLocale'
import { DraftingEmptyEmblem } from '../../DraftingEmptyEmblem'
import { GrimoireSkeleton } from '../../GrimoireSkeleton'
import { TarotCornerBrackets } from '../../GrimoireOrnaments'
import { FolioBookStage } from '../../motion/FolioBookStage'
import {
  MatchReadOnlyStage,
  type MatchReadOnlyStageAuthor,
} from '../MatchReadOnlyStage'
import { UserAvatar } from '../UserAvatar'
import { UserGroupBadge } from '../UserGroupBadge'

const PAGE_SIZE = 12
const SELECT_CLS =
  'min-h-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]'

function winnerBadge(winner: string | null, t: (k: string) => string) {
  if (winner === 'good') {
    return {
      label: t('common:publicPlaza.winnerGood'),
      cls: 'border-[var(--good)]/35 bg-[var(--good)]/10 text-[var(--good)]',
    }
  }
  if (winner === 'evil') {
    return {
      label: t('common:publicPlaza.winnerEvil'),
      cls: 'border-[var(--evil)]/35 bg-[var(--evil)]/10 text-[var(--evil)]',
    }
  }
  return {
    label: t('common:publicPlaza.winnerOther'),
    cls: 'border-[var(--line)] bg-[var(--bg-deep)]/75 text-[var(--ink-muted)]',
  }
}

function CloseBookIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-3.5 shrink-0">
      <path d="M9.5 3.5L5 8L9.5 12.5" stroke="currentColor" strokeWidth="1.4" strokeLinecap="square" />
      <path d="M12.5 3.5V12.5" stroke="currentColor" strokeWidth="1.25" strokeOpacity="0.65" />
    </svg>
  )
}

function BookmarkStarIcon({ filled }: { filled: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-3.5 shrink-0">
      <path
        d="M8 1.6L9.9 5.5L14.2 6.1L11.1 9.1L11.8 13.4L8 11.4L4.2 13.4L4.9 9.1L1.8 6.1L6.1 5.5L8 1.6Z"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
    </svg>
  )
}

export interface StorytellerFolioSpreadProps {
  storyteller: PublicStorytellerFolioItem
  storytellers: PublicStorytellerFolioItem[]
  initialScriptName?: string
  initialWinner?: PublicMatchWinnerFilter
  selectedMatchId?: string | null
  onOpenMatch?: (clientId: string, replace?: boolean) => void
  onCloseMatch?: () => void
  onSelectStoryteller: (item: PublicStorytellerFolioItem) => void
  onClose: () => void
  onToggleBookmark: (handle: string, nextBookmarked: boolean) => void | Promise<void>
  onFolioTitleUpdated?: (handle: string, folioTitle: string) => void
  bookmarkBusyHandle: string | null
}

/** Full-stage open book spread for browsing a single storyteller's public matches and inline read-only reader. */
export function StorytellerFolioSpread({
  storyteller,
  storytellers,
  initialScriptName = '',
  initialWinner = 'all',
  selectedMatchId,
  onOpenMatch,
  onCloseMatch,
  onSelectStoryteller,
  onClose,
  onToggleBookmark,
  onFolioTitleUpdated,
  bookmarkBusyHandle,
}: StorytellerFolioSpreadProps) {
  const { user, setUser } = useAuth()
  const { locale, t } = useLocale()
  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [scriptName, setScriptName] = useState(initialScriptName)
  const [winner, setWinner] = useState<PublicMatchWinnerFilter>(initialWinner)
  const [page, setPage] = useState(1)

  const [data, setData] = useState<PublicMatchesFeedResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loadedKey, setLoadedKey] = useState('')

  // Controlled/uncontrolled match reader state
  const [localMatchId, setLocalMatchId] = useState<string | null>(null)
  const activeMatchId = selectedMatchId !== undefined ? selectedMatchId : localMatchId

  const [readerState, setReaderState] = useState<{
    key: string
    match: Match | null
    author: MatchReadOnlyStageAuthor | null
    error: string | null
  }>({ key: '', match: null, author: null, error: null })
  const [pageTurnDir, setPageTurnDir] = useState<1 | -1>(1)

  // Clear stale reader state whenever leaving match reader mode so re-opening another match never flashes the old one
  const [wasReadingMatch, setWasReadingMatch] = useState(Boolean(activeMatchId))
  if (wasReadingMatch !== Boolean(activeMatchId)) {
    setWasReadingMatch(Boolean(activeMatchId))
    if (!activeMatchId) {
      setReaderState({ key: '', match: null, author: null, error: null })
    }
  }

  // Inline owner rename state
  const [renaming, setRenaming] = useState(false)
  const [renameDraft, setRenameDraft] = useState('')
  const [renameBusy, setRenameBusy] = useState(false)
  const [renameNotice, setRenameNotice] = useState<string | null>(null)
  const [renameError, setRenameError] = useState<string | null>(null)

  const isOwner = Boolean(
    user && user.handle.toLowerCase() === storyteller.handle.toLowerCase(),
  )
  const effectiveFolioTitle = isOwner
    ? (user?.folioTitle ?? storyteller.folioTitle ?? '')
    : (storyteller.folioTitle ?? '')
  const displayFolioTitle =
    effectiveFolioTitle.trim() ||
    t('common:publicPlaza.defaultFolioTitle', { name: storyteller.displayName })

  // Reset pagination, scoped filters, local match, and rename state cleanly when switching storyteller
  const [lastHandle, setLastHandle] = useState(storyteller.handle)
  if (lastHandle !== storyteller.handle) {
    setLastHandle(storyteller.handle)
    setQ('')
    setDebouncedQ('')
    setScriptName(initialScriptName)
    setWinner(initialWinner)
    setPage(1)
    setError(null)
    setLocalMatchId(null)
    setReaderState({ key: '', match: null, author: null, error: null })
    setRenaming(false)
    setRenameNotice(null)
    setRenameError(null)
  }

  const openMatch = useCallback(
    (clientId: string, replace = false) => {
      if (onOpenMatch) onOpenMatch(clientId, replace)
      else setLocalMatchId(clientId)
    },
    [onOpenMatch],
  )

  const closeMatch = useCallback(() => {
    if (onCloseMatch) onCloseMatch()
    else setLocalMatchId(null)
  }, [onCloseMatch])

  const reqKey = `${storyteller.handle}|${debouncedQ}|${scriptName}|${winner}|${page}`
  const loading = loadedKey !== reqKey

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(q.trim())
      setPage(1)
    }, 200)
    return () => window.clearTimeout(timer)
  }, [q])

  useEffect(() => {
    const controller = new AbortController()
    void fetchPublicMatchesFeed(
      {
        handle: storyteller.handle,
        q: debouncedQ,
        scriptName,
        winner,
        page,
        pageSize: PAGE_SIZE,
      },
      controller.signal,
    )
      .then((res) => {
        if (!controller.signal.aborted) {
          setData(res)
          setError(null)
          setLoadedKey(reqKey)
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setError(err instanceof Error ? err.message : t('common:publicPlaza.loadFailed'))
          setLoadedKey(reqKey)
        }
      })
    return () => controller.abort()
  }, [storyteller.handle, debouncedQ, scriptName, winner, page, reqKey, t])

  const targetMatchKey = activeMatchId ? `${storyteller.handle}:${activeMatchId}` : ''
  const navBusy = Boolean(activeMatchId && readerState.key !== targetMatchKey)

  useEffect(() => {
    if (!activeMatchId) return
    const controller = new AbortController()
    const key = `${storyteller.handle}:${activeMatchId}`
    void fetchPublicProfileMatch(storyteller.handle, activeMatchId, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) {
          setReaderState({
            key,
            match: res.match,
            author: res.author,
            error: null,
          })
        }
      })
      .catch((err: unknown) => {
        if (!controller.signal.aborted) {
          setReaderState({
            key,
            match: null,
            author: null,
            error: err instanceof Error ? err.message : t('common:publicPlaza.loadFailed'),
          })
        }
      })
    return () => controller.abort()
  }, [storyteller.handle, activeMatchId, t])

  // Escape closes inline reader back to spread grid, or closes spread back to shelf
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      const activeEl = document.activeElement
      if (
        activeEl instanceof HTMLInputElement ||
        activeEl instanceof HTMLTextAreaElement ||
        activeEl instanceof HTMLSelectElement
      ) {
        return
      }
      e.preventDefault()
      if (activeMatchId) closeMatch()
      else onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [activeMatchId, closeMatch, onClose])

  const handleOpenMatchCard = (item: PublicMatchFeedItem) => {
    setPageTurnDir(1)
    openMatch(item.clientId, false)
  }

  const handleStartRename = () => {
    setRenameDraft(effectiveFolioTitle)
    setRenameNotice(null)
    setRenameError(null)
    setRenaming(true)
  }

  const handleSaveRename = async (e: FormEvent) => {
    e.preventDefault()
    if (renameBusy) return
    setRenameBusy(true)
    setRenameError(null)
    setRenameNotice(null)
    try {
      const trimmed = renameDraft.trim()
      const res = await updateSelfProfile({ folioTitle: trimmed })
      setUser(res.user)
      onFolioTitleUpdated?.(storyteller.handle, res.user.folioTitle ?? '')
      setRenaming(false)
      setRenameNotice(t('common:publicPlaza.folioTitleSaved'))
    } catch (err: unknown) {
      setRenameError(
        err instanceof Error ? err.message : t('common:publicPlaza.folioTitleSaveFailed'),
      )
    } finally {
      setRenameBusy(false)
    }
  }

  const binding = useMemo(
    () => resolveFolioBinding(storyteller.handle, storyteller.groupBadge?.tone ?? null),
    [storyteller.handle, storyteller.groupBadge?.tone],
  )

  const totalOutcomeCount = storyteller.goodWins + storyteller.evilWins + storyteller.otherCount
  const goodPct =
    totalOutcomeCount > 0 ? Math.round((storyteller.goodWins / totalOutcomeCount) * 100) : 0
  const evilPct =
    totalOutcomeCount > 0 ? Math.round((storyteller.evilWins / totalOutcomeCount) * 100) : 0
  const otherPct = totalOutcomeCount > 0 ? Math.max(0, 100 - goodPct - evilPct) : 0

  const totalPages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1
  const isDirty = q !== '' || scriptName !== '' || winner !== 'all'
  const itemsForCurrent = useMemo(
    () => (loadedKey.startsWith(`${storyteller.handle}|`) ? (data?.items ?? []) : []),
    [loadedKey, storyteller.handle, data?.items],
  )

  const currentMatchIndex = activeMatchId
    ? itemsForCurrent.findIndex((item) => item.clientId === activeMatchId)
    : -1
  const activeSummary =
    currentMatchIndex >= 0 ? itemsForCurrent[currentMatchIndex] ?? null : null
  const hasPrev = currentMatchIndex > 0
  const hasNext =
    currentMatchIndex >= 0 && currentMatchIndex < itemsForCurrent.length - 1
  const positionLabel =
    currentMatchIndex >= 0
      ? t('common:matchReader.matchPosition', {
          index: currentMatchIndex + 1,
          total: itemsForCurrent.length,
        })
      : undefined

  const activeReaderMatch =
    activeMatchId && readerState.key.startsWith(`${storyteller.handle}:`)
      ? readerState.match
      : null
  const activeReaderError =
    activeMatchId && readerState.key === targetMatchKey ? readerState.error : null
  const activeReaderAuthor: MatchReadOnlyStageAuthor =
    (activeMatchId && readerState.key.startsWith(`${storyteller.handle}:`)
      ? readerState.author
      : null) ?? {
      handle: storyteller.handle,
      displayName: storyteller.displayName,
      avatarUrl: storyteller.avatarUrl,
      groupBadge: storyteller.groupBadge,
    }

  // Key strictly by storyteller identity so opening/switching matches inside an
  // already-open folio never replays the 480ms 3D hardcover flip.
  const stageFolioKey = `spread:${storyteller.handle}`
  const stageCoverTitle = activeMatchId
    ? activeSummary?.title ||
      activeReaderMatch?.title ||
      activeSummary?.scriptName ||
      (activeReaderMatch ? localizeScriptName(activeReaderMatch.script, locale) : displayFolioTitle)
    : displayFolioTitle
  const stageCoverMeta = activeMatchId
    ? activeSummary?.scriptName ||
      (activeReaderMatch ? localizeScriptName(activeReaderMatch.script, locale) : undefined)
    : t('common:publicPlaza.folioMatchCount', {
        count: storyteller.publicMatchCount,
      })

  return (
    <div data-testid="storyteller-folio-spread" className="space-y-3.5">
      {/* Top Compact Switcher Rail */}
      <div className="grimoire-sheet flex flex-wrap items-center gap-2 px-3 py-2 sm:px-4">
        <button
          type="button"
          data-testid="folio-close-spread-btn"
          onClick={onClose}
          className="btn-secondary min-h-8 shrink-0 px-3 text-xs"
        >
          <CloseBookIcon />
          <span>{t('common:publicPlaza.closeFolio')}</span>
        </button>

        <nav
          aria-label={t('common:publicPlaza.folioSwitcherAria')}
          className="no-scrollbar flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto py-0.5"
        >
          {storytellers.map((item) => {
            const active = item.handle === storyteller.handle
            return (
              <button
                key={item.handle}
                type="button"
                aria-pressed={active}
                data-testid={`folio-switcher-chip-${item.handle}`}
                onClick={() => onSelectStoryteller(item)}
                className={`inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-[2px] border px-2 py-1 text-xs transition-colors ${
                  active
                    ? 'border-[var(--brass)] bg-[var(--bg-elevated)] font-medium text-[var(--accent)]'
                    : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:border-[var(--line-ornament)] hover:text-[var(--ink)]'
                }`}
              >
                <UserAvatar
                  avatarUrl={item.avatarUrl}
                  displayName={item.displayName}
                  handle={item.handle}
                  size="xs"
                />
                <span className="max-w-[110px] truncate">{item.displayName}</span>
                <span className="text-[10px] opacity-75 tabular-nums">
                  {item.matchingMatchCount}
                </span>
              </button>
            )
          })}
        </nav>

        <div className="flex shrink-0 items-center gap-1.5">
          {!isOwner ? (
            <button
              type="button"
              disabled={bookmarkBusyHandle === storyteller.handle}
              aria-pressed={storyteller.isBookmarked}
              onClick={() => void onToggleBookmark(storyteller.handle, !storyteller.isBookmarked)}
              className={`inline-flex min-h-8 items-center gap-1 rounded-[2px] border px-2.5 text-xs font-medium transition-colors ${
                storyteller.isBookmarked
                  ? 'border-[var(--brass)] bg-[var(--bg-deep)] text-[var(--ink)]'
                  : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:border-[var(--brass)] hover:text-[var(--ink)]'
              }`}
            >
              <BookmarkStarIcon filled={storyteller.isBookmarked} />
              <span>
                {storyteller.isBookmarked
                  ? t('common:social.bookmarked')
                  : t('common:social.bookmarkAdd')}
              </span>
            </button>
          ) : null}

          <Link
            to={buildProfilePath(storyteller.handle)}
            className="btn-secondary min-h-8 px-2.5 text-xs"
          >
            {t('common:publicPlaza.folioProfileLink')}
          </Link>
        </div>
      </div>

      {/* Full-Stage 3D Book Unfold Spread or Inline Read-Only Match Stage */}
      <FolioBookStage
        folioKey={stageFolioKey}
        binding={binding}
        coverTitle={stageCoverTitle}
        coverSubtitle={storyteller.displayName}
        coverMeta={stageCoverMeta}
        coverAvatar={
          <UserAvatar
            avatarUrl={storyteller.avatarUrl}
            displayName={storyteller.displayName}
            handle={storyteller.handle}
            size="md"
          />
        }
      >
        {activeMatchId ? (
          <div className="p-4 sm:p-6">
            {activeReaderError ? (
              <div className="space-y-3">
                <button
                  type="button"
                  data-testid="reader-back-btn"
                  onClick={closeMatch}
                  className="btn-secondary min-h-8 px-2.5 text-xs"
                >
                  ← {t('common:matchReader.backToList')}
                </button>
                <p
                  role="alert"
                  className="rounded-[2px] border border-[var(--danger)]/40 bg-[#F4E6E3]/80 px-3 py-2 text-xs text-[var(--danger)]"
                >
                  {activeReaderError}
                </p>
              </div>
            ) : activeReaderMatch ? (
              <MatchReadOnlyStage
                match={activeReaderMatch}
                author={activeReaderAuthor}
                backLabel={t('common:matchReader.backToList')}
                onBack={closeMatch}
                positionLabel={positionLabel}
                hasPrev={hasPrev}
                hasNext={hasNext}
                navBusy={navBusy}
                pageTurnDirection={pageTurnDir}
                onPrev={
                  hasPrev
                    ? () => {
                        setPageTurnDir(-1)
                        openMatch(itemsForCurrent[currentMatchIndex - 1]!.clientId, true)
                      }
                    : undefined
                }
                onNext={
                  hasNext
                    ? () => {
                        setPageTurnDir(1)
                        openMatch(itemsForCurrent[currentMatchIndex + 1]!.clientId, true)
                      }
                    : undefined
                }
                spineColor={binding.spineBg}
              />
            ) : (
              <div className="space-y-3">
                <button
                  type="button"
                  data-testid="reader-back-btn"
                  onClick={closeMatch}
                  className="btn-secondary min-h-8 px-2.5 text-xs"
                >
                  ← {t('common:matchReader.backToList')}
                </button>
                <GrimoireSkeleton variant="panel" label={t('common:loading.generic')} />
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4 p-4 sm:p-6">
            {/* Two-Column Balanced Open Book Header */}
            <header className="relative z-10 grid grid-cols-1 gap-4 border-b border-[var(--line)] pb-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)] lg:gap-6">
              <div className="flex min-w-0 items-start gap-3.5">
                <UserAvatar
                  avatarUrl={storyteller.avatarUrl}
                  displayName={storyteller.displayName}
                  handle={storyteller.handle}
                  size="lg"
                />
                <div className="min-w-0 flex-1">
                  {renaming ? (
                    <form
                      onSubmit={(e) => void handleSaveRename(e)}
                      className="flex flex-wrap items-center gap-1.5"
                    >
                      <input
                        type="text"
                        maxLength={24}
                        autoFocus
                        data-testid="folio-spread-rename-input"
                        value={renameDraft}
                        onChange={(e) => setRenameDraft(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.stopPropagation()
                            setRenaming(false)
                            setRenameError(null)
                          }
                        }}
                        placeholder={t('common:publicPlaza.folioTitlePlaceholder')}
                        className="min-h-8 min-w-[180px] flex-1 rounded-[2px] border border-[var(--brass)] bg-[var(--bg-panel)] px-2.5 py-1 text-sm text-[var(--ink)] outline-none sm:max-w-xs"
                      />
                      <button
                        type="submit"
                        disabled={renameBusy}
                        data-testid="folio-spread-rename-save"
                        className="btn-primary min-h-8 px-2.5 text-xs"
                      >
                        {renameBusy ? t('common:auth.submitting') : t('common:actions.save')}
                      </button>
                      <button
                        type="button"
                        disabled={renameBusy}
                        onClick={() => {
                          setRenaming(false)
                          setRenameError(null)
                        }}
                        className="btn-ghost min-h-8 px-2 text-xs"
                      >
                        {t('common:actions.cancel')}
                      </button>
                    </form>
                  ) : (
                    <div className="flex flex-wrap items-center gap-2">
                      <h3
                        data-testid="folio-spread-title"
                        className="font-manuscript truncate text-xl font-semibold text-[var(--ink)]"
                      >
                        {displayFolioTitle}
                      </h3>
                      {isOwner ? (
                        <button
                          type="button"
                          data-testid="folio-spread-rename-btn"
                          onClick={handleStartRename}
                          className="btn-ghost min-h-7 border border-[var(--line)] px-2 text-[11px] text-[var(--ink-muted)] hover:border-[var(--brass)] hover:text-[var(--ink)]"
                        >
                          {t('common:publicPlaza.folioRenameBtn')}
                        </button>
                      ) : null}
                    </div>
                  )}

                  {renameError ? (
                    <p className="mt-1 text-xs text-[var(--danger)]">{renameError}</p>
                  ) : null}
                  {renameNotice ? (
                    <p className="mt-1 text-xs text-[#166534]">{renameNotice}</p>
                  ) : null}

                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--ink-muted)]">
                    <span className="font-medium text-[var(--ink)]">{storyteller.displayName}</span>
                    <UserGroupBadge badge={storyteller.groupBadge ?? null} />
                    <span className="font-mono">@{storyteller.handle}</span>
                    {storyteller.latestUpdatedAt ? (
                      <span className="tabular-nums">
                        ·{' '}
                        {t('common:publicPlaza.folioUpdatedAt', {
                          date: storyteller.latestUpdatedAt.slice(0, 10),
                        })}
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-2 text-xs leading-relaxed text-[var(--ink-muted)]">
                    {storyteller.bio.trim() || t('common:social.noBio')}
                  </p>
                </div>
              </div>

              <div className="flex flex-col justify-between gap-3 rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-panel)]/75 p-3.5">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs tabular-nums">
                    <span className="font-manuscript text-base font-semibold text-[var(--ink)]">
                      {t('common:publicPlaza.folioMatchCount', {
                        count: storyteller.publicMatchCount,
                      })}
                    </span>
                    <span className="flex flex-wrap items-center gap-2 text-[11px]">
                      <span className="font-medium text-[var(--good)]">
                        {t('common:profile.statsGoodWins', { count: storyteller.goodWins })}
                      </span>
                      <span className="text-[var(--line-ornament)]">·</span>
                      <span className="font-medium text-[var(--evil)]">
                        {t('common:profile.statsEvilWins', { count: storyteller.evilWins })}
                      </span>
                      {storyteller.otherCount > 0 ? (
                        <>
                          <span className="text-[var(--line-ornament)]">·</span>
                          <span className="text-[var(--ink-muted)]">
                            {storyteller.otherCount}
                          </span>
                        </>
                      ) : null}
                    </span>
                  </div>

                  {/* Crisp 3px win-rate bar */}
                  <div className="flex h-[3px] w-full overflow-hidden rounded-[1px] bg-[var(--bg-deep)]">
                    {totalOutcomeCount > 0 ? (
                      <>
                        <span style={{ width: `${goodPct}%`, backgroundColor: 'var(--good)' }} />
                        <span style={{ width: `${evilPct}%`, backgroundColor: 'var(--evil)' }} />
                        <span style={{ width: `${otherPct}%`, backgroundColor: '#C4B79E' }} />
                      </>
                    ) : null}
                  </div>
                </div>

                {storyteller.topScripts.length > 0 ? (
                  <div className="space-y-1.5">
                    <p className="text-[11px] text-[var(--ink-muted)]">
                      {t('common:publicPlaza.folioTopScripts')}
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {storyteller.topScripts.map((sc) => {
                        const selected = scriptName === sc.scriptName
                        return (
                          <button
                            key={sc.scriptName}
                            type="button"
                            aria-pressed={selected}
                            onClick={() => {
                              setScriptName(selected ? '' : sc.scriptName)
                              setPage(1)
                            }}
                            className={`inline-flex items-center gap-1 rounded-[2px] border px-2 py-0.5 text-[11px] transition-colors ${
                              selected
                                ? 'border-[var(--brass)] bg-[var(--bg-elevated)] font-medium text-[var(--accent)]'
                                : 'border-[var(--line)] bg-[var(--bg-elevated)]/70 text-[var(--ink)] hover:border-[var(--brass)]/75'
                            }`}
                          >
                            <span className="max-w-[160px] truncate">{sc.scriptName}</span>
                            <span className="text-[10px] text-[var(--ink-muted)] tabular-nums">
                              {sc.count}
                            </span>
                          </button>
                        )
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
            </header>

            {/* Scoped Match Filter Bar */}
            <div className="relative z-10 flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={q}
                data-testid="folio-spread-search"
                onChange={(e) => setQ(e.target.value)}
                placeholder={t('common:publicPlaza.folioSpreadSearchPlaceholder')}
                className="min-h-9 min-w-[200px] flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-3 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
              />
              <select
                value={scriptName}
                data-testid="folio-spread-script"
                onChange={(e) => {
                  setScriptName(e.target.value)
                  setPage(1)
                }}
                className={`${SELECT_CLS} max-w-[200px]`}
              >
                <option value="">{t('common:publicPlaza.allScripts')}</option>
                {(data?.availableScripts ?? storyteller.topScripts).map((s) => (
                  <option key={s.scriptName} value={s.scriptName}>
                    {s.scriptName} ({s.count})
                  </option>
                ))}
              </select>
              <select
                value={winner}
                data-testid="folio-spread-winner"
                onChange={(e) => {
                  setWinner(e.target.value as PublicMatchWinnerFilter)
                  setPage(1)
                }}
                className={SELECT_CLS}
              >
                <option value="all">{t('common:publicPlaza.winnerAll')}</option>
                <option value="good">{t('common:publicPlaza.winnerGood')}</option>
                <option value="evil">{t('common:publicPlaza.winnerEvil')}</option>
                <option value="ongoing">{t('common:publicPlaza.winnerOther')}</option>
              </select>
              {isDirty ? (
                <button
                  type="button"
                  onClick={() => {
                    setQ('')
                    setDebouncedQ('')
                    setScriptName('')
                    setWinner('all')
                    setPage(1)
                  }}
                  className="btn-ghost min-h-8 px-2.5 text-xs"
                >
                  {t('common:actions.reset')}
                </button>
              ) : null}
            </div>

            {error ? (
              <p
                role="alert"
                className="relative z-10 rounded-[2px] border border-[var(--danger)]/40 bg-[#F4E6E3]/80 px-3 py-2 text-xs text-[var(--danger)]"
              >
                {error}
              </p>
            ) : null}

            {/* Scoped Paginated Match Grid */}
            <div className="relative z-10">
              {loading && itemsForCurrent.length === 0 ? (
                <GrimoireSkeleton variant="panel" label={t('common:loading.generic')} />
              ) : itemsForCurrent.length === 0 ? (
                <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/70 px-6 py-10 text-center">
                  <div className="flex flex-col items-center gap-2">
                    <DraftingEmptyEmblem variant="folio" className="size-9 opacity-75" />
                    <p className="font-manuscript text-sm text-[var(--ink)]">
                      {t('common:publicPlaza.folioSpreadEmpty')}
                    </p>
                    {isDirty ? (
                      <button
                        type="button"
                        onClick={() => {
                          setQ('')
                          setDebouncedQ('')
                          setScriptName('')
                          setWinner('all')
                          setPage(1)
                        }}
                        className="btn-secondary mt-1 min-h-8 px-3 text-xs"
                      >
                        {t('common:actions.reset')}
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {itemsForCurrent.map((item) => {
                      const badge = winnerBadge(item.winner, (k) =>
                        t(k as 'common:publicPlaza.winnerGood'),
                      )
                      return (
                        <article
                          key={item.clientId}
                          data-testid={`folio-spread-card-${item.clientId}`}
                          className="grimoire-sheet-interactive relative flex flex-col justify-between gap-2.5 p-3.5"
                        >
                          <TarotCornerBrackets className="z-10" />
                          <button
                            type="button"
                            onClick={() => handleOpenMatchCard(item)}
                            className="relative z-10 flex flex-1 flex-col gap-1.5 text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brass)]"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <h4 className="font-manuscript min-w-0 flex-1 truncate text-base font-semibold text-[var(--ink)]">
                                {item.title || item.scriptName}
                              </h4>
                              <span
                                className={`shrink-0 rounded-[2px] border px-1.5 py-0.5 text-[10px] font-medium ${badge.cls}`}
                              >
                                {badge.label}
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
                              <span>
                                · {item.eventCount} {locale === 'en' ? 'logs' : '条'}
                              </span>
                            </p>
                          </button>

                          <div className="relative z-10 flex items-center justify-between gap-2 border-t border-[var(--line)]/65 pt-2 text-xs">
                            <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                              {item.updatedAt.slice(0, 10)}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleOpenMatchCard(item)}
                              className="btn-secondary min-h-7 px-2.5 text-[11px]"
                            >
                              {t('common:profile.viewMatch')}
                            </button>
                          </div>
                        </article>
                      )
                    })}
                  </div>

                  {data && totalPages > 1 ? (
                    <div className="mt-4 flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
                      <span className="tabular-nums">
                        {t('common:publicPlaza.pageSummary', {
                          page: data.page,
                          totalPages,
                          total: data.total,
                        })}
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={page <= 1}
                          onClick={() => setPage((p) => Math.max(1, p - 1))}
                          className="btn-secondary min-h-8 px-3 text-xs"
                        >
                          {t('common:publicPlaza.prevPage')}
                        </button>
                        <button
                          type="button"
                          disabled={page >= totalPages}
                          onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                          className="btn-secondary min-h-8 px-3 text-xs"
                        >
                          {t('common:publicPlaza.nextPage')}
                        </button>
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </div>
        )}
      </FolioBookStage>
    </div>
  )
}
