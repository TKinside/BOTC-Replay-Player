import type { Dispatch } from 'react'
import type { Match, RoleDef } from '@/domain'
import type { ConditionEvaluation } from '@/lib/abilitySuggestions'
import type { AbilityTruthHint } from '@/lib/abilityTruthHelper'
import { listCognitiveOverrideRoles } from '@/lib/cognitiveOverride'
import { resolvePlayerMentionColor } from '@/lib/customTextCompose'
import {
  isTrueOutsider,
  resolveEffectiveTrueRole,
  type FangGuChooseEffectMode,
  type FangGuJumpState,
} from '@/lib/fangGu'
import type { PlayerStatusSyncResult } from '@/lib/playerStatusSync'
import type { EffectivePlayer } from '@/lib/playerTimeline'
import { localizeRoleName } from '@/lib/roleLocalization'
import type { ComposerQuickNotePresets } from '../../hooks/useRecordComposer'
import { useLocale } from '../../hooks/useLocale'
import { getFactionLabel } from '../../lib/factionColor'
import { getChooseOptions } from '../../lib/playerRecordActions'
import {
  isChooseFangGuFollowUp,
  isChooseTargetEffectFollowUp,
  isChooseWizardFollowUp,
  playerOptionLabel,
  type RecordComposerAction,
  type RecordComposerState,
} from '../../lib/recordComposerMachine'
import { RoleChip } from '../RoleChip'
import { RoleMentionInput } from '../RoleMentionInput'
import { CompactSeatGrid } from './CompactSeatGrid'
import { QuickPresetChips } from './QuickPresetChips'
import { RoleChangeOverridePanel } from './RoleChangeOverridePanel'
import { TruthHelperBanner } from './TruthHelperBanner'

interface Props {
  match: Match
  liveStatusSync: PlayerStatusSyncResult
  state: RecordComposerState
  dispatch: Dispatch<RecordComposerAction>
  activePhasePlayers: readonly EffectivePlayer[]
  sortedPlayers: readonly EffectivePlayer[]
  groupedScriptRoles: [string, RoleDef[]][]
  inPlayRoleIds: ReadonlySet<string>
  chooseConditionEval: ConditionEvaluation | null
  fangGuJumpState?: FangGuJumpState
  pendingTruthHint?: AbilityTruthHint | null
  quickNotePresets?: ComposerQuickNotePresets
  showQuickDigits?: boolean
}

