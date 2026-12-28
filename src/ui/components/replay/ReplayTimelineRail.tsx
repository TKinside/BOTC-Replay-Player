import { memo, useEffect, useMemo, useRef, type RefObject } from 'react'
import { LayoutGroup, motion } from 'motion/react'
import type { Match, RoleDef } from '@/domain'
import type {
  ReplayFrame,
  ReplayPerspective,
  ReplayTimeline,
} from '@/lib/replayPlayback'
import type { StatusColorSpec } from '@/lib/statusColors'
import { eventInvolvesPlayer } from '@/lib/replayPlayerFocus'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { MOTION_SPRINGS, motionSpring } from '../../lib/motionPrefs'
import { EventLogText } from '../EventLogText'

export interface ReplayTimelineRailProps {
  match: Match
  timeline: ReplayTimeline
  stepIndex: number
  perspective: ReplayPerspective
  focusedPlayerId?: string
  filterByFocusedPlayer?: boolean
  onSelectStep: (stepIndex: number) => void
}

const ReplayTimelineStepRow = memo(function ReplayTimelineStepRow({
  frame,
  isActive,
  isFuture,
  isFocusMatch,
  maskPlayerRoles,
  roles,
  customStatusColors,
  playerCount,
  motionOn,
  activeItemRef,
  onSelectStep,
}: {
  frame: ReplayFrame
  isActive: boolean
  isFuture: boolean
  isFocusMatch: boolean
  maskPlayerRoles: boolean
  roles: readonly RoleDef[]
  customStatusColors: ReadonlyMap<string, StatusColorSpec>
  playerCount: number
  motionOn: boolean
  activeItemRef?: RefObject<HTMLButtonElement | null>
  onSelectStep: (stepIndex: number) => void
}) {
  const { t } = useLocale()
  return (
    <button
      ref={isActive ? activeItemRef : undefined}
      type="button"
      data-testid={`replay-step-${frame.stepIndex}`}
      data-focus-matched={isFocusMatch ? 'true' : undefined}
      onClick={() => onSelectStep(frame.stepIndex)}
      className={`group relative flex shrink-0 flex-col gap-1 overflow-hidden rounded-[2px] border py-2 pr-2.5 pl-3 text-left transition-opacity ${
        isActive
          ? 'border-[var(--brass)] bg-[var(--bg-elevated)] shadow-xs'
          : isFocusMatch
            ? 'border-[var(--brass)]/75 bg-[var(--bg-elevated)]'
            : isFuture
              ? 'border-[var(--line)]/60 bg-[var(--bg-deep)]/40 opacity-50 hover:opacity-85'
              : 'border-[var(--line)]/80 bg-[var(--bg-panel)] hover:bg-[var(--bg-elevated)]'
      }`}
    >
      {isActive ? (
        <motion.span
          layoutId="replay-active-rail"
          data-testid="replay-active-rail"
          aria-hidden="true"
          transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
          className="pointer-events-none absolute inset-y-0 left-0 w-[3px] bg-[var(--accent)]"
        />
      ) : null}
      <div className="flex w-full items-center gap-1.5 text-[11px]">
        <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1 py-0.2 font-semibold text-[var(--ink-muted)] tabular-nums">
          {frame.phaseCode}
        </span>
        <span className="text-[var(--ink-muted)]">
          {frame.stepIndex === 0
            ? t('editor:replay.openingLabel')
            : frame.phaseLabel}
        </span>
        <span className="ml-auto text-[10px] text-[var(--ink-muted)] tabular-nums">
          #{frame.stepIndex}
        </span>
      </div>

      <div className="text-xs leading-relaxed text-[var(--ink)]">
        {frame.event ? (
          frame.event.text ? (
            <EventLogText
              text={frame.event.text}
              roles={roles}
              players={frame.playersBefore}
              playerStatuses={frame.statusesBefore}
              customStatusColors={customStatusColors}
              maskPlayerRoles={maskPlayerRoles}
              iconSize={14}
            />
          ) : (
            <span className="text-[var(--ink-muted)]">—</span>
          )
        ) : (
          <span className="text-[var(--ink-muted)]">
            {t('editor:replay.openingSummary', {
              count: playerCount,
            })}
          </span>
        )}
      </div>
    </button>
  )
})

