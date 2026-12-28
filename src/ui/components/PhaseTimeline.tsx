import { memo, useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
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
import {
  AUTO_SCROLL_EDGE_PX,
  AUTO_SCROLL_MAX_STEP_PX,
  computeAutoScrollVelocity,
  hasExceededDragThreshold,
  isNoOpDropTarget,
  MOUSE_DRAG_THRESHOLD_PX,
  resolveTimelineDropTarget,
  TOUCH_BODY_LONG_PRESS_MS,
  TOUCH_HANDLE_DRAG_THRESHOLD_PX,
  TOUCH_HANDLE_HOLD_ACTIVATE_MS,
  TOUCH_SCROLL_CANCEL_PX,
  type DragDropTarget,
  type DragItemRect,
  type DragPhaseRect,
} from '../lib/timelineDrag'
import { DisclosureChevronIcon, DragGripIcon } from './DraftingIcons'
import { DraftingEmptyEmblem } from './DraftingEmptyEmblem'
import { EventLogText } from './EventLogText'
import { TarotCornerBrackets } from './GrimoireOrnaments'
import { formatPhaseDraftingCode } from '../lib/astrolabeArcs'

type DragMode = 'mouse' | 'touch-handle' | 'touch-body'

interface CachedDragRects {
  scrollY: number
  containerLeft: number
  containerRight: number
  phases: DragPhaseRect[]
  items: DragItemRect[]
}

interface DragSession {
  phase: 'pending' | 'active'
  mode: DragMode
  pointerId: number
  eventId: string
  sourcePhaseId: string
  sourceIndex: number
  startX: number
  startY: number
  lastX: number
  lastY: number
  offsetY: number
  cardLeft: number
  cardWidth: number
  longPressTimer: ReturnType<typeof setTimeout> | null
  cleanupListeners: (() => void) | null
}

interface DraggingMeta {
  eventId: string
  sourcePhaseId: string
  sourceIndex: number
  cardLeft: number
  cardWidth: number
  initialTop: number
}

function isInteractiveDragOrigin(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return Boolean(
    target.closest('button, a, input, textarea, select, [data-no-drag]'),
  )
}

function clearDocumentSelection(): void {
  try {
    window.getSelection?.()?.removeAllRanges?.()
  } catch {
    // Ignore selection clearing errors on restricted mobile WebViews.
  }
}

function triggerTactilePulse(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(10)
    }
  } catch {
    // Ignore unsupported vibration APIs.
  }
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
  onHoverEvent?: (eventId: string | null) => void
  pinnedArcEventId?: string | null
  onTogglePinArcEvent?: (eventId: string) => void
}

