import { memo, useId, useMemo, useRef, useState } from 'react'
import { AnimatePresence, LayoutGroup, motion } from 'motion/react'
import {
  readMatchDemonBluffs,
  type ManualPlayerStatusOverrides,
  type Match,
  type Phase,
} from '@/domain'
import {
  computeTableNightViewState,
  resolveNightKindForPhase,
  type NightGuidedProgress,
  type NightGuidedSlotState,
  type TableNightViewState,
} from '../lib/nightGuidedFlow'
import {
  customAlignmentName,
  resolvePlayerMentionColor,
} from '@/lib/customTextCompose'
import {
  derivePlayerTimeline,
  type EffectivePlayer,
} from '@/lib/playerTimeline'
import {
  deriveGlobalFangGuJumpState,
  playerHasFangGuAbility,
} from '@/lib/fangGu'
import { resolveSeatRoles } from '@/lib/cognitiveOverride'
import {
  isPureOncePerGameNightRole,
  makeNightAbilityKey,
} from '@/lib/nightOrder'
import { localizeRoleDef, localizeRoleName } from '@/lib/roleLocalization'
import {
  addPlayerCustomStatusOverride,
  customStatusKey,
  DEAD_STATUS_KEY,
  deriveLivePlayerStatuses,
  localizeCustomStatusLabel,
  NO_ABILITY_STATUS_KEY,
  NO_ABILITY_STATUS_LABEL,
  readOnceAbilityOverride,
  removePlayerStatusOverride,
  resetPlayerStatusOverrides,
  toggleGlobalFangGuJumpOverride,
  toggleOnceAbilityOverride,
  togglePlayerStatusOverride,
  type PlayerLiveStatus,
  type PlayerStatusSyncResult,
} from '@/lib/playerStatusSync'
import { resolveCustomStatusColor, type StatusColorSpec } from '@/lib/statusColors'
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
  statusColorToActiveButtonStyle,
} from '../lib/statusBadgeStyle'
import {
  getDefaultSeatingViewMode,
  type SeatingViewMode,
} from '../lib/seatingCircleLayout'
import type { SeatingNarrativeArcs } from '../lib/astrolabeArcs'
import { TarotCornerBrackets } from './GrimoireOrnaments'
import { NightOrderBadge, NightOrderCrestIcon } from './NightOrderBadge'
import { GrimoirePopover } from './motion/GrimoirePopover'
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
  /** Optional pre-computed phase-scoped live status sync matching `selectedPhase`. */
  phaseStatusSync?: PlayerStatusSyncResult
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
  /** Full night view state (First + Other + exhausted states) for the selected phase. */
  nightViewState?: TableNightViewState | null
  /** Optional handler invoked when clicking an actor/slot inside the night-order sequence strip. */
  onSelectNightActor?: (
    playerId: string,
    slot?: { slotKey: string; roleId: string },
  ) => void
  /** Optional 1px astrolabe narrative arcs rendered over the circular table. */
  narrativeArcs?: SeatingNarrativeArcs | null
  /** Whether phase-wide action arcs are subtly traced on the circular table. */
  showPhaseWeb?: boolean
  /** Total action arcs available in the selected phase. */
  phaseWebArcCount?: number
  /** Toggle handler for the phase-wide astrolabe arc tracing switch. */
  onTogglePhaseWeb?: () => void
}

type StatusPanelMode = 'realtime' | 'initial'
type NightFocusMode = 'all' | 'first' | 'other'

function normalizeCustomStatusInput(raw: string): string {
  let s = raw.trim()
  const pairs: ReadonlyArray<readonly [string, string]> = [
    ['【', '】'],
    ['「', '」'],
    ['[', ']'],
    ['"', '"'],
    ['“', '”'],
    ["'", "'"],
  ]
  let changed = true
  while (changed && s.length >= 2) {
    changed = false
    for (const [open, close] of pairs) {
      if (s.startsWith(open) && s.endsWith(close)) {
        s = s.slice(open.length, s.length - close.length).trim()
        changed = true
        break
      }
    }
  }
  return s
}

/**
 * Sticky, scannable 圆桌状态 for the log tab.
 * Renders a single card with a 实时/开局 view toggle and viewport-constrained seat scroll.
 */
