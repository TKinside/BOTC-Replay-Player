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
import { ProcessProgressCard } from '../motion/ProcessProgressCard'

export interface ReplayControlBarProps {
  timeline: ReplayTimeline
  stepIndex: number
  playing: boolean
  speed: ReplaySpeed
  fps: ReplayVideoFps
  perspective: ReplayPerspective
  showPhaseWeb: boolean
  tableFocusMode: boolean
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
  onToggleTableFocusMode: () => void
  onChangeAspectRatio: (ratio: ReplayAspectRatio) => void
  onExportVideo: () => void
  onCancelExport: () => void
}

interface SegmentedPillOption<T extends string | number> {
  value: T
  label: string
  testId: string
}

function ReplaySegmentedPills<T extends string | number>({
  groupId,
  pillId,
  ariaLabel,
  value,
  options,
  motionOn,
  tabular = false,
  pxClass = 'px-2',
  onChange,
}: {
  groupId: string
  pillId: string
  ariaLabel: string
  value: T
  options: readonly SegmentedPillOption<T>[]
  motionOn: boolean
  tabular?: boolean
  pxClass?: string
  onChange: (next: T) => void
}) {
  return (
    <LayoutGroup id={groupId}>
      <div
        role="group"
        aria-label={ariaLabel}
        className="inline-flex items-center rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] p-0.5"
      >
        {options.map((opt) => {
          const active = value === opt.value
          return (
            <button
              key={String(opt.value)}
              type="button"
              data-testid={opt.testId}
              onClick={() => onChange(opt.value)}
              className={`relative min-h-7 ${pxClass} text-[11px] font-medium transition-colors ${
                tabular ? 'tabular-nums' : ''
              } ${
                active
                  ? 'text-[var(--ink)]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              {active ? (
                <motion.span
                  layoutId={pillId}
                  aria-hidden="true"
                  transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                  className="pointer-events-none absolute inset-0 rounded-[2px] border border-[var(--brass)]/60 bg-[var(--bg-elevated)]"
                />
              ) : null}
              <span className="relative z-10 whitespace-nowrap">{opt.label}</span>
            </button>
          )
        })}
      </div>
    </LayoutGroup>
  )
}

function ReplayTransportGroup({
  stepIndex,
  totalSteps,
  playing,
  onStep,
  onJumpStep,
  onTogglePlay,
}: {
  stepIndex: number
  totalSteps: number
  playing: boolean
  onStep: (delta: number) => void
  onJumpStep: (stepIndex: number) => void
  onTogglePlay: () => void
}) {
  const { t } = useLocale()
  return (
    <div className="flex min-w-0 items-center gap-1 sm:gap-1.5">
      <button
        type="button"
        data-testid="replay-jump-start"
        disabled={stepIndex <= 0 && !playing}
        onClick={() => onJumpStep(0)}
        title={t('editor:replay.jumpStart')}
        aria-label={t('editor:replay.jumpStart')}
        className="btn-secondary min-h-8 px-1.5 py-1 text-xs disabled:opacity-40 sm:px-2.5"
      >
        |&lt;
      </button>
      <button
        type="button"
        data-testid="replay-prev-btn"
        disabled={stepIndex <= 0}
        onClick={() => onStep(-1)}
        title={t('editor:replay.prev')}
        aria-label={t('editor:replay.prev')}
        className="btn-secondary min-h-8 px-2 py-1 text-xs disabled:opacity-40 sm:px-2.5"
      >
        <span className="sm:hidden" aria-hidden="true">
          &lt;
        </span>
        <span className="hidden sm:inline">{t('editor:replay.prev')}</span>
      </button>
      <button
        type="button"
        data-testid="replay-play-btn"
        disabled={totalSteps === 0}
        onClick={onTogglePlay}
        className="btn-primary min-h-8 min-w-[3.5rem] whitespace-nowrap px-2.5 py-1 text-xs font-medium disabled:opacity-40 sm:min-w-[4.75rem] sm:px-3"
      >
        {playing ? t('editor:replay.pause') : t('editor:replay.play')}
      </button>
      <button
        type="button"
        data-testid="replay-next-btn"
        disabled={stepIndex >= totalSteps}
        onClick={() => onStep(1)}
        title={t('editor:replay.next')}
        aria-label={t('editor:replay.next')}
        className="btn-secondary min-h-8 px-2 py-1 text-xs disabled:opacity-40 sm:px-2.5"
      >
        <span className="sm:hidden" aria-hidden="true">
          &gt;
        </span>
        <span className="hidden sm:inline">{t('editor:replay.next')}</span>
      </button>
      <button
        type="button"
        data-testid="replay-jump-end"
        disabled={stepIndex >= totalSteps}
        onClick={() => onJumpStep(totalSteps)}
        title={t('editor:replay.jumpEnd')}
        aria-label={t('editor:replay.jumpEnd')}
        className="btn-secondary min-h-8 px-1.5 py-1 text-xs disabled:opacity-40 sm:px-2.5"
      >
        &gt;|
      </button>

      <span
        data-testid="replay-step-counter"
        className="ml-0.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 py-1 text-xs font-medium whitespace-nowrap text-[var(--ink)] tabular-nums sm:ml-1 sm:px-2"
      >
        {stepIndex} / {totalSteps}
      </span>
    </div>
  )
}

function ReplayExportConfigSection({
  idPrefix,
  aspectRatio,
  fps,
  totalSteps,
  motionOn,
  onChangeAspectRatio,
  onChangeFps,
  onStartExport,
}: {
  idPrefix: 'replay' | 'replay-mobile'
  aspectRatio: ReplayAspectRatio
  fps: ReplayVideoFps
  totalSteps: number
  motionOn: boolean
  onChangeAspectRatio: (ratio: ReplayAspectRatio) => void
  onChangeFps: (fps: ReplayVideoFps) => void
  onStartExport: () => void
}) {
  const { t } = useLocale()
  const aspectOptions: SegmentedPillOption<ReplayAspectRatio>[] =
    REPLAY_ASPECT_OPTIONS.map((ratioOpt) => ({
      value: ratioOpt,
      label: ratioOpt,
      testId:
        ratioOpt === '16:9'
          ? `${idPrefix}-aspect-16x9`
          : `${idPrefix}-aspect-9x16`,
    }))
  const fpsOptions: SegmentedPillOption<ReplayVideoFps>[] =
    REPLAY_FPS_OPTIONS.map((fpsOpt) => ({
      value: fpsOpt,
      label: `${fpsOpt}fps`,
      testId: `${idPrefix}-fps-${fpsOpt}`,
    }))

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-[var(--ink-muted)]">
          {t('editor:replay.aspectLabel')}
        </span>
        <ReplaySegmentedPills
          groupId={`${idPrefix}-aspect-group`}
          pillId={`${idPrefix}-aspect-pill`}
          ariaLabel={t('editor:replay.aspectLabel')}
          value={aspectRatio}
          options={aspectOptions}
          motionOn={motionOn}
          tabular
          onChange={onChangeAspectRatio}
        />
      </div>

      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-[var(--ink-muted)]">
          {t('editor:replay.fpsLabel')}
        </span>
        <ReplaySegmentedPills
          groupId={`${idPrefix}-fps-group`}
          pillId={`${idPrefix}-fps-pill`}
          ariaLabel={t('editor:replay.fpsLabel')}
          value={fps}
          options={fpsOptions}
          motionOn={motionOn}
          tabular
          onChange={onChangeFps}
        />
      </div>

      <div className="border-t border-[var(--line)]/65 pt-2">
        <button
          type="button"
          data-testid={`${idPrefix}-export-video-btn`}
          disabled={totalSteps === 0}
          onClick={onStartExport}
          className="btn-primary min-h-8 w-full px-3 py-1.5 text-xs font-medium disabled:opacity-40"
        >
          {t('editor:replay.startExportMp4')}
        </button>
      </div>
    </>
  )
}

function useReplayOptionLists(idPrefix: 'replay' | 'replay-mobile') {
  const { t } = useLocale()
  const speedOptions: SegmentedPillOption<ReplaySpeed>[] = REPLAY_SPEED_OPTIONS.map(
    (opt) => ({
      value: opt,
      label: `${opt}x`,
      testId: `${idPrefix}-speed-${opt}`,
    }),
  )
  const perspectiveOptions: SegmentedPillOption<ReplayPerspective>[] = [
    {
      value: 'omniscient',
      label: t('editor:replay.perspectiveOmniscient'),
      testId: `${idPrefix}-perspective-omniscient`,
    },
    {
      value: 'blind',
      label: t('editor:replay.perspectiveBlind'),
      testId: `${idPrefix}-perspective-blind`,
    },
  ]
  return { t, speedOptions, perspectiveOptions }
}

function PopoverArrowIcon({ open }: { open: boolean }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 12 12"
      fill="none"
      aria-hidden="true"
      className={`shrink-0 text-[var(--ink-muted)] transition-transform duration-150 ${
        open ? 'rotate-180' : ''
      }`}
    >
      <path
        d="M3 4.5L6 7.5L9 4.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="square"
      />
    </svg>
  )
}

function ReplayDesktopSettings({
  speed,
  perspective,
  showPhaseWeb,
  tableFocusMode,
  aspectRatio,
  fps,
  totalSteps,
  isExporting,
  motionOn,
  onChangeSpeed,
  onChangePerspective,
  onTogglePhaseWeb,
  onToggleTableFocusMode,
  onChangeAspectRatio,
  onChangeFps,
  onExportVideo,
  onCancelExport,
}: {
  speed: ReplaySpeed
  perspective: ReplayPerspective
  showPhaseWeb: boolean
  tableFocusMode: boolean
  aspectRatio: ReplayAspectRatio
  fps: ReplayVideoFps
  totalSteps: number
  isExporting: boolean
  motionOn: boolean
  onChangeSpeed: (speed: ReplaySpeed) => void
  onChangePerspective: (perspective: ReplayPerspective) => void
  onTogglePhaseWeb: () => void
  onToggleTableFocusMode: () => void
  onChangeAspectRatio: (ratio: ReplayAspectRatio) => void
  onChangeFps: (fps: ReplayVideoFps) => void
  onExportVideo: () => void
  onCancelExport: () => void
}) {
  const { t, speedOptions, perspectiveOptions } = useReplayOptionLists('replay')
  const [exportMenuOpen, setExportMenuOpen] = useState(false)
  const exportMenuTriggerRef = useRef<HTMLButtonElement | null>(null)

  return (
    <div className="hidden sm:flex sm:flex-wrap sm:items-center sm:gap-2">
      <ReplaySegmentedPills
        groupId="replay-speed-group"
        pillId="replay-speed-pill"
        ariaLabel={t('editor:replay.speedLabel')}
        value={speed}
        options={speedOptions}
        motionOn={motionOn}
        tabular
        onChange={onChangeSpeed}
      />
      <ReplaySegmentedPills
        groupId="replay-perspective-group"
        pillId="replay-perspective-pill"
        ariaLabel={t('editor:replay.perspectiveLabel')}
        value={perspective}
        options={perspectiveOptions}
        motionOn={motionOn}
        pxClass="px-2.5"
        onChange={onChangePerspective}
      />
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

      <button
        type="button"
        data-testid="replay-table-focus-toggle"
        aria-pressed={tableFocusMode}
        title={t('editor:replay.tableFocusHint')}
        onClick={onToggleTableFocusMode}
        className={`min-h-8 rounded-[2px] border px-2.5 py-1 text-[11px] font-medium transition-colors ${
          tableFocusMode
            ? 'border-[var(--brass)] bg-[var(--bg-elevated)] text-[var(--ink)]'
            : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
        }`}
      >
        {t('editor:replay.tableFocus')}
      </button>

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
              <ReplayExportConfigSection
                idPrefix="replay"
                aspectRatio={aspectRatio}
                fps={fps}
                totalSteps={totalSteps}
                motionOn={motionOn}
                onChangeAspectRatio={onChangeAspectRatio}
                onChangeFps={onChangeFps}
                onStartExport={() => {
                  setExportMenuOpen(false)
                  onExportVideo()
                }}
              />
            </div>
          </GrimoirePopover>
        </>
      )}
    </div>
  )
}

function ReplayMobileOptionsBody({
  speed,
  perspective,
  showPhaseWeb,
  tableFocusMode,
  aspectRatio,
  fps,
  totalSteps,
  motionOn,
  onChangeSpeed,
  onChangePerspective,
  onTogglePhaseWeb,
  onToggleTableFocusMode,
  onChangeAspectRatio,
  onChangeFps,
  onStartExport,
}: {
  speed: ReplaySpeed
  perspective: ReplayPerspective
  showPhaseWeb: boolean
  tableFocusMode: boolean
  aspectRatio: ReplayAspectRatio
  fps: ReplayVideoFps
  totalSteps: number
  motionOn: boolean
  onChangeSpeed: (speed: ReplaySpeed) => void
  onChangePerspective: (perspective: ReplayPerspective) => void
  onTogglePhaseWeb: () => void
  onToggleTableFocusMode: () => void
  onChangeAspectRatio: (ratio: ReplayAspectRatio) => void
  onChangeFps: (fps: ReplayVideoFps) => void
  onStartExport: () => void
}) {
  const { t, speedOptions, perspectiveOptions } = useReplayOptionLists('replay-mobile')
  return (
    <div className="flex flex-col gap-2.5 p-1">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-[var(--ink-muted)]">
          {t('editor:replay.speedLabel')}
        </span>
        <ReplaySegmentedPills
          groupId="replay-mobile-speed-group"
          pillId="replay-mobile-speed-pill"
          ariaLabel={t('editor:replay.speedLabel')}
          value={speed}
          options={speedOptions}
          motionOn={motionOn}
          tabular
          onChange={onChangeSpeed}
        />
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-[var(--ink-muted)]">
          {t('editor:replay.perspectiveLabel')}
        </span>
        <ReplaySegmentedPills
          groupId="replay-mobile-perspective-group"
          pillId="replay-mobile-perspective-pill"
          ariaLabel={t('editor:replay.perspectiveLabel')}
          value={perspective}
          options={perspectiveOptions}
          motionOn={motionOn}
          pxClass="px-2"
          onChange={onChangePerspective}
        />
      </div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-[var(--ink-muted)]">
          {t('editor:replay.phaseWeb')}
        </span>
        <button
          type="button"
          data-testid="replay-mobile-phase-web-toggle"
          aria-pressed={showPhaseWeb}
          onClick={onTogglePhaseWeb}
          className={`min-h-7 rounded-[2px] border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
            showPhaseWeb
              ? 'border-[var(--brass)] bg-[var(--bg-elevated)] text-[var(--ink)]'
              : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
          }`}
        >
          {t('editor:replay.phaseWeb')}
        </button>
      </div>
      <div className="flex items-center justify-between gap-2 border-b border-[var(--line)]/65 pb-2">
        <span className="text-[11px] text-[var(--ink-muted)]">
          {t('editor:replay.tableFocus')}
        </span>
        <button
          type="button"
          data-testid="replay-mobile-table-focus-toggle"
          aria-pressed={tableFocusMode}
          onClick={onToggleTableFocusMode}
          className={`min-h-7 rounded-[2px] border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
            tableFocusMode
              ? 'border-[var(--brass)] bg-[var(--bg-elevated)] text-[var(--ink)]'
              : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
          }`}
        >
          {t('editor:replay.tableFocus')}
        </button>
      </div>
      <ReplayExportConfigSection
        idPrefix="replay-mobile"
        aspectRatio={aspectRatio}
        fps={fps}
        totalSteps={totalSteps}
        motionOn={motionOn}
        onChangeAspectRatio={onChangeAspectRatio}
        onChangeFps={onChangeFps}
        onStartExport={onStartExport}
      />
    </div>
  )
}

function ReplayMobileOptionsPopover({
  speed,
  perspective,
  showPhaseWeb,
  tableFocusMode,
  aspectRatio,
  fps,
  totalSteps,
  isExporting,
  motionOn,
  onChangeSpeed,
  onChangePerspective,
  onTogglePhaseWeb,
  onToggleTableFocusMode,
  onChangeAspectRatio,
  onChangeFps,
  onExportVideo,
  onCancelExport,
}: {
  speed: ReplaySpeed
  perspective: ReplayPerspective
  showPhaseWeb: boolean
  tableFocusMode: boolean
  aspectRatio: ReplayAspectRatio
  fps: ReplayVideoFps
  totalSteps: number
  isExporting: boolean
  motionOn: boolean
  onChangeSpeed: (speed: ReplaySpeed) => void
  onChangePerspective: (perspective: ReplayPerspective) => void
  onTogglePhaseWeb: () => void
  onToggleTableFocusMode: () => void
  onChangeAspectRatio: (ratio: ReplayAspectRatio) => void
  onChangeFps: (fps: ReplayVideoFps) => void
  onExportVideo: () => void
  onCancelExport: () => void
}) {
  const { t } = useLocale()
  const [optionsOpen, setOptionsOpen] = useState(false)
  const triggerRef = useRef<HTMLButtonElement | null>(null)

  return (
    <div className="flex shrink-0 items-center sm:hidden">
      {isExporting ? (
        <button
          type="button"
          data-testid="replay-mobile-export-cancel-btn"
          onClick={onCancelExport}
          className="btn-secondary min-h-8 whitespace-nowrap border-[var(--accent)]/60 px-2 py-1 text-xs font-medium text-[var(--accent)]"
        >
          {t('editor:replay.cancelExport')}
        </button>
      ) : (
        <>
          <button
            ref={triggerRef}
            type="button"
            data-testid="replay-mobile-options-trigger"
            aria-expanded={optionsOpen}
            aria-haspopup="dialog"
            aria-label={t('editor:replay.mobileOptionsAria')}
            onClick={() => setOptionsOpen((v) => !v)}
            className={`btn-secondary inline-flex min-h-8 items-center gap-1 whitespace-nowrap px-2 py-1 text-xs font-medium ${
              optionsOpen ? 'border-[var(--brass)] bg-[var(--bg-panel)]' : ''
            }`}
          >
            <span>{t('editor:replay.mobileOptions')}</span>
            <PopoverArrowIcon open={optionsOpen} />
          </button>

          <GrimoirePopover
            open={optionsOpen && !isExporting}
            onOpenChange={setOptionsOpen}
            triggerRef={triggerRef}
            align="right"
            widthClassName="w-72 max-w-[calc(100vw-24px)]"
            role="dialog"
            ariaLabel={t('editor:replay.mobileOptionsAria')}
            testId="replay-mobile-options-menu"
          >
            <ReplayMobileOptionsBody
              speed={speed}
              perspective={perspective}
              showPhaseWeb={showPhaseWeb}
              tableFocusMode={tableFocusMode}
              aspectRatio={aspectRatio}
              fps={fps}
              totalSteps={totalSteps}
              motionOn={motionOn}
              onChangeSpeed={onChangeSpeed}
              onChangePerspective={onChangePerspective}
              onTogglePhaseWeb={onTogglePhaseWeb}
              onToggleTableFocusMode={onToggleTableFocusMode}
              onChangeAspectRatio={onChangeAspectRatio}
              onChangeFps={onChangeFps}
              onStartExport={() => {
                setOptionsOpen(false)
                onExportVideo()
              }}
            />
          </GrimoirePopover>
        </>
      )}
    </div>
  )
}

function ReplayScrubberRow({
  timeline,
  stepIndex,
  totalSteps,
  playheadRatio,
  onStep,
  onScrubRatio,
}: {
  timeline: ReplayTimeline
  stepIndex: number
  totalSteps: number
  playheadRatio: MotionValue<number>
  onStep: (delta: number) => void
  onScrubRatio: (ratio: number) => void
}) {
  const { t } = useLocale()
  // GPU translateX percentage relative to the full-width scrubber overlay container
  const handleTrackX = useTransform(playheadRatio, [0, 1], ['0%', '100%'])

  const handleScrubPointer = (clientX: number, rect: DOMRect) => {
    if (totalSteps <= 0 || rect.width <= 0) return
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width))
    onScrubRatio(ratio)
  }

  return (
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
  )
}

export function ReplayControlBar({
  timeline,
  stepIndex,
  playing,
  speed,
  fps,
  perspective,
  showPhaseWeb,
  tableFocusMode,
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
  onToggleTableFocusMode,
  onChangeAspectRatio,
  onExportVideo,
  onCancelExport,
}: ReplayControlBarProps) {
  const { t } = useLocale()
  const motionOn = useMotionEnabled()
  const totalSteps = timeline.totalSteps
  const isExporting = exportProgress !== null

  return (
    <div className="grimoire-sheet flex flex-col gap-2.5 p-3 sm:p-3.5">
      <div
        data-testid="replay-control-row1"
        className="flex items-center justify-between gap-1.5 sm:flex-wrap sm:gap-2.5"
      >
        <ReplayTransportGroup
          stepIndex={stepIndex}
          totalSteps={totalSteps}
          playing={playing}
          onStep={onStep}
          onJumpStep={onJumpStep}
          onTogglePlay={onTogglePlay}
        />

        <ReplayDesktopSettings
          speed={speed}
          perspective={perspective}
          showPhaseWeb={showPhaseWeb}
          tableFocusMode={tableFocusMode}
          aspectRatio={aspectRatio}
          fps={fps}
          totalSteps={totalSteps}
          isExporting={isExporting}
          motionOn={motionOn}
          onChangeSpeed={onChangeSpeed}
          onChangePerspective={onChangePerspective}
          onTogglePhaseWeb={onTogglePhaseWeb}
          onToggleTableFocusMode={onToggleTableFocusMode}
          onChangeAspectRatio={onChangeAspectRatio}
          onChangeFps={onChangeFps}
          onExportVideo={onExportVideo}
          onCancelExport={onCancelExport}
        />

        <ReplayMobileOptionsPopover
          speed={speed}
          perspective={perspective}
          showPhaseWeb={showPhaseWeb}
          tableFocusMode={tableFocusMode}
          aspectRatio={aspectRatio}
          fps={fps}
          totalSteps={totalSteps}
          isExporting={isExporting}
          motionOn={motionOn}
          onChangeSpeed={onChangeSpeed}
          onChangePerspective={onChangePerspective}
          onTogglePhaseWeb={onTogglePhaseWeb}
          onToggleTableFocusMode={onToggleTableFocusMode}
          onChangeAspectRatio={onChangeAspectRatio}
          onChangeFps={onChangeFps}
          onExportVideo={onExportVideo}
          onCancelExport={onCancelExport}
        />
      </div>

      <ReplayScrubberRow
        timeline={timeline}
        stepIndex={stepIndex}
        totalSteps={totalSteps}
        playheadRatio={playheadRatio}
        onStep={onStep}
        onScrubRatio={onScrubRatio}
      />

      {isExporting && exportProgress ? (
        <ProcessProgressCard
          testId="replay-export-progress"
          title={t('editor:replay.videoProgressTitle')}
          detail={exportProgress.label}
          stages={[
            { id: 'assets', label: t('editor:replay.videoStageAssets') },
            { id: 'render', label: t('editor:replay.videoStageRender') },
            { id: 'encode', label: t('editor:replay.videoStageEncode') },
          ]}
          activeStageIndex={
            exportProgress.phase === 'finalizing'
              ? 2
              : exportProgress.phase === 'encoding'
                ? 1
                : 0
          }
          ratio={exportProgress.ratio}
          accent="accent"
          onCancel={onCancelExport}
          cancelLabel={t('editor:replay.cancelExport')}
          compact
        />
      ) : null}

      {!isExporting && exportError ? (
        <div
          role="alert"
          data-testid="replay-export-error"
          className="rounded-[2px] border border-[var(--accent)]/40 bg-[var(--bg-deep)] px-2.5 py-1.5 text-xs text-[var(--accent)]"
        >
          {exportError}
        </div>
      ) : null}

      {!isExporting && lastExport ? (
        <div
          data-testid="replay-export-result"
          className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-elevated)] px-2.5 py-1.5 text-xs"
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
