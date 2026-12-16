import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion, type Variants } from 'motion/react'
import type { EventImageAttachment, Match } from '@/domain'
import type { PlayerStatusSyncResult } from '@/lib/playerStatusSync'
import {
  maskPlayersForBlindReplay,
  type ReplayFrame,
  type ReplayPerspective,
  type ReplaySpeed,
  type ReplayTimeline,
  type ReplayVideoSegment,
} from '@/lib/replayPlayback'
import { localizeRoleDef } from '@/lib/roleLocalization'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { FACTION_COLOR } from '../../lib/factionColor'
import { resolveMatchStatusBadge } from '../../lib/matchStatusBadge'
import { MOTION_EASE, MOTION_EASE_IN } from '../../lib/motionPrefs'
import { EventLogText } from '../EventLogText'
import { RoleIcon } from '../RoleIcon'
import { SeatingCircle } from '../SeatingCircle'
import { GrimoireDialogSurface } from '../motion/GrimoireDialog'

interface SubtitleMotionCustom {
  dir: 1 | -1
  scale: number
}

const SUBTITLE_VARIANTS: Variants = {
  enter: ({ dir, scale }: SubtitleMotionCustom) => ({
    opacity: 0,
    y: dir * Math.round(8 * scale),
  }),
  center: ({ scale }: SubtitleMotionCustom) => ({
    opacity: 1,
    y: 0,
    transition: {
      duration: Math.max(0.1, 0.22 * scale),
      ease: MOTION_EASE,
    },
  }),
  exit: ({ dir, scale }: SubtitleMotionCustom) => ({
    opacity: 0,
    y: dir * -Math.round(6 * scale),
    transition: {
      duration: Math.max(0.075, 0.16 * scale),
      ease: MOTION_EASE_IN,
    },
  }),
}

const SUBTITLE_REDUCED_VARIANTS: Variants = {
  enter: { opacity: 1, y: 0 },
  center: { opacity: 1, y: 0, transition: { duration: 0 } },
  exit: { opacity: 0, transition: { duration: 0 } },
}

export interface ReplayStageCardProps {
  match: Match
  timeline: ReplayTimeline
  frame: ReplayFrame
  segmentKind: ReplayVideoSegment['kind']
  direction: 1 | -1
  speed: ReplaySpeed
  perspective: ReplayPerspective
}

