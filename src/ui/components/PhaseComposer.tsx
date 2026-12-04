import type { Dispatch } from 'react'
import type { Match, Phase, RoleDef } from '@/domain'
import type {
  AbilitySuggestionReport,
  ConditionEvaluation,
} from '@/lib/abilitySuggestions'
import type { PlayerStatusSyncResult } from '@/lib/playerStatusSync'
import type { EffectivePlayer, PlayerTimeline } from '@/lib/playerTimeline'
import type { CustomTextActionDef } from '@/registries'
import {
  formatRecordFinalText,
  PlayerActionIcon,
  type PlayerRecordActionId,
} from '../lib/playerRecordActions'
import {
  getComposerPromptText,
  getComposerSubtitleText,
  type RecordComposerAction,
  type RecordComposerState,
} from '../lib/recordComposerMachine'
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
  pendingPlayer: EffectivePlayer | undefined
  pendingPlayerEffectiveRole: RoleDef | undefined
  pendingAbilityReport: AbilitySuggestionReport
  chooseConditionEval: ConditionEvaluation | null
  inPlayRoleIds: ReadonlySet<string>
  learnNumberSuffixChips: readonly string[]
  previewText: string
  previewIcons: readonly PlayerRecordActionId[]
  onSelectDraftImages: (files: FileList | null) => void
  onClose: () => void
  variant?: 'docked' | 'modal'
  hideInlinePlayerGrid?: boolean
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
  pendingPlayer,
  pendingPlayerEffectiveRole,
  pendingAbilityReport,
  chooseConditionEval,
  inPlayRoleIds,
  learnNumberSuffixChips,
  previewText,
  previewIcons,
  onSelectDraftImages,
  onClose,
  variant = 'modal',
  hideInlinePlayerGrid = false,
}: PhaseComposerProps) {
  const { session, recordPicker } = state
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
    recordPicker === 'global-field-stats'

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

  const isDocked = variant === 'docked'

  return (
    <div
      role={isDocked ? 'region' : 'dialog'}
      aria-modal={isDocked ? undefined : 'true'}
      aria-labelledby="phase-composer-title"
      className={
        isDocked
          ? 'flex max-h-[55vh] flex-col overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--bg-panel)] shadow-md'
          : 'max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--bg-panel)] p-4 shadow-xl'
      }
      onClick={isDocked ? undefined : (e) => e.stopPropagation()}
    >
      <div
        className={
          isDocked
            ? 'flex shrink-0 items-start justify-between gap-3 border-b border-[var(--line)]/60 px-4 py-3'
            : 'mb-3 flex items-start justify-between gap-3'
        }
      >
        <div className="min-w-0">
          <h3
            id="phase-composer-title"
            className="text-base font-medium text-[var(--ink)]"
          >
            {session.mode === 'image'
              ? '添加图片'
              : session.mode === 'custom'
                ? '添加自定义文本'
                : '添加记录'}
          </h3>
          <p className="mt-0.5 truncate text-xs text-[var(--ink-muted)]">
            {subtitle}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="min-h-10 shrink-0 rounded-md px-2 text-sm text-[var(--ink-muted)] touch-manipulation hover:text-[var(--ink)]"
          aria-label="关闭"
        >
          {isDocked ? '收起' : '关闭'}
        </button>
      </div>

      <div
        className={
          isDocked ? 'min-h-0 flex-1 overflow-y-auto px-4 pt-3 pb-4' : ''
        }
      >
        {session.mode === 'record' ? (
          <>
            <div className="block text-xs text-[var(--ink-muted)]">
              记录内容
              <div
                className="mt-1 min-h-[4.5rem] w-full rounded-md border border-[var(--line)] bg-[var(--bg-deep)] px-2.5 py-2 text-base leading-snug text-[var(--ink)] sm:text-sm"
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

            <p className="mt-3 mb-2 text-xs text-[var(--ink-muted)]">
              {promptText}
            </p>

            {isGroupOrGlobalStep ? (
              <RecordGroupSteps
                match={match}
                timeline={timeline}
                state={state}
                dispatch={dispatch}
                activePhasePlayers={activePhasePlayers}
                sortedPlayers={sortedPlayers}
                groupedScriptRoles={groupedScriptRoles}
                hideInlinePlayerGrid={hideInlinePlayerGrid}
              />
            ) : isChooseStep ? (
              <RecordChooseSteps
                match={match}
                state={state}
                dispatch={dispatch}
                activePhasePlayers={activePhasePlayers}
                sortedPlayers={sortedPlayers}
                groupedScriptRoles={groupedScriptRoles}
                inPlayRoleIds={inPlayRoleIds}
                chooseConditionEval={chooseConditionEval}
                hideInlinePlayerGrid={hideInlinePlayerGrid}
              />
            ) : isLearnStep ? (
              <RecordLearnSteps
                match={match}
                state={state}
                dispatch={dispatch}
                activePhasePlayers={activePhasePlayers}
                sortedPlayers={sortedPlayers}
                groupedScriptRoles={groupedScriptRoles}
                learnNumberSuffixChips={learnNumberSuffixChips}
                hideInlinePlayerGrid={hideInlinePlayerGrid}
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
                pendingPlayer={pendingPlayer}
                pendingPlayerEffectiveRole={pendingPlayerEffectiveRole}
                pendingAbilityReport={pendingAbilityReport}
                onSelectDraftImages={onSelectDraftImages}
                hideInlinePlayerGrid={hideInlinePlayerGrid}
              />
            )}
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
    </div>
  )
}
