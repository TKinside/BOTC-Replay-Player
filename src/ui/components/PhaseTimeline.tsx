import { useEffect, useId, useRef, useState } from 'react'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import type {
  EventImageAttachment,
  GameEvent,
  Match,
  Phase,
} from '@/domain'
import { formatPhaseEnLabel, formatPhaseLabel } from '@/domain'
import { readEventImages } from '@/lib/imageAttachments'
import type { PlayerStatusSyncResult } from '@/lib/playerStatusSync'
import type { PlayerTimeline } from '@/lib/playerTimeline'
import {
  DEFAULT_LOG_DISPLAY_STYLE,
  type LogDisplayStyleConfig,
} from '@/lib/exportStyle'
import { EventTypeRegistry } from '@/registries'
import { useLocale } from '../hooks/useLocale'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { countPhaseDeaths } from '../lib/fieldStatsReport'
import { matchesLogFilter } from '../lib/logToolbarUtils'
import {
  MOTION_DURATION,
  MOTION_EASE,
  MOTION_SPRINGS,
  motionSpring,
  motionTransition,
} from '../lib/motionPrefs'
import {
  diffFreshEventIds,
  NARRATIVE_DURATION,
} from '../lib/narrativeMotion'
import { PlayerActionIcon } from '../lib/playerRecordActions'
import { readLogIcons } from '../lib/recordComposerMachine'
import { DisclosureChevronIcon, DragGripIcon } from './DraftingIcons'
import { EventLogText } from './EventLogText'
import { TarotCornerBrackets } from './GrimoireOrnaments'

const SINGLE_CLICK_DELAY_MS = 220

type DragDropTarget = {
  phaseId: string
  index: number
}

export interface PhaseTimelineProps {
  match: Match
  timeline: PlayerTimeline
  liveStatusSync?: PlayerStatusSyncResult
  eventsByPhase: readonly { phase: Phase; events: GameEvent[] }[]
  effectiveSelectedPhaseId: string | undefined
  lastPhaseId: string | undefined
  canDeleteLast: boolean
  onReorderEvent: (
    eventId: string,
    targetPhaseId: string,
    targetIndex: number,
  ) => void
  onEditEvent: (eventId: string) => void
  onRequestDeleteEvent: (eventId: string) => void
  onRequestDeletePhase: (phaseId: string) => void
  onSelectPhase: (phaseId: string) => void
  onOpenLightbox: (image: EventImageAttachment) => void
  expandAllSignal?: { seq: number; expanded: boolean } | null
  filterQuery?: string
  filterPlayerId?: string | null
  onClearFilter?: () => void
  displayStyle?: LogDisplayStyleConfig
}

function PhaseIcon({ kind }: { kind: Phase['kind'] }) {
  if (kind === 'night') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="size-4 shrink-0 text-[var(--crystal)]"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M11.6 3.2A5.2 5.2 0 1 0 13.3 11a4.2 4.2 0 0 1-1.7-7.8Z" />
      </svg>
    )
  }
  if (kind === 'day') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="size-4 shrink-0 text-[var(--brass)]"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      >
        <circle cx="8" cy="8" r="3" />
        <path d="M8 1.8v1.4M8 12.8v1.4M1.8 8h1.4M12.8 8h1.4M3.6 3.6l1 1M11.4 11.4l1 1M12.4 3.6l-1 1M4.6 11.4l-1 1" />
      </svg>
    )
  }
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 16 16"
      className="size-4 shrink-0 text-[var(--ink-muted)]"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 3.5h10M3 8h6M3 12.5h8" />
    </svg>
  )
}