export const ReplayTimelineRail = memo(function ReplayTimelineRail({
  match,
  timeline,
  stepIndex,
  perspective,
  focusedPlayerId,
  filterByFocusedPlayer = false,
  onSelectStep,
}: ReplayTimelineRailProps) {
  const { t } = useLocale()
  const motionOn = useMotionEnabled()
  const activeItemRef = useRef<HTMLButtonElement | null>(null)
  const currentFrame = timeline.frames[stepIndex] ?? timeline.frames[0]!
  const activePhaseId = currentFrame.phase?.id

  const matchedStepIndexes = useMemo(() => {
    const matched = new Set<number>()
    if (!focusedPlayerId) return matched
    for (const frame of timeline.frames) {
      if (
        frame.event &&
        eventInvolvesPlayer(frame.event, focusedPlayerId, frame.playersBefore)
      ) {
        matched.add(frame.stepIndex)
      }
    }
    return matched
  }, [timeline.frames, focusedPlayerId])

  const visibleFrames = useMemo(() => {
    if (!focusedPlayerId || !filterByFocusedPlayer) return timeline.frames
    return timeline.frames.filter((frame) =>
      matchedStepIndexes.has(frame.stepIndex),
    )
  }, [timeline.frames, focusedPlayerId, filterByFocusedPlayer, matchedStepIndexes])

  useEffect(() => {
    const el = activeItemRef.current
    if (!el || typeof el.scrollIntoView !== 'function') return
    el.scrollIntoView({
      block: 'nearest',
      behavior: motionOn ? 'smooth' : 'auto',
    })
  }, [stepIndex, motionOn])

  const maskPlayerRoles = perspective === 'blind'

  return (
    <aside
      data-testid="replay-timeline-rail"
      className="grimoire-sheet flex h-full min-h-0 max-h-[55vh] flex-col gap-3 p-3 sm:p-3.5 lg:max-h-none"
    >
      <div className="flex shrink-0 items-center justify-between border-b border-[var(--line)] pb-2">
        <h3 className="text-xs font-semibold tracking-wide text-[var(--ink)]">
          {t('editor:replay.railTitle')}
        </h3>
        <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
          {stepIndex} / {timeline.totalSteps}
        </span>
      </div>

      {/* Phase jump pills */}
      <LayoutGroup id="replay-phase-jumps">
        <div
          data-testid="replay-phase-jumps"
          className="flex shrink-0 flex-wrap gap-1.5 border-b border-[var(--line)]/70 pb-2.5"
        >
          {timeline.phaseAnchors.map((anchor) => {
            const isActive =
              stepIndex > 0 && activePhaseId === anchor.phaseId
            return (
              <button
                key={anchor.phaseId}
                type="button"
                data-testid={`replay-phase-jump-${anchor.phaseId}`}
                disabled={anchor.eventCount === 0}
                onClick={() => onSelectStep(anchor.firstStepIndex)}
                className={`relative min-h-7 rounded-[2px] border px-2 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-40 ${
                  isActive
                    ? 'border-[var(--brass)] text-[var(--ink)]'
                    : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {isActive ? (
                  <motion.span
                    layoutId="replay-phase-jump-pill"
                    aria-hidden="true"
                    transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                    className="pointer-events-none absolute inset-0 rounded-[2px] bg-[var(--bg-elevated)]"
                  />
                ) : null}
                <span className="relative z-10 whitespace-nowrap">
                  {anchor.phaseCode}
                </span>
              </button>
            )
          })}
        </div>
      </LayoutGroup>

      {/* Compact focus filter status strip when filtering by focused seat */}
      {focusedPlayerId && filterByFocusedPlayer ? (
        <div
          data-testid="replay-rail-focus-banner"
          className="flex shrink-0 items-center justify-between gap-2 rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-panel)] px-2.5 py-1.5 text-[11px] text-[var(--ink-muted)] tabular-nums"
        >
          <span>
            {visibleFrames.length > 0
              ? t('editor:replay.focusMatchesCount', {
                  count: visibleFrames.length,
                })
              : t('editor:replay.focusEmptyInRail')}
          </span>
        </div>
      ) : null}

      {/* Scrollable chronological list with shared brass spring indicator rail */}
      <LayoutGroup id="replay-timeline-active">
        <div
          data-testid="replay-timeline-list"
          className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-y-auto pr-0.5"
        >
          {visibleFrames.length === 0 ? (
            <p className="rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-deep)]/40 px-3 py-6 text-center text-xs text-[var(--ink-muted)]">
              {t('editor:replay.focusEmptyInRail')}
            </p>
          ) : (
            visibleFrames.map((frame) => {
              const isActive = frame.stepIndex === stepIndex
              const isFuture = frame.stepIndex > stepIndex
              const isFocusMatch =
                Boolean(focusedPlayerId) &&
                !filterByFocusedPlayer &&
                matchedStepIndexes.has(frame.stepIndex)
              return (
                <ReplayTimelineStepRow
                  key={frame.stepIndex}
                  frame={frame}
                  isActive={isActive}
                  isFuture={isFuture}
                  isFocusMatch={isFocusMatch}
                  maskPlayerRoles={maskPlayerRoles}
                  roles={match.script.roles}
                  customStatusColors={timeline.customStatusColors}
                  playerCount={match.players.length}
                  motionOn={motionOn}
                  activeItemRef={isActive ? activeItemRef : undefined}
                  onSelectStep={onSelectStep}
                />
              )
            })
          )}
        </div>
      </LayoutGroup>
    </aside>
  )
})