export const SeatingStatusPanel = memo(function SeatingStatusPanel({
  match,
  effectivePlayers,
  initialPlayers,
  phaseStatusSync,
  selectedPlayerId,
  onSelectPlayer,
  onUpdateStatusOverrides,
  variant = 'panel',
  onCloseSheet,
  selectedPhase,
  nightProgress,
  nightViewState,
  onSelectNightActor,
  narrativeArcs = null,
  showPhaseWeb = false,
  phaseWebArcCount = 0,
  onTogglePhaseWeb,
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
    () =>
      phaseStatusSync ??
      deriveLivePlayerStatuses(match, fallbackTimeline ?? undefined),
    [phaseStatusSync, match, fallbackTimeline],
  )

  if (latestSorted.length === 0) {
    return (
      <div className="rounded-[2px] border border-dashed border-[var(--line)] bg-[var(--bg-panel)] px-3 py-4 text-center text-xs text-[var(--ink-muted)]">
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
        nightViewState={isRealtime ? nightViewState : undefined}
        onSelectNightActor={onSelectNightActor}
        narrativeArcs={narrativeArcs}
        showPhaseWeb={showPhaseWeb}
        phaseWebArcCount={phaseWebArcCount}
        onTogglePhaseWeb={onTogglePhaseWeb}
      />
    </div>
  )
})

function StatusPanelCard({
  match,
  title,
  ariaLabel,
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
  nightViewState: nightViewStateProp,
  onSelectNightActor,
  narrativeArcs = null,
  showPhaseWeb = false,
  phaseWebArcCount = 0,
  onTogglePhaseWeb,
}: {
  match: Match
  title: string
  ariaLabel: string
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
  nightViewState?: TableNightViewState | null
  onSelectNightActor?: (
    playerId: string,
    slot?: { slotKey: string; roleId: string },
  ) => void
  narrativeArcs?: SeatingNarrativeArcs | null
  showPhaseWeb?: boolean
  phaseWebArcCount?: number
  onTogglePhaseWeb?: () => void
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
  const [displayMenuOpen, setDisplayMenuOpen] = useState(false)
  const [mutedMenuOpen, setMutedMenuOpen] = useState(false)
  const displayMenuTriggerRef = useRef<HTMLButtonElement | null>(null)
  const mutedMenuTriggerRef = useRef<HTMLButtonElement | null>(null)
  const panelUid = useId()
  const motionOn = useMotionEnabled()

  if (selectedPhase?.id !== syncedPhaseId) {
    setSyncedPhaseId(selectedPhase?.id)
    setNightFocus(resolveNightKindForPhase(selectedPhase) ?? 'all')
  }

  const nightView = useMemo(
    () =>
      nightViewStateProp ??
      computeTableNightViewState({
        match,
        phase: panelMode === 'initial' ? undefined : selectedPhase,
        players,
        liveStatusSync: statusSync,
      }),
    [nightViewStateProp, match, panelMode, selectedPhase, players, statusSync],
  )
  const nightOrder = nightView.tableNightOrder
  const firstActors = nightView.firstActors
  const otherActors = nightView.otherActors

  const hasAnyNightOrder =
    nightView.hasAnyFirstNight || nightView.hasAnyOtherNight
  const effectiveNightFocus: NightFocusMode =
    nightFocus === 'first' && !nightView.hasAnyFirstNight
      ? 'all'
      : nightFocus === 'other' && !nightView.hasAnyOtherNight
        ? 'all'
        : nightFocus

  const focusedActors =
    effectiveNightFocus === 'first'
      ? firstActors
      : effectiveNightFocus === 'other'
        ? otherActors
        : []

  const exhaustedFocusedSlots = useMemo(() => {
    if (effectiveNightFocus === 'all') return []
    const sourceMap =
      effectiveNightFocus === 'first'
        ? nightView.firstSlotsByPlayerId
        : nightView.otherSlotsByPlayerId
    const exhausted: NightGuidedSlotState[] = []
    for (const list of sourceMap.values()) {
      for (const slot of list) {
        if (slot.exhausted) exhausted.push(slot)
      }
    }
    return exhausted.sort(
      (a, b) =>
        a.rank - b.rank || a.player.seatIndex - b.player.seatIndex,
    )
  }, [effectiveNightFocus, nightView])

  const nextActorId =
    nightProgress?.nightKind === effectiveNightFocus
      ? nightProgress.nextActor?.player.id
      : undefined
  const nextActorSlotKey =
    nightProgress?.nightKind === effectiveNightFocus
      ? nightProgress.nextActor?.slotKey
      : undefined

  const showFirstSlot =
    nightView.hasAnyFirstNight && effectiveNightFocus !== 'other'
  const showOtherSlot =
    nightView.hasAnyOtherNight && effectiveNightFocus !== 'first'

  const managingPlayer =
    statusSync && onUpdateStatusOverrides && managingPlayerId
      ? players.find((p) => p.id === managingPlayerId)
      : undefined
  const managingStatus = managingPlayer
    ? statusSync?.byPlayerId.get(managingPlayer.id)
    : undefined

  const manageableCustomStatuses = useMemo(() => {
    if (!managingPlayer || !statusSync) return []
    const activeList = managingStatus?.customStatuses ?? []
    const activeSet = new Set(activeList)
    const result: Array<{ rawLabel: string; active: boolean }> = activeList.map(
      (rawLabel) => ({ rawLabel, active: true }),
    )
    const playerLogKeys = statusSync.logLastEventByKey.get(managingPlayer.id)
    for (const rawLabel of statusSync.customStatusColors.keys()) {
      if (activeSet.has(rawLabel)) continue
      if (
        rawLabel === NO_ABILITY_STATUS_LABEL &&
        !playerLogKeys?.has(NO_ABILITY_STATUS_KEY)
      ) {
        continue
      }
      result.push({ rawLabel, active: false })
    }
    return result
  }, [managingPlayer, managingStatus?.customStatuses, statusSync])

  const managingNightAbilities = (() => {
    if (!managingPlayer) return []
    const byAbility = new Map<
      string,
      {
        abilityKey: string
        roleLabel: string
        exhausted: boolean
        autoExhausted: boolean
        isOncePerGame: boolean
      }
    >()
    const combinedSlots = [
      ...(nightView.firstSlotsByPlayerId.get(managingPlayer.id) ?? []),
      ...(nightView.otherSlotsByPlayerId.get(managingPlayer.id) ?? []),
    ]
    for (const slot of combinedSlots) {
      if (byAbility.has(slot.abilityKey)) continue
      byAbility.set(slot.abilityKey, {
        abilityKey: slot.abilityKey,
        roleLabel: localizeRoleName(slot.role, locale),
        exhausted: slot.exhausted,
        autoExhausted: slot.autoExhausted,
        isOncePerGame: slot.isOncePerGame,
      })
    }
    const { mainRole } = resolveSeatRoles(
      managingPlayer,
      match.script.roles,
      locale,
    )
    if (
      mainRole &&
      isPureOncePerGameNightRole(mainRole) &&
      !byAbility.has(makeNightAbilityKey('main'))
    ) {
      const abilityKey = makeNightAbilityKey('main')
      const manual = readOnceAbilityOverride(match, managingPlayer.id, abilityKey)
      byAbility.set(abilityKey, {
        abilityKey,
        roleLabel: localizeRoleName(mainRole, locale),
        exhausted: manual ?? false,
        autoExhausted: false,
        isOncePerGame: true,
      })
    }
    return Array.from(byAbility.values())
  })()

  const fangGuJumpState = useMemo(
    () =>
      deriveGlobalFangGuJumpState(match, {
        upToPhaseId: panelMode === 'initial' ? undefined : selectedPhase?.id,
      }),
    [match, panelMode, selectedPhase?.id],
  )
  const managingHasFangGu = Boolean(
    managingPlayer && playerHasFangGuAbility(managingPlayer, match.script.roles),
  )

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
      <div className="relative z-10 mb-2 flex shrink-0 items-center justify-between gap-2 px-0.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <h3 className="heading-card shrink-0 truncate">{title}</h3>
          {viewMode === 'list' && (
            <span className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/80 px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
              {t('editor:seatingStatus.viewList')}
            </span>
          )}
          {showPhaseWeb && viewMode === 'circle' && !isSheet && (
            <span className="rounded-[2px] border border-[var(--brass)]/70 bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)] tabular-nums">
              {t('editor:seatingStatus.phaseWebLabel')}
              {phaseWebArcCount > 0 ? ` ${phaseWebArcCount}` : ''}
            </span>
          )}
          {hasAnyNightOrder && effectiveNightFocus !== 'all' && (
            <button
              type="button"
              onClick={() => setNightFocus('all')}
              className={`inline-flex items-center gap-1 rounded-[2px] border px-1.5 py-0.5 text-[10px] font-medium tabular-nums transition-colors touch-manipulation ${
                effectiveNightFocus === 'first'
                  ? 'border-[var(--accent)]/60 bg-[var(--accent)]/10 text-[var(--accent)]'
                  : 'border-[var(--crystal)]/60 bg-[var(--crystal)]/10 text-[var(--crystal)]'
              }`}
              title={t('editor:seatingStatus.nightAll')}
            >
              <NightOrderCrestIcon kind={effectiveNightFocus} size={11} />
              <span>
                {effectiveNightFocus === 'first'
                  ? t('editor:seatingStatus.nightFirst')
                  : t('editor:seatingStatus.nightOther')}
              </span>
              <span>
                {effectiveNightFocus === 'first'
                  ? firstActors.length
                  : otherActors.length}
              </span>
            </button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            ref={displayMenuTriggerRef}
            type="button"
            data-testid="seating-display-menu-trigger"
            aria-label={t('editor:seatingStatus.displayMenuAria')}
            aria-expanded={displayMenuOpen}
            aria-haspopup="dialog"
            onClick={() => setDisplayMenuOpen((v) => !v)}
            className="inline-flex min-h-7 shrink-0 items-center gap-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/70 px-2 py-0.5 text-[11px] font-medium text-[var(--ink)] transition-colors hover:border-[var(--brass)]/70 hover:bg-[var(--bg-elevated)] touch-manipulation"
          >
            <span>{t('editor:seatingStatus.displayMenuBtn')}</span>
            <span aria-hidden="true" className="text-[10px] text-[var(--ink-muted)]">
              ▾
            </span>
          </button>

          <GrimoirePopover
            open={displayMenuOpen}
            onOpenChange={setDisplayMenuOpen}
            triggerRef={displayMenuTriggerRef}
            align="right"
            widthClassName="w-64"
            role="dialog"
            ariaLabel={t('editor:seatingStatus.displayMenuAria')}
            testId="seating-display-menu"
          >
            <div className="flex flex-col gap-2 p-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--ink-muted)]">
                  {t('editor:seatingStatus.viewSectionLabel')}
                </span>
                <LayoutGroup id={`seating-view-${panelUid}`}>
                  <div
                    role="group"
                    aria-label={t('editor:seatingStatus.displayModeAria')}
                    className="inline-flex shrink-0 overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/65 p-0.5 text-[11px]"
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
                      <span className="relative z-10">
                        {t('editor:seatingStatus.viewList')}
                      </span>
                    </button>
                  </div>
                </LayoutGroup>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--ink-muted)]">
                  {t('editor:seatingStatus.modeSectionLabel')}
                </span>
                <LayoutGroup id={`seating-mode-${panelUid}`}>
                  <div
                    role="group"
                    aria-label={t('editor:seatingStatus.statusModeAria')}
                    className="inline-flex shrink-0 overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/65 p-0.5 text-[11px]"
                  >
                    <button
                      type="button"
                      data-testid="seating-mode-realtime"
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
                      data-testid="seating-mode-initial"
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
              </div>

              {hasAnyNightOrder && (
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-[var(--ink-muted)]">
                    {t('editor:seatingStatus.nightSectionLabel')}
                  </span>
                  <LayoutGroup id={`seating-night-${panelUid}`}>
                    <div
                      role="group"
                      aria-label={t('editor:seatingStatus.nightFilterAria')}
                      className="inline-flex items-center gap-0.5 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/85 p-0.5 text-[11px]"
                    >
                      <button
                        type="button"
                        data-testid="seating-night-all"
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
                          data-testid="seating-night-first"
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
                          data-testid="seating-night-other"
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
                </div>
              )}

              {viewMode === 'circle' && !isSheet && onTogglePhaseWeb && (
                <div className="border-t border-[var(--line)]/65 pt-2">
                  <button
                    type="button"
                    data-testid="seating-phase-web-toggle"
                    aria-pressed={showPhaseWeb}
                    aria-label={t('editor:seatingStatus.phaseWebAria')}
                    title={t('editor:seatingStatus.phaseWebTitle')}
                    onClick={onTogglePhaseWeb}
                    className={`flex w-full items-center justify-between gap-2 rounded-[2px] border px-2.5 py-1.5 text-[11px] transition-colors touch-manipulation ${
                      showPhaseWeb
                        ? 'border-[var(--brass)] bg-[var(--bg-deep)]/65 font-medium text-[var(--accent)]'
                        : 'border-[var(--line)] bg-[var(--bg-deep)]/40 text-[var(--ink)] hover:border-[var(--brass)]/70'
                    }`}
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <svg
                        aria-hidden="true"
                        width="11"
                        height="11"
                        viewBox="0 0 16 16"
                        fill="none"
                        className="shrink-0"
                      >
                        <path
                          d="M3 11.5Q8 2.5 13 10.5"
                          stroke="currentColor"
                          strokeWidth="1.35"
                          strokeLinecap="round"
                        />
                        <polygon points="3,9.8 4.7,11.5 3,13.2 1.3,11.5" fill="currentColor" />
                        <circle cx="13" cy="10.5" r="1.4" fill="currentColor" />
                      </svg>
                      <span>{t('editor:seatingStatus.phaseWebLabel')}</span>
                    </span>
                    <span className="text-[10px] text-[var(--ink-muted)] tabular-nums">
                      {phaseWebArcCount > 0
                        ? `${phaseWebArcCount}`
                        : showPhaseWeb
                          ? '✓'
                          : '—'}
                    </span>
                  </button>
                </div>
              )}
            </div>
          </GrimoirePopover>

          {isSheet && onCloseSheet && (
            <button
              type="button"
              onClick={onCloseSheet}
              data-testid="mobile-seating-sheet-close"
              aria-label={t('editor:seatingStatus.collapseAria')}
              className="btn-ghost min-h-8 shrink-0 px-2 py-1 text-xs font-medium text-[var(--ink-muted)] hover:text-[var(--ink)]"
            >
              {t('editor:seatingStatus.collapse')}
            </button>
          )}
        </div>
      </div>

      {hasAnyNightOrder &&
        effectiveNightFocus !== 'all' &&
        (focusedActors.length > 0 || exhaustedFocusedSlots.length > 0) && (
        <div
          data-testid="night-order-sequence-strip"
          className={`relative z-10 mb-2 flex flex-wrap items-center gap-1 rounded-[2px] border px-2 py-1.5 ${
            effectiveNightFocus === 'first'
              ? 'border-[var(--accent)]/35 bg-[var(--accent)]/[0.06]'
              : 'border-[var(--crystal)]/35 bg-[var(--crystal)]/[0.06]'
          }`}
        >
          {focusedActors.length > 0 ? (
            focusedActors.map((slot, idx) => {
              const { player, rank } = slot
              const { seatRoleLabel } = resolveSeatRoles(
                player,
                match.script.roles,
                locale,
              )
              const slotRoleName = localizeRoleName(slot.role, locale)
              const chipRoleLabel =
                slot.source === 'gained'
                  ? `${slotRoleName}${t('editor:seatingStatus.gainedSuffix')}`
                  : seatRoleLabel
              const isLogged = Boolean(slot.logged)
              const isSkipped = Boolean(slot.skipped)
              const isDead = Boolean(slot.dead)
              const isNext = Boolean(
                (nextActorSlotKey && slot.slotKey === nextActorSlotKey) ||
                  slot.isNext,
              )
              const handlePick = () => {
                if (onSelectNightActor) {
                  onSelectNightActor(player.id, {
                    slotKey: slot.slotKey,
                    roleId: slot.roleId,
                  })
                } else {
                  onSelectPlayer?.(player.id)
                }
              }
              const canQuickToggle = Boolean(
                statusSync && onUpdateStatusOverrides,
              )
              return (
                <span
                  key={slot.slotKey}
                  className="inline-flex items-center gap-0.5"
                >
                  <button
                    type="button"
                    onClick={handlePick}
                    data-testid={
                      slot.source === 'main'
                        ? `night-order-actor-${player.id}`
                        : `night-order-actor-${player.id}-${slot.roleId}`
                    }
                    data-slot-key={slot.slotKey}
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
                      role: chipRoleLabel,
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
                        gained={slot.source === 'gained'}
                        roleLabel={slotRoleName}
                        withTestId={false}
                      />
                      <span
                        className={`max-w-[7.5rem] truncate font-medium ${
                          isDead ? 'line-through opacity-65' : ''
                        }`}
                      >
                        {player.seatIndex + 1}.{player.name}
                      </span>
                      <span
                        className={`max-w-[6.5rem] truncate text-[10px] ${
                          slot.source === 'gained'
                            ? 'font-medium text-[var(--accent-soft)]'
                            : 'text-[var(--ink-muted)]'
                        }`}
                      >
                        {chipRoleLabel}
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
                  {canQuickToggle && (
                    <button
                      type="button"
                      data-testid={
                        slot.source === 'main'
                          ? `night-strip-remove-${player.id}`
                          : `night-strip-remove-${player.id}-${slot.roleId}`
                      }
                      aria-label={t('editor:seatingStatus.nightRemoveAria', {
                        name: player.name,
                        role: slotRoleName,
                      })}
                      title={t('editor:seatingStatus.nightRemoveAria', {
                        name: player.name,
                        role: slotRoleName,
                      })}
                      onClick={() =>
                        onUpdateStatusOverrides!(
                          toggleOnceAbilityOverride(
                            match,
                            player.id,
                            slot.abilityKey,
                            slot.exhausted,
                            slot.autoExhausted,
                          ),
                        )
                      }
                      className="inline-flex size-4 shrink-0 items-center justify-center rounded-[2px] text-[11px] leading-none text-[var(--ink-muted)] opacity-60 transition-opacity hover:bg-[var(--accent)]/12 hover:text-[var(--accent)] hover:opacity-100 focus-visible:opacity-100 touch-manipulation"
                    >
                      ×
                    </button>
                  )}
                  {idx < focusedActors.length - 1 && (
                    <span
                      aria-hidden="true"
                      className="px-0.5 text-[10px] text-[var(--ink-muted)]/60"
                    >
                      ›
                    </span>
                  )}
                </span>
              )
            })
          ) : (
            <span className="text-[11px] text-[var(--ink-muted)]">
              {t('editor:seatingStatus.nightQueueEmpty')}
            </span>
          )}

          {exhaustedFocusedSlots.length > 0 && (
            <>
              <button
                ref={mutedMenuTriggerRef}
                type="button"
                data-testid="night-order-muted-trigger"
                aria-label={t('editor:seatingStatus.mutedMenuAria')}
                aria-expanded={mutedMenuOpen}
                aria-haspopup="dialog"
                onClick={() => setMutedMenuOpen((v) => !v)}
                className="ml-auto inline-flex items-center gap-1 rounded-[2px] border border-[var(--line)]/85 bg-[var(--bg-elevated)]/80 px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)] tabular-nums transition-colors hover:border-[var(--brass)] hover:text-[var(--ink)] touch-manipulation"
              >
                <span>
                  {t('editor:seatingStatus.mutedMenuBtn', {
                    count: exhaustedFocusedSlots.length,
                  })}
                </span>
                <span aria-hidden="true" className="text-[9px]">
                  ▾
                </span>
              </button>

              <GrimoirePopover
                open={mutedMenuOpen && exhaustedFocusedSlots.length > 0}
                onOpenChange={setMutedMenuOpen}
                triggerRef={mutedMenuTriggerRef}
                align="right"
                widthClassName="w-64"
                role="dialog"
                ariaLabel={t('editor:seatingStatus.mutedMenuAria')}
                testId="night-order-exhausted-strip"
              >
                <div className="flex flex-wrap gap-1 p-0.5">
                  {exhaustedFocusedSlots.map((slot) => {
                    const slotRoleName = localizeRoleName(slot.role, locale)
                    const labelText = `${slot.player.seatIndex + 1}.${slot.player.name} ${slotRoleName}`
                    const content = (
                      <>
                        <NightOrderBadge
                          kind={effectiveNightFocus}
                          rank={slot.rank}
                          size={16}
                          exhausted
                          gained={slot.source === 'gained'}
                          roleLabel={slotRoleName}
                          withTestId={false}
                        />
                        <span className="max-w-[9rem] truncate line-through opacity-75">
                          {labelText}
                        </span>
                        {statusSync && onUpdateStatusOverrides ? (
                          <span
                            aria-hidden="true"
                            className="ml-auto text-[10px] text-[var(--brass)]"
                          >
                            ↺
                          </span>
                        ) : null}
                      </>
                    )
                    if (statusSync && onUpdateStatusOverrides) {
                      return (
                        <button
                          key={slot.slotKey}
                          type="button"
                          data-testid={
                            slot.source === 'main'
                              ? `night-strip-restore-${slot.player.id}`
                              : `night-strip-restore-${slot.player.id}-${slot.roleId}`
                          }
                          title={t('editor:seatingStatus.nightRestoreTitle')}
                          onClick={() => {
                            if (exhaustedFocusedSlots.length <= 1) {
                              setMutedMenuOpen(false)
                            }
                            onUpdateStatusOverrides(
                              toggleOnceAbilityOverride(
                                match,
                                slot.player.id,
                                slot.abilityKey,
                                true,
                                slot.autoExhausted,
                              ),
                            )
                          }}
                          className="flex w-full items-center gap-1.5 rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-deep)]/40 px-2 py-1 text-left text-[11px] text-[var(--ink-muted)] transition-colors hover:border-[var(--brass)] hover:bg-[var(--bg-elevated)] hover:text-[var(--ink)] touch-manipulation"
                        >
                          {content}
                        </button>
                      )
                    }
                    return (
                      <span
                        key={slot.slotKey}
                        className="flex w-full items-center gap-1.5 rounded-[2px] border border-[var(--line)]/60 bg-[var(--bg-deep)]/25 px-2 py-1 text-[11px] text-[var(--ink-muted)]"
                      >
                        {content}
                      </span>
                    )
                  })}
                </div>
              </GrimoirePopover>
            </>
          )}
        </div>
      )}

      {managingPlayer && statusSync && onUpdateStatusOverrides && (
        <div
          data-testid="seat-status-manager"
          className="relative z-10 mb-2 shrink-0 rounded-[2px] border border-[var(--brass)]/45 bg-[var(--bg-elevated)] p-2 shadow-xs"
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

            {managingNightAbilities.map((onceItem) => (
              <button
                key={onceItem.abilityKey}
                type="button"
                data-testid={`seat-status-toggle-once-${onceItem.abilityKey}`}
                aria-pressed={onceItem.exhausted}
                title={
                  onceItem.isOncePerGame
                    ? t('editor:seatingStatus.onceToggleTitle')
                    : t('editor:seatingStatus.nightToggleTitle')
                }
                onClick={() =>
                  onUpdateStatusOverrides(
                    toggleOnceAbilityOverride(
                      match,
                      managingPlayer.id,
                      onceItem.abilityKey,
                      onceItem.exhausted,
                      onceItem.autoExhausted,
                    ),
                  )
                }
                className={`rounded border px-2 py-1 text-[11px] transition touch-manipulation ${
                  onceItem.exhausted
                    ? 'border-[var(--ink-muted)]/50 bg-[var(--ink-muted)]/15 font-medium text-[var(--ink-muted)] line-through'
                    : 'border-[var(--brass)]/55 bg-[var(--bg-deep)] text-[var(--ink)] hover:border-[var(--brass)]'
                }`}
              >
                {onceItem.exhausted
                  ? t(
                      onceItem.isOncePerGame
                        ? 'editor:seatingStatus.onceUsedBtn'
                        : 'editor:seatingStatus.nightMutedBtn',
                      { role: onceItem.roleLabel },
                    )
                  : t(
                      onceItem.isOncePerGame
                        ? 'editor:seatingStatus.onceReadyBtn'
                        : 'editor:seatingStatus.nightActiveBtn',
                      { role: onceItem.roleLabel },
                    )}
              </button>
            ))}

            {managingHasFangGu && (
              <button
                type="button"
                data-testid="seat-status-toggle-fanggu-jump"
                aria-pressed={fangGuJumpState.used}
                title={t('editor:seatingStatus.fangGuJumpToggleTitle')}
                onClick={() =>
                  onUpdateStatusOverrides(
                    toggleGlobalFangGuJumpOverride(
                      match,
                      fangGuJumpState.used,
                      fangGuJumpState.autoUsed,
                    ),
                  )
                }
                className={`rounded border px-2 py-1 text-[11px] transition touch-manipulation ${
                  fangGuJumpState.used
                    ? 'border-[var(--ink-muted)]/50 bg-[var(--ink-muted)]/15 font-medium text-[var(--ink-muted)] line-through'
                    : 'border-[var(--accent)]/60 bg-[var(--bg-deep)] font-medium text-[var(--accent)] hover:border-[var(--accent)]'
                }`}
              >
                {fangGuJumpState.used
                  ? t('editor:seatingStatus.fangGuJumpUsedBtn')
                  : t('editor:seatingStatus.fangGuJumpReadyBtn')}
              </button>
            )}
          </div>

          {manageableCustomStatuses.length > 0 && (
            <div
              data-testid="seat-status-custom-list"
              className="mt-1.5 flex flex-wrap items-center gap-1 border-t border-[var(--line)]/60 pt-1.5"
            >
              <span className="mr-0.5 text-[10px] font-medium text-[var(--ink-muted)]">
                {t('editor:seatingStatus.customStatusesLabel')}
              </span>
              {manageableCustomStatuses.map(({ rawLabel, active }) => {
                const displayLabel = localizeCustomStatusLabel(rawLabel, locale)
                const colorSpec = resolveCustomStatusColor(
                  rawLabel,
                  statusSync.customStatusColors,
                )
                return (
                  <button
                    key={rawLabel}
                    type="button"
                    aria-pressed={active}
                    data-testid={`seat-status-toggle-custom-${rawLabel}`}
                    title={
                      active
                        ? t('editor:seatingStatus.customStatusActiveTitle')
                        : t('editor:seatingStatus.customStatusAddTitle')
                    }
                    style={
                      active
                        ? statusColorToActiveButtonStyle(colorSpec)
                        : undefined
                    }
                    onClick={() =>
                      onUpdateStatusOverrides(
                        togglePlayerStatusOverride(
                          match,
                          statusSync,
                          managingPlayer.id,
                          customStatusKey(rawLabel),
                        ),
                      )
                    }
                    className={
                      active
                        ? 'rounded-[2px] border px-2 py-1 text-[11px] transition-colors touch-manipulation'
                        : 'rounded-[2px] border border-dashed border-[var(--line-ornament)] bg-[var(--bg-deep)]/65 px-2 py-1 text-[11px] text-[var(--ink-muted)] transition-colors hover:border-[var(--brass)] hover:text-[var(--ink)] touch-manipulation'
                    }
                  >
                    {active ? `${displayLabel} ×` : `+ ${displayLabel}`}
                  </button>
                )
              })}
            </div>
          )}

          <form
            className="mt-1.5 flex gap-1.5"
            onSubmit={(e) => {
              e.preventDefault()
              const normalized = normalizeCustomStatusInput(customInput)
              if (!normalized) return
              onUpdateStatusOverrides(
                addPlayerCustomStatusOverride(
                  match,
                  statusSync,
                  managingPlayer.id,
                  normalized,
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
              className="min-w-0 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-1 text-xs text-[var(--ink)] placeholder:text-[var(--ink-muted)]/75 focus:border-[var(--brass)] focus:outline-none"
            />
            <button
              type="submit"
              data-testid="seat-status-custom-add"
              disabled={!normalizeCustomStatusInput(customInput)}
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
            phaseKind={
              effectiveNightFocus === 'first' ||
              effectiveNightFocus === 'other'
                ? 'night'
                : selectedPhase?.kind
            }
            nightOrder={nightOrder}
            nightSlotsByPlayerId={
              effectiveNightFocus === 'first'
                ? nightView.firstSlotsByPlayerId
                : effectiveNightFocus === 'other'
                  ? nightView.otherSlotsByPlayerId
                  : undefined
            }
            nightProgress={nightProgress}
            nextHighlightLayoutId={`night-next-card-${panelUid}`}
            narrativeArcs={narrativeArcs}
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
            const firstSlots = nightView.firstSlotsByPlayerId.get(player.id) ?? []
            const otherSlots = nightView.otherSlotsByPlayerId.get(player.id) ?? []
            const actsInFocusedNight =
              effectiveNightFocus === 'all'
                ? true
                : effectiveNightFocus === 'first'
                  ? firstSlots.some((s) => !s.exhausted)
                  : otherSlots.some((s) => !s.exhausted)
            const liveStatus = statusSync?.byPlayerId.get(player.id)
            return (
              <SeatStatusChip
                key={player.id}
                match={match}
                player={player}
                liveStatus={liveStatus}
                customStatusColors={statusSync?.customStatusColors}
                firstNightSlots={firstSlots}
                otherNightSlots={otherSlots}
                reserveFirstNightSlot={showFirstSlot}
                reserveOtherNightSlot={showOtherSlot}
                nightFocus={effectiveNightFocus}
                dimmedByNightFilter={!actsInFocusedNight}
                isNextNightActor={Boolean(nextActorId && player.id === nextActorId)}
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

      {(() => {
        const bluffIds = readMatchDemonBluffs(match)
        if (bluffIds.length === 0) return null
        const roleById = new Map(match.script.roles.map((r) => [r.id, r]))
        const bluffRoles = bluffIds
          .map((id) => roleById.get(id))
          .filter((r): r is NonNullable<typeof r> => Boolean(r))
          .map((r) => localizeRoleDef(r, locale))
        if (bluffRoles.length === 0) return null
        return (
          <div
            data-testid="seating-panel-bluffs"
            className="relative z-10 mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-[var(--line)]/70 pt-2"
          >
            <span className="text-[10px] font-semibold text-[var(--ink-muted)]">
              {t('editor:bluffs.readonlyLabel')}
            </span>
            {bluffRoles.map((role) => (
              <span
                key={role.id}
                className="inline-flex items-center gap-1 rounded-[2px] border border-[var(--line)]/80 bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium"
              >
                <RoleIcon role={role} size={16} />
                <span
                  style={{
                    color:
                      role.faction === 'outsider'
                        ? 'var(--crystal)'
                        : 'var(--ink)',
                  }}
                >
                  {role.name}
                </span>
              </span>
            ))}
          </div>
        )
      })()}
    </section>
  )
}

function SeatStatusChip({
  match,
  player,
  liveStatus,
  customStatusColors,
  firstNightSlots,
  otherNightSlots,
  reserveFirstNightSlot,
  reserveOtherNightSlot,
  nightFocus,
  dimmedByNightFilter,
  isNextNightActor = false,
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
  firstNightSlots: readonly NightGuidedSlotState[]
  otherNightSlots: readonly NightGuidedSlotState[]
  reserveFirstNightSlot: boolean
  reserveOtherNightSlot: boolean
  nightFocus: NightFocusMode
  dimmedByNightFilter: boolean
  isNextNightActor?: boolean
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
  const hasActiveFirst = firstNightSlots.some((s) => !s.exhausted)
  const hasActiveOther = otherNightSlots.some((s) => !s.exhausted)

  const focusHighlightClass =
    nightFocus === 'first' && hasActiveFirst
      ? 'border-[var(--accent)]/45 bg-[var(--accent)]/[0.07]'
      : nightFocus === 'other' && hasActiveOther
        ? 'border-[var(--crystal)]/45 bg-[var(--crystal)]/[0.07]'
        : ''

  const mainRow = (
    <>
      {reserveFirstNightSlot && (
        <span className="flex w-7 shrink-0 flex-col items-center justify-center gap-0.5">
          {firstNightSlots.length > 0 ? (
            firstNightSlots.map((slot) => (
              <NightOrderBadge
                key={slot.slotKey}
                kind="first"
                rank={slot.rank}
                size={slot.source === 'gained' ? 20 : 25}
                emphasized={nightFocus === 'first' && !slot.exhausted}
                logged={nightFocus === 'first' && slot.logged}
                exhausted={slot.exhausted}
                gained={slot.source === 'gained'}
                roleLabel={localizeRoleName(slot.role, locale)}
                withTestId={slot.source === 'main'}
              />
            ))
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
      {reserveOtherNightSlot && otherNightSlots.length > 0 && (
        <span className="flex w-7 shrink-0 flex-col items-center justify-center gap-0.5">
          {otherNightSlots.map((slot) => (
            <NightOrderBadge
              key={slot.slotKey}
              kind="other"
              rank={slot.rank}
              size={slot.source === 'gained' ? 20 : 25}
              emphasized={nightFocus === 'other' && !slot.exhausted}
              logged={nightFocus === 'other' && slot.logged}
              exhausted={slot.exhausted}
              gained={slot.source === 'gained'}
              roleLabel={localizeRoleName(slot.role, locale)}
              withTestId={slot.source === 'main'}
            />
          ))}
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
        className={`relative flex flex-col rounded-[2px] border transition-opacity ${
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
            className={`pointer-events-none absolute -inset-px z-0 rounded-[2px] border-2 ${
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
              className={`relative mr-1.5 inline-flex size-8 shrink-0 items-center justify-center rounded-[2px] border text-[var(--ink-muted)] transition-colors touch-manipulation sm:size-6 ${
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
                  className="inline-flex max-w-full items-center gap-1 rounded-[2px] border px-1.5 py-0.5 text-[10px] font-medium leading-none sm:gap-0.5"
                >
                  <span className="truncate">{item.label}</span>
                  {onRemoveStatus && (
                    <button
                      type="button"
                      aria-label={t('editor:seatingStatus.removePillAria', {
                        label: item.label,
                      })}
                      onClick={() => onRemoveStatus(item.key)}
                      className="ml-0.5 inline-flex size-5 shrink-0 items-center justify-center rounded-full opacity-75 hover:bg-black/10 hover:opacity-100 touch-manipulation sm:size-3 sm:opacity-70"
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

