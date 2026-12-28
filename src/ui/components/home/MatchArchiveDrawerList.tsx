import { useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { CustomAwardDef } from '@/domain'
import { useLocale } from '../../hooks/useLocale'
import { resolveFolioBinding } from '../../lib/folioTheme'
import type { MatchArchiveGroup, MatchListItem } from '../../lib/matchListUtils'
import {
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
  motionTransition,
} from '../../lib/motionPrefs'
import { DisclosureChevronIcon } from '../DraftingIcons'
import { CompactMatchCard } from './MatchArchiveCards'

const PROGRESSIVE_DRAWER_THRESHOLD = 40
const PROGRESSIVE_DRAWER_PAGE_SIZE = 30

type PageTransitionHandler = (
  e: React.MouseEvent<HTMLAnchorElement>,
  to: string,
) => void

function resolveDrawerSpineColor<T extends MatchListItem>(
  group: MatchArchiveGroup<T>,
  mode: 'script' | 'month',
  index: number,
): string {
  if (mode === 'month') {
    return index % 2 === 0 ? '#9C7A3C' : '#4B4339'
  }
  switch (group.editionId) {
    case 'tb':
      return '#8E3B36'
    case 'bmr':
      return '#9C7A3C'
    case 'snv':
      return '#35536B'
    case 'ngj':
    case 'luf':
      return '#2F5A52'
    case 'all-roles':
      return '#4B4339'
    default:
      return resolveFolioBinding(group.key).spineBg
  }
}

function formatIsoDateShort(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function MatchArchiveDrawerList<T extends MatchListItem>({
  groups,
  mode,
  totalMatches,
  expandedKeys,
  onToggleGroup,
  onToggleAll,
  customAwards,
  motionOn,
  pageTransition,
  onDeleteMatch,
  isMatchPublic,
  canToggleMatchPublic,
  isTogglingPublic,
  onToggleMatchPublic,
}: {
  groups: readonly MatchArchiveGroup<T>[]
  mode: 'script' | 'month'
  totalMatches: number
  expandedKeys: ReadonlySet<string>
  onToggleGroup: (key: string) => void
  onToggleAll: () => void
  customAwards: readonly CustomAwardDef[]
  motionOn: boolean
  pageTransition: PageTransitionHandler
  onDeleteMatch: (match: T) => void
  isMatchPublic: (match: T) => boolean
  canToggleMatchPublic: (match: T) => boolean
  isTogglingPublic: (match: T) => boolean
  onToggleMatchPublic: (match: T) => void
}) {
  const { locale, t } = useLocale()
  const [groupVisibleLimits, setGroupVisibleLimits] = useState<
    Record<string, number>
  >({})
  const allExpanded =
    groups.length > 0 && groups.every((g) => expandedKeys.has(g.key))

  return (
    <div className="flex flex-col gap-3">
      {/* Top quiet summary strip */}
      <div className="flex items-center justify-between gap-2 px-0.5 text-xs text-[var(--ink-muted)]">
        <span className="tabular-nums">
          {t('home:group.summary', {
            groups: groups.length,
            matches: totalMatches,
          })}
        </span>
        <button
          type="button"
          data-testid="home-drawer-toggle-all"
          onClick={onToggleAll}
          className="btn-ghost min-h-7 px-2 py-0.5 text-xs text-[var(--ink-muted)] hover:text-[var(--ink)] touch-manipulation"
        >
          {allExpanded
            ? t('home:group.collapseAll')
            : t('home:group.expandAll')}
        </button>
      </div>

      {/* Vertical stacked architectural index drawers */}
      <div className="flex flex-col gap-3">
        {groups.map((group, idx) => {
          const isOpen = expandedKeys.has(group.key)
          const stackDepth =
            group.matches.length >= 4
              ? '3'
              : group.matches.length >= 2
                ? '2'
                : '1'
          const spineColor = resolveDrawerSpineColor(group, mode, idx)
          const decidedCount = group.goodWins + group.evilWins
          const goodRatio =
            decidedCount > 0 ? group.goodWins / decidedCount : 0
          const evilRatio =
            decidedCount > 0 ? group.evilWins / decidedCount : 0
          const dateLabel = formatIsoDateShort(group.latestUpdatedAt)
          const dotTitleParts: string[] = []
          if (group.goodWins > 0) {
            dotTitleParts.push(
              t('home:group.goodShort', { count: group.goodWins }),
            )
          }
          if (group.evilWins > 0) {
            dotTitleParts.push(
              t('home:group.evilShort', { count: group.evilWins }),
            )
          }
          if (group.ongoingCount > 0) {
            dotTitleParts.push(
              t('home:group.ongoingShort', { count: group.ongoingCount }),
            )
          }
          const dotSummaryTitle = dotTitleParts.join(' · ')
          const shouldPaginate = group.matches.length > PROGRESSIVE_DRAWER_THRESHOLD
          const visibleLimit = shouldPaginate
            ? (groupVisibleLimits[group.key] ?? PROGRESSIVE_DRAWER_PAGE_SIZE)
            : group.matches.length
          const visibleMatches = shouldPaginate
            ? group.matches.slice(0, visibleLimit)
            : group.matches
          const remainingCount = Math.max(0, group.matches.length - visibleMatches.length)

          return (
            <section
              key={group.key}
              data-testid={`home-drawer-group-${idx}`}
              className={!isOpen && stackDepth === '3' ? 'mb-1' : undefined}
            >
              <button
                type="button"
                aria-expanded={isOpen}
                data-collapsed={isOpen ? 'false' : 'true'}
                data-stack-depth={stackDepth}
                onClick={() => onToggleGroup(group.key)}
                className="folio-index-drawer flex w-full items-center justify-between gap-3 overflow-hidden py-3 pr-4 pl-5 text-left touch-manipulation"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 w-[3px]"
                  style={{ backgroundColor: spineColor }}
                />

                {/* Left zone: chevron + serif title + match count */}
                <span className="flex min-w-0 flex-1 items-center gap-2.5">
                  <DisclosureChevronIcon
                    open={isOpen}
                    motionOn={motionOn}
                    className="size-3.5 shrink-0 text-[var(--ink-muted)]"
                  />
                  <span className="font-manuscript min-w-0 truncate text-base font-semibold text-[var(--ink)]">
                    {group.label}
                  </span>
                  <span className="shrink-0 text-xs text-[var(--ink-muted)] tabular-nums">
                    {t('home:matchCount', { count: group.matches.length })}
                  </span>
                </span>

                {/* Middle zone: miniature outcome dot timeline + 2px hairline bar */}
                <span
                  title={dotSummaryTitle || undefined}
                  className="hidden shrink-0 items-center gap-3 sm:flex"
                >
                  <span
                    aria-hidden="true"
                    className="inline-flex items-center gap-1"
                  >
                    {group.outcomeDots.map((dot, dotIdx) => (
                      <span
                        key={dotIdx}
                        className={
                          dot === 'good'
                            ? 'size-1.5 rounded-full bg-[#35536B]'
                            : dot === 'evil'
                              ? 'size-1.5 rounded-full bg-[#8E3B36]'
                              : 'size-1.5 rounded-full border border-[#9C7A3C] bg-transparent'
                        }
                      />
                    ))}
                  </span>

                  {decidedCount > 0 ? (
                    <span
                      aria-hidden="true"
                      className="relative h-[2px] w-20 overflow-hidden bg-[var(--line)]/65"
                    >
                      <motion.span
                        initial={false}
                        animate={{ scaleX: goodRatio }}
                        transition={motionSpring(motionOn, MOTION_SPRINGS.gentle)}
                        style={{ transformOrigin: 'left center' }}
                        className="absolute inset-y-0 left-0 w-full bg-[#35536B]"
                      />
                      <motion.span
                        initial={false}
                        animate={{ scaleX: evilRatio }}
                        transition={motionSpring(motionOn, MOTION_SPRINGS.gentle)}
                        style={{ transformOrigin: 'right center' }}
                        className="absolute inset-y-0 right-0 w-full bg-[#8E3B36]"
                      />
                    </span>
                  ) : null}
                </span>

                {/* Right zone: latest date + quiet expand/collapse cue */}
                <span className="flex shrink-0 items-center gap-3 text-[11px] text-[var(--ink-muted)]">
                  {dateLabel ? (
                    <span className="hidden tabular-nums md:inline">
                      {dateLabel}
                    </span>
                  ) : null}
                  <span className="whitespace-nowrap">
                    {isOpen
                      ? t('home:group.collapse')
                      : t('home:group.expand')}
                  </span>
                </span>
              </button>

              {/* Top-hinged vertical concertina unfold body (pure GPU transform + opacity) */}
              <div style={{ perspective: '1200px' }}>
                <AnimatePresence initial={false}>
                  {isOpen ? (
                    <motion.div
                      key={`${group.key}-drawer-body`}
                      initial={
                        motionOn ? { opacity: 0, rotateX: -6, y: -6 } : false
                      }
                      animate={{ opacity: 1, rotateX: 0, y: 0 }}
                      exit={
                        motionOn
                          ? {
                              opacity: 0,
                              rotateX: -4,
                              y: -4,
                              pointerEvents: 'none',
                              transition: motionExitTransition(true, 0.14),
                            }
                          : { opacity: 0, pointerEvents: 'none' }
                      }
                      transition={motionTransition(motionOn, 0.22)}
                      style={{ transformOrigin: 'top center' }}
                      className="ml-2.5 border-l border-[var(--line-ornament)]/60 pt-2.5 pb-1 pl-3.5"
                    >
                      <ul className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
                        {visibleMatches.map((match, matchIdx) => (
                          <CompactMatchCard
                            key={match.id}
                            match={match}
                            customAwards={customAwards}
                            index={matchIdx}
                            motionOn={motionOn}
                            pageTransition={pageTransition}
                            onDelete={() => onDeleteMatch(match)}
                            isPublic={isMatchPublic(match)}
                            canTogglePublic={canToggleMatchPublic(match)}
                            togglingPublic={isTogglingPublic(match)}
                            onTogglePublic={() => onToggleMatchPublic(match)}
                          />
                        ))}
                      </ul>
                      {remainingCount > 0 ? (
                        <div className="mt-3 flex justify-center">
                          <button
                            type="button"
                            data-testid={`home-drawer-show-more-${idx}`}
                            onClick={() =>
                              setGroupVisibleLimits((prev) => ({
                                ...prev,
                                [group.key]:
                                  (prev[group.key] ??
                                    PROGRESSIVE_DRAWER_PAGE_SIZE) +
                                  PROGRESSIVE_DRAWER_PAGE_SIZE,
                              }))
                            }
                            className="btn-secondary min-h-8 border-[var(--brass)]/55 px-4 py-1 text-xs font-medium text-[var(--ink)] tabular-nums touch-manipulation"
                          >
                            {locale === 'en'
                              ? `Show more (+${remainingCount})`
                              : `显示更多 (+${remainingCount})`}
                          </button>
                        </div>
                      ) : null}
                    </motion.div>
                  ) : null}
                </AnimatePresence>
              </div>
            </section>
          )
        })}
      </div>
    </div>
  )
}
