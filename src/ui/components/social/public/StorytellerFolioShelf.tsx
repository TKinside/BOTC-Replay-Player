import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import type { Match } from '@/domain'
import {
  buildProfilePath,
  type PublicMatchWinnerFilter,
  type PublicStorytellerFolioItem,
  type PublicStorytellerFolioPreviewMatch,
  type PublicStorytellersFeedResponse,
} from '@/lib/socialContent'
import { fetchPublicProfileMatch } from '../../../lib/socialApi'
import { resolveFolioBinding, type FolioBindingPalette } from '../../../lib/folioTheme'
import { useAuth } from '../../../hooks/useAuth'
import { useLocale } from '../../../hooks/useLocale'
import { useMinimumLoadingDuration } from '../../../hooks/useMinimumLoadingDuration'
import { useMotionEnabled, useMotionLevel } from '../../../hooks/useMotionLevel'
import {
  MOTION_DURATION,
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
  motionTransition,
} from '../../../lib/motionPrefs'
import { DraftingEmptyEmblem } from '../../DraftingEmptyEmblem'
import { GrimoireSkeleton } from '../../GrimoireSkeleton'
import { TarotCornerBrackets } from '../../GrimoireOrnaments'
import {
  PublicMatchViewerModal,
  type PublicMatchViewerAuthor,
} from '../PublicMatchViewerModal'
import { UserAvatar } from '../UserAvatar'
import { UserGroupBadge } from '../UserGroupBadge'

const SELECT_CLS =
  'min-h-9 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2.5 py-1 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]'

const ARC_WIDTH = 440
const ARC_HEIGHT = 36
const ARC_P0 = { x: 24, y: 29 }
const ARC_P1 = { x: 220, y: 4 }
const ARC_P2 = { x: 416, y: 29 }
const ARC_TICKS = Array.from({ length: 21 }, (_, idx) => idx / 20)
const WINDOW_RADIUS = 6

function arcPoint(t: number): { x: number; y: number } {
  const u = 1 - t
  return {
    x: u * u * ARC_P0.x + 2 * u * t * ARC_P1.x + t * t * ARC_P2.x,
    y: u * u * ARC_P0.y + 2 * u * t * ARC_P1.y + t * t * ARC_P2.y,
  }
}

function arcNormal(t: number): { nx: number; ny: number } {
  const dx = 2 * (1 - t) * (ARC_P1.x - ARC_P0.x) + 2 * t * (ARC_P2.x - ARC_P1.x)
  const dy = 2 * (1 - t) * (ARC_P1.y - ARC_P0.y) + 2 * t * (ARC_P2.y - ARC_P1.y)
  const len = Math.hypot(dx, dy) || 1
  return { nx: dy / len, ny: -dx / len }
}

function useFinePointer(): boolean {
  const [fine, setFine] = useState(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true
    return window.matchMedia('(hover: hover) and (pointer: fine)').matches
  })

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)')
    const onChange = () => setFine(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  return fine
}

function outcomeDotColor(winner: PublicStorytellerFolioPreviewMatch['winner']): string {
  if (winner === 'good') return '#35536B'
  if (winner === 'evil') return '#8E3B36'
  return '#9C7A3C'
}

function slipFanPose(index: number, total: number): { x: number; y: number; rotate: number } {
  if (total <= 1) return { x: 0, y: -34, rotate: 0 }
  if (total === 2) {
    return index === 0
      ? { x: -24, y: -28, rotate: -3.5 }
      : { x: 24, y: -36, rotate: 3.5 }
  }
  if (index === 0) return { x: -38, y: -28, rotate: -4.5 }
  if (index === 1) return { x: 0, y: -38, rotate: 0 }
  return { x: 38, y: -28, rotate: 4.5 }
}

function sideSheetBackground(abs: number): string {
  if (abs <= 1) return '#F4EEE1'
  if (abs === 2) return '#EFE8D8'
  return '#EAE2D0'
}