function PhaseCodeStamp({
  kind,
  index,
  selected,
}: {
  kind: Phase['kind']
  index: number
  selected: boolean
}) {
  const code = formatPhaseDraftingCode(kind, index)
  const toneClass = selected
    ? kind === 'night'
      ? 'border-[var(--crystal)]/55 bg-[var(--crystal)]/10 text-[var(--crystal)]'
      : kind === 'day'
        ? 'border-[var(--brass)]/65 bg-[var(--brass)]/12 text-[var(--ink)]'
        : 'border-[var(--line-ornament)] bg-[var(--bg-elevated)] text-[var(--ink)]'
    : kind === 'night'
      ? 'border-[var(--crystal)]/35 bg-[var(--bg-elevated)]/80 text-[var(--crystal)]'
      : kind === 'day'
        ? 'border-[var(--brass)]/45 bg-[var(--bg-elevated)]/80 text-[var(--brass)]'
        : 'border-[var(--line)] bg-[var(--bg-deep)]/70 text-[var(--ink-muted)]'
  return (
    <span
      data-testid="phase-code-stamp"
      aria-hidden="true"
      className={`inline-flex h-5 min-w-[1.65rem] shrink-0 items-center justify-center rounded-[2px] border px-1 font-mono text-[10px] font-semibold tracking-wider tabular-nums ${toneClass}`}
    >
      {code}
    </span>
  )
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

export const PhaseTimeline = memo(function PhaseTimeline({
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
  onHoverEvent,
  pinnedArcEventId = null,
  onTogglePinArcEvent,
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
  const [draggingMeta, setDraggingMeta] = useState<DraggingMeta | null>(null)
  const [dropTarget, setDropTarget] = useState<DragDropTarget | null>(null)
  const draggingEventId = draggingMeta?.eventId ?? null
  const { locale, t } = useLocale(['composer', 'editor'])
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
  const timelineContainerRef = useRef<HTMLDivElement | null>(null)
  const sectionRefs = useRef<Map<string, HTMLElement>>(new Map())
  const itemRefs = useRef<Map<string, HTMLDivElement>>(new Map())
  const ghostRef = useRef<HTMLDivElement | null>(null)
  const dragSessionRef = useRef<DragSession | null>(null)
  const dropTargetRef = useRef<DragDropTarget | null>(null)
  const cachedDragRectsRef = useRef<CachedDragRects | null>(null)
  const dragMoveRafRef = useRef<number | null>(null)
  const suppressClickUntilRef = useRef(0)
  const autoScrollRafRef = useRef<number | null>(null)
  const savedBodyStylesRef = useRef<{
    userSelect: string
    webkitUserSelect: string
    cursor: string
  } | null>(null)
  const latestDataRef = useRef({
    filteredSections: eventsByPhase,
    effectiveSelectedPhaseId,
    isFiltering: Boolean(filterQuery.trim() || filterPlayerId),
    expandedOverride,
    onReorderEvent,
  })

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

  function syncDropTarget(next: DragDropTarget | null) {
    const prev = dropTargetRef.current
    if (prev?.phaseId === next?.phaseId && prev?.index === next?.index) {
      return
    }
    dropTargetRef.current = next
    setDropTarget(next)
  }

  function restoreBodyStyles() {
    if (typeof document === 'undefined') return
    const saved = savedBodyStylesRef.current
    if (!saved) return
    document.body.style.userSelect = saved.userSelect
    document.body.style.setProperty(
      '-webkit-user-select',
      saved.webkitUserSelect,
    )
    document.body.style.cursor = saved.cursor
    savedBodyStylesRef.current = null
  }

  function stopAutoScrollLoop() {
    if (autoScrollRafRef.current !== null) {
      cancelAnimationFrame(autoScrollRafRef.current)
      autoScrollRafRef.current = null
    }
  }

  function stopPendingDragMoveRaf() {
    if (dragMoveRafRef.current !== null) {
      cancelAnimationFrame(dragMoveRafRef.current)
      dragMoveRafRef.current = null
    }
  }

  function captureDragRectsCache(): CachedDragRects | null {
    const container = timelineContainerRef.current
    if (!container) return null
    const {
      filteredSections: secs,
      effectiveSelectedPhaseId: selectedId,
      isFiltering: filtering,
      expandedOverride: expMap,
    } = latestDataRef.current
    const containerRect = container.getBoundingClientRect()
    const phases: DragPhaseRect[] = []
    const items: DragItemRect[] = []

    for (const { phase, events } of secs) {
      const secEl = sectionRefs.current.get(phase.id)
      if (!secEl) continue
      const secRect = secEl.getBoundingClientRect()
      const isExpanded =
        filtering || phase.id === selectedId || Boolean(expMap[phase.id])
      phases.push({
        phaseId: phase.id,
        top: secRect.top,
        bottom: secRect.bottom,
        isExpanded,
        eventCount: events.length,
      })
      if (isExpanded) {
        events.forEach((ev, idx) => {
          const itemEl = itemRefs.current.get(ev.id)
          if (!itemEl) return
          const itemRect = itemEl.getBoundingClientRect()
          items.push({
            eventId: ev.id,
            phaseId: phase.id,
            index: idx,
            top: itemRect.top,
            bottom: itemRect.bottom,
          })
        })
      }
    }

    return {
      scrollY: typeof window !== 'undefined' ? window.scrollY : 0,
      containerLeft: containerRect.left,
      containerRight: containerRect.right,
      phases,
      items,
    }
  }

  function measureDropTargetAt(
    clientX: number,
    clientY: number,
  ): DragDropTarget | null {
    let cache = cachedDragRectsRef.current
    if (!cache) {
      cache = captureDragRectsCache()
      cachedDragRectsRef.current = cache
    }
    if (!cache) return null

    const scrollDeltaY =
      (typeof window !== 'undefined' ? window.scrollY : 0) - cache.scrollY
    if (scrollDeltaY === 0) {
      return resolveTimelineDropTarget({
        clientX,
        clientY,
        containerLeft: cache.containerLeft,
        containerRight: cache.containerRight,
        phases: cache.phases,
        items: cache.items,
      })
    }

    return resolveTimelineDropTarget({
      clientX,
      clientY,
      containerLeft: cache.containerLeft,
      containerRight: cache.containerRight,
      phases: cache.phases.map((p) => ({
        ...p,
        top: p.top - scrollDeltaY,
        bottom: p.bottom - scrollDeltaY,
      })),
      items: cache.items.map((item) => ({
        ...item,
        top: item.top - scrollDeltaY,
        bottom: item.bottom - scrollDeltaY,
      })),
    })
  }

  function applyDragPositionFrame() {
    const session = dragSessionRef.current
    if (!session || session.phase !== 'active') return
    if (ghostRef.current) {
      const y = session.lastY - session.offsetY
      ghostRef.current.style.transform = `translate3d(${session.cardLeft}px, ${y}px, 0)`
    }
    syncDropTarget(measureDropTargetAt(session.lastX, session.lastY))
  }

  function updateDragPosition(
    clientX: number,
    clientY: number,
    immediate = false,
  ) {
    const session = dragSessionRef.current
    if (!session || session.phase !== 'active') return
    session.lastX = clientX
    session.lastY = clientY
    if (immediate) {
      stopPendingDragMoveRaf()
      applyDragPositionFrame()
      return
    }
    if (dragMoveRafRef.current !== null) return
    dragMoveRafRef.current = requestAnimationFrame(() => {
      dragMoveRafRef.current = null
      applyDragPositionFrame()
    })
  }

  function startAutoScrollLoop() {
    stopAutoScrollLoop()
    const tick = () => {
      const session = dragSessionRef.current
      if (!session || session.phase !== 'active') {
        autoScrollRafRef.current = null
        return
      }
      const velocity = computeAutoScrollVelocity(
        session.lastY,
        window.innerHeight,
        AUTO_SCROLL_EDGE_PX,
        AUTO_SCROLL_MAX_STEP_PX,
      )
      if (velocity !== 0) {
        window.scrollBy({ top: velocity, behavior: 'instant' })
        syncDropTarget(measureDropTargetAt(session.lastX, session.lastY))
      }
      autoScrollRafRef.current = requestAnimationFrame(tick)
    }
    autoScrollRafRef.current = requestAnimationFrame(tick)
  }

  function cleanupDragSession() {
    const session = dragSessionRef.current
    dragSessionRef.current = null
    if (session?.longPressTimer !== null && session?.longPressTimer !== undefined) {
      clearTimeout(session.longPressTimer)
    }
    session?.cleanupListeners?.()
    stopPendingDragMoveRaf()
    stopAutoScrollLoop()
    cachedDragRectsRef.current = null
    restoreBodyStyles()
    setDraggingMeta(null)
    syncDropTarget(null)
  }

  function activateDragSession(clientX?: number, clientY?: number) {
    const session = dragSessionRef.current
    if (!session || session.phase === 'active') return
    if (session.longPressTimer !== null) {
      clearTimeout(session.longPressTimer)
      session.longPressTimer = null
    }
    session.phase = 'active'
    if (typeof clientX === 'number') session.lastX = clientX
    if (typeof clientY === 'number') session.lastY = clientY

    clearDocumentSelection()
    if (typeof document !== 'undefined') {
      savedBodyStylesRef.current = {
        userSelect: document.body.style.userSelect,
        webkitUserSelect: document.body.style.getPropertyValue(
          '-webkit-user-select',
        ),
        cursor: document.body.style.cursor,
      }
      document.body.style.userSelect = 'none'
      document.body.style.setProperty('-webkit-user-select', 'none')
      if (session.mode === 'mouse') {
        document.body.style.cursor = 'grabbing'
      }
    }
    if (session.mode !== 'mouse') {
      triggerTactilePulse()
    }

    cachedDragRectsRef.current = captureDragRectsCache()
    const initialTop = session.lastY - session.offsetY
    setDraggingMeta({
      eventId: session.eventId,
      sourcePhaseId: session.sourcePhaseId,
      sourceIndex: session.sourceIndex,
      cardLeft: session.cardLeft,
      cardWidth: session.cardWidth,
      initialTop,
    })
    syncDropTarget(measureDropTargetAt(session.lastX, session.lastY))
    startAutoScrollLoop()
  }

  function commitDragSession() {
    const session = dragSessionRef.current
    if (!session) return
    const target = dropTargetRef.current
    const wasActive = session.phase === 'active'
    cleanupDragSession()
    if (!wasActive) return
    suppressClickUntilRef.current = Date.now() + 140
    if (
      target &&
      !isNoOpDropTarget(session.sourcePhaseId, session.sourceIndex, target)
    ) {
      latestDataRef.current.onReorderEvent(
        session.eventId,
        target.phaseId,
        target.index,
      )
    }
  }

  const dragCallbacksRef = useRef({
    activateDragSession,
    updateDragPosition,
    commitDragSession,
    cleanupDragSession,
  })

  useEffect(() => {
    latestDataRef.current = {
      filteredSections,
      effectiveSelectedPhaseId,
      isFiltering,
      expandedOverride,
      onReorderEvent,
    }
    dragCallbacksRef.current = {
      activateDragSession,
      updateDragPosition,
      commitDragSession,
      cleanupDragSession,
    }
  })

  useEffect(() => {
    const container = timelineContainerRef.current
    if (!container) return
    const handleTouchMove = (e: TouchEvent) => {
      const session = dragSessionRef.current
      if (!session) return
      const touch = e.touches[0]
      if (session.phase === 'pending') {
        if (!touch) return
        if (session.mode === 'touch-handle') {
          if (e.cancelable) e.preventDefault()
          if (
            hasExceededDragThreshold(
              session.startX,
              session.startY,
              touch.clientX,
              touch.clientY,
              TOUCH_HANDLE_DRAG_THRESHOLD_PX,
            )
          ) {
            dragCallbacksRef.current.activateDragSession(
              touch.clientX,
              touch.clientY,
            )
          }
        } else if (
          session.mode === 'touch-body' &&
          hasExceededDragThreshold(
            session.startX,
            session.startY,
            touch.clientX,
            touch.clientY,
            TOUCH_SCROLL_CANCEL_PX,
          )
        ) {
          dragCallbacksRef.current.cleanupDragSession()
        }
        return
      }

      if (e.cancelable) e.preventDefault()
      if (touch) {
        dragCallbacksRef.current.updateDragPosition(touch.clientX, touch.clientY)
      }
    }
    container.addEventListener('touchmove', handleTouchMove, { passive: false })
    return () => {
      container.removeEventListener('touchmove', handleTouchMove)
    }
  }, [])

  useEffect(() => {
    return () => {
      dragCallbacksRef.current.cleanupDragSession()
    }
  }, [])

  function startDragGesture(params: {
    mode: DragMode
    pointerId: number
    eventId: string
    sourcePhaseId: string
    sourceIndex: number
    clientX: number
    clientY: number
    cardEl: HTMLDivElement
  }) {
    if (latestDataRef.current.isFiltering) return
    if (dragSessionRef.current) {
      cleanupDragSession()
    }

    const rect = params.cardEl.getBoundingClientRect()
    const offsetY = Math.min(
      Math.max(params.clientY - rect.top, 8),
      Math.max(rect.height - 8, 8),
    )

    const onWindowPointerMove = (ev: PointerEvent) => {
      const session = dragSessionRef.current
      if (!session || ev.pointerId !== session.pointerId) return
      if (session.phase === 'pending') {
        if (session.mode === 'mouse') {
          if (
            hasExceededDragThreshold(
              session.startX,
              session.startY,
              ev.clientX,
              ev.clientY,
              MOUSE_DRAG_THRESHOLD_PX,
            )
          ) {
            dragCallbacksRef.current.activateDragSession(ev.clientX, ev.clientY)
          }
        } else if (session.mode === 'touch-handle') {
          if (
            hasExceededDragThreshold(
              session.startX,
              session.startY,
              ev.clientX,
              ev.clientY,
              TOUCH_HANDLE_DRAG_THRESHOLD_PX,
            )
          ) {
            dragCallbacksRef.current.activateDragSession(ev.clientX, ev.clientY)
          }
        } else if (
          hasExceededDragThreshold(
            session.startX,
            session.startY,
            ev.clientX,
            ev.clientY,
            TOUCH_SCROLL_CANCEL_PX,
          )
        ) {
          dragCallbacksRef.current.cleanupDragSession()
        }
        return
      }
      dragCallbacksRef.current.updateDragPosition(ev.clientX, ev.clientY)
    }

    const onWindowPointerUp = (ev: PointerEvent) => {
      const session = dragSessionRef.current
      if (!session || ev.pointerId !== session.pointerId) return
      if (session.phase === 'active') {
        dragCallbacksRef.current.updateDragPosition(ev.clientX, ev.clientY, true)
        dragCallbacksRef.current.commitDragSession()
      } else {
        dragCallbacksRef.current.cleanupDragSession()
      }
    }

    const onWindowPointerCancel = (ev: PointerEvent) => {
      const session = dragSessionRef.current
      if (!session || ev.pointerId !== session.pointerId) return
      dragCallbacksRef.current.cleanupDragSession()
    }

    const onWindowTouchEnd = (ev: TouchEvent) => {
      const session = dragSessionRef.current
      if (!session || session.mode === 'mouse') return
      if (ev.touches.length === 0) {
        if (session.phase === 'active') {
          dragCallbacksRef.current.commitDragSession()
        } else {
          dragCallbacksRef.current.cleanupDragSession()
        }
      }
    }

    const onWindowTouchCancel = () => {
      const session = dragSessionRef.current
      if (!session || session.mode === 'mouse') return
      dragCallbacksRef.current.cleanupDragSession()
    }

    const onWindowKeyDown = (ev: KeyboardEvent) => {
      const session = dragSessionRef.current
      if (!session || session.phase !== 'active') return
      if (ev.key === 'Escape') {
        ev.preventDefault()
        ev.stopPropagation()
        dragCallbacksRef.current.cleanupDragSession()
      }
    }

    const onWindowContextMenu = (ev: MouseEvent) => {
      const session = dragSessionRef.current
      if (!session) return
      if (session.phase === 'active' || session.mode === 'touch-handle') {
        ev.preventDefault()
      }
    }

    const onWindowBlur = () => {
      if (dragSessionRef.current) {
        dragCallbacksRef.current.cleanupDragSession()
      }
    }

    window.addEventListener('pointermove', onWindowPointerMove)
    window.addEventListener('pointerup', onWindowPointerUp)
    window.addEventListener('pointercancel', onWindowPointerCancel)
    window.addEventListener('touchend', onWindowTouchEnd)
    window.addEventListener('touchcancel', onWindowTouchCancel)
    window.addEventListener('keydown', onWindowKeyDown, true)
    window.addEventListener('contextmenu', onWindowContextMenu)
    window.addEventListener('blur', onWindowBlur)

    const cleanupListeners = () => {
      window.removeEventListener('pointermove', onWindowPointerMove)
      window.removeEventListener('pointerup', onWindowPointerUp)
      window.removeEventListener('pointercancel', onWindowPointerCancel)
      window.removeEventListener('touchend', onWindowTouchEnd)
      window.removeEventListener('touchcancel', onWindowTouchCancel)
      window.removeEventListener('keydown', onWindowKeyDown, true)
      window.removeEventListener('contextmenu', onWindowContextMenu)
      window.removeEventListener('blur', onWindowBlur)
    }

    let longPressTimer: ReturnType<typeof setTimeout> | null = null
    if (params.mode === 'touch-handle') {
      longPressTimer = setTimeout(() => {
        dragCallbacksRef.current.activateDragSession()
      }, TOUCH_HANDLE_HOLD_ACTIVATE_MS)
    } else if (params.mode === 'touch-body') {
      longPressTimer = setTimeout(() => {
        dragCallbacksRef.current.activateDragSession()
      }, TOUCH_BODY_LONG_PRESS_MS)
    }

    dragSessionRef.current = {
      phase: 'pending',
      mode: params.mode,
      pointerId: params.pointerId,
      eventId: params.eventId,
      sourcePhaseId: params.sourcePhaseId,
      sourceIndex: params.sourceIndex,
      startX: params.clientX,
      startY: params.clientY,
      lastX: params.clientX,
      lastY: params.clientY,
      offsetY,
      cardLeft: rect.left,
      cardWidth: rect.width,
      longPressTimer,
      cleanupListeners,
    }
  }

  const prevSelectedPhaseIdRef = useRef<string | undefined>(effectiveSelectedPhaseId)
  useEffect(() => {
    const prev = prevSelectedPhaseIdRef.current
    prevSelectedPhaseIdRef.current = effectiveSelectedPhaseId
    if (!effectiveSelectedPhaseId || !prev || prev === effectiveSelectedPhaseId) return
    if (typeof window === 'undefined' || window.innerWidth >= 1024) return
    const raf = window.requestAnimationFrame(() => {
      const el = sectionRefs.current.get(effectiveSelectedPhaseId)
      el?.scrollIntoView({
        behavior: motionOn ? 'smooth' : 'auto',
        block: 'nearest',
      })
    })
    return () => window.cancelAnimationFrame(raf)
  }, [effectiveSelectedPhaseId, motionOn])

  function togglePhaseExpand(phaseId: string) {
    if (eventTrack.freshIds.size > 0) {
      setEventTrack((cur) => ({ ...cur, freshIds: new Set() }))
    }
    setExpandedOverride((cur) => ({ ...cur, [phaseId]: !cur[phaseId] }))
  }

  function handleSetActivePhase(phaseId: string) {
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

  const effectiveDropTarget =
    draggingMeta &&
    !isNoOpDropTarget(
      draggingMeta.sourcePhaseId,
      draggingMeta.sourceIndex,
      dropTarget,
    )
      ? dropTarget
      : null
  const draggedEvent = draggingMeta
    ? (match.events.find((e) => e.id === draggingMeta.eventId) ?? null)
    : null

  return (
    <div
      ref={timelineContainerRef}
      onClickCapture={(e) => {
        if (Date.now() < suppressClickUntilRef.current) {
          e.preventDefault()
          e.stopPropagation()
        }
      }}
      className="grimoire-sheet relative overflow-hidden"
    >
      <TarotCornerBrackets className="z-10" />
      {isFiltering && filteredSections.length === 0 && (
        <div
          data-testid="timeline-filter-empty"
          className="flex flex-col items-center justify-center gap-2 px-4 py-8 text-center"
        >
          <DraftingEmptyEmblem variant="lens" className="size-9 opacity-75" />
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
        const idleBorderClass =
          phase.kind === 'night'
            ? 'border-l-[var(--crystal)]/35'
            : phase.kind === 'day'
              ? 'border-l-[var(--brass)]/40'
              : 'border-l-[var(--line)]/70'

        const isPhaseDropEnd =
          draggingEventId !== null &&
          effectiveDropTarget?.phaseId === phase.id &&
          effectiveDropTarget.index === events.length

        return (
          <section
            key={phase.id}
            ref={(el) => {
              if (el) sectionRefs.current.set(phase.id, el)
              else sectionRefs.current.delete(phase.id)
            }}
            aria-label={phaseTitle}
            data-selected={isSelected ? 'true' : 'false'}
            className={`relative scroll-mt-24 scroll-mb-28 border-b border-l-[3px] border-b-[var(--line)] transition-colors last:border-b-0 lg:scroll-mt-16 lg:scroll-mb-6 ${
              isExpanded ? 'px-3 py-3 lg:px-4 lg:py-4' : 'px-3 py-1.5 lg:px-4 lg:py-2.5'
            } ${
              isSelected
                ? 'border-l-transparent bg-[var(--accent)]/[0.06]'
                : `${idleBorderClass} ${striped ? 'bg-[var(--bg-elevated)]' : 'bg-[var(--bg-panel)]'}`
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
            <div className={isExpanded ? 'mb-2 flex items-center gap-2 lg:mb-3' : 'flex items-center gap-2'}>
              {isSelected ? (
                <div className="flex min-h-8 min-w-0 flex-1 items-center gap-1.5 px-1 sm:gap-2 lg:min-h-9">
                  <PhaseCodeStamp
                    kind={phase.kind}
                    index={phase.index}
                    selected
                  />
                  <PhaseIcon kind={phase.kind} />
                  <span className="heading-section min-w-0 truncate">
                    {phaseTitle}
                    {showSecondaryEn && (
                      <>
                        {' '}
                        <span className="hidden font-sans text-sm font-normal text-[var(--ink-muted)] sm:inline">
                          {en}
                        </span>
                      </>
                    )}
                  </span>
                  <span className="shrink-0 whitespace-nowrap text-xs text-[var(--ink-muted)] tabular-nums">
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
                  title={t('editor:timeline.phaseToggleTitle')}
                  onClick={() => togglePhaseExpand(phase.id)}
                  className="flex min-h-8 min-w-0 flex-1 items-center justify-between gap-2 rounded-[2px] px-1 py-0.5 text-left transition-colors hover:bg-[var(--bg-deep)]/50 touch-manipulation select-none lg:min-h-9 lg:py-1"
                >
                  <span className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                    <PhaseCodeStamp
                      kind={phase.kind}
                      index={phase.index}
                      selected={false}
                    />
                    <PhaseIcon kind={phase.kind} />
                    <span className="heading-summary truncate">
                      {phaseTitle}
                      {showSecondaryEn && (
                        <>
                          {' '}
                          <span className="hidden font-sans text-xs font-normal text-[var(--ink-muted)] sm:inline">
                            {en}
                          </span>
                        </>
                      )}
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-xs text-[var(--ink-muted)] tabular-nums">
                      · {t('timeline.eventCount', { count: events.length })}
                    </span>
                    {deathCount > 0 && (
                      <span className="shrink-0 whitespace-nowrap rounded bg-[var(--accent)]/12 px-1.5 py-0.5 text-[11px] font-medium text-[var(--accent)] tabular-nums">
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

              {!isSelected && (
                <button
                  type="button"
                  data-testid={`phase-set-active-${phase.id}`}
                  aria-label={t('editor:timeline.setActiveAria', {
                    phase: phaseTitle,
                  })}
                  onClick={() => handleSetActivePhase(phase.id)}
                  className="min-h-7 shrink-0 whitespace-nowrap rounded-[2px] border border-[var(--brass)]/55 bg-[var(--bg-elevated)]/85 px-2 py-0.5 text-[11px] font-medium text-[var(--accent-soft)] transition-colors hover:border-[var(--brass)] hover:bg-[var(--bg-elevated)] hover:text-[var(--accent)] touch-manipulation"
                >
                  {t('editor:timeline.setActive')}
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
                    <p className="rounded-[2px] border border-dashed border-[var(--accent)]/50 bg-[var(--accent)]/5 px-3 py-2 text-center text-xs text-[var(--accent-soft)]">
                      {t('timeline.dropHere', { phase: phaseTitle })}
                    </p>
                  ) : (
                    <p className="flex items-center gap-1.5 px-1 py-1 text-xs text-[var(--ink-muted)]">
                      <DraftingEmptyEmblem
                        variant="scroll"
                        className="size-4 opacity-70"
                      />
                      <span>{t('timeline.emptyPhase')}</span>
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
                        effectiveDropTarget?.phaseId === phase.id &&
                        effectiveDropTarget.index === eventIdx
                      const showDropAfter =
                        draggingEventId !== null &&
                        draggingEventId !== event.id &&
                        eventIdx === events.length - 1 &&
                        effectiveDropTarget?.phaseId === phase.id &&
                        effectiveDropTarget.index === events.length
                      const badgeLabel =
                        !event.text && eventImages.length > 0
                          ? t('timeline.imageAltFallback')
                          : EventTypeRegistry.getLabel(event.typeId, locale)
                      const isArcPinned = pinnedArcEventId === event.id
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
                          ref={(el) => {
                            if (el) itemRefs.current.set(event.id, el)
                            else itemRefs.current.delete(event.id)
                          }}
                          data-testid="event-log-item"
                          data-event-id={event.id}
                          data-arc-pinned={isArcPinned ? 'true' : undefined}
                          onMouseEnter={
                            onHoverEvent
                              ? () => {
                                  if (!draggingEventId) onHoverEvent(event.id)
                                }
                              : undefined
                          }
                          onMouseLeave={
                            onHoverEvent ? () => onHoverEvent(null) : undefined
                          }
                          onPointerDown={(e) => {
                            if (isFiltering) return
                            if (e.pointerType === 'mouse' && e.button !== 0) {
                              return
                            }
                            if (isInteractiveDragOrigin(e.target)) return
                            startDragGesture({
                              mode:
                                e.pointerType === 'mouse'
                                  ? 'mouse'
                                  : 'touch-body',
                              pointerId: e.pointerId,
                              eventId: event.id,
                              sourcePhaseId: phase.id,
                              sourceIndex: eventIdx,
                              clientX: e.clientX,
                              clientY: e.clientY,
                              cardEl: e.currentTarget,
                            })
                          }}
                          className={`group relative flex cursor-grab flex-wrap items-start gap-x-2 gap-y-1.5 rounded-[2px] bg-[var(--bg-deep)]/60 transition-[color,background-color,opacity] active:cursor-grabbing sm:flex-nowrap ${itemDensityClass} ${
                            isDragging
                              ? 'opacity-45 ring-1 ring-dashed ring-[var(--accent)]'
                              : isArcPinned
                                ? 'bg-[var(--brass)]/[0.08] ring-1 ring-inset ring-[var(--brass)]/70'
                                : ''
                          }`}
                        >
                          {motionOn && isFreshEvent && (
                            <motion.span
                              aria-hidden="true"
                              data-testid="event-ink-highlight"
                              className="pointer-events-none absolute inset-0 rounded-[2px] bg-[var(--brass)]/[0.12] ring-1 ring-inset ring-[var(--brass)]/75"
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
                          <button
                            type="button"
                            data-testid="event-drag-handle"
                            disabled={isFiltering}
                            aria-label={t('timeline.dragHandleTitle')}
                            title={t('timeline.dragHandleTitle')}
                            style={{
                              touchAction: 'none',
                              WebkitUserSelect: 'none',
                              WebkitTouchCallout: 'none',
                            }}
                            onContextMenu={(e) => {
                              if (!isFiltering) e.preventDefault()
                            }}
                            onPointerDown={(e) => {
                              if (isFiltering) return
                              if (e.pointerType === 'mouse' && e.button !== 0) {
                                return
                              }
                              e.stopPropagation()
                              const cardEl = itemRefs.current.get(event.id)
                              if (!cardEl) return
                              startDragGesture({
                                mode:
                                  e.pointerType === 'mouse'
                                    ? 'mouse'
                                    : 'touch-handle',
                                pointerId: e.pointerId,
                                eventId: event.id,
                                sourcePhaseId: phase.id,
                                sourceIndex: eventIdx,
                                clientX: e.clientX,
                                clientY: e.clientY,
                                cardEl,
                              })
                            }}
                            className={`-ml-1.5 -mt-1 flex h-8 w-8 shrink-0 touch-none select-none items-center justify-center rounded transition-colors focus-visible:outline-2 focus-visible:outline-[var(--brass)] ${
                              isFiltering
                                ? 'cursor-not-allowed text-[var(--ink-muted)]/30'
                                : 'cursor-grab text-[var(--ink-muted)]/75 hover:text-[var(--ink)] active:cursor-grabbing'
                            }`}
                          >
                            <DragGripIcon className="size-3.5" />
                          </button>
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
                                    className="relative overflow-hidden rounded-[2px] border border-[var(--line)] bg-black/5 text-left transition-opacity hover:opacity-95 touch-manipulation"
                                    aria-label={t('timeline.viewLargeImage', {
                                      index: imgIdx + 1,
                                    })}
                                  >
                                    <img
                                      src={img.dataUrl}
                                      referrerPolicy="strict-origin-when-cross-origin"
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
                          <div className="hover-reveal-actions flex w-full shrink-0 items-center justify-end gap-2 sm:w-auto sm:gap-0.5">
                            {onTogglePinArcEvent && (
                              <button
                                type="button"
                                data-testid="event-pin-arc-btn"
                                aria-pressed={isArcPinned}
                                aria-label={
                                  isArcPinned
                                    ? t('timeline.unpinArcAria')
                                    : t('timeline.pinArcAria')
                                }
                                title={
                                  isArcPinned
                                    ? t('timeline.unpinArcTitle')
                                    : t('timeline.pinArcTitle')
                                }
                                onClick={() => onTogglePinArcEvent(event.id)}
                                className={`btn-ghost hidden min-h-8 shrink-0 items-center justify-center px-1.5 lg:inline-flex ${
                                  isArcPinned
                                    ? 'text-[var(--accent)]'
                                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                                }`}
                              >
                                <svg
                                  aria-hidden="true"
                                  width="12"
                                  height="12"
                                  viewBox="0 0 16 16"
                                  fill="none"
                                >
                                  <path
                                    d="M3 11.5Q8 2.5 13 10.5"
                                    stroke="currentColor"
                                    strokeWidth="1.45"
                                    strokeLinecap="round"
                                  />
                                  <polygon
                                    points="3,9.7 4.8,11.5 3,13.3 1.2,11.5"
                                    fill={isArcPinned ? 'currentColor' : 'none'}
                                    stroke="currentColor"
                                    strokeWidth="1.1"
                                  />
                                  <circle cx="13" cy="10.5" r="1.4" fill="currentColor" />
                                </svg>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => onEditEvent(event.id)}
                              className="btn-ghost min-h-9 shrink-0 px-2.5 text-xs text-[var(--accent-soft)] sm:min-h-8 sm:px-2"
                              aria-label={t('timeline.editEventAria')}
                            >
                              {t('timeline.edit')}
                            </button>
                            <button
                              type="button"
                              onClick={() => onRequestDeleteEvent(event.id)}
                              className="btn-ghost-danger min-h-9 shrink-0 px-2.5 text-xs text-[var(--danger)] sm:min-h-8 sm:px-2"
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
      {typeof document !== 'undefined' &&
        draggingMeta &&
        draggedEvent &&
        createPortal(
          <div
            ref={ghostRef}
            data-testid="event-drag-ghost"
            aria-hidden="true"
            style={{
              position: 'fixed',
              top: 0,
              left: 0,
              width: `${draggingMeta.cardWidth}px`,
              transform: `translate3d(${draggingMeta.cardLeft}px, ${draggingMeta.initialTop}px, 0)`,
              zIndex: 50,
              pointerEvents: 'none',
              willChange: 'transform',
            }}
          >
            <div
              className={`flex max-h-32 items-start gap-2 overflow-hidden rounded-[2px] border border-[var(--brass)] bg-[var(--bg-elevated)] opacity-95 shadow-lg ring-1 ring-[var(--accent)]/25 ${itemDensityClass} ${
                motionOn ? 'scale-[1.015]' : ''
              }`}
            >
              <span className="-ml-1.5 -mt-1 flex h-8 w-8 shrink-0 items-center justify-center text-[var(--accent)]">
                <DragGripIcon className="size-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div>
                  <span className="mr-2 inline-flex items-center gap-1 align-middle text-xs text-[var(--accent-soft)]">
                    {readLogIcons(draggedEvent.payload).map((iconId) => (
                      <PlayerActionIcon
                        key={`ghost-${draggedEvent.id}-${iconId}`}
                        id={iconId}
                        className="size-3.5 text-[var(--accent-soft)]"
                      />
                    ))}
                    {!draggedEvent.text &&
                    readEventImages(draggedEvent).length > 0
                      ? t('timeline.imageAltFallback')
                      : EventTypeRegistry.getLabel(draggedEvent.typeId, locale)}
                  </span>
                  {draggedEvent.text ? (
                    <EventLogText
                      text={draggedEvent.text}
                      roles={match.script.roles}
                      players={
                        timeline.playersBeforeEvent.get(draggedEvent.id) ??
                        timeline.initialPlayers
                      }
                      playerStatuses={liveStatusSync?.statusBeforeEvent.get(
                        draggedEvent.id,
                      )}
                      customStatusColors={liveStatusSync?.customStatusColors}
                      iconSize={inlineIconSize}
                      displayStyle={displayStyle}
                    />
                  ) : null}
                </div>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
})
