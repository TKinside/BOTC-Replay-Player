import { useId, useMemo, useState } from 'react'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import type { ManualPlayerStatusOverrides, Match, Phase } from '@/domain'
import {
  resolveNightKindForPhase,
  type NightGuidedProgress,
} from '../lib/nightGuidedFlow'
import {
  customAlignmentName,
  resolvePlayerMentionColor,
} from '@/lib/customTextCompose'
import {
  derivePlayerTimeline,
  type EffectivePlayer,
} from '@/lib/playerTimeline'
import { resolveSeatRoles } from '@/lib/cognitiveOverride'
import {
  computeTableNightOrderRanks,
  getOrderedNightActors,
} from '@/lib/nightOrder'
import {
  addPlayerCustomStatusOverride,
  DEAD_STATUS_KEY,
  deriveLivePlayerStatuses,
  removePlayerStatusOverride,
  resetPlayerStatusOverrides,
  togglePlayerStatusOverride,
  type PlayerLiveStatus,
  type PlayerStatusSyncResult,
} from '@/lib/playerStatusSync'
import type { StatusColorSpec } from '@/lib/statusColors'
import { toParchmentMentionInk } from '../lib/factionColor'
import { useLocale } from '../hooks/useLocale'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { DIALOG_MOTION_TOKENS } from '../lib/dialogMotion'
import {
  MOTION_EASE,
  MOTION_SPRINGS,
  motionSpring,
  motionTransition,
} from '../lib/motionPrefs'
import { NARRATIVE_SPRING } from '../lib/narrativeMotion'
import {
  buildStatusPillItems,
  getBuiltinConditionToggles,
} from '../lib/statusBadgeStyle'
import {
  getDefaultSeatingViewMode,
  type SeatingViewMode,
} from '../lib/seatingCircleLayout'
import { TarotCornerBrackets } from './GrimoireOrnaments'
import { NightOrderBadge, NightOrderCrestIcon } from './NightOrderBadge'
import { RoleIcon } from './RoleIcon'
import { SeatingCircle } from './SeatingCircle'
import { ShroudBadge } from './ShroudBadge'
import { ShroudDropOverlay } from './motion/ShroudDropOverlay'

type Props = {
  match: Match
  /** Optional pre-computed latest effective player states from derivePlayerTimeline. */
  effectivePlayers?: readonly EffectivePlayer[]
  /** Optional pre-computed initial round-table player states from derivePlayerTimeline. */
  initialPlayers?: readonly EffectivePlayer[]
  selectedPlayerId?: string
  onSelectPlayer: (playerId: string) => void
  onUpdateStatusOverrides?: (overrides: ManualPlayerStatusOverrides) => void
  /** Which field seat taps currently fill — shown in the sticky caption. */
  pickFieldLabel: string
  /** Layout variant: 'panel' for desktop sidebar card, 'sheet' for mobile floating bottom sheet. */
  variant?: 'panel' | 'sheet'
  /** Optional close handler rendered as a 收起 button in 'sheet' mode. */
  onCloseSheet?: () => void
  /** Currently selected phase in EventLogPanel for automatic night-order switching. */
  selectedPhase?: Phase
  /** Computed Night-Order completion & next-actor progress for the selected night phase. */
  nightProgress?: NightGuidedProgress | null
  /** Optional handler invoked when clicking an actor inside the night-order sequence strip. */
  onSelectNightActor?: (playerId: string) => void
}

type StatusPanelMode = 'realtime' | 'initial'
type NightFocusMode = 'all' | 'first' | 'other'

/**
 * Sticky, scannable 圆桌状态 for the log tab.
 * Renders a single card with a 实时/开局 view toggle and viewport-constrained seat scroll.
 */
export function SeatingStatusPanel({
  match,
  effectivePlayers,
  initialPlayers,
  selectedPlayerId,
  onSelectPlayer,
  onUpdateStatusOverrides,
  pickFieldLabel,
  variant = 'panel',
  onCloseSheet,
  selectedPhase,
  nightProgress,
  onSelectNightActor,
}: Props) {
  const { t } = useLocale()
  const [panelMode, setPanelMode] = useState<StatusPanelMode>('realtime')

  const fallbackTimeline = useMemo(
    () =>
      effectivePlayers && initialPlayers
        ? null
        : derivePlayerTimeline(match),
    [effectivePlayers, initialPlayers, match],
  )

  const latestSorted = useMemo(() => {
    const source =
      effectivePlayers ?? fallbackTimeline?.latestPlayers ?? match.players
    return source.slice().sort((a, b) => a.seatIndex - b.seatIndex)
  }, [effectivePlayers, fallbackTimeline, match.players])

  const initialSorted = useMemo(() => {
    const source =
      initialPlayers ?? fallbackTimeline?.initialPlayers ?? match.players
    return source.slice().sort((a, b) => a.seatIndex - b.seatIndex)
  }, [initialPlayers, fallbackTimeline, match.players])

  const statusSync = useMemo(
    () => deriveLivePlayerStatuses(match, fallbackTimeline ?? undefined),
    [match, fallbackTimeline],
  )

  if (latestSorted.length === 0) {
    return (
      <div className="rounded-lg border border-dashed border-[var(--line)] bg-[var(--bg-panel)] px-3 py-4 text-center text-xs text-[var(--ink-muted)]">
        <p>{t('editor:seatingStatus.emptyPrompt')}</p>
        {variant === 'sheet' && onCloseSheet && (
          <button
            type="button"
            onClick={onCloseSheet}
            className="btn-secondary mt-3 min-h-9 px-3 py-1.5 text-xs"
          >
            {t('editor:seatingStatus.collapseCircle')}
          </button>
        )}
      </div>
    )
  }

  const isRealtime = panelMode === 'realtime'

  return (
    <div
      className={
        variant === 'sheet'
          ? 'flex min-h-0 flex-1 flex-col'
          : '-mx-1 lg:mx-0'
      }
    >
      <StatusPanelCard
        match={match}
        title={
          isRealtime
            ? t('editor:seatingStatus.titleRealtime')
            : t('editor:seatingStatus.titleInitial')
        }
        ariaLabel={
          isRealtime
            ? t('editor:seatingStatus.ariaRealtime')
            : t('editor:seatingStatus.ariaInitial')
        }
        caption={
          isRealtime
            ? t('editor:seatingStatus.captionRealtime', {
                count: latestSorted.length,
                field: pickFieldLabel,
              })
            : t('editor:seatingStatus.captionInitial', {
                count: initialSorted.length,
                field: pickFieldLabel,
              })
        }
        players={isRealtime ? latestSorted : initialSorted}
        statusSync={isRealtime ? statusSync : undefined}
        selectedPlayerId={selectedPlayerId}
        onSelectPlayer={onSelectPlayer}
        onUpdateStatusOverrides={isRealtime ? onUpdateStatusOverrides : undefined}
        panelMode={panelMode}
        onChangePanelMode={setPanelMode}
        variant={variant}
        onCloseSheet={onCloseSheet}
        selectedPhase={selectedPhase}
        nightProgress={nightProgress}
        onSelectNightActor={onSelectNightActor}
      />
    </div>
  )
}

