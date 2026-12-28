import { useEffect, useLayoutEffect, useRef, type Dispatch } from 'react'
import { animate, useIsPresent } from 'motion/react'
import { formatPhaseLabel, type Match, type Phase, type RoleDef } from '@/domain'
import type {
  AbilitySuggestion,
  AbilitySuggestionReport,
  ConditionEvaluation,
} from '@/lib/abilitySuggestions'
import type { AbilityTruthHint } from '@/lib/abilityTruthHelper'
import type { FangGuJumpState } from '@/lib/fangGu'
import type { PlayerStatusSyncResult } from '@/lib/playerStatusSync'
import type { EffectivePlayer, PlayerTimeline } from '@/lib/playerTimeline'
import { localizeRoleName } from '@/lib/roleLocalization'
import type { CustomTextActionDef } from '@/registries'
import type {
  ClaimedAbilityContext,
  ComposerQuickNotePresets,
  StorytellerAbilityContext,
} from '../hooks/useRecordComposer'
import { useLocale } from '../hooks/useLocale'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import {
  DIALOG_MOTION_TOKENS,
  resolveStepSlideDirection,
} from '../lib/dialogMotion'
import { MOTION_EASE } from '../lib/motionPrefs'
import {
  isEditableEventTarget,
  matchesShortcutEvent,
  type LogShortcutMap,
} from '../lib/logShortcuts'
import type { NightGuidedProgress } from '../lib/nightGuidedFlow'
import type { GroupEntityId } from '../lib/groupRecordActions'
import {
  formatRecordFinalText,
  PlayerActionIcon,
  type PlayerRecordActionId,
} from '../lib/playerRecordActions'
import {
  getComposerPromptText,
  getComposerSubtitleText,
  type ActiveActorSubject,
  type RecordComposerAction,
  type RecordComposerState,
} from '../lib/recordComposerMachine'
import type { NominateVoterRecordMode } from '../lib/recordFlowHistory'
import { CustomAndImageComposer } from './composer/CustomAndImageComposer'
import { RecordChooseSteps } from './composer/RecordChooseSteps'
import { RecordCustomActionStep } from './composer/RecordCustomActionStep'
import { RecordGroupSteps } from './composer/RecordGroupSteps'
import { RecordLearnSteps } from './composer/RecordLearnSteps'
import { RecordPlayerSteps } from './composer/RecordPlayerSteps'
import { EventLogText } from './EventLogText'
import { GrimoireDialogSurface } from './motion/GrimoireDialog'

export interface PhaseComposerProps {
  match: Match
  activePhase: Phase
  timeline: PlayerTimeline
  liveStatusSync: PlayerStatusSyncResult
  state: RecordComposerState
  dispatch: Dispatch<RecordComposerAction>
  activePhasePlayers: readonly EffectivePlayer[]
  sortedPlayers: readonly EffectivePlayer[]
  cognitiveOverrideRoles: readonly RoleDef[]
  groupedScriptRoles: [string, RoleDef[]][]
  customTextActions: readonly CustomTextActionDef[]
  finalCustomPreview: string
  activeSubject: ActiveActorSubject | null
  pendingPlayer: EffectivePlayer | undefined
  pendingPlayerEffectiveRole: RoleDef | undefined
  pendingAbilityReport: AbilitySuggestionReport
  fangGuJumpState?: FangGuJumpState
  pendingTruthHint: AbilityTruthHint | null
  claimedAbilityContext: ClaimedAbilityContext | null
  chooseConditionEval: ConditionEvaluation | null
  inPlayRoleIds: ReadonlySet<string>
  customQuickActionsCount?: number
  onManageCustomQuickActions?: () => void
  scriptGlobalQuickActionReport?: {
    primarySuggestions: AbilitySuggestion[]
    secondarySuggestions: AbilitySuggestion[]
  }
  scriptGlobalQuickActionsCount?: number
  onManageScriptGlobalQuickActions?: () => void
  groupQuickActionReport?: {
    primarySuggestions: AbilitySuggestion[]
    secondarySuggestions: AbilitySuggestion[]
  }
  groupQuickActionsCount?: number
  storytellerAbilityContext?: StorytellerAbilityContext | null
  onManageGroupQuickActions?: (groupId: GroupEntityId) => void
  onOpenAwardsModal?: () => void
  awardsLocked?: boolean
  onAwardsLockedClick?: () => void
  customRoleActionsManagerOpen?: boolean
  onSaveCustomTextAsQuickAction?: (draft: {
    text: string
    actorPlayerIds?: string[]
    targetPlayerIds?: string[]
  }) => void
  learnNumberSuffixChips: readonly string[]
  quickNotePresets: ComposerQuickNotePresets
  previewText: string
  previewIcons: readonly PlayerRecordActionId[]
  autoCommitOnClose?: boolean
  shortcuts: LogShortcutMap
  enableQuickPickDigits: boolean
  nightGuidedActive?: boolean
  nightGuidedAutoAdvance?: boolean
  nightProgress?: NightGuidedProgress | null
  onToggleNightGuidedAutoAdvance?: () => void
  onSkipNightActor?: () => void
  onFinishNightToDay?: () => void
  onRememberNominateVoterMode?: (mode: NominateVoterRecordMode) => void
  onSelectDraftImages: (files: FileList | null) => void
  onSwitchToRawEdit?: () => void
  onCancelEdit?: () => void
  onClose: () => void
}