export function PhaseTimeline({
  match,
  timeline,
  liveStatusSync,
  eventsByPhase,
  effectiveSelectedPhaseId,
  lastPhaseId,
  canDeleteLast,
  onReorderEvent,
  onEditEvent,
  onRequestDeleteEvent,
  onRequestDeletePhase,
  onSelectPhase,
  onOpenLightbox,
  expandAllSignal = null,
  filterQuery = '',
  filterPlayerId = null,
  onClearFilter,
  displayStyle = DEFAULT_LOG_DISPLAY_STYLE,
}: PhaseTimelineProps) {
  const listGapClass =
    displayStyle.logDensity === 'compact'
      ? 'gap-1'
      : displayStyle.logDensity === 'relaxed'
        ? 'gap-2.5'
        : 'gap-1.5'
  const itemDensityClass =
    displayStyle.logDensity === 'compact'
      ? 'px-2 py-1.5 text-[13px] leading-snug'
      : displayStyle.logDensity === 'relaxed'
        ? 'px-3 py-3 text-[15px] leading-relaxed'
        : 'px-2.5 py-2.5 text-sm leading-snug'
  const inlineIconSize =
    displayStyle.logDensity === 'compact'
      ? 14
      : displayStyle.logDensity === 'relaxed'
        ? 18
        : 16
  const [draggingEventId, setDraggingEventId] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<DragDropTarget | null>(null)
  const { locale, t } = useLocale('composer')
  const motionOn = useMotionEnabled()
  const timelineScopeId = useId()
  const [expandedOverride, setExpandedOverride] = useState<
    Record<string, boolean>
  >({})
  const [syncedExpandSeq, setSyncedExpandSeq] = useState(0)
  const [eventTrack, setEventTrack] = useState<{
    matchId: string
    selectedPhaseId?: string
    knownIds: Set<string>
    freshIds: Set<string>
  }>(() => ({
    matchId: match.id,
    selectedPhaseId: effectiveSelectedPhaseId,
    knownIds: new Set(match.events.map((e) => e.id)),
    freshIds: new Set(),
  }))
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const sectionRefs = useRef<Map<string, HTMLElement>>(new Map())

  if (match.id !== eventTrack.matchId) {
    setEventTrack({
      matchId: match.id,
      selectedPhaseId: effectiveSelectedPhaseId,
      knownIds: new Set(match.events.map((e) => e.id)),
      freshIds: new Set(),
    })
  } else {
    const currentEventIds = match.events.map((e) => e.id)
    const added = diffFreshEventIds(eventTrack.knownIds, currentEventIds)
    if (added.size > 0) {
      const nextKnown = new Set(eventTrack.knownIds)
      for (const id of currentEventIds) {
        nextKnown.add(id)
      }
      setEventTrack({
        matchId: match.id,
        selectedPhaseId: effectiveSelectedPhaseId,
        knownIds: nextKnown,
        freshIds: added,
      })
    } else if (effectiveSelectedPhaseId !== eventTrack.selectedPhaseId) {
      setEventTrack({
        matchId: match.id,
        selectedPhaseId: effectiveSelectedPhaseId,
        knownIds: eventTrack.knownIds,
        freshIds: new Set(),
      })
    }
  }

  if (expandAllSignal && expandAllSignal.seq !== syncedExpandSeq) {
    setSyncedExpandSeq(expandAllSignal.seq)
    setExpandedOverride(
      expandAllSignal.expanded
        ? Object.fromEntries(eventsByPhase.map(({ phase }) => [phase.id, true]))
        : {},
    )
    if (eventTrack.freshIds.size > 0) {
      setEventTrack((cur) => ({ ...cur, freshIds: new Set() }))
    }
  }

  const isFiltering = Boolean(filterQuery.trim() || filterPlayerId)
  const filteredSections = isFiltering
    ? eventsByPhase
        .map(({ phase, events }) => ({
          phase,
          events: events.filter((event) =>
            matchesLogFilter({
              event,
              match,
              players:
                timeline.playersBeforeEvent.get(event.id) ??
                timeline.latestPlayers,
              query: filterQuery,
              playerId: filterPlayerId,
            }),
          ),
        }))
        .filter((sec) => sec.events.length > 0)
    : eventsByPhase

  useEffect(() => {
    return () => {
      if (clickTimerRef.current !== null) {
        clearTimeout(clickTimerRef.current)
      }
    }
  }, [])

  function clearPendingClick() {
    if (clickTimerRef.current !== null) {
      clearTimeout(clickTimerRef.current)
      clickTimerRef.current = null
    }
  }

  function handleCommitDrop(targetPhaseId: string, targetIndex: number) {
    const draggedId = draggingEventId
    setDraggingEventId(null)
    setDropTarget(null)
    if (!draggedId) return
    onReorderEvent(draggedId, targetPhaseId, targetIndex)
  }

  function togglePhaseExpand(phaseId: string) {
    if (eventTrack.freshIds.size > 0) {
      setEventTrack((cur) => ({ ...cur, freshIds: new Set() }))
    }
    setExpandedOverride((cur) => ({ ...cur, [phaseId]: !cur[phaseId] }))
  }

  /**
   * Delay mouse single-click expand/collapse briefly so a rapid double-click on a
   * lower collapsed phase never expands on click #1 and shifts the header out from
   * under the cursor before click #2 arrives. Keyboard activation (`detail === 0`)
   * toggles immediately.
   */
  function handleSummaryClick(phaseId: string, detail: number) {
    clearPendingClick()
    if (detail === 0) {
      togglePhaseExpand(phaseId)
      return
    }
    if (detail >= 2) {
      return
    }
    clickTimerRef.current = setTimeout(() => {
      clickTimerRef.current = null
      togglePhaseExpand(phaseId)
    }, SINGLE_CLICK_DELAY_MS)
  }

  function handleSummaryDoubleClick(phaseId: string) {
    clearPendingClick()
    const sectionEl = sectionRefs.current.get(phaseId)
    const prevTop = sectionEl?.getBoundingClientRect().top ?? null

    setExpandedOverride((cur) => ({ ...cur, [phaseId]: true }))
    onSelectPhase(phaseId)

    if (typeof window !== 'undefined' && sectionEl && prevTop !== null) {
      window.requestAnimationFrame(() => {
        const el = sectionRefs.current.get(phaseId)
        if (!el) return
        const nextTop = el.getBoundingClientRect().top
        const delta = nextTop - prevTop
        if (Math.abs(delta) > 4) {
          window.scrollBy({ top: delta, behavior: 'instant' })
        }
        const settledTop = el.getBoundingClientRect().top
        if (settledTop < 64 || settledTop > window.innerHeight - 120) {
          el.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
        }
      })
    }
  }

  return (
    <div className="grimoire-sheet relative overflow-hidden">
      <TarotCornerBrackets className="z-10" />
      {isFiltering && filteredSections.length === 0 && (
        <div
          data-testid="timeline-filter-empty"
          className="flex flex-col items-center justify-center gap-2 px-4 py-8 text-center"
        >
          <p className="text-xs text-[var(--ink-muted)]">
            {t('timeline.noMatch')}
          </p>
          {onClearFilter && (
            <button
              type="button"
              onClick={onClearFilter}
              className="btn-secondary h-8 px-3 text-xs font-medium"
            >
              {t('timeline.clearFilter')}
            </button>
          )}
        </div>
      )}
      <LayoutGroup id={`phase-timeline-${timelineScopeId}`}>
        {filteredSections.map(({ phase, events }, index) => {
        const isLast = phase.id === lastPhaseId
        const isSelected = phase.id === effectiveSelectedPhaseId
        const isExpanded =
          isFiltering || isSelected || Boolean(expandedOverride[phase.id])
        const phaseTitle = formatPhaseLabel(phase.kind, phase.index, locale)
        const en = formatPhaseEnLabel(phase.kind, phase.index)
        const showSecondaryEn =
          displayStyle.showPhaseEnLabel && en !== phaseTitle
        const striped = index % 2 === 1
        const deathCount = countPhaseDeaths(match, phase.id, timeline)

        const isPhaseDropEnd =
          draggingEventId !== null &&
          dropTarget?.phaseId === phase.id &&
          dropTarget.index === events.length

        return (
          <section
            key={phase.id}
            ref={(el) => {
              if (el) sectionRefs.current.set(phase.id, el)
              else sectionRefs.current.delete(phase.id)
            }}
            aria-label={phaseTitle}
            data-selected={isSelected ? 'true' : 'false'}
            onDragOver={(e) => {
              if (!draggingEventId) return
              e.preventDefault()
              e.dataTransfer.dropEffect = 'move'
              if (events.length === 0 || !isExpanded) {
                setDropTarget((cur) =>
                  cur?.phaseId === phase.id && cur.index === events.length
                    ? cur
                    : { phaseId: phase.id, index: events.length },
                )
              }
            }}
            onDrop={(e) => {
              const id =
                draggingEventId || e.dataTransfer.getData('text/plain')
              if (!id) return
              e.preventDefault()
              const targetIdx =
                dropTarget && dropTarget.phaseId === phase.id
                  ? dropTarget.index
                  : events.length
              setDraggingEventId(null)
              setDropTarget(null)
              onReorderEvent(id, phase.id, targetIdx)
            }}
            className={`relative border-b border-l-[3px] border-b-[var(--line)] border-l-transparent transition-colors last:border-b-0 ${
              isExpanded ? 'px-4 py-4' : 'px-4 py-2.5'
            } ${
              isSelected
                ? 'bg-[var(--accent)]/[0.06]'
                : striped
                  ? 'bg-[var(--bg-elevated)]'
                  : 'bg-[var(--bg-panel)]'
            } ${
              isPhaseDropEnd && (events.length === 0 || !isExpanded)
                ? 'ring-2 ring-inset ring-[var(--accent)]/60'
                : ''
            }`}
          >
            {isSelected && (
              <motion.span
                layoutId={`timeline-active-rail-${timelineScopeId}`}
                data-testid="timeline-active-rail"
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 -left-[3px] z-10 w-[3px] bg-[var(--accent)]"
                transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
              />
            )}
            <div className={isExpanded ? 'mb-3 flex items-center gap-2' : 'flex items-center gap-2'}>
              {isSelected ? (
                <div className="flex min-h-9 min-w-0 flex-1 items-center gap-2 px-1">
                  <PhaseIcon kind={phase.kind} />
                  <span className="heading-section">
                    {phaseTitle}
                    {showSecondaryEn && (
                      <>
                        {' '}
                        <span className="font-sans text-sm font-normal text-[var(--ink-muted)]">
                          {en}
                        </span>
                      </>
                    )}
                  </span>
                  <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                    {t('timeline.eventCount', { count: events.length })}
                    {deathCount > 0
                      ? t('timeline.deathCountShort', { count: deathCount })
                      : ''}
                  </span>
                </div>
              ) : (
                <button
                  type="button"
                  data-testid={`phase-summary-${phase.id}`}
                  aria-expanded={isExpanded}
                  title={t('timeline.phaseToggleTitle')}
                  onClick={(e) => handleSummaryClick(phase.id, e.detail)}
                  onDoubleClick={() => handleSummaryDoubleClick(phase.id)}
                  className="flex min-h-9 min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-1 py-1 text-left transition-colors hover:bg-[var(--bg-deep)]/50 touch-manipulation select-none"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <PhaseIcon kind={phase.kind} />
                    <span className="heading-summary truncate">
                      {phaseTitle}
                      {showSecondaryEn && (
                        <>
                          {' '}
                          <span className="font-sans text-xs font-normal text-[var(--ink-muted)]">
                            {en}
                          </span>
                        </>
                      )}
                    </span>
                    <span className="shrink-0 text-xs text-[var(--ink-muted)] tabular-nums">
                      · {t('timeline.eventCount', { count: events.length })}
                    </span>
                    {deathCount > 0 && (
                      <span className="shrink-0 rounded bg-[var(--accent)]/12 px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent)] tabular-nums">
                        {t('timeline.deathBadge', { count: deathCount })}
                      </span>
                    )}
                  </span>
                  <span
                    aria-hidden
                    className="inline-flex shrink-0 items-center gap-1 text-xs text-[var(--ink-muted)]"
                  >
                    <span>
                      {isExpanded ? t('timeline.collapse') : t('timeline.expand')}
                    </span>
                    <DisclosureChevronIcon
                      open={isExpanded}
                      motionOn={motionOn}
                      className="size-3"
                    />
                  </span>
                </button>
              )}

              {!isSelected && isExpanded && (
                <button
                  type="button"
                  onClick={() => onSelectPhase(phase.id)}
                  className="btn-ghost min-h-8 shrink-0 px-2 py-1 text-xs text-[var(--accent-soft)]"
                >
                  {t('timeline.enterInPhase')}
                </button>
              )}

              {isLast && canDeleteLast && (
                <button
                  type="button"
                  onClick={() => onRequestDeletePhase(phase.id)}
                  className="btn-ghost-danger min-h-8 shrink-0 px-2 py-1 text-xs text-[var(--danger)]"
                >
                  {t('timeline.deletePhase')}
                </button>
              )}
            </div>

            {isExpanded && (
              <motion.div
                key={`phase-body-${phase.id}`}
                initial={motionOn ? { opacity: 0, y: -3 } : false}
                animate={{ opacity: 1, y: 0 }}
                transition={motionTransition(motionOn, 0.16)}
              >
                {events.length === 0 &&
                  (draggingEventId ? (
                    <p className="rounded-md border border-dashed border-[var(--accent)]/50 bg-[var(--accent)]/5 px-3 py-2 text-center text-xs text-[var(--accent-soft)]">
                      {t('timeline.dropHere', { phase: phaseTitle })}
                    </p>
                  ) : (
                    <p className="px-1 py-1 text-xs text-[var(--ink-muted)]">
                      {t('timeline.emptyPhase')}
                    </p>
                  ))}
                <ul
                  className={
                    events.length > 0
                      ? `relative flex flex-col ${listGapClass}`
                      : 'relative'
                  }
                >
                  <AnimatePresence initial={false} mode="popLayout">
                    {events.map((event, eventIdx) => {
                      const isFreshEvent = eventTrack.freshIds.has(event.id)
                      const icons = readLogIcons(event.payload)
                      const eventImages = readEventImages(event)
                      const isDragging = draggingEventId === event.id
                      const showDropBefore =
                        draggingEventId !== null &&
                        draggingEventId !== event.id &&
                        dropTarget?.phaseId === phase.id &&
                        dropTarget.index === eventIdx
                      const showDropAfter =
                        draggingEventId !== null &&
                        draggingEventId !== event.id &&
                        eventIdx === events.length - 1 &&
                        dropTarget?.phaseId === phase.id &&
                        dropTarget.index === events.length
                      const badgeLabel =
                        !event.text && eventImages.length > 0
                          ? t('timeline.imageAltFallback')
                          : EventTypeRegistry.getLabel(event.typeId, locale)
                      return (
                        <motion.li
                          key={event.id}
                          layout="position"
                          initial={
                            motionOn && isFreshEvent
                              ? { opacity: 0, y: 4 }
                              : false
                          }
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, x: -10 }}
                          transition={{
                            layout: motionTransition(
                              motionOn,
                              MOTION_DURATION.enter,
                            ),
                            opacity: motionTransition(motionOn, 0.18),
                            y: motionTransition(motionOn, 0.18),
                          }}
                        >
                        <div
                          data-testid="event-log-item"
                          data-event-id={event.id}
                          draggable={!isFiltering}
                          onDragStart={(e) => {
                            e.dataTransfer.effectAllowed = 'move'
                            e.dataTransfer.setData('text/plain', event.id)
                            setDraggingEventId(event.id)
                          }}
                          onDragEnd={() => {
                            setDraggingEventId(null)
                            setDropTarget(null)
                          }}
                          onDragOver={(e) => {
                            if (
                              !draggingEventId ||
                              draggingEventId === event.id
                            ) {
                              return
                            }
                            e.preventDefault()
                            e.stopPropagation()
                            e.dataTransfer.dropEffect = 'move'
                            const rect =
                              e.currentTarget.getBoundingClientRect()
                            const insertAfter =
                              e.clientY >= rect.top + rect.height / 2
                            const nextIdx = insertAfter
                              ? eventIdx + 1
                              : eventIdx
                            setDropTarget((cur) =>
                              cur?.phaseId === phase.id && cur.index === nextIdx
                                ? cur
                                : { phaseId: phase.id, index: nextIdx },
                            )
                          }}
                          onDrop={(e) => {
                            e.preventDefault()
                            e.stopPropagation()
                            const id =
                              draggingEventId ||
                              e.dataTransfer.getData('text/plain')
                            if (!id) return
                            const rect =
                              e.currentTarget.getBoundingClientRect()
                            const insertAfter =
                              e.clientY >= rect.top + rect.height / 2
                            const nextIdx = insertAfter
                              ? eventIdx + 1
                              : eventIdx
                            if (draggingEventId) {
                              handleCommitDrop(phase.id, nextIdx)
                            } else {
                              setDraggingEventId(null)
                              setDropTarget(null)
                              onReorderEvent(id, phase.id, nextIdx)
                            }
                          }}
                          className={`group relative flex cursor-grab items-start gap-2 rounded-md bg-[var(--bg-deep)]/60 transition-[color,background-color,opacity] active:cursor-grabbing ${itemDensityClass} ${
                            isDragging
                              ? 'opacity-45 ring-1 ring-dashed ring-[var(--accent)]'
                              : ''
                          }`}
                        >
                          {motionOn && isFreshEvent && (
                            <motion.span
                              aria-hidden="true"
                              data-testid="event-ink-highlight"
                              className="pointer-events-none absolute inset-0 rounded-md bg-[var(--brass)]/[0.12] ring-1 ring-inset ring-[var(--brass)]/75"
                              initial={{ opacity: 1 }}
                              animate={{ opacity: 0 }}
                              transition={{
                                duration: NARRATIVE_DURATION.inkHighlight,
                                ease: MOTION_EASE,
                              }}
                            />
                          )}
                          {showDropBefore && (
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute -top-1 left-1 right-1 flex items-center"
                            >
                              <span className="size-1 shrink-0 rotate-45 bg-[var(--accent)]" />
                              <span className="h-px flex-1 bg-[var(--accent)]" />
                              <span className="size-1 shrink-0 rotate-45 bg-[var(--accent)]" />
                            </span>
                          )}
                          {showDropAfter && (
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute -bottom-1 left-1 right-1 flex items-center"
                            >
                              <span className="size-1 shrink-0 rotate-45 bg-[var(--accent)]" />
                              <span className="h-px flex-1 bg-[var(--accent)]" />
                              <span className="size-1 shrink-0 rotate-45 bg-[var(--accent)]" />
                            </span>
                          )}
                          <span
                            aria-hidden="true"
                            title={t('timeline.dragHandleTitle')}
                            className="mt-0.5 inline-flex shrink-0 select-none text-[var(--ink-muted)]/60"
                          >
                            <DragGripIcon className="size-3.5" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <div>
                              <span className="mr-2 inline-flex items-center gap-1 align-middle text-xs text-[var(--accent-soft)]">
                                {icons.map((iconId) => (
                                  <PlayerActionIcon
                                    key={`${event.id}-${iconId}`}
                                    id={iconId}
                                    className="size-3.5 text-[var(--accent-soft)]"
                                  />
                                ))}
                                {badgeLabel}
                              </span>
                              {event.text ? (
                                <EventLogText
                                  text={event.text}
                                  roles={match.script.roles}
                                  players={
                                    timeline.playersBeforeEvent.get(event.id) ??
                                    timeline.initialPlayers
                                  }
                                  playerStatuses={liveStatusSync?.statusBeforeEvent.get(
                                    event.id,
                                  )}
                                  customStatusColors={
                                    liveStatusSync?.customStatusColors
                                  }
                                  iconSize={inlineIconSize}
                                  displayStyle={displayStyle}
                                />
                              ) : null}
                            </div>
                            {eventImages.length > 0 && (
                              <div
                                className={`mt-2 grid gap-2 ${
                                  eventImages.length === 1
                                    ? 'max-w-xs grid-cols-1'
                                    : 'max-w-md grid-cols-2'
                                }`}
                              >
                                {eventImages.map((img, imgIdx) => (
                                  <button
                                    key={img.id}
                                    type="button"
                                    onClick={() => onOpenLightbox(img)}
                                    className="relative overflow-hidden rounded-md border border-[var(--line)] bg-black/5 text-left transition-opacity hover:opacity-95 touch-manipulation"
                                    aria-label={t('timeline.viewLargeImage', {
                                      index: imgIdx + 1,
                                    })}
                                  >
                                    <img
                                      src={img.dataUrl}
                                      alt={
                                        img.caption ??
                                        t('timeline.imageCaptionAlt', {
                                          index: imgIdx + 1,
                                        })
                                      }
                                      className="max-h-44 w-full object-contain"
                                    />
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                          <div className="hover-reveal-actions flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => onEditEvent(event.id)}
                              className="btn-ghost min-h-8 shrink-0 px-2 text-xs text-[var(--accent-soft)]"
                              aria-label={t('timeline.editEventAria')}
                            >
                              {t('timeline.edit')}
                            </button>
                            <button
                              type="button"
                              onClick={() => onRequestDeleteEvent(event.id)}
                              className="btn-ghost-danger min-h-8 shrink-0 px-2 text-xs text-[var(--danger)]"
                              aria-label={t('timeline.deleteEventAria')}
                            >
                              {t('timeline.delete')}
                            </button>
                          </div>
                        </div>
                        </motion.li>
                      )
                    })}
                  </AnimatePresence>
                </ul>
              </motion.div>
            )}
          </section>
        )
        })}
      </LayoutGroup>
    </div>
  )
}
