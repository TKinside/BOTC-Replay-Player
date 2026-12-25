import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { AnimatePresence, motion, type Variants } from 'motion/react'
import type { EventImageAttachment, Match } from '@/domain'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import type {
  ReplayFrame,
  ReplayPerspective,
  ReplayTimeline,
  ReplayVideoSegment,
} from '@/lib/replayPlayback'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { resolveMatchStatusBadge } from '../../lib/matchStatusBadge'
import {
  MOTION_EASE,
  MOTION_EASE_IN,
  motionExitTransition,
} from '../../lib/motionPrefs'
import {
  resolveReplayBubbleLayout,
  type ReplayBubblePointerSide,
} from '../../lib/replayBubbleLayout'
import { EventLogText } from '../EventLogText'

interface BubbleContentMotionCustom {
  dir: 1 | -1
  scale: number
}

const BUBBLE_CONTENT_VARIANTS: Variants = {
  enter: ({ dir, scale }: BubbleContentMotionCustom) => ({
    opacity: 0,
    y: dir * Math.round(6 * scale),
  }),
  center: ({ scale }: BubbleContentMotionCustom) => ({
    opacity: 1,
    y: 0,
    transition: {
      duration: Math.max(0.11, 0.18 * scale),
      ease: MOTION_EASE,
    },
  }),
  exit: ({ dir, scale }: BubbleContentMotionCustom) => ({
    opacity: 0,
    y: dir * -Math.round(5 * scale),
    pointerEvents: 'none',
    transition: {
      duration: Math.max(0.08, 0.13 * scale),
      ease: MOTION_EASE_IN,
    },
  }),
}

const BUBBLE_CONTENT_REDUCED_VARIANTS: Variants = {
  enter: { opacity: 1, y: 0 },
  center: { opacity: 1, y: 0, transition: { duration: 0 } },
  exit: { opacity: 0, pointerEvents: 'none', transition: { duration: 0 } },
}

function getPointerStyle(
  side: ReplayBubblePointerSide,
  offsetPct: number,
  borderColor: string,
): CSSProperties {
  if (side === 'top') {
    return {
      top: -5,
      left: `${offsetPct}%`,
      transform: 'translateX(-50%) rotate(45deg)',
      borderTopColor: borderColor,
      borderLeftColor: borderColor,
      borderTopWidth: 1,
      borderLeftWidth: 1,
      borderRightWidth: 0,
      borderBottomWidth: 0,
    }
  }
  if (side === 'bottom') {
    return {
      bottom: -5,
      left: `${offsetPct}%`,
      transform: 'translateX(-50%) rotate(45deg)',
      borderBottomColor: borderColor,
      borderRightColor: borderColor,
      borderBottomWidth: 1,
      borderRightWidth: 1,
      borderTopWidth: 0,
      borderLeftWidth: 0,
    }
  }
  if (side === 'left') {
    return {
      left: -5,
      top: `${offsetPct}%`,
      transform: 'translateY(-50%) rotate(45deg)',
      borderLeftColor: borderColor,
      borderBottomColor: borderColor,
      borderLeftWidth: 1,
      borderBottomWidth: 1,
      borderTopWidth: 0,
      borderRightWidth: 0,
    }
  }
  return {
    right: -5,
    top: `${offsetPct}%`,
    transform: 'translateY(-50%) rotate(45deg)',
    borderRightColor: borderColor,
    borderTopColor: borderColor,
    borderRightWidth: 1,
    borderTopWidth: 1,
    borderLeftWidth: 0,
    borderBottomWidth: 0,
  }
}

function isFineHoverDevice(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(hover: hover) and (pointer: fine)').matches
}

export interface ReplayTableBubbleProps {
  match: Match
  timeline: ReplayTimeline
  frame: ReplayFrame
  segmentKind: ReplayVideoSegment['kind']
  direction: 1 | -1
  perspective: ReplayPerspective
  displayPlayers: readonly EffectivePlayer[]
  playing: boolean
  motionScale: number
  onHoldChange: (held: boolean) => void
  onOpenLightboxImage: (img: EventImageAttachment) => void
}