function BookmarkStarIcon({ filled, className = 'size-3.5' }: { filled: boolean; className?: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className={className}>
      <path
        d="M8 1.6L9.9 5.5L14.2 6.1L11.1 9.1L11.8 13.4L8 11.4L4.2 13.4L4.9 9.1L1.8 6.1L6.1 5.5L8 1.6Z"
        fill={filled ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  )
}

function ChevronIcon({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" fill="none" className="size-3.5">
      <path
        d={direction === 'left' ? 'M10 3.5L5.5 8L10 12.5' : 'M6 3.5L10.5 8L6 12.5'}
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="square"
      />
    </svg>
  )
}

interface FolioCardProps {
  item: PublicStorytellerFolioItem
  index: number
  offset: number
  displayFolioTitle: string
  isOwner: boolean
  isFocused: boolean
  isFiltered: boolean
  motionOn: boolean
  motionOff: boolean
  finePointer: boolean
  bookmarkBusy: boolean
  onFocusHandle: (handle: string) => void
  onOpenItem: (item: PublicStorytellerFolioItem) => void
  onToggleBookmarkItem: (handle: string, nextBookmarked: boolean) => void | Promise<void>
  consumeDragGuard: () => boolean
}

const FolioCoverCard = memo(function FolioCoverCard({
  item,
  index,
  offset,
  displayFolioTitle,
  isOwner,
  isFocused,
  isFiltered,
  motionOn,
  motionOff,
  finePointer,
  bookmarkBusy,
  onFocusHandle,
  onOpenItem,
  onToggleBookmarkItem,
  consumeDragGuard,
}: FolioCardProps) {
  const { locale, t } = useLocale()
  const binding: FolioBindingPalette = useMemo(
    () => resolveFolioBinding(item.handle, item.groupBadge?.tone ?? null),
    [item.handle, item.groupBadge?.tone],
  )

  const abs = Math.abs(offset)
  const targetX =
    offset === 0
      ? 0
      : offset < 0
        ? -168 - (abs - 1) * 52
        : 168 + (abs - 1) * 52
  const targetRotateY =
    offset === 0
      ? 0
      : offset < 0
        ? Math.min(54, 34 + abs * 4)
        : -Math.min(54, 34 + abs * 4)
  const targetZ = offset === 0 ? 64 : -32 - abs * 26
  const targetScale = offset === 0 ? 1.03 : Math.max(0.76, 0.94 - abs * 0.035)
  const targetOpacity = offset === 0 ? 1 : Math.max(0.36, 1 - abs * 0.11)
  const zIndex = offset === 0 ? 30 : 24 - abs

  const pageThickness = Math.max(3, Math.min(6, 2 + Math.round(Math.sqrt(item.publicMatchCount))))
  const slips = item.previewMatches.slice(0, 3)
  const totalDecided = item.goodWins + item.evilWins
  const goodPct = totalDecided > 0 ? Math.round((item.goodWins / totalDecided) * 100) : 0
  const evilPct = totalDecided > 0 ? 100 - goodPct : 0
  const indexNumeral = String(index + 1).padStart(2, '0')
  const topScriptsLine = item.topScripts
    .slice(0, 2)
    .map((sc) => sc.scriptName)
    .join(' · ')

  const handleCardClick = () => {
    if (consumeDragGuard()) return
    if (isFocused) onOpenItem(item)
    else onFocusHandle(item.handle)
  }

  return (
    <motion.div
      data-testid={`folio-card-${item.handle}`}
      data-focused={isFocused ? 'true' : 'false'}
      initial={false}
      animate={{
        x: targetX,
        y: 0,
        z: targetZ,
        rotateY: targetRotateY,
        scale: targetScale,
        opacity: targetOpacity,
      }}
      whileHover={
        !isFocused && finePointer && motionOn
          ? { y: -6, transition: motionSpring(true, MOTION_SPRINGS.snappy) }
          : undefined
      }
      transition={motionOff ? { duration: 0 } : motionSpring(motionOn, MOTION_SPRINGS.smooth)}
      style={{
        position: 'absolute',
        left: '50%',
        top: 50,
        marginLeft: -116,
        width: 232,
        height: 274,
        zIndex,
      }}
      className="select-none"
    >
      {/* Minimalist single-line peek-out index slips behind focused top edge */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-1 z-0 flex justify-center"
      >
        {slips.map((slip, slipIdx) => {
          const pose = slipFanPose(slipIdx, slips.length)
          const dotColor = outcomeDotColor(slip.winner)
          return (
            <motion.div
              key={slip.clientId}
              data-testid={isFocused ? `folio-peek-slip-${slip.clientId}` : undefined}
              initial={false}
              animate={
                isFocused
                  ? {
                      x: pose.x,
                      y: pose.y,
                      rotate: pose.rotate,
                      scale: 1,
                      opacity: 1,
                    }
                  : {
                      x: 0,
                      y: 12,
                      rotate: 0,
                      scale: 0.94,
                      opacity: 0,
                    }
              }
              transition={
                motionOff
                  ? { duration: 0 }
                  : isFocused
                    ? {
                        ...MOTION_SPRINGS.gentle,
                        delay: slipIdx * 0.025,
                      }
                    : motionExitTransition(motionOn, MOTION_DURATION.exit)
              }
              style={{
                boxShadow: '0 4px 10px -4px rgb(43 36 29 / 0.14)',
              }}
              className="absolute top-0 flex h-7 w-[166px] items-center justify-between gap-2 rounded-[2px] border border-[#CFC4AE] bg-[#FBF8F0] px-2.5 text-left"
            >
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <span
                  className="size-[5px] shrink-0 rounded-full"
                  style={{ backgroundColor: dotColor }}
                />
                <span className="truncate text-[11px] font-medium text-[#2B241D]">
                  {slip.scriptName}
                </span>
              </span>
              <span className="shrink-0 text-[10px] text-[#6B6052] tabular-nums">
                {slip.playerCount}P
              </span>
            </motion.div>
          )
        })}
      </div>

      {/* Soft grounded desk contact shadow (pure radial gradient, zero blur filter) */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-3.5 left-1 -right-1 h-5 rounded-full"
        style={{
          background: isFocused
            ? 'radial-gradient(ellipse 50% 48% at 50% 50%, rgb(43 36 29 / 0.22) 0%, rgb(43 36 29 / 0.11) 42%, rgb(43 36 29 / 0.03) 72%, transparent 100%)'
            : 'radial-gradient(ellipse 50% 46% at 50% 50%, rgb(43 36 29 / 0.13) 0%, rgb(43 36 29 / 0.06) 45%, rgb(43 36 29 / 0.015) 74%, transparent 100%)',
        }}
      />

      {/* Delicate right stacked-page edge */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-[3px] bottom-[3px] z-10 overflow-hidden rounded-r-[2px] border-y border-r border-[#CFC4AE]"
        style={{
          right: -pageThickness,
          width: pageThickness,
          backgroundColor: '#EFE8D8',
          backgroundImage:
            'repeating-linear-gradient(90deg, rgb(251 248 240 / 0.92) 0, rgb(251 248 240 / 0.92) 1px, rgb(191 169 138 / 0.45) 1px, rgb(191 169 138 / 0.45) 2px)',
        }}
      />

      {/* Main interactive folio sheet */}
      <button
        type="button"
        onClick={handleCardClick}
        aria-label={
          isFocused
            ? t('common:publicPlaza.folioClickToOpen', { name: displayFolioTitle })
            : t('common:publicPlaza.folioClickToFocus', { name: displayFolioTitle })
        }
        style={
          isFocused
            ? {
                backgroundColor: binding.coverBg,
                borderColor: binding.coverEdge,
                boxShadow:
                  '0 18px 32px -18px rgb(43 36 29 / 0.26), 0 2px 6px -2px rgb(43 36 29 / 0.08)',
              }
            : {
                backgroundColor: sideSheetBackground(abs),
                borderColor: '#CFC4AE',
                boxShadow: '0 10px 20px -14px rgb(43 36 29 / 0.2)',
              }
        }
        className="folio-cloth-texture relative z-10 flex size-full cursor-pointer flex-col overflow-hidden rounded-[2px] border text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--brass)]"
      >
        {isFocused ? (
          <>
            {/* Single thin 3px left mineral accent spine bar */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
              style={{ backgroundColor: binding.spineBg }}
            />

            {/* Restrained 4-zone architectural grid */}
            <div className="relative z-10 flex size-full flex-col justify-between pt-4 pr-4 pb-3.5 pl-5">
              {/* Zone 1: Storyteller identity row (leaves right room for sibling bookmark star when not owner) */}
              <div className={`flex min-w-0 items-center gap-2 ${isOwner ? '' : 'pr-7'}`}>
                <UserAvatar
                  avatarUrl={item.avatarUrl}
                  displayName={item.displayName}
                  handle={item.handle}
                  size="xs"
                />
                <span className="min-w-0 truncate text-xs font-medium text-[#2B241D]">
                  {item.displayName}
                </span>
                {item.groupBadge ? (
                  <UserGroupBadge badge={item.groupBadge} className="shrink-0" />
                ) : null}
              </div>

              {/* Zone 2: Main serif folio title */}
              <div className="my-1 min-h-[44px]">
                <h3
                  style={{ textWrap: 'balance' }}
                  className="font-manuscript line-clamp-2 text-[17px] leading-[1.32] font-semibold text-[#2B241D]"
                >
                  {displayFolioTitle}
                </h3>
              </div>

              {/* Zone 3: Structural metric block + 2px hairline */}
              <div>
                <div className="h-px w-full bg-[#CFC4AE]/75" />
                <div className="flex items-baseline justify-between gap-2 pt-2.5">
                  <div className="flex items-baseline gap-1 tabular-nums">
                    <span className="font-manuscript text-[34px] leading-none font-normal tracking-tight text-[#2B241D]">
                      {item.matchingMatchCount}
                    </span>
                    <span className="text-[11px] text-[#6B6052]">
                      {isFiltered && item.matchingMatchCount !== item.publicMatchCount
                        ? `/ ${item.publicMatchCount}`
                        : locale === 'en'
                          ? 'matches'
                          : '局'}
                    </span>
                  </div>
                  <span className="text-[11px] text-[#6B6052] tabular-nums">
                    {t('common:publicPlaza.folioGoodEvil', {
                      good: item.goodWins,
                      evil: item.evilWins,
                    })}
                  </span>
                </div>

                {/* Razor-thin 2px Good/Evil hairline */}
                <div className="mt-2 flex h-[2px] w-full overflow-hidden bg-[#E5DEC9]">
                  {totalDecided > 0 ? (
                    <>
                      <span style={{ width: `${goodPct}%`, backgroundColor: '#35536B' }} />
                      <span style={{ width: `${evilPct}%`, backgroundColor: '#8E3B36' }} />
                    </>
                  ) : (
                    <span className="w-full bg-[#CFC4AE]" />
                  )}
                </div>
              </div>

              {/* Zone 4: Quiet scripts line + minimal open cue */}
              <div className="flex items-center justify-between gap-2 border-t border-[#CFC4AE]/55 pt-2.5 text-[11px]">
                <span className="min-w-0 truncate text-[#6B6052]">
                  {topScriptsLine || '\u00A0'}
                </span>
                <span
                  style={{ color: binding.foilInk }}
                  className="shrink-0 font-medium tracking-wide"
                >
                  {t('common:publicPlaza.folioOpenShort')} →
                </span>
              </div>
            </div>
          </>
        ) : (
          /* Sculptural monochrome-vellum side folio: index numeral + 4px accent dot + trimmed title on exposed margin */
          <div
            className={`relative z-10 flex size-full ${
              offset < 0 ? 'flex-row' : 'flex-row-reverse'
            }`}
          >
            <div
              className={`flex h-full w-[96px] shrink-0 flex-col gap-2 px-3 pt-3.5 pb-4 ${
                offset < 0
                  ? 'items-start border-r border-[#CFC4AE]/55 text-left'
                  : 'items-end border-l border-[#CFC4AE]/55 text-right'
              }`}
            >
              <div
                className={`flex items-center gap-1.5 ${
                  offset < 0 ? 'flex-row' : 'flex-row-reverse'
                }`}
              >
                <span className="font-mono text-[10px] tracking-wider text-[#8A7E6E] tabular-nums">
                  {indexNumeral}
                </span>
                <span
                  aria-hidden="true"
                  className="size-1 shrink-0 rounded-full"
                  style={{ backgroundColor: binding.spineBg }}
                />
              </div>
              <span className="font-manuscript block w-full truncate whitespace-nowrap text-[11px] leading-snug font-medium text-[#4B4339]">
                {displayFolioTitle}
              </span>
            </div>
            <div className="flex-1" aria-hidden="true" />
          </div>
        )}
      </button>

      {/* Minimalist 1px bookmark star button on focused non-owner card (sibling to avoid nested buttons) */}
      {isFocused && !isOwner ? (
        <button
          type="button"
          data-testid={`folio-bookmark-${item.handle}`}
          disabled={bookmarkBusy}
          aria-pressed={item.isBookmarked}
          aria-label={
            item.isBookmarked
              ? t('common:social.bookmarkRemove')
              : t('common:social.bookmarkAdd')
          }
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation()
            void onToggleBookmarkItem(item.handle, !item.isBookmarked)
          }}
          className={`absolute top-3 right-3 z-20 inline-flex size-7 cursor-pointer items-center justify-center rounded-[2px] transition-colors focus-visible:outline-2 focus-visible:outline-[var(--brass)] disabled:opacity-45 ${
            item.isBookmarked
              ? 'text-[#9C7A3C]'
              : 'text-[#8A7E6E] hover:text-[#2B241D]'
          }`}
        >
          <BookmarkStarIcon filled={item.isBookmarked} className="size-3.5" />
        </button>
      ) : null}
    </motion.div>
  )
})

export interface StorytellerFolioShelfProps {
  data: PublicStorytellersFeedResponse | null
  loading: boolean
  error: string | null
  q: string
  scriptName: string
  winner: PublicMatchWinnerFilter
  bookmarkedOnly: boolean
  focusedHandle: string | null
  bookmarkBusyHandle: string | null
  onChangeQ: (next: string) => void
  onChangeScriptName: (next: string) => void
  onChangeWinner: (next: PublicMatchWinnerFilter) => void
  onToggleBookmarkedOnly: () => void
  onResetFilters: () => void
  onSwitchToTimeline: () => void
  onFocusHandleChange: (handle: string) => void
  onOpenStoryteller: (item: PublicStorytellerFolioItem) => void
  onToggleBookmark: (handle: string, nextBookmarked: boolean) => void | Promise<void>
}

/** Minimalist light-vellum 3D storyteller folio shelf with brass arc dial, peek-out slips, and compact dock. */
export function StorytellerFolioShelf({
  data,
  loading,
  error,
  q,
  scriptName,
  winner,
  bookmarkedOnly,
  focusedHandle,
  bookmarkBusyHandle,
  onChangeQ,
  onChangeScriptName,
  onChangeWinner,
  onToggleBookmarkedOnly,
  onResetFilters,
  onSwitchToTimeline,
  onFocusHandleChange,
  onOpenStoryteller,
  onToggleBookmark,
}: StorytellerFolioShelfProps) {
  const { user } = useAuth()
  const { t } = useLocale()
  const motionOn = useMotionEnabled()
  const motionLevel = useMotionLevel()
  const motionOff = motionLevel === 'off'
  const finePointer = useFinePointer()
  const showSkeleton = useMinimumLoadingDuration(loading && !data)

  const items = useMemo(() => data?.items ?? [], [data?.items])
  const isDirty = q !== '' || scriptName !== '' || winner !== 'all' || bookmarkedOnly

  const resolveDisplayTitle = useCallback(
    (item: PublicStorytellerFolioItem) => {
      const isOwner = Boolean(
        user && user.handle.toLowerCase() === item.handle.toLowerCase(),
      )
      const raw = isOwner
        ? (user?.folioTitle ?? item.folioTitle ?? '')
        : (item.folioTitle ?? '')
      return (
        raw.trim() ||
        t('common:publicPlaza.defaultFolioTitle', { name: item.displayName })
      )
    },
    [t, user],
  )

  const activeIndex = useMemo(() => {
    if (items.length === 0) return 0
    if (focusedHandle) {
      const found = items.findIndex((x) => x.handle === focusedHandle)
      if (found >= 0) return found
    }
    return 0
  }, [items, focusedHandle])

  const focusedItem = items[activeIndex] ?? null
  const focusedDisplayTitle = focusedItem ? resolveDisplayTitle(focusedItem) : ''
  const focusedIsOwner = Boolean(
    focusedItem && user && user.handle.toLowerCase() === focusedItem.handle.toLowerCase(),
  )

  const setActiveIndexClamped = useCallback(
    (nextIndex: number) => {
      if (items.length === 0) return
      const clamped = Math.max(0, Math.min(items.length - 1, nextIndex))
      const target = items[clamped]
      if (target) onFocusHandleChange(target.handle)
    },
    [items, onFocusHandleChange],
  )

  const stepIndex = useCallback(
    (delta: number) => {
      setActiveIndexClamped(activeIndex + delta)
    },
    [activeIndex, setActiveIndexClamped],
  )

  // Drag scrubbing state (never swallows clicks)
  const dragStartRef = useRef<{ x: number; y: number; active: boolean } | null>(null)
  const didDragRef = useRef(false)
  const lastWheelTsRef = useRef(0)
  const stageRef = useRef<HTMLDivElement | null>(null)

  const consumeDragGuard = useCallback(() => {
    if (didDragRef.current) {
      didDragRef.current = false
      return true
    }
    return false
  }, [])

  // Non-passive wheel scrubbing over the 3D rack when within bounds
  useEffect(() => {
    const el = stageRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      if (items.length <= 1) return
      const primary = Math.abs(e.deltaX) >= Math.abs(e.deltaY) ? e.deltaX : e.deltaY
      if (Math.abs(primary) < 8) return
      const dir = primary > 0 ? 1 : -1
      const next = activeIndex + dir
      if (next < 0 || next >= items.length) return
      e.preventDefault()
      const now = performance.now()
      if (now - lastWheelTsRef.current < 150) return
      lastWheelTsRef.current = now
      setActiveIndexClamped(next)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [activeIndex, items.length, setActiveIndexClamped])

  // Direct preview match modal state from the bottom summary dock
  const [openingPreviewKey, setOpeningPreviewKey] = useState<string | null>(null)
  const [viewerError, setViewerError] = useState<string | null>(null)
  const [activeMatch, setActiveMatch] = useState<Match | null>(null)
  const [activeAuthor, setActiveAuthor] = useState<PublicMatchViewerAuthor | null>(null)

  const handleOpenPreviewMatch = async (
    storyteller: PublicStorytellerFolioItem,
    preview: PublicStorytellerFolioPreviewMatch,
  ) => {
    if (openingPreviewKey) return
    const key = `${storyteller.handle}:${preview.clientId}`
    setOpeningPreviewKey(key)
    setViewerError(null)
    try {
      const res = await fetchPublicProfileMatch(storyteller.handle, preview.clientId)
      setActiveMatch(res.match)
      setActiveAuthor(res.author)
    } catch (err: unknown) {
      setViewerError(err instanceof Error ? err.message : t('common:publicPlaza.loadFailed'))
    } finally {
      setOpeningPreviewKey(null)
    }
  }

  // Compute windowed slice |offset| <= 6 for crisp 60fps
  const visibleSlice = useMemo(() => {
    const start = Math.max(0, activeIndex - WINDOW_RADIUS)
    const end = Math.min(items.length - 1, activeIndex + WINDOW_RADIUS)
    const out: Array<{ item: PublicStorytellerFolioItem; index: number; offset: number }> = []
    for (let i = start; i <= end; i += 1) {
      const item = items[i]
      if (item) out.push({ item, index: i, offset: i - activeIndex })
    }
    return out
  }, [items, activeIndex])

  const cursorT = items.length > 1 ? activeIndex / (items.length - 1) : 0.5
  const cursorPos = arcPoint(cursorT)

  return (
    <div className="space-y-3">
      {/* Unified filter bar */}
      <div className="grimoire-sheet flex flex-wrap items-center gap-2 px-3 py-2 sm:px-4">
        <input
          type="search"
          value={q}
          data-testid="public-folio-search"
          onChange={(e) => onChangeQ(e.target.value)}
          placeholder={t('common:publicPlaza.searchPlaceholder')}
          className="min-h-9 min-w-[180px] flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--brass)]"
        />
        <select
          value={scriptName}
          data-testid="public-folio-script"
          onChange={(e) => onChangeScriptName(e.target.value)}
          className={`${SELECT_CLS} max-w-[190px]`}
        >
          <option value="">{t('common:publicPlaza.allScripts')}</option>
          {(data?.availableScripts ?? []).map((s) => (
            <option key={s.scriptName} value={s.scriptName}>
              {s.scriptName} ({s.count})
            </option>
          ))}
        </select>
        <select
          value={winner}
          data-testid="public-folio-winner"
          onChange={(e) => onChangeWinner(e.target.value as PublicMatchWinnerFilter)}
          className={SELECT_CLS}
        >
          <option value="all">{t('common:publicPlaza.winnerAll')}</option>
          <option value="good">{t('common:publicPlaza.winnerGood')}</option>
          <option value="evil">{t('common:publicPlaza.winnerEvil')}</option>
          <option value="ongoing">{t('common:publicPlaza.winnerOther')}</option>
        </select>
        <button
          type="button"
          data-testid="public-folio-bookmarked-toggle"
          aria-pressed={bookmarkedOnly}
          onClick={onToggleBookmarkedOnly}
          className={`inline-flex min-h-9 shrink-0 items-center gap-1.5 rounded-[2px] border px-2.5 text-xs font-medium transition-colors ${
            bookmarkedOnly
              ? 'border-[var(--brass)] bg-[var(--bg-deep)] text-[var(--ink)]'
              : 'border-[var(--line)] bg-[var(--bg-elevated)] text-[var(--ink-muted)] hover:border-[var(--brass)]/70 hover:text-[var(--ink)]'
          }`}
        >
          <BookmarkStarIcon
            filled={bookmarkedOnly}
            className={`size-3.5 ${bookmarkedOnly ? 'text-[var(--brass)]' : ''}`}
          />
          <span>{t('common:publicPlaza.bookmarkedOnly')}</span>
        </button>

        {isDirty ? (
          <button
            type="button"
            data-testid="public-folio-reset"
            onClick={onResetFilters}
            className="btn-ghost min-h-8 px-2.5 text-xs"
          >
            {t('common:actions.reset')}
          </button>
        ) : null}

        <LayoutGroup id="public-folio-view-mode">
          <div
            role="group"
            aria-label={t('common:publicPlaza.viewModeAria')}
            data-testid="public-folio-view-toggle"
            className="ml-auto inline-flex shrink-0 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] p-0.5"
          >
            <button
              type="button"
              aria-pressed={true}
              data-testid="public-folio-view-storytellers"
              className="relative min-h-8 px-2.5 py-1 text-xs font-medium text-[var(--accent)] transition-colors"
            >
              <motion.span
                layoutId="public-folio-view-pill"
                aria-hidden="true"
                transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)]"
              />
              <span className="relative z-10">{t('common:publicPlaza.viewStorytellers')}</span>
            </button>
            <button
              type="button"
              aria-pressed={false}
              data-testid="public-folio-view-timeline"
              onClick={onSwitchToTimeline}
              className="relative min-h-8 px-2.5 py-1 text-xs font-medium text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
            >
              <span className="relative z-10">{t('common:publicPlaza.viewTimeline')}</span>
            </button>
          </div>
        </LayoutGroup>
      </div>

      {error || viewerError ? (
        <p
          role="alert"
          className="rounded-[2px] border border-[var(--danger)]/40 bg-[#F4E6E3]/80 px-3 py-2 text-xs text-[var(--danger)]"
        >
          {viewerError || error}
        </p>
      ) : null}

      <div className="relative">
        <AnimatePresence mode="popLayout" initial={false}>
          {showSkeleton ? (
            <motion.div
              key="folio-skeleton"
              initial={motionOn ? { opacity: 0 } : false}
              animate={{ opacity: 1 }}
              exit={{
                opacity: 0,
                pointerEvents: 'none',
                transition: motionExitTransition(motionOn, MOTION_DURATION.exit),
              }}
              transition={motionTransition(motionOn, MOTION_DURATION.enter)}
            >
              <GrimoireSkeleton variant="panel" label={t('common:loading.public')} />
            </motion.div>
          ) : items.length === 0 ? (
            <motion.div
              key="folio-empty"
              initial={motionOn ? { opacity: 0, y: 6 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={{
                opacity: 0,
                pointerEvents: 'none',
                transition: motionExitTransition(motionOn, MOTION_DURATION.exit),
              }}
              transition={motionTransition(motionOn, MOTION_DURATION.enter)}
              className="grimoire-sheet relative px-6 py-12 text-center"
            >
              <TarotCornerBrackets />
              <div className="relative z-10 flex flex-col items-center gap-2.5">
                <DraftingEmptyEmblem variant="folio" className="size-10 opacity-75" />
                <p className="font-manuscript text-sm text-[var(--ink)]">
                  {t('common:publicPlaza.folioEmptyShelf')}
                </p>
                <p className="text-xs text-[var(--ink-muted)]">
                  {t('common:publicPlaza.folioEmptyShelfHint')}
                </p>
                {isDirty ? (
                  <button
                    type="button"
                    onClick={onResetFilters}
                    className="btn-secondary mt-1 min-h-8 px-3 text-xs"
                  >
                    {t('common:actions.reset')}
                  </button>
                ) : null}
              </div>
            </motion.div>
          ) : (
            <motion.div
              key="folio-shelf"
              initial={motionOn ? { opacity: 0, y: 6 } : false}
              animate={{ opacity: 1, y: 0 }}
              exit={{
                opacity: 0,
                pointerEvents: 'none',
                transition: motionExitTransition(motionOn, MOTION_DURATION.exit),
              }}
              transition={motionTransition(motionOn, MOTION_DURATION.enter)}
              className="space-y-3"
            >
          {/* Minimalist 3D Perspective Folio Shelf Stage */}
          <section
            data-testid="storyteller-folio-shelf"
            aria-label={t('common:publicPlaza.shelfRegionAria')}
            className="folio-desk-stage relative overflow-hidden px-4 pt-2.5 pb-2.5 sm:px-6"
          >
            {/* Top Brass Arc Dial & Navigation Bar */}
            <div className="relative z-20 flex flex-wrap items-center justify-between gap-2">
              <p className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                {t('common:publicPlaza.folioSummaryCounts', {
                  storytellers: data?.totalStorytellers ?? items.length,
                  matches: data?.totalMatchingMatches ?? 0,
                })}
              </p>

              {/* Calibrated brass arc dial */}
              <div className="relative mx-auto h-9 w-[260px] shrink-0 sm:w-[400px]">
                <svg
                  aria-hidden="true"
                  viewBox={`0 0 ${ARC_WIDTH} ${ARC_HEIGHT}`}
                  fill="none"
                  className="pointer-events-none size-full overflow-visible"
                >
                  <path
                    d={`M ${ARC_P0.x} ${ARC_P0.y} Q ${ARC_P1.x} ${ARC_P1.y} ${ARC_P2.x} ${ARC_P2.y}`}
                    stroke="var(--brass)"
                    strokeWidth="0.9"
                    strokeOpacity="0.6"
                  />
                  {ARC_TICKS.map((tickT, idx) => {
                    const p = arcPoint(tickT)
                    const n = arcNormal(tickT)
                    const major = idx % 5 === 0
                    const len = major ? 4.5 : 2.5
                    return (
                      <line
                        key={tickT}
                        x1={p.x}
                        y1={p.y}
                        x2={p.x + n.nx * len}
                        y2={p.y + n.ny * len}
                        stroke="var(--brass)"
                        strokeWidth={major ? 0.9 : 0.65}
                        strokeOpacity={major ? 0.6 : 0.32}
                      />
                    )
                  })}
                  <motion.g
                    initial={false}
                    animate={{ x: cursorPos.x, y: cursorPos.y }}
                    transition={
                      motionOff ? { duration: 0 } : motionSpring(motionOn, MOTION_SPRINGS.snappy)
                    }
                  >
                    <polygon
                      points="0,-5 5,0 0,5 -5,0"
                      fill="var(--bg-elevated)"
                      stroke="var(--brass)"
                      strokeWidth="1.15"
                    />
                    <circle cx="0" cy="0" r="1.6" fill="var(--accent)" />
                  </motion.g>
                </svg>

                {/* Clickable arc index pips when <= 24 storytellers */}
                {items.length > 1 && items.length <= 24
                  ? items.map((item, idx) => {
                      const tVal = idx / (items.length - 1)
                      const pt = arcPoint(tVal)
                      const active = idx === activeIndex
                      return (
                        <button
                          key={item.handle}
                          type="button"
                          onClick={() => setActiveIndexClamped(idx)}
                          aria-label={t('common:publicPlaza.folioClickToFocus', {
                            name: resolveDisplayTitle(item),
                          })}
                          aria-pressed={active}
                          style={{
                            left: `${(pt.x / ARC_WIDTH) * 100}%`,
                            top: `${(pt.y / ARC_HEIGHT) * 100}%`,
                            transform: 'translate(-50%, -50%)',
                          }}
                          className="group absolute inline-flex size-5 cursor-pointer items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-[var(--brass)]"
                        >
                          <span
                            className={`size-1.5 rounded-full transition-opacity ${
                              active
                                ? 'opacity-0'
                                : 'bg-[var(--brass)]/55 opacity-70 group-hover:opacity-100'
                            }`}
                          />
                        </button>
                      )
                    })
                  : null}
              </div>

              {/* Prev / Counter / Next */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="folio-shelf-prev"
                  disabled={activeIndex <= 0}
                  aria-label={t('common:publicPlaza.prevStoryteller')}
                  onClick={() => stepIndex(-1)}
                  className="btn-secondary size-7 p-0"
                >
                  <ChevronIcon direction="left" />
                </button>
                <span
                  data-testid="folio-shelf-counter"
                  className="min-w-[40px] text-center text-xs font-medium text-[var(--ink-muted)] tabular-nums"
                >
                  {activeIndex + 1} / {items.length}
                </span>
                <button
                  type="button"
                  data-testid="folio-shelf-next"
                  disabled={activeIndex >= items.length - 1}
                  aria-label={t('common:publicPlaza.nextStoryteller')}
                  onClick={() => stepIndex(1)}
                  className="btn-secondary size-7 p-0"
                >
                  <ChevronIcon direction="right" />
                </button>
              </div>
            </div>

            {/* 3D Perspective Folio Rack (perspective without preserve-3d keeps every z < 0 side folio directly clickable) */}
            <div
              ref={stageRef}
              tabIndex={0}
              role="region"
              aria-label={t('common:publicPlaza.shelfRegionAria')}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft') {
                  e.preventDefault()
                  stepIndex(-1)
                } else if (e.key === 'ArrowRight') {
                  e.preventDefault()
                  stepIndex(1)
                } else if (e.key === 'Home') {
                  e.preventDefault()
                  setActiveIndexClamped(0)
                } else if (e.key === 'End') {
                  e.preventDefault()
                  setActiveIndexClamped(items.length - 1)
                } else if (e.key === 'Enter' && e.target === e.currentTarget && focusedItem) {
                  e.preventDefault()
                  onOpenStoryteller(focusedItem)
                }
              }}
              onPointerDown={(e) => {
                if (e.button !== 0) return
                didDragRef.current = false
                dragStartRef.current = { x: e.clientX, y: e.clientY, active: true }
              }}
              onPointerMove={(e) => {
                const start = dragStartRef.current
                if (!start?.active) return
                const dx = e.clientX - start.x
                const dy = e.clientY - start.y
                if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.15) {
                  didDragRef.current = true
                  stepIndex(dx < 0 ? 1 : -1)
                  dragStartRef.current = { x: e.clientX, y: e.clientY, active: true }
                }
              }}
              onPointerUp={() => {
                dragStartRef.current = null
              }}
              onPointerCancel={() => {
                dragStartRef.current = null
              }}
              style={{
                perspective: '1600px',
                touchAction: 'pan-y',
              }}
              className="relative z-10 mx-auto h-[338px] w-full outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[var(--brass)]"
            >
              {visibleSlice.map(({ item, index, offset }) => (
                <FolioCoverCard
                  key={item.handle}
                  item={item}
                  index={index}
                  offset={offset}
                  displayFolioTitle={resolveDisplayTitle(item)}
                  isOwner={Boolean(
                    user && user.handle.toLowerCase() === item.handle.toLowerCase(),
                  )}
                  isFocused={offset === 0}
                  isFiltered={isDirty}
                  motionOn={motionOn}
                  motionOff={motionOff}
                  finePointer={finePointer}
                  bookmarkBusy={bookmarkBusyHandle === item.handle}
                  onFocusHandle={onFocusHandleChange}
                  onOpenItem={onOpenStoryteller}
                  onToggleBookmarkItem={onToggleBookmark}
                  consumeDragGuard={consumeDragGuard}
                />
              ))}
            </div>

            <p className="relative z-20 text-center text-[11px] text-[var(--ink-muted)]">
              {t('common:publicPlaza.shelfHint')}
            </p>
          </section>

          {/* Compact Bottom Focused Summary Dock */}
          {focusedItem ? (
            <motion.div
              key={focusedItem.handle}
              initial={motionOn ? { opacity: 0, y: 4 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={motionTransition(motionOn, 0.16)}
              data-testid="folio-focused-dock"
              className="grimoire-sheet relative flex flex-col justify-between gap-2.5 px-4 py-2.5 lg:flex-row lg:items-center"
            >
              <TarotCornerBrackets />
              <div className="relative z-10 min-w-0 flex-1 space-y-1.5">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-manuscript text-sm font-semibold text-[var(--ink)]">
                    {focusedDisplayTitle}
                  </h3>
                  <span className="text-xs text-[var(--ink-muted)]">
                    {focusedItem.displayName}
                  </span>
                  <UserGroupBadge badge={focusedItem.groupBadge ?? null} />
                  {focusedItem.latestUpdatedAt ? (
                    <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                      ·{' '}
                      {t('common:publicPlaza.folioUpdatedAt', {
                        date: focusedItem.latestUpdatedAt.slice(0, 10),
                      })}
                    </span>
                  ) : null}
                </div>

                <p className="line-clamp-1 text-xs text-[var(--ink-muted)]">
                  {focusedItem.bio.trim() || t('common:social.noBio')}
                </p>

                {focusedItem.previewMatches.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      {t('common:publicPlaza.folioRecentLabel')}:
                    </span>
                    {focusedItem.previewMatches.slice(0, 3).map((preview) => {
                      const key = `${focusedItem.handle}:${preview.clientId}`
                      const busy = openingPreviewKey === key
                      return (
                        <button
                          key={preview.clientId}
                          type="button"
                          disabled={busy}
                          data-testid={`folio-dock-preview-${preview.clientId}`}
                          onClick={() => void handleOpenPreviewMatch(focusedItem, preview)}
                          className="inline-flex max-w-[210px] items-center gap-1.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2 py-0.5 text-[11px] text-[var(--ink)] transition-colors hover:border-[var(--brass)] hover:bg-[var(--bg-elevated)] disabled:opacity-55"
                        >
                          <span
                            aria-hidden="true"
                            className="size-[5px] shrink-0 rounded-full"
                            style={{ backgroundColor: outcomeDotColor(preview.winner) }}
                          />
                          <span className="truncate">
                            {preview.title || preview.scriptName}
                          </span>
                          <span className="shrink-0 text-[10px] text-[var(--ink-muted)] tabular-nums">
                            {preview.playerCount}P
                          </span>
                        </button>
                      )
                    })}
                  </div>
                ) : null}
              </div>

              <div className="relative z-10 flex shrink-0 flex-wrap items-center gap-2">
                {!focusedIsOwner ? (
                  <button
                    type="button"
                    disabled={bookmarkBusyHandle === focusedItem.handle}
                    aria-pressed={focusedItem.isBookmarked}
                    onClick={() =>
                      void onToggleBookmark(focusedItem.handle, !focusedItem.isBookmarked)
                    }
                    className={`inline-flex min-h-8 items-center gap-1.5 rounded-[2px] border px-2.5 text-xs font-medium transition-colors ${
                      focusedItem.isBookmarked
                        ? 'border-[var(--brass)] bg-[var(--bg-deep)] text-[var(--ink)]'
                        : 'border-[var(--line)] bg-[var(--bg-panel)] text-[var(--ink-muted)] hover:border-[var(--brass)] hover:text-[var(--ink)]'
                    }`}
                  >
                    <BookmarkStarIcon
                      filled={focusedItem.isBookmarked}
                      className={`size-3.5 ${focusedItem.isBookmarked ? 'text-[var(--brass)]' : ''}`}
                    />
                    <span>
                      {focusedItem.isBookmarked
                        ? t('common:social.bookmarked')
                        : t('common:social.bookmarkAdd')}
                    </span>
                  </button>
                ) : null}

                <Link
                  to={buildProfilePath(focusedItem.handle)}
                  className="btn-secondary min-h-8 px-2.5 text-xs"
                >
                  {t('common:social.visitProfile')}
                </Link>

                <button
                  type="button"
                  data-testid="folio-open-active-btn"
                  onClick={() => onOpenStoryteller(focusedItem)}
                  className="btn-primary min-h-8 px-3.5 text-xs"
                >
                  {t('common:publicPlaza.openFolio')}
                </button>
              </div>
            </motion.div>
          ) : null}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <PublicMatchViewerModal
        match={activeMatch}
        author={activeAuthor}
        onClose={() => {
          setActiveMatch(null)
          setActiveAuthor(null)
        }}
      />
    </div>
  )
}
