import { useEffect, useMemo, useState } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import type { EventImageAttachment, Match } from '@/domain'
import type { PlayerStatusSyncResult } from '@/lib/playerStatusSync'
import {
  maskPlayersForBlindReplay,
  type ReplayFrame,
  type ReplayPerspective,
  type ReplayTimeline,
} from '@/lib/replayPlayback'
import { localizeRoleDef } from '@/lib/roleLocalization'
import { useLocale } from '../../hooks/useLocale'
import { useMotionEnabled } from '../../hooks/useMotionLevel'
import { FACTION_COLOR } from '../../lib/factionColor'
import { motionExitTransition, motionTransition } from '../../lib/motionPrefs'
import { EventLogText } from '../EventLogText'
import { RoleIcon } from '../RoleIcon'
import { SeatingCircle } from '../SeatingCircle'
import { GrimoireDialogSurface } from '../motion/GrimoireDialog'

export interface ReplayStageCardProps {
  match: Match
  timeline: ReplayTimeline
  frame: ReplayFrame
  perspective: ReplayPerspective
}

export function ReplayStageCard({
  match,
  timeline,
  frame,
  perspective,
}: ReplayStageCardProps) {
  const { locale, t } = useLocale()
  const motionOn = useMotionEnabled()
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | undefined>()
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

  return (
    <div className="flex flex-col gap-3">
      <SeatingCircle
        match={match}
        effectivePlayers={displayPlayers}
        statusSync={stageStatusSync}
        selectedPlayerId={selectedPlayerId}
        onSelectPlayer={(pid) =>
          setSelectedPlayerId((prev) => (prev === pid ? undefined : pid))
        }
        narrativeArcs={frame.narrativeArcs}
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
                className="inline-flex items-center gap-1.5 rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-2 py-0.5"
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

      {/* Synchronized active subtitle card (fixed min-height + popLayout GPU fade) */}
      <div
        data-testid="replay-subtitle-card"
        className="grimoire-sheet relative min-h-[88px] overflow-hidden border-l-[3px] border-l-[var(--brass)] p-3.5"
      >
        <AnimatePresence mode="popLayout" initial={false}>
          <motion.div
            key={frame.stepIndex}
            initial={motionOn ? { opacity: 0, y: 6 } : false}
            animate={{ opacity: 1, y: 0 }}
            exit={
              motionOn
                ? {
                    opacity: 0,
                    y: -4,
                    transition: motionExitTransition(true, 0.13),
                  }
                : { opacity: 0 }
            }
            transition={motionTransition(motionOn, 0.18)}
            className="flex flex-col gap-2"
          >
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded border border-[var(--brass)]/65 bg-[var(--bg-deep)] px-1.5 py-0.5 font-semibold text-[var(--ink)] tabular-nums">
                {frame.phaseCode}
              </span>
              <span className="font-medium text-[var(--ink-muted)]">
                {frame.stepIndex === 0
                  ? t('editor:replay.openingLabel')
                  : frame.phaseLabel}
              </span>
              <span className="ml-auto text-[11px] text-[var(--ink-muted)] tabular-nums">
                #{frame.stepIndex}
              </span>
            </div>

            {frame.event ? (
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
                        className="overflow-hidden rounded border border-[var(--line)] bg-[var(--bg-deep)] transition-opacity hover:opacity-85"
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
              className="max-h-[84vh] max-w-[90vw] rounded border border-[var(--line)] bg-[var(--bg-panel)] object-contain shadow-lg"
            />
          </GrimoireDialogSurface>
        ) : null}
      </AnimatePresence>
    </div>
  )
}
