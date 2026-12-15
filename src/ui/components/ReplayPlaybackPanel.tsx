import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Match } from '@/domain'
import {
  exportReplayVideo,
  type ReplayVideoExportProgress,
  type ReplayVideoExportResult,
} from '@/adapters/export'
import type { LongImageStyleConfig } from '@/lib/exportStyle'
import {
  buildReplayTimeline,
  computeReplayStepDurationMs,
  stepReplayIndex,
  type ReplayAspectRatio,
  type ReplayPerspective,
  type ReplaySpeed,
} from '@/lib/replayPlayback'
import { useLocale } from '../hooks/useLocale'
import { DraftingEmptyEmblem } from './DraftingEmptyEmblem'
import { ReplayControlBar } from './replay/ReplayControlBar'
import { ReplayStageCard } from './replay/ReplayStageCard'
import { ReplayTimelineRail } from './replay/ReplayTimelineRail'

export interface ReplayPlaybackPanelProps {
  match: Match
  exportStyle: LongImageStyleConfig
  onGoToLog: () => void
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
}: ReplayPlaybackPanelProps) {
  const { locale, t } = useLocale()
  const [stepIndex, setStepIndex] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState<ReplaySpeed>(1)
  const [perspective, setPerspective] =
    useState<ReplayPerspective>('omniscient')
  const [showPhaseWeb, setShowPhaseWeb] = useState(false)
  const [aspectRatio, setAspectRatio] = useState<ReplayAspectRatio>('16:9')
  const [exportProgress, setExportProgress] =
    useState<ReplayVideoExportProgress | null>(null)
  const [exportError, setExportError] = useState<string | null>(null)
  const [lastExport, setLastExport] = useState<{
    result: ReplayVideoExportResult
    url: string
  } | null>(null)

  const exportAbortRef = useRef<AbortController | null>(null)
  const lastExportUrlRef = useRef<string | null>(null)

  const timeline = useMemo(
    () => buildReplayTimeline(match, { locale, showPhaseWeb }),
    [match, locale, showPhaseWeb],
  )

  const clampedStepIndex = Math.min(stepIndex, timeline.totalSteps)
  const currentFrame =
    timeline.frames[clampedStepIndex] ?? timeline.frames[0]!

  // Autoplay loop
  useEffect(() => {
    if (!playing) return
    if (clampedStepIndex >= timeline.totalSteps) {
      const stopTimer = window.setTimeout(() => setPlaying(false), 0)
      return () => window.clearTimeout(stopTimer)
    }
    const delayMs = computeReplayStepDurationMs(currentFrame, speed)
    const timer = window.setTimeout(() => {
      setStepIndex((prev) =>
        stepReplayIndex(prev, 1, timeline.totalSteps),
      )
    }, delayMs)
    return () => window.clearTimeout(timer)
  }, [playing, clampedStepIndex, timeline.totalSteps, currentFrame, speed])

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
      setStepIndex((prev) =>
        stepReplayIndex(prev, delta, timeline.totalSteps),
      )
    },
    [timeline.totalSteps],
  )

  const handleJumpStep = useCallback(
    (targetStep: number) => {
      setPlaying(false)
      setStepIndex(Math.max(0, Math.min(timeline.totalSteps, targetStep)))
    },
    [timeline.totalSteps],
  )

  const handleTogglePlay = useCallback(() => {
    if (timeline.totalSteps === 0) return
    setPlaying((prev) => {
      if (!prev && clampedStepIndex >= timeline.totalSteps) {
        setStepIndex(0)
      }
      return !prev
    })
  }, [clampedStepIndex, timeline.totalSteps])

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
          fps: 30,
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
        perspective={perspective}
        showPhaseWeb={showPhaseWeb}
        aspectRatio={aspectRatio}
        exportProgress={exportProgress}
        exportError={exportError}
        lastExport={lastExport}
        onStep={handleStep}
        onJumpStep={handleJumpStep}
        onTogglePlay={handleTogglePlay}
        onChangeSpeed={setSpeed}
        onChangePerspective={setPerspective}
        onTogglePhaseWeb={() => setShowPhaseWeb((v) => !v)}
        onChangeAspectRatio={setAspectRatio}
        onExportVideo={() => void handleExportVideo()}
        onCancelExport={handleCancelExport}
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(20rem,1fr)] lg:items-start">
        <ReplayStageCard
          match={match}
          timeline={timeline}
          frame={currentFrame}
          perspective={perspective}
        />
        <ReplayTimelineRail
          match={match}
          timeline={timeline}
          stepIndex={clampedStepIndex}
          perspective={perspective}
          onSelectStep={handleJumpStep}
        />
      </div>
    </div>
  )
}