export function PhaseComposer({
  match,
  activePhase,
  timeline,
  liveStatusSync,
  state,
  dispatch,
  activePhasePlayers,
  sortedPlayers,
  cognitiveOverrideRoles,
  groupedScriptRoles,
  customTextActions,
  finalCustomPreview,
  activeSubject,
  pendingPlayer,
  pendingPlayerEffectiveRole,
  pendingAbilityReport,
  fangGuJumpState,
  pendingTruthHint,
  claimedAbilityContext,
  chooseConditionEval,
  inPlayRoleIds,
  customQuickActionsCount = 0,
  onManageCustomQuickActions,
  scriptGlobalQuickActionReport,
  scriptGlobalQuickActionsCount = 0,
  onManageScriptGlobalQuickActions,
  groupQuickActionReport,
  groupQuickActionsCount = 0,
  storytellerAbilityContext = null,
  onManageGroupQuickActions,
  onOpenAwardsModal,
  awardsLocked = false,
  onAwardsLockedClick,
  customRoleActionsManagerOpen = false,
  onSaveCustomTextAsQuickAction,
  learnNumberSuffixChips,
  quickNotePresets,
  previewText,
  previewIcons,
  autoCommitOnClose,
  shortcuts,
  enableQuickPickDigits,
  nightGuidedActive = false,
  nightGuidedAutoAdvance = true,
  nightProgress,
  onToggleNightGuidedAutoAdvance,
  onSkipNightActor,
  onFinishNightToDay,
  onRememberNominateVoterMode,
  onSelectDraftImages,
  onSwitchToRawEdit,
  onCancelEdit,
  onClose,
}: PhaseComposerProps) {
  const { locale, t } = useLocale('composer')
  const { session, recordPicker } = state
  const isEditing = Boolean(session?.editingEventId)
  const isPresent = useIsPresent()
  const dialogRef = useRef<HTMLDivElement>(null)
  const bodyScrollRef = useRef<HTMLDivElement>(null)
  const stepRef = useRef<HTMLDivElement>(null)
  const prevStepMetaRef = useRef<{ key: string | null; depth: number }>({
    key: null,
    depth: state.recordStepHistory.length,
  })
  const motionOn = useMotionEnabled()
  const stepKey = session ? `${session.mode}:${recordPicker}` : null
  const stepDepth = state.recordStepHistory.length

  useLayoutEffect(() => {
    if (bodyScrollRef.current) {
      bodyScrollRef.current.scrollTop = 0
    }
  }, [stepKey])

  // Directional horizontal page-turn on wizard step change (forward +x, back -x).
  // Animates in place (no remount), preserving local focus and clearing transforms afterwards.
  useEffect(() => {
    const prev = prevStepMetaRef.current
    prevStepMetaRef.current = { key: stepKey, depth: stepDepth }
    const el = stepRef.current
    if (
      !motionOn ||
      !el ||
      prev.key === null ||
      stepKey === null ||
      prev.key === stepKey
    ) {
      return
    }
    const dir = resolveStepSlideDirection(prev.depth, stepDepth)
    const controls = animate(
      el,
      {
        opacity: [0, 1],
        x: [dir * DIALOG_MOTION_TOKENS.stepSlideOffsetPx, 0],
      },
      { duration: DIALOG_MOTION_TOKENS.stepSlideDuration, ease: MOTION_EASE },
    )
    controls.then(() => {
      // Clear residual transform so fixed-position descendants keep the viewport as containing block.
      el.style.transform = ''
      el.style.opacity = ''
    })
    return () => controls.stop()
  }, [stepKey, stepDepth, motionOn])

  useEffect(() => {
    if (!session || !isPresent || customRoleActionsManagerOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return

      const container = dialogRef.current
      if (!container) return

      if (matchesShortcutEvent(e, shortcuts.commitRecord)) {
        const primaryBtn = container.querySelector<HTMLButtonElement>(
          'button.btn-primary:not(:disabled), button[data-composer-primary-submit="true"]:not(:disabled)',
        )
        if (primaryBtn) {
          e.preventDefault()
          e.stopPropagation()
          primaryBtn.click()
        }
        return
      }

      if (
        nightGuidedActive &&
        onSkipNightActor &&
        matchesShortcutEvent(e, shortcuts.skipNightActor)
      ) {
        e.preventDefault()
        e.stopPropagation()
        onSkipNightActor()
        return
      }

      if (isEditableEventTarget(e.target)) return

      if (matchesShortcutEvent(e, shortcuts.stepBack)) {
        const backBtn = findComposerBackButton(container)
        if (backBtn) {
          e.preventDefault()
          e.stopPropagation()
          backBtn.click()
        }
        return
      }

      if (
        enableQuickPickDigits &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        !e.shiftKey &&
        /^[1-9]$/.test(e.key)
      ) {
        const pickBtn = container.querySelector<HTMLButtonElement>(
          `button[data-quick-pick-index="${e.key}"]:not(:disabled)`,
        )
        if (pickBtn) {
          e.preventDefault()
          e.stopPropagation()
          pickBtn.click()
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    session,
    isPresent,
    customRoleActionsManagerOpen,
    shortcuts,
    enableQuickPickDigits,
    nightGuidedActive,
    onSkipNightActor,
  ])

  if (!session) return null

  const subtitle = getComposerSubtitleText(
    state,
    { match, activePhasePlayers },
    activePhase,
    locale,
  )
  const promptText = getComposerPromptText(
    state,
    {
      match,
      activePhasePlayers,
    },
    locale,
  )

  const isGroupOrGlobalStep =
    recordPicker === 'group-menu' ||
    recordPicker === 'group-submenu' ||
    recordPicker === 'group-player-target' ||
    recordPicker === 'group-role-picker' ||
    recordPicker === 'group-multi-role-picker' ||
    recordPicker === 'group-award-picker' ||
    recordPicker === 'group-storyteller-ability' ||
    recordPicker === 'global-announce-winner' ||
    recordPicker === 'global-announce-winner-custom' ||
    recordPicker === 'global-field-stats' ||
    recordPicker === 'global-field-stats-today-votes'

  const isChooseStep =
    recordPicker === 'choose' ||
    recordPicker === 'choose-players' ||
    recordPicker === 'choose-player-role-target' ||
    recordPicker === 'choose-role' ||
    recordPicker === 'choose-player-role-role' ||
    recordPicker === 'choose-custom'

  const isLearnStep =
    recordPicker === 'learn' ||
    recordPicker === 'learn-number' ||
    recordPicker === 'learn-yes-no' ||
    recordPicker === 'learn-player-is-role-target' ||
    recordPicker === 'learn-two-players-targets' ||
    recordPicker === 'learn-player-is-role-role' ||
    recordPicker === 'learn-two-players-role' ||
    recordPicker === 'learn-players' ||
    recordPicker === 'learn-roles' ||
    recordPicker === 'learn-alignment' ||
    recordPicker === 'learn-custom'

  const isCustomQuickActionStep = recordPicker === 'custom-quick-action'

  const canGoBack =
    session.mode === 'image'
      ? false
      : session.mode === 'custom'
        ? Boolean(
            session.returnToGroup ||
              session.returnToPlayerId ||
              session.returnToMultiPlayerIds?.length,
          )
        : recordPicker === 'root'
          ? false
          : recordPicker === 'ready'
            ? state.recordStepHistory.length > 0
            : true

  return (
    <GrimoireDialogSurface
      variant="sheet"
      zIndexClass="z-40"
      panelRef={dialogRef}
      ariaLabelledBy="phase-composer-title"
      testId="phase-composer-dialog"
      onBackdropClick={onClose}
      panelClassName="flex max-h-[92dvh] w-full flex-col overflow-hidden sm:max-h-[90dvh] sm:max-w-lg"
    >
      <div className="shrink-0 px-4 pt-2.5 pb-2 sm:pt-4">
        <div
          aria-hidden="true"
          className="mx-auto mb-2 h-1 w-10 rounded-full bg-[var(--line)] sm:hidden"
        />
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <h3 id="phase-composer-title" className="heading-card">
              {isEditing
                ? t('modal.editTitle')
                : session.mode === 'image'
                  ? t('modal.addImageTitle')
                  : session.mode === 'custom'
                    ? t('modal.addCustomTitle')
                    : t('modal.title')}
            </h3>
            <p className="mt-0.5 truncate text-xs text-[var(--ink-muted)]">
              {subtitle}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {isEditing && onSwitchToRawEdit && (
              <button
                type="button"
                data-testid="composer-switch-to-raw-edit"
                onClick={onSwitchToRawEdit}
                className="btn-ghost min-h-9 shrink-0 px-2 text-xs text-[var(--ink-muted)]"
              >
                {t('modal.switchPlainText')}
              </button>
            )}
            {isEditing && onCancelEdit && (
              <button
                type="button"
                data-testid="composer-cancel-edit"
                onClick={onCancelEdit}
                className="btn-ghost min-h-9 shrink-0 px-2 text-xs text-[var(--ink-muted)]"
              >
                {t('modal.cancel')}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              title={
                isEditing
                  ? autoCommitOnClose
                    ? t('modal.closeAndSave')
                    : t('modal.close')
                  : autoCommitOnClose
                    ? t('modal.closeAndAutoCommit')
                    : t('modal.close')
              }
              className="btn-ghost min-h-9 shrink-0 px-2 text-sm"
              aria-label={t('modal.close')}
            >
              {t('modal.close')}
            </button>
          </div>
        </div>

        {isEditing && (
          <label className="mt-2 flex items-center gap-2 text-xs text-[var(--ink-muted)]">
            <span className="shrink-0">{t('modal.phaseLabel')}</span>
            <select
              data-testid="composer-edit-phase-select"
              value={session.phaseId}
              onChange={(e) =>
                dispatch({
                  type: 'SET_SESSION_PHASE_ID',
                  phaseId: e.target.value,
                })
              }
              className="min-h-8 min-w-0 flex-1 rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-1 text-xs text-[var(--ink)]"
            >
              {match.phases.map((p) => (
                <option key={p.id} value={p.id}>
                  {formatPhaseLabel(p.kind, p.index, locale)}
                </option>
              ))}
            </select>
          </label>
        )}

        {!isEditing && nightGuidedActive && nightProgress && (
          <div
            data-testid="night-guided-banner"
            className="mt-2 flex flex-wrap items-center justify-between gap-1.5 rounded-[2px] border border-[var(--accent)]/35 bg-[var(--accent)]/[0.06] px-2.5 py-1.5 text-[11px]"
          >
            <div className="min-w-0 flex-1">
              <span className="font-medium text-[var(--accent)]">
                {t('modal.nightGuidedProgress', {
                  logged: nightProgress.loggedCount,
                  total: nightProgress.totalAliveCount,
                })}
              </span>
              {nightProgress.nextActor ? (
                <span className="ml-1.5 truncate text-[var(--ink-muted)]">
                  {nightProgress.nextActor.source === 'gained'
                    ? t('modal.nextActorWithRole', {
                        seat: nightProgress.nextActor.player.seatIndex + 1,
                        name: nightProgress.nextActor.player.name,
                        role: localizeRoleName(
                          nightProgress.nextActor.role,
                          locale,
                        ),
                      })
                    : t('modal.nextActor', {
                        seat: nightProgress.nextActor.player.seatIndex + 1,
                        name: nightProgress.nextActor.player.name,
                      })}
                </span>
              ) : (
                <span className="ml-1.5 text-[var(--good)]">
                  {t('modal.nightGuidedDone')}
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {onToggleNightGuidedAutoAdvance && (
                <button
                  type="button"
                  data-testid="night-guided-auto-toggle"
                  aria-pressed={nightGuidedAutoAdvance}
                  onClick={onToggleNightGuidedAutoAdvance}
                  className={`rounded border px-1.5 py-0.5 text-[10px] transition touch-manipulation ${
                    nightGuidedAutoAdvance
                      ? 'border-[var(--accent)] bg-[var(--bg-elevated)] font-medium text-[var(--accent)]'
                      : 'border-[var(--line)] bg-[var(--bg-deep)] text-[var(--ink-muted)]'
                  }`}
                >
                  {nightGuidedAutoAdvance
                    ? t('modal.autoAdvanceOn')
                    : t('modal.autoAdvanceOff')}
                </button>
              )}
              {onSkipNightActor && nightProgress.actors.length > 1 && (
                <button
                  type="button"
                  data-testid="night-guided-skip-btn"
                  onClick={onSkipNightActor}
                  className="rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--ink)] hover:border-[var(--brass)] touch-manipulation"
                >
                  {t('modal.skipActor')}
                </button>
              )}
              {onFinishNightToDay && (
                <button
                  type="button"
                  data-testid="night-guided-finish-btn"
                  onClick={onFinishNightToDay}
                  className="rounded border border-[var(--brass)]/60 bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink)] hover:border-[var(--brass)] touch-manipulation"
                >
                  {t('modal.enterDay')}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div
        ref={bodyScrollRef}
        className="min-h-0 flex-1 overflow-y-auto px-4 pb-4"
      >
        {session.mode === 'record' ? (
          <>
            <div className="block text-xs text-[var(--ink-muted)]">
              {t('modal.recordContentLabel')}
              <div
                className="mt-1 min-h-[4rem] w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-2 text-base leading-snug text-[var(--ink)] sm:text-sm"
                aria-live="polite"
              >
                {previewText.trim() ? (
                  <span className="inline-flex flex-wrap items-center gap-1">
                    {previewIcons.map((iconId) => (
                      <PlayerActionIcon
                        key={iconId}
                        id={iconId}
                        className="size-3.5 text-[var(--accent-soft)]"
                      />
                    ))}
                    <EventLogText
                      text={formatRecordFinalText(
                        previewText,
                        state.endWithPeriod,
                        locale,
                      )}
                      roles={match.script.roles}
                      players={activePhasePlayers}
                    />
                  </span>
                ) : (
                  <span className="text-[var(--ink-muted)]">
                    {t('modal.contentPlaceholder')}
                  </span>
                )}
              </div>
            </div>
            <label className="mt-2 flex items-center gap-2 text-xs text-[var(--ink-muted)]">
              <input
                type="checkbox"
                checked={state.endWithPeriod}
                onChange={(e) =>
                  dispatch({
                    type: 'SET_END_WITH_PERIOD',
                    endWithPeriod: e.target.checked,
                  })
                }
                className="size-4 accent-[var(--accent)]"
              />
              {t('modal.endWithPeriod')}
            </label>

            <p className="mt-2.5 mb-2 text-xs text-[var(--ink-muted)]">
              {promptText}
            </p>

            <div ref={stepRef}>
            {isGroupOrGlobalStep ? (
              <RecordGroupSteps
                match={match}
                timeline={timeline}
                liveStatusSync={liveStatusSync}
                state={state}
                dispatch={dispatch}
                activePhasePlayers={activePhasePlayers}
                sortedPlayers={sortedPlayers}
                groupedScriptRoles={groupedScriptRoles}
                showQuickDigits={enableQuickPickDigits}
                groupQuickActionReport={groupQuickActionReport}
                groupQuickActionsCount={groupQuickActionsCount}
                storytellerAbilityContext={storytellerAbilityContext}
                onManageGroupQuickActions={onManageGroupQuickActions}
                onOpenAwardsModal={onOpenAwardsModal}
                awardsLocked={awardsLocked}
                onAwardsLockedClick={onAwardsLockedClick}
              />
            ) : isChooseStep ? (
              <RecordChooseSteps
                match={match}
                liveStatusSync={liveStatusSync}
                state={state}
                dispatch={dispatch}
                activePhasePlayers={activePhasePlayers}
                sortedPlayers={sortedPlayers}
                groupedScriptRoles={groupedScriptRoles}
                inPlayRoleIds={inPlayRoleIds}
                chooseConditionEval={chooseConditionEval}
                fangGuJumpState={fangGuJumpState}
                pendingTruthHint={pendingTruthHint}
                quickNotePresets={quickNotePresets}
                showQuickDigits={enableQuickPickDigits}
              />
            ) : isLearnStep ? (
              <RecordLearnSteps
                match={match}
                liveStatusSync={liveStatusSync}
                state={state}
                dispatch={dispatch}
                activePhasePlayers={activePhasePlayers}
                sortedPlayers={sortedPlayers}
                groupedScriptRoles={groupedScriptRoles}
                learnNumberSuffixChips={learnNumberSuffixChips}
                pendingTruthHint={pendingTruthHint}
                quickNotePresets={quickNotePresets}
                showQuickDigits={enableQuickPickDigits}
              />
            ) : isCustomQuickActionStep ? (
              <RecordCustomActionStep
                match={match}
                state={state}
                dispatch={dispatch}
                sortedPlayers={sortedPlayers}
                groupedScriptRoles={groupedScriptRoles}
                showQuickDigits={enableQuickPickDigits}
              />
            ) : (
              <RecordPlayerSteps
                match={match}
                timeline={timeline}
                liveStatusSync={liveStatusSync}
                state={state}
                dispatch={dispatch}
                activePhasePlayers={activePhasePlayers}
                sortedPlayers={sortedPlayers}
                groupedScriptRoles={groupedScriptRoles}
                cognitiveOverrideRoles={cognitiveOverrideRoles}
                activeSubject={activeSubject}
                pendingPlayer={pendingPlayer}
                pendingPlayerEffectiveRole={pendingPlayerEffectiveRole}
                pendingAbilityReport={pendingAbilityReport}
                pendingTruthHint={pendingTruthHint}
                claimedAbilityContext={claimedAbilityContext}
                customQuickActionsCount={customQuickActionsCount}
                onManageCustomQuickActions={onManageCustomQuickActions}
                scriptGlobalQuickActionReport={scriptGlobalQuickActionReport}
                scriptGlobalQuickActionsCount={scriptGlobalQuickActionsCount}
                onManageScriptGlobalQuickActions={
                  onManageScriptGlobalQuickActions
                }
                showQuickDigits={enableQuickPickDigits}
                onRememberNominateVoterMode={onRememberNominateVoterMode}
                onSelectDraftImages={onSelectDraftImages}
              />
            )}
            </div>
          </>
        ) : (
          <CustomAndImageComposer
            match={match}
            state={state}
            dispatch={dispatch}
            activePhasePlayers={activePhasePlayers}
            sortedPlayers={sortedPlayers}
            customTextActions={customTextActions}
            finalCustomPreview={finalCustomPreview}
            onSelectDraftImages={onSelectDraftImages}
            onSaveAsQuickAction={onSaveCustomTextAsQuickAction}
          />
        )}
      </div>

      {/* Mobile sticky thumb action footer */}
      <div
        data-testid="mobile-composer-thumb-bar"
        className="flex shrink-0 items-center justify-between gap-2 border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] sm:hidden"
      >
        <button
          type="button"
          data-testid="mobile-composer-back-btn"
          disabled={!canGoBack}
          onClick={() => {
            const container = dialogRef.current
            if (!container) return
            const backBtn = findComposerBackButton(container)
            backBtn?.click()
          }}
          className="btn-secondary min-h-10 px-3 py-1.5 text-xs text-[var(--ink)] disabled:opacity-40"
        >
          {t('modal.backStep')}
        </button>
        {!isEditing && nightGuidedActive && onSkipNightActor && (
          <button
            type="button"
            onClick={onSkipNightActor}
            className="btn-secondary min-h-10 px-3 py-1.5 text-xs text-[var(--ink)]"
          >
            {t('modal.skipActor')}
          </button>
        )}
        {isEditing && onCancelEdit && (
          <button
            type="button"
            onClick={onCancelEdit}
            className="btn-secondary min-h-10 px-3 py-1.5 text-xs text-[var(--ink)]"
          >
            {t('modal.cancel')}
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="btn-ghost min-h-10 px-3 py-1.5 text-xs font-medium text-[var(--ink-muted)]"
        >
          {isEditing
            ? autoCommitOnClose
              ? t('modal.saveAndClose')
              : t('modal.close')
            : autoCommitOnClose
              ? t('modal.commitAndClose')
              : t('modal.close')}
        </button>
      </div>
    </GrimoireDialogSurface>
  )
}

function findComposerBackButton(
  container: HTMLElement,
): HTMLButtonElement | null {
  const isInsideThumbBar = (btn: HTMLButtonElement) =>
    Boolean(btn.closest('[data-testid="mobile-composer-thumb-bar"]'))

  const explicitButtons = Array.from(
    container.querySelectorAll<HTMLButtonElement>(
      'button[data-composer-back="true"]:not(:disabled)',
    ),
  )
  for (const btn of explicitButtons) {
    if (!isInsideThumbBar(btn)) return btn
  }

  const buttons = Array.from(
    container.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
  )
  for (let i = buttons.length - 1; i >= 0; i -= 1) {
    const btn = buttons[i]!
    if (isInsideThumbBar(btn)) continue
    const label = btn.textContent?.trim() ?? ''
    if (
      label.startsWith('返回') ||
      label === 'Back' ||
      label.startsWith('Back to ') ||
      label === 'Previous Step'
    ) {
      return btn
    }
  }
  return null
}