export function RecordChooseSteps({
  match,
  liveStatusSync,
  state,
  dispatch,
  activePhasePlayers,
  sortedPlayers,
  groupedScriptRoles,
  inPlayRoleIds,
  chooseConditionEval,
  fangGuJumpState,
  pendingTruthHint,
  quickNotePresets,
  showQuickDigits = false,
}: Props) {
  const { locale, t } = useLocale('composer')
  const { pending, abilityChain, recordPicker } = state
  const isEditing = Boolean(state.session?.editingEventId)
  const chooseOptions = getChooseOptions(locale)

  if (recordPicker === 'choose') {
    return (
      <div className="overflow-hidden rounded-[2px] border border-[var(--line)]">
        {chooseOptions.map((opt, i) => (
          <button
            key={opt.id}
            type="button"
            data-quick-pick-index={i < 9 ? i + 1 : undefined}
            onClick={() => dispatch({ type: 'PICK_CHOOSE_OPTION', option: opt })}
            className={`flex min-h-12 w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm text-[var(--ink)] touch-manipulation ${
              i > 0 ? 'border-t border-[var(--line)]' : ''
            } bg-[var(--bg-deep)]/40`}
          >
            <span className="min-w-0">
              <span className="block">{opt.label}</span>
              {opt.hint && (
                <span className="block text-[11px] text-[var(--ink-muted)]">
                  {opt.hint}
                </span>
              )}
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              {showQuickDigits && i < 9 && (
                <kbd className="hidden rounded border border-[var(--line)] bg-[var(--bg-panel)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)] lg:inline-flex">
                  {i + 1}
                </kbd>
              )}
              <span aria-hidden className="text-xs text-[var(--ink-muted)]">
                ›
              </span>
            </span>
          </button>
        ))}
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'player-from-choose',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {t('chooseSteps.backToActions')}
        </button>
      </div>
    )
  }

  if (recordPicker === 'choose-players') {
    const {
      chooseFollowUp,
      chooseExpectedCount,
      chooseSyncTargetEffect,
      chooseFangGuMode,
      chooseSuppressAutoSync,
    } = abilityChain
    const isFangGuPanel = !pending.claimActionMode && isChooseFangGuFollowUp(chooseFollowUp)
    const fangGuJumpUsed = Boolean(fangGuJumpState?.used)
    const singleTarget =
      pending.choosePlayerIds.length === 1
        ? sortedPlayers.find((p) => p.id === pending.choosePlayerIds[0])
        : undefined
    const targetTrueRole = resolveEffectiveTrueRole(singleTarget, match.script.roles)
    const targetRoleLabel = targetTrueRole
      ? localizeRoleName(targetTrueRole, locale)
      : ''
    const targetIsOutsider = isTrueOutsider(singleTarget, match.script.roles)
    const isDrunkOutsider = Boolean(
      singleTarget?.cognitiveOverrideRoleId && targetIsOutsider,
    )
    const fangGuReason = chooseSuppressAutoSync
      ? t('chooseSteps.fangGuReasonImpaired')
      : pending.choosePlayerIds.length === 0
        ? t('chooseSteps.fangGuReasonPickPrompt')
        : pending.choosePlayerIds.length > 1
          ? t('chooseSteps.fangGuReasonPickOne')
          : targetIsOutsider && !fangGuJumpUsed
            ? isDrunkOutsider
              ? t('chooseSteps.fangGuReasonJumpDrunk', { role: targetRoleLabel })
              : t('chooseSteps.fangGuReasonJumpOutsider', {
                  role: targetRoleLabel,
                })
            : targetIsOutsider && fangGuJumpUsed
              ? t('chooseSteps.fangGuReasonKillUsed', { role: targetRoleLabel })
              : t('chooseSteps.fangGuReasonKillNormal')
    const fangGuModes: readonly { id: FangGuChooseEffectMode; label: string; testId: string }[] = [
      { id: 'jump', label: t('chooseSteps.fangGuModeJump'), testId: 'fanggu-mode-jump' },
      { id: 'kill', label: t('chooseSteps.fangGuModeKill'), testId: 'fanggu-mode-kill' },
      { id: 'none', label: t('chooseSteps.fangGuModeNone'), testId: 'fanggu-mode-none' },
    ]
    return (
      <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
        {pendingTruthHint ? (
          <div className="mb-2.5">
            <TruthHelperBanner hint={pendingTruthHint} compact />
          </div>
        ) : null}
        <div className="mb-2 flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
          <span>
            {t('chooseSteps.selectedPlayersCount', {
              count: `${pending.choosePlayerIds.length}${chooseExpectedCount !== null ? ` / ${chooseExpectedCount}` : ''}`,
            })}
            {isChooseWizardFollowUp(chooseFollowUp) &&
              !chooseFollowUp.condition &&
              chooseExpectedCount !== null &&
              !pending.chooseNoteText.trim() && (
                <span className="ml-1.5 text-[11px] text-[var(--accent-soft)]">
                  {t('chooseSteps.autoAdvanceHint')}
                </span>
              )}
          </span>
          {pending.choosePlayerIds.length > 0 && (
            <button
              type="button"
              onClick={() => dispatch({ type: 'CLEAR_CHOOSE_PLAYERS' })}
              className="text-[var(--accent-soft)] touch-manipulation"
            >
              {t('chooseSteps.clearSelection')}
            </button>
          )}
        </div>
        <div className="grid max-h-56 grid-cols-2 gap-1.5 overflow-y-auto pr-0.5 sm:grid-cols-3">
          {sortedPlayers.map((p) => {
            const selected = pending.choosePlayerIds.includes(p.id)
            const role = match.script.roles.find((r) => r.id === p.roleId)
            const color = resolvePlayerMentionColor(
              role,
              p.alignment,
              p.alignmentColor,
            )
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={selected}
                onClick={() =>
                  dispatch({ type: 'TOGGLE_CHOOSE_PLAYER', playerId: p.id })
                }
                className={`flex min-h-10 items-center justify-between gap-2 rounded-[2px] border px-2.5 py-1.5 text-left text-xs touch-manipulation transition ${
                  selected
                    ? 'border-[var(--accent-soft)] bg-[var(--bg-elevated)] font-medium'
                    : 'border-[var(--line)] bg-[var(--bg-panel)]'
                }`}
              >
                <span
                  className="truncate"
                  style={color ? { color } : undefined}
                >
                  {playerOptionLabel(match, p, locale)}
                </span>
                {selected && (
                  <span className="shrink-0 text-[10px] text-[var(--accent-soft)]">
                    #{pending.choosePlayerIds.indexOf(p.id) + 1}
                  </span>
                )}
              </button>
            )
          })}
        </div>
        {isChooseWizardFollowUp(chooseFollowUp) && chooseFollowUp.condition && (
          <div className="mt-3 rounded-[2px] border border-[var(--accent-soft)]/35 bg-[var(--bg-elevated)]/70 px-2.5 py-2 text-xs text-[var(--ink-muted)]">
            <span className="font-medium text-[var(--accent-soft)]">
              {t('chooseSteps.conditionActive', {
                label: chooseFollowUp.condition.label,
              })}
            </span>
            <p className="mt-0.5 text-[11px] leading-relaxed">
              {t('chooseSteps.conditionHint')}
            </p>
          </div>
        )}
        {isFangGuPanel && (
          <div
            data-testid="fanggu-effect-panel"
            className={`mt-3 rounded-[2px] border px-2.5 py-2 transition-colors ${
              chooseFangGuMode === 'jump'
                ? 'border-[var(--accent)]/55 bg-[var(--accent)]/[0.06]'
                : 'border-[var(--brass)]/45 bg-[var(--bg-elevated)]/80'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
              <span
                data-testid="fanggu-global-status"
                className={`font-medium ${
                  fangGuJumpUsed ? 'text-[var(--ink-muted)]' : 'text-[var(--accent)]'
                }`}
              >
                {fangGuJumpUsed
                  ? t('chooseSteps.fangGuGlobalUsed')
                  : t('chooseSteps.fangGuGlobalReady')}
                {fangGuJumpState?.manualOverride !== undefined
                  ? t('chooseSteps.fangGuGlobalManualSuffix')
                  : ''}
              </span>
            </div>
            <p className="mt-1 text-[11px] leading-snug text-[var(--ink-muted)]">
              {fangGuReason}
            </p>
            <div
              role="group"
              aria-label={t('chooseSteps.fangGuGlobalReady')}
              className="mt-2 grid grid-cols-3 gap-1.5"
            >
              {fangGuModes.map((modeOpt) => {
                const active = chooseFangGuMode === modeOpt.id
                const activeClass =
                  modeOpt.id === 'jump'
                    ? 'border-[var(--accent)] bg-[var(--accent)]/12 font-semibold text-[var(--accent)]'
                    : modeOpt.id === 'kill'
                      ? 'border-[var(--ink)]/60 bg-[var(--bg-panel)] font-semibold text-[var(--ink)]'
                      : 'border-[var(--brass)] bg-[var(--bg-panel)] font-semibold text-[var(--ink)]'
                return (
                  <button
                    key={modeOpt.id}
                    type="button"
                    data-testid={modeOpt.testId}
                    aria-pressed={active}
                    onClick={() =>
                      dispatch({ type: 'SET_CHOOSE_FANGGU_MODE', mode: modeOpt.id })
                    }
                    className={`min-h-8 rounded border px-2 py-1 text-xs transition-colors touch-manipulation ${
                      active
                        ? activeClass
                        : 'border-[var(--line)] bg-[var(--bg-deep)]/65 text-[var(--ink-muted)] hover:border-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {modeOpt.label}
                  </button>
                )
              })}
            </div>
          </div>
        )}
        {!pending.claimActionMode && isChooseTargetEffectFollowUp(chooseFollowUp) && (
          <div
            className={`mt-3 rounded-[2px] border px-2.5 py-2 transition ${
              chooseConditionEval?.status === 'met'
                ? 'border-[var(--good)]/55 bg-[var(--good)]/10'
                : 'border-[var(--accent-soft)]/35 bg-[var(--bg-elevated)]/70'
            }`}
          >
            <label className="flex min-h-8 cursor-pointer items-center gap-2 text-xs text-[var(--ink)]">
              <input
                type="checkbox"
                checked={chooseSyncTargetEffect}
                onChange={(e) =>
                  dispatch({
                    type: 'SET_CHOOSE_SYNC_TARGET_EFFECT',
                    checked: e.target.checked,
                  })
                }
                className="size-4 shrink-0 accent-[var(--accent)]"
              />
              <span>
                {chooseFollowUp.kind === 'custom-effect'
                  ? chooseFollowUp.checkboxLabel
                  : chooseFollowUp.kind === 'actor-died'
                    ? t('chooseSteps.followUpSelfDead')
                    : chooseFollowUp.kind === 'target-poisoned'
                      ? t('chooseSteps.followUpTargetPoison')
                      : chooseFollowUp.kind === 'target-drunk'
                        ? t('chooseSteps.followUpTargetDrunk')
                        : chooseFollowUp.kind === 'target-revived'
                          ? t('chooseSteps.followUpTargetRevived')
                          : t('chooseSteps.followUpTargetDied')}
              </span>
            </label>
            {chooseConditionEval && (
              <p
                className={`mt-1 pl-6 text-[11px] leading-snug ${
                  chooseConditionEval.status === 'met'
                    ? 'font-medium text-[var(--good)]'
                    : 'text-[var(--ink-muted)]'
                }`}
              >
                {chooseConditionEval.status === 'met'
                  ? t('chooseSteps.condMet', {
                      reason: chooseConditionEval.reason,
                    })
                  : chooseConditionEval.status === 'unmet'
                    ? t('chooseSteps.condUnmet', {
                        reason: chooseConditionEval.reason,
                      })
                    : t('chooseSteps.condEval', {
                        reason: chooseConditionEval.reason,
                      })}
              </p>
            )}
          </div>
        )}
        <label className="mt-3 block text-xs text-[var(--ink-muted)]">
          {t('chooseSteps.noteLabel')}
          <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
            {t('customAndImage.syntaxHint')}
          </span>
          <RoleMentionInput
            rows={1}
            portalZIndexClass="z-[70]"
            className="mt-1 min-h-10 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
            placeholder={t('chooseSteps.notePlaceholder')}
            aria-label={t('chooseSteps.noteLabel')}
            value={pending.chooseNoteText}
            onChange={(val) =>
              dispatch({ type: 'SET_CHOOSE_NOTE_TEXT', value: val })
            }
            roles={match.script.roles}
            players={activePhasePlayers}
          />
        </label>
        {quickNotePresets && (
          <QuickPresetChips
            testId="choose-note-presets"
            presets={quickNotePresets.choose}
            value={pending.chooseNoteText}
            suggested={quickNotePresets.chooseSuggested}
            onSelect={(preset) =>
              dispatch({
                type: 'SET_CHOOSE_NOTE_TEXT',
                value: pending.chooseNoteText === preset ? '' : preset,
              })
            }
          />
        )}
        {isChooseWizardFollowUp(chooseFollowUp) ? (
          <>
            <button
              type="button"
              disabled={pending.choosePlayerIds.length === 0}
              onClick={() => dispatch({ type: 'ADVANCE_CHOOSE_FOLLOW_UP' })}
              className="btn-primary mt-3 min-h-11 w-full px-3 py-2 text-sm"
            >
              {chooseFollowUp.kind === 'learn-yes-no'
                ? t('chooseSteps.nextYesNo')
                : chooseFollowUp.kind === 'learn-number'
                  ? t('chooseSteps.nextNumber')
                  : chooseFollowUp.kind === 'learn-role-of-chosen'
                    ? t('chooseSteps.nextLearnRole')
                    : chooseFollowUp.kind === 'learn-alignment'
                      ? t('chooseSteps.nextAlignment')
                      : t('chooseSteps.nextLearnRoles')}
            </button>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={pending.choosePlayerIds.length === 0}
                onClick={() =>
                  dispatch({
                    type: 'CONFIRM_CHOOSE_PLAYERS',
                    commitDirectly: true,
                  })
                }
                className="btn-secondary min-h-10 px-2 py-2 text-xs"
              >
                {t('chooseSteps.writeChooseOnly')}
              </button>
              <button
                type="button"
                data-composer-back="true"
                onClick={() =>
                  dispatch({
                    type: 'NAVIGATE_BACK',
                    target: 'choose-from-players',
                  })
                }
                className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
              >
                {t('chooseSteps.backToActions')}
              </button>
            </div>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={pending.choosePlayerIds.length === 0}
              onClick={() =>
                dispatch({
                  type: 'CONFIRM_CHOOSE_PLAYERS',
                  commitDirectly: true,
                })
              }
              className="btn-primary mt-3 min-h-11 w-full px-3 py-2 text-sm"
            >
              {isEditing ? t('modal.saveChanges') : t('modal.writeRecord')}
            </button>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={pending.choosePlayerIds.length === 0}
                onClick={() =>
                  dispatch({
                    type: 'CONFIRM_CHOOSE_PLAYERS',
                    commitDirectly: false,
                  })
                }
                className="btn-secondary min-h-10 px-2 py-2 text-xs"
              >
                {t('modal.addToDraftContinue')}
              </button>
              <button
                type="button"
                data-composer-back="true"
                onClick={() =>
                  dispatch({
                    type: 'NAVIGATE_BACK',
                    target: 'choose-from-players',
                  })
                }
                className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
              >
                {t('chooseSteps.backToChoose')}
              </button>
            </div>
          </>
        )}
      </div>
    )
  }

  if (recordPicker === 'choose-player-role-target') {
    return (
      <div className="flex flex-col gap-2">
        <CompactSeatGrid
          match={match}
          players={sortedPlayers}
          liveStatusSync={liveStatusSync}
          showQuickDigits={showQuickDigits}
          onSelect={(p) =>
            dispatch({ type: 'PICK_CHOOSE_PLAYER_ROLE_TARGET', target: p })
          }
        />
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'choose-from-role-or-target',
            })
          }
          className="btn-secondary min-h-10 w-full px-3 py-2 text-sm text-[var(--ink-muted)]"
        >
          {t('chooseSteps.backToChoose')}
        </button>
      </div>
    )
  }

  if (
    recordPicker === 'choose-role' ||
    recordPicker === 'choose-player-role-role'
  ) {
    const {
      chooseRoleGainAbility,
      chooseRoleInPlayFollowUp,
      chooseRoleCondition,
      choosePlayerRoleFollowUp,
      choosePlayerRoleCondition,
      chooseRoleAutoCondition,
    } = abilityChain
    return (
      <div className="overflow-hidden rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40">
        <div className="p-3">
          {((recordPicker === 'choose-role' &&
            (chooseRoleGainAbility || chooseRoleInPlayFollowUp)) ||
            (recordPicker === 'choose-player-role-role' &&
              choosePlayerRoleFollowUp)) && (
            <div className="mb-2.5 rounded-[2px] border border-[var(--accent-soft)]/35 bg-[var(--bg-elevated)]/70 px-2.5 py-2 text-xs text-[var(--accent-soft)]">
              <p>
                {recordPicker === 'choose-role'
                  ? chooseRoleGainAbility &&
                    chooseRoleInPlayFollowUp === 'holder-drunk'
                    ? t('chooseSteps.chainGainWithDrunk')
                    : chooseRoleGainAbility
                      ? t('chooseSteps.chainGainAbility')
                      : chooseRoleInPlayFollowUp === 'holder-poison-and-death'
                        ? t('chooseSteps.chainInPlayPoisonDeath')
                        : chooseRoleInPlayFollowUp === 'holder-death'
                          ? t('chooseSteps.chainInPlayDeath')
                          : t('chooseSteps.chainInPlayDrunk')
                  : choosePlayerRoleFollowUp === 'actor-died-on-wrong-guess'
                    ? t('chooseSteps.chainWrongGuessDeath')
                    : choosePlayerRoleFollowUp === 'target-role-change'
                      ? choosePlayerRoleCondition?.kind === 'role-not-in-play'
                        ? t('chooseSteps.chainTargetRoleConditional')
                        : t('chooseSteps.chainTargetRole')
                      : t('chooseSteps.chainTargetMadRole')}
              </p>
              {((recordPicker === 'choose-role' && chooseRoleCondition) ||
                (recordPicker === 'choose-player-role-role' &&
                  choosePlayerRoleCondition)) && (
                <label className="mt-1.5 flex cursor-pointer items-center gap-1.5 text-[11px] text-[var(--ink)]">
                  <input
                    type="checkbox"
                    checked={chooseRoleAutoCondition}
                    onChange={(e) =>
                      dispatch({
                        type: 'SET_CHOOSE_ROLE_AUTO_CONDITION',
                        checked: e.target.checked,
                      })
                    }
                    className="size-3.5 accent-[var(--accent)]"
                  />
                  <span>{t('chooseSteps.autoEvalCheck')}</span>
                </label>
              )}
            </div>
          )}
          {match.script.roles.length > 0 ? (
            <>
              {recordPicker === 'choose-player-role-role' &&
                choosePlayerRoleFollowUp === 'target-role-change' &&
                !pending.claimActionMode && (() => {
                  const targetP = sortedPlayers.find(
                    (p) => p.id === pending.choosePlayerIds[0],
                  )
                  const targetPerceived = targetP?.roleId
                    ? match.script.roles.find((r) => r.id === targetP.roleId)
                    : undefined
                  const overrideRole = pending.pendingRoleChangeOverrideRoleId
                    ? match.script.roles.find(
                        (r) => r.id === pending.pendingRoleChangeOverrideRoleId,
                      )
                    : undefined
                  const perceivedRole = pending.pendingRoleChangeRoleId
                    ? match.script.roles.find(
                        (r) => r.id === pending.pendingRoleChangeRoleId,
                      )
                    : undefined
                  return (
                    <RoleChangeOverridePanel
                      enabled={pending.pendingRoleChangeOverrideEnabled}
                      overrideRole={overrideRole}
                      perceivedRole={perceivedRole}
                      targetCurrentPerceivedRole={targetPerceived}
                      cognitiveOverrideRoles={listCognitiveOverrideRoles(
                        match.script.roles,
                      )}
                      showAlignmentBar
                      alignmentId={pending.pendingChooseRoleAlignmentId}
                      customAlignment={pending.pendingChooseRoleCustomAlignment}
                      dispatch={dispatch}
                    />
                  )
                })()}
              <label className="mb-2.5 block text-xs">
                <span className="sr-only">{t('chooseSteps.searchRolesSr')}</span>
                <input
                  type="search"
                  enterKeyHint="search"
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder={t('chooseSteps.searchRolesPlaceholder')}
                  value={pending.roleChangeQuery}
                  onChange={(e) =>
                    dispatch({
                      type: 'SET_ROLE_CHANGE_QUERY',
                      query: e.target.value,
                    })
                  }
                  className="min-h-10 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-1.5 text-base text-[var(--ink)] sm:text-sm"
                />
              </label>
              <div className="flex max-h-60 flex-col gap-2.5 overflow-y-auto pr-0.5">
                {groupedScriptRoles.map(([faction, list]) => {
                  const showInPlayTag =
                    (recordPicker === 'choose-role' &&
                      chooseRoleCondition?.kind === 'role-in-play') ||
                    (recordPicker === 'choose-player-role-role' &&
                      choosePlayerRoleCondition?.kind === 'role-not-in-play')
                  const targetRoleIdForGuess =
                    recordPicker === 'choose-player-role-role' &&
                    choosePlayerRoleCondition?.kind === 'guess-wrong'
                      ? sortedPlayers.find(
                          (p) => p.id === pending.choosePlayerIds[0],
                        )?.roleId
                      : undefined
                  return (
                    <div key={faction}>
                      <p className="mb-1 text-xs text-[var(--ink-muted)]">
                        {getFactionLabel(faction as RoleDef['faction'], locale)}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {list.map((role) => {
                          const isInPlay =
                            showInPlayTag && inPlayRoleIds.has(role.id)
                          const isTargetActual =
                            Boolean(targetRoleIdForGuess) &&
                            targetRoleIdForGuess === role.id
                          return (
                            <button
                              key={role.id}
                              type="button"
                              onClick={() =>
                                dispatch({ type: 'PICK_CHOOSE_ROLE', role })
                              }
                              className="inline-flex min-h-9 items-center gap-1 rounded-[2px] touch-manipulation"
                            >
                              <RoleChip role={role} />
                              {isInPlay && (
                                <span className="rounded bg-[var(--bg-elevated)] px-1 py-0.5 text-[10px] leading-none text-[var(--ink-muted)] ring-1 ring-[var(--line)]">
                                  {t('chooseSteps.inPlayTag')}
                                </span>
                              )}
                              {isTargetActual && (
                                <span className="rounded bg-[var(--good)]/15 px-1 py-0.5 text-[10px] leading-none text-[var(--good)] ring-1 ring-[var(--good)]/45">
                                  {t('chooseSteps.currentTag')}
                                </span>
                              )}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
                {groupedScriptRoles.length === 0 && (
                  <p className="text-xs text-[var(--ink-muted)]">
                    {t('chooseSteps.noMatchRole', {
                      query: pending.roleChangeQuery.trim(),
                    })}
                  </p>
                )}
              </div>
            </>
          ) : (
            <p className="text-xs text-[var(--ink-muted)]">
              {t('chooseSteps.emptyScriptRoles')}
            </p>
          )}
        </div>
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({
              type: 'NAVIGATE_BACK',
              target: 'choose-from-role-or-target',
            })
          }
          className="flex min-h-11 w-full items-center justify-center border-t border-[var(--line)] bg-[var(--bg-elevated)] px-3 py-2 text-sm text-[var(--ink-muted)] touch-manipulation"
        >
          {recordPicker === 'choose-player-role-role'
            ? t('chooseSteps.backToPlayers')
            : t('chooseSteps.backToChoose')}
        </button>
      </div>
    )
  }

  return (
    <div className="rounded-[2px] border border-[var(--line)] bg-[var(--bg-deep)]/40 p-3">
      <label className="block text-xs text-[var(--ink-muted)]">
        {t('chooseSteps.customChooseLabel')}
        <span className="ml-1 font-normal text-[var(--ink-muted)]/80">
          {t('customAndImage.syntaxHint')}
        </span>
        <RoleMentionInput
          portalZIndexClass="z-[70]"
          className="mt-1 w-full rounded-[2px] border border-[var(--line)] bg-[var(--bg-panel)] px-2.5 py-2 text-base text-[var(--ink)] sm:text-sm"
          rows={2}
          value={pending.customChooseText}
          onChange={(val) =>
            dispatch({ type: 'SET_CUSTOM_CHOOSE_TEXT', value: val })
          }
          roles={match.script.roles}
          players={activePhasePlayers}
          placeholder={t('chooseSteps.customChoosePlaceholder')}
          aria-label={t('chooseSteps.customChooseAria')}
        />
      </label>
      <button
        type="button"
        disabled={!pending.customChooseText.trim()}
        onClick={() =>
          dispatch({ type: 'CONFIRM_CUSTOM_CHOOSE', commitDirectly: true })
        }
        className="btn-primary mt-3 min-h-11 w-full px-3 py-2 text-sm"
      >
        {isEditing ? t('modal.saveChanges') : t('modal.writeRecord')}
      </button>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={!pending.customChooseText.trim()}
          onClick={() =>
            dispatch({ type: 'CONFIRM_CUSTOM_CHOOSE', commitDirectly: false })
          }
          className="btn-secondary min-h-10 px-2 py-2 text-xs"
        >
          {t('modal.addToDraftContinue')}
        </button>
        <button
          type="button"
          data-composer-back="true"
          onClick={() =>
            dispatch({ type: 'NAVIGATE_BACK', target: 'choose-from-custom' })
          }
          className="btn-secondary min-h-10 px-2 py-2 text-xs text-[var(--ink-muted)]"
        >
          {t('chooseSteps.backToChoose')}
        </button>
      </div>
    </div>
  )
}