export function ReplayStageCard({
  match,
  timeline,
  frame,
  segmentKind,
  direction,
  speed,
  perspective,
}: ReplayStageCardProps) {
  const { locale, t } = useLocale()
  const motionOn = useMotionEnabled()
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | undefined>()
  const [dismissedBannerKey, setDismissedBannerKey] = useState<string | null>(null)
  const [lightboxImage, setLightboxImage] =
    useState<EventImageAttachment | null>(null)

  useEffect(() => {
    if (!lightboxImage) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        setLightboxImage(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [lightboxImage])

  const displayPlayers = useMemo(
    () =>
      perspective === 'blind'
        ? maskPlayersForBlindReplay(frame.playersAfter)
        : frame.playersAfter,
    [frame.playersAfter, perspective],
  )

  const stageStatusSync = useMemo<PlayerStatusSyncResult>(
    () => ({
      byPlayerId: frame.statusesAfter,
      statusBeforeEvent: new Map(),
      customStatusColors: timeline.customStatusColors,
      logLastEventByKey: new Map(),
      logActiveByKey: new Map(),
    }),
    [frame.statusesAfter, timeline.customStatusColors],
  )

  const bluffRoles = useMemo(() => {
    if (perspective !== 'omniscient' || timeline.demonBluffRoleIds.length === 0) {
      return []
    }
    const byId = new Map(match.script.roles.map((r) => [r.id, r]))
    return timeline.demonBluffRoleIds
      .map((id) => byId.get(id))
      .filter((r): r is NonNullable<typeof r> => Boolean(r))
      .map((r) => localizeRoleDef(r, locale))
  }, [locale, match.script.roles, perspective, timeline.demonBluffRoleIds])

  const candidatePhaseBanner = useMemo(() => {
    if (
      !frame.phase ||
      (segmentKind !== 'phase-cut' &&
        !(segmentKind === 'step' && frame.isPhaseTransition))
    ) {
      return null
    }
    return {
      key: `${frame.phase.id}-${frame.stepIndex}`,
      code: frame.phaseCode,
      label: frame.phaseLabel,
      kind: frame.phase.kind,
    }
  }, [segmentKind, frame.isPhaseTransition, frame.phase, frame.stepIndex, frame.phaseCode, frame.phaseLabel])

  useEffect(() => {
    if (!candidatePhaseBanner) {
      const clearTimer = window.setTimeout(() => setDismissedBannerKey(null), 0)
      return () => window.clearTimeout(clearTimer)
    }
    if (segmentKind !== 'step') return
    const flashMs = Math.max(280, Math.min(680, Math.round(620 / speed)))
    const hideTimer = window.setTimeout(() => {
      setDismissedBannerKey(candidatePhaseBanner.key)
    }, flashMs)
    return () => window.clearTimeout(hideTimer)
  }, [candidatePhaseBanner, segmentKind, speed])

  const replayPhaseBanner =
    segmentKind === 'phase-cut'
      ? candidatePhaseBanner
      : candidatePhaseBanner && candidatePhaseBanner.key !== dismissedBannerKey
        ? candidatePhaseBanner
        : null

  const motionScale = Math.max(0.38, Math.min(1, 1 / Math.pow(speed, 0.72)))
  const subtitleCustom: SubtitleMotionCustom = {
    dir: direction,
    scale: motionScale,
  }

  const outcomeBadge = useMemo(
    () => resolveMatchStatusBadge(match, locale),
    [match, locale],
  )

  const subtitleKey =
    segmentKind === 'ending'
      ? `ending-${frame.stepIndex}`
      : `step-${frame.stepIndex}`

  return (
    <div data-testid="replay-stage-card" className="flex flex-col gap-3">
      <SeatingCircle
        match={match}
        effectivePlayers={displayPlayers}
        statusSync={stageStatusSync}
        selectedPlayerId={selectedPlayerId}
        onSelectPlayer={(pid) =>
          setSelectedPlayerId((prev) => (prev === pid ? undefined : pid))
        }
        narrativeArcs={segmentKind === 'phase-cut' ? null : frame.narrativeArcs}
        replayPhaseBanner={replayPhaseBanner}
        replayMotionScale={motionScale}
      />

      {/* Omniscient readonly Demon Bluffs strip */}
      {bluffRoles.length > 0 ? (
        <div
          data-testid="replay-demon-bluffs"
          className="grimoire-sheet flex flex-wrap items-center gap-2.5 px-3 py-2 text-xs"
        >
          <span className="font-medium text-[var(--ink-muted)]">
            {t('editor:bluffs.readonlyLabel')}
          </span>
          <div className="flex flex-wrap items-center gap-2">
            {bluffRoles.map((role) => (
              <span
                key={role.id}
                className="inline-flex items-center gap-1.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-0.5"
              >
                <RoleIcon role={role} size={18} />
                <span
                  className="font-medium"
                  style={{ color: FACTION_COLOR[role.faction] }}
                >
                  {role.name}
                </span>
              </span>
            ))}
          </div>
        </div>
      ) : null}

      {/* Synchronized active subtitle card (fixed min-height + directional popLayout glide) */}
      <div
        data-testid="replay-subtitle-card"
        className="grimoire-sheet relative min-h-[88px] overflow-hidden border-l-[3px] border-l-[var(--brass)] p-3.5"
      >
        <AnimatePresence mode="popLayout" initial={false} custom={subtitleCustom}>
          <motion.div
            key={subtitleKey}
            custom={subtitleCustom}
            variants={motionOn ? SUBTITLE_VARIANTS : SUBTITLE_REDUCED_VARIANTS}
            initial={motionOn ? 'enter' : false}
            animate="center"
            exit="exit"
            className="flex flex-col gap-2"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-[2px] border border-[var(--brass)]/65 bg-[var(--bg-deep)] px-1.5 py-0.5 font-semibold text-[var(--ink)] tabular-nums">
                {frame.phaseCode}
              </span>
              <span className="font-medium text-[var(--ink-muted)]">
                {segmentKind === 'ending'
                  ? t('editor:replay.endingSummary')
                  : frame.stepIndex === 0
                    ? t('editor:replay.openingLabel')
                    : frame.phaseLabel}
              </span>
              <span className="ml-auto text-[11px] text-[var(--ink-muted)] tabular-nums">
                #{frame.stepIndex}
              </span>
            </div>

            {segmentKind === 'ending' ? (
              <div
                data-testid="replay-subtitle-text"
                className="flex flex-wrap items-center gap-2.5 text-sm text-[var(--ink)]"
              >
                <span className="rounded-[2px] border border-[var(--brass)] bg-[var(--bg-elevated)] px-2.5 py-0.5 font-semibold">
                  {outcomeBadge.label || t('editor:replay.endingSummary')}
                </span>
                <span className="text-xs text-[var(--ink-muted)] tabular-nums">
                  {t('editor:replay.endingStats', {
                    players: match.players.length,
                    events: timeline.totalSteps,
                  })}
                </span>
              </div>
            ) : frame.event ? (
              <>
                <div
                  data-testid="replay-subtitle-text"
                  className="text-sm leading-relaxed text-[var(--ink)] sm:text-[15px]"
                >
                  {frame.event.text ? (
                    <EventLogText
                      text={frame.event.text}
                      roles={match.script.roles}
                      players={frame.playersBefore}
                      playerStatuses={frame.statusesBefore}
                      customStatusColors={timeline.customStatusColors}
                      maskPlayerRoles={perspective === 'blind'}
                      iconSize={17}
                    />
                  ) : (
                    <span className="text-[var(--ink-muted)]">—</span>
                  )}
                </div>

                {frame.event.images && frame.event.images.length > 0 ? (
                  <div className="flex flex-wrap gap-2 pt-1">
                    {frame.event.images.map((img, idx) => (
                      <button
                        key={img.id}
                        type="button"
                        onClick={() => setLightboxImage(img)}
                        className="overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] transition-opacity hover:opacity-85"
                      >
                        <img
                          src={img.dataUrl}
                          alt={
                            img.caption ||
                            t('editor:imagePicker.alt', { index: idx + 1 })
                          }
                          className="h-12 w-12 object-cover"
                        />
                      </button>
                    ))}
                  </div>
                ) : null}
              </>
            ) : (
              <p
                data-testid="replay-subtitle-text"
                className="text-sm text-[var(--ink)]"
              >
                {t('editor:replay.openingSummary', {
                  count: match.players.length,
                })}
              </p>
            )}
          </motion.div>
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {lightboxImage ? (
          <GrimoireDialogSurface
            key="replay-lightbox"
            variant="lightbox"
            zIndexClass="z-50"
            barePanel
            onBackdropClick={() => setLightboxImage(null)}
            onPanelKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                setLightboxImage(null)
              }
            }}
          >
            <img
              src={lightboxImage.dataUrl}
              alt={lightboxImage.caption ?? ''}
              className="max-h-[84vh] max-w-[90vw] rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] object-contain shadow-lg"
            />
          </GrimoireDialogSurface>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