export function ReplayTableBubble({
  match,
  timeline,
  frame,
  segmentKind,
  direction,
  perspective,
  displayPlayers,
  playing,
  motionScale,
  onHoldChange,
  onOpenLightboxImage,
}: ReplayTableBubbleProps) {
  const { locale, t } = useLocale()
  const motionOn = useMotionEnabled()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [tableSize, setTableSize] = useState(540)
  const [hovered, setHovered] = useState(false)

  useEffect(() => {
    const el = containerRef.current
    if (!el) return
    const updateSize = () => {
      const next = Math.round(el.getBoundingClientRect().width)
      if (next > 0) {
        setTableSize((prev) => (Math.abs(prev - next) >= 1 ? next : prev))
      }
    }
    updateSize()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(updateSize)
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const layout = useMemo(
    () =>
      resolveReplayBubbleLayout({
        frame,
        segmentKind,
        players: displayPlayers,
        roles: match.script.roles,
      }),
    [frame, segmentKind, displayPlayers, match.script.roles],
  )

  const outcomeBadge = useMemo(
    () => resolveMatchStatusBadge(match, locale),
    [match, locale],
  )

  const isVisible = layout.mode !== 'none'

  useEffect(() => {
    onHoldChange(isVisible && hovered)
  }, [isVisible, hovered, onHoldChange])

  useEffect(() => {
    return () => {
      onHoldChange(false)
    }
  }, [onHoldChange])

  const dxPx = Math.round(layout.offsetXRatio * tableSize)
  const dyPx = Math.round(layout.offsetYRatio * tableSize)
  const maxWidthPx = Math.max(180, Math.round(layout.maxWidthRatio * tableSize))

  const phaseAccent =
    frame.phase?.kind === 'night'
      ? '#35536B'
      : frame.phase?.kind === 'day'
        ? '#9C7A3C'
        : '#8E3B36'

  const outcomeToneColor =
    timeline.outcome?.winner === 'good'
      ? '#35536B'
      : timeline.outcome?.winner === 'evil'
        ? '#8E3B36'
        : '#9C7A3C'

  const contentKey =
    segmentKind === 'ending'
      ? `ending-${frame.stepIndex}`
      : `step-${frame.stepIndex}`

  const contentCustom: BubbleContentMotionCustom = {
    dir: direction,
    scale: motionScale,
  }

  const positionTransition = motionOn
    ? {
        x: {
          type: 'spring' as const,
          stiffness: Math.round(320 / motionScale),
          damping: Math.round(30 / Math.sqrt(motionScale)),
          mass: 1,
        },
        y: {
          type: 'spring' as const,
          stiffness: Math.round(320 / motionScale),
          damping: Math.round(30 / Math.sqrt(motionScale)),
          mass: 1,
        },
        opacity: {
          duration: Math.max(0.11, 0.18 * motionScale),
          ease: MOTION_EASE,
        },
        scale: {
          duration: Math.max(0.11, 0.18 * motionScale),
          ease: MOTION_EASE,
        },
      }
    : { duration: 0 }

  return (
    <div
      ref={containerRef}
      className="pointer-events-none absolute inset-0 flex items-center justify-center p-2"
    >
      <AnimatePresence initial={false}>
        {isVisible ? (
          <motion.div
            key="replay-table-bubble-shell"
            initial={motionOn ? { opacity: 0, scale: 0.95, x: dxPx, y: dyPx } : false}
            animate={{ opacity: 1, scale: 1, x: dxPx, y: dyPx }}
            exit={
              motionOn
                ? {
                    opacity: 0,
                    scale: 0.96,
                    pointerEvents: 'none',
                    transition: motionExitTransition(true, Math.max(0.08, 0.13 * motionScale)),
                  }
                : { opacity: 0, pointerEvents: 'none', transition: { duration: 0 } }
            }
            transition={positionTransition}
            style={{ maxWidth: maxWidthPx, width: 'max-content' }}
            className="pointer-events-auto relative"
            onPointerEnter={() => {
              if (isFineHoverDevice()) setHovered(true)
            }}
            onPointerLeave={() => {
              setHovered(false)
            }}
          >
            <div
              data-testid="replay-subtitle-card"
              data-bubble-mode={layout.mode}
              data-anchor-player-id={layout.anchorPlayerId ?? ''}
              style={{
                borderLeftColor:
                  segmentKind === 'ending' ? outcomeToneColor : phaseAccent,
              }}
              className={`relative rounded-[2px] border border-[var(--line-ornament)] bg-[var(--bg-elevated)]/96 shadow-[0_6px_18px_-8px_rgb(43_36_29_/_0.24)] ${
                segmentKind === 'ending'
                  ? 'border-l-[3px] px-4 py-3'
                  : 'border-l-[3px] px-3 py-2.5'
              }`}
            >
              {layout.pointerSide ? (
                <span
                  aria-hidden="true"
                  data-testid="replay-bubble-pointer"
                  data-pointer-side={layout.pointerSide}
                  style={getPointerStyle(
                    layout.pointerSide,
                    layout.pointerOffsetPct,
                    layout.pointerSide === 'left'
                      ? phaseAccent
                      : 'var(--line-ornament)',
                  )}
                  className="pointer-events-none absolute size-2.5 border-solid bg-[var(--bg-elevated)]"
                />
              ) : null}

              <div className="relative overflow-hidden">
                <AnimatePresence
                  mode="popLayout"
                  initial={false}
                  custom={contentCustom}
                >
                  <motion.div
                    key={contentKey}
                    custom={contentCustom}
                    variants={
                      motionOn
                        ? BUBBLE_CONTENT_VARIANTS
                        : BUBBLE_CONTENT_REDUCED_VARIANTS
                    }
                    initial={motionOn ? 'enter' : false}
                    animate="center"
                    exit="exit"
                    className="flex flex-col gap-1.5"
                  >
                    {segmentKind === 'ending' ? (
                      <div
                        data-testid="replay-subtitle-text"
                        style={{ borderColor: outcomeToneColor }}
                        className="flex flex-col items-center gap-1.5 rounded-[2px] border px-4 py-2 text-center"
                      >
                        <div className="flex items-center gap-1.5 text-[10px] font-medium text-[var(--ink-muted)] tabular-nums">
                          <span>{t('editor:replay.endingSummary')}</span>
                          <span>·</span>
                          <span>#{frame.stepIndex}</span>
                        </div>
                        <span
                          style={{ color: outcomeToneColor }}
                          className="heading-card text-lg font-semibold tracking-wide"
                        >
                          {outcomeBadge.label || t('editor:replay.endingSummary')}
                        </span>
                        <span className="text-[11px] text-[var(--ink-muted)] tabular-nums">
                          {t('editor:replay.endingStats', {
                            players: match.players.length,
                            events: timeline.totalSteps,
                          })}
                        </span>
                      </div>
                    ) : (
                      <>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="rounded-[2px] border border-[var(--brass)]/65 bg-[var(--bg-deep)] px-1.5 py-px font-semibold leading-tight text-[var(--ink)] tabular-nums">
                            {frame.phaseCode}
                          </span>
                          <span className="font-medium text-[var(--ink-muted)]">
                            {frame.stepIndex === 0
                              ? t('editor:replay.openingLabel')
                              : frame.phaseLabel}
                          </span>
                          {hovered && playing ? (
                            <span
                              data-testid="replay-bubble-hold-badge"
                              className="rounded-[2px] border border-[var(--brass)]/55 bg-[var(--bg-panel)] px-1 py-px text-[10px] leading-tight text-[var(--brass)]"
                            >
                              {t('editor:replay.bubbleHoverPaused')}
                            </span>
                          ) : null}
                          <span className="ml-auto text-[10px] text-[var(--ink-muted)] tabular-nums">
                            #{frame.stepIndex}
                          </span>
                        </div>

                        <div
                          data-testid="replay-subtitle-text"
                          className="max-h-[12.5rem] overflow-y-auto pr-0.5 text-[13px] leading-relaxed text-[var(--ink)] sm:text-[14px]"
                        >
                          {frame.event?.text ? (
                            <EventLogText
                              text={frame.event.text}
                              roles={match.script.roles}
                              players={frame.playersBefore}
                              playerStatuses={frame.statusesBefore}
                              customStatusColors={timeline.customStatusColors}
                              maskPlayerRoles={perspective === 'blind'}
                              iconSize={16}
                            />
                          ) : (
                            <span className="text-[var(--ink-muted)]">—</span>
                          )}

                          {frame.event?.images && frame.event.images.length > 0 ? (
                            <div className="mt-1.5 flex flex-wrap gap-1.5">
                              {frame.event.images.map((img, idx) => (
                                <button
                                  key={img.id}
                                  type="button"
                                  onClick={() => onOpenLightboxImage(img)}
                                  className="overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] transition-opacity hover:opacity-85"
                                >
                                  <img
                                    src={img.dataUrl}
                                    alt={
                                      img.caption ||
                                      t('editor:imagePicker.alt', { index: idx + 1 })
                                    }
                                    className="h-11 w-11 object-cover"
                                  />
                                </button>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      </>
                    )}
                  </motion.div>
                </AnimatePresence>
              </div>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