function StatusPanelCard({
  match,
  title,
  ariaLabel,
  caption,
  players,
  statusSync,
  selectedPlayerId,
  onSelectPlayer,
  onUpdateStatusOverrides,
  panelMode,
  onChangePanelMode,
  variant = 'panel',
  onCloseSheet,
  selectedPhase,
  nightProgress,
  onSelectNightActor,
}: {
  match: Match
  title: string
  ariaLabel: string
  caption: string
  players: readonly EffectivePlayer[]
  statusSync?: PlayerStatusSyncResult
  selectedPlayerId?: string
  onSelectPlayer?: (playerId: string) => void
  onUpdateStatusOverrides?: (overrides: ManualPlayerStatusOverrides) => void
  panelMode: StatusPanelMode
  onChangePanelMode: (mode: StatusPanelMode) => void
  variant?: 'panel' | 'sheet'
  onCloseSheet?: () => void
  selectedPhase?: Phase
  nightProgress?: NightGuidedProgress | null
  onSelectNightActor?: (playerId: string) => void
}) {
  const { locale, t } = useLocale()
  const [syncedPhaseId, setSyncedPhaseId] = useState<string | undefined>(
    selectedPhase?.id,
  )
  const [nightFocus, setNightFocus] = useState<NightFocusMode>(() => {
    const kind = resolveNightKindForPhase(selectedPhase)
    return kind ?? 'all'
  })
  const [viewMode, setViewMode] = useState<SeatingViewMode>(() =>
    getDefaultSeatingViewMode(variant),
  )
  const [managingPlayerId, setManagingPlayerId] = useState<string | null>(null)
  const [customInput, setCustomInput] = useState('')
  const panelUid = useId()
  const motionOn = useMotionEnabled()

  if (selectedPhase?.id !== syncedPhaseId) {
    setSyncedPhaseId(selectedPhase?.id)
    setNightFocus(resolveNightKindForPhase(selectedPhase) ?? 'all')
  }

  const nightOrder = useMemo(
    () =>
      computeTableNightOrderRanks(
        players,
        match.script.roles,
        match.script.meta,
      ),
    [players, match.script.roles, match.script.meta],
  )
  const firstActors = useMemo(
    () => getOrderedNightActors(players, nightOrder, 'first'),
    [players, nightOrder],
  )
  const otherActors = useMemo(
    () => getOrderedNightActors(players, nightOrder, 'other'),
    [players, nightOrder],
  )

  const hasAnyNightOrder =
    nightOrder.hasAnyFirstNight || nightOrder.hasAnyOtherNight
  const effectiveNightFocus: NightFocusMode =
    nightFocus === 'first' && !nightOrder.hasAnyFirstNight
      ? 'all'
      : nightFocus === 'other' && !nightOrder.hasAnyOtherNight
        ? 'all'
        : nightFocus

  const focusedActors =
    effectiveNightFocus === 'first'
      ? firstActors
      : effectiveNightFocus === 'other'
        ? otherActors
        : []

  const nextActorId =
    nightProgress?.nightKind === effectiveNightFocus
      ? nightProgress.nextActor?.player.id
      : undefined

  const showFirstSlot =
    nightOrder.hasAnyFirstNight && effectiveNightFocus !== 'other'
  const showOtherSlot =
    nightOrder.hasAnyOtherNight && effectiveNightFocus !== 'first'

  const managingPlayer =
    statusSync && onUpdateStatusOverrides && managingPlayerId
      ? players.find((p) => p.id === managingPlayerId)
      : undefined
  const managingStatus = managingPlayer
    ? statusSync?.byPlayerId.get(managingPlayer.id)
    : undefined

  const isSheet = variant === 'sheet'

  return (
    <section
      aria-label={ariaLabel}
      className={
        isSheet
          ? 'relative flex min-h-0 flex-1 flex-col overflow-hidden'
          : 'grimoire-sheet relative shrink-0 overflow-hidden px-2.5 py-2.5 lg:flex lg:max-h-[calc(100dvh-4.5rem)] lg:flex-col lg:px-3.5 lg:py-3'
      }
    >
      {!isSheet && <TarotCornerBrackets />}
      <LayoutGroup id={panelUid}>
      <div
        className="relative z-10 mb-2 flex shrink-0 flex-col gap-1.5 px-0.5"
      >
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
          <h3 className="heading-card shrink-0">{title}</h3>

          <div className="flex flex-wrap items-center gap-1.5">
            <LayoutGroup id={`seating-view-${panelUid}`}>
              <div
                role="group"
                aria-label={t('editor:seatingStatus.displayModeAria')}
                className="inline-flex shrink-0 overflow-hidden rounded border border-[var(--line)] bg-[var(--bg-deep)]/65 p-0.5 text-[11px]"
              >
                <button
                  type="button"
                  data-testid="seating-view-circle"
                  onClick={() => setViewMode('circle')}
                  aria-pressed={viewMode === 'circle'}
                  className={`relative inline-flex items-center gap-1 rounded-[2px] px-2 py-0.5 transition-colors touch-manipulation ${
                    viewMode === 'circle'
                      ? 'font-medium text-[var(--ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {viewMode === 'circle' && (
                    <motion.span
                      layoutId={`seating-view-pill-${panelUid}`}
                      layoutDependency={viewMode}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[2px] bg-[var(--bg-elevated)]"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                    />
                  )}
                  <svg
                    aria-hidden="true"
                    width="11"
                    height="11"
                    viewBox="0 0 16 16"
                    fill="none"
                    className="relative z-10 shrink-0"
                  >
                    <circle cx="8" cy="8" r="5.3" stroke="currentColor" strokeWidth="1.4" />
                    <circle cx="8" cy="2.7" r="1.2" fill="currentColor" />
                    <circle cx="13" cy="6.4" r="1.2" fill="currentColor" />
                    <circle cx="11.1" cy="12.3" r="1.2" fill="currentColor" />
                    <circle cx="4.9" cy="12.3" r="1.2" fill="currentColor" />
                    <circle cx="3" cy="6.4" r="1.2" fill="currentColor" />
                  </svg>
                  <span className="relative z-10">
                    {t('editor:seatingStatus.viewCircle')}
                  </span>
                </button>
                <button
                  type="button"
                  data-testid="seating-view-list"
                  onClick={() => setViewMode('list')}
                  aria-pressed={viewMode === 'list'}
                  className={`relative inline-flex items-center gap-1 rounded-[2px] px-2 py-0.5 transition-colors touch-manipulation ${
                    viewMode === 'list'
                      ? 'font-medium text-[var(--ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {viewMode === 'list' && (
                    <motion.span
                      layoutId={`seating-view-pill-${panelUid}`}
                      layoutDependency={viewMode}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[2px] bg-[var(--bg-elevated)]"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                    />
                  )}
                  <svg
                    aria-hidden="true"
                    width="11"
                    height="11"
                    viewBox="0 0 16 16"
                    fill="none"
                    className="relative z-10 shrink-0"
                  >
                    <path
                      d="M3 4.5h10M3 8h10M3 11.5h10"
                      stroke="currentColor"
                      strokeWidth="1.45"
                      strokeLinecap="round"
                    />
                  </svg>
                  <span className="relative z-10">
                    {t('editor:seatingStatus.viewList')}
                  </span>
                </button>
              </div>
            </LayoutGroup>

            <LayoutGroup id={`seating-mode-${panelUid}`}>
              <div
                role="group"
                aria-label={t('editor:seatingStatus.statusModeAria')}
                className="inline-flex shrink-0 overflow-hidden rounded border border-[var(--line)] bg-[var(--bg-deep)]/65 p-0.5 text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => onChangePanelMode('realtime')}
                  aria-pressed={panelMode === 'realtime'}
                  className={`relative rounded-[2px] px-2 py-0.5 transition-colors touch-manipulation ${
                    panelMode === 'realtime'
                      ? 'font-medium text-[var(--ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {panelMode === 'realtime' && (
                    <motion.span
                      layoutId={`seating-mode-pill-${panelUid}`}
                      layoutDependency={panelMode}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[2px] bg-[var(--bg-elevated)]"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                    />
                  )}
                  <span className="relative z-10">
                    {t('editor:seatingStatus.modeRealtime')}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangePanelMode('initial')}
                  aria-pressed={panelMode === 'initial'}
                  className={`relative rounded-[2px] px-2 py-0.5 transition-colors touch-manipulation ${
                    panelMode === 'initial'
                      ? 'font-medium text-[var(--ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {panelMode === 'initial' && (
                    <motion.span
                      layoutId={`seating-mode-pill-${panelUid}`}
                      layoutDependency={panelMode}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[2px] bg-[var(--bg-elevated)]"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                    />
                  )}
                  <span className="relative z-10">
                    {t('editor:seatingStatus.modeInitial')}
                  </span>
                </button>
              </div>
            </LayoutGroup>

            {isSheet && onCloseSheet && (
              <button
                type="button"
                onClick={onCloseSheet}
                data-testid="mobile-seating-sheet-close"
                aria-label={t('editor:seatingStatus.collapseAria')}
                className="btn-ghost min-h-9 shrink-0 px-2.5 py-1 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
              >
                {t('editor:seatingStatus.collapse')}
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-2">
          <p className="min-w-0 truncate text-xs text-[var(--ink-muted)]">{caption}</p>
          {viewMode === 'circle' &&
            Boolean(statusSync && onUpdateStatusOverrides) &&
            !isSheet && (
              <span className="hidden shrink-0 text-[10px] text-[var(--ink-muted)]/85 sm:inline">
                {t('editor:seatingStatus.rightClickHint')}
              </span>
            )}
        </div>
      </div>

      {hasAnyNightOrder && (
        <div className="mb-2 space-y-1.5">
          <div className="relative z-10 flex flex-wrap items-center justify-between gap-1.5 px-0.5">
            <LayoutGroup id={`seating-night-${panelUid}`}>
              <div
                role="group"
                aria-label={t('editor:seatingStatus.nightFilterAria')}
                className="inline-flex items-center gap-0.5 rounded border border-[var(--line)] bg-[var(--bg-deep)]/85 p-0.5 text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => setNightFocus('all')}
                  aria-pressed={effectiveNightFocus === 'all'}
                  className={`relative whitespace-nowrap rounded-[2px] px-2 py-0.5 transition-colors touch-manipulation ${
                    effectiveNightFocus === 'all'
                      ? 'font-medium text-[var(--ink)]'
                      : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {effectiveNightFocus === 'all' && (
                    <motion.span
                      layoutId={`seating-night-pill-${panelUid}`}
                      layoutDependency={effectiveNightFocus}
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 rounded-[2px] bg-[var(--bg-elevated)] shadow-xs"
                      transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                    />
                  )}
                  <span className="relative z-10">
                    {t('editor:seatingStatus.nightAll')}
                  </span>
                </button>
                {nightOrder.hasAnyFirstNight && (
                  <button
                    type="button"
                    onClick={() =>
                      setNightFocus((cur) => (cur === 'first' ? 'all' : 'first'))
                    }
                    aria-pressed={effectiveNightFocus === 'first'}
                    className={`relative inline-flex items-center gap-1 whitespace-nowrap rounded-[2px] px-2 py-0.5 transition-colors touch-manipulation ${
                      effectiveNightFocus === 'first'
                        ? 'font-medium text-[#fbf8f0]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {effectiveNightFocus === 'first' && (
                      <motion.span
                        layoutId={`seating-night-pill-${panelUid}`}
                        layoutDependency={effectiveNightFocus}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-[2px] bg-[var(--accent)] shadow-xs"
                        transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                      />
                    )}
                    <NightOrderCrestIcon
                      kind="first"
                      size={13}
                      className={`relative z-10 ${
                        effectiveNightFocus === 'first'
                          ? 'text-[#fbf8f0]'
                          : 'text-[var(--accent)]'
                      }`}
                    />
                    <span className="relative z-10">
                      {t('editor:seatingStatus.nightFirst')}
                    </span>
                    <span className="relative z-10 text-[10px] opacity-85 tabular-nums">
                      {firstActors.length}
                    </span>
                  </button>
                )}
                {nightOrder.hasAnyOtherNight && (
                  <button
                    type="button"
                    onClick={() =>
                      setNightFocus((cur) => (cur === 'other' ? 'all' : 'other'))
                    }
                    aria-pressed={effectiveNightFocus === 'other'}
                    className={`relative inline-flex items-center gap-1 whitespace-nowrap rounded-[2px] px-2 py-0.5 transition-colors touch-manipulation ${
                      effectiveNightFocus === 'other'
                        ? 'font-medium text-[#fbf8f0]'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {effectiveNightFocus === 'other' && (
                      <motion.span
                        layoutId={`seating-night-pill-${panelUid}`}
                        layoutDependency={effectiveNightFocus}
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 rounded-[2px] bg-[var(--crystal)] shadow-xs"
                        transition={motionSpring(motionOn, MOTION_SPRINGS.smooth)}
                      />
                    )}
                    <NightOrderCrestIcon
                      kind="other"
                      size={13}
                      className={`relative z-10 ${
                        effectiveNightFocus === 'other'
                          ? 'text-[#fbf8f0]'
                          : 'text-[var(--crystal)]'
                      }`}
                    />
                    <span className="relative z-10">
                      {t('editor:seatingStatus.nightOther')}
                    </span>
                    <span className="relative z-10 text-[10px] opacity-85 tabular-nums">
                      {otherActors.length}
                    </span>
                  </button>
                )}
              </div>
            </LayoutGroup>
            <span className="text-[10px] text-[var(--ink-muted)]">
              {effectiveNightFocus !== 'all'
                ? t('editor:seatingStatus.nightHintClick')
                : viewMode === 'circle'
                  ? t('editor:seatingStatus.nightHintToggle')
                  : t('editor:seatingStatus.nightHintDual')}
            </span>
          </div>

          {effectiveNightFocus !== 'all' && focusedActors.length > 0 && (
            <div
              data-testid="night-order-sequence-strip"
              className={`relative z-10 flex flex-wrap items-center gap-1 rounded border px-2 py-1.5 ${
                effectiveNightFocus === 'first'
                  ? 'border-[var(--accent)]/35 bg-[var(--accent)]/[0.06]'
                  : 'border-[var(--crystal)]/35 bg-[var(--crystal)]/[0.06]'
              }`}
            >
              {focusedActors.map(({ player, rank }, idx) => {
                const { seatRoleLabel } = resolveSeatRoles(
                  player,
                  match.script.roles,
                  locale,
                )
                const progressItem =
                  nightProgress?.nightKind === effectiveNightFocus
                    ? nightProgress.actors.find((a) => a.player.id === player.id)
                    : undefined
                const isLogged = Boolean(progressItem?.logged)
                const isSkipped = Boolean(progressItem?.skipped)
                const isDead = Boolean(progressItem?.dead)
                const isNext = Boolean(progressItem?.isNext)
                const handlePick = () =>
                  (onSelectNightActor ?? onSelectPlayer)?.(player.id)
                return (
                  <span
                    key={player.id}
                    className="inline-flex items-center gap-1"
                  >
                    <button
                      type="button"
                      onClick={handlePick}
                      data-testid={`night-order-actor-${player.id}`}
                      data-next-actor={isNext ? 'true' : undefined}
                      className={`relative inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] transition-colors active:scale-[0.98] touch-manipulation ${
                        isNext
                          ? 'border-transparent font-semibold text-[var(--ink)]'
                          : isLogged
                            ? 'border-transparent text-[var(--ink-muted)] opacity-75 hover:bg-[var(--bg-elevated)]'
                            : isSkipped
                              ? 'border-dashed border-[var(--line)] text-[var(--ink-muted)] opacity-70 hover:bg-[var(--bg-elevated)]'
                              : 'border-transparent text-[var(--ink)] hover:bg-[var(--bg-elevated)]'
                      }`}
                      title={t('editor:seatingStatus.nightTileTitle', {
                        seat: player.seatIndex + 1,
                        name: player.name,
                        role: seatRoleLabel,
                        suffix: isLogged
                          ? t('editor:seatingStatus.nightTileLogged')
                          : isNext
                            ? t('editor:seatingStatus.nightTileNext')
                            : '',
                      })}
                    >
                      {isNext && (
                        <motion.span
                          layoutId={`night-next-strip-${panelUid}`}
                          data-testid="night-next-highlight-strip"
                          aria-hidden="true"
                          className={`pointer-events-none absolute -inset-px rounded border bg-[var(--bg-elevated)] ring-1 ${
                            effectiveNightFocus === 'first'
                              ? 'border-[var(--accent)] ring-[var(--accent)]/40'
                              : 'border-[var(--crystal)] ring-[var(--crystal)]/40'
                          }`}
                          transition={
                            motionOn ? NARRATIVE_SPRING.nightNext : { duration: 0 }
                          }
                        />
                      )}
                      <span className="relative z-10 inline-flex items-center gap-1">
                        <NightOrderBadge
                          kind={effectiveNightFocus}
                          rank={rank}
                          size={20}
                          withTestId={false}
                        />
                        <span
                          className={`max-w-[7.5rem] truncate font-medium ${
                            isDead ? 'line-through opacity-65' : ''
                          }`}
                        >
                          {player.seatIndex + 1}.{player.name}
                        </span>
                        <span className="max-w-[5rem] truncate text-[10px] text-[var(--ink-muted)]">
                          {seatRoleLabel}
                        </span>
                        {isLogged && (
                          <span
                            aria-label={t('editor:seatingStatus.loggedAria')}
                            className="text-[10px] font-bold text-[var(--good)]"
                          >
                            ✓
                          </span>
                        )}
                        {isNext && !isLogged && (
                          <span className="rounded bg-[var(--accent)] px-1 py-0.2 text-[9px] font-medium text-[#fbf8f0]">
                            {t('editor:seatingStatus.nextActor')}
                          </span>
                        )}
                      </span>
                    </button>
                    {idx < focusedActors.length - 1 && (
                      <span
                        aria-hidden="true"
                        className="text-[10px] text-[var(--ink-muted)]/60"
                      >
                        ›
                      </span>
                    )}
                  </span>
                )
              })}
            </div>
          )}
        </div>
      )}

      {managingPlayer && statusSync && onUpdateStatusOverrides && (
        <div
          data-testid="seat-status-manager"
          className="relative z-10 mb-2 shrink-0 rounded-md border border-[var(--brass)]/45 bg-[var(--bg-elevated)] p-2 shadow-xs"
        >
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <span className="truncate text-xs font-medium text-[var(--ink)]">
              {t('editor:seatingStatus.manageTitle', {
                seat: managingPlayer.seatIndex + 1,
                name: managingPlayer.name,
              })}
            </span>
            <div className="flex shrink-0 items-center gap-1.5">
              {managingStatus?.hasManualOverride && (
                <button
                  type="button"
                  data-testid="seat-status-reset"
                  onClick={() =>
                    onUpdateStatusOverrides(
                      resetPlayerStatusOverrides(match, managingPlayer.id),
                    )
                  }
                  className="rounded border border-[var(--line)] bg-[var(--bg-deep)] px-1.5 py-0.5 text-[10px] text-[var(--ink-muted)] hover:border-[var(--brass)] hover:text-[var(--ink)] touch-manipulation"
                >
                  {t('editor:seatingStatus.resetSync')}
                </button>
              )}
              <button
                type="button"
                data-testid="seat-status-manager-close"
                onClick={() => {
                  setManagingPlayerId(null)
                  setCustomInput('')
                }}
                className="btn-ghost px-1.5 py-0.5 text-[10px]"
              >
                {t('editor:seatingStatus.collapse')}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              data-testid="seat-status-toggle-dead"
              aria-pressed={Boolean(managingStatus?.dead)}
              onClick={() =>
                onUpdateStatusOverrides(
                  togglePlayerStatusOverride(
                    match,
                    statusSync,
                    managingPlayer.id,
                    DEAD_STATUS_KEY,
                  ),
                )
              }
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] transition touch-manipulation ${
                managingStatus?.dead
                  ? 'border-[#1b191d] bg-[#1b191d] font-medium text-[#fbf8f0]'
                  : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink)] hover:border-[var(--ink-muted)]'
              }`}
            >
              <ShroudBadge size="xs" />
              <span>
                {managingStatus?.dead
                  ? t('editor:seatingStatus.shroudPlaced')
                  : t('editor:seatingStatus.deathShroud')}
              </span>
            </button>

            {getBuiltinConditionToggles(locale).map((cond) => {
              const active = Boolean(
                managingStatus?.conditions.includes(cond.id),
              )
              return (
                <button
                  key={cond.id}
                  type="button"
                  data-testid={`seat-status-toggle-${cond.id}`}
                  aria-pressed={active}
                  onClick={() =>
                    onUpdateStatusOverrides(
                      togglePlayerStatusOverride(
                        match,
                        statusSync,
                        managingPlayer.id,
                        cond.id,
                      ),
                    )
                  }
                  style={active ? cond.activeStyle : undefined}
                  className={`rounded border px-2 py-1 text-[11px] transition touch-manipulation ${
                    active
                      ? ''
                      : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink)] hover:border-[var(--ink-muted)]'
                  }`}
                >
                  {cond.label}
                </button>
              )
            })}
          </div>

          <form
            className="mt-1.5 flex gap-1.5"
            onSubmit={(e) => {
              e.preventDefault()
              const trimmed = customInput.trim()
              if (!trimmed) return
              onUpdateStatusOverrides(
                addPlayerCustomStatusOverride(
                  match,
                  statusSync,
                  managingPlayer.id,
                  trimmed,
                ),
              )
              setCustomInput('')
            }}
          >
            <input
              type="text"
              data-testid="seat-status-custom-input"
              value={customInput}
              onChange={(e) => setCustomInput(e.target.value)}
              placeholder={t('editor:seatingStatus.customStatusPlaceholder')}
              className="min-w-0 flex-1 rounded border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-1 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--brass)] focus:outline-none"
            />
            <button
              type="submit"
              data-testid="seat-status-custom-add"
              disabled={!customInput.trim()}
              className="btn-secondary shrink-0 px-2.5 py-1 text-xs font-medium"
            >
              {t('editor:seatingStatus.add')}
            </button>
          </form>
        </div>
      )}

      {viewMode === 'circle' ? (
        <motion.div
          key="seating-circle-view"
          data-testid="seating-circle-view"
          initial={
            motionOn
              ? { opacity: 0, y: DIALOG_MOTION_TOKENS.viewFadeOffsetPx }
              : false
          }
          animate={{ opacity: 1, y: 0 }}
          transition={motionTransition(
            motionOn,
            DIALOG_MOTION_TOKENS.viewFadeDuration,
          )}
          className={
            isSheet
              ? 'relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-contain pb-2'
              : 'relative z-10 min-h-0 flex-1 overflow-y-auto overscroll-contain pr-0.5'
          }
        >
          <SeatingCircle
            match={match}
            effectivePlayers={players}
            statusSync={statusSync ?? null}
            selectedPlayerId={selectedPlayerId}
            onSelectPlayer={onSelectPlayer ?? (() => {})}
            embedded
            compact={isSheet}
            nightFocus={effectiveNightFocus}
            nightOrder={nightOrder}
            nightProgress={nightProgress}
            nextHighlightLayoutId={`night-next-card-${panelUid}`}
            managingPlayerId={managingPlayer?.id ?? null}
            onToggleManagePlayer={
              statusSync && onUpdateStatusOverrides
                ? (pid) => {
                    setManagingPlayerId((cur) => (cur === pid ? null : pid))
                    setCustomInput('')
                  }
                : undefined
            }
          />
        </motion.div>
      ) : (
        <motion.ul
          key="seating-list-view"
          data-testid="seating-list-view"
          initial={
            motionOn
              ? { opacity: 0, y: DIALOG_MOTION_TOKENS.viewFadeOffsetPx }
              : false
          }
          animate={{ opacity: 1, y: 0 }}
          transition={motionTransition(
            motionOn,
            DIALOG_MOTION_TOKENS.viewFadeDuration,
          )}
          className={
            isSheet
              ? 'relative z-10 grid min-h-0 flex-1 grid-cols-2 content-start gap-1.5 overflow-y-auto overscroll-contain pb-2 pr-0.5'
              : 'relative z-10 grid max-h-[min(42vh,20rem)] grid-cols-2 gap-1.5 overflow-y-auto overscroll-contain pr-0.5 lg:min-h-0 lg:max-h-none lg:flex-1 lg:grid-cols-1 xl:grid-cols-2'
          }
        >
          {players.map((player) => {
            const rank = nightOrder.byPlayerId.get(player.id)
            const actsInFocusedNight =
              effectiveNightFocus === 'all'
                ? true
                : effectiveNightFocus === 'first'
                  ? rank?.firstNightRank !== undefined
                  : rank?.otherNightRank !== undefined
            const liveStatus = statusSync?.byPlayerId.get(player.id)
            const progressItem =
              effectiveNightFocus !== 'all' &&
              nightProgress?.nightKind === effectiveNightFocus
                ? nightProgress.actors.find((a) => a.player.id === player.id)
                : undefined
            return (
              <SeatStatusChip
                key={player.id}
                match={match}
                player={player}
                liveStatus={liveStatus}
                customStatusColors={statusSync?.customStatusColors}
                firstNightRank={rank?.firstNightRank}
                otherNightRank={rank?.otherNightRank}
                reserveFirstNightSlot={showFirstSlot}
                reserveOtherNightSlot={showOtherSlot}
                nightFocus={effectiveNightFocus}
                dimmedByNightFilter={!actsInFocusedNight}
                isNextNightActor={Boolean(nextActorId && player.id === nextActorId)}
                isLoggedNightActor={Boolean(progressItem?.logged)}
                nextHighlightLayoutId={`night-next-card-${panelUid}`}
                nextHighlightTone={effectiveNightFocus === 'first' ? 'first' : 'other'}
                selected={Boolean(onSelectPlayer) && player.id === selectedPlayerId}
                managing={managingPlayer?.id === player.id}
                onSelect={
                  onSelectPlayer ? () => onSelectPlayer(player.id) : undefined
                }
                onToggleManage={
                  statusSync && onUpdateStatusOverrides
                    ? () => {
                        setManagingPlayerId((cur) =>
                          cur === player.id ? null : player.id,
                        )
                        setCustomInput('')
                      }
                    : undefined
                }
                onRemoveStatus={
                  statusSync && onUpdateStatusOverrides
                    ? (statusKey) =>
                        onUpdateStatusOverrides(
                          removePlayerStatusOverride(
                            match,
                            statusSync,
                            player.id,
                            statusKey,
                          ),
                        )
                    : undefined
                }
              />
            )
          })}
        </motion.ul>
      )}
      </LayoutGroup>
    </section>
  )
}

function SeatStatusChip({
  match,
  player,
  liveStatus,
  customStatusColors,
  firstNightRank,
  otherNightRank,
  reserveFirstNightSlot,
  reserveOtherNightSlot,
  nightFocus,
  dimmedByNightFilter,
  isNextNightActor = false,
  isLoggedNightActor = false,
  nextHighlightLayoutId,
  nextHighlightTone = 'first',
  selected,
  managing,
  onSelect,
  onToggleManage,
  onRemoveStatus,
}: {
  match: Match
  player: EffectivePlayer
  liveStatus?: PlayerLiveStatus
  customStatusColors?: ReadonlyMap<string, StatusColorSpec>
  firstNightRank?: number
  otherNightRank?: number
  reserveFirstNightSlot: boolean
  reserveOtherNightSlot: boolean
  nightFocus: NightFocusMode
  dimmedByNightFilter: boolean
  isNextNightActor?: boolean
  isLoggedNightActor?: boolean
  nextHighlightLayoutId?: string
  nextHighlightTone?: 'first' | 'other'
  selected: boolean
  managing: boolean
  onSelect?: () => void
  onToggleManage?: () => void
  onRemoveStatus?: (statusKey: string) => void
}) {
  const { locale, t } = useLocale()
  const motionOn = useMotionEnabled()
  const { mainRole, overrideRole, trueRole, seatRoleLabel } = resolveSeatRoles(
    player,
    match.script.roles,
    locale,
  )
  const alignmentColor = toParchmentMentionInk(
    resolvePlayerMentionColor(
      trueRole,
      player.alignment,
      player.alignmentColor,
    ),
  )
  const customAlignLabel = customAlignmentName(player.alignment)
  const dead = Boolean(liveStatus?.dead)
  const pillItems = buildStatusPillItems(liveStatus, customStatusColors, locale)

  const hasNightSlots = reserveFirstNightSlot || reserveOtherNightSlot

  const focusHighlightClass =
    nightFocus === 'first' && firstNightRank !== undefined
      ? 'border-[var(--accent)]/45 bg-[var(--accent)]/[0.07]'
      : nightFocus === 'other' && otherNightRank !== undefined
        ? 'border-[var(--crystal)]/45 bg-[var(--crystal)]/[0.07]'
        : ''

  const mainRow = (
    <>
      {reserveFirstNightSlot && (
        <span className="flex w-7 shrink-0 items-center justify-center">
          {firstNightRank !== undefined ? (
            <NightOrderBadge
              kind="first"
              rank={firstNightRank}
              size={26}
              emphasized={nightFocus === 'first'}
              logged={nightFocus === 'first' && isLoggedNightActor}
            />
          ) : (
            <span
              aria-hidden="true"
              className="inline-block size-1.5 rounded-full bg-[var(--line)]/60"
            />
          )}
        </span>
      )}
      <span
        className={`relative inline-flex shrink-0 items-center justify-center ${
          dead ? 'opacity-70 saturate-75' : ''
        }`}
      >
        <RoleIcon
          role={mainRole}
          badgeRole={overrideRole}
          size={hasNightSlots ? 28 : 32}
          className={overrideRole ? 'mr-1' : undefined}
          seatLabel={
            match.settings.showSeatNumbers ? player.seatIndex + 1 : undefined
          }
        />
        <ShroudDropOverlay dead={dead} size="sm" topClass="-top-1" />
      </span>
      <span className={`min-w-0 flex-1 ${dead ? 'opacity-70' : ''}`}>
        <span
          className="block truncate text-xs font-medium leading-tight text-[var(--ink)]"
          style={alignmentColor ? { color: alignmentColor } : undefined}
        >
          {match.settings.showSeatNumbers
            ? `${player.seatIndex + 1}. ${player.name}`
            : player.name}
        </span>
        <span className="block truncate text-[10px] leading-tight text-[var(--ink-muted)]">
          <span style={alignmentColor ? { color: alignmentColor } : undefined}>
            {seatRoleLabel}
            {customAlignLabel ? ` · ${customAlignLabel}` : ''}
          </span>
        </span>
      </span>
      {reserveOtherNightSlot && otherNightRank !== undefined && (
        <span className="flex w-7 shrink-0 items-center justify-center">
          <NightOrderBadge
            kind="other"
            rank={otherNightRank}
            size={26}
            emphasized={nightFocus === 'other'}
            logged={nightFocus === 'other' && isLoggedNightActor}
          />
        </span>
      )}
    </>
  )

  const layoutClass = hasNightSlots ? 'gap-1.5 px-1.5 py-1.5' : 'gap-2 px-2 py-1.5'
  const dimClass = dimmedByNightFilter ? 'opacity-50 hover:opacity-85' : ''

  return (
    <li>
      <div
        data-testid={`seat-status-card-${player.id}`}
        className={`relative flex flex-col rounded-md border transition-opacity ${
          selected
            ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] ring-1 ring-[var(--accent-soft)]/50'
            : managing
              ? 'border-[var(--brass)] bg-[var(--bg-elevated)]'
              : focusHighlightClass ||
                'border-[var(--line)] bg-[var(--bg-panel)] hover:border-[var(--ink-muted)]/40'
        } ${dimClass}`}
      >
        {isNextNightActor && nextHighlightLayoutId && (
          <motion.span
            layoutId={nextHighlightLayoutId}
            data-testid="night-next-highlight-card"
            aria-hidden="true"
            className={`pointer-events-none absolute -inset-px z-0 rounded-md border-2 ${
              nextHighlightTone === 'first'
                ? 'border-[var(--accent)] bg-[var(--accent)]/[0.06] ring-1 ring-[var(--accent)]/30'
                : 'border-[var(--crystal)] bg-[var(--crystal)]/[0.06] ring-1 ring-[var(--crystal)]/30'
            }`}
            transition={motionOn ? NARRATIVE_SPRING.nightNext : { duration: 0 }}
          />
        )}
        <div className="relative z-10 flex items-center">
          {onSelect ? (
            <button
              type="button"
              onClick={onSelect}
              aria-pressed={selected}
              className={`flex min-h-12 min-w-0 flex-1 items-center ${layoutClass} text-left touch-manipulation transition active:scale-[0.98]`}
            >
              {mainRow}
            </button>
          ) : (
            <div className={`flex min-h-12 min-w-0 flex-1 items-center ${layoutClass}`}>
              {mainRow}
            </div>
          )}

          {onToggleManage && (
            <button
              type="button"
              data-testid={`seat-status-manage-${player.id}`}
              aria-expanded={managing}
              aria-label={t('editor:seatingStatus.manageAria', {
                name: player.name,
              })}
              title={
                liveStatus?.hasManualOverride
                  ? t('editor:seatingStatus.manageTipManual')
                  : t('editor:seatingStatus.manageTip')
              }
              onClick={onToggleManage}
              className={`relative mr-1.5 inline-flex size-6 shrink-0 items-center justify-center rounded border text-[var(--ink-muted)] transition touch-manipulation ${
                managing
                  ? 'border-[var(--brass)] bg-[var(--brass)]/15 text-[var(--ink)]'
                  : 'border-transparent hover:border-[var(--line)] hover:bg-[var(--bg-deep)] hover:text-[var(--ink)]'
              }`}
            >
              <svg
                aria-hidden="true"
                width="13"
                height="13"
                viewBox="0 0 16 16"
                fill="none"
              >
                <path
                  d="M2.5 4.5h11M2.5 8h7.5M2.5 11.5h5.5M12 9.5v4M10 11.5h4"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                />
              </svg>
              {liveStatus?.hasManualOverride && (
                <span
                  aria-hidden="true"
                  className="absolute top-0.5 right-0.5 size-1.5 rounded-full bg-[var(--brass)]"
                />
              )}
            </button>
          )}
        </div>

        {pillItems.length > 0 && (
          <div className="relative z-10 flex flex-wrap items-center gap-1 border-t border-[var(--line)]/50 px-2 py-1">
            <AnimatePresence>
              {pillItems.map((item) => (
                <motion.span
                  key={item.key}
                  layout="position"
                  data-testid={`seat-status-pill-${player.id}-${item.label}`}
                  style={item.pillStyle}
                  initial={motionOn ? { opacity: 0, scale: 0.72, y: 3 } : false}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  exit={
                    motionOn
                      ? {
                          opacity: 0,
                          scale: 0.78,
                          transition: { duration: 0.14, ease: MOTION_EASE },
                        }
                      : { opacity: 0, transition: { duration: 0 } }
                  }
                  transition={
                    motionOn ? NARRATIVE_SPRING.statusPill : { duration: 0 }
                  }
                  className="inline-flex max-w-full items-center gap-0.5 rounded border px-1.5 py-0.5 text-[10px] font-medium leading-none"
                >
                  <span className="truncate">{item.label}</span>
                  {onRemoveStatus && (
                    <button
                      type="button"
                      aria-label={t('editor:seatingStatus.removePillAria', {
                        label: item.label,
                      })}
                      onClick={() => onRemoveStatus(item.key)}
                      className="ml-0.5 inline-flex size-3 shrink-0 items-center justify-center rounded-full opacity-70 hover:bg-black/10 hover:opacity-100 touch-manipulation"
                    >
                      ×
                    </button>
                  )}
                </motion.span>
              ))}
            </AnimatePresence>
          </div>
        )}
      </div>
    </li>
  )
}

