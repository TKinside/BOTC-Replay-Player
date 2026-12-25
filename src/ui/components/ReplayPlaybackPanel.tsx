import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { LayoutGroup, animate, motion, useMotionValue } from 'motion/react'
import type { Match } from '@/domain'
import {
  exportReplayVideo,
  type ReplayVideoExportProgress,
  type ReplayVideoExportResult,
} from '@/adapters/export'
import type { LongImageStyleConfig } from '@/lib/exportStyle'
import {
  buildReplayTimeline,
  buildReplayVideoSchedule,
  findSegmentStartMsForStep,
  resolveFrameAtTimeMs,
  stepReplayIndex,
  type ReplayAspectRatio,
  type ReplayPerspective,
  type ReplaySpeed,
  type ReplayVideoFps,
  type ReplayVideoSegment,
} from '@/lib/replayPlayback'
import { useLocale } from '../hooks/useLocale'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { MOTION_SPRINGS, motionSpring } from '../lib/motionPrefs'
import { DraftingEmptyEmblem } from './DraftingEmptyEmblem'
import { ReplayControlBar } from './replay/ReplayControlBar'
import { ReplayStageCard } from './replay/ReplayStageCard'
import { ReplayTimelineRail } from './replay/ReplayTimelineRail'

export interface ReplayPlaybackPanelProps {
  match: Match
  exportStyle: LongImageStyleConfig
  onGoToLog: () => void
  initialPerspective?: ReplayPerspective
}

function isInteractiveInputTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  return target.isContentEditable
}

