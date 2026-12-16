import { useRef, useState } from 'react'
import { LayoutGroup, motion, useTransform, type MotionValue } from 'motion/react'
import {
  REPLAY_ASPECT_OPTIONS,
  REPLAY_FPS_OPTIONS,
  REPLAY_SPEED_OPTIONS,
  type ReplayAspectRatio,
  type ReplayPerspective,
  type ReplaySpeed,
  type ReplayTimeline,
  type ReplayVideoFps,
} from '@/lib/replayPlayback'
import type { ReplayVideoExportProgress, ReplayVideoExportResult } from '@/adapters/export'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { MOTION_SPRINGS, motionSpring } from '../../lib/motionPrefs'
import { GrimoirePopover } from '../motion/GrimoirePopover'

export interface ReplayControlBarProps {
  timeline: ReplayTimeline
  stepIndex: number
  playing: boolean
  speed: ReplaySpeed
  fps: ReplayVideoFps
  perspective: ReplayPerspective
  showPhaseWeb: boolean
  aspectRatio: ReplayAspectRatio
  playheadRatio: MotionValue<number>
  exportProgress: ReplayVideoExportProgress | null
  exportError: string | null
  lastExport: { result: ReplayVideoExportResult; url: string } | null
  onStep: (delta: number) => void
  onJumpStep: (stepIndex: number) => void
  onScrubRatio: (ratio: number) => void
  onTogglePlay: () => void
  onChangeSpeed: (speed: ReplaySpeed) => void
  onChangeFps: (fps: ReplayVideoFps) => void
  onChangePerspective: (perspective: ReplayPerspective) => void
  onTogglePhaseWeb: () => void
  onChangeAspectRatio: (ratio: ReplayAspectRatio) => void
  onExportVideo: () => void
  onCancelExport: () => void
}

