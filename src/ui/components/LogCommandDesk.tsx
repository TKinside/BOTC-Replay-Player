import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { AnimatePresence, motion } from 'motion/react'
import { formatPhaseLabel, type Match, type Phase } from '@/domain'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import { localizeRoleName } from '@/lib/roleLocalization'
import { useLocale } from '../hooks/useLocale'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import type { NominationSessionRecord } from '../lib/fieldStatsReport'
import { formatShortcutLabel, LOG_SHORTCUT_META, type LogShortcutMap } from '../lib/logShortcuts'
import {
  computeMajorityVotes,
  resolvePhaseAccentTone,
  type PhaseAccentTone,
} from '../lib/logToolbarUtils'
import {
  MOTION_DURATION,
  MOTION_EASE,
  MOTION_SPRINGS,
  motionExitTransition,
  motionSpring,
  motionTransition,
} from '../lib/motionPrefs'
import type { NightGuidedProgress } from '../lib/nightGuidedFlow'

interface LogCommandDeskProps {
  match: Match
  selectedPhase?: Phase
  effectiveSelectedPhaseId?: string
  targetPhaseId?: string
  onSelectPhase: (phaseId: string) => void
  onAdvancePhase: () => void
  alivePlayerCount: number
  totalPlayerCount: number
  nightProgress?: NightGuidedProgress | null
  onOpenNightNext: (
    playerId: string,
    slot?: { slotKey: string; roleId: string },
  ) => void
  onSkipNightNext: () => void
  onOpenQuickFieldStats: (
    optionId: 'last-night-death-revive' | 'today-votes' | 'faction-summary',
  ) => void
  onOpenQuickAnnounceWinner: () => void
  onOpenShorthand: () => void
  onOpenComposer: (mode: 'record' | 'custom' | 'image') => void
  onOpenPrivateChat: () => void
  canUndo: boolean
  latestUndoPreview?: string
  onUndoLatest: () => void
  canToggleExpandAll: boolean
  allPhasesExpanded: boolean
  onToggleExpandAll: () => void
  filterOpen: boolean
  onToggleFilterOpen: () => void
  filterQuery: string
  onChangeFilterQuery: (q: string) => void
  filterPlayerId: string | null
  onChangeFilterPlayerId: (id: string | null) => void
  filteredMatchCount: number
  totalEventCount: number
  sortedPlayers: readonly EffectivePlayer[]
  shortcuts: LogShortcutMap
  enableQuickPickDigits: boolean
  isMac: boolean
  shortcutHelpOpen: boolean
  onToggleShortcutHelp: () => void
  openNominationSessions?: readonly NominationSessionRecord[]
  onNominationSpeech?: (
    session: NominationSessionRecord,
    speaker: 'nominator' | 'nominee',
  ) => void
  onNominationDialogue?: (session: NominationSessionRecord) => void
  onNominationVote?: (session: NominationSessionRecord) => void
}

