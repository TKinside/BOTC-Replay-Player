import { useEffect, useRef, type Dispatch } from 'react'
import { animate } from 'motion/react'
import { formatPhaseLabel, type Match, type Phase, type RoleDef } from '@/domain'
import type {
  AbilitySuggestionReport,
  ConditionEvaluation,
} from '@/lib/abilitySuggestions'
import type { AbilityTruthHint } from '@/lib/abilityTruthHelper'
import type { PlayerStatusSyncResult } from '@/lib/playerStatusSync'
import type { EffectivePlayer, PlayerTimeline } from '@/lib/playerTimeline'
import type { CustomTextActionDef } from '@/registries'
import type {
  ClaimedAbilityContext,
  ComposerQuickNotePresets,
} from '../hooks/useRecordComposer'
import { useMotionEnabled } from '../hooks/useMotionLevel'
import { MOTION_DURATION, MOTION_EASE } from '../lib/motionPrefs'
import {
  isEditableEventTarget,
  matchesShortcutEvent,
  type LogShortcutMap,
} from '../lib/logShortcuts'
import type { NightGuidedProgress } from '../lib/nightGuidedFlow'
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
import { RecordGroupSteps } from './composer/RecordGroupSteps'
import { RecordLearnSteps } from './composer/RecordLearnSteps'
import { RecordPlayerSteps } from './composer/RecordPlayerSteps'
import { EventLogText } from './EventLogText'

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
  pendingTruthHint: AbilityTruthHint | null
  claimedAbilityContext: ClaimedAbilityContext | null
  chooseConditionEval: ConditionEvaluation | null
  inPlayRoleIds: ReadonlySet<string>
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
  pendingTruthHint,
  claimedAbilityContext,
  chooseConditionEval,
  inPlayRoleIds,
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
  const { session, recordPicker } = state
  const isEditing = Boolean(session?.editingEventId)
  const dialogRef = useRef<HTMLDivElement>(null)
  const stepRef = useRef<HTMLDivElement>(null)
  const prevStepKeyRef = useRef<string | null>(null)
  const motionOn = useMotionEnabled()
  const stepKey = session ? `${session.mode}:${recordPicker}` : null

  // Horizontal page-turn on wizard step change. Animates in place (no remount),
  // so step-local state and keyboard focus are preserved and input is never blocked.
  useEffect(() => {
    const prevKey = prevStepKeyRef.current
    prevStepKeyRef.current = stepKey
    const el = stepRef.current
    if (!motionOn || !el || prevKey === null || stepKey === null || prevKey === stepKey) {
      return
    }
    const controls = animate(
      el,
      { opacity: [0, 1], x: [12, 0] },
      { duration: MOTION_DURATION.feedback + 0.02, ease: MOTION_EASE },
    )
    controls.then(() => {
      // Clear residual transform so fixed-position descendants keep the viewport as containing block.
      el.style.transform = ''
      el.style.opacity = ''
    })
    return () => controls.stop()
  }, [stepKey, motionOn])

  useEffect(() => {
    if (!session) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return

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
        const backBtn = findBackButton(container)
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
  )
  const promptText = getComposerPromptText(state, {
    match,
    activePhasePlayers,
  })

  const isGroupOrGlobalStep =
    recordPicker === 'group-menu' ||
    recordPicker === 'group-submenu' ||
    recordPicker === 'group-player-target' ||
    recordPicker === 'group-role-picker' ||
    recordPicker === 'group-multi-role-picker' ||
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

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="phase-composer-title"
      data-testid="phase-composer-dialog"
      className="flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-[var(--line)] bg-[var(--bg-panel)] shadow-xl sm:max-h-[90dvh] sm:max-w-lg sm:rounded-xl"
      onClick={(e) => e.stopPropagation()}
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
                ? '编辑记录'
                : session.mode === 'image'
                  ? '添加图片'
                  : session.mode === 'custom'
                    ? '添加自定义文本'
                    : '添加记录'}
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
                切纯文本
              </button>
            )}
            {isEditing && onCancelEdit && (
              <button
                type="button"
                data-testid="composer-cancel-edit"
                onClick={onCancelEdit}
                className="btn-ghost min-h-9 shrink-0 px-2 text-xs text-[var(--ink-muted)]"
              >
                取消
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              title={
                isEditing
                  ? autoCommitOnClose
                    ? '关闭并保存修改'
                    : '关闭'
                  : autoCommitOnClose
                    ? '关闭并自动写入已填写内容'
                    : '关闭'
              }
              className="btn-ghost min-h-9 shrink-0 px-2 text-sm"
              aria-label="关闭"
            >
              关闭
            </button>
          </div>
        </div>

        {isEditing && (
          <label className="mt-2 flex items-center gap-2 text-xs text-[var(--ink-muted)]">
            <span className="shrink-0">所属阶段</span>
            <select
              data-testid="composer-edit-phase-select"
              value={session.phaseId}
              onChange={(e) =>
                dispatch({
                  type: 'SET_SESSION_PHASE_ID',
                  phaseId: e.target.value,
                })
              }
              className="min-h-8 min-w-0 flex-1 rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2 py-1 text-xs text-[var(--ink)]"
            >
              {match.phases.map((p) => (
                <option key={p.id} value={p.id}>
                  {formatPhaseLabel(p.kind, p.index)}
                </option>
              ))}
            </select>
          </label>
        )}

        {!isEditing && nightGuidedActive && nightProgress && (
          <div
            data-testid="night-guided-banner"
            className="mt-2 flex flex-wrap items-center justify-between gap-1.5 rounded-md border border-[var(--accent)]/35 bg-[var(--accent)]/[0.06] px-2.5 py-1.5 text-[11px]"
          >
            <div className="min-w-0 flex-1">
              <span className="font-medium text-[var(--accent)]">
                夜序连录 · {nightProgress.loggedCount}/
                {nightProgress.totalAliveCount}
              </span>
              {nightProgress.nextActor ? (
                <span className="ml-1.5 truncate text-[var(--ink-muted)]">
                  下一位：{nightProgress.nextActor.player.seatIndex + 1}.
                  {nightProgress.nextActor.player.name}
                </span>
              ) : (
                <span className="ml-1.5 text-[var(--good)]">
                  本夜存活顺位已全部处理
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
                  {nightGuidedAutoAdvance ? '✓ 写完跳下一位' : '写完不自动跳'}
                </button>
              )}
              {onSkipNightActor && nightProgress.actors.length > 1 && (
                <button
                  type="button"
                  data-testid="night-guided-skip-btn"
                  onClick={onSkipNightActor}
                  className="rounded border border-[var(--line)] bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] text-[var(--ink)] hover:border-[var(--brass)] touch-manipulation"
                >
                  跳过此位
                </button>
              )}
              {onFinishNightToDay && (
                <button
                  type="button"
                  data-testid="night-guided-finish-btn"
                  onClick={onFinishNightToDay}
                  className="rounded border border-[var(--brass)]/60 bg-[var(--bg-elevated)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink)] hover:border-[var(--brass)] touch-manipulation"
                >
                  进白天 ›
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {session.mode === 'record' ? (
          <>
            <div className="block text-xs text-[var(--ink-muted)]">
              记录内容
              <div
                className="mt-1 min-h-[4rem] w-full rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-2 text-base leading-snug text-[var(--ink)] sm:text-sm"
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
                      )}
                      roles={match.script.roles}
                      players={activePhasePlayers}
                    />
                  </span>
                ) : (
                  <span className="text-[var(--ink-muted)]">
                    请选择或输入记录内容…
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
              句号结尾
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
          onClick={() => {
            const container = dialogRef.current
            if (!container) return
            const backBtn = findBackButton(container)
            backBtn?.click()
          }}
          className="btn-secondary min-h-10 px-3 py-1.5 text-xs text-[var(--ink)]"
        >
          返回上步
        </button>
        {!isEditing && nightGuidedActive && onSkipNightActor && (
          <button
            type="button"
            onClick={onSkipNightActor}
            className="btn-secondary min-h-10 px-3 py-1.5 text-xs text-[var(--ink)]"
          >
            跳过此位
          </button>
        )}
        {isEditing && onCancelEdit && (
          <button
            type="button"
            onClick={onCancelEdit}
            className="btn-secondary min-h-10 px-3 py-1.5 text-xs text-[var(--ink)]"
          >
            取消
          </button>
        )}
        <button
          type="button"
          onClick={onClose}
          className="btn-ghost min-h-10 px-3 py-1.5 text-xs font-medium text-[var(--ink-muted)]"
        >
          {isEditing
            ? autoCommitOnClose
              ? '保存并关闭'
              : '关闭'
            : autoCommitOnClose
              ? '写入并关闭'
              : '关闭'}
        </button>
      </div>
    </div>
  )
}

function findBackButton(container: HTMLElement): HTMLButtonElement | null {
  const explicit = container.querySelector<HTMLButtonElement>(
    'button[data-composer-back="true"]:not(:disabled)',
  )
  if (explicit) return explicit
  const buttons = Array.from(
    container.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'),
  )
  for (let i = buttons.length - 1; i >= 0; i -= 1) {
    const label = buttons[i]?.textContent?.trim() ?? ''
    if (label.startsWith('返回')) {
      return buttons[i]!
    }
  }
  return null
}