export function ReplayControlBar({
  timeline,
  stepIndex,
  playing,
  speed,
  fps,
  perspective,
  showPhaseWeb,
  aspectRatio,
  playheadRatio,
  exportProgress,
  exportError,
  lastExport,
  onStep,
  onJumpStep,
  onScrubRatio,
  onTogglePlay,
  onChangeSpeed,
  onChangeFps,
  onChangePerspective,
  onTogglePhaseWeb,
  onChangeAspectRatio,
  onExportVideo,
  onCancelExport,
}: ReplayControlBarProps) {
  const { t } = useLocale()
  const motionOn = useMotionEnabled()
  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const exportMenuTriggerRef = useRef<HTMLButtonElement | null>(null)
  const totalSteps = timeline.totalSteps
  const isExporting = exportProgress !== null
  // GPU translateX percentage relative to the full-width scrubber overlay container
  const handleTrackX = useTransform(playheadRatio, [0, 1], ['0%', '100%'])

  const handleScrubPointer = (clientX: number, rect: DOMRect) => {
    if (totalSteps <= 0 || rect.width <= 0) return
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    onScrubRatio(ratio)
  }

  return (
    <div className="grimoire-sheet flex flex-col gap-2.5 p-3 sm:p-3.5">
      {/* Row 1: Transport controls + settings */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            data-testid="replay-jump-start"
            disabled={stepIndex <= 0 && !playing}
            onClick={() => onJumpStep(0)}
            title={t('editor:replay.jumpStart')}
            className="btn-secondary min-h-8 px-2.5 py-1 text-xs disabled:opacity-40"
          >
            |&lt;
          </button>
          <button
            type="button"
            data-testid="replay-prev-btn"
            disabled={stepIndex <= 0}
            onClick={() => onStep(-1)}
            title={t('editor:replay.prev')}
            className="btn-secondary min-h-8 px-2.5 py-1 text-xs disabled:opacity-40"
          >
            {t('editor:replay.prev')}
          </button>
          <button
            type="button"
            data-testid="replay-play-btn"
            disabled={totalSteps === 0}
            onClick={onTogglePlay}
            className="btn-primary min-h-8 min-w-[4.75rem] px-3 py-1 text-xs font-medium disabled:opacity-40"
          >
            {playing ? t('editor:replay.pause') : t('editor:replay.play')}
          </button>
          <button
            type="button"
            data-testid="replay-next-btn"
            disabled={stepIndex >= totalSteps}
            onClick={() => onStep(1)}
            title={t('editor:replay.next')}
            className="btn-secondary min-h-8 px-2.5 py-1 text-xs disabled:opacity-40"
          >
            {t('editor:replay.next')}
          </button>
          <button
            type="button"
            data-testid="replay-jump-end"
            disabled={stepIndex >= totalSteps}
            onClick={() => onJumpStep(totalSteps)}
            title={t('editor:replay.jumpEnd')}
            className="btn-secondary min-h-8 px-2.5 py-1 text-xs disabled:opacity-40"
          >
            &gt;|
          </button>

          <span
            data-testid="replay-step-counter"
            className="ml-1 rounded border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-1 text-xs font-medium text-[var(--ink)] tabular-nums"
          >
            {stepIndex} / {totalSteps}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Speed */}
          <LayoutGroup id="replay-speed-group">
            <div
              role="group"
              aria-label={t('editor:replay.speedLabel')}
              className="inline-flex items-center rounded border border-[var(--line)] bg-[var(--bg-deep)] p-0.5"
            >
              {REPLAY_SPEED_OPTIONS.map((opt) => {
                const active = speed === opt
                return (
                  <button
                    key={opt}
                    type="button"
                    data-testid={`replay-speed-${opt}`}
                    onClick={() => onChangeSpeed(opt)}
                    className={`relative min-h-7 px-2 text-[11px] font-medium transition-colors tabular-nums ${
                      active
                        ? 'text-[var(--ink)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {active ? (
                      <motion.span
                        layoutId="replay-speed-pill"
                        aria-hidden="true"
                        transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                        className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)]"
                      />
                    ) : null}
                    <span className="relative z-10">{opt}x</span>
                  </button>
                )
              })}
            </div>
          </LayoutGroup>

          {/* Perspective */}
          <LayoutGroup id="replay-perspective-group">
            <div
              role="group"
              aria-label={t('editor:replay.perspectiveLabel')}
              className="inline-flex items-center rounded border border-[var(--line)] bg-[var(--bg-deep)] p-0.5"
            >
              {(
                [
                  ['omniscient', t('editor:replay.perspectiveOmniscient')],
                  ['blind', t('editor:replay.perspectiveBlind')],
                ] as const
              ).map(([id, label]) => {
                const active = perspective === id
                return (
                  <button
                    key={id}
                    type="button"
                    data-testid={`replay-perspective-${id}`}
                    onClick={() => onChangePerspective(id)}
                    className={`relative min-h-7 px-2.5 text-[11px] font-medium transition-colors ${
                      active
                        ? 'text-[var(--ink)]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {active ? (
                      <motion.span
                        layoutId="replay-perspective-pill"
                        aria-hidden="true"
                        transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                        className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)]"
                      />
                    ) : null}
                    <span className="relative z-10 whitespace-nowrap">{label}</span>
                  </button>
                )
              })}
            </div>
          </LayoutGroup>

          {/* Astrolabe Phase Web */}
          <button
            type="button"
            data-testid="replay-phase-web-toggle"
            aria-pressed={showPhaseWeb}
            onClick={onTogglePhaseWeb}
            className={`min-h-8 rounded-[2px] border px-2.5 py-1 text-[11px] font-medium transition-colors ${
              showPhaseWeb
                ? 'border-[var(--brass)] bg-[var(--bg-elevated)] text-[var(--ink)]'
                : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            {t('editor:replay.phaseWeb')}
          </button>

          {/* Export MP4 (config tucked in GrimoirePopover; cancel inline while exporting) */}
          {isExporting ? (
            <button
              type="button"
              data-testid="replay-export-cancel-btn"
              onClick={onCancelExport}
              className="btn-secondary min-h-8 border-[var(--accent)]/60 px-2.5 py-1 text-xs font-medium text-[var(--accent)]"
            >
              {t('editor:replay.cancelExport')}
            </button>
          ) : (
            <>
              <button
                ref={exportMenuTriggerRef}
                type="button"
                data-testid="replay-export-menu-trigger"
                disabled={totalSteps === 0}
                aria-expanded={exportMenuOpen}
                aria-haspopup="dialog"
                onClick={() => setExportMenuOpen((v) => !v)}
                className="btn-primary inline-flex min-h-8 items-center gap-1.5 px-3 py-1 text-xs font-medium disabled:opacity-40"
              >
                <span>{t('editor:replay.exportMp4')}</span>
                <span aria-hidden="true" className="text-[10px] opacity-80">
                  ▾
                </span>
              </button>

              <GrimoirePopover
                open={exportMenuOpen && !isExporting}
                onOpenChange={setExportMenuOpen}
                triggerRef={exportMenuTriggerRef}
                align="right"
                widthClassName="w-64"
                role="dialog"
                ariaLabel={t('editor:replay.exportMenuAria')}
                testId="replay-export-menu"
              >
                <div className="flex flex-col gap-2.5 p-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      {t('editor:replay.aspectLabel')}
                    </span>
                    <LayoutGroup id="replay-aspect-group">
                      <div
                        role="group"
                        aria-label={t('editor:replay.aspectLabel')}
                        className="inline-flex items-center rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] p-0.5"
                      >
                        {REPLAY_ASPECT_OPTIONS.map((ratioOpt) => {
                          const active = aspectRatio === ratioOpt
                          const testId =
                            ratioOpt === '16:9'
                              ? 'replay-aspect-16x9'
                              : 'replay-aspect-9x16'
                          return (
                            <button
                              key={ratioOpt}
                              type="button"
                              data-testid={testId}
                              onClick={() => onChangeAspectRatio(ratioOpt)}
                              className={`relative min-h-7 px-2 text-[11px] font-medium transition-colors tabular-nums ${
                                active
                                  ? 'text-[var(--ink)]'
                                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                              }`}
                            >
                              {active ? (
                                <motion.span
                                  layoutId="replay-aspect-pill"
                                  aria-hidden="true"
                                  transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                                  className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)]"
                                />
                              ) : null}
                              <span className="relative z-10">{ratioOpt}</span>
                            </button>
                          )
                        })}
                      </div>
                    </LayoutGroup>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-[var(--ink-muted)]">
                      {t('editor:replay.fpsLabel')}
                    </span>
                    <LayoutGroup id="replay-fps-group">
                      <div
                        role="group"
                        aria-label={t('editor:replay.fpsLabel')}
                        className="inline-flex items-center rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] p-0.5"
                      >
                        {REPLAY_FPS_OPTIONS.map((fpsOpt) => {
                          const active = fps === fpsOpt
                          return (
                            <button
                              key={fpsOpt}
                              type="button"
                              data-testid={`replay-fps-${fpsOpt}`}
                              onClick={() => onChangeFps(fpsOpt)}
                              className={`relative min-h-7 px-2 text-[11px] font-medium transition-colors tabular-nums ${
                                active
                                  ? 'text-[var(--ink)]'
                                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                              }`}
                            >
                              {active ? (
                                <motion.span
                                  layoutId="replay-fps-pill"
                                  aria-hidden="true"
                                  transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                                  className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)]"
                                />
                              ) : null}
                              <span className="relative z-10">{fpsOpt}fps</span>
                            </button>
                          )
                        })}
                      </div>
                    </LayoutGroup>
                  </div>

                  <div className="border-t border-[var(--line)]/65 pt-2">
                    <button
                      type="button"
                      data-testid="replay-export-video-btn"
                      disabled={totalSteps === 0}
                      onClick={() => {
                        setExportMenuOpen(false)
                        onExportVideo()
                      }}
                      className="btn-primary min-h-8 w-full px-3 py-1.5 text-xs font-medium disabled:opacity-40"
                    >
                      {t('editor:replay.startExportMp4')}
                    </button>
                  </div>
                </div>
              </GrimoirePopover>
            </>
          )}
        </div>
      </div>

      {/* Row 2: 60fps GPU-driven continuous scrubber */}
      <div className="flex flex-wrap items-center gap-3">
        <div
          role="slider"
          tabIndex={0}
          data-testid="replay-scrubber"
          aria-label={t('editor:replay.scrubberAria')}
          aria-valuemin={0}
          aria-valuemax={totalSteps}
          aria-valuenow={stepIndex}
          onClick={(e) => {
            handleScrubPointer(
              e.clientX,
              e.currentTarget.getBoundingClientRect(),
            )
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowLeft') {
              e.preventDefault()
              onStep(-1)
            } else if (e.key === 'ArrowRight') {
              e.preventDefault()
              onStep(1)
            }
          }}
          className="relative flex h-5 min-w-[12rem] flex-1 cursor-pointer select-none items-center"
        >
          <div className="relative h-1.5 w-full overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]">
            <motion.div
              data-testid="replay-scrubber-fill"
              className="h-full origin-left bg-[var(--brass)]"
              style={{ scaleX: playheadRatio }}
            />
          </div>
          {/* Phase tick dots */}
          {totalSteps > 0
            ? timeline.phaseAnchors.map((anchor) => {
                if (anchor.eventCount === 0) return null
                const pct = (anchor.firstStepIndex / totalSteps) * 100
                return (
                  <span
                    key={anchor.phaseId}
                    aria-hidden="true"
                    title={`${anchor.phaseCode} · ${anchor.label}`}
                    style={{ left: `${pct}%` }}
                    className="pointer-events-none absolute top-1/2 h-2.5 w-[2px] -translate-x-1/2 -translate-y-1/2 bg-[var(--accent)]/75"
                  />
                )
              })
            : null}
          {/* GPU-translated playhead diamond handle */}
          <motion.div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0"
            style={{ x: handleTrackX }}
          >
            <span className="absolute top-1/2 left-0 size-3 -translate-x-1/2 -translate-y-1/2 rotate-45 border border-[var(--ink)] bg-[var(--bg-elevated)]" />
          </motion.div>
        </div>

        <span className="hidden text-[11px] text-[var(--ink-muted)] xl:inline">
          {t('editor:replay.shortcutsHint')}
        </span>
      </div>

      {isExporting && exportProgress ? (
        <div
          data-testid="replay-export-progress"
          className="flex flex-col gap-1 border-t border-[var(--line)]/70 pt-2"
        >
          <div className="flex items-center justify-between text-xs text-[var(--ink-muted)]">
            <span>{exportProgress.label}</span>
            <span className="tabular-nums">
              {Math.round(exportProgress.ratio * 100)}%
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-[2px] bg-[var(--bg-deep)]">
            <div
              className="h-full origin-left bg-[var(--accent)] transition-transform duration-150"
              style={{ transform: `scaleX(${exportProgress.ratio})` }}
            />
          </div>
        </div>
      ) : null}

      {!isExporting && exportError ? (
        <div
          role="alert"
          data-testid="replay-export-error"
          className="rounded border border-[var(--accent)]/40 bg-[var(--bg-deep)] px-2.5 py-1.5 text-xs text-[var(--accent)]"
        >
          {exportError}
        </div>
      ) : null}

      {!isExporting && lastExport ? (
        <div
          data-testid="replay-export-result"
          className="flex flex-wrap items-center justify-between gap-2 rounded border border-[var(--brass)]/50 bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs"
        >
          <span className="text-[var(--ink)] tabular-nums">
            {t('editor:replay.exportDone', {
              format: lastExport.result.format.toUpperCase(),
              sizeMb: (lastExport.result.blob.size / (1024 * 1024)).toFixed(2),
            })}
          </span>
          <a
            data-testid="replay-export-download-link"
            href={lastExport.url}
            download={lastExport.result.filename}
            className="font-medium text-[var(--accent)] underline underline-offset-2"
          >
            {t('editor:replay.downloadAgain')}
          </a>
        </div>
      ) : null}
    </div>
  )
}
