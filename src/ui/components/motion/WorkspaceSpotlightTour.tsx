import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion, useIsPresent } from 'motion/react'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { motionExitTransition, motionTransition } from '../../lib/motionPrefs'
import {
  computeTourCardPlacement,
  EDITOR_TOUR_STEPS,
  type EditorTourStep,
  type EditorTourTab,
  type TourRect,
} from '../../lib/onboardingGuide'

export interface WorkspaceSpotlightTourProps {
  open: boolean
  activeTab: EditorTourTab
  onSelectTab: (tab: EditorTourTab) => void
  onStepChange?: (stepId: string | null) => void
  onClose: () => void
}

function measureStepTarget(step: EditorTourStep): TourRect | null {
  if (typeof document === 'undefined') return null
  for (const selector of step.selectors) {
    const candidates = document.querySelectorAll(selector)
    for (const el of candidates) {
      const r = el.getBoundingClientRect()
      if (
        r.width > 0 &&
        r.height > 0 &&
        r.top > -1000 &&
        r.left > -1000 &&
        r.bottom > 0 &&
        r.right > 0
      ) {
        return { left: r.left, top: r.top, width: r.width, height: r.height }
      }
    }
  }
  return null
}

function scrollStepTargetIfNeeded(step: EditorTourStep, motionOn: boolean): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return
  for (const selector of step.selectors) {
    const candidates = document.querySelectorAll(selector)
    for (const el of candidates) {
      const r = el.getBoundingClientRect()
      if (r.width > 0 && r.height > 0) {
        if (r.top < 16 || r.bottom > window.innerHeight - 16) {
          el.scrollIntoView({
            block: 'nearest',
            behavior: motionOn ? 'smooth' : 'auto',
          })
        }
        return
      }
    }
  }
}

function SpotlightBackdrop({
  maskId,
  targetRect,
}: {
  maskId: string
  targetRect: TourRect | null
}) {
  const pad = 6
  return (
    <>
      <svg
        className="pointer-events-auto fixed inset-0 size-full"
        aria-hidden="true"
      >
        <defs>
          <mask id={maskId}>
            <rect width="100%" height="100%" fill="white" />
            {targetRect ? (
              <rect
                x={Math.max(0, targetRect.left - pad)}
                y={Math.max(0, targetRect.top - pad)}
                width={targetRect.width + pad * 2}
                height={targetRect.height + pad * 2}
                rx={4}
                fill="black"
              />
            ) : null}
          </mask>
        </defs>
        <rect
          width="100%"
          height="100%"
          fill="rgba(33, 25, 19, 0.44)"
          mask={`url(#${maskId})`}
        />
      </svg>

      {targetRect ? (
        <div
          aria-hidden="true"
          data-testid="spotlight-focus-ring"
          className="pointer-events-none fixed top-0 left-0 rounded-[2px] border border-[var(--brass)] shadow-[0_0_0_1px_rgba(251,248,240,0.65)]"
          style={{
            transform: `translate3d(${Math.max(0, targetRect.left - pad)}px, ${Math.max(0, targetRect.top - pad)}px, 0)`,
            width: targetRect.width + pad * 2,
            height: targetRect.height + pad * 2,
          }}
        />
      ) : null}
    </>
  )
}

interface TourCardContentProps {
  step: EditorTourStep
  stepIndex: number
  totalSteps: number
  onPrev: () => void
  onNext: () => void
  onSkip: () => void
}