export function ReplayPlaybackPanel({
  match,
  exportStyle,
  onGoToLog,
  initialPerspective = 'omniscient',
}: ReplayPlaybackPanelProps) {
  const { locale, t } = useLocale()
  const motionOn = useMotionEnabled()
  const [stepIndex, setStepIndex] = useState(0)
  const [segmentKind, setSegmentKind] =
    useState<ReplayVideoSegment['kind']>('opening')
  const [direction, setDirection] = useState<1 | -1>(1)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<ReplaySpeed>(1)
  const [fps, setFps] = useState<ReplayVideoFps>(60)
  const [perspective, setPerspective] =
    useState<ReplayPerspective>(initialPerspective)
  const [showPhaseWeb, setShowPhaseWeb] = useState(false)
  const [tableFocusMode, setTableFocusMode] = useState(false)
  const [aspectRatio, setAspectRatio] = useState<ReplayAspectRatio>('16:9')
  const [focusState, setFocusState] = useState<{
    matchId: string
    playerId: string | undefined
    filterOnly: boolean
  }>(() => ({
    matchId: match.id,
    playerId: undefined,
    filterOnly: false,
  }))
  const [exportProgress, setExportProgress] =
    useState<ReplayVideoExportProgress | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [lastExport, setLastExport] = useState<{
    result: ReplayVideoExportResult
    url: string
  } | null>(null)

  const exportAbortRef = useRef<AbortController | null>(null)
  const lastExportUrlRef = useRef<string | null>(null)
  const playheadMsRef = useRef(0)
  const holdPauseRef = useRef(false)
  const lastReportedStepRef = useRef(0)
  const lastReportedKindRef = useRef<ReplayVideoSegment['kind']>('opening')
  const prevScheduleRef = useRef<typeof schedule | null>(null)
  const pendingSpeedAnchorRef = useRef<{
    kind: ReplayVideoSegment['kind']
    frameIndex: number
    localProgress: number
  } | null>(null)
  const playheadRatio = useMotionValue(0)

  const timeline = useMemo(
    () => buildReplayTimeline(match, { locale, showPhaseWeb }),
    [match, locale, showPhaseWeb],
  )

  const schedule = useMemo(
    () =>
      buildReplayVideoSchedule(timeline, {
        aspectRatio,
        perspective,
        speed,
        fps,
        showPhaseWeb,
        showOutcomeStamp: true,
        locale,
      }),
    [timeline, aspectRatio, perspective, speed, fps, showPhaseWeb, locale],
  )

  const selectedPlayerId =
    focusState.matchId === match.id ? focusState.playerId : undefined
  const filterBySelectedPlayer =
    focusState.matchId === match.id && Boolean(focusState.playerId)
      ? focusState.filterOnly
      : false

  const handleSelectPlayer = useCallback(
    (playerId: string | undefined) => {
      setFocusState((prev) => {
        const activeId = prev.matchId === match.id ? prev.playerId : undefined
        const activeFilter = prev.matchId === match.id ? prev.filterOnly : false
        if (!playerId || playerId === activeId) {
          return { matchId: match.id, playerId: undefined, filterOnly: false }
        }
        return { matchId: match.id, playerId, filterOnly: activeFilter }
      })
    },
    [match.id],
  )

  const handleToggleFilterBySelectedPlayer = useCallback(() => {
    setFocusState((prev) => {
      if (prev.matchId !== match.id || !prev.playerId) return prev
      return { ...prev, filterOnly: !prev.filterOnly }
    })
  }, [match.id])

  const clampedStepIndex = Math.min(stepIndex, timeline.totalSteps)
  const currentFrame =
    timeline.frames[clampedStepIndex] ?? timeline.frames[0]!

  const syncPlayheadToMs = useCallback(
    (ms: number, smoothScrubber = false) => {
      const clampedMs = Math.max(0, Math.min(schedule.totalDurationMs, ms))
      playheadMsRef.current = clampedMs
      const targetRatio =
        schedule.totalDurationMs > 0
          ? clampedMs / schedule.totalDurationMs
          : 0
      if (smoothScrubber && motionOn) {
        animate(playheadRatio, targetRatio, {
          duration: 0.18,
          ease: [0.22, 1, 0.36, 1],
        })
      } else {
        playheadRatio.set(targetRatio)
      }
      return resolveFrameAtTimeMs(timeline, schedule, clampedMs)
    },
    [motionOn, playheadRatio, schedule, timeline],
  )

  const handleHoldPlaybackChange = useCallback((held: boolean) => {
    holdPauseRef.current = held
  }, [])

  // Continuous 60fps rAF playback clock driving the unified ReplayVideoSchedule
  // without restarting the rAF loop on step transitions
  useEffect(() => {
    if (!playing || timeline.totalSteps === 0) return

    let rafId = 0
    let lastNow = performance.now()

    const tick = (now: number) => {
      if (holdPauseRef.current) {
        lastNow = now
        rafId = window.requestAnimationFrame(tick)
        return
      }
      const dtMs = Math.min(250, Math.max(0, now - lastNow))
      lastNow = now
      const nextMs = Math.min(
        schedule.totalDurationMs,
        playheadMsRef.current + dtMs,
      )
      playheadMsRef.current = nextMs
      const nextRatio =
        schedule.totalDurationMs > 0
          ? nextMs / schedule.totalDurationMs
          : 1
      playheadRatio.set(nextRatio)

      const resolved = resolveFrameAtTimeMs(timeline, schedule, nextMs)
      const prevStep = lastReportedStepRef.current
      const prevKind = lastReportedKindRef.current
      if (
        resolved.frame.stepIndex !== prevStep ||
        resolved.segment.kind !== prevKind
      ) {
        const nextStep = resolved.frame.stepIndex
        if (nextStep !== prevStep) {
          setDirection(nextStep >= prevStep ? 1 : -1)
          setStepIndex(nextStep)
          lastReportedStepRef.current = nextStep
        }
        if (resolved.segment.kind !== prevKind) {
          setSegmentKind(resolved.segment.kind)
          lastReportedKindRef.current = resolved.segment.kind
        }
      }

      if (nextMs >= schedule.totalDurationMs) {
        setPlaying(false)
        return
      }
      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [playing, timeline, schedule, playheadRatio])

  // Seamlessly preserve intra-step progress across speed changes and keep paused cursor synced
  useEffect(() => {
    const anchor = pendingSpeedAnchorRef.current
    if (anchor) {
      pendingSpeedAnchorRef.current = null
      prevScheduleRef.current = schedule
      const matched =
        schedule.segments.find(
          (s) => s.kind === anchor.kind && s.frameIndex === anchor.frameIndex,
        ) ?? schedule.segments.find((s) => s.frameIndex === anchor.frameIndex)
      const remappedMs = matched
        ? matched.startMs + matched.durationMs * anchor.localProgress
        : findSegmentStartMsForStep(schedule, anchor.frameIndex)
      playheadMsRef.current = remappedMs
      playheadRatio.set(
        schedule.totalDurationMs > 0 ? remappedMs / schedule.totalDurationMs : 0,
      )
      return
    }

    if (prevScheduleRef.current !== schedule) {
      prevScheduleRef.current = schedule
      if (!playing) {
        const targetMs =
          segmentKind === 'ending'
            ? schedule.totalDurationMs
            : findSegmentStartMsForStep(schedule, clampedStepIndex)
        playheadMsRef.current = targetMs
        playheadRatio.set(
          schedule.totalDurationMs > 0 ? targetMs / schedule.totalDurationMs : 0,
        )
      }
    }
  }, [schedule, clampedStepIndex, segmentKind, playing, playheadRatio])

  // Revoke previous Blob URL & cancel pending export on unmount
  useEffect(() => {
    return () => {
      exportAbortRef.current?.abort()
      if (lastExportUrlRef.current) {
        URL.revokeObjectURL(lastExportUrlRef.current)
        lastExportUrlRef.current = null
      }
    }
  }, [])

  const handleStep = useCallback(
    (delta: number) => {
      setPlaying(false)
      const next = stepReplayIndex(clampedStepIndex, delta, timeline.totalSteps)
      const nextKind = next === 0 ? 'opening' : 'step'
      lastReportedStepRef.current = next
      lastReportedKindRef.current = nextKind
      setDirection(delta >= 0 ? 1 : -1)
      setStepIndex(next)
      setSegmentKind(nextKind)
      const targetMs = findSegmentStartMsForStep(schedule, next)
      syncPlayheadToMs(targetMs, true)
    },
    [clampedStepIndex, schedule, syncPlayheadToMs, timeline.totalSteps],
  )

  const handleJumpStep = useCallback(
    (targetStep: number) => {
      setPlaying(false)
      const clamped = Math.max(0, Math.min(timeline.totalSteps, targetStep))
      const nextKind = clamped === 0 ? 'opening' : 'step'
      lastReportedStepRef.current = clamped
      lastReportedKindRef.current = nextKind
      setDirection(clamped >= clampedStepIndex ? 1 : -1)
      setStepIndex(clamped)
      setSegmentKind(nextKind)
      const targetMs = findSegmentStartMsForStep(schedule, clamped)
      syncPlayheadToMs(targetMs, true)
    },
    [clampedStepIndex, schedule, syncPlayheadToMs, timeline.totalSteps],
  )

  const handleScrubRatio = useCallback(
    (ratio: number) => {
      setPlaying(false)
      const targetMs =
        Math.max(0, Math.min(1, ratio)) * schedule.totalDurationMs
      const resolved = syncPlayheadToMs(targetMs, false)
      lastReportedStepRef.current = resolved.frame.stepIndex
      lastReportedKindRef.current = resolved.segment.kind
      setDirection(resolved.frame.stepIndex >= clampedStepIndex ? 1 : -1)
      setStepIndex(resolved.frame.stepIndex)
      setSegmentKind(resolved.segment.kind)
    },
    [clampedStepIndex, schedule.totalDurationMs, syncPlayheadToMs],
  )

  const handleChangeSpeed = useCallback(
    (nextSpeed: ReplaySpeed) => {
      if (nextSpeed === speed) return
      const resolved = resolveFrameAtTimeMs(
        timeline,
        schedule,
        playheadMsRef.current,
      )
      pendingSpeedAnchorRef.current = {
        kind: resolved.segment.kind,
        frameIndex: resolved.frame.stepIndex,
        localProgress: resolved.localProgress,
      }
      setSpeed(nextSpeed)
    },
    [schedule, speed, timeline],
  )

  const handleTogglePlay = useCallback(() => {
    if (timeline.totalSteps === 0) return
    setPlaying((prev) => {
      if (!prev) {
        if (
          playheadMsRef.current >= schedule.totalDurationMs - 20 ||
          (clampedStepIndex >= timeline.totalSteps && segmentKind === 'ending')
        ) {
          playheadMsRef.current = 0
          playheadRatio.set(0)
          lastReportedStepRef.current = 0
          lastReportedKindRef.current = 'opening'
          setDirection(1)
          setStepIndex(0)
          setSegmentKind('opening')
        }
      }
      return !prev
    })
  }, [
    clampedStepIndex,
    playheadRatio,
    schedule.totalDurationMs,
    segmentKind,
    timeline.totalSteps,
  ])

  // Keyboard shortcuts (`Space` play/pause, Left/Right step, Home/End jump)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return
      if (isInteractiveInputTarget(e.target)) return
      if (document.querySelector('[aria-modal="true"]')) return

      if (e.key === ' ') {
        e.preventDefault()
        handleTogglePlay()
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        handleStep(-1)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        handleStep(1)
      } else if (e.key === 'Home') {
        e.preventDefault()
        handleJumpStep(0)
      } else if (e.key === 'End') {
        e.preventDefault()
        handleJumpStep(timeline.totalSteps)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleJumpStep, handleStep, handleTogglePlay, timeline.totalSteps])

  const handleExportVideo = async () => {
    if (timeline.totalSteps === 0 || exportProgress !== null) return
    exportAbortRef.current?.abort()
    const controller = new AbortController()
    exportAbortRef.current = controller
    setExportError(null)
    setExportProgress({
      phase: 'loading-assets',
      currentFrame: 0,
      totalFrames: 1,
      ratio: 0,
      label: t('editor:replay.preparingVideo'),
    })

    try {
      const result = await exportReplayVideo(
        match,
        {
          aspectRatio,
          perspective,
          speed,
          fps,
          showPhaseWeb,
          showDemonBluffs: exportStyle.showDemonBluffs,
          showScriptAuthor: exportStyle.showScriptAuthor,
          showOutcomeStamp: true,
          storytellerSignature: exportStyle.storytellerName,
          watermarkText: exportStyle.watermarkText,
          locale,
        },
        {
          signal: controller.signal,
          onProgress: (p) => setExportProgress(p),
        },
      )

      if (lastExportUrlRef.current) {
        URL.revokeObjectURL(lastExportUrlRef.current)
      }
      const url = URL.createObjectURL(result.blob)
      lastExportUrlRef.current = url
      setLastExport({ result, url })

      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = result.filename
      document.body.appendChild(anchor)
      anchor.click()
      document.body.removeChild(anchor)
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return
      }
      setExportError(
        err instanceof Error
          ? err.message
          : t('editor:replay.exportFailed'),
      )
    } finally {
      if (exportAbortRef.current === controller) {
        exportAbortRef.current = null
      }
      setExportProgress(null)
    }
  }

  const handleCancelExport = () => {
    exportAbortRef.current?.abort()
    exportAbortRef.current = null
    setExportProgress(null)
  }

  if (timeline.totalSteps === 0) {
    return (
      <div
        data-testid="replay-empty-state"
        className="grimoire-sheet flex flex-col items-center justify-center gap-3 px-6 py-14 text-center"
      >
        <DraftingEmptyEmblem variant="scroll" className="size-11" />
        <h3 className="heading-card text-[var(--ink)]">
          {t('editor:replay.emptyTitle')}
        </h3>
        <button
          type="button"
          data-testid="replay-empty-go-log"
          onClick={onGoToLog}
          className="btn-primary mt-1 px-4 py-1.5 text-xs font-medium"
        >
          {t('editor:replay.goToLog')}
        </button>
      </div>
    )
  }

  return (
    <div data-testid="replay-playback-panel" className="flex flex-col gap-3.5">
      <ReplayControlBar
        timeline={timeline}
        stepIndex={clampedStepIndex}
        playing={playing}
        speed={speed}
        fps={fps}
        perspective={perspective}
        showPhaseWeb={showPhaseWeb}
        tableFocusMode={tableFocusMode}
        aspectRatio={aspectRatio}
        playheadRatio={playheadRatio}
        exportProgress={exportProgress}
        exportError={exportError}
        lastExport={lastExport}
        onStep={handleStep}
        onJumpStep={handleJumpStep}
        onScrubRatio={handleScrubRatio}
        onTogglePlay={handleTogglePlay}
        onChangeSpeed={handleChangeSpeed}
        onChangeFps={setFps}
        onChangePerspective={setPerspective}
        onTogglePhaseWeb={() => setShowPhaseWeb((v) => !v)}
        onToggleTableFocusMode={() => setTableFocusMode((v) => !v)}
        onChangeAspectRatio={setAspectRatio}
        onExportVideo={() => void handleExportVideo()}
        onCancelExport={handleCancelExport}
      />

      {tableFocusMode ? (
        <div
          data-testid="replay-table-focus-stage"
          className="mx-auto flex w-full max-w-[40rem] flex-col gap-2 2xl:max-w-[46rem]"
        >
          <LayoutGroup id="replay-focus-phase-jumps">
            <div
              role="group"
              aria-label={t('editor:replay.bubblePhaseBarAria')}
              data-testid="replay-focus-phase-jumps"
              className="grimoire-sheet flex flex-wrap items-center justify-center gap-1.5 px-2.5 py-1.5"
            >
              {timeline.phaseAnchors.map((anchor) => {
                const isActive =
                  clampedStepIndex > 0 && currentFrame.phase?.id === anchor.phaseId
                return (
                  <button
                    key={anchor.phaseId}
                    type="button"
                    data-testid={`replay-focus-phase-${anchor.phaseId}`}
                    disabled={anchor.eventCount === 0}
                    onClick={() => handleJumpStep(anchor.firstStepIndex)}
                    className={`relative min-h-7 rounded-[2px] border px-2 py-0.5 text-[11px] font-medium transition-colors disabled:opacity-40 ${
                      isActive
                        ? 'border-[var(--brass)] text-[var(--ink)]'
                        : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {isActive ? (
                      <motion.span
                        layoutId="replay-focus-phase-pill"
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

          <ReplayStageCard
            match={match}
            timeline={timeline}
            frame={currentFrame}
            segmentKind={segmentKind}
            direction={direction}
            speed={speed}
            perspective={perspective}
            playing={playing}
            expanded
            onHoldPlaybackChange={handleHoldPlaybackChange}
            selectedPlayerId={selectedPlayerId}
            onSelectPlayer={handleSelectPlayer}
            filterBySelectedPlayer={filterBySelectedPlayer}
            onToggleFilterBySelectedPlayer={handleToggleFilterBySelectedPlayer}
          />
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(20rem,1fr)] lg:items-stretch">
          <ReplayStageCard
            match={match}
            timeline={timeline}
            frame={currentFrame}
            segmentKind={segmentKind}
            direction={direction}
            speed={speed}
            perspective={perspective}
            playing={playing}
            onHoldPlaybackChange={handleHoldPlaybackChange}
            selectedPlayerId={selectedPlayerId}
            onSelectPlayer={handleSelectPlayer}
            filterBySelectedPlayer={filterBySelectedPlayer}
            onToggleFilterBySelectedPlayer={handleToggleFilterBySelectedPlayer}
          />
          <div className="relative flex min-h-0 flex-col">
            <div className="flex flex-1 flex-col lg:absolute lg:inset-0">
              <ReplayTimelineRail
                match={match}
                timeline={timeline}
                stepIndex={clampedStepIndex}
                perspective={perspective}
                focusedPlayerId={selectedPlayerId}
                filterByFocusedPlayer={filterBySelectedPlayer}
                onSelectStep={handleJumpStep}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