function PhaseStepperIconGlyph({ tone }: { tone: PhaseAccentTone }) {
  if (tone === 'night') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="size-3.5 shrink-0 text-[var(--crystal)]"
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
  if (tone === 'day') {
    return (
      <svg
        aria-hidden="true"
        viewBox="0 0 16 16"
        className="size-3.5 shrink-0 text-[var(--brass)]"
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
      className="size-3.5 shrink-0 text-[var(--ink-muted)]"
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

function PhaseStepperIcon({
  tone,
  motionOn,
}: {
  tone: PhaseAccentTone
  motionOn: boolean
}) {
  if (!motionOn) {
    return (
      <span className="relative inline-flex size-4 shrink-0 items-center justify-center">
        <PhaseStepperIconGlyph tone={tone} />
      </span>
    )
  }
  const tilt = tone === 'night' ? -24 : 24
  return (
    <span className="relative inline-flex size-4 shrink-0 items-center justify-center">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={tone}
          initial={{ opacity: 0, rotate: tilt, scale: 0.85 }}
          animate={{ opacity: 1, rotate: 0, scale: 1 }}
          exit={{
            opacity: 0,
            rotate: -tilt,
            scale: 0.85,
            transition: motionExitTransition(motionOn, 0.13),
          }}
          transition={{ duration: 0.18, ease: MOTION_EASE }}
          className="inline-flex items-center justify-center"
        >
          <PhaseStepperIconGlyph tone={tone} />
        </motion.span>
      </AnimatePresence>
    </span>
  )
}

function RollingMetric({
  value,
  motionOn,
  className = '',
}: {
  value: number
  motionOn: boolean
  className?: string
}) {
  if (!motionOn) {
    return <span className={`tabular-nums ${className}`}>{value}</span>
  }
  return (
    <span className={`inline-flex overflow-hidden align-bottom tabular-nums ${className}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={value}
          initial={{ y: 8, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -8, opacity: 0 }}
          transition={{ duration: 0.18, ease: MOTION_EASE }}
          className="inline-block"
        >
          {value}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}

/**
 * Unslopped Two-Tier Storyteller Command Desk for desktop `编写日志`.
 * Tier 1: Phase stepper, live telemetry, contextual phase quick presets & Advance button.
 * Tier 2: Uniform 32px writing actions (速记/记录/私聊/自定义/图片) + persistent utility icons
 *         (Undo / Filter Search / Expand-Collapse All / Shortcuts).
 */
export function LogCommandDesk({
  match,
  selectedPhase,
  effectiveSelectedPhaseId,
  targetPhaseId,
  onSelectPhase,
  onAdvancePhase,
  alivePlayerCount,
  totalPlayerCount,
  nightProgress,
  onOpenNightNext,
  onSkipNightNext,
  onOpenQuickFieldStats,
  onOpenQuickAnnounceWinner,
  onOpenShorthand,
  onOpenComposer,
  onOpenPrivateChat,
  canUndo,
  latestUndoPreview,
  onUndoLatest,
  canToggleExpandAll,
  allPhasesExpanded,
  onToggleExpandAll,
  filterOpen,
  onToggleFilterOpen,
  filterQuery,
  onChangeFilterQuery,
  filterPlayerId,
  onChangeFilterPlayerId,
  filteredMatchCount,
  totalEventCount,
  sortedPlayers,
  shortcuts,
  enableQuickPickDigits,
  isMac,
  shortcutHelpOpen,
  onToggleShortcutHelp,
  openNominationSessions,
  onNominationSpeech,
  onNominationDialogue,
  onNominationVote,
}: LogCommandDeskProps) {
  const { locale, t } = useLocale(['composer', 'settings'])
  const motionOn = useMotionEnabled()
  const tone = resolvePhaseAccentTone(selectedPhase?.kind)
  const majorityVotes = computeMajorityVotes(alivePlayerCount)
  const [selectedNominationSessionId, setSelectedNominationSessionId] =
    useState<string | null>(null)

  const activeNominationSession = useMemo(() => {
    if (!openNominationSessions || openNominationSessions.length === 0) {
      return null
    }
    if (selectedNominationSessionId) {
      const matched = openNominationSessions.find(
        (s) => s.id === selectedNominationSessionId,
      )
      if (matched) return matched
    }
    return openNominationSessions[openNominationSessions.length - 1] ?? null
  }, [openNominationSessions, selectedNominationSessionId])

  const formatNominationPlayer = (playerId?: string): string => {
    if (!playerId) return t('playerSteps.playerFallback')
    const player = sortedPlayers.find((p) => p.id === playerId)
    if (!player) return t('playerSteps.playerFallback')
    return match.settings.showSeatNumbers
      ? `${player.seatIndex + 1}.${player.name}`
      : player.name
  }

  const formatNominationTarget = (session: NominationSessionRecord): string =>
    session.targetStoryteller
      ? t('playerSteps.storytellerTarget')
      : formatNominationPlayer(session.targetId)

  const currentPhaseIndex = useMemo(
    () => match.phases.findIndex((p) => p.id === effectiveSelectedPhaseId),
    [match.phases, effectiveSelectedPhaseId],
  )
  const canStepPrev = currentPhaseIndex > 0
  const canStepNext =
    currentPhaseIndex >= 0 && currentPhaseIndex < match.phases.length - 1

  const nightTotal = nightProgress?.totalAliveCount ?? 0
  const nightLogged = nightProgress?.loggedCount ?? 0
  const nightRatio = nightTotal > 0 ? Math.min(1, nightLogged / nightTotal) : 0
  const hasActiveFilter = Boolean(filterQuery.trim() || filterPlayerId)

  const ribbonColorClass =
    tone === 'night'
      ? 'bg-[var(--crystal)]/85'
      : tone === 'day'
        ? 'bg-[#b87d3b]/85'
        : 'bg-[var(--brass)]/75'

  return (
    <div
      data-testid="log-composer-toolbar"
      className="mb-0 hidden flex-col lg:sticky lg:top-[var(--editor-sticky-top,4.125rem)] lg:z-20 lg:flex lg:bg-[var(--bg-desk)] lg:pb-3 xl:bg-[color-mix(in_srgb,var(--bg-panel)_35%,var(--bg-desk))]"
    >
      <div className="grimoire-sheet relative overflow-visible">
        {/* Top 2px contextual day/night/setup ribbon */}
        <div
          aria-hidden="true"
          className="h-[2px] w-full overflow-hidden rounded-t-[1px]"
        >
          <div
            className={`size-full transition-colors duration-200 ${ribbonColorClass}`}
          />
        </div>

        {/* Tier 1: Phase Stepper, Telemetry, Contextual Presets, Primary Advance */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            {/* Phase stepper */}
            <div className="inline-flex h-8 shrink-0 items-center rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/85">
              <button
                type="button"
                data-testid="toolbar-phase-prev"
                aria-label={t('desk.prevPhaseAria')}
                title={t('desk.prevPhaseAria')}
                disabled={!canStepPrev}
                onClick={() => {
                  if (canStepPrev) {
                    onSelectPhase(match.phases[currentPhaseIndex - 1]!.id)
                  }
                }}
                className="inline-flex h-8 w-7 items-center justify-center border-r border-[var(--line)]/70 text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)] disabled:opacity-35 disabled:cursor-not-allowed"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  className="size-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M10 3.5 5.5 8 10 12.5" />
                </svg>
              </button>

              <label className="relative flex h-8 items-center gap-1.5 pl-2 pr-1">
                <PhaseStepperIcon tone={tone} motionOn={motionOn} />
                <select
                  aria-label={t('desk.phaseSelectAria')}
                  value={effectiveSelectedPhaseId ?? ''}
                  onChange={(e) => onSelectPhase(e.target.value)}
                  className="h-7 cursor-pointer bg-transparent pr-1 text-xs font-semibold text-[var(--ink)] focus:outline-none"
                >
                  {match.phases.map((p) => (
                    <option key={p.id} value={p.id}>
                      {formatPhaseLabel(p.kind, p.index, locale)}
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                data-testid="toolbar-phase-next"
                aria-label={t('desk.nextPhaseAria')}
                title={t('desk.nextPhaseAria')}
                disabled={!canStepNext}
                onClick={() => {
                  if (canStepNext) {
                    onSelectPhase(match.phases[currentPhaseIndex + 1]!.id)
                  }
                }}
                className="inline-flex h-8 w-7 items-center justify-center border-l border-[var(--line)]/70 text-[var(--ink-muted)] transition-colors hover:text-[var(--ink)] disabled:opacity-35 disabled:cursor-not-allowed"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 16 16"
                  className="size-3.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M6 3.5 10.5 8 6 12.5" />
                </svg>
              </button>
            </div>

            {/* Live telemetry */}
            <div
              data-testid="toolbar-telemetry"
              className="flex h-8 shrink-0 items-center gap-2 border-l border-[var(--line)]/80 pl-2.5 text-xs text-[var(--ink-muted)]"
            >
              <span className="inline-flex items-center gap-1">
                <span>{t('desk.aliveStat')}</span>
                <RollingMetric
                  value={alivePlayerCount}
                  motionOn={motionOn}
                  className="font-semibold text-[var(--ink)]"
                />
                <span className="tabular-nums">/{totalPlayerCount}</span>
              </span>

              {selectedPhase?.kind === 'night' && nightProgress ? (
                <span className="inline-flex items-center gap-1.5 border-l border-[var(--line)]/70 pl-2">
                  <span>{t('desk.nightOrderStat')}</span>
                  <RollingMetric
                    value={nightLogged}
                    motionOn={motionOn}
                    className="font-semibold text-[var(--ink)]"
                  />
                  <span className="tabular-nums">/{nightTotal}</span>
                  {nightTotal > 0 && (
                    <span
                      aria-hidden="true"
                      className="inline-flex h-1.5 w-12 overflow-hidden rounded-full bg-[var(--line)]/60"
                    >
                      <motion.span
                        className={`h-full w-full origin-left rounded-full ${
                          nightProgress.nightKind === 'first'
                            ? 'bg-[var(--accent)]'
                            : 'bg-[var(--crystal)]'
                        }`}
                        initial={false}
                        animate={{ scaleX: nightRatio }}
                        transition={motionTransition(
                          motionOn,
                          MOTION_DURATION.enter,
                        )}
                      />
                    </span>
                  )}
                </span>
              ) : (
                alivePlayerCount > 0 && (
                  <span className="inline-flex items-center gap-1 border-l border-[var(--line)]/70 pl-2">
                    <span>{t('desk.majorityStat')}</span>
                    <RollingMetric
                      value={majorityVotes}
                      motionOn={motionOn}
                      className="font-semibold text-[var(--ink)]"
                    />
                    <span>{t('desk.votesUnit')}</span>
                  </span>
                )
              )}
            </div>

            {/* Phase contextual presets (in-place crisp swap without mode="wait" gap) */}
            <motion.div
              key={selectedPhase?.kind ?? 'none'}
              initial={motionOn ? { opacity: 0, y: 2 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={motionTransition(motionOn, 0.16)}
              className="flex flex-wrap items-center gap-1 border-l border-[var(--line)]/80 pl-2"
            >
              {selectedPhase?.kind === 'setup' && targetPhaseId && (
                <button
                  type="button"
                  data-testid="quick-faction-summary-btn"
                  onClick={() => onOpenQuickFieldStats('faction-summary')}
                  className="inline-flex h-8 items-center rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-elevated)] px-2.5 text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--brass)] hover:bg-[var(--bg-panel)]"
                >
                  {t('desk.factionSummary')}
                </button>
              )}

              {selectedPhase?.kind === 'day' && targetPhaseId && (
                <>
                  <button
                    type="button"
                    data-testid="quick-last-night-btn"
                    onClick={() =>
                      onOpenQuickFieldStats('last-night-death-revive')
                    }
                    className="inline-flex h-8 items-center rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-elevated)] px-2.5 text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--brass)] hover:bg-[var(--bg-panel)]"
                  >
                    {t('desk.lastNight')}
                  </button>
                  <button
                    type="button"
                    data-testid="quick-today-votes-btn"
                    onClick={() => onOpenQuickFieldStats('today-votes')}
                    className="inline-flex h-8 items-center rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-elevated)] px-2.5 text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--brass)] hover:bg-[var(--bg-panel)]"
                  >
                    {t('desk.todayVotes')}
                  </button>
                  <button
                    type="button"
                    data-testid="quick-announce-winner-btn"
                    onClick={onOpenQuickAnnounceWinner}
                    className="inline-flex h-8 items-center rounded-[2px] border border-[var(--brass)]/50 bg-[var(--bg-elevated)] px-2.5 text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--brass)] hover:bg-[var(--bg-panel)]"
                  >
                    {t('desk.announceWinner')}
                  </button>
                </>
              )}

              {selectedPhase?.kind === 'night' && nightProgress && (
                <>
                  {nightProgress.nextActor ? (
                    <>
                      <button
                        type="button"
                        data-testid="desktop-night-next-btn"
                        onClick={() =>
                          onOpenNightNext(nightProgress.nextActor!.player.id, {
                            slotKey: nightProgress.nextActor!.slotKey,
                            roleId: nightProgress.nextActor!.roleId,
                          })
                        }
                        className="inline-flex h-8 max-w-[13.5rem] items-center gap-1 rounded-[2px] border border-[var(--accent)]/50 bg-[var(--accent)]/[0.08] px-2.5 text-[11px] font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent)]/[0.14]"
                        title={t('desk.nextActorTitle', {
                          seat: nightProgress.nextActor.player.seatIndex + 1,
                          name: nightProgress.nextActor.player.name,
                        })}
                      >
                        <span className="truncate">
                          {nightProgress.nextActor.source === 'gained'
                            ? t('desk.nextActorWithRoleBtn', {
                                seat: nightProgress.nextActor.player.seatIndex + 1,
                                name: nightProgress.nextActor.player.name,
                                role: localizeRoleName(
                                  nightProgress.nextActor.role,
                                  locale,
                                ),
                              })
                            : t('desk.nextActorBtn', {
                                seat: nightProgress.nextActor.player.seatIndex + 1,
                                name: nightProgress.nextActor.player.name,
                              })}
                        </span>
                      </button>
                      <button
                        type="button"
                        data-testid="desktop-night-skip-btn"
                        onClick={onSkipNightNext}
                        title={t('desk.skipTitle')}
                        className="btn-ghost h-8 px-2 text-[11px] font-medium"
                      >
                        {t('desk.skip')}
                      </button>
                    </>
                  ) : nightProgress.allAliveDone ? (
                    <motion.button
                      key="night-done-seal-btn"
                      type="button"
                      data-testid="desktop-night-done-btn"
                      onClick={onAdvancePhase}
                      initial={
                        motionOn ? { opacity: 0, scale: 0.94 } : false
                      }
                      animate={{ opacity: 1, scale: 1 }}
                      transition={motionSpring(motionOn, MOTION_SPRINGS.snappy)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-[2px] border border-[var(--good)]/50 bg-[var(--good)]/10 px-2.5 text-[11px] font-medium text-[var(--good)] transition-colors hover:bg-[var(--good)]/20"
                    >
                      <svg
                        aria-hidden="true"
                        data-testid="night-done-seal"
                        viewBox="0 0 16 16"
                        fill="none"
                        className="size-3.5 shrink-0"
                      >
                        <polygon
                          points="8,1.5 14.5,8 8,14.5 1.5,8"
                          stroke="currentColor"
                          strokeWidth="1.2"
                        />
                        <path
                          d="M5.4 8.1l1.8 1.8 3.6-3.7"
                          stroke="currentColor"
                          strokeWidth="1.35"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      <span>{t('desk.nightDoneAdvance')}</span>
                    </motion.button>
                  ) : null}
                </>
              )}
            </motion.div>
          </div>

          <button
            type="button"
            data-testid="toolbar-advance-phase-btn"
            onClick={onAdvancePhase}
            className="btn-primary relative h-8 shrink-0 px-3 text-xs"
          >
            <span className="relative z-10 inline-flex items-center gap-1">
              <span>{t('desk.nextPhase')}</span>
              {shortcuts.advancePhase && (
                <kbd className="rounded border border-white/30 bg-white/15 px-1 py-0.5 text-[10px] leading-none text-[#fbf8f0]">
                  {formatShortcutLabel(shortcuts.advancePhase, isMac)}
                </kbd>
              )}
            </span>
          </button>
        </div>

        {/* Hairline divider between Tier 1 & Tier 2 */}
        <div aria-hidden="true" className="border-t border-[var(--line)]/65" />

        {/* Tier 2: Writing Actions + Right-Aligned Persistent Utility Controls */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              data-testid="desktop-shorthand-btn"
              disabled={!targetPhaseId}
              onClick={onOpenShorthand}
              className="inline-flex h-8 items-center gap-1.5 rounded-[2px] border border-[var(--brass)]/65 bg-[var(--bg-elevated)] px-2.5 text-xs font-medium text-[var(--ink)] transition-colors hover:border-[var(--brass)] hover:bg-[var(--bg-panel)] disabled:opacity-50"
              title={t('desk.shorthandTitle')}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="size-3.5 text-[var(--brass)]"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M9.2 1.8 4 8.8h4l-1.2 5.4L12 7.2H8l1.2-5.4Z" />
              </svg>
              <span>{t('desk.shorthand')}</span>
              {shortcuts.openShorthand && (
                <kbd className="rounded border border-[var(--line)] bg-[var(--bg-deep)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)]">
                  {formatShortcutLabel(shortcuts.openShorthand, isMac)}
                </kbd>
              )}
            </button>

            <button
              type="button"
              data-testid="desktop-record-btn"
              disabled={!targetPhaseId}
              onClick={() => onOpenComposer('record')}
              className="btn-secondary inline-flex h-8 items-center gap-1.5 px-2.5 text-xs font-medium"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="size-3.5 text-[var(--ink-muted)]"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M8 3.5v9M3.5 8h9" />
              </svg>
              <span>{t('desk.record')}</span>
              {shortcuts.openRecord && (
                <kbd className="rounded border border-[var(--line)] bg-[var(--bg-deep)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)]">
                  {formatShortcutLabel(shortcuts.openRecord, isMac)}
                </kbd>
              )}
            </button>

            <button
              type="button"
              data-testid="desktop-private-chat-btn"
              disabled={!targetPhaseId}
              onClick={onOpenPrivateChat}
              className="btn-secondary inline-flex h-8 items-center gap-1.5 px-2.5 text-xs font-medium"
              title={t('desk.privateChatTitle')}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="size-3.5 text-[var(--ink-muted)]"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M2.2 4.2A1.7 1.7 0 0 1 3.9 2.5h5.2a1.7 1.7 0 0 1 1.7 1.7v3.2a1.7 1.7 0 0 1-1.7 1.7H5.7l-2.3 1.7V9.1A1.7 1.7 0 0 1 2.2 7.4V4.2Z" />
                <path d="M11 6.2h1.4a1.5 1.5 0 0 1 1.5 1.5v2.7a1.5 1.5 0 0 1-1.5 1.5v1.5l-1.9-1.5H7.2" />
              </svg>
              <span>{t('desk.privateChat')}</span>
            </button>

            <button
              type="button"
              disabled={!targetPhaseId}
              onClick={() => onOpenComposer('custom')}
              className="inline-flex h-8 items-center gap-1.5 rounded-[2px] border border-[var(--line)]/75 bg-transparent px-2.5 text-xs font-medium text-[var(--ink-muted)] transition-colors hover:border-[var(--line-ornament)] hover:bg-[var(--bg-deep)]/65 hover:text-[var(--ink)] disabled:opacity-50"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="size-3.5 text-[var(--ink-muted)]"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="m11.4 2.5 2.1 2.1-7.6 7.6-2.8.7.7-2.8 7.6-7.6Z" />
              </svg>
              <span>{t('desk.custom')}</span>
              {shortcuts.openCustom && (
                <kbd className="rounded border border-[var(--line)] bg-[var(--bg-deep)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)]">
                  {formatShortcutLabel(shortcuts.openCustom, isMac)}
                </kbd>
              )}
            </button>

            <button
              type="button"
              disabled={!targetPhaseId}
              onClick={() => onOpenComposer('image')}
              className="inline-flex h-8 items-center gap-1.5 rounded-[2px] border border-[var(--line)]/75 bg-transparent px-2.5 text-xs font-medium text-[var(--ink-muted)] transition-colors hover:border-[var(--line-ornament)] hover:bg-[var(--bg-deep)]/65 hover:text-[var(--ink)] disabled:opacity-50"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="size-3.5 text-[var(--ink-muted)]"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
                <circle cx="5.6" cy="6" r="1.1" />
                <path d="m3 12 3.4-3.3 2.3 2.1 1.9-1.8 2.4 3" />
              </svg>
              <span>{t('desk.image')}</span>
              {shortcuts.openImage && (
                <kbd className="rounded border border-[var(--line)] bg-[var(--bg-deep)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)]">
                  {formatShortcutLabel(shortcuts.openImage, isMac)}
                </kbd>
              )}
            </button>
          </div>

          {/* Right utility icons: Undo / Log Search & Filter / Expand-Collapse All / Cheatsheet */}
          <div className="ml-auto flex shrink-0 items-center gap-1 border-l border-[var(--line)]/70 pl-2">
            {/* Persistent Undo */}
            <button
              type="button"
              data-testid="toolbar-undo-btn"
              disabled={!canUndo}
              onClick={onUndoLatest}
              aria-label={
                canUndo
                  ? t('desk.undoTitle', {
                      preview: latestUndoPreview ?? t('logPanel.newLogFallback'),
                    })
                  : t('desk.undoEmpty')
              }
              title={
                canUndo
                  ? `${t('desk.undoTitle', {
                      preview: latestUndoPreview ?? t('logPanel.newLogFallback'),
                    })}${
                      shortcuts.undoLastEvent
                        ? ` (${formatShortcutLabel(shortcuts.undoLastEvent, isMac)})`
                        : ''
                    }`
                  : t('desk.undoEmpty')
              }
              className="btn-ghost inline-flex size-8 items-center justify-center rounded-[2px] text-[var(--ink-muted)] hover:text-[var(--ink)] disabled:opacity-35 disabled:cursor-not-allowed"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="size-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M4.5 5.5H10a3.5 3.5 0 0 1 0 7H7" />
                <path d="M6.8 3.2 4.3 5.5l2.5 2.3" />
              </svg>
            </button>

            {/* Search / Filter toggle */}
            <button
              type="button"
              data-testid="toolbar-search-toggle"
              aria-expanded={filterOpen}
              aria-label={t('desk.searchFilterAria')}
              title={t('desk.searchFilterTitle')}
              onClick={onToggleFilterOpen}
              className={`relative inline-flex size-8 items-center justify-center rounded-[2px] border transition-colors ${
                filterOpen || hasActiveFilter
                  ? 'border-[var(--brass)] bg-[var(--brass)]/12 text-[var(--ink)]'
                  : 'border-transparent text-[var(--ink-muted)] hover:bg-[var(--bg-deep)] hover:text-[var(--ink)]'
              }`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="size-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="7" cy="7" r="4.2" />
                <path d="m10.2 10.2 3.3 3.3" />
              </svg>
              {hasActiveFilter && (
                <span
                  aria-hidden="true"
                  className="absolute top-1 right-1 size-1.5 rounded-full bg-[var(--accent)]"
                />
              )}
            </button>

            {/* Expand / Collapse all phases */}
            <button
              type="button"
              data-testid="toolbar-toggle-expand-all"
              disabled={!canToggleExpandAll}
              aria-pressed={allPhasesExpanded}
              aria-label={
                allPhasesExpanded ? t('desk.collapseOther') : t('desk.expandAll')
              }
              title={
                allPhasesExpanded ? t('desk.collapseOther') : t('desk.expandAll')
              }
              onClick={onToggleExpandAll}
              className={`inline-flex size-8 items-center justify-center rounded-[2px] border transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
                allPhasesExpanded
                  ? 'border-[var(--brass)]/70 bg-[var(--brass)]/10 text-[var(--ink)]'
                  : 'border-transparent text-[var(--ink-muted)] hover:bg-[var(--bg-deep)] hover:text-[var(--ink)]'
              }`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="size-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                {allPhasesExpanded ? (
                  <>
                    <path d="m5 6 3-2.5L11 6" />
                    <path d="m5 10 3 2.5L11 10" />
                  </>
                ) : (
                  <>
                    <path d="m5 5.5 3-2.5 3 2.5" />
                    <path d="m5 10.5 3 2.5 3-2.5" />
                  </>
                )}
              </svg>
            </button>

            {/* Shortcut Cheatsheet */}
            <button
              type="button"
              data-testid="shortcut-cheatsheet-btn"
              aria-expanded={shortcutHelpOpen}
              aria-label={t('desk.shortcutsAria')}
              title={t('desk.shortcutsAria')}
              onClick={onToggleShortcutHelp}
              className={`inline-flex size-8 items-center justify-center rounded-[2px] border text-xs font-semibold transition-colors ${
                shortcutHelpOpen
                  ? 'border-[var(--brass)] bg-[var(--brass)]/12 text-[var(--ink)]'
                  : 'border-transparent text-[var(--ink-muted)] hover:bg-[var(--bg-deep)] hover:text-[var(--ink)]'
              }`}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 16 16"
                className="size-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <circle cx="8" cy="8" r="6" />
                <path d="M6.4 6.2a1.7 1.7 0 0 1 3.3.6c0 1.1-1.7 1.5-1.7 2.4" />
                <circle cx="8" cy="11.5" r="0.6" fill="currentColor" stroke="none" />
              </svg>
            </button>
          </div>
        </div>

        {/* Tier 2.5 (Contextual): Active Split-Nomination Bar */}
        <AnimatePresence initial={false}>
          {activeNominationSession && (
            <motion.div
              key="nomination-in-progress-bar"
              data-testid="nomination-in-progress-bar"
              initial={
                motionOn
                  ? { height: 0, opacity: 0, overflow: 'hidden' }
                  : false
              }
              animate={{
                height: 'auto',
                opacity: 1,
                transitionEnd: { overflow: 'visible' },
              }}
              exit={
                motionOn
                  ? { height: 0, opacity: 0, overflow: 'hidden' }
                  : undefined
              }
              transition={motionTransition(motionOn, MOTION_DURATION.enter)}
              className="border-t border-[var(--brass)]/50 bg-[var(--accent)]/[0.045] px-3 py-1.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-1.5 text-xs">
                  <span
                    aria-hidden="true"
                    className="size-1.5 shrink-0 rotate-45 bg-[var(--accent)]"
                  />
                  <span
                    data-testid="nomination-in-progress-summary"
                    className="font-medium text-[var(--ink)]"
                  >
                    {t('desk.nominationActiveSummary', {
                      nominator: formatNominationPlayer(
                        activeNominationSession.nominatorId,
                      ),
                      nominee: formatNominationTarget(activeNominationSession),
                    })}
                  </span>
                  {openNominationSessions &&
                    openNominationSessions.length > 1 && (
                      <div
                        role="tablist"
                        aria-label={t('desk.nominationSwitchAria')}
                        className="ml-1 inline-flex flex-wrap items-center gap-1"
                      >
                        {openNominationSessions.map((session) => {
                          const isCurrent =
                            session.id === activeNominationSession.id
                          return (
                            <button
                              key={session.id}
                              type="button"
                              role="tab"
                              aria-selected={isCurrent}
                              data-testid={`nomination-session-tab-${session.id}`}
                              onClick={() =>
                                setSelectedNominationSessionId(session.id)
                              }
                              className={`h-6 rounded-[2px] border px-1.5 text-[11px] transition-colors ${
                                isCurrent
                                  ? 'border-[var(--accent)]/60 bg-[var(--accent)]/12 font-medium text-[var(--accent)]'
                                  : 'border-[var(--line)] bg-[var(--bg-elevated)]/80 text-[var(--ink-muted)] hover:text-[var(--ink)]'
                              }`}
                            >
                              {formatNominationPlayer(session.nominatorId)} →{' '}
                              {formatNominationTarget(session)}
                            </button>
                          )
                        })}
                      </div>
                    )}
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    data-testid="nomination-bar-nominator-speech"
                    onClick={() =>
                      onNominationSpeech?.(
                        activeNominationSession,
                        'nominator',
                      )
                    }
                    className="inline-flex h-7 items-center rounded-[2px] border border-[var(--line-ornament)] bg-[var(--bg-elevated)] px-2 text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--brass)] hover:bg-[var(--bg-panel)]"
                  >
                    {t('desk.nominationNominatorSpeech')}
                  </button>
                  <button
                    type="button"
                    data-testid="nomination-bar-nominee-speech"
                    onClick={() =>
                      onNominationSpeech?.(activeNominationSession, 'nominee')
                    }
                    className="inline-flex h-7 items-center rounded-[2px] border border-[var(--line-ornament)] bg-[var(--bg-elevated)] px-2 text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--brass)] hover:bg-[var(--bg-panel)]"
                  >
                    {t('desk.nominationNomineeSpeech')}
                  </button>
                  <button
                    type="button"
                    data-testid="nomination-bar-dialogue"
                    onClick={() =>
                      onNominationDialogue?.(activeNominationSession)
                    }
                    className="inline-flex h-7 items-center rounded-[2px] border border-[var(--line-ornament)] bg-[var(--bg-elevated)] px-2 text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--brass)] hover:bg-[var(--bg-panel)]"
                  >
                    {t('desk.nominationDialogue')}
                  </button>
                  <button
                    type="button"
                    data-testid="nomination-bar-vote"
                    onClick={() =>
                      onNominationVote?.(activeNominationSession)
                    }
                    className="inline-flex h-7 items-center rounded-[2px] border border-[var(--accent)]/60 bg-[var(--accent)]/12 px-2.5 text-[11px] font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent)]/20"
                  >
                    {t('desk.nominationVote')}
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Tier 3 (Expandable): Log Search & Player Filter Drawer */}
        <AnimatePresence initial={false}>
          {filterOpen && (
            <motion.div
              data-testid="toolbar-filter-drawer"
              initial={
                motionOn
                  ? { height: 0, opacity: 0, overflow: 'hidden' }
                  : false
              }
              animate={{
                height: 'auto',
                opacity: 1,
                transitionEnd: { overflow: 'visible' },
              }}
              exit={
                motionOn
                  ? { height: 0, opacity: 0, overflow: 'hidden' }
                  : undefined
              }
              transition={motionTransition(motionOn, MOTION_DURATION.enter)}
              className="border-t border-[var(--line)]/65 bg-[var(--bg-panel)]/75 px-3 py-2"
            >
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex min-w-[12rem] flex-1 items-center">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 16 16"
                    className="pointer-events-none absolute left-2.5 size-3.5 text-[var(--ink-muted)]"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  >
                    <circle cx="7" cy="7" r="4.2" />
                    <path d="m10.2 10.2 3.3 3.3" />
                  </svg>
                  <input
                    type="text"
                    data-testid="toolbar-log-search-input"
                    value={filterQuery}
                    onChange={(e) => onChangeFilterQuery(e.target.value)}
                    placeholder={t('desk.searchPlaceholder')}
                    className="h-8 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-elevated)] pl-8 pr-2.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--brass)] focus:outline-none"
                  />
                </div>

                <span
                  data-testid="toolbar-filter-count"
                  className="shrink-0 text-[11px] text-[var(--ink-muted)] tabular-nums"
                >
                  {hasActiveFilter
                    ? t('desk.filterMatchedCount', {
                        matched: filteredMatchCount,
                        total: totalEventCount,
                      })
                    : t('desk.filterTotalCount', {
                        total: totalEventCount,
                      })}
                </span>

                {hasActiveFilter && (
                  <button
                    type="button"
                    data-testid="toolbar-filter-clear"
                    onClick={() => {
                      onChangeFilterQuery('')
                      onChangeFilterPlayerId(null)
                    }}
                    className="btn-ghost h-8 shrink-0 px-2 text-xs text-[var(--accent)]"
                  >
                    {t('desk.clearFilter')}
                  </button>
                )}

                <button
                  type="button"
                  onClick={onToggleFilterOpen}
                  className="btn-ghost h-8 shrink-0 px-2 text-xs"
                >
                  {t('desk.collapse')}
                </button>
              </div>

              {sortedPlayers.length > 0 && (
                <div className="no-scrollbar mt-2 flex items-center gap-1 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => onChangeFilterPlayerId(null)}
                    aria-pressed={filterPlayerId === null}
                    className={`h-7 shrink-0 rounded border px-2 text-[11px] transition-colors ${
                      filterPlayerId === null
                        ? 'border-[var(--brass)] bg-[var(--bg-elevated)] font-medium text-[var(--ink)]'
                        : 'border-[var(--line)] bg-[var(--bg-deep)]/65 text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {t('desk.allPlayers')}
                  </button>
                  {sortedPlayers.map((p) => {
                    const active = filterPlayerId === p.id
                    return (
                      <button
                        key={p.id}
                        type="button"
                        data-testid={`toolbar-filter-player-${p.id}`}
                        aria-pressed={active}
                        onClick={() =>
                          onChangeFilterPlayerId(active ? null : p.id)
                        }
                        className={`h-7 shrink-0 rounded border px-2 text-[11px] transition-colors ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent)]/[0.09] font-medium text-[var(--accent)]'
                            : 'border-[var(--line)] bg-[var(--bg-deep)]/65 text-[var(--ink-muted)] hover:text-[var(--ink)]'
                        }`}
                      >
                        {match.settings.showSeatNumbers
                          ? `${p.seatIndex + 1}.${p.name}`
                          : p.name}
                      </button>
                    )
                  })}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Shortcut cheatsheet popover */}
        <AnimatePresence>
          {shortcutHelpOpen && (
            <motion.div
              data-testid="shortcut-cheatsheet-popover"
              initial={motionOn ? { opacity: 0, y: -4, scale: 0.98 } : false}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={
                motionOn
                  ? { opacity: 0, y: -4, scale: 0.98 }
                  : undefined
              }
              transition={{ duration: 0.16, ease: MOTION_EASE }}
              className="grimoire-sheet absolute top-full right-0 z-30 mt-2 w-80 border-[var(--brass)]/65 p-3 text-xs shadow-lg"
            >
              <div className="mb-2 flex items-center justify-between border-b border-[var(--line)] pb-1.5">
                <span className="font-semibold text-[var(--ink)]">
                  {t('desk.shortcutsTitle')}
                </span>
                <Link
                  to="/settings"
                  className="text-[11px] font-medium text-[var(--accent)] underline-offset-2 hover:underline"
                >
                  {t('desk.customizeShortcuts')}
                </Link>
              </div>
              <ul className="space-y-1">
                {LOG_SHORTCUT_META.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-2 text-[11px]"
                  >
                    <span className="truncate text-[var(--ink-muted)]">
                      {t(`settings:shortcuts.items.${item.id}.label`)}
                    </span>
                    <kbd className="shrink-0 rounded border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink)]">
                      {formatShortcutLabel(shortcuts[item.id], isMac)}
                    </kbd>
                  </li>
                ))}
                {enableQuickPickDigits && (
                  <li className="flex items-center justify-between gap-2 text-[11px]">
                    <span className="truncate text-[var(--ink-muted)]">
                      {t('desk.modalNavLabel')}
                    </span>
                    <kbd className="shrink-0 rounded border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--ink)]">
                      1-9
                    </kbd>
                  </li>
                )}
              </ul>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}