function TourCardContent({
  step,
  stepIndex,
  totalSteps,
  onPrev,
  onNext,
  onSkip,
}: TourCardContentProps) {
  const { t } = useLocale()
  const isFirst = stepIndex === 0
  const isLast = stepIndex === totalSteps - 1
  const badge = `${String(stepIndex + 1).padStart(2, '0')} / ${String(totalSteps).padStart(2, '0')}`

  return (
    <div className="grimoire-sheet pointer-events-auto border border-[var(--brass)]/75 bg-[var(--bg-elevated)] p-4 text-[var(--ink)]">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-[var(--brass)] tabular-nums">
          <span aria-hidden="true" className="size-1.5 rotate-45 bg-[var(--accent)]" />
          {t('editor:tour.stepLabel', { badge })}
        </span>
        <button
          type="button"
          data-testid="tour-skip-btn"
          onClick={onSkip}
          className="text-xs text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)]"
        >
          {t('editor:tour.skip')}
        </button>
      </div>
      <h3 className="font-manuscript mt-2 text-base font-semibold text-[var(--ink)]">
        {t(step.titleKey as never)}
      </h3>
      <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink)]/90">
        {t(step.bodyKey as never)}
      </p>
      {step.link ? (
        <a
          href={step.link.url}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="tour-step-link"
          className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-[var(--crystal)] underline decoration-[var(--crystal)]/55 underline-offset-2 transition-colors hover:text-[var(--accent)] hover:decoration-[var(--accent)]"
        >
          <span>{t(step.link.labelKey as never)}</span>
          <span aria-hidden="true" className="text-[11px]">↗</span>
        </a>
      ) : null}
      <p className="mt-2 rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)]/85 px-2.5 py-1.5 text-[11px] leading-relaxed text-[var(--ink-muted)]">
        {t(step.tipKey as never)}
      </p>
      <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-[var(--line)]/80 pt-3">
        <div className="flex items-center gap-1.5" aria-hidden="true">
          {EDITOR_TOUR_STEPS.map((item, idx) => (
            <span
              key={item.id}
              className={`size-1.5 rotate-45 transition-colors ${idx === stepIndex ? 'bg-[var(--accent)]' : 'bg-[var(--line)]'}`}
            />
          ))}
        </div>
        <div className="flex items-center gap-2">
          <button type="button" disabled={isFirst} data-testid="tour-prev-btn" onClick={onPrev} className="btn-secondary min-h-8 px-2.5 text-xs disabled:opacity-45">
            {t('editor:tour.prev')}
          </button>
          <button type="button" data-testid="tour-next-btn" onClick={onNext} className="btn-primary min-h-8 px-3 text-xs">
            {isLast ? t('editor:tour.finish') : t('editor:tour.next')}
          </button>
        </div>
      </div>
    </div>
  )
}

function useTourTargetGeometry(
  step: EditorTourStep,
  activeTab: EditorTourTab,
  motionOn: boolean,
  cardRef: { current: HTMLDivElement | null },
) {
  const [targetRect, setTargetRect] = useState<TourRect | null>(null)
  const [cardSize, setCardSize] = useState({ width: 344, height: 230 })
  const [viewport, setViewport] = useState(() =>
    typeof window === 'undefined'
      ? { width: 1280, height: 800 }
      : { width: window.innerWidth, height: window.innerHeight },
  )

  useEffect(() => {
    let rafId = 0
    const syncRect = () => {
      setViewport({ width: window.innerWidth, height: window.innerHeight })
      setTargetRect(measureStepTarget(step))
      const el = cardRef.current
      if (el) {
        const cr = el.getBoundingClientRect()
        if (cr.width > 0 && cr.height > 0) {
          setCardSize((prev) =>
            Math.abs(prev.width - cr.width) < 1 && Math.abs(prev.height - cr.height) < 1
              ? prev
              : { width: cr.width, height: cr.height },
          )
        }
      }
    }
    const scheduleMeasure = () => {
      window.cancelAnimationFrame(rafId)
      rafId = window.requestAnimationFrame(syncRect)
    }

    const scrollTimer = window.setTimeout(() => scrollStepTargetIfNeeded(step, motionOn), 80)
    const snapTimer = window.setTimeout(scheduleMeasure, 90)
    const settleTimer = window.setTimeout(scheduleMeasure, 280)
    scheduleMeasure()

    window.addEventListener('resize', scheduleMeasure)
    window.addEventListener('scroll', scheduleMeasure, true)
    const observer =
      typeof ResizeObserver !== 'undefined' ? new ResizeObserver(scheduleMeasure) : null
    if (observer && cardRef.current) observer.observe(cardRef.current)

    return () => {
      window.cancelAnimationFrame(rafId)
      window.clearTimeout(scrollTimer)
      window.clearTimeout(snapTimer)
      window.clearTimeout(settleTimer)
      window.removeEventListener('resize', scheduleMeasure)
      window.removeEventListener('scroll', scheduleMeasure, true)
      observer?.disconnect()
    }
  }, [motionOn, step, activeTab, cardRef])

  return { targetRect, cardSize, viewport }
}

function useTourKeyboardNav(
  isPresent: boolean,
  canAdvance: boolean,
  goNext: () => void,
  goPrev: () => void,
) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!isPresent) return
      if (e.key === 'ArrowRight' && canAdvance) {
        e.preventDefault()
        goNext()
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        goPrev()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [canAdvance, goNext, goPrev, isPresent])
}

function SpotlightTourPortal({
  activeTab,
  onSelectTab,
  onStepChange,
  onClose,
}: Omit<WorkspaceSpotlightTourProps, 'open'>) {
  const { t } = useLocale()
  const motionOn = useMotionEnabled()
  const isPresent = useIsPresent()
  const maskId = useId()
  const [stepIndex, setStepIndex] = useState(0)
  const cardRef = useRef<HTMLDivElement>(null)
  const step = EDITOR_TOUR_STEPS[stepIndex] ?? EDITOR_TOUR_STEPS[0]
  const { targetRect, cardSize, viewport } = useTourTargetGeometry(
    step,
    activeTab,
    motionOn,
    cardRef,
  )

  const goNext = useCallback(() => {
    if (!isPresent) return
    if (stepIndex >= EDITOR_TOUR_STEPS.length - 1) return onClose()
    const nextIdx = stepIndex + 1
    setStepIndex(nextIdx)
    const nextStep = EDITOR_TOUR_STEPS[nextIdx]
    if (nextStep && nextStep.tab !== activeTab) onSelectTab(nextStep.tab)
  }, [activeTab, isPresent, onClose, onSelectTab, stepIndex])

  const goPrev = useCallback(() => {
    if (!isPresent || stepIndex <= 0) return
    const prevIdx = stepIndex - 1
    setStepIndex(prevIdx)
    const prevStep = EDITOR_TOUR_STEPS[prevIdx]
    if (prevStep && prevStep.tab !== activeTab) onSelectTab(prevStep.tab)
  }, [activeTab, isPresent, onSelectTab, stepIndex])

  useEffect(() => {
    if (step.tab !== activeTab) onSelectTab(step.tab)
  }, [activeTab, onSelectTab, step.tab])
  useEffect(() => {
    onStepChange?.(step.id)
    return () => onStepChange?.(null)
  }, [onStepChange, step.id])
  useTourKeyboardNav(isPresent, stepIndex < EDITOR_TOUR_STEPS.length - 1, goNext, goPrev)

  const placement = computeTourCardPlacement(targetRect, viewport, cardSize)

  return (
    <motion.div
      data-testid="workspace-spotlight-tour"
      data-tour-step={step.id}
      role="dialog"
      aria-modal="true"
      aria-label={t('editor:tour.dialogAria')}
      className={`fixed inset-0 z-[70] ${isPresent ? 'pointer-events-auto' : 'pointer-events-none'}`}
      initial={motionOn ? { opacity: 0 } : false}
      animate={{ opacity: 1 }}
      exit={motionOn ? { opacity: 0, transition: motionExitTransition(true, 0.14) } : { opacity: 0 }}
      transition={motionTransition(motionOn, 0.2)}
    >
      <SpotlightBackdrop maskId={maskId} targetRect={targetRect} />
      <div
        ref={cardRef}
        className="pointer-events-none fixed top-0 left-0 w-[min(21.5rem,calc(100vw-2rem))]"
        style={{ transform: `translate3d(${placement.x}px, ${placement.y}px, 0)` }}
      >
        <motion.div
          key={step.id}
          initial={motionOn ? { opacity: 0, y: 8, scale: 0.985 } : false}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={motionTransition(motionOn, 0.2)}
        >
          <TourCardContent
            step={step}
            stepIndex={stepIndex}
            totalSteps={EDITOR_TOUR_STEPS.length}
            onPrev={goPrev}
            onNext={goNext}
            onSkip={() => isPresent && onClose()}
          />
        </motion.div>
      </div>
    </motion.div>
  )
}

/**
 * Interactive 8-step cross-tab spotlight tour anchored to real MatchEditor controls.
 */
export function WorkspaceSpotlightTour({
  open,
  activeTab,
  onSelectTab,
  onStepChange,
  onClose,
}: WorkspaceSpotlightTourProps) {
  if (typeof document === 'undefined') return null
  return createPortal(
    <AnimatePresence>
      {open ? (
        <SpotlightTourPortal
          activeTab={activeTab}
          onSelectTab={onSelectTab}
          onStepChange={onStepChange}
          onClose={onClose}
        />
      ) : null}
    </AnimatePresence>,
    document.body,
  )
}

/** Subtle dismissible banner shown once on fresh normal matches before tour completion. */
export function EditorTourHintBar({
  onStartTour,
  onDismiss,
}: {
  onStartTour: () => void
  onDismiss: () => void
}) {
  const { t } = useLocale()
  return (
    <div
      data-testid="editor-tour-hint-bar"
      className="grimoire-sheet flex flex-wrap items-center justify-between gap-2 border-l-[3px] border-l-[var(--crystal)] px-3 py-2 text-xs text-[var(--ink)]"
    >
      <div className="flex min-w-0 items-center gap-2">
        <span aria-hidden="true" className="size-1.5 shrink-0 rotate-45 bg-[var(--crystal)]" />
        <span className="min-w-0">{t('editor:tour.hintText')}</span>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <button
          type="button"
          data-testid="editor-tour-hint-start-btn"
          onClick={onStartTour}
          className="btn-secondary min-h-7 px-2.5 text-xs text-[var(--crystal)]"
        >
          {t('editor:tour.hintStart')}
        </button>
        <button
          type="button"
          data-testid="editor-tour-hint-dismiss-btn"
          onClick={onDismiss}
          className="btn-ghost min-h-7 px-2 text-xs text-[var(--ink-muted)]"
        >
          {t('editor:tour.hintDismiss')}
        </button>
      </div>
    </div>
  )
}
